"""Campfire night: a fire crackling in a pine clearing, sparks rising, its light flickering on a tent.

Glowing dots with the studio effects kit: layered pines fading into the dark, a noise-driven
flame, warm flickering light, the tent's shadow thrown away from the fire, embers, smoke and fireflies.
"""
import math
import numpy as np
import studio as fx

MODE = "dots"
CELL = 5
BLOOM = 0.9

# Pixel-art palette for this scene, darkest first; each frame is snapped to it with dithering
PALETTE = [
    "#02030b", "#040612", "#0a0c14", "#0a0e23", "#121012", "#1c1513", "#10162a", "#161c38",
    "#2c1e15", "#1d2541", "#402919", "#55341d", "#433e48", "#6d4223", "#85502a", "#5c617a",
    "#9e5f30", "#b5713a", "#ce8141", "#e89244", "#f0b159", "#fed451", "#fffc77", "#f9faeb",
    "#7fd050", "#c8f080",  # firefly green, kept by hand
]
rng = np.random.default_rng(3)


def pines(cols, rows, base, height, count, seed):
    """Silhouette mask of a row of pines (one triangle per tree, with ragged tiers)."""
    r = np.random.default_rng(seed)
    X, Y, U, V = fx.grid(cols, rows)
    xs = np.sort(r.uniform(-0.05, 1.05, count))
    hs = r.uniform(0.6, 1.0, count) * height
    top = np.full(cols, 1.0, np.float32)
    u = U[0]
    for x, hgt in zip(xs, hs):
        w = hgt * 0.32
        d = np.abs(u - x) / w
        tiers = 0.012 * (np.sin((u - x) * 260) > 0)
        top = np.minimum(top, np.where(d < 1, base - hgt * (1 - d) + tiers, 1.0))
    return V > top[None, :]


def setup(cols, rows):
    global S
    X, Y, U, V = fx.grid(cols, rows)
    S = {}
    S["layers"] = [pines(cols, rows, 0.7, 0.42, 16, 1), pines(cols, rows, 0.72, 0.5, 11, 2), pines(cols, rows, 0.76, 0.6, 7, 4)]
    S["ground"] = V > 0.7 + 0.015 * fx.noise(U * 8, 3.0)
    S["soil"] = fx.fbm(X * 0.12, Y * 0.3, 3)
    S["fire"] = (cols * 0.55, rows * 0.84)
    # tent: an A-frame on the left, its open flap facing the fire
    tx, ty, tw, th = 0.3, 0.86, 0.13, 0.22
    S["tent"] = (V < ty) & (V > ty - th) & (np.abs(U - tx) * (rows / cols) < (V - (ty - th)) * tw / th * (rows / cols))
    S["tent_k"] = np.clip((U - tx) / tw * 0.5 + 0.5, 0, 1)
    S["flap"] = S["tent"] & (np.abs(U - tx - 0.01) < (V - (ty - th * 0.55)) * 0.15) & (V > ty - th * 0.55)
    S["band"] = np.exp(-((V - 0.15 - U * 0.25) / 0.09) ** 2) * fx.fbm(X * 0.08, Y * 0.12, 3)
    fxp, fyp = S["fire"]
    S["flame_box"] = (slice(max(int(fyp - rows * 0.24), 0), min(int(fyp + 3), rows)),
                      slice(max(int(fxp - cols * 0.07), 0), min(int(fxp + cols * 0.07), cols)))
    S["embers"] = fx.Particles(400, seed=5)
    S["smoke"] = fx.Particles(120, seed=6)
    S["flies"] = fx.Particles(40, seed=7)
    S["acc"] = [0.0, 0.0, 0.0]
    S["last"] = None


def emit(p, slot, rate, dt, **kw):
    S["acc"][slot] += rate * dt
    k = int(S["acc"][slot])
    S["acc"][slot] -= k
    if k:
        p.emit(k, **{name: (v(k) if callable(v) else v) for name, v in kw.items()})


