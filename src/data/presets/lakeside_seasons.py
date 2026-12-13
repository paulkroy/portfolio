"""Lakeside seasons: a willow with a rope swing over a lake, drifting from summer to autumn to winter.

Drawn as glowing dots with the studio effects kit: sunbeams through the leaves, the far shore
mirrored in rippling water, glitter on the sun's path, dappled shade, falling leaves and snow.
"""
import math
import numpy as np
import studio as fx

MODE = "dots"
CELL = 5
BLOOM = 0.7

SEASON_SECONDS = 11.0
# Pixel-art palettes, one per season, darkest first; each frame is snapped to them with dithering
SUMMER = [
    "#1c230f", "#1f3512", "#254315", "#514030", "#305119", "#385e29", "#446c21", "#6d5d4a",
    "#537d25", "#3f7e79", "#93765d", "#64922e", "#56909c", "#5ba1b7", "#7ba091", "#79a839",
    "#87b0a0", "#6cb2c7", "#95c04d", "#87c0cf", "#a0cdd8", "#c2db69", "#bddae0", "#d5f1f1",
]

AUTUMN = [
    "#231712", "#352511", "#581d0a", "#43321a", "#4f3d1c", "#732a0e", "#5e4821", "#8e3812",
    "#6d532b", "#7c622d", "#a74a1d", "#58716c", "#937336", "#c3632d", "#718c86", "#b38449",
    "#88a196", "#c2935f", "#d8a15f", "#a0b4a5", "#e4b877", "#b8c6b6", "#edcc9a", "#fde4b9",
]

WINTER = [
    "#211916", "#3d2f28", "#4e3f39", "#5b504b", "#66605e", "#606e7c", "#826d5f", "#687a8a",
    "#76838f", "#7e8c99", "#8094a7", "#939a9e", "#819eb9", "#93a6b6", "#a5aeb3", "#91b1c9",
    "#a7b8c6", "#b2c0cb", "#bdc9d4", "#cad3dc", "#d3dbe2", "#dee6f0", "#ebf4fc", "#fcffff",
]
SEASON_PALETTES = [SUMMER, AUTUMN, WINTER]
FADE = 2.5
NAMES = ["summer", "autumn", "winter"]
SEASONS = [
    dict(sky=("#4f9fd6", "#d6eef0"), hills="#5a8a78", trees="#2f5a3c", water=("#46aabb", "#17566e"),
         leaf=("#183f16", "#4f8f25", "#c9e65c"), grass=("#2d5a1a", "#9fcb45"), sun="#fff1c4",
         bark="#4a3527", density=1.0, haze="#cfe7e4"),
    dict(sky=("#d98a5c", "#f7d79e"), hills="#8f7052", trees="#6a4228", water=("#4c9aa6", "#1f4f63"),
         leaf=("#5c1d0a", "#c9561a", "#ffc04a"), grass=("#5e4a16", "#d5b043"), sun="#ffd394",
         bark="#45302a", density=0.82, haze="#f3d6a8"),
    dict(sky=("#8397b2", "#e2e8ef"), hills="#8e9db0", trees="#5d6a7a", water=("#6f8da0", "#344d60"),
         leaf=("#3e3029", "#7b6655", "#eef3f8"), grass=("#9fb0c4", "#f3f7fb"), sun="#eaf2ff",
         bark="#3b2e28", density=0.2, haze="#dfe6ee"),
]
rng = np.random.default_rng(11)


