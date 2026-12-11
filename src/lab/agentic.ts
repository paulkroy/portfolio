import { reduceMotion } from './util';

interface Agent { x: number; y: number; vx: number; vy: number; tx: number; ty: number; job: number; k: number }

const TASKS: Record<string, string> = {
  nav: 'placing nav from framework/header',
  'hero heading': 'setting type scale, step-4',
  'hero image': 'cropping media, 4:3',
  'feature card 1': 'laying out card grid',
  'feature card 2': 'reusing card component',
  'feature card 3': 'reusing card component',
  'call to action': 'linking CTA to /contact',
  footer: 'adding footer + legal links',
};

const CURSOR = new Path2D('M0 0 L0 16 L4.2 12.2 L7.2 18.6 L10 17.4 L7.1 11.2 L12.4 11.2 Z');
const WORKING = '#d97757';
const IDLE = '#8a929b';

/** A multiplayer-style pointer, with a "Claude" name tag on some of them. */
function drawCursor(g: CanvasRenderingContext2D, x: number, y: number, working: boolean, tagged: boolean) {
  const color = working ? WORKING : IDLE;
  g.save();
  g.translate(x, y);
  g.globalAlpha = working ? 1 : 0.7;
  g.fillStyle = color;
  g.strokeStyle = '#fff';
  g.lineWidth = 1.2;
  g.lineJoin = 'round';
  g.fill(CURSOR);
  g.stroke(CURSOR);
  if (tagged) {
    g.font = "600 10px 'Geist Variable', system-ui, sans-serif";
    const w = g.measureText('Claude').width + 10;
    g.beginPath();
    g.roundRect(10, 16, w, 16, 8);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText('Claude', 15, 27.5);
  }
  g.restore();
}

