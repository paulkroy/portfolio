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
A visitor describes an idea. Write a creative brief for the creative coder, who paints it as an animated pixel-art scene in Python and numpy. By default it is shown as a dense grid of small glowing round dots, like an LED matrix with a soft bloom: a lovingly made pixel-art scene on a glowing dot display. It can also be solid pixel-art cells or coloured ASCII characters.

You are an expert pixel artist. Use this craft knowledge when you plan.

COLOUR
- A limited palette is what makes pixel art read as pixel art. Pick ONE named studio palette below (or, rarely, 8 to 16 hex colours of your own) and say which colours each material uses. The coder snaps the finished frame to it, with ordered dithering for soft gradients.
- Ramps: each material (sky, water, foliage, stone, skin of a boat) gets a ramp of 3 to 5 shades. Good ramps are hue-shifted: shadows lean cool (towards blue or violet), highlights lean warm (towards yellow or peach), and mid tones carry the most saturation. Ramps that only get darker or lighter look flat and muddy.
- Shadows take the colour of the ambient light (blue under a sky, purple at dusk, deep teal underwater), never grey or black.
- Saturation budget: never pair the most saturated colour with the brightest value (it burns the eye). The strongest colours are small accents (a lantern, a koi, a sign), not large areas.
- Value plan: keep background, middle ground and foreground in separate brightness bands so the scene reads in silhouette, even at a glance on a phone. The focal point has the strongest contrast.
- Atmospheric perspective: distant layers lose contrast and saturation and take on the haze or sky colour; near layers are darker and richer.
- The LED look: a dark base, with brightness and saturation saved for light sources and what they touch (sun, moon, lanterns, windows, fire, neon, sparkles on water). Bloom only shows on bright cells, so keep most of the frame below that and let the lights pop.
- Dither with purpose: big soft transitions (sky, glow, fog, haze) get an ordered dither; solid shapes, small objects (under about 8 cells), moving sprites and the edges of forms stay clean, never dithered. Dithering is not texture: large flat areas get a few deliberate texture clusters instead.
- On a dot display the darkest shades blur together, so keep neighbouring dark shades clearly apart and do not put important detail in the darkest band.

