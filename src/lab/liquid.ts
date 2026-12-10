import * as THREE from 'three';
import { hasWebGL, loop, reduceMotion } from './util';

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const frag = /* glsl */ `
  uniform sampler2D tTop;
  uniform sampler2D tBottom;
  uniform sampler2D tTrail;
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }

  void main() {
    float n = fbm(vUv * 5.0 + vec2(uTime * 0.25, -uTime * 0.18));
    float trail = texture2D(tTrail, vUv + (n - 0.5) * 0.04).r;
    float mask = smoothstep(0.38, 0.46, trail + (n - 0.5) * 0.35);
    // A thin bright rim where the liquid edge sits
    float rim = smoothstep(0.30, 0.40, trail + (n - 0.5) * 0.35) - mask;
    vec2 wobble = (n - 0.5) * 0.012 * vec2(mask);
    vec4 top = texture2D(tTop, vUv);
    vec4 bottom = texture2D(tBottom, vUv + wobble);
    vec3 col = mix(top.rgb, bottom.rgb, mask);
    col += rim * vec3(0.95, 0.71, 0.27) * 0.9;
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Draws one full-size layer of the demo to a canvas. */
function drawLayer(w: number, h: number, kind: 'top' | 'bottom'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const dark = kind === 'top';
  g.fillStyle = dark ? '#0b0d0f' : '#f2b544';
  g.fillRect(0, 0, w, h);

  // Faint grid
  g.strokeStyle = dark ? 'rgba(237,232,220,0.06)' : 'rgba(11,13,15,0.12)';
  g.lineWidth = Math.max(1, w / 1400);
  const step = w / 16;
  for (let x = step; x < w; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = step; y < h; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }

  const ink = dark ? '#ede8dc' : '#0b0d0f';
  const big = Math.min(w * 0.16, h * 0.3);
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  g.font = `700 ${big}px 'Geist Variable', system-ui, sans-serif`;
  g.letterSpacing = `${-big * 0.04}px`;
  const lines = dark ? ['PAUL', 'ROY'] : ['HAND', 'BUILT'];
  lines.forEach((line, i) => g.fillText(line, w * 0.06, h * 0.56 + i * big * 0.9));

  g.font = `500 ${Math.max(12, w * 0.013)}px 'Geist Mono Variable', ui-monospace, monospace`;
  g.letterSpacing = '0px';
  g.fillStyle = dark ? '#8a929b' : 'rgba(11,13,15,0.75)';
  const small = dark
    ? ['FRONTEND / FULL-STACK', 'MELBOURNE, AU', '37.81°S 144.96°E']
    : ['ASTRO · REACT · THREE.JS', 'CLOUDFLARE WORKERS', 'NO TEMPLATES'];
  small.forEach((s, i) => g.fillText(s, w * 0.06, h * 0.12 + i * w * 0.02));
  g.textAlign = 'right';
  g.fillText(dark ? 'MOVE TO REVEAL →' : '← THE LAYER UNDERNEATH', w * 0.94, h * 0.12);
  g.fillText(dark ? 'LAB / 01' : 'LIQUID CURSOR REVEAL', w * 0.94, h * 0.92);
  return c;
}

export function initLiquid(root: HTMLElement) {
  if (!hasWebGL()) { root.dataset.fallback = ''; return; }
  const canvas = root.querySelector('canvas')!;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const trail = document.createElement('canvas');
  const tg = trail.getContext('2d')!;
  const trailTex = new THREE.CanvasTexture(trail);
  const uniforms = {
    tTop: { value: null as THREE.Texture | null },
    tBottom: { value: null as THREE.Texture | null },
    tTrail: { value: trailTex },
    uTime: { value: 0 },
  };
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms })));

  let w = 0, h = 0;
  const resize = () => {
    w = root.clientWidth;
    h = root.clientHeight;
    renderer.setSize(w, h, false);
    const pr = renderer.getPixelRatio();
    uniforms.tTop.value?.dispose();
    uniforms.tBottom.value?.dispose();
    uniforms.tTop.value = new THREE.CanvasTexture(drawLayer(w * pr, h * pr, 'top'));
    uniforms.tBottom.value = new THREE.CanvasTexture(drawLayer(w * pr, h * pr, 'bottom'));
    trail.width = 256;
    trail.height = Math.round((256 * h) / w);
    tg.fillStyle = '#000';
    tg.fillRect(0, 0, trail.width, trail.height);
  };
  document.fonts.ready.then(resize);
  resize();
  new ResizeObserver(resize).observe(root);

  // Pointer position in 0..1 of the panel
  const pointer = { x: 0.5, y: 0.5, px: 0.5, py: 0.5, active: false, lastMove: -10 };
  root.addEventListener('pointermove', (e) => {
    const r = root.getBoundingClientRect();
    pointer.x = (e.clientX - r.left) / r.width;
    pointer.y = (e.clientY - r.top) / r.height;
    if (!pointer.active) { pointer.px = pointer.x; pointer.py = pointer.y; }
    pointer.active = true;
    pointer.lastMove = performance.now() / 1000;
  });
  root.addEventListener('pointerleave', () => { pointer.active = false; });

  const dab = (x: number, y: number, radius: number) => {
    const g = tg.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    tg.fillStyle = g;
    tg.beginPath();
    tg.arc(x, y, radius, 0, Math.PI * 2);
    tg.fill();
  };

  const tick = (_dt: number, time: number) => {
    uniforms.uTime.value = time;
    // Fade the trail a little each frame so the reveal closes behind the pointer
    tg.fillStyle = 'rgba(0,0,0,0.035)';
    tg.fillRect(0, 0, trail.width, trail.height);

    // With no pointer, a slow autopilot keeps the effect alive
    const idle = !pointer.active || time - pointer.lastMove > 2.5;
    if (idle && !reduceMotion) {
      pointer.x = 0.5 + Math.sin(time * 0.7) * 0.32;
      pointer.y = 0.5 + Math.sin(time * 1.1 + 1) * 0.25;
    }
    if (!idle || !reduceMotion) {
      const tw = trail.width, th = trail.height;
      const steps = 8;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        dab((pointer.px + (pointer.x - pointer.px) * t) * tw, (pointer.py + (pointer.y - pointer.py) * t) * th, tw * 0.07);
      }
    }
    pointer.px = pointer.x;
    pointer.py = pointer.y;
    trailTex.needsUpdate = true;
    renderer.render(scene, camera);
  };
  loop(root, tick);
}
