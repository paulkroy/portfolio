// Hand-written starter sketches for the studio. They load instantly, cost nothing, and show
// visitors the kind of piece the agents make. Each follows the same contract as the agents'
// code (see CODER_PROMPT in worker/studio.ts): `canvas`, `pointer` and `onResize` are provided.

import { hdPresets } from './studio-presets-hd';

export interface Preset {
  title: string;
  idea: string;
  code: string;
}

const flowField = String.raw`// Amber drift: particles riding a slowly turning flow field
const ctx = canvas.getContext('2d');
const palette = ['#f2b544', '#ffd27a', '#e07a3f', '#50c878', '#ede8dc'];
let particles = [];

function seed() {
  const count = Math.min(2200, Math.floor((canvas.width * canvas.height) / 900));
  particles = Array.from({ length: count }, () => spawn());
  ctx.fillStyle = '#0b0d0f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}
function spawn() {
  return {
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    life: 60 + Math.random() * 240,
    color: palette[(Math.random() * palette.length) | 0],
  };
}
function angleAt(x, y, t) {
  const s = 0.0016;
  return Math.sin(x * s + t * 0.21) * 2.1 + Math.cos(y * s * 1.3 - t * 0.17) * 2.1 + Math.sin((x + y) * s * 0.5 + t * 0.05);
}

onResize(seed);
seed();

function frame(ms) {
  const t = ms / 1000;
  const dpr = devicePixelRatio || 1;
  ctx.fillStyle = 'rgba(11, 13, 15, 0.045)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'lighter';
  for (const p of particles) {
    let a = angleAt(p.x, p.y, t);
    if (pointer.x !== null) {
      const dx = pointer.x * dpr - p.x, dy = pointer.y * dpr - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 40000 * dpr * dpr) a += Math.atan2(dy, dx) * 0.35;
    }
    const nx = p.x + Math.cos(a) * 1.4 * dpr;
    const ny = p.y + Math.sin(a) * 1.4 * dpr;
    ctx.strokeStyle = p.color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(nx, ny);
    ctx.stroke();
    p.x = nx; p.y = ny; p.life--;
    if (p.life < 0 || p.x < 0 || p.y < 0 || p.x > canvas.width || p.y > canvas.height) Object.assign(p, spawn());
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);`;

const rippleBloom = String.raw`// Ripple bloom: glowing rings that bloom on their own and wherever you click
const ctx = canvas.getContext('2d');
const hues = ['#5ccfff', '#f2b544', '#50c878', '#c58bff'];
const rings = [];
let last = 0;
let wasDown = false;

function add(x, y) {
  rings.push({ x, y, r: 0, speed: 0.6 + Math.random() * 0.8, color: hues[(Math.random() * hues.length) | 0] });
}

function frame(ms) {
  const dpr = devicePixelRatio || 1;
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = 'rgba(8, 10, 14, 0.18)';
  ctx.fillRect(0, 0, w, h);

  if (ms - last > 900) {
    last = ms;
    add(w * (0.2 + Math.random() * 0.6), h * (0.2 + Math.random() * 0.6));
  }
  if (pointer.down && !wasDown && pointer.x !== null) add(pointer.x * dpr, pointer.y * dpr);
  wasDown = pointer.down;

  const maxR = Math.hypot(w, h) * 0.45;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = rings.length - 1; i >= 0; i--) {
    const ring = rings[i];
    ring.r += ring.speed * dpr * (1 + ring.r / 200);
    const fade = 1 - ring.r / maxR;
    if (fade <= 0) { rings.splice(i, 1); continue; }
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, Math.max(0, ring.r - k * 14 * dpr), 0, Math.PI * 2);
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = fade * (0.55 - k * 0.15);
      ctx.lineWidth = (3 - k) * dpr;
      ctx.shadowColor = ring.color;
      ctx.shadowBlur = 24 * dpr * fade;
      ctx.stroke();
    }
  }
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);`;

