// HD shader presets for the studio. Each is a ray-marched or lit GLSL scene run through the
// sandbox's shader() engine (see studio-runtime.ts). The GLSL is wrapped in a template literal
// so "Show code" reads like the code the coder agent writes.

const sketch = (comment: string, glsl: string) =>
  `// ${comment}\nconst scene = \`${glsl.trim()}\n\`;\n\nshader(scene);\n`;

const orbGlsl = String.raw`
// Sun low on the horizon, behind the scene, so its glint runs down the water toward the camera
const vec3 SUN = normalize(vec3(-0.45, 0.16, -0.88));
const vec3 SUN_COL = vec3(1.7, 1.05, 0.62);
float T;

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
vec3 orbCenter() { return vec3(0.0, 1.1 + 0.07 * sin(T * 0.9), 0.0); }

// x = distance, y = material (1 glass orb, 2 stone)
vec2 map(vec3 p) {
  float orb = length(p - orbCenter()) - 0.72;
  float stone = sdRoundBox(p - vec3(0.0, -0.15, 0.0), vec3(0.42, 0.3, 0.42), 0.07);
  stone = min(stone, sdRoundBox(p - vec3(2.3, 0.1, 1.3), vec3(0.5, 0.75, 0.42), 0.22));
  stone = min(stone, sdRoundBox(p - vec3(-2.6, -0.1, 2.2), vec3(0.45, 0.4, 0.55), 0.22));
  stone = min(stone, sdRoundBox(p - vec3(-1.4, -0.3, -3.8), vec3(0.9, 0.6, 0.6), 0.3));
  // Weathered, uneven rock faces
  stone += 0.045 * sin(p.x * 5.3 + 1.0) * sin(p.y * 6.1) * sin(p.z * 4.7 + 2.0);
  stone *= 0.85;
  return orb < stone ? vec2(orb, 1.0) : vec2(stone, 2.0);
}

vec2 march(vec3 ro, vec3 rd) {
  float t = 0.0;
  for (int i = 0; i < 100; i++) {
    vec2 h = map(ro + rd * t);
    if (h.x < 0.0008 * t) return vec2(t, h.y);
    t += h.x;
    if (t > 40.0) break;
  }
  return vec2(1e9, 0.0);
}

vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(0.001, -0.001);
  return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}

float softShadow(vec3 ro, vec3 rd) {
  float res = 1.0, t = 0.03;
  for (int i = 0; i < 40; i++) {
    float h = map(ro + rd * t).x;
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.02, 0.35);
    if (res < 0.002 || t > 14.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0, s = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = 0.02 + 0.11 * float(i);
    occ += (h - map(p + n * h).x) * s;
    s *= 0.85;
  }
  return clamp(1.0 - 2.2 * occ, 0.0, 1.0);
}

vec3 sky(vec3 rd) {
  float y = max(rd.y, 0.0);
  vec3 col = mix(vec3(0.95, 0.45, 0.25), vec3(0.14, 0.18, 0.38), pow(y, 0.35));
  col = mix(col, vec3(0.05, 0.07, 0.16), smoothstep(0.35, 1.0, y));
  float s = max(dot(rd, SUN), 0.0);
  col *= 0.8;
  col += vec3(1.0, 0.55, 0.28) * pow(s, 10.0) * 0.4;
  col += vec3(1.0, 0.82, 0.55) * pow(s, 64.0) * 0.8;
  col += vec3(1.0, 0.9, 0.7) * smoothstep(0.9993, 0.9997, s) * 12.0;
  // thin cloud streaks lit from below
  float band = sin(rd.x * 9.0 + rd.y * 40.0 + T * 0.03) * sin(rd.x * 3.0 - T * 0.02);
  col += vec3(1.0, 0.6, 0.45) * smoothstep(0.55, 0.95, band) * smoothstep(0.02, 0.12, rd.y) * smoothstep(0.4, 0.15, rd.y) * 0.35;
  return col;
}

float waves(vec2 p) {
  float h = 0.0, a = 0.05;
  vec2 d = vec2(1.0, 0.25);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    d = mat2(0.8, -0.6, 0.6, 0.8) * d;
    h += a * sin(dot(d, p) * (1.6 + fi * 1.1) + T * (1.1 + 0.35 * fi));
    a *= 0.62;
  }
  return h;
}
vec3 waterNormal(vec2 p, float dist) {
  float e = 0.01, h = waves(p);
  vec3 n = normalize(vec3(-(waves(p + vec2(e, 0.0)) - h) / e, 1.0, -(waves(p + vec2(0.0, e)) - h) / e));
  return normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(6.0, 40.0, dist)));
}

// Water as seen in the orb: no further bounce, just tinted sky
vec3 cheapWater(vec3 r) { return mix(vec3(0.01, 0.05, 0.08), sky(vec3(r.x, -r.y, r.z)), 0.55); }

vec3 shadeSolid(vec3 p, vec3 rd, float mat) {
  vec3 n = calcNormal(p);
  float sh = softShadow(p + n * 0.01, SUN);
  float dif = max(dot(n, SUN), 0.0) * sh;
  float amb = 0.5 + 0.5 * n.y;
  float ao = calcAO(p, n);
  float fre = pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  vec3 r = reflect(rd, n);
  if (mat < 1.5) {
    // Glass orb: tinted interior, strong fresnel reflection, hot specular
    vec3 refl = r.y > 0.0 ? sky(r) : cheapWater(r);
    vec3 inner = vec3(0.03, 0.12, 0.15) * (0.4 + amb) + vec3(0.9, 0.5, 0.25) * 0.12 * (1.0 - dif);
    vec3 col = mix(inner, refl, 0.18 + 0.82 * (0.04 + 0.96 * fre));
    col += SUN_COL * pow(max(dot(r, SUN), 0.0), 300.0) * sh * 6.0;
    return col * (0.6 + 0.4 * ao);
  }
  // Stone: rough albedo, wet and darker near the waterline
  float grain = sin(p.x * 23.0) * sin(p.y * 31.0) * sin(p.z * 17.0);
  vec3 alb = vec3(0.3, 0.26, 0.23) * (0.85 + 0.15 * grain);
  float wet = smoothstep(0.25, 0.0, p.y);
  alb *= 1.0 - 0.45 * wet;
  vec3 col = alb * (SUN_COL * dif + vec3(0.3, 0.36, 0.55) * amb * 0.55 * ao + vec3(0.25, 0.15, 0.1) * 0.25 * ao);
  col += SUN_COL * pow(max(dot(r, SUN), 0.0), mix(8.0, 90.0, wet)) * dif * mix(0.05, 0.9, wet);
  return col;
}

vec3 render(vec3 ro, vec3 rd) {
  vec2 hit = march(ro, rd);
  float tw = rd.y < 0.0 ? -ro.y / rd.y : 1e9;
  vec3 col;
  float dist;
  if (hit.y > 0.0 && hit.x < tw) {
    dist = hit.x;
    col = shadeSolid(ro + rd * dist, rd, hit.y);
  } else if (tw < 80.0) {
    dist = tw;
    vec3 p = ro + rd * tw;
    vec3 n = waterNormal(p.xz, tw);
    vec3 r = reflect(rd, n);
    r.y = abs(r.y);
    // Reflection bounce: the orb and stones mirrored in the water
    vec2 rh = march(p + vec3(0.0, 0.02, 0.0), r);
    vec3 refl = rh.y > 0.0 ? shadeSolid(p + r * rh.x, r, rh.y) : sky(r);
    float fre = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    float sh = softShadow(p + vec3(0.0, 0.02, 0.0), SUN);
    float near = map(p).x;
    vec3 body = mix(vec3(0.05, 0.2, 0.22), vec3(0.008, 0.04, 0.07), smoothstep(0.0, 1.6, near));
    body *= 0.35 + 0.65 * sh;
    col = mix(body, refl, fre);
    col += SUN_COL * pow(max(dot(r, SUN), 0.0), 250.0) * sh * 5.0;
    col += vec3(0.7, 0.75, 0.8) * smoothstep(0.1, 0.0, near) * (0.5 + 0.5 * sin(T * 3.0 + p.x * 9.0)) * 0.35;
  } else {
    dist = 0.0;
    col = sky(rd);
  }
  // Atmospheric haze toward the horizon, warmer toward the sun
  vec3 haze = sky(normalize(vec3(rd.x, 0.03, rd.z)));
  col = mix(col, haze, 1.0 - exp(-dist * 0.012));
  return col;
}

vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  T = iTime;
  vec2 uv = (2.0 * fragCoord - iResolution.xy) / iResolution.y;
  float yaw = 0.25 * sin(T * 0.07) + (iMouse.w > 0.0 ? (iMouse.x / iResolution.x - 0.5) * 1.6 : 0.0);
  float pitch = iMouse.w > 0.0 ? (iMouse.y / iResolution.y - 0.5) * 0.8 : 0.0;
  vec3 ro = vec3(6.2 * sin(yaw), 1.5 + pitch, 6.2 * cos(yaw));
  vec3 ta = vec3(0.0, 0.85, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.7 * ww);

  vec3 col = render(ro, rd);
  // Soft bloom on the brightest highlights, then tone map, gamma and vignette
  col += max(col - 1.0, 0.0) * 0.25;
  col = aces(col);
  col = pow(col, vec3(1.0 / 2.2));
  vec2 q = fragCoord / iResolution.xy;
  col *= 0.55 + 0.45 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.18);
  fragColor = vec4(col, 1.0);
}`;

