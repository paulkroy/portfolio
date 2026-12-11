// POST /api/studio: two Claude agents turn a visitor's idea into a live, animated artwork.
//
//   1. The art director reads the idea (and, when refining, a snapshot of the current frame)
//      and writes a short creative brief: palette, composition, motion.
//   2. The creative coder turns the brief into a Python + numpy sketch that paints the scene as
//      a grid of glowing dots, using the studio effects kit (src/data/presets/studio_fx.py).
//
// Both replies stream to the browser as server-sent events, so visitors watch the brief and
// the code being written. The sketch runs on Pyodide in a sandboxed iframe (see studio-runtime.ts);
// nothing the model writes ever runs on this Worker.
//
// Cost guard: per-visitor and site-wide rate limits, plus a daily cap counted in D1.

import Anthropic from '@anthropic-ai/sdk';

interface StudioEnv {
  DB: D1Database;
  ANTHROPIC_API_KEY?: string;
  STUDIO_DAILY_CAP?: string;
  STUDIO_LIMIT_IP: RateLimit;
  STUDIO_LIMIT_SITE: RateLimit;
}

const MODEL = 'claude-opus-5-5';
const DEFAULT_DAILY_CAP = 100;
const MAX_IDEA_CHARS = 400;
const MAX_CODE_CHARS = 24_000;
// Thinking plus a sketch of up to ~200 lines fits comfortably; it also caps what one draft can cost.
const CODER_MAX_TOKENS = 32_000;
// A base64 PNG/JPEG snapshot of the current frame, for the director to look at when refining.
const MAX_SNAPSHOT_CHARS = 1_500_000;

const DIRECTOR_PROMPT = `You are the art director of a generative art studio on a web developer's portfolio.
A visitor describes an idea. Write a short creative brief for the creative coder, who paints it as an animated scene in Python and numpy. By default it is drawn as a dense grid of small glowing round dots, like an LED matrix with a soft bloom (think of a lovingly painted pixel-art scene shown on a glowing dot display); it can also be solid pixel-art cells or coloured ASCII characters.

Plan a full scene, not an abstract pattern: a place, a moment, a mood, painted with light. Write 6 to 9 short lines, plain text, no headings or markdown:
- a title (2 to 4 words) on the first line, starting "Title: "
- the style: "dots" (the default glowing dots), "pixel" or "ASCII"
- the scene and composition: foreground, middle ground, background, and where the eye lands
- the light: time of day, sky gradient, the main light source, and how it falls (sunbeams through leaves, dappled shade, glowing windows, moonlight, firelight)
- the effects that make it rich: reflections in water with ripples, glitter on water or snow, soft cast shadows, god rays, glow and bloom around lights, haze between depth layers
- the particles: what drifts, falls or rises (leaves, snow, rain, embers, fireflies, pollen, petals, spray) and how many
- the palette, as 4 to 6 hex colours
- the motion: what moves and how (swaying branches, a swing or boat rocking, rippling water, flickering fire, a slow change of season or time of day), and a short status line of live counts to show under the scene, like "autumn  leaves 42  sparkles 130"
- how it reacts to the pointer, if at all

If the visitor's idea is not about visuals, or asks for text, logos, real people or anything unsafe, steer it to a scene that fits the mood instead.
When you are given a snapshot and an instruction, you are refining an existing piece: look closely at the snapshot, say what to keep, and say exactly what to change.`;

