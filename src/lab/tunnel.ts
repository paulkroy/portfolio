import * as THREE from 'three';
import { hasWebGL, lerp, loop, reduceMotion, token } from './util';

const RINGS = 14;
const PER_RING = 8;
const RADIUS = 5;
// Big screens laid lengthwise down the tunnel, so their text reads level as you fly past
const TILE_W = 4.6;
const TILE_H = TILE_W * 0.625; // screenshots are 1440×900
const SPACING = TILE_W + 0.6;

export function initTunnel(root: HTMLElement) {
  if (!hasWebGL()) return;
  const stage = root.querySelector<HTMLElement>('.stage')!;
  const canvas = root.querySelector('canvas')!;
  const speedLabel = root.querySelector<HTMLElement>('[data-speed]')!;
  const urls: string[] = JSON.parse(root.dataset.images || '[]');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const bg = new THREE.Color(token('--bg') || '#0b0d0f');
  renderer.setClearColor(bg);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(bg, 8, RINGS * SPACING * 0.8);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 200);

  const loader = new THREE.TextureLoader();
  const textures = urls.map((u) => {
    const t = loader.load(u);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  });
  const accent = ['#f2b544', '#50c878', '#5ccfff'];
  const materials = textures.length
    ? textures.map((map) => new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }))
    : accent.map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
  const plane = new THREE.PlaneGeometry(TILE_W, TILE_H);

  const rings: THREE.Group[] = [];
  let n = 0;
  for (let r = 0; r < RINGS; r++) {
    const ring = new THREE.Group();
    for (let k = 0; k < PER_RING; k++) {
      // Every other ring is offset half a screen, like brickwork
      const a = ((k + (r % 2) * 0.5) / PER_RING) * Math.PI * 2;
      const tile = new THREE.Mesh(plane, materials[n++ % materials.length]);
      tile.position.set(Math.cos(a) * RADIUS, Math.sin(a) * RADIUS, 0);
      // Face the tunnel's axis, with the image's width running down the tunnel
      const zAxis = new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0);
      const x = new THREE.Vector3(0, 0, Math.cos(a) >= 0 ? 1 : -1);
      const y = new THREE.Vector3().crossVectors(zAxis, x);
      tile.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, zAxis));
      ring.add(tile);
    }
    ring.position.z = -r * SPACING;
    rings.push(ring);
    scene.add(ring);
  }

  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  new ResizeObserver(resize).observe(stage);

  // Speed: a slow cruise, plus boosts from scrolling and dragging that decay
  let boost = 0;
  let lastScroll = scrollY;
  addEventListener('scroll', () => {
    boost = Math.min(boost + Math.abs(scrollY - lastScroll) * 0.02, 14);
    lastScroll = scrollY;
  }, { passive: true });
  let dragX: number | null = null;
  const look = { x: 0, y: 0 };
  stage.addEventListener('pointerdown', (e) => { dragX = e.clientX; });
  addEventListener('pointerup', () => { dragX = null; });
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    look.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
    look.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
    if (dragX !== null) {
      boost = Math.min(boost + Math.abs(e.clientX - dragX) * 0.05, 14);
      dragX = e.clientX;
    }
  });

  let z = 0;
  loop(stage, (dt) => {
    boost *= Math.pow(0.25, dt);
    const speed = (reduceMotion ? 0 : 2.2) + boost;
    z -= speed * dt;
    camera.position.set(lerp(camera.position.x, look.x * 0.5, 0.05), lerp(camera.position.y, -look.y * 0.35, 0.05), z);
    camera.fov = lerp(camera.fov, 62 + boost * 2, 0.1);
    camera.updateProjectionMatrix();
    // Rings that pass behind the camera jump to the far end
    for (const ring of rings) {
      if (ring.position.z > z + SPACING) ring.position.z -= RINGS * SPACING;
    }
    speedLabel.textContent = (speed / 2.2).toFixed(1);
    renderer.render(scene, camera);
  });
}
