// The studio's sandbox page. Every piece is a Python sketch that runs in the browser on Pyodide
// (CPython compiled to WebAssembly) with numpy, inside:
//
//   - an <iframe sandbox="allow-scripts"> with an opaque origin: no cookies, storage or access to the site
//   - a CSP that only allows loading Pyodide's own files from /pyodide/ on this site, and nothing else
//   - a Web Worker, so a slow or endless loop in the sketch can't freeze the page (it gets stopped)
//
// The sketch draws a grid of cells. render() returns an RGB colour per cell and, in ASCII mode, a
// character per cell. The page draws the grid at whole device pixels with no smoothing, which is
// what keeps it crisp.
//
// Sketch contract (worker/studio.ts tells the coder agent the same):
//   MODE = "ascii" | "pixel"     CELL = cell size in CSS pixels     RAMP = characters, darkest first
//   def setup(cols, rows): ...   (optional, runs on start and on resize)
//   def render(t, cols, rows, mouse) -> rgb  or  (rgb, chars)
//     rgb: (rows, cols, 3) array of 0-255 values (floats that all fit 0-1 are scaled up);  chars: (rows, cols) indices into RAMP
//     mouse: (x, y, down) in cell coordinates, or None

const PRELUDE = String.raw`
import numpy as np

_ns = {}
_size = (0, 0)

def _studio_exec(source):
    code = compile(source, "sketch.py", "exec")
    _ns.clear()
    _ns["__name__"] = "__main__"
    exec(code, _ns)
    if "render" not in _ns:
        raise NameError("the sketch must define render(t, cols, rows, mouse)")

def _studio_config():
    return {
        "mode": str(_ns.get("MODE", "ascii")),
        "cell": float(_ns.get("CELL", 10)),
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
    rgb = np.asarray(rgb)
    if rgb.dtype.kind == "f" and rgb.size and float(rgb.max()) <= 1.0:
        rgb = rgb * 255.0  # floats in 0-1
    rgb = np.ascontiguousarray(np.broadcast_to(np.clip(rgb, 0, 255).astype(np.uint8), (rows, cols, 3)))
    out = rgb.tobytes()
    if chars is not None:
        ch = np.clip(np.asarray(chars), 0, 255).astype(np.uint8)
        out += np.ascontiguousarray(np.broadcast_to(ch, (rows, cols))).tobytes()
    return out
`;

// Runs in the Web Worker.
const WORKER = String.raw`
let py = null, frameFn = null;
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
      postMessage({ type: 'status', text: 'Running the sketch…' });
      py.globals.get('_studio_exec')(m.source);
      const cfg = py.globals.get('_studio_config')();
      const config = cfg.toJs({ dict_converter: Object.fromEntries });
      cfg.destroy();
      frameFn = py.globals.get('_studio_frame');
      postMessage({ type: 'ready', config });
    } catch (err) {
      postMessage({ type: 'error', message: fmt(err) });
    }
  } else if (m.type === 'frame' && frameFn) {
    try {
      const out = frameFn(m.t, m.cols, m.rows, m.mx, m.my, m.down ? 1 : 0);
      const bytes = out.toJs();
      out.destroy();
      postMessage({ type: 'frame', bytes }, [bytes.buffer]);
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
const grid = document.createElement('canvas');
const gctx = grid.getContext('2d');
const pointer = { x: null, y: null, down: false };
let config = null, cellPx = 10, cols = 0, rows = 0, image = null, started = 0, watchdog = 0, dead = false;
const colorCache = new Map();

function report(message) { parent.postMessage({ studio: 'error', message: String(message) }, '*'); }
function status(text) { parent.postMessage({ studio: 'status', text }, '*'); }

function fit() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  if (!config) return;
  cellPx = Math.max(3, Math.round(config.cell * dpr));
  cols = Math.ceil(canvas.width / cellPx);
  rows = Math.ceil(canvas.height / cellPx);
  while (cols * rows > 24000) { cellPx++; cols = Math.ceil(canvas.width / cellPx); rows = Math.ceil(canvas.height / cellPx); }
  grid.width = cols; grid.height = rows;
  image = gctx.createImageData(cols, rows);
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

function draw(bytes) {
  const n = cols * rows;
  if (bytes.length < n * 3) return;
  const ascii = config.mode !== 'pixel' && bytes.length >= n * 4;
  const dim = ascii ? config.dim : 1;
  const d = image.data;
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    d[i * 4] = bytes[j] * dim; d[i * 4 + 1] = bytes[j + 1] * dim; d[i * 4 + 2] = bytes[j + 2] * dim; d[i * 4 + 3] = 255;
  }
  gctx.putImageData(image, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(grid, 0, 0, cols * cellPx, rows * cellPx);
  if (!ascii) return;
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

const worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })));
let lastAsk = 0;
function ask(limitMs) {
  if (dead) return;
  const dpr = canvas.width / innerWidth;
  const mx = pointer.x === null ? -1 : (pointer.x * dpr) / cellPx;
  const my = pointer.y === null ? -1 : (pointer.y * dpr) / cellPx;
  lastAsk = performance.now();
  worker.postMessage({ type: 'frame', t: (lastAsk - started) / 1000, cols, rows, mx, my, down: pointer.down });
  watchdog = setTimeout(() => {
    dead = true;
    worker.terminate();
    report('Python took more than ' + Math.round(limitMs / 1000) + ' seconds to draw one frame, so it was stopped. Make render() faster (use numpy on whole arrays, not Python loops over every cell).');
  }, limitMs);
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
    draw(m.bytes);
    // Aim for about 30 frames a second; a slower sketch just runs at its own pace
    const wait = Math.max(0, 33 - (performance.now() - lastAsk));
    setTimeout(() => requestAnimationFrame(() => ask(4000)), wait);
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
worker.postMessage({ type: 'init', base: PYODIDE_BASE, prelude: PRELUDE_SRC, source: SKETCH_SRC });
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
const WORKER_SRC = ${js(WORKER)};
${PAGE}
</script></body></html>`;
}
