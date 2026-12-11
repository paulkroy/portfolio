// The script that runs before every sketch inside the studio's sandboxed iframe.
// It gives sketches a full-resolution canvas, pointer state, an error/snapshot bridge to the
// page, and `shader()`, a small WebGL2 engine for HD fragment-shader scenes.
//
// Contract for sketches (the coder agent's prompt in worker/studio.ts describes the same):
//   canvas, pointer { x, y, down }, onResize(fn), shader(source, options?)

export const STUDIO_RUNTIME = String.raw`
const canvas = document.getElementById('c');
const pointer = { x: null, y: null, down: false };
const resizeFns = [];
function onResize(fn) { resizeFns.push(fn); }
function fit() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w; canvas.height = h;
    resizeFns.forEach((f) => { try { f(w, h); } catch (e) { report(e); } });
  }
}
fit(); addEventListener('resize', fit);
addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
addEventListener('pointerdown', (e) => { pointer.down = true; pointer.x = e.clientX; pointer.y = e.clientY; });
addEventListener('pointerup', () => { pointer.down = false; });
addEventListener('pointerleave', () => { pointer.down = false; });
function report(e) { parent.postMessage({ studio: 'error', message: String((e && e.message) || e) }, '*'); }
addEventListener('error', (e) => report(e.error || e.message));
addEventListener('message', (e) => {
  if (!e.data || e.data.studio !== 'snapshot') return;
  const max = e.data.max || 1024, scale = Math.min(1, max / canvas.width);
  const out = document.createElement('canvas');
  out.width = Math.round(canvas.width * scale); out.height = Math.round(canvas.height * scale);
  const o = out.getContext('2d'); o.fillStyle = '#0b0d0f'; o.fillRect(0, 0, out.width, out.height);
  try { o.drawImage(canvas, 0, 0, out.width, out.height); } catch (err) {}
  parent.postMessage({ studio: 'snapshot', id: e.data.id, url: out.toDataURL(e.data.type || 'image/jpeg', 0.9) }, '*');
});

// shader(source, { uniforms }): runs a Shadertoy-style fragment shader full screen.
// The source defines  void mainImage(out vec4 fragColor, in vec2 fragCoord)  and can use
// iResolution (vec3), iTime (float), iTimeDelta (float), iFrame (int) and iMouse (vec4: xy =
// pointer in pixels, z = 1.0 while pressed). Extra uniforms: pass { uniforms: { name: () => value } }
// with a number or an array of 2 to 4 numbers, and declare them in the source.
// It renders at full device resolution and lowers the internal resolution only if the frame
// rate drops, so heavy ray-marched scenes stay smooth. Returns { stop }.
function shader(source, options) {
  options = options || {};
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
  if (!gl) throw new Error('WebGL2 is not available in this browser');
  const extra = options.uniforms || {};
  const head = '#version 300 es\nprecision highp float;\nprecision highp int;\n' +
    'uniform vec3 iResolution;\nuniform float iTime;\nuniform float iTimeDelta;\nuniform int iFrame;\nuniform vec4 iMouse;\n' +
    'out vec4 studioOut;\n';
  const tail = '\nvoid main() { vec4 c = vec4(0.0, 0.0, 0.0, 1.0); mainImage(c, gl_FragCoord.xy); studioOut = vec4(c.rgb, 1.0); }\n';
  const vert = '#version 300 es\nin vec2 p;\nvoid main() { gl_Position = vec4(p, 0.0, 1.0); }';
  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const headLines = head.split('\n').length - 1;
      const log = (gl.getShaderInfoLog(s) || '').replace(/0:(\d+)/g, (m, n) => 'line ' + Math.max(1, n - headLines));
      throw new Error('Shader did not compile: ' + log.trim().split('\n').slice(0, 3).join(' | '));
    }
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vert));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, head + source + tail));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Shader did not link: ' + gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(prog, n);
  const uRes = U('iResolution'), uTime = U('iTime'), uDelta = U('iTimeDelta'), uFrame = U('iFrame'), uMouse = U('iMouse');
  const extraLocs = Object.keys(extra).map((name) => [U(name), extra[name]]);

  // Offscreen target for adaptive resolution; blitted (with filtering) to the canvas.
  const fbo = gl.createFramebuffer();
  const rbo = gl.createRenderbuffer();
  let tw = 0, th = 0, scale = 1, frame = 0, last = 0, slow = 0, fast = 0, running = true;
  function target(w, h) {
    if (w === tw && h === th) return;
    tw = w; th = h;
    gl.bindRenderbuffer(gl.RENDERBUFFER, rbo);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbo);
  }
  const start = performance.now();
  function draw(now) {
    if (!running) return;
    requestAnimationFrame(draw);
    const dt = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    // Adapt: drop resolution after sustained slow frames, raise it again when there is headroom.
    if (frame > 10) {
      if (dt > 1 / 40) { slow++; fast = 0; } else if (dt < 1 / 58) { fast++; slow = 0; }
      if (slow > 12 && scale > 0.4) { scale = Math.max(0.4, scale * 0.85); slow = 0; }
      if (fast > 90 && scale < 1) { scale = Math.min(1, scale * 1.1); fast = 0; }
    }
    const W = canvas.width, H = canvas.height;
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const direct = scale === 1;
    if (!direct) target(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, direct ? null : fbo);
    gl.viewport(0, 0, w, h);
    const dpr = W / innerWidth;
    const mx = pointer.x === null ? w / 2 : pointer.x * dpr * scale;
    const my = pointer.y === null ? h / 2 : h - pointer.y * dpr * scale;
    gl.uniform3f(uRes, w, h, 1);
    gl.uniform1f(uTime, (now - start) / 1000);
    gl.uniform1f(uDelta, dt);
    gl.uniform1i(uFrame, frame++);
    gl.uniform4f(uMouse, mx, my, pointer.down ? 1 : 0, pointer.x === null ? 0 : 1);
    for (const [l, get] of extraLocs) {
      const v = typeof get === 'function' ? get() : get;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.length === 2) gl.uniform2fv(l, v);
      else if (v.length === 3) gl.uniform3fv(l, v);
      else gl.uniform4fv(l, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!direct) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    }
  }
  requestAnimationFrame(draw);
  return { stop() { running = false; } };
}
`;