const aurora = String.raw`// Aurora: layered light curtains in a fragment shader
const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
const vert = '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
const frag = [
  '#version 300 es',
  'precision highp float;',
  'uniform vec2 res; uniform float t; uniform vec2 mouse;',
  'out vec4 color;',
  'float wave(vec2 uv, float k, float speed, float off){',
  '  return sin(uv.x * k + t * speed + off) * 0.12 + sin(uv.x * k * 2.3 - t * speed * 0.7 + off) * 0.05;',
  '}',
  'void main(){',
  '  vec2 uv = gl_FragCoord.xy / res;',
  '  vec3 sky = mix(vec3(0.02, 0.03, 0.06), vec3(0.05, 0.04, 0.10), uv.y);',
  '  vec3 col = sky;',
  '  vec3 tints[3] = vec3[3](vec3(0.31, 0.78, 0.47), vec3(0.36, 0.81, 1.0), vec3(0.95, 0.71, 0.27));',
  '  for (int i = 0; i < 3; i++) {',
  '    float fi = float(i);',
  '    float center = 0.55 + fi * 0.08 + wave(uv + mouse * 0.05, 3.0 + fi, 0.25 + fi * 0.07, fi * 1.7);',
  '    float d = uv.y - center;',
  '    float band = exp(-d * d * 180.0) + exp(-max(d, 0.0) * 9.0) * 0.25 * step(0.0, d);',
  '    float shimmer = 0.75 + 0.25 * sin(uv.x * 90.0 + t * 2.0 + fi);',
  '    col += tints[i] * band * shimmer * 0.55;',
  '  }',
  '  float stars = step(0.9985, fract(sin(dot(floor(gl_FragCoord.xy / 2.0), vec2(12.9898, 78.233))) * 43758.5453));',
  '  col += stars * 0.6 * uv.y;',
  '  color = vec4(pow(col, vec3(0.9)), 1.0);',
  '}',
].join('\n');

function shader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, shader(gl.VERTEX_SHADER, vert));
gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, frag));
gl.linkProgram(prog);
gl.useProgram(prog);

const buf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
const loc = gl.getAttribLocation(prog, 'p');
gl.enableVertexAttribArray(loc);
gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

const uRes = gl.getUniformLocation(prog, 'res');
const uT = gl.getUniformLocation(prog, 't');
const uMouse = gl.getUniformLocation(prog, 'mouse');
let mx = 0, my = 0;

function frame(ms) {
  gl.viewport(0, 0, canvas.width, canvas.height);
  if (pointer.x !== null) {
    mx += ((pointer.x / innerWidth - 0.5) - mx) * 0.05;
    my += ((pointer.y / innerHeight - 0.5) - my) * 0.05;
  }
  gl.uniform2f(uRes, canvas.width, canvas.height);
  gl.uniform1f(uT, ms / 1000);
  gl.uniform2f(uMouse, mx, my);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);`;


