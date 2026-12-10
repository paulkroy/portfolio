// Hand-written starter sketches for the studio. They load instantly, cost nothing, and show
// visitors the kind of piece the agents make. Each follows the same contract as the agents'
// code (see CODER_PROMPT in worker/studio.ts): `canvas`, `pointer` and `onResize` are provided.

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

export const presets: Preset[] = [
  { title: 'Aurora', idea: 'Northern lights: green, blue and gold curtains of light shimmering over a starry sky', code: aurora },
  { title: 'Amber drift', idea: 'Thousands of amber particles drifting through a slowly turning flow field, leaving soft trails', code: flowField },
  { title: 'Ripple bloom', idea: 'Glowing neon rings that bloom across a dark pond, and wherever I click', code: rippleBloom },
];

export const ideaSuggestions = [
  'Ink drops blooming in water, indigo and coral',
  'A slow-breathing grid of dots that ripples away from my cursor',
  'Liquid chrome blobs merging and splitting under studio light',
  'A sunset made of thousands of tiny falling petals',
];