const CODER_PROMPT = `You are a creative coder who paints animated scenes in Python with numpy. Turn the art director's brief into one Python sketch.

The sketch runs in the browser on Pyodide (Python 3.14) with numpy. The page calls your render() on a steady 30 fps clock and draws the grid it returns.

Define, at module level:
- MODE = "dots" (default: each cell is a small glowing round dot, bright cells bloom), "pixel" (solid square cells) or "ascii" (a character per cell over a dim tile).
- CELL = cell size in CSS pixels (dots: 4 to 6, usually 4.5; pixel: 4 to 8; ascii: 8 to 12). The grid holds at most about 40,000 dots (24,000 cells in the other modes).
- optional BLOOM = 0 to 1, how strongly bright dots glow (default 0.6).
- optional HUD = a short status line drawn under the scene, updated in render() (for example f"autumn  leaves {leaves.count}  sparkles {n}").
- ascii mode only: RAMP = characters darkest first, and BACKGROUND_DIM = tile brightness 0 to 1.
- optional def setup(cols, rows): runs at the start and whenever the grid size changes. Precompute masks, textures, noise and particle pools here.
- def render(t, cols, rows, mouse): t is seconds on the 30 fps clock; mouse is (x, y, down) in cell coordinates, or None. Return rgb, or (rgb, chars) in ascii mode. rgb has shape (rows, cols, 3): uint8 0-255, or floats 0-1.

Use the studio effects kit: \`import studio as fx\`. Images are float32 arrays (rows, cols, 3) of linear light 0..1; adding light above 1 is fine because fx.finish() rolls it off softly.
- fx.grid(cols, rows) -> X, Y, U, V (cell coordinates, and the same normalised 0..1). fx.canvas(cols, rows, colour).
- fx.rgb("#ffcc88"), fx.mix(a, b, k), fx.smoothstep(e0, e1, x), fx.gradient([(0.0, "#123"), (0.6, "#abc"), (1.0, "#fff")], k), fx.hash2(x, y, seed).
- fx.noise(x, y) and fx.fbm(x, y, octaves=4): smooth value noise in 0..1 for clouds, foliage clumps, bark, terrain, water.
- fx.blur(a, r), fx.shift(a, dx, dy).
- fx.glow(img, x, y, radius, colour, strength=1.0): a soft round light (sun, moon halo, lantern, fire).
- fx.god_rays(img, x, y, colour, t, strength=0.5, length=1.0, spread=(a0, a1), beams=9, mask=None): light shafts fanning from (x, y); angles in radians, 0 = right, pi/2 = down; mask (0..1) blocks them, e.g. the leaf cover.
- fx.haze(img, depth, colour, amount), fx.vignette(img, amount).
- fx.shadow(img, mask, dx, dy, soft, strength): soft cast shadow of a mask, away from the light.
- fx.reflect(img, horizon_row, t, strength, wobble, tint, ripple): mirrors everything above the waterline into the water below, with moving ripples.
- fx.glitter(img, mask, t, colour, density, speed, seed) -> count: twinkling sparkles where mask > 0 (sun on water, stars, frost).
- fx.ellipse(cols, rows, x, y, rx, ry, soft) -> soft 0..1 mask. fx.line(img, x0, y0, x1, y1, colour, width, alpha) for ropes, masts and branches.
- p = fx.Particles(capacity, seed); p.emit(k, x=, y=, vx=, vy=, life=, colour=, size=) (each a number or an array of k values; colour a hex string or a (k, 3) array); p.update(t, gravity=, wind=, drag=, sway=, turbulence=, bounds=(cols, rows)); p.draw(img, glow=0.4, fade=0.25, twinkle=0.0); p.count. Velocities are in cells per second. Emit a steady rate per second (keep a fractional accumulator) so motion stays smooth.
- return fx.finish(img, exposure=1.0, saturation=1.0) at the end: it returns uint8.

Make it look like a painted scene on a glowing dot display, never flat:
- Build it in layers: sky gradient with soft clouds, far background in haze, middle ground, foreground, then light and particles on top.
- Every surface gets texture and light: fbm clumps with bright sides facing the light and dark undersides, bark ridges, rippled water. Avoid large flat areas of one colour.
- Light is the star: a clear light source with glow, shafts of light, glitter where it hits water or snow, warm and cool contrast, soft cast shadows.
- Motion everywhere but gentle: wind sway, rocking objects (pendulums with math.sin), ripples, drifting clouds, and at least one particle system. Keep motion continuous in t, with no jumps.

Performance (render() must stay under about 20 ms for 30,000 dots):
- Vectorise with numpy on whole arrays. Never loop over every cell in Python. Loops over a few layers, a few dozen strands or segments, or particle pools are fine.
- Precompute everything static in setup(); per frame, call fbm on the full grid at most two or three times.

Rules:
- Reply with Python only. No markdown fences, no commentary before or after.
- Import only numpy, studio and the Python standard library (math, random and similar). No files, network, input() or print-based output: the grid is the only output.
- Keep it focused: 120 to 200 lines. Let the effects kit do the heavy lifting (glow, god_rays, reflect, glitter, shadow, Particles) instead of writing your own versions. Readable names, a docstring at the top with the title, short comments for each layer.
- Decide quickly and write the code; there is no need to plan every detail before you start.
When you are given the current sketch and a revised brief, edit that sketch: keep what the brief says to keep.`;

interface StudioRequest {
  idea: string;
  code?: string;
  snapshot?: { media_type: 'image/png' | 'image/jpeg'; data: string };
}

function parseBody(input: unknown): StudioRequest | null {
  if (!input || typeof input !== 'object') return null;
  const { idea, code, snapshot } = input as Record<string, unknown>;
  if (typeof idea !== 'string' || !idea.trim()) return null;
  const req: StudioRequest = { idea: idea.trim().slice(0, MAX_IDEA_CHARS) };
  if (typeof code === 'string' && code.trim()) req.code = code.slice(0, MAX_CODE_CHARS);
  if (snapshot && typeof snapshot === 'object') {
    const { media_type, data } = snapshot as Record<string, unknown>;
    if ((media_type === 'image/png' || media_type === 'image/jpeg') && typeof data === 'string' && data.length <= MAX_SNAPSHOT_CHARS && /^[A-Za-z0-9+/=]+$/.test(data)) {
      req.snapshot = { media_type, data };
    }
  }
  return req;
}