export function initAgentic(root: HTMLElement) {
  const site = root.querySelector<HTMLElement>('[data-site]')!;
  const canvas = site.querySelector('canvas')!;
  const g = canvas.getContext('2d')!;
  const blocks = [...site.querySelectorAll<HTMLElement>('.blk')];
  const lines = root.querySelector<HTMLOListElement>('.lines')!;
  const button = root.querySelector<HTMLButtonElement>('[data-build]')!;

  let W = 0, H = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(devicePixelRatio, 2);
    W = site.clientWidth;
    H = site.clientHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
  };
  resize();
  new ResizeObserver(resize).observe(site);

  const COUNT = 18;
  const agents: Agent[] = Array.from({ length: COUNT }, (_, k) => ({
    x: W * (0.2 + 0.6 * Math.random()), y: H * (0.2 + 0.6 * Math.random()), vx: 0, vy: 0, tx: 0, ty: 0, job: 0, k: k / COUNT,
  }));

  // Block outlines in canvas space, measured once per frame
  type Box = { x: number; y: number; w: number; h: number };
  let boxes: Box[] = [];
  const measure = () => {
    const s = site.getBoundingClientRect();
    boxes = blocks.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
    });
  };
  measure();

  // A point on a box's outline, u in 0..1 around it (by distance, so speed is even)
  const perimeter = (b: Box, u: number): [number, number] => {
    const d = (((u % 1) + 1) % 1) * 2 * (b.w + b.h);
    if (d < b.w) return [b.x + d, b.y];
    if (d < b.w + b.h) return [b.x + b.w, b.y + d - b.w];
    if (d < 2 * b.w + b.h) return [b.x + b.w - (d - b.w - b.h), b.y + b.h];
    return [b.x, b.y + b.h - (d - 2 * b.w - b.h)];
  };
  // The spot on a box's outline closest to a point, so a cursor joins a job without crossing over it
  const nearestU = (b: Box, x: number, y: number) => {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < 64; i++) {
      const [px, py] = perimeter(b, i / 64);
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bestD) { bestD = d; best = i / 64; }
    }
    return best;
  };
  /** Every cursor always has a block: most build the current one, the rest polish finished ones. */
  const assign = () => {
    measure();
    const built = blocks.map((b, i) => (b.classList.contains('built') ? i : -1)).filter((i) => i >= 0);
    const jobs = agents.map((_, n) => {
      if (running && current >= 0) {
        const polish = built.length > 0 && n % 3 === 2;
        return polish ? built[n % built.length] : current;
      }
      // Between builds, the whole team reviews the page, block by block
      return n % blocks.length;
    });
    // Spread each block's team evenly around its outline, starting where the team already is
    new Set(jobs).forEach((job) => {
      const team = agents.filter((a, n) => jobs[n] === job && a.job !== job);
      if (!team.length) return;
      const cx = team.reduce((s, a) => s + a.x, 0) / team.length;
      const cy = team.reduce((s, a) => s + a.y, 0) / team.length;
      const base = nearestU(boxes[job], cx, cy);
      const staying = agents.filter((a, n) => jobs[n] === job && a.job === job).length;
      const size = team.length + staying;
      team.forEach((a, i) => {
        a.job = job;
        a.k = base + (i + staying * 0.5) / size;
      });
    });
  };

  const stamp = () => {
    const t = (performance.now() - started) / 1000;
    return t.toFixed(2).padStart(6, ' ');
  };
  const log = (html: string) => {
    const li = document.createElement('li');
    li.innerHTML = html;
    lines.append(li);
    lines.scrollTop = lines.scrollHeight;
  };

  let started = 0;
  let current = -1; // block being built
  let timers: ReturnType<typeof setTimeout>[] = [];
  let running = false;
  assign();

  const build = () => {
    timers.forEach(clearTimeout);
    timers = [];
    blocks.forEach((b) => b.classList.remove('built'));
    lines.replaceChildren();
    started = performance.now();
    running = true;
    button.textContent = 'Rebuild';
    log(`<span class="ok">$</span> build --framework studio-core --agents 18`);
    const per = reduceMotion ? 150 : 900;
    blocks.forEach((b, i) => {
      timers.push(setTimeout(() => {
        current = i;
        const name = b.dataset.block!;
        log(`[${stamp()}] <span class="who">${b.dataset.agent}</span> ${TASKS[name] ?? name}`);
        // A share of the swarm goes to trace this block
        assign();
      }, i * per));
      timers.push(setTimeout(() => {
        b.classList.add('built');
        log(`[${stamp()}] <span class="ok">✓</span> ${b.dataset.block} matches framework`);
        assign();
      }, i * per + per * 0.85));
    });
    timers.push(setTimeout(() => {
      current = -1;
      running = false;
      assign();
      log(`[${stamp()}] <span class="ok">✓ build passed</span> · 8/8 blocks · reviewed by Paul`);
    }, blocks.length * per + 200));
  };
  button.addEventListener('click', build);

  // Start the first build when the demo scrolls into view
  new IntersectionObserver(([e], obs) => {
    if (e.isIntersecting) { build(); obs.disconnect(); }
  }, { threshold: 0.4 }).observe(root);

  const SPEED = 90; // px per second along an outline
  const SMOOTH = 0.22; // seconds to catch up with the target: lower is snappier
  let last = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min((now - (last || now)) / 1000, 1 / 30);
    last = now;
    measure();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // Critically damped spring (the SmoothDamp formula): smooth at any frame rate, no overshoot
    const omega = 2 / SMOOTH;
    const x = omega * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    agents.forEach((a, n) => {
      const b = boxes[a.job];
      a.k += (dt * SPEED) / (2 * (b.w + b.h));
      [a.tx, a.ty] = perimeter(b, a.k);
      for (const axis of ['x', 'y'] as const) {
        const v = axis === 'x' ? 'vx' : 'vy';
        const t = axis === 'x' ? a.tx : a.ty;
        const change = a[axis] - t;
        const temp = (a[v] + omega * change) * dt;
        a[v] = (a[v] - omega * temp) * decay;
        a[axis] = t + (change + temp) * decay;
      }
      drawCursor(g, a.x, a.y, true, n % 3 === 0);
    });
    // The block in progress gets a dashed outline while the swarm works on it
    if (running && current >= 0) {
      const r = boxes[current];
      g.setLineDash([5, 5]);
      g.strokeStyle = 'rgba(242,181,68,0.7)';
      g.strokeRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
      g.setLineDash([]);
    }
  };
  requestAnimationFrame(frame);
}
