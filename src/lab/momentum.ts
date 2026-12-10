import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { hasWebGL, loop, reduceMotion } from './util';

const COUNT = 90;
const RADIUS = 0.62; // collision radius of one piece

export function initMomentum(root: HTMLElement) {
  if (!hasWebGL()) return;
  const canvas = root.querySelector('canvas')!;
  const clicks = root.querySelector<HTMLElement>('[data-clicks]')!;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 16);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(4, 6, 8);
  scene.add(key);
  const rimLight = new THREE.DirectionalLight(0xf2b544, 1.5);
  rimLight.position.set(-6, -3, -4);
  scene.add(rimLight);

  // One cross = three rounded bars through the same centre
  const bar = (x: number, y: number, z: number) => new RoundedBoxGeometry(x, y, z, 3, 0.12);
  const geometry = mergeGeometries([bar(1.2, 0.38, 0.38), bar(0.38, 1.2, 0.38), bar(0.38, 0.38, 1.2)]);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 });
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT);
  scene.add(mesh);

  const palette = ['#ede8dc', '#ede8dc', '#1a1d21', '#1a1d21', '#f2b544', '#50c878'].map((c) => new THREE.Color(c));
  const pos: THREE.Vector3[] = [];
  const vel: THREE.Vector3[] = [];
  const rot: THREE.Quaternion[] = [];
  const spin: THREE.Vector3[] = [];
  for (let i = 0; i < COUNT; i++) {
    pos.push(new THREE.Vector3().randomDirection().multiplyScalar(2 + Math.random() * 6));
    vel.push(new THREE.Vector3());
    rot.push(new THREE.Quaternion().random());
    spin.push(new THREE.Vector3().randomDirection().multiplyScalar(0.3));
    mesh.setColorAt(i, palette[i % palette.length]);
  }

  const resize = () => {
    const w = root.clientWidth, h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the cluster a similar size on narrow screens
    camera.position.z = w < h ? 16 * (h / w) * 0.75 : 16;
    camera.updateProjectionMatrix();
  };
  resize();
  new ResizeObserver(resize).observe(root);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovering = false;
  const toNdc = (e: PointerEvent) => {
    const r = root.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };

  const push = (center: THREE.Vector3, dir: THREE.Vector3, strength: number, reach: number) => {
    for (let i = 0; i < COUNT; i++) {
      const d = pos[i].clone().sub(center);
      const dist = d.length();
      if (dist > reach) continue;
      const fall = 1 - dist / reach;
      d.normalize().multiplyScalar(strength * fall).addScaledVector(dir, strength * 0.6 * fall);
      vel[i].add(d);
      spin[i].add(new THREE.Vector3().randomDirection().multiplyScalar(strength * fall * 0.8));
    }
  };

  root.addEventListener('pointerdown', (e) => {
    toNdc(e);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(mesh)[0];
    const point = hit ? hit.point : raycaster.ray.at(camera.position.z, new THREE.Vector3());
    push(point, raycaster.ray.direction, hit ? 14 : 8, hit ? 4 : 3);
    clicks.textContent = String(Number(clicks.textContent) + 1);
  });
  // Dragging across the cluster shoves pieces gently
  let lastShove = 0;
  root.addEventListener('pointermove', (e) => {
    hovering = true;
    if (e.buttons !== 1 && e.pointerType !== 'mouse') return;
    const now = performance.now();
    if (now - lastShove < 30) return;
    lastShove = now;
    toNdc(e);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObject(mesh)[0];
    if (hit) push(hit.point, raycaster.ray.direction, e.buttons === 1 ? 3 : 1.2, 1.6);
  });
  root.addEventListener('pointerleave', () => { hovering = false; });

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  let idleKick = 0;

  const tick = (dt: number) => {
    // A gentle kick now and then keeps it moving when nobody is touching it
    idleKick += dt;
    if (!hovering && !reduceMotion && idleKick > 3.5) {
      idleKick = 0;
      const p = pos[Math.floor(Math.random() * COUNT)];
      push(p, new THREE.Vector3(0, 0, -1), 6, 3);
    }

    for (let i = 0; i < COUNT; i++) {
      // Spring toward the centre, plus damping
      vel[i].addScaledVector(pos[i], -2.2 * dt);
      vel[i].multiplyScalar(Math.pow(0.12, dt));
      spin[i].multiplyScalar(Math.pow(0.35, dt));
    }
    // Sphere collisions so the cluster packs instead of collapsing to a point
    for (let i = 0; i < COUNT; i++) {
      for (let j = i + 1; j < COUNT; j++) {
        const d = pos[j].clone().sub(pos[i]);
        const dist = d.length();
        const min = RADIUS * 2;
        if (dist > 0 && dist < min) {
          d.multiplyScalar((min - dist) / dist / 2);
          pos[i].sub(d);
          pos[j].add(d);
          const rel = vel[j].clone().sub(vel[i]).dot(d);
          if (rel < 0) {
            const n = d.clone().normalize().multiplyScalar(rel * 0.5 / d.length());
            vel[i].add(n);
            vel[j].sub(n);
          }
        }
      }
    }
    for (let i = 0; i < COUNT; i++) {
      pos[i].addScaledVector(vel[i], dt);
      const s = spin[i].length() + 0.15;
      axis.copy(spin[i]).add(new THREE.Vector3(Math.sin(i), Math.cos(i), 0.3)).normalize();
      q.setFromAxisAngle(axis, s * dt);
      rot[i].premultiply(q);
      mesh.setMatrixAt(i, m.compose(pos[i], rot[i], one));
    }
    mesh.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
  };
  loop(root, tick);
}
