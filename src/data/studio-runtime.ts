// The studio's sandbox page. Every piece is a Python sketch that runs in the browser on Pyodide
// (CPython compiled to WebAssembly) with numpy, inside:
//
//   - an <iframe sandbox="allow-scripts"> with an opaque origin: no cookies, storage or access to the site
//   - a CSP that only allows loading Pyodide's own files from /pyodide/ on this site, and nothing else
//   - a Web Worker, so a slow or endless loop in the sketch can't freeze the page (it gets stopped)
//
// The sketch draws a grid of cells. render() returns an RGB colour per cell and, in ASCII mode, a
// character per cell. The default "dots" mode draws every cell as a small round LED-like dot with a
// soft bloom around bright ones (the look of the reel that inspired the studio); "pixel" draws
// square cells and "ascii" draws characters.
//
// Sketch contract (worker/studio.ts tells the coder agent the same):
//   MODE = "dots" | "pixel" | "ascii"   CELL = cell size in CSS pixels   RAMP = characters, darkest first
//   BLOOM = 0..1 glow strength (dots mode)   HUD = optional status line drawn under the scene
//   def setup(cols, rows): ...   (optional, runs on start and on resize)
//   def render(t, cols, rows, mouse) -> rgb  or  (rgb, chars)
//     rgb: (rows, cols, 3) array of 0-255 values (floats that all fit 0-1 are scaled up);  chars: (rows, cols) indices into RAMP
//     mouse: (x, y, down) in cell coordinates, or None
// Sketches can `import studio as fx`: the effects kit in presets/studio_fx.py (light rays, water
// reflections, glitter, shadows, haze, particles, noise).

import FX_SOURCE from './presets/studio_fx.py?raw';

const PRELUDE = String.raw`
import sys, types
import numpy as np

_ns = {}
_size = (0, 0)

def _studio_install_fx(source):
    mod = types.ModuleType("studio")
    mod.__file__ = "studio.py"
    exec(compile(source, "studio.py", "exec"), mod.__dict__)
    sys.modules["studio"] = mod

def _studio_exec(source):
    code = compile(source, "sketch.py", "exec")
    _ns.clear()
    _ns["__name__"] = "__main__"
    _ns["fx"] = sys.modules.get("studio")
    exec(code, _ns)
    if "render" not in _ns:
        raise NameError("the sketch must define render(t, cols, rows, mouse)")

def _studio_config():
    return {
        "mode": str(_ns.get("MODE", "dots")),
        "cell": float(_ns.get("CELL", 5 if str(_ns.get("MODE", "dots")) == "dots" else 10)),
        "bloom": float(_ns.get("BLOOM", 0.6)),
        "ramp": str(_ns.get("RAMP", " .:-=+*#%@")),
        "dim": float(_ns.get("BACKGROUND_DIM", 0.38)),
    }

def _studio_frame(t, cols, rows, mx, my, down):
    global _size
    if (cols, rows) != _size:
        _size = (cols, rows)
        if "setup" in _ns:
            _ns["setup"](cols, rows)
    mouse = (mx, my, bool(down)) if mx >= 0 else None
    result = _ns["render"](t, cols, rows, mouse)
    rgb, chars = (result[0], result[1] if len(result) > 1 else None) if isinstance(result, tuple) else (result, None)
    if rgb is None:
        raise ValueError("render() returned None: end it with  return fx.finish(img)")
    rgb = np.asarray(rgb)
    while rgb.ndim > 3 and 1 in rgb.shape[2:]:  # stray size-1 axes, e.g. (rows, cols, 1, 3)
        rgb = np.squeeze(rgb, axis=2 + list(rgb.shape[2:]).index(1))
    if rgb.ndim == 2:  # greyscale
        rgb = np.repeat(rgb[..., None], 3, axis=2)
    if rgb.ndim == 3 and rgb.shape[:2] == (cols, rows) and (cols, rows) != (rows, cols):
        rgb = rgb.transpose(1, 0, 2)  # built as (cols, rows) by mistake
    if rgb.dtype.kind == "f" and rgb.size and float(np.nanmax(rgb)) <= 1.0:
        rgb = rgb * 255.0  # floats in 0-1
    rgb = np.ascontiguousarray(np.broadcast_to(np.clip(np.nan_to_num(rgb), 0, 255).astype(np.uint8), (rows, cols, 3)))
    out = rgb.tobytes()
    if chars is not None:
        ch = np.clip(np.asarray(chars), 0, 255).astype(np.uint8)
        out += np.ascontiguousarray(np.broadcast_to(ch, (rows, cols))).tobytes()
    return out

def _studio_hud():
    return str(_ns.get("HUD", "") or "")[:160]
`;

