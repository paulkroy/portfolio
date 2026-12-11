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
  g.translate(Math.round(x), Math.round(y));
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

  const agents: Agent[] = Array.from({ length: 36 }, () => ({
    x: Math.random() * 600, y: Math.random() * 400, vx: 0, vy: 0, tx: 0, ty: 0, job: -1, k: Math.random(),
  }));

  // A point on a block's outline, t in 0..1 around it
  const perimeter = (el: HTMLElement, t: number) => {
    const s = site.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const x = r.left - s.left, y = r.top - s.top, w = r.width, h = r.height;
    const d = ((t % 1) + 1) % 1 * 2 * (w + h);
    if (d < w) return [x + d, y];
    if (d < w + h) return [x + w, y + d - w];
    if (d < 2 * w + h) return [x + w - (d - w - h), y + h];
    return [x, y + h - (d - 2 * w - h)];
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

  const build = () => {
    timers.forEach(clearTimeout);
    timers = [];
    blocks.forEach((b) => b.classList.remove('built'));
    lines.replaceChildren();
    agents.forEach((a) => (a.job = -1));
    started = performance.now();
    running = true;
    button.textContent = 'Rebuild';
    log(`<span class="ok">$</span> build --framework studio-core --agents 6`);
    const per = reduceMotion ? 150 : 900;
    blocks.forEach((b, i) => {
      timers.push(setTimeout(() => {
        current = i;
        const name = b.dataset.block!;
        log(`[${stamp()}] <span class="who">${b.dataset.agent}</span> ${TASKS[name] ?? name}`);
        // A share of the swarm goes to trace this block
        agents.forEach((a, k) => { if (k % blocks.length === i || k % 3 === 0) a.job = i; });
      }, i * per));
      timers.push(setTimeout(() => {
        b.classList.add('built');
        log(`[${stamp()}] <span class="ok">✓</span> ${b.dataset.block} matches framework`);
        agents.forEach((a) => { if (a.job === i) a.job = -1; });
      }, i * per + per * 0.85));
    });
    timers.push(setTimeout(() => {
      current = -1;
      running = false;
      log(`[${stamp()}] <span class="ok">✓ build passed</span> · 8/8 blocks · reviewed by Paul`);
    }, blocks.length * per + 200));
  };
  button.addEventListener('click', build);

  // Start the first build when the demo scrolls into view
  new IntersectionObserver(([e], obs) => {
    if (e.isIntersecting) { build(); obs.disconnect(); }
  }, { threshold: 0.4 }).observe(root);

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const t = now / 1000;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    for (const a of agents) {
      if (a.job >= 0) {
        // Trace the block's outline, each agent at its own spot, moving around it
        [a.tx, a.ty] = perimeter(blocks[a.job], a.k + t * 0.35);
      } else {
        // Wander
        a.tx = W / 2 + Math.cos(t * 0.4 + a.k * 40) * W * 0.42;
        a.ty = H / 2 + Math.sin(t * 0.5 + a.k * 30) * H * 0.42;
      }
      const ax = (a.tx - a.x) * (a.job >= 0 ? 0.09 : 0.004);
      const ay = (a.ty - a.y) * (a.job >= 0 ? 0.09 : 0.004);
      a.vx = (a.vx + ax) * 0.82;
      a.vy = (a.vy + ay) * 0.82;
      a.x += a.vx;
      a.y += a.vy;
      drawCursor(g, a.x, a.y, a.job >= 0, agents.indexOf(a) % 5 === 0);
    }
    // The block in progress gets a dashed outline while the swarm works on it
    if (running && current >= 0) {
      const s = site.getBoundingClientRect();
      const r = blocks[current].getBoundingClientRect();
      g.setLineDash([5, 5]);
      g.strokeStyle = 'rgba(242,181,68,0.7)';
      g.strokeRect(r.left - s.left - 3, r.top - s.top - 3, r.width + 6, r.height + 6);
      g.setLineDash([]);
    }
  };
  requestAnimationFrame(frame);
}