def render(t, cols, rows, mouse):
    global HUD
    X, Y, U, V = fx.grid(cols, rows)
    dt = 0.0 if S["last"] is None else min(max(t - S["last"], 0.0), 0.1)
    S["last"] = t
    fxp, fyp = S["fire"]
    flick = 1.0 + 0.18 * (fx.noise(t * 7.0, 0.5) - 0.5) * 2 + 0.06 * math.sin(t * 23)

    # night sky with stars and a faint band of the milky way
    img = fx.gradient([(0.0, "#03040c"), (0.55, "#0b1230"), (0.75, "#1a1c33"), (1.0, "#1a1c33")], V)
    img += (S["band"] * 0.25)[..., None] * fx.rgb("#8f9fd6")
    fx.glitter(img, (V < 0.55) * 1.0, t, colour="#e8eeff", density=0.02, speed=1.2, seed=4, strength=1.0)
    stars = fx.glitter.count

    # pines, far to near, each layer darker and less hazy
    for i, (mask, col) in enumerate(zip(S["layers"], ("#1a2338", "#0e1524", "#060a12"))):
        img[mask] = fx.rgb(col)

    # the clearing: soil and grass, lit warm near the fire
    soil = fx.mix(fx.rgb("#07080a"), fx.rgb("#1f1d16"), S["soil"])
    img[S["ground"]] = soil[S["ground"]]
    d = np.sqrt(((X - fxp) / cols * 2.6) ** 2 + ((Y - fyp) / rows * 3.2) ** 2)
    warm = np.exp(-d * 3.8) * flick
    img += (warm * S["ground"] * 0.55)[..., None] * fx.rgb("#ff8a3c")
    # firelight reaching the nearest trees
    img += (np.exp(-d * 2.2) * flick * S["layers"][2] * 0.35)[..., None] * fx.rgb("#ff7a30")

    # tent: lit on the side that faces the fire, glowing flap, long shadow thrown away from the flames
    fx.shadow(img, S["tent"] * 1.0, dx=-cols * 0.06, dy=1, soft=3, strength=0.6)
    canvas = fx.mix(fx.rgb("#2a2019"), fx.rgb("#f0b46a"), S["tent_k"] ** 1.3 * (0.85 + 0.15 * flick))
    canvas *= (0.85 + 0.3 * fx.noise(X * 0.9, Y * 0.2))[..., None]  # canvas folds
    img[S["tent"]] = canvas[S["tent"]]
    img[S["flap"]] = fx.rgb("#ffcf86") * 0.55 * flick

    # logs
    fx.line(img, fxp - 9, fyp + 2, fxp + 8, fyp - 1, "#3d2416", width=2)
    fx.line(img, fxp - 8, fyp - 1, fxp + 9, fyp + 2, "#4f2f1c", width=2)
    img += (np.exp(-(((X - fxp) / 7) ** 2 + ((Y - fyp) / 1.6) ** 2)) * 0.9 * flick)[..., None] * fx.rgb("#ff5a1a")

    # the flame: rising noise squeezed into a teardrop, coloured by heat
    fh, fw = rows * 0.21, cols * 0.045
    box = S["flame_box"]  # the flame only needs noise inside its own small box
    Xb, Yb = X[box], Y[box]
    dy = (fyp - Yb) / fh
    dx = (Xb - fxp) / fw
    turb = fx.noise(Xb * 0.35, Yb * 0.35 + t * 6.0) * 0.6 + fx.noise(Xb * 0.8, Yb * 0.8 + t * 9.0) * 0.4
    width = np.maximum(1.15 - dy * 0.95, 0.05)
    body = np.clip(1 - dy, 0, 1) * np.clip(1 - np.abs(dx) / width, 0, 1)
    heat = np.where((dy > -0.05) & (dy < 1.1), body * (0.45 + 1.1 * turb), 0) * flick
    flame = fx.gradient([(0.0, "#000000"), (0.2, "#6e1206"), (0.45, "#e2440e"), (0.7, "#ffb02e"), (1.0, "#fff4c8")], heat)
    k = fx.smoothstep(0.08, 0.3, heat)
    img[box] = fx.mix(img[box], flame * 1.3, k)
    fx.glow(img, fxp, fyp - fh * 0.3, rows * 0.06, "#ff9a40", strength=0.55 * flick)

    # embers rising and swirling, smoke drifting, fireflies at the forest edge
    emb, smk, fl = S["embers"], S["smoke"], S["flies"]
    emit(emb, 0, 40 * flick, dt, x=lambda n: fxp + rng.normal(0, 3, n), y=lambda n: fyp - rng.uniform(2, fh * 0.6, n),
         vx=lambda n: rng.normal(0, 2, n), vy=lambda n: -rng.uniform(8, 20, n), life=lambda n: rng.uniform(1.2, 3.5, n),
         colour=lambda n: fx.gradient([(0, "#ff5a10"), (1, "#ffd27a")], rng.random(n)), size=lambda n: rng.uniform(0.6, 1.2, n))
    emit(smk, 1, 10, dt, x=lambda n: fxp + rng.normal(0, 2, n), y=fyp - fh, vx=lambda n: rng.normal(1.5, 1, n),
         vy=lambda n: -rng.uniform(3, 6, n), life=8, colour="#6a6670", size=0.25)
    emit(fl, 2, 3, dt, x=lambda n: rng.uniform(0, 1, n) * cols, y=lambda n: rng.uniform(0.5, 0.75, n) * rows,
         vx=lambda n: rng.normal(0, 1, n), vy=lambda n: rng.normal(0, 1, n), life=6, colour="#c8ff6a", size=0.9)
    emb.update(t, gravity=3.0, wind=1.5, drag=0.4, turbulence=6.0, bounds=(cols, rows))
    smk.update(t, wind=2.5, drag=0.3, turbulence=2.0, bounds=(cols, rows))
    fl.update(t, drag=0.5, turbulence=3.0, bounds=(cols, rows))
    smk.draw(img, glow=0.9, fade=2.0)
    emb.draw(img, glow=0.45, fade=0.4, twinkle=0.5)
    fl.draw(img, glow=0.6, fade=1.5, twinkle=0.9)

    if mouse:  # a torch beam from the visitor
        fx.glow(img, mouse[0], mouse[1], rows * 0.04, "#fff1c0", strength=0.5)

    fx.vignette(img, 0.5)
    HUD = f"campfire   embers {emb.count:>3}   fireflies {fl.count:>2}   stars {stars:>3}   flame {flick * 100:>3.0f}%"
    return fx.quantize(fx.finish(img, exposure=1.1, saturation=1.1), PALETTE, dither=0.45)