def setup(cols, rows):
    global S
    X, Y, U, V = fx.grid(cols, rows)
    S = {}
    S["horizon"] = int(rows * 0.5)
    # far hills and a treeline along the far shore
    hill = 0.36 + 0.07 * fx.fbm(U * 3.0, 0.5, 3) + 0.04 * np.cos(U * 2.1)
    tree = 0.455 + 0.025 * fx.noise(U * 40.0, 2.0) + 0.012 * fx.noise(U * 110.0, 4.0)
    S["hill"], S["treeline"] = V > hill, (V > tree) & (V <= 0.5)
    # near shore and grass
    shore = 0.70 + 0.025 * fx.noise(U * 5.0, 7.0) - 0.04 * fx.smoothstep(0.6, 1.0, U)
    S["water"] = (V > 0.5) & (V < shore)
    S["grass"] = V >= shore
    S["grass_tex"] = fx.fbm(X * 0.09, Y * 0.22, 4)
    S["shade"] = fx.fbm(X * 0.025, Y * 0.06, 3)
    # canopy: two foliage textures we cross-fade between, so the leaves shimmer in the wind
    edge = 0.25 + 0.09 * fx.fbm(U * 7.0, 1.0, 3) + 0.05 * fx.smoothstep(0.2, 0.0, U)
    reach = fx.smoothstep(0.08, 0.32, U)
    S["canopy_w"] = (1.0 - fx.smoothstep(edge - 0.08, edge + 0.04, V)) * reach
    S["leaf_a"] = fx.fbm(X * 0.07, Y * 0.11, 4)
    S["leaf_b"] = fx.fbm(X * 0.07 + 31.0, Y * 0.11 + 7.0, 4)
    S["clump"] = fx.fbm(X * 0.03 + 3.0, Y * 0.05, 3)
    S["leaf_hf"] = fx.fbm(X * 0.32, Y * 0.42, 2)
    # trunk, flaring at the roots, lit from the left
    cx = 0.86 + 0.012 * np.sin(V * 7.0)
    half = 0.045 + 0.05 * fx.smoothstep(0.62, 0.8, V) ** 2
    S["trunk"] = (np.abs(U - cx) < half) & (V > 0.12) & (V < 0.8 + 0.02 * fx.noise(U * 30, 1.0))
    S["trunk_k"] = np.clip((U - (cx - half)) / (2 * half), 0, 1)
    S["bark"] = fx.fbm(X * 0.5, Y * 0.06, 3)
    # branches: a big limb for the swing and smaller ones into the crown
    limb = np.zeros((rows, cols, 3), np.float32)
    S["limb_y"] = rows * 0.255
    fx.line(limb, cols * 0.84, rows * 0.36, cols * 0.66, rows * 0.27, (1, 1, 1), width=4)
    fx.line(limb, cols * 0.66, rows * 0.27, cols * 0.36, S["limb_y"], (1, 1, 1), width=3)

    def branch(x, y, ang, length, width, depth):
        if depth == 0 or length < 3:
            return
        x2, y2 = x + math.cos(ang) * length, y + math.sin(ang) * length
        fx.line(limb, x, y, x2, y2, (1, 1, 1), width=width)
        for turn in (-0.45, 0.4):
            branch(x2, y2, ang + turn + rng.normal(0, 0.15), length * 0.7, max(1, width - 1), depth - 1)

    for x0, ang in ((0.84, -1.9), (0.82, -2.4), (0.6, -2.0), (0.45, -1.6), (0.7, -1.2)):
        branch(cols * x0, rows * 0.33, ang, rows * 0.13, 3, 4)
    S["limbs"] = limb[..., 0] > 0.5
    # willow strands hanging from the crown
    n = int(cols * 0.45)
    sx = rng.uniform(0.26, 0.8, n) * cols
    top = np.array([np.argmax(S["canopy_w"][:, int(min(max(x, 0), cols - 1))] < 0.5) for x in sx], float)
    S["strand_x"], S["strand_top"] = sx, np.maximum(top - rng.uniform(1, rows * 0.08, n), 0)
    S["strand_len"] = rng.uniform(0.12, 0.38, n) * rows
    S["strand_phase"] = rng.uniform(0, 6.28, n)
    S["strand_tone"] = rng.random(n)
    S["strand_leaf"] = rng.random((n, int(rows * 0.5)))
    # particles
    S["leaves"] = fx.Particles(260, seed=1)
    S["snow"] = fx.Particles(900, seed=2)
    S["motes"] = fx.Particles(90, seed=3)
    S["acc"] = [0.0, 0.0, 0.0]
    S["last"] = None


