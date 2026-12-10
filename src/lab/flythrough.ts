import { easeInOut, lerp, scrollProgress, clamp } from './util';

export function initFlythrough(root: HTMLElement) {
  const track = root.querySelector<HTMLElement>('.track')!;
  const pct = root.querySelector<HTMLElement>('[data-fly-pct]')!;
  let current = 0;

  const frame = () => {
    const target = scrollProgress(root);
    current = lerp(current, target, 0.12);
    const p = current;
    // Fly along the floor for most of the scroll, then tip the last panel up to face the viewer
    const land = easeInOut(clamp((p - 0.8) / 0.2));
    const length = track.offsetHeight - track.lastElementChild!.clientHeight;
    const tilt = lerp(64, 0, land);
    const travel = -p * length;
    const lift = lerp(-160, 0, land);
    track.style.transform = `translate3d(0, ${travel}px, ${lift}px) rotateX(${tilt}deg)`;
    track.style.transformOrigin = `50% ${-travel + innerHeight * 0.05}px`;
    pct.textContent = String(Math.round(target * 100));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
