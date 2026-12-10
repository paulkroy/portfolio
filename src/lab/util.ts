// Shared helpers for the Lab demos.

export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** 0 when the element's top reaches the top of the viewport, 1 when its bottom reaches the bottom. */
export function scrollProgress(el: HTMLElement): number {
  const r = el.getBoundingClientRect();
  const span = r.height - innerHeight;
  return span <= 0 ? 0 : clamp(-r.top / span);
}

/** Calls tick(dt, time) every frame while the element is on screen. */
export function loop(el: Element, tick: (dt: number, time: number) => void) {
  let visible = false;
  let raf = 0;
  let last = 0;
  const frame = (now: number) => {
    const dt = Math.min((now - (last || now)) / 1000, 1 / 20);
    last = now;
    tick(dt, now / 1000);
    if (visible) raf = requestAnimationFrame(frame);
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    cancelAnimationFrame(raf);
    if (visible) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  }).observe(el);
}

/** Reads a CSS custom property from the root, so demos follow the light/dark theme. */
export const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** True when WebGL is available. Demos fall back to a static note when it isn't. */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
