import { clamp, easeInOut, lerp } from './util';

export function initClip(root: HTMLElement) {
  const rows = [...root.querySelectorAll<HTMLElement>('.row')].map((row) => ({ row, stage: row.querySelector<HTMLElement>('.stage')!, p: 0 }));
  const frame = () => {
    for (const r of rows) {
      const rect = r.row.getBoundingClientRect();
      if (rect.bottom < -innerHeight || rect.top > innerHeight * 2) continue;
      // Open over the first 70% of the row's scroll, then hold
      const raw = clamp((-rect.top + innerHeight * 0.3) / ((rect.height - innerHeight) * 0.7 + innerHeight * 0.3));
      r.p = lerp(r.p, easeInOut(raw), 0.15);
      r.stage.style.setProperty('--p', r.p.toFixed(4));
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