// Runs in the Web Worker.
const WORKER = String.raw`
let py = null, frameFn = null, hudFn = null;
function fmt(err) {
  const text = String((err && err.message) || err);
  const lines = text.trim().split('\n');
  let line = null;
  for (const l of lines) { const m = l.match(/File "sketch\.py", line (\d+)/); if (m) line = m[1]; }
  const last = lines[lines.length - 1];
  return (line ? 'line ' + line + ': ' : '') + last;
}
self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      importScripts(m.base + 'pyodide.js');
      py = await loadPyodide({ indexURL: m.base, fullStdLib: false });
      postMessage({ type: 'status', text: 'Loading numpy…' });
      await py.loadPackage('numpy', { messageCallback: () => {} });
      py.runPython(m.prelude);
      py.globals.get('_studio_install_fx')(m.fx);
      postMessage({ type: 'status', text: 'Running the sketch…' });
      py.globals.get('_studio_exec')(m.source);
      const cfg = py.globals.get('_studio_config')();
      const config = cfg.toJs({ dict_converter: Object.fromEntries });
      cfg.destroy();
      frameFn = py.globals.get('_studio_frame');
      hudFn = py.globals.get('_studio_hud');
      postMessage({ type: 'ready', config });
    } catch (err) {
      postMessage({ type: 'error', message: fmt(err) });
    }
  } else if (m.type === 'frame' && frameFn) {
    try {
      const t0 = performance.now();
      const out = frameFn(m.t, m.cols, m.rows, m.mx, m.my, m.down ? 1 : 0);
      const bytes = out.toJs();
      out.destroy();
      postMessage({ type: 'frame', bytes, hud: hudFn(), ms: performance.now() - t0, cols: m.cols, rows: m.rows }, [bytes.buffer]);
    } catch (err) {
      postMessage({ type: 'error', message: fmt(err) });
    }
  }
};
`;

