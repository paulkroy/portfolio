import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { hasWebGL, lerp, loop, reduceMotion, scrollProgress } from './util';

const vert = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uSize;
  uniform vec3 uMouse;
  attribute vec4 aRand; // xyz: direction it flies off in, w: delay
  varying float vFade;
  varying float vMix;

  void main() {
    float t = clamp(uProgress * 1.7 - aRand.w * 0.7, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vec3 p = position;
    vec3 swirl = vec3(
      sin(p.y * 1.7 + uTime * 0.9),
      sin(p.z * 1.9 + uTime * 0.7),
      sin(p.x * 1.5 + uTime * 1.1)
    );
    p += (aRand.xyz * 7.0 + swirl * 2.5) * t;
    p += swirl * 0.03; // a faint shimmer even when whole

    // Push away from the pointer
    vec3 d = p - uMouse;
    float f = smoothstep(1.6, 0.0, length(d));
    p += normalize(d + 0.0001) * f * 0.9;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * (1.0 + t * 1.5) / -mv.z;
    vFade = 1.0 - t * 0.75;
    vMix = clamp(aRand.w + t, 0.0, 1.0);
  }
`;

const frag = /* glsl */ `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying float vFade;
  varying float vMix;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.1, d) * vFade;
    gl_FragColor = vec4(mix(uColorA, uColorB, vMix), a);
  }
`;

export function initParticles(root: HTMLElement) {
  if (!hasWebGL()) return;
  const stage = root.querySelector<HTMLElement>('.stage')!;
  const canvas = root.querySelector('canvas')!;
  const pct = root.querySelector<HTMLElement>('[data-p-pct]')!;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 0, 11);

  const count = matchMedia('(max-width: 700px)').matches ? 70_000 : 150_000;
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(new THREE.TorusKnotGeometry(2.2, 0.62, 300, 48, 2, 3))).build();
  const positions = new Float32Array(count * 3);
  const rand = new Float32Array(count * 4);
  const v = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    sampler.sample(v);
    positions.set([v.x, v.y, v.z], i * 3);
    // Fly outward from the centre, with some randomness
    dir.copy(v).normalize().add(new THREE.Vector3().randomDirection().multiplyScalar(0.8)).normalize();
    // Particles at the top go first, so it reads as crumbling rather than exploding
    const delay = Math.min(1, Math.max(0, 0.5 - v.y / 6 + (Math.random() - 0.5) * 0.35));
    rand.set([dir.x, dir.y, dir.z, delay], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));

  const uniforms = {
    uProgress: { value: 0 },
    uTime: { value: 0 },
    uSize: { value: 22 },
    uMouse: { value: new THREE.Vector3(99, 99, 99) },
    uColorA: { value: new THREE.Color('#f2b544') },
    uColorB: { value: new THREE.Color('#5ccfff') },
  };
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, transparent: true, depthWrite: false, blending: document.documentElement.dataset.theme === 'light' ? THREE.NormalBlending : THREE.AdditiveBlending }),
  );
  scene.add(points);

  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.position.z = w < h ? 11 * (h / w) * 0.6 : 11;
    camera.updateProjectionMatrix();
    uniforms.uSize.value = 22 * renderer.getPixelRatio() * Math.min(1, w / 900 + 0.3);
  };
  resize();
  new ResizeObserver(resize).observe(stage);

  // The pointer is projected onto the plane through the knot's centre
  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const target = new THREE.Vector3(99, 99, 99);
  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    raycaster.ray.intersectPlane(plane, target);
    // The knot spins, so move the pointer into its local space
    points.worldToLocal(target);
  });
  stage.addEventListener('pointerleave', () => target.set(99, 99, 99));

  let progress = 0;
  loop(stage, (dt, time) => {
    const p = scrollProgress(root);
    progress = lerp(progress, p, 0.08);
    uniforms.uProgress.value = progress;
    uniforms.uTime.value = reduceMotion ? 0 : time;
    uniforms.uMouse.value.lerp(target, 0.15);
    if (!reduceMotion) points.rotation.y += dt * 0.12;
    points.rotation.x = 0.3 + progress * 0.6;
    pct.textContent = String(Math.round(p * 100));
    renderer.render(scene, camera);
  });
}
