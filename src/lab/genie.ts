import { clamp, lerp, scrollProgress } from './util';

const posters = [
  { title: ['Boba', 'Ice Cream'], sub: 'Folio site for a dessert bar', bg: '#f2b544', ink: '#0b0d0f' },
  { title: ['Playful', 'Collective'], sub: 'Art direction and motion', bg: '#ede8dc', ink: '#0b0d0f' },
  { title: ['Night', 'Shift'], sub: 'Campaign microsite', bg: '#1d2a3a', ink: '#5ccfff' },
  { title: ['Green', 'Room'], sub: 'Booking platform', bg: '#50c878', ink: '#0b0d0f' },
  { title: ['Low', 'Tide'], sub: 'E-commerce, Shopify', bg: '#2a1f1a', ink: '#f2b544' },
  { title: ['Field', 'Notes'], sub: 'Editorial blog', bg: '#d9dfe5', ink: '#161a1f' },
];

function drawPoster(p: (typeof posters)[number], w: number, h: number, n: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = p.bg;
  g.fillRect(0, 0, w, h);
  // Big circle motif
  g.globalAlpha = 0.18;
  g.fillStyle = p.ink;
  g.beginPath();
  g.arc(w * 0.78, h * 0.3, w * 0.32, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
  g.fillStyle = p.ink;
  const size = w * 0.15;
  g.font = `italic 600 ${size}px Georgia, 'Times New Roman', serif`;
  p.title.forEach((t, i) => g.fillText(t, w * 0.07, h * 0.62 + i * size * 0.95));
  g.font = `500 ${w * 0.028}px 'Geist Mono Variable', ui-monospace, monospace`;
  g.fillText(p.sub.toUpperCase(), w * 0.07, h * 0.93);
  g.textAlign = 'right';
  g.fillText(String(n).padStart(2, '0'), w * 0.93, h * 0.1);
  return c;
}

export function initGenie(root: HTMLElement) {
  const stage = root.querySelector<HTMLElement>('.stage')!;
  const canvas = root.querySelector('canvas')!;
  const g = canvas.getContext('2d')!;
  let W = 0, H = 0, dpr = 1, cardW = 0, cardH = 0, gap = 0;
  let cards: HTMLCanvasElement[] = [];

  const resize = () => {
    dpr = Math.min(devicePixelRatio, 2);
    W = stage.clientWidth;
    H = stage.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    cardW = Math.min(W * 0.62, H * 0.75, 640);
    cardH = cardW * 0.72;
    gap = cardH * 0.18;
    cards = posters.map((p, i) => drawPoster(p, Math.round(cardW * dpr), Math.round(cardH * dpr), i + 1));
  };
  document.fonts.ready.then(resize);
  resize();
  new ResizeObserver(resize).observe(stage);

  const STRIPS = 180;
  let smooth = 0;
  const frame = () => {
    requestAnimationFrame(frame);
    const r = root.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    smooth = lerp(smooth, scrollProgress(root), 0.15);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    const total = posters.length * (cardH + gap);
    const offset = smooth * (total - gap + H * 0.15) - H * 0.35;
    const sinkY = H * 0.32; // cards start to get sucked in once their top passes this line
    const tx = W / 2; // the point they get sucked into
    const ty = 96; // just under the sticky site header

    cards.forEach((src, i) => {
      const top = i * (cardH + gap) - offset;
      const left = (W - cardW) / 2;
      if (top > H || top + cardH < -cardH) return;
      const amount = clamp((sinkY - top) / (cardH * 1.1));
      if (amount <= 0) {
        g.drawImage(src, left, top, cardW, cardH);
        return;
      }
      if (amount >= 1) return;
      const sh = src.height / STRIPS;
      // Strips near the top go first, which bends the sides into the genie curve
      const ease = (v: number) => {
        const k = clamp(amount * 1.8 - v * 0.8);
        return k * k * (3 - 2 * k);
      };
      const yAt = (v: number) => lerp(top + v * cardH, ty + v * 24, ease(v));
      for (let s = 0; s < STRIPS; s++) {
        const v = s / STRIPS;
        const e = ease(v);
        const y = yAt(v);
        const h = Math.max(0.5, yAt((s + 1) / STRIPS) - y) + 0.75; // overlap a little so no seams show
        const w = lerp(cardW, 6, e);
        const x = lerp(left + cardW / 2, tx, e) - w / 2;
        g.globalAlpha = 1 - Math.max(0, e - 0.6) * 1.5;
        g.drawImage(src, 0, s * sh, src.width, sh, x, y, w, h);
      }
      g.globalAlpha = 1;
    });
  };
  requestAnimationFrame(frame);
}