const poolGlsl = String.raw`
float T;

vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

// Caustic web: bright where two moving cells meet (F2 - F1 of an animated Voronoi)
float caustic(vec2 p, float speed) {
  vec2 i = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = 0.5 + 0.45 * sin(T * speed + 6.2831 * hash2(i + g));
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return pow(1.0 - smoothstep(0.0, 0.2, f2 - f1), 2.5);
}

float height(vec2 p) {
  return sin(p.x * 1.3 + T * 1.1) * 0.5 + sin(p.y * 1.7 - T * 0.9 + p.x * 0.4) * 0.4 + sin((p.x + p.y) * 2.9 + T * 1.7) * 0.18 + sin(p.x * 5.1 - p.y * 4.3 + T * 2.3) * 0.06;
}
vec3 surfaceNormal(vec2 p) {
  float e = 0.02, h = height(p);
  return normalize(vec3(-(height(p + vec2(e, 0.0)) - h) / e * 0.09, 1.0, -(height(p + vec2(0.0, e)) - h) / e * 0.09));
}

float sdRing(vec2 p, float r, float w) { return abs(length(p) - r) - w; }

vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  T = iTime;
  vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
  vec2 m = iMouse.w > 0.0 ? (iMouse.xy - 0.5 * iResolution.xy) / iResolution.y : vec2(0.0);

  vec2 p = uv * 4.0;
  vec3 n = surfaceNormal(p);
  float depth = 1.1 + 0.7 * (uv.y + 0.5);
  vec2 lightDir = normalize(vec2(0.55, 0.75));

  // Refracted view of the pool floor
  vec2 floorP = p + n.xz * depth * 1.8;
  vec2 tile = floorP * 1.5;
  vec2 tf = abs(fract(tile) - 0.5);
  float grout = smoothstep(0.46, 0.485, max(tf.x, tf.y));
  float pick = fract(sin(dot(floor(tile), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 tileCol = mix(vec3(0.58, 0.86, 0.9), vec3(0.46, 0.78, 0.88), step(0.5, pick));
  tileCol = mix(tileCol, vec3(0.2, 0.5, 0.75), step(0.93, pick));
  vec3 floorCol = mix(tileCol, vec3(0.88, 0.94, 0.96), grout);

  // Floating ring drifting on the surface; its soft shadow lands offset on the floor
  vec2 ringC = vec2(0.42 * sin(T * 0.13), 0.12 * sin(T * 0.21)) + m * 0.35;
  float bob = 0.012 * sin(T * 1.3);
  float ring = sdRing(uv - ringC - n.xz * 0.01, 0.17 + bob, 0.055);
  float shadowD = sdRing(uv - ringC + lightDir * 0.11 * depth, 0.17, 0.06);
  float shadow = mix(0.3, 1.0, smoothstep(-0.02, 0.06 * depth, shadowD));

  float c = caustic(floorP * 1.05 + n.xz * 0.8, 0.9) * 0.9 + caustic(floorP * 2.2 + 3.0, 1.3) * 0.5;
  vec3 col = floorCol * (0.45 + 1.25 * c * shadow) * shadow;

  // Absorption: deeper water turns teal and darker
  col = mix(col, vec3(0.0, 0.28, 0.4), clamp(depth * 0.32, 0.0, 0.7)) * mix(0.55, 1.0, shadow);

  // Surface: sky sheen on slopes and a sharp sun glint
  vec3 L = normalize(vec3(lightDir.x, 1.3, lightDir.y));
  vec3 H = normalize(L + vec3(0.0, 1.0, 0.0));
  col += vec3(0.6, 0.85, 1.0) * clamp((1.0 - n.y) * 60.0, 0.0, 1.0) * 0.12;
  col += vec3(1.0, 0.97, 0.9) * pow(max(dot(n, H), 0.0), 700.0) * 2.5;

  // The ring: striped, lit like a tube, with a wet highlight
  float k = clamp(-ring / 0.055, 0.0, 1.0);
  float ang = atan(uv.y - ringC.y, uv.x - ringC.x);
  float stripe = step(0.5, fract(ang / 6.2831 * 8.0 + T * 0.02));
  vec3 ringCol = mix(vec3(1.0, 0.42, 0.38), vec3(1.0, 0.95, 0.9), stripe);
  vec2 radial = normalize(uv - ringC);
  float facing = dot(radial * sign(length(uv - ringC) - 0.17), -lightDir);
  float lit = 0.55 + 0.45 * sqrt(k) + 0.25 * facing * (1.0 - k);
  vec3 ringShade = ringCol * lit + vec3(1.0) * pow(k, 6.0) * 0.25 * (0.5 + 0.5 * facing);
  col = mix(col, ringShade, smoothstep(0.004, -0.004, ring));

  col += max(col - 1.0, 0.0) * 0.3;
  col = aces(col * 1.05);
  col = pow(col, vec3(1.0 / 2.2));
  vec2 q = fragCoord / iResolution.xy;
  col *= 0.6 + 0.4 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.2);
  fragColor = vec4(col, 1.0);
}`;

export const hdPresets = [
  {
    title: 'Glass orb at dusk',
    idea: 'A glass orb floating above calm water at sunset, with stones, real reflections, soft shadows and a sun glint on the waves',
    code: sketch('Glass orb at dusk: ray-marched orb and stones over reflective water, soft shadows, haze and a sun glint', orbGlsl),
  },
  {
    title: 'Pool caustics',
    idea: 'Looking down into a sunny swimming pool: rippling water, dancing caustics on the tiles and the soft shadow of a floating ring',
    code: sketch('Pool caustics: refracted tiles, animated caustics and a floating ring with its soft shadow', poolGlsl),
  },
];
