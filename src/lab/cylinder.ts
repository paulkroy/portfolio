import { lerp, loop, reduceMotion } from './util';

export function initCylinder(root: HTMLElement) {
  const drum = root.querySelector<HTMLElement>('.drum')!;
  const cards = [...drum.querySelectorAll<HTMLElement>('.card')];
  const n = cards.length;
  const step = 360 / n;

  const layout = () => {
    const w = drum.offsetWidth;
    // Radius so neighbouring cards sit edge to edge with a small gap
    const radius = (w * 1.08) / 2 / Math.tan(Math.PI / n);
    drum.style.setProperty('--step', `${step}deg`);
    drum.style.setProperty('--radius-3d', `${radius}px`);
    drum.dataset.radius = String(radius);
  };
  layout();
  new ResizeObserver(layout).observe(root);

  let angle = 0;
  let target = 0;
  let velocity = 0;
  let dragging = false;
  let startX = 0;
  let moved = 0;
  let lastX = 0;

  root.addEventListener('pointerdown', (e) => {
    dragging = true;
    startX = lastX = e.clientX;
    moved = 0;
    velocity = 0;
  });
  addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    moved = Math.max(moved, Math.abs(e.clientX - startX));
    target += dx * 0.12;
    velocity = dx * 0.12;
  });
  addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    // Throw: carry the last movement forward, then settle on the nearest card
    target = Math.round((target + velocity * 12) / step) * step;
  });
  // A drag shouldn't open the card under the pointer
  root.addEventListener('click', (e) => { if (moved > 6) e.preventDefault(); }, true);
  // Horizontal wheel and trackpad swipes spin it; vertical scroll is left alone
  root.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    target -= e.deltaX * 0.08;
    clearTimeout(snap);
    snap = setTimeout(() => (target = Math.round(target / step) * step), 160);
  }, { passive: false });
  let snap = 0 as unknown as ReturnType<typeof setTimeout>;
  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') target = Math.round(target / step) * step + step;
    else if (e.key === 'ArrowRight') target = Math.round(target / step) * step - step;
    else return;
    e.preventDefault();
  });

  let idle = 0;
  loop(root, (dt) => {
    idle = dragging ? 0 : idle + dt;
    if (!reduceMotion && idle > 3 && !root.matches(':hover, :focus-within')) target -= dt * 6;
    angle = reduceMotion ? target : lerp(angle, target, dragging ? 0.35 : 0.08);
    const radius = Number(drum.dataset.radius);
    drum.style.transform = `translateZ(${-radius}px) rotateY(${angle}deg)`;
    // Fade cards as they turn away
    cards.forEach((c, i) => {
      const a = (((i * step + angle) % 360) + 540) % 360 - 180;
      c.style.opacity = String(Math.max(0.15, Math.cos((a * Math.PI) / 180)));
    });
  });
}