// Runs in the sandboxed page: owns the canvas, the pointer and the frame loop.
const PAGE = String.raw`
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d', { alpha: false });
const grid = document.createElement('canvas');       // one pixel per cell
const gctx = grid.getContext('2d');
const glowCv = document.createElement('canvas');     // bright cells only, blurred, for bloom
const glowCtx = glowCv.getContext('2d');
const glowBlur = document.createElement('canvas');
const glowBlurCtx = glowBlur.getContext('2d');
const soft = document.createElement('canvas');       // blurred copy of the grid, between the dots
const softCtx = soft.getContext('2d');
const big = document.createElement('canvas');        // the scene at full size, cut into dots
const bctx = big.getContext('2d');
const pointer = { x: null, y: null, down: false };
let config = null, cellPx = 10, cols = 0, rows = 0, image = null, glowImg = null, dotFill = null;
let started = 0, watchdog = 0, dead = false, hud = '', fps = 0, lastFrameAt = 0;
const colorCache = new Map();

function report(message) { parent.postMessage({ studio: 'error', message: String(message) }, '*'); }
function status(text) { parent.postMessage({ studio: 'status', text }, '*'); }

function fit() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  if (!config) return;
  const dots = config.mode === 'dots';
  const cap = dots ? 40000 : 24000;
  cellPx = Math.max(dots ? 4 : 3, Math.round(config.cell * dpr));
  cols = Math.ceil(canvas.width / cellPx);
  rows = Math.ceil(canvas.height / cellPx);
  while (cols * rows > cap) { cellPx++; cols = Math.ceil(canvas.width / cellPx); rows = Math.ceil(canvas.height / cellPx); }
  grid.width = glowCv.width = glowBlur.width = soft.width = cols;
  grid.height = glowCv.height = glowBlur.height = soft.height = rows;
  big.width = cols * cellPx; big.height = rows * cellPx;
  image = gctx.createImageData(cols, rows);
  glowImg = glowCtx.createImageData(cols, rows);
  // One round dot per cell: a solid core with a soft rim, like an LED matrix
  const tile = document.createElement('canvas');
  tile.width = tile.height = cellPx;
  const t = tile.getContext('2d');
  const c = cellPx / 2, r = cellPx * 0.47;
  const g = t.createRadialGradient(c, c, 0, c, c, r);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.72, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  t.fillStyle = g;
  t.beginPath(); t.arc(c, c, r, 0, Math.PI * 2); t.fill();
  dotFill = bctx.createPattern(tile, 'repeat');
  ctx.font = '600 ' + Math.round(cellPx * 1.08) + 'px ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.imageSmoothingEnabled = false;
}
addEventListener('resize', fit);
addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
addEventListener('pointerdown', (e) => { pointer.down = true; pointer.x = e.clientX; pointer.y = e.clientY; });
addEventListener('pointerup', () => { pointer.down = false; });
addEventListener('pointerleave', () => { pointer.down = false; });

function splash(text) {
  fit();
  ctx.fillStyle = '#0b0d0f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const s = Math.round(14 * Math.min(devicePixelRatio || 1, 2));
  ctx.font = s + 'px ui-monospace, Menlo, Consolas, monospace';
  ctx.fillStyle = '#8a929b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
}

function drawDots(bytes) {
  const n = cols * rows, d = image.data, gd = glowImg.data;
  for (let i = 0, j = 0, k = 0; i < n; i++, j += 3, k += 4) {
    const r = bytes[j], g = bytes[j + 1], b = bytes[j + 2];
    d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
    // Bloom only from the bright cells: suns, lanterns, sparkles, embers
    const lum = 0.3 * r + 0.59 * g + 0.11 * b;
    const w = lum > 150 ? Math.min(1, (lum - 150) / 90) : 0;
    gd[k] = r * w; gd[k + 1] = g * w; gd[k + 2] = b * w; gd[k + 3] = 255;
  }
  gctx.putImageData(image, 0, 0);
  glowCtx.putImageData(glowImg, 0, 0);
  const W = cols * cellPx, H = rows * cellPx;
  // A dim, blurred copy fills the gaps between the dots with the scene's own colour
  softCtx.filter = 'blur(1px)';
  softCtx.clearRect(0, 0, cols, rows);
  softCtx.drawImage(grid, 0, 0);
  softCtx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#040506';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.2;
  ctx.drawImage(soft, 0, 0, W, H);
  // The dots: the grid scaled up with hard edges, then cut out by the round-dot pattern
  bctx.globalCompositeOperation = 'copy';
  bctx.imageSmoothingEnabled = false;
  bctx.drawImage(grid, 0, 0, W, H);
  bctx.globalCompositeOperation = 'destination-in';
  bctx.fillStyle = dotFill;
  bctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.drawImage(big, 0, 0);
  // Bloom: blurred bright cells added on top as light
  const bloom = Math.max(0, Math.min(1, config.bloom));
  if (bloom > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    glowBlurCtx.clearRect(0, 0, cols, rows);
    glowBlurCtx.filter = 'blur(1.5px)';
    glowBlurCtx.drawImage(glowCv, 0, 0);
    glowBlurCtx.filter = 'none';
    ctx.globalAlpha = 0.5 * bloom;
    ctx.drawImage(glowCv, 0, 0, W, H);
    ctx.globalAlpha = 0.6 * bloom;
    ctx.drawImage(glowBlur, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }
}

function drawCells(bytes) {
  const n = cols * rows;
  const ascii = config.mode === 'ascii' && bytes.length >= n * 4;
  const dim = ascii ? config.dim : 1;
  const d = image.data;
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    d[i * 4] = bytes[j] * dim; d[i * 4 + 1] = bytes[j + 1] * dim; d[i * 4 + 2] = bytes[j + 2] * dim; d[i * 4 + 3] = 255;
  }
  gctx.putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(grid, 0, 0, cols * cellPx, rows * cellPx);
  if (!ascii) return;
  ctx.font = '600 ' + Math.round(cellPx * 1.08) + 'px ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ramp = config.ramp, last = ramp.length - 1, half = cellPx / 2;
  for (let y = 0, i = 0; y < rows; y++) {
    const cy = y * cellPx + half;
    for (let x = 0; x < cols; x++, i++) {
      const ch = ramp[Math.min(bytes[n * 3 + i], last)];
      if (ch === ' ') continue;
      // Quantise colours a little so the style cache stays small
      const r = bytes[i * 3] & 0xfc, g = bytes[i * 3 + 1] & 0xfc, b = bytes[i * 3 + 2] & 0xfc;
      const key = (r << 16) | (g << 8) | b;
      let style = colorCache.get(key);
      if (!style) { style = 'rgb(' + r + ',' + g + ',' + b + ')'; if (colorCache.size < 20000) colorCache.set(key, style); }
      ctx.fillStyle = style;
      ctx.fillText(ch, x * cellPx + half, cy);
    }
  }
}

function drawHud() {
  const dpr = canvas.width / innerWidth;
  const s = Math.round(11 * dpr), pad = Math.round(10 * dpr);
  ctx.font = s + 'px ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace';
  ctx.textBaseline = 'bottom';
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 4 * dpr;
  ctx.fillStyle = 'rgba(225,232,220,0.82)';
  if (hud) { ctx.textAlign = 'left'; ctx.fillText(hud, pad, canvas.height - pad); }
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(225,232,220,0.55)';
  ctx.fillText('python · ' + Math.round(fps) + ' fps', canvas.width - pad, canvas.height - pad);
  ctx.shadowBlur = 0;
}

function draw(bytes) {
  if (bytes.length < cols * rows * 3) return;
  if (config.mode === 'dots') drawDots(bytes); else drawCells(bytes);
  drawHud();
}

const worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })));
const FRAME_MS = 1000 / 30;
let lastAsk = 0, pending = null;
function ask(limitMs) {
  if (dead) return;
  const dpr = canvas.width / innerWidth;
  const mx = pointer.x === null ? -1 : (pointer.x * dpr) / cellPx;
  const my = pointer.y === null ? -1 : (pointer.y * dpr) / cellPx;
  lastAsk = performance.now();
  // Time advances on a steady 30fps clock, so motion stays even when a frame takes a little longer
  const t = Math.round((lastAsk - started) / FRAME_MS) * FRAME_MS / 1000;
  worker.postMessage({ type: 'frame', t, cols, rows, mx, my, down: pointer.down });
  watchdog = setTimeout(() => {
    dead = true;
    worker.terminate();
    report('Python took more than ' + Math.round(limitMs / 1000) + ' seconds to draw one frame, so it was stopped. Make render() faster (use numpy on whole arrays, not Python loops over every cell).');
  }, limitMs);
}
function present() {
  if (pending) { draw(pending); pending = null; }
}
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'status') { splash(m.text); status(m.text); }
  else if (m.type === 'error') { clearTimeout(watchdog); dead = true; report(m.message); }
  else if (m.type === 'ready') {
    clearTimeout(watchdog);
    config = m.config;
    fit();
    status('');
    started = performance.now();
    ask(8000);
  } else if (m.type === 'frame') {
    clearTimeout(watchdog);
    // Tell the page once that the piece is on screen, so its progress bar can finish
    if (!lastFrameAt) parent.postMessage({ studio: 'running' }, '*');
    const now = performance.now();
    if (lastFrameAt) fps = fps ? fps * 0.9 + 100 / (now - lastFrameAt) : 1000 / (now - lastFrameAt);
    lastFrameAt = now;
    hud = m.hud || '';
    // A frame drawn for the old size (the window was resized meanwhile) is skipped
    if (m.cols === cols && m.rows === rows) { pending = m.bytes; requestAnimationFrame(present); }
    // Ask for the next frame right away, but no faster than 30 a second
    const wait = Math.max(0, FRAME_MS - (now - lastAsk));
    setTimeout(() => ask(4000), wait);
  }
};
worker.onerror = (e) => { dead = true; report(e.message || 'The Python worker failed to start'); };

addEventListener('message', (e) => {
  if (!e.data || e.data.studio !== 'snapshot') return;
  const max = e.data.max || 1024, scale = Math.min(1, max / canvas.width);
  const out = document.createElement('canvas');
  out.width = Math.round(canvas.width * scale); out.height = Math.round(canvas.height * scale);
  const o = out.getContext('2d');
  o.imageSmoothingEnabled = scale < 1;
  o.drawImage(canvas, 0, 0, out.width, out.height);
  parent.postMessage({ studio: 'snapshot', id: e.data.id, url: out.toDataURL(e.data.type || 'image/jpeg', 0.92) }, '*');
});

splash('Starting Python…');
// Loading Python, numpy and running the sketch's top level must finish within 45 seconds
watchdog = setTimeout(() => {
  dead = true;
  worker.terminate();
  report('The sketch did not start within 45 seconds, so it was stopped. Check for a loop at the top level of the code.');
}, 45000);
worker.postMessage({ type: 'init', base: PYODIDE_BASE, prelude: PRELUDE_SRC, fx: FX_SRC, source: SKETCH_SRC });
`;

/** Builds the sandboxed page for one Python sketch. `origin` is this site's origin (Pyodide lives at /pyodide/). */
export function sandboxDoc(source: string, origin: string): string {
  const base = `${origin}/pyodide/`;
  // JSON is valid JavaScript; escaping "<" keeps "</script>" in a sketch from closing the tag.
  const js = (value: string) => JSON.stringify(value).replace(/</g, '\\u003c');
  const csp = [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'wasm-unsafe-eval' ${base} blob:`,
    'worker-src blob:',
    `connect-src ${base}`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
  ].join('; ');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b0d0f}canvas{display:block;width:100vw;height:100vh;touch-action:none;image-rendering:pixelated}</style>
</head><body><canvas id="c"></canvas><script>
const PYODIDE_BASE = ${js(base)};
const PRELUDE_SRC = ${js(PRELUDE)};
const SKETCH_SRC = ${js(source)};
const FX_SRC = ${js(FX_SOURCE)};
const WORKER_SRC = ${js(WORKER)};
${PAGE}
</script></body></html>`;
}