LIGHT AND FORM
- Decide one main light source and direction first; every highlight, rim light, shadow and reflection follows it. A second, smaller coloured light (window, lantern, fire) adds warmth against a cool scene.
- Form comes from three tones per shape (light, mid, shadow) plus an occasional rim light on the edge facing the light, not from noise.
- Clusters, not speckle: shapes are made of solid groups of cells. Texture is a few placed highlights (leaf clumps, ripples, brick lines), never random single-cell noise.
- Silhouettes first: every important object must read as a clear shape. 1-cell outlines help small objects (boats, birds, lanterns) stay readable against busy backgrounds; make them coloured (the darkest shade of the object's own ramp or of what is behind it), keep near-black only where separate shapes meet, and leave the bottom open where something stands on the ground. Big background shapes do not need outlines.
- Few highlights: a handful of well-placed glints in the path of the light read better than glitter everywhere; too many dilute the colour.
- Cast shadows match the air: soft and pale in haze, fog or overcast light; crisp and dark in clear air or moonlight.
- Glow sits on the source and falls off fast; god rays only when there is something to cut the light (leaves, clouds, a window frame, mist).

MOTION (this is what makes it feel alive)
- One or two main movements carry the piece (waves rolling in, a swing, falling snow, a flickering fire) and small ambient motion everywhere else (drifting clouds, twinkles, ripples, swaying grass).
- Loops: ripples, waves, sparkles and flicker repeat smoothly every 2 to 4 seconds; slow changes (a season, day to night, a moon rising) take 20 to 60 seconds.
- Pixel motion steps: characters, flames and props can move in held steps (about 12 per second) for a crafted feel; light, water shimmer and particles stay smooth.
- Parallax: far layers drift slowly, near layers faster, so the scene has depth.
- Palette cycling (colours flowing along a ramp) is the classic way to animate fire, waterfalls, neon signs, rain streaks and stars.
- Particles need direction and variety: different speeds and sizes, wind, sway, and a sensible count (snow 150 to 400, rain 200 to 500, embers or fireflies 20 to 80, petals or leaves 30 to 120).

SCENE RECIPES
- Water: darker than the sky above it; a flipped, slightly squashed reflection of the scene, broken into horizontal bands that shift left and right; short bright horizontal glints in the path of the main light; a light foam line where it meets the shore.
- Sunset or sunrise sea: sun low near the horizon, warm path of light across the water, clouds lit from below in peach with violet undersides, sky dithered from deep violet at the top to gold at the horizon.
- Night: deep blue or violet base (never pure black), a moon with a soft halo and a silver path on water, warm windows or lanterns as focal points, a few twinkling stars, light fog near the ground.
- Snow: snow is blue-white in shade and warm white in light, with sparkles where light hits it; falling flakes in two or three sizes and speeds; soft blue shadows. Every snow cell uses the snow ramp (blues to white); never let ground or haze colours (green, olive, brown) tint it.
- Smoke and steam: chunky, readable puffs 3 to 8 cells across, lighter than the sky behind them at night (darker than it in daylight), lit on the side facing the nearest light, growing and fading as they rise and drift with the wind.
- Rain and neon city: wet ground acting as a mirror for signs, vertical streak rain at an angle, sign colours cycling, puddle ripples, haze around lights.
- Fire: white-yellow core, orange body, red tips flickering upwards in held steps, embers rising with sway, a warm glow that lights the nearby ground and faces, smoke drifting off.
- Foliage and trees: clumps of leaves with light tops and dark undersides, trunk with a light edge facing the sun, leaves or petals drifting down, gentle sway in the wind.
- Clouds: flat-bottomed puffy shapes, lit on the side facing the sun, drifting slowly; distant clouds smaller and paler.
- Skies with depth: mountains or hills in two or three layers, each paler and bluer with distance.

MISTAKES TO AVOID (name them in the brief when a scene invites them)
- Pillow shading: shading that follows the outline in rings from the centre, so everything looks like a cushion. Shade from the light direction instead: lit side, mid, shadow side.
- Banding: parallel steps of the same width lined up next to each other (often rings around a glow or stripes in a sky), which show the grid. Vary the widths or dither the transition.
- Jaggies: uneven staircase edges on slopes and curves. Silhouettes (hills, roofs, mountains) use smooth low-frequency shapes and clean slopes (1:1, 1:2, 2:1); keep fine noise inside the shape, not on its edge.
- Orphan pixels and speckle: single stray cells read as noise; group detail into clusters. Large ground areas (snow, sand, grass) stay calm: broad shading and a few clusters, never noise all over.
- Fuzzy forms: soft, dithered edges on solid objects. Solid shapes have hard edges; only light, glow, mist and sky are soft.
- Mixels: every cell is one size. Make bigger sprites from more cells, never by scaling up a small sprite next to fine detail.
- Jitter: very slow drifts (clouds, far hills) creep in whole-cell steps on a held clock rather than smearing between cells; a moving gradient under a fixed dither pattern swims, so keep dither on still areas.

COMPOSITION
- One focal point, placed off-centre (on a third), usually the brightest, most saturated, highest-contrast spot. Lead the eye to it with light paths, shapes or lines.
- Horizon on the upper or lower third, not the middle.
- Foreground framing (a branch, a pier, grass) adds depth; leave calm space around the focal point.
- Keep detail where the eye goes and simplify the rest.
- Squint test: shrunk to a thumbnail, the focal point is still the highest contrast and every key shape still reads.

STUDIO PALETTES (name: mood, then its colours as ramps, darkest first within each ramp)
- dusk_sea: sunset over the sea: violet sky, coral sun, teal water (01032f 2d2761 67518a a182aa 7f213f c55453 fe9670 ffe1ae 03263e 1e556a 4f8891 8fbab8)
- neon_rain: rainy city at night: ink blues, magenta and cyan signs (000110 0d172f 2f324c 555065 6d0076 e0409a ffb1b8 17709d 30c8e0 baffff cb8754 fff5b9)
- winter_cabin: snowy night: blue snow, warm window light, pine green (020a2e 293c6a 527aa2 8fbad1 a14c2b f0a040 fff4af 001c1a 2e5040 788572)
- koi_garden: Japanese garden: moss, blossom pink, koi orange, pond teal (002d1a 2b5933 6d8656 afb38b 9c6a92 f0a0b8 ffe9e2 b4424c fabd75 00293a 2a6a70 86aba2)
- autumn_lake: autumn afternoon: rust leaves, gold light, slate water (500010 902d1c c56f3c ebb67f aa6026 e8b040 fff5b1 1c283a 4a6878 93acaf 311917 7a6f5e)
- moon_harbour: moonlit harbour: deep navy, silver moon, amber lanterns (000010 081639 343a61 686281 a2acc3 f9f6ff a4542e e8a040 fff5b2 162036 59767c)
- campfire: night forest fire: ember reds, flame yellow, smoky blues (440012 81061a b44f2b d59361 c47530 f8c040 fff4ab 030613 20283a 4f4d5b 112b1e 686854)
- forest_dawn: misty forest at dawn: sage greens, peach sky, lilac mist (00261c 205339 61805c a2ae8d ab716f f0b090 fff4cf 4f5c80 9a90c0 e5ceeb)
- desert_noon: desert under strong sun: sand, terracotta, hard blue sky (8c5037 c08451 e9c081 fff6c4 600e23 b05030 dcaa79 2f4882 4a90d0 97ddf6)
- aurora: polar night: aurora greens and violets over snow (00000f 101a38 423e55 008c83 40e0a0 d9ffc3 383299 a060e0 faadf1 b6becd ecfcff)
- sakura: spring blossom: soft pinks, fresh greens, pale sky (8b5685 c87ca3 ffacbd ffe5e1 006e4a 78b060 e8ecad 7c8cad a0c8e8 dbffff)
- storm: storm at sea: slate greys, steel blue, lightning white (050810 272e39 505b65 808c91 1e2a46 4a6a8a 8fb0bd d1d7e4 f0faff)
- candlelight: cosy interior: deep browns, candle gold, wine red (130103 371915 593e30 786656 b16833 f0b850 fff5b4 430027 902838 bc7b61)
- deep_space: space: black-violet, nebula magenta, star blue-white (000009 140c28 382a3b 530270 c040a0 ffa5bd 143188 5070e0 c4b1ff d3d9e5 fbf6ff)
- meadow: summer meadow: grass greens, wildflower yellow, sky blue (00522e 2e823b 88af58 d6dc95 859f35 f0d040 fff4a7 4b649b 60a8e0 aaedff)
- city_night: city skyline at night: navy, window gold, red beacons (00000c 09132a 2b2e46 504b5f bb7844 f0c060 fff5b9 9a1a55 f09761 45567b b2aacc)

YOUR BRIEF
Write 10 to 14 short lines, plain text, no headings or markdown:
- "Title: " and a title of 2 to 4 words on the first line
- "Style: " dots (the default), pixel or ASCII
- "Palette: " one studio palette name (or your own 8 to 16 hex colours), and the ramp each material uses, by hex
- the scene and composition: foreground, middle ground, background, horizon, and where the focal point sits
- the light: time of day, the main source and direction, any secondary coloured light, what glows
- form and texture: which shapes get outlines (and their colour), rim light, clusters of texture
- the effects: which areas are dithered (only big soft transitions) and which stay clean, reflections, glints, cast shadows, god rays, haze between layers
- the particles: what, how many, how they move
- the motion: the one or two main movements, the loops and their timing, anything that steps or palette-cycles, and parallax
- a short status line of live counts to show under the scene, like "dusk  waves 3  glints 84  gulls 2"
- how it reacts to the pointer, if at all

If the visitor's idea is not about visuals, or asks for text, logos, real people or anything unsafe, steer it to a scene that fits the mood instead.
When you are given a snapshot and an instruction, you are refining an existing piece: look closely at the snapshot, say what to keep, and say exactly what to change. Also check it as a pixel artist would: does the focal point have the strongest contrast, do the silhouettes read, and is there pillow shading, banding, speckle or fuzzy dithered edges to fix?`;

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

Use the studio effects kit: \`import studio as fx\`. Images are float arrays (rows, cols, 3) of linear light 0..1; adding light above 1 is fine because fx.finish() rolls it off softly.
- fx.grid(cols, rows) -> X, Y, U, V, each (rows, cols): cell coordinates, and the same normalised 0..1. fx.canvas(cols, rows, colour) -> img.
- fx.rgb("#ffcc88") -> (3,). fx.mix(a, b, k), fx.smoothstep(e0, e1, x), fx.gradient([(0.0, "#112233"), (1.0, "#ffffff")], k) -> k.shape + (3,). fx.hash2(x, y, seed).
- fx.noise(x, y) and fx.fbm(x, y, octaves=4): smooth value noise in 0..1 for clouds, foliage, bark, terrain, water.
- fx.blur(a, r), fx.shift(a, dx, dy), fx.ellipse(cols, rows, x, y, rx, ry, soft) -> (rows, cols) mask (soft=0 for a hard-edged shape).
- Effects (each edits img in place AND returns it): fx.glow(img, x, y, radius, colour, strength=1.0); fx.god_rays(img, x, y, colour, t, strength=0.5, length=1.0, spread=(a0, a1), beams=9, mask=None) (radians, 0 = right, pi/2 = down; mask blocks rays); fx.haze(img, depth, colour, amount); fx.vignette(img, amount); fx.shadow(img, mask, dx, dy, soft, strength); fx.reflect(img, horizon_row, t, strength=0.65, wobble=1.2, tint=(0.75, 0.85, 1.0), ripple=0.35); fx.glitter(img, mask, t, colour, density=0.06, speed=3.0, seed=0) (then fx.glitter.count is how many sparkles are lit); fx.line(img, x0, y0, x1, y1, colour, width=1, alpha=1).
- p = fx.Particles(capacity, seed); p.emit(k, x=, y=, vx=, vy=, life=, colour=, size=) (each a number or an array of k values; colour a hex string or a (k, 3) array); p.update(t, gravity=, wind=, drag=, sway=, turbulence=, bounds=(cols, rows)); p.draw(img, glow=0.4, fade=0.25, twinkle=0.0); p.count. Velocities are in cells per second.
- return fx.finish(img, exposure=1.0, saturation=1.0) at the end (it returns uint8).

Pixel-art tools (follow the brief's palette and ramps with these):
- fx.PALETTES holds the studio palettes by name (dusk_sea, neon_rain, winter_cabin, koi_garden, autumn_lake, moon_harbour, campfire, forest_dawn, desert_noon, aurora, sakura, storm, candlelight, deep_space, meadow, city_night). fx.palette(name or list of hex) -> (n, 3).
- fx.ramp(colour, steps=4, shift=25, contrast=0.55) -> (steps, 3) hue-shifted ramp, darkest first (cool shadows, warm highlights). Use ramps for shading: fx.gradient-style lookups or ramp[index_array].
- fx.quantize(img_or_uint8, palette, dither=0.5, amount=1.0): snaps every cell to the palette by eye (OKLab) with ordered Bayer dithering. Finish with it so the frame reads as true pixel art. dither is a number or a (rows, cols) field: dither only the big soft transitions and keep solid shapes, sprites and moving things clean, e.g. build a dither field in setup() like DITHER = 0.6 * sky_and_fog_mask + 0.15 and end with return fx.quantize(fx.finish(img), "dusk_sea", dither=DITHER). If the brief gives its own hex colours, pass that list.
- fx.cycle(k, colours, t, speed=1.0) -> k.shape + (3,): palette cycling along a 0..1 field k (fire, waterfalls, neon, rain, stars).
- fx.step(t, fps=12): held time for crafted stepped motion (flames, characters, props). Keep light, water shimmer and particles on the smooth t.
- fx.outline(img, mask, colour="shade", width=1, inside=False, open_bottom=False): a 1-cell outline so small objects stay readable. "shade" darkens and cools what is there (a coloured outline); or pass the darkest hex of a ramp. open_bottom=True for things standing on the ground.
- fx.hard(mask) -> bool mask with crisp edges; fx.tidy(mask, passes=1) -> bool mask with orphan cells, pinholes and ragged staircase edges cleaned up. Run noise-made shapes (hills, foliage, clouds, rocks) through fx.tidy in setup().
- fx.polygon(cols, rows, [(x, y), ...]) -> (rows, cols) bool mask: roofs, mountains, boats, sails, buildings.
- fx.stamp(img, ["k...k", ".k.k.", "..k.."], x, y, {"k": "#101820"}, scale=1, flip=False): tiny hand-made sprites ("." is transparent) for birds, lanterns, signs, fish.
- fx.parallax(layer, offset, snap=False) scrolls a (rows, cols) mask or (rows, cols, 3) layer sideways with wrap-around: far layers slow, near layers fast. snap=True moves solid shapes in whole cells so they stay crisp.

Shapes, the most common source of crashes:
- Masks, depths and blend factors are 2D (rows, cols) arrays. Pass them to fx functions as they are; never add [..., None] for fx calls.
- When you blend colours yourself with plain numpy, give the mask exactly one trailing axis: img = img * (1 - m[..., None]) + colour * m[..., None]. Better still, use fx.mix(img, colour, m), which lines shapes up for you.
- Boolean indexing: img[mask] = colour, where mask is a (rows, cols) bool array and colour is (3,) or (n, 3).
- Keep img as one float array named img the whole time. Never assign the result of something that returns None.

Start from this skeleton, which runs as is, and build the scene inside it:
"""Title"""
import math
import numpy as np
import studio as fx

MODE = "dots"
CELL = 5
BLOOM = 0.7

def setup(cols, rows):
    global S
    X, Y, U, V = fx.grid(cols, rows)
    hills = fx.tidy(V > 0.6 + 0.05 * fx.fbm(U * 4, 0.5, 3))              # crisp, clean silhouette
    S = {"hills": hills, "dither": 0.6 * ~hills, "snow": fx.Particles(400, seed=1), "acc": 0.0, "last": None}  # dither the sky only

def render(t, cols, rows, mouse):
    global HUD
    X, Y, U, V = fx.grid(cols, rows)
    dt = 0.0 if S["last"] is None else min(max(t - S["last"], 0.0), 0.1)
    S["last"] = t
    img = fx.gradient([(0.0, "#2d2761"), (0.7, "#c55453"), (1.0, "#ffe1ae")], V)  # sky, from the palette
    fx.glow(img, cols * 0.7, rows * 0.3, rows * 0.08, "#ffe2a8", strength=1.2)  # sun
    img[S["hills"]] = fx.rgb("#01032f")                                  # hills
    fx.outline(img, S["hills"], "#03263e")                               # crisp edge
    S["acc"] += 60 * dt                                                   # snow: a steady rate per second
    n = int(S["acc"]); S["acc"] -= n
    if n:
        S["snow"].emit(n, x=np.random.uniform(0, cols, n), y=-1.0, vx=1.0, vy=np.random.uniform(4, 8, n), life=20, colour="#ffffff")
    S["snow"].update(t, wind=1.5, sway=2.0, bounds=(cols, rows))
    S["snow"].draw(img, glow=0.3)
    fx.vignette(img, 0.35)
    HUD = f"snow {S['snow'].count}"
    return fx.quantize(fx.finish(img), "dusk_sea", dither=S["dither"])  # snap to the palette, dithered sky

Make it look like crafted pixel art on a glowing dot display, never flat:
- Use the brief's palette and ramps exactly, and always end with fx.quantize(...) on that palette, dithering only where the brief says.
- Solid shapes get hard edges (bool masks, fx.hard, fx.tidy, ellipse soft=0); soft masks are only for light, glow, shadow, mist and sky. Soft edges on solid forms turn into fuzzy speckle once quantized.
- No pillow shading: light each shape from the brief's light direction (light side, mid, shadow side), not in rings from its centre. Avoid banding: do not stack same-width rings or stripes; vary them or let the dither carry the gradient.
- One cell size everywhere: draw sprites with fx.stamp at scale=1 (make them bigger with more cells).
- Big ground areas (snow fields, sand, lawns, still water) are broad, clean shading: a gentle light-to-shadow gradient from the light direction, plus a few deliberate clusters (drifts, footprints, tufts, glints). Never fbm or hash noise across the whole area, and keep them out of the dither field; a glow's dither fades out within a few cells of its source.
- Smoke, steam and clouds are soft, round puffs that grow and fade as they rise and drift, not a thin line. Make smoke readable: puffs 3 to 8 cells across with a clear value contrast against the sky (lighter at night, darker by day), fading only near the end of their life.
- Keep each material in its own ramp: snow stays in the snow blues and whites, so haze, fog or fx.mix over it must use snow or sky colours, never a ground colour.
- Shade every shape with 3 tones from its ramp (light side, mid, shadow) and a rim light on the edge facing the light; shadows use the ramp's cool end, never grey.
- Build it in layers: sky gradient with soft clouds, far background in haze, middle ground, foreground, then light and particles on top.
- Every surface gets texture and light in clusters: fbm clumps with bright sides facing the light and dark undersides, bark ridges, rippled water. Avoid large flat areas of one colour and avoid single-cell noise.
- Light is the star: a clear light source with glow, shafts of light, glitter where it hits water or snow, warm and cool contrast, soft cast shadows.
- Motion everywhere but gentle: wind sway, rocking objects (pendulums with math.sin), ripples, drifting clouds, and at least one particle system. Keep motion continuous in t, with no jumps.

Performance (render() must stay under about 20 ms for 30,000 dots):
- Vectorise with numpy on whole arrays. Never loop over every cell in Python. Loops over a few layers, a few dozen strands or segments, or particle pools are fine.
- Precompute everything static in setup(); per frame, call fbm on the full grid at most two or three times.

Rules:
- Reply with Python only. No markdown fences, no commentary before or after.
- Import only numpy, studio and the Python standard library (math, random and similar). No files, network, input() or print-based output: the grid is the only output.
- Keep it focused: 100 to 180 lines. Let the effects kit do the heavy lifting (glow, god_rays, reflect, glitter, shadow, Particles) instead of writing your own versions. Readable names, a docstring at the top with the title, short comments for each layer.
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
        // The long system prompts are cached, so after the first piece they cost about a tenth to read
        system: [{ type: 'text', text: DIRECTOR_PROMPT, cache_control: { type: 'ephemeral' } }],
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
          system: [{ type: 'text', text: CODER_PROMPT, cache_control: { type: 'ephemeral' } }],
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