def season_at(t):
    phase = (t / SEASON_SECONDS) % 3
    i = int(phase)
    k = float(fx.smoothstep(1.0 - FADE / SEASON_SECONDS, 1.0, phase - i))
    a, b = SEASONS[i], SEASONS[(i + 1) % 3]
    blend = lambda x, y: fx.mix(fx.rgb(x), fx.rgb(y), k)
    out = {}
    for key, va in a.items():
        vb = b[key]
        if isinstance(va, tuple):
            out[key] = tuple(blend(p, q) for p, q in zip(va, vb))
        elif isinstance(va, str):
            out[key] = blend(va, vb)
        else:
            out[key] = va + (vb - va) * k
    weights = np.zeros(3)
    weights[i], weights[(i + 1) % 3] = 1 - k, k
    return out, NAMES[i if k < 0.5 else (i + 1) % 3], weights


def emit(p, slot, rate, dt, **kw):
    S["acc"][slot] += rate * dt
    k = int(S["acc"][slot])
    S["acc"][slot] -= k
    if k:
        p.emit(k, **{name: (v(k) if callable(v) else v) for name, v in kw.items()})


def render(t, cols, rows, mouse):
    global HUD
    s, name, w = season_at(t)
    X, Y, U, V = fx.grid(cols, rows)
    dt = 0.0 if S["last"] is None else min(max(t - S["last"], 0.0), 0.1)
    S["last"] = t
    sun = (cols * 0.14, rows * 0.1)

    # sky, soft clouds and the sun
    img = fx.gradient([(0.0, s["sky"][0]), (0.5, s["sky"][1]), (1.0, s["sky"][1])], V)
    top = slice(0, int(rows * 0.45))  # clouds only in the sky band
    cloud = fx.fbm(X[top] * 0.018 + t * 0.04, Y[top] * 0.06, 3)
    img[top] += (fx.smoothstep(0.55, 0.8, cloud) * 0.35)[..., None] * fx.rgb("#ffffff")
    fx.glow(img, *sun, radius=rows * 0.05, colour=s["sun"], strength=1.1)

    # far shore: hills fading into haze, then a darker treeline at the water
    img[S["hill"]] = fx.mix(fx.rgb(s["hills"]), s["haze"], 0.45 * (1 - V[S["hill"]]))
    img[S["treeline"]] = s["trees"] * (0.8 + 0.3 * S["clump"][S["treeline"]])[:, None]

    # the lake: deep colour, the far shore mirrored in ripples, and the sun's glittering path
    h = S["horizon"]
    depth = fx.smoothstep(0.5, 0.75, V)
    water = fx.mix(s["water"][0], s["water"][1], depth)
    img[S["water"]] = water[S["water"]]
    fx.reflect(img, h, t, strength=0.55, wobble=1.4, tint=(0.8, 0.9, 1.0))
    path = np.exp(-((U - sun[0] / cols - 0.06 * (V - 0.5)) / 0.11) ** 2)
    img += (path * S["water"] * 0.22)[..., None] * s["sun"]
    fx.glitter(img, S["water"] * (0.25 + 1.5 * path), t, colour=s["sun"], density=0.05, speed=2.6)
    sparkles = fx.glitter.count

    # grass with dappled shade from the crown and warm sun patches
    g = S["grass"]
    grass = fx.mix(s["grass"][0], s["grass"][1], fx.smoothstep(0.25, 0.8, S["grass_tex"]))
    under = fx.smoothstep(0.15, 0.45, U) * (1 - fx.smoothstep(0.92, 1.0, V) * 0.3)
    dapple = fx.smoothstep(0.42, 0.62, S["shade"] + 0.04 * np.sin(t * 0.7 + X * 0.05))
    light = 1.0 - under * (0.55 - 0.45 * dapple) * (0.5 + 0.5 * s["density"])
    img[g] = (grass * light[..., None])[g]

    # swing: two ropes from the limb, a pendulum that rocks back and forth
    theta = math.radians(7.0) * math.sin(t * 2.2) + math.radians(1.5) * math.sin(t * 0.7)
    length = rows * 0.42
    seat = []
    for px in (cols * 0.47, cols * 0.56):
        ex, ey = px + math.sin(theta) * length, S["limb_y"] + math.cos(theta) * length
        seat.append((ex, ey))
    seat_x = (seat[0][0] + seat[1][0]) / 2
    shadow = fx.ellipse(cols, rows, seat_x + 4, rows * 0.86, cols * 0.07, rows * 0.025, soft=3)
    img *= (1 - 0.45 * shadow * g)[..., None]

    # trunk and branches with bark texture, lit from the sun's side
    tr = S["trunk"]
    ridges = 0.55 + 1.1 * fx.smoothstep(0.3, 0.75, S["bark"])
    bark = s["bark"] * (ridges * (1.6 - 1.2 * S["trunk_k"]))[..., None]
    bark += (fx.smoothstep(0.2, 0.0, S["trunk_k"]) * 0.18)[..., None] * s["sun"]  # sunlit edge
    img[tr] = bark[tr]
    lb = S["limbs"]
    img[lb] = (s["bark"] * (0.8 + 0.5 * S["bark"][..., None]))[lb]

    # the crown: shimmering clumps, bright where the sun catches them, dark underneath
    leaf = fx.mix(S["leaf_a"], S["leaf_b"], 0.5 + 0.5 * math.sin(t * 0.9))
    form = leaf * 0.5 + S["clump"] * 0.5
    lo = 0.68 - 0.34 * s["density"]
    cover = S["canopy_w"] * fx.smoothstep(lo, lo + 0.05, form + 0.05 * (S["leaf_hf"] - 0.5))
    tone = (0.2 + 2.2 * (form - 0.42) + 0.6 * (S["leaf_hf"] - 0.5)
            + 0.35 * (1 - U) - 0.5 * (1 - S["canopy_w"]) - 0.25 * V)
    tone = np.clip(tone, 0, 1)
    crown = fx.gradient([(0.0, s["leaf"][0] * 0.55), (0.35, s["leaf"][0]), (0.7, s["leaf"][1]), (1.0, s["leaf"][2])], tone)
    # tiny sunlit leaves catching the light along the bright side of each clump
    shine = fx.smoothstep(0.62, 0.75, S["leaf_hf"]) * fx.smoothstep(0.55, 0.85, tone)
    crown += (shine * 0.45)[..., None] * s["sun"]
    img = fx.mix(img, crown, cover)

    # willow strands, swaying more towards their tips
    L = int(S["strand_len"].max()) + 1
    k = np.arange(L, dtype=np.float32)[None, :]
    p = k / S["strand_len"][:, None]
    gust = 1.0 + 0.6 * math.sin(t * 0.35)
    sway = (np.sin(t * 1.3 + S["strand_phase"])[:, None] * 2.2 * gust + 1.2 * gust) * p ** 1.6
    xs = np.round(S["strand_x"][:, None] + sway).astype(np.int64)
    ys = np.round(S["strand_top"][:, None] + k).astype(np.int64)
    leafy = S["strand_leaf"][:, :L] > 0.75 - 0.5 * s["density"]  # gaps between leaves; bare twigs in winter
    ok = (p <= 1) & leafy & (xs >= 0) & (xs < cols) & (ys >= 0) & (ys < rows)
    shade = np.clip(S["strand_tone"][:, None] * 0.6 + 0.35 - p * 0.25 + 0.3 * S["strand_leaf"][:, :L], 0, 1)
    sc = fx.gradient([(0.0, s["leaf"][0]), (0.5, s["leaf"][1]), (1.0, s["leaf"][2])], shade)
    img[ys[ok], xs[ok]] = sc[ok]

    # the swing in front: ropes and a wooden seat
    for (px, (ex, ey)) in zip((cols * 0.47, cols * 0.56), seat):
        fx.line(img, px, S["limb_y"], ex, ey, "#e6d6ae", width=1, alpha=0.9)
    fx.line(img, seat[0][0] - 2, seat[0][1], seat[1][0] + 2, seat[1][1], "#7a5634", width=2)
    fx.line(img, seat[0][0] - 2, seat[0][1] - 1, seat[1][0] + 2, seat[1][1] - 1, "#c49a62", width=1)

    # sunbeams through gaps in the crown
    fx.god_rays(img, *sun, colour=s["sun"], t=t, strength=0.42 * (1 - 0.6 * w[2]), length=1.1, spread=(0.1, 1.35), beams=7, mask=cover)

    # particles: drifting pollen in summer, falling leaves in autumn, snow in winter
    leaves, snow, motes = S["leaves"], S["snow"], S["motes"]
    emit(motes, 0, 6 * w[0], dt, x=lambda n: rng.uniform(0.1, 0.8, n) * cols, y=lambda n: rng.uniform(0.2, 0.75, n) * rows,
         vx=lambda n: rng.normal(0.8, 0.6, n), vy=lambda n: rng.normal(-0.3, 0.3, n), life=5, colour=s["sun"], size=0.7)
    emit(leaves, 1, 3 + 14 * w[1], dt * (1 - w[2]), x=lambda n: rng.uniform(0.3, 0.95, n) * cols,
         y=lambda n: rng.uniform(0.1, 0.3, n) * rows, vx=lambda n: rng.normal(1.5, 1.0, n),
         vy=lambda n: rng.uniform(2, 5, n), life=9, colour=lambda n: fx.gradient(
             [(0, s["leaf"][1]), (1, s["leaf"][2])], rng.random(n)), size=1.0)
    emit(snow, 2, 110 * w[2], dt, x=lambda n: rng.uniform(-0.1, 1.0, n) * cols, y=-2.0,
         vx=lambda n: rng.normal(2, 1, n), vy=lambda n: rng.uniform(4, 9, n), life=30, colour="#f4f8ff",
         size=lambda n: rng.uniform(0.5, 1.0, n))
    motes.update(t, wind=0.8, sway=0.8, turbulence=0.8, bounds=(cols, rows))
    leaves.update(t, gravity=0.6, wind=2.5, drag=0.6, sway=5.0, bounds=(cols, rows))
    snow.update(t, wind=2.5, drag=0.5, sway=2.5, bounds=(cols, rows))
    motes.draw(img, glow=0.6, fade=1.2, twinkle=0.6)
    leaves.draw(img, glow=0.25, fade=0.6)
    snow.draw(img, glow=0.35, fade=0.6)

    # mouse: a warm lantern glow wherever the visitor points
    if mouse:
        fx.glow(img, mouse[0], mouse[1], rows * 0.035, "#ffd9a0", strength=0.7)

    fx.haze(img, fx.smoothstep(0.55, 0.3, V) * (1 - S["canopy_w"]), s["haze"], 0.25)
    fx.vignette(img, 0.35)
    deg = math.degrees(theta)
    HUD = f"{name:<7}  sparkles {sparkles:>3}   leaves {leaves.count:>3}   flakes {snow.count:>3}   swing {deg:+.1f}°"
    # snap to the season's palette; during a crossfade both palettes are allowed, so it blends
    pal = np.concatenate([fx.palette(SEASON_PALETTES[i]) for i in range(3) if w[i] > 0.04])
    return fx.quantize(fx.finish(img, exposure=1.05, saturation=1.1), pal, dither=0.45)