/** Counts this generation against today's cap. Returns false when the cap is spent. */
async function takeDailySlot(env: StudioEnv): Promise<boolean> {
  const cap = Number(env.STUDIO_DAILY_CAP) || DEFAULT_DAILY_CAP;
  const day = new Date().toISOString().slice(0, 10);
  const row = await env.DB.prepare(
    `INSERT INTO studio_usage (day, count) VALUES (?, 1)
     ON CONFLICT(day) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(day)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= cap;
}

/** Strips a markdown fence if the model added one anyway. */
function cleanCode(text: string): string {
  const fenced = text.match(/```(?:py|python)?\s*\n([\s\S]*?)```/);
  return (fenced ? fenced[1] : text).trim();
}

function jsonError(message: string, status: number, headers?: HeadersInit): Response {
  return Response.json({ error: message }, { status, headers });
}

export async function handleStudio(request: Request, env: StudioEnv): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) return jsonError('The studio is offline right now. Try a preset instead.', 503);

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const [perVisitor, site] = await Promise.all([
    env.STUDIO_LIMIT_IP.limit({ key: ip }),
    env.STUDIO_LIMIT_SITE.limit({ key: 'site' }),
  ]);
  if (!perVisitor.success || !site.success) {
    return jsonError('The studio is busy. Please wait a minute and try again.', 429, { 'Retry-After': '60' });
  }

  let body: StudioRequest | null;
  try {
    body = parseBody(await request.json());
  } catch {
    body = null;
  }
  if (!body) return jsonError('Describe the visual you want.', 400);

  if (!(await takeDailySlot(env))) {
    return jsonError("Today's studio budget is used up. Come back tomorrow, or play with the presets.", 429);
  }

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const send = (event: string, data: unknown) =>
    writer.write(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

  const run = async () => {
    try {
      // Agent 1: the art director writes the brief.
      const directorContent: Anthropic.Beta.BetaContentBlockParam[] = [];
      if (body.snapshot) {
        directorContent.push({ type: 'image', source: { type: 'base64', ...body.snapshot } });
      }
      directorContent.push({
        type: 'text',
        text: body.code
          ? `This is the current piece (snapshot above, if any). The visitor wants this change:\n${body.idea}`
          : `The visitor's idea:\n${body.idea}`,
      });

      await send('stage', { agent: 'director' });
      const director = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 3000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: DIRECTOR_PROMPT,
        messages: [{ role: 'user', content: directorContent }],
      });
      director.on('text', (delta) => void send('brief', { delta }));
      const directorMsg = await director.finalMessage();
      if (directorMsg.stop_reason === 'refusal') throw new Error('The director turned that idea down. Try a different one.');
      const brief = directorMsg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();

      // Agent 2: the creative coder writes (or edits) the sketch.
      await send('stage', { agent: 'coder' });
      const coderText = body.code
        ? `Current sketch:\n${body.code}\n\nRevised brief:\n${brief}`
        : `Brief:\n${brief}`;
      // The model thinks before it writes, and thinking counts towards max_tokens (and is billed as
      // output). Medium effort plans a rich scene without overthinking; if a draft still runs out of
      // room, the coder writes it again once at low effort, which plans briefly, so every idea renders.
      const writeSketch = async (effort: 'medium' | 'low') => {
        const coder = client.beta.messages.stream({
          model: MODEL,
          max_tokens: CODER_MAX_TOKENS,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort },
          system: CODER_PROMPT,
          messages: [{ role: 'user', content: coderText }],
        });
        coder.on('text', (delta) => void send('code', { delta }));
        return coder.finalMessage();
      };
      let coderMsg = await writeSketch('medium');
      if (coderMsg.stop_reason === 'max_tokens') {
        console.warn('studio coder ran out of room at medium effort; retrying at low', JSON.stringify(coderMsg.usage));
        await send('stage', { agent: 'coder', retry: true });
        coderMsg = await writeSketch('low');
      }
      console.log('studio usage', JSON.stringify({ director: directorMsg.usage, coder: coderMsg.usage }));
      if (coderMsg.stop_reason === 'refusal') throw new Error('The coder turned that idea down. Try a different one.');
      if (coderMsg.stop_reason === 'max_tokens') throw new Error('That sketch came out too long to finish. Please try again.');
      const code = cleanCode(coderMsg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''));

      await send('done', { brief, code });
    } catch (err) {
      const message =
        err instanceof Anthropic.RateLimitError
          ? 'The studio is busy. Please wait a minute and try again.'
          : err instanceof Anthropic.APIError
            ? 'The studio hit an error. Please try again.'
            : err instanceof Error
              ? err.message
              : 'Something went wrong.';
      if (err instanceof Anthropic.APIError) console.error('studio api error', err.status, err.message);
      await send('error', { message });
    } finally {
      await writer.close();
    }
  };

  // The Worker keeps running while the response streams.
  run();

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
