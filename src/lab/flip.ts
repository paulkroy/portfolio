import * as THREE from 'three';
import { clamp, easeInOut, hasWebGL, lerp, loop, reduceMotion } from './util';

// One pose per section: x position (-1 left … 1 right), turn, tilt, background
const poses = [
  { x: 0.45, turn: 0, tilt: 0.12, rx: 0, bg: '#f2b544' },
  { x: -0.45, turn: Math.PI * 1.0, tilt: -0.1, rx: 0, bg: '#9fe0b4' },
  { x: 0.45, turn: Math.PI * 2.0, tilt: 0.1, rx: 0, bg: '#a9dcf2' },
  { x: -0.45, turn: Math.PI * 2.5, tilt: 0, rx: 1.0, bg: '#f3c1a8' },
  { x: 0.45, turn: Math.PI * 4.0, tilt: 0.12, rx: 0, bg: '#f2b544' },
];

function drawLabel(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const g = c.getContext('2d')!;
  // Front half
  g.fillStyle = '#0b0d0f';
  g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = '#f2b544';
  g.fillRect(0, 760, 1024, 90);
  g.fillStyle = '#ede8dc';
  g.textAlign = 'center';
  g.font = "700 210px 'Geist Variable', system-ui, sans-serif";
  g.fillText('PR', 512, 470);
  g.font = "500 54px 'Geist Mono Variable', monospace";
  g.fillText('FRONTEND FUEL', 512, 580);
  g.fillStyle = '#0b0d0f';
  g.font = "600 44px 'Geist Mono Variable', monospace";
  g.fillText('BUILT IN MELBOURNE', 512, 820);
  // Back half: the fine print
  g.fillStyle = '#ede8dc';
  g.fillRect(1024, 0, 1024, 1024);
  g.fillStyle = '#0b0d0f';
  g.textAlign = 'left';
  g.font = "700 64px 'Geist Variable', system-ui, sans-serif";
  g.fillText('Ingredients', 1124, 260);
  g.font = "400 40px 'Geist Mono Variable', monospace";
  ['Astro 92%', 'TypeScript 5%', 'three.js 2%', 'Coffee 1%', '', 'Shake before deploying.', 'Best served at 60fps.'].forEach((l, i) =>
    g.fillText(l, 1124, 350 + i * 60),
  );
  g.fillStyle = '#50c878';
  g.fillRect(1024, 760, 1024, 90);
  return c;
}

export function initFlip(root: HTMLElement) {
  if (!hasWebGL()) return;
  const stage = root.querySelector<HTMLElement>('.stage')!;
  const canvas = root.querySelector('canvas')!;
  const blocks = [...root.querySelectorAll<HTMLElement>('.block')];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 12);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(3, 5, 6);
  scene.add(key);

  const labelTex = new THREE.CanvasTexture(drawLabel());
  labelTex.colorSpace = THREE.SRGBColorSpace;
  labelTex.anisotropy = 8;
  document.fonts.ready.then(() => { labelTex.image = drawLabel(); labelTex.needsUpdate = true; });
  const metal = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.3 });
  const can = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 3, 96, 1, true),
    new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.35, metalness: 0.2 }),
  );
  can.add(body);
  // Lids with a little rim
  for (const y of [1.5, -1.5]) {
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.93, 1, 0.14, 96), metal);
    lid.position.y = y + Math.sign(y) * 0.07;
    can.add(lid);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.045, 12, 96), metal);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = y + Math.sign(y) * 0.15;
    can.add(rim);
  }
  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.28), metal);
  tab.position.set(0, 1.66, 0.25);
  can.add(tab);
  scene.add(can);

  let halfWidth = 4;
  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = w < h ? 15 : 12;
    camera.updateProjectionMatrix();
    halfWidth = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
  };
  resize();
  new ResizeObserver(resize).observe(stage);

  const mobile = matchMedia('(max-width: 700px)');
  const bg = new THREE.Color();
  let p = 0;
  loop(stage, (_dt, time) => {
    // Which section are we in, and how far toward the next one?
    const mid = innerHeight / 2;
    let target = 0;
    blocks.forEach((b, i) => {
      const r = b.getBoundingClientRect();
      if (r.top <= mid) target = i + clamp((mid - r.top) / r.height - 0.5, 0, 1) * (i < blocks.length - 1 ? 1 : 0);
    });
    p = lerp(p, target, 0.1);
    const i = Math.min(Math.floor(p), poses.length - 1);
    const a = poses[i], b = poses[Math.min(i + 1, poses.length - 1)];
    const t = easeInOut(p - i);
    const x = mobile.matches ? 0 : lerp(a.x, b.x, t);
    can.position.x = x * halfWidth * 0.75;
    can.position.y = mobile.matches ? 1.2 : Math.sin(time * 1.2) * (reduceMotion ? 0 : 0.08);
    can.rotation.y = lerp(a.turn, b.turn, t) - 0.35;
    can.rotation.z = lerp(a.tilt, b.tilt, t);
    can.rotation.x = lerp(a.rx, b.rx, t) + Math.sin(t * Math.PI) * 0.25;
    bg.set(a.bg).lerp(new THREE.Color(b.bg), t);
    stage.style.setProperty('--flip-bg', `#${bg.getHexString()}`);
    renderer.render(scene, camera);
  });
}
