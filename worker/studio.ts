// POST /api/studio: two Claude agents turn a visitor's idea into a live, animated artwork.
//
//   1. The art director reads the idea (and, when refining, a snapshot of the current frame)
//      and writes a short creative brief: palette, composition, motion.
//   2. The creative coder turns the brief into a Python + numpy sketch that paints a pixel-art
//      or ASCII scene, cell by cell.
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
// A base64 PNG/JPEG snapshot of the current frame, for the director to look at when refining.
const MAX_SNAPSHOT_CHARS = 1_500_000;

const DIRECTOR_PROMPT = `You are the art director of a generative art studio on a web developer's portfolio.
A visitor describes an idea. Write a short creative brief for the creative coder, who paints it as an animated scene in Python and numpy, drawn as a crisp grid of coloured ASCII characters or pixel-art cells (think of a lovingly made pixel-art game scene, or a nostalgic ASCII-art animation).

Plan a full scene, not an abstract pattern: a place, a moment, a mood. Write 6 to 9 short lines, plain text, no headings or markdown:
- a title (2 to 4 words) on the first line, starting "Title: "
- the style: "ASCII" (coloured characters on dim tiles) or "pixel" (solid pixel-art cells), and how fine the grid is
- the scene and composition: foreground, middle ground, background, and where the eye lands
- the light: time of day, sky gradient, the main light source, and how it falls (sun shafts, dappled light through leaves, glowing windows, moonlight)
- the effects that make it rich: reflections in water (mirrored and rippled), soft shadows, rim light, glow, fog layers, depth by darkening distant layers
- the palette, as 4 to 6 hex colours
- the motion: what moves and how (swaying leaves, rippling water, rain, snow, drifting clouds, flickering fire, a slow change of season or time of day)
- how it reacts to the pointer, if at all

If the visitor's idea is not about visuals, or asks for text, logos, real people or anything unsafe, steer it to a scene that fits the mood instead.
When you are given a snapshot and an instruction, you are refining an existing piece: look closely at the snapshot, say what to keep, and say exactly what to change.`;

const CODER_PROMPT = `You are a creative coder who paints animated scenes in Python with numpy. Turn the art director's brief into one Python sketch.

The sketch runs in the browser on Pyodide (Python 3.14) with numpy available. The page calls your render() about 30 times a second and draws the grid it returns: crisp cells at whole device pixels, with no smoothing.

Define, at module level:
- MODE = "ascii" or "pixel". ascii draws each cell as a character in its colour over a dim tile of the same colour; pixel draws solid cells.
- CELL = cell size in CSS pixels (ascii: 8 to 12; pixel: 4 to 8). The grid holds at most about 24,000 cells.
- RAMP = the characters for ascii mode, darkest first, for example " .:-=+*#%@" (index 0 is drawn as empty space).
- optional BACKGROUND_DIM = how bright the tile behind each character is, 0 to 1 (default 0.38).
- optional def setup(cols, rows): runs at the start and whenever the grid size changes; precompute coordinate grids, static layers and noise there.
- def render(t, cols, rows, mouse): t is seconds since start; mouse is (x, y, down) in cell coordinates, or None. Return rgb, or (rgb, chars) in ascii mode:
  rgb: array of shape (rows, cols, 3) with values 0-255 (uint8 or float; a float array whose values all fit 0-1 is treated as 0-1). chars: integer array of shape (rows, cols) with indices into RAMP.

Make it look crafted, like a scene from a pixel-art game:
- Build the scene in layers with numpy masks: sky gradient, far background, middle ground, foreground, then effects on top.
- Light it: a main light direction, soft shadows (darken and cool the shaded side), rim light, glow around light sources, gentle fog that fades distant layers.
- Water: mirror the scene above the waterline, offset each mirrored row by a sine ripple, darken and tint it, and add sparkles where light hits.
- Use value noise built with numpy (random lattice plus smooth interpolation) for foliage, clouds, terrain and texture. Choose characters by brightness or by texture so foliage, grass, water and sky each feel different.
- Animate with purpose: wind in leaves, ripples, drifting clouds, particles (rain, snow, leaves, fireflies, sparks) kept in numpy arrays.

Performance rules (render() must stay under about 25 ms):
- Vectorise everything with numpy on whole arrays. Never loop over every cell in Python. Loops over a few layers or up to a few hundred particles are fine.
- Precompute what does not change in setup().

Rules:
- Reply with Python only. No markdown fences, no commentary before or after.
- Import only numpy and the Python standard library (math, random and similar). No files, network, input() or print-based output: the grid is the only output.
- Under 250 lines. Readable names, a docstring at the top with the title, short comments for each layer.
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
        max_tokens: 4000,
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
      const coder = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 32000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high' },
        system: CODER_PROMPT,
        messages: [{ role: 'user', content: coderText }],
      });
      coder.on('text', (delta) => void send('code', { delta }));
      const coderMsg = await coder.finalMessage();
      if (coderMsg.stop_reason === 'refusal') throw new Error('The coder turned that idea down. Try a different one.');
      if (coderMsg.stop_reason === 'max_tokens') throw new Error('The sketch ran too long. Try a simpler idea.');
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
