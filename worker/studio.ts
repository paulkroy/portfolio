// POST /api/studio: two Claude agents turn a visitor's idea into a live, animated artwork.
//
//   1. The art director reads the idea (and, when refining, a snapshot of the current frame)
//      and writes a short creative brief: palette, composition, motion.
//   2. The creative coder turns the brief into a self-contained canvas sketch.
//
// Both replies stream to the browser as server-sent events, so visitors watch the brief and
// the code being written. The sketch runs in a sandboxed iframe on the page (see studio.astro);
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
A visitor describes an idea for an animated visual. Write a short creative brief for the creative coder, who builds it as a real-time WebGL shader or canvas animation.

The studio is known for HD, cinematic pieces: think a short film still, not a screensaver. Unless the visitor asks for a flat, 2D, pixel-art or ASCII style, plan a lit 3D scene with real materials.

Write 5 to 8 short lines, plain text, no headings or markdown:
- a title (2 to 4 words) on the first line, starting "Title: "
- the scene and composition: subject, camera angle and distance, foreground and background
- the light: key light direction and colour, time of day, sky, and how shadows fall (soft or hard)
- the materials and effects that sell it: water with reflections and fresnel, caustics, wet or glossy surfaces, glass, metal, fog and depth haze, god rays, bloom on highlights
- the palette, as 3 to 5 hex colours
- the motion: what moves, how fast, how it loops or evolves (waves, drifting camera, bobbing objects)
- how it reacts to the pointer, if at all (for example, the camera orbits with the pointer)

If the visitor's idea is not about visuals, or asks for text, logos, real people or anything unsafe, steer it to a scene that fits the mood instead.
When you are given a snapshot and an instruction, you are refining an existing piece: look closely at the snapshot, say what to keep, and say exactly what to change.`;

const CODER_PROMPT = `You are a creative coder who writes HD real-time graphics. Turn the art director's brief into one self-contained JavaScript sketch.

The sketch runs inside a page that already defines:
- canvas: an HTMLCanvasElement filling the window, sized in device pixels (up to 2x) and kept in sync with the window
- pointer: { x, y, down } in CSS pixels, with x and y null until the pointer moves
- onResize(fn): registers fn(width, height) to run when the canvas is resized
- shader(source, options?): runs a Shadertoy-style GLSL ES 3.0 fragment shader full screen at full resolution, lowering the internal resolution only if the frame rate drops. The source defines void mainImage(out vec4 fragColor, in vec2 fragCoord) and can use iResolution (vec3), iTime, iTimeDelta, iFrame and iMouse (vec4: xy = pointer in pixels, z = 1.0 while pressed, w = 1.0 once the pointer has moved). Do not declare these uniforms, a #version line, precision or an out variable: the engine adds them. Extra uniforms: shader(src, { uniforms: { uName: () => value } }) with a number or an array of 2 to 4 numbers, declared in your source.

For a lit or 3D scene (the default), call shader() with a ray-marched scene. Aim for cinematic quality:
- signed distance functions with smooth unions, and analytic planes for water or ground
- lighting with a key light, sky ambient and a bounce or rim light; soft shadows by marching toward the light
- reflections: at least one reflection bounce for water, glass and metal, weighted by a Schlick fresnel term
- water: a moving surface normal from layered waves or noise, a sun glint, depth-tinted colour, and caustics where light reaches a floor
- ambient occlusion, distance fog or atmospheric haze, a sky gradient with a sun disc
- finish in the shader: ACES-style tone mapping, gamma 2.2, a gentle vignette, and a slight bloom on highlights
- keep it real-time: up to about 100 march steps per ray and short shadow marches; avoid loops inside loops over large counts
Use a canvas 2D context only for flat, particle, pixel-art or ASCII styles. Pixel-art and ASCII: render to a coarse grid of cells (under about 15,000), draw each cell as a block or a character from a brightness ramp such as ' .:-=+*#%@' in its colour.

Rules:
- Reply with JavaScript only. No markdown fences, no HTML, no commentary before or after. Put GLSL in a JavaScript string (a template literal is fine).
- No network requests, imports, external libraries, images, fonts, eval, storage or alert. Everything is made in code.
- For 2D sketches, animate with requestAnimationFrame and read canvas.width and canvas.height every frame; scale pointer coordinates by devicePixelRatio.
- Under 300 lines. Readable names, a short comment at the top with the title.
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
  const fenced = text.match(/```(?:js|javascript)?\s*\n([\s\S]*?)```/);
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