const asciiSeasons = String.raw`// Lakeside seasons: a tree, a swing and a lake drawn in coloured ASCII, turning summer to autumn to winter
const ctx = canvas.getContext('2d');
const RAMP = ' .,:;-=+*%#@';
const SEASON_SECONDS = 9;
const seasons = [
  { sky: [[120, 190, 235], [205, 232, 245]], leaf: [[52, 140, 60], [120, 190, 70]], grass: [[70, 150, 60], [150, 200, 80]], lake: [40, 120, 170], fall: null },
  { sky: [[235, 150, 90], [250, 210, 150]], leaf: [[200, 80, 30], [245, 170, 50]], grass: [[190, 150, 50], [230, 200, 90]], lake: [50, 90, 130], fall: 'leaf' },
  { sky: [[110, 130, 160], [200, 210, 225]], leaf: [[200, 210, 225], [245, 248, 252]], grass: [[215, 225, 235], [250, 252, 255]], lake: [70, 100, 130], fall: 'snow' },
];

function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const mix = (a, b, k) => a + (b - a) * k;
const mixC = (a, b, k) => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const smooth = (k) => k * k * (3 - 2 * k);

let cell = 10, cols = 0, rows = 0, particles = [];
function layout() {
  const dpr = devicePixelRatio || 1;
  cell = Math.max(7, Math.round(Math.min(canvas.width, canvas.height) / 70)) ;
  cols = Math.ceil(canvas.width / cell);
  rows = Math.ceil(canvas.height / cell);
  ctx.font = '600 ' + Math.round(cell * 1.05) + 'px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  particles = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), s: 0.4 + Math.random() * 0.8, p: Math.random() * 6.28 }));
}
onResize(layout);
layout();

function sceneColor(u, v, t, S) {
  const sway = Math.sin(t * 0.9) * 0.012;
  // Canopy: a noisy blob across the top
  const cx = (u - 0.62) / 0.55, cy = (v - 0.08) / 0.32;
  const blob = cx * cx + cy * cy + (noise(u * 9 + sway * 20, v * 9) - 0.5) * 0.9;
  // Trunk on the right, leaning slightly
  const trunkX = 0.83 - (v - 0.8) * 0.06;
  const inTrunk = v > 0.12 && v < 0.82 && Math.abs(u - trunkX) < 0.022 + (v - 0.12) * 0.02;
  // Swing ropes hang from the branch and swing gently
  const swing = Math.sin(t * 1.3) * 0.035 * ((v - 0.28) / 0.34);
  const ropeL = 0.47 + swing, ropeR = 0.55 + swing;
  const onRope = v > 0.28 && v < 0.62 && (Math.abs(u - ropeL) < 0.006 || Math.abs(u - ropeR) < 0.006);
  const onSeat = Math.abs(v - 0.62) < 0.008 && u > ropeL - 0.01 && u < ropeR + 0.01;

  if (inTrunk) return [mixC([95, 62, 40], [140, 95, 60], noise(u * 40, v * 6)), 0.7];
  if (blob < 1) {
    const shade = noise(u * 22, v * 22 + t * 0.2);
    const sun = 0.5 + 0.5 * Math.sin(u * 30 + t * 1.5) * Math.sin(v * 25 - t);
    return [mixC(S.leaf[0], S.leaf[1], shade * 0.7 + sun * 0.3), 0.55 + shade * 0.45];
  }
  if (onRope) return [[120, 95, 70], 0.6];
  if (onSeat) return [[150, 105, 60], 0.9];
  if (v < 0.55) {
    const k = v / 0.55;
    const cloud = noise(u * 4 + t * 0.03, v * 8) > 0.72 ? 0.25 : 0;
    return [mixC(S.sky[0], S.sky[1], k), 0.45 + k * 0.2 + cloud];
  }
  if (v < 0.7) {
    const ripple = 0.5 + 0.5 * Math.sin(u * 60 + t * 2 + Math.sin(v * 80) * 2);
    const glint = ripple > 0.94 ? 0.35 : 0;
    return [mixC(S.lake, [230, 240, 250], glint), 0.35 + ripple * 0.25 + glint];
  }
  const blade = noise(u * 70 + Math.sin(t + v * 10) * 0.6, v * 18);
  return [mixC(S.grass[0], S.grass[1], blade), 0.45 + blade * 0.5];
}

let lastDraw = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  if (ms - lastDraw < 33) return;
  lastDraw = ms;
  const t = ms / 1000;
  const phase = (t / SEASON_SECONDS) % seasons.length;
  const i = Math.floor(phase), k = smooth(Math.min(1, Math.max(0, (phase - i - 0.75) / 0.25)));
  const A = seasons[i], B = seasons[(i + 1) % seasons.length];
  const S = {
    sky: [mixC(A.sky[0], B.sky[0], k), mixC(A.sky[1], B.sky[1], k)],
    leaf: [mixC(A.leaf[0], B.leaf[0], k), mixC(A.leaf[1], B.leaf[1], k)],
    grass: [mixC(A.grass[0], B.grass[0], k), mixC(A.grass[1], B.grass[1], k)],
    lake: mixC(A.lake, B.lake, k),
  };

  ctx.fillStyle = '#07090b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const [c, b] = sceneColor((x + 0.5) / cols, (y + 0.5) / rows, t, S);
      const ch = RAMP[Math.min(RAMP.length - 1, Math.max(1, Math.round(b * (RAMP.length - 1))))];
      // Each cell is a dim tile of its colour with a bright character on top
      ctx.fillStyle = 'rgb(' + (c[0] * 0.42 | 0) + ',' + (c[1] * 0.42 | 0) + ',' + (c[2] * 0.42 | 0) + ')';
      ctx.fillRect(x * cell, y * cell, cell, cell);
      ctx.fillStyle = 'rgb(' + Math.min(255, c[0] * 1.15 | 0) + ',' + Math.min(255, c[1] * 1.15 | 0) + ',' + Math.min(255, c[2] * 1.15 | 0) + ')';
      ctx.fillText(ch, x * cell + cell / 2, y * cell + cell / 2);
    }
  }

  // Falling leaves in autumn, snow in winter
  const fall = A.fall;
  if (fall) {
    for (const p of particles) {
      p.y += 0.0025 * p.s;
      p.x += Math.sin(t * 1.5 + p.p) * 0.0012 + (fall === 'leaf' ? 0.0008 : 0);
      if (p.y > 1) { p.y = 0; p.x = Math.random(); }
      if (p.x > 1) p.x = 0;
      ctx.fillStyle = fall === 'leaf' ? (p.p > 3 ? '#f0a040' : '#d0602a') : '#ffffff';
      ctx.fillText(fall === 'leaf' ? '%' : '*', p.x * canvas.width, p.y * canvas.height);
    }
  }
}
requestAnimationFrame(frame);`;

export const presets: Preset[] = [
  ...hdPresets,
  { title: 'Lakeside seasons', idea: 'A tree with a swing by a lake, drawn in coloured ASCII characters, drifting from summer to autumn to winter', code: asciiSeasons },
  { title: 'Aurora', idea: 'Northern lights: green, blue and gold curtains of light shimmering over a starry sky', code: aurora },
  { title: 'Amber drift', idea: 'Thousands of amber particles drifting through a slowly turning flow field, leaving soft trails', code: flowField },
  { title: 'Ripple bloom', idea: 'Glowing neon rings that bloom across a dark pond, and wherever I click', code: rippleBloom },
];

export const ideaSuggestions = [
  'A chrome sphere on a wet black floor in neon rain, with reflections and puddles',
  'Moonlit ocean waves rolling toward a lighthouse, with foam and fog',
  'A cosy cabin in falling snow, drawn in coloured ASCII characters',
  'Ink drops blooming in water, indigo and coral',
  'A slow-breathing grid of dots that ripples away from my cursor',
  'Liquid chrome blobs merging and splitting under studio light',
  'A sunset made of thousands of tiny falling petals',
];
