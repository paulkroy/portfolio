import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clamp, easeInOut, hasWebGL, lerp, loop, reduceMotion } from './util';

// One pose per section: x position (-1 left … 1 right), turn, tilt, background
const poses = [
  { x: 0.45, turn: 0, tilt: 0.12, rx: 0, bg: '#f2b544' },
  { x: -0.45, turn: Math.PI * 1.0, tilt: -0.1, rx: 0, bg: '#9fe0b4' },
  { x: 0.45, turn: Math.PI * 2.0, tilt: 0.1, rx: 0, bg: '#a9dcf2' },
  { x: -0.45, turn: Math.PI * 2.5, tilt: 0, rx: 1.0, bg: '#f3c1a8' },
  { x: 0.45, turn: Math.PI * 4.0, tilt: 0.12, rx: 0, bg: '#f2b544' },
];

const LABEL_W = 4096;
const LABEL_H = 2048;

/** The can's printed label, drawn at 4K so it stays sharp up close. Front half dark, back half light. */
function drawLabel(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = LABEL_W;
  c.height = LABEL_H;
  const g = c.getContext('2d')!;
  const half = LABEL_W / 2;
  const sans = "'Geist Variable', system-ui, sans-serif";
  const mono = "'Geist Mono Variable', ui-monospace, monospace";

  // Front: deep charcoal with a soft amber glow behind the mark
  const front = g.createLinearGradient(0, 0, 0, LABEL_H);
  front.addColorStop(0, '#16191d');
  front.addColorStop(1, '#0b0d0f');
  g.fillStyle = front;
  g.fillRect(0, 0, half, LABEL_H);
  const glow = g.createRadialGradient(half / 2, LABEL_H * 0.42, 0, half / 2, LABEL_H * 0.42, LABEL_H * 0.55);
  glow.addColorStop(0, 'rgba(242,181,68,0.28)');
  glow.addColorStop(1, 'rgba(242,181,68,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, half, LABEL_H);

  // Fine pinstripes
  g.strokeStyle = 'rgba(237,232,220,0.05)';
  g.lineWidth = 3;
  for (let x = 40; x < half; x += 56) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, LABEL_H); g.stroke(); }

  g.textAlign = 'center';
  g.fillStyle = '#ede8dc';
  g.font = `800 560px ${sans}`;
  g.letterSpacing = '-24px';
  g.fillText('PR', half / 2, LABEL_H * 0.5);
  g.letterSpacing = '18px';
  g.font = `600 92px ${mono}`;
  g.fillStyle = '#f2b544';
  g.fillText('FRONTEND FUEL', half / 2, LABEL_H * 0.62);
  g.font = `400 54px ${mono}`;
  g.fillStyle = 'rgba(237,232,220,0.6)';
  g.fillText('SPARKLING · 330 ML', half / 2, LABEL_H * 0.69);

  // Amber band with the tagline
  g.fillStyle = '#f2b544';
  g.fillRect(0, LABEL_H * 0.8, half, LABEL_H * 0.085);
  g.fillStyle = '#0b0d0f';
  g.font = `700 70px ${mono}`;
  g.letterSpacing = '14px';
  g.fillText('BUILT IN MELBOURNE', half / 2, LABEL_H * 0.86);
  g.fillStyle = 'rgba(237,232,220,0.5)';
  g.font = `500 48px ${mono}`;
  g.letterSpacing = '10px';
  g.fillText('37.81°S 144.96°E', half / 2, LABEL_H * 0.15);

  // Back: warm off-white with the fine print
  g.fillStyle = '#ede8dc';
  g.fillRect(half, 0, half, LABEL_H);
  g.textAlign = 'left';
  g.letterSpacing = '0px';
  const x0 = half + 300;
  g.fillStyle = '#0b0d0f';
  g.font = `800 150px ${sans}`;
  g.fillText('Ingredients', x0, LABEL_H * 0.26);
  g.fillRect(x0, LABEL_H * 0.29, 1300, 6);
  g.font = `400 78px ${mono}`;
  const rows: [string, string][] = [['Astro', '92%'], ['TypeScript', '5%'], ['three.js', '2%'], ['Coffee', '1%']];
  rows.forEach(([k, v], i) => {
    const y = LABEL_H * 0.37 + i * 112;
    g.textAlign = 'left';
    g.fillText(k, x0, y);
    g.textAlign = 'right';
    g.fillText(v, x0 + 1300, y);
  });
  g.textAlign = 'left';
  g.font = `400 60px ${mono}`;
  g.fillStyle = 'rgba(11,13,15,0.7)';
  g.fillText('Shake before deploying.', x0, LABEL_H * 0.66);
  g.fillText('Best served at 60fps.', x0, LABEL_H * 0.7);
  // Barcode
  for (let i = 0, x = x0 + 900; i < 38; i++) {
    const w = [6, 10, 16][(i * 7) % 3];
    g.fillStyle = '#0b0d0f';
    g.fillRect(x, LABEL_H * 0.6, w, 160);
    x += w + [8, 12, 6][(i * 5) % 3];
  }
  g.fillStyle = '#50c878';
  g.fillRect(half, LABEL_H * 0.8, half, LABEL_H * 0.085);
  return c;
}

/** Side profile of a drinks can, bottom to top, for LatheGeometry (radius 1 at the body). */
function canProfile(): THREE.Vector2[] {
  const pts: [number, number][] = [
    [0, -1.62], [0.5, -1.6], [0.66, -1.66], // domed base, pushed up inside
    [0.74, -1.74], [0.8, -1.75], [0.88, -1.72], // foot ring
    [0.97, -1.6], [1.0, -1.45], // bottom shoulder
    [1.0, 1.42], // straight body
    [0.97, 1.56], [0.9, 1.68], [0.84, 1.74], // neck
    [0.845, 1.8], [0.86, 1.83], [0.84, 1.86], [0.8, 1.84], // rolled lip
    [0.78, 1.76], [0.0, 1.76], // recessed lid
  ];
  return pts.map(([r, y]) => new THREE.Vector2(r, y));
}

/** A soft round shadow to sit under the can. */
function shadowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(0,0,0,0.45)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

export function initFlip(root: HTMLElement) {
  if (!hasWebGL()) return;
  const stage = root.querySelector<HTMLElement>('.stage')!;
  const canvas = root.querySelector('canvas')!;
  const blocks = [...root.querySelectorAll<HTMLElement>('.block')];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 12);
  // Studio reflections: a generated room environment gives the metal something to reflect
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 5, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 1.2);
  rim.position.set(-5, 2, -4);
  scene.add(rim);

  const labelTex = new THREE.CanvasTexture(drawLabel());
  labelTex.colorSpace = THREE.SRGBColorSpace;
  labelTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  labelTex.generateMipmaps = true;
  labelTex.minFilter = THREE.LinearMipmapLinearFilter;
  document.fonts.ready.then(() => { labelTex.image = drawLabel(); labelTex.needsUpdate = true; });

  const aluminium = new THREE.MeshPhysicalMaterial({ color: 0xd4d7dc, metalness: 1, roughness: 0.22, envMapIntensity: 1.1 });
  const can = new THREE.Group();
  // The shell: one lathed profile, so the base, shoulder, neck and lip are a single smooth surface
  can.add(new THREE.Mesh(new THREE.LatheGeometry(canProfile(), 160), aluminium));
  // The printed label sits on the straight part of the body, a hair proud of the metal
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(1.002, 1.002, 2.87, 160, 1, true),
    new THREE.MeshPhysicalMaterial({ map: labelTex, metalness: 0.25, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 }),
  );
  can.add(label);
  // Ring pull: a flat rounded plate with a finger hole
  const pull = new THREE.Shape();
  pull.absellipse(0, 0, 0.3, 0.2, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  hole.absellipse(0.06, 0, 0.15, 0.1, 0, Math.PI * 2, true, 0);
  pull.holes.push(hole);
  const tab = new THREE.Mesh(
    new THREE.ExtrudeGeometry(pull, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3, curveSegments: 48 }),
    aluminium,
  );
  tab.rotation.x = -Math.PI / 2;
  tab.position.set(0.12, 1.78, 0);
  can.add(tab);
  const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 12), aluminium);
  rivet.scale.y = 0.4;
  rivet.position.set(-0.12, 1.79, 0);
  can.add(rivet);
  scene.add(can);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -2.4;
  scene.add(shadow);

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
    shadow.position.x = can.position.x;
    shadow.position.y = can.position.y - 2.4;
    can.position.y = mobile.matches ? 1.2 : Math.sin(time * 1.2) * (reduceMotion ? 0 : 0.08);
    // -π/2 turns the middle of the front label toward the camera
    can.rotation.y = lerp(a.turn, b.turn, t) - Math.PI / 2 - 0.35;
    can.rotation.z = lerp(a.tilt, b.tilt, t);
    can.rotation.x = lerp(a.rx, b.rx, t) + Math.sin(t * Math.PI) * 0.25;
    bg.set(a.bg).lerp(new THREE.Color(b.bg), t);
    stage.style.setProperty('--flip-bg', `#${bg.getHexString()}`);
    renderer.render(scene, camera);
  });
}
