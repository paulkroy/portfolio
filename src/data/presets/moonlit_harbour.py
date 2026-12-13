"""Moonlit harbour: a lighthouse sweeping its beam over a calm sea, a lantern on the pier, a boat at anchor.

Glowing dots with the studio effects kit: twinkling stars, a haloed moon, drifting moonlit clouds,
the whole sky mirrored in the swell, a glittering moon path, sea fog and shooting stars.
"""
import math
import numpy as np
import studio as fx

MODE = "dots"
CELL = 5
BLOOM = 0.85

# Pixel-art palette for this scene, darkest first; each frame is snapped to it with dithering
PALETTE = [
    "#070d1e", "#0b1429", "#0e1a34", "#291817", "#12203e", "#172646", "#1b2c4f", "#482b20",
    "#1f3357", "#263b5f", "#583b2d", "#2d4468", "#334c73", "#3a557b", "#635851", "#465e81",
    "#576a88", "#627799", "#82786d", "#7487a8", "#8d9bb3", "#aab5c8", "#d5d5d7", "#f7f9f9",
    "#e8a040", "#ffc870",  # lantern amber, kept by hand
]
rng = np.random.default_rng(5)


def setup(cols, rows):
    global S
    X, Y, U, V = fx.grid(cols, rows)
    S = {"horizon": int(rows * 0.6)}
    # a rocky headland on the left with the lighthouse on top
    head = 0.47 + 0.08 * fx.smoothstep(0.0, 0.34, U) + 0.03 * fx.fbm(U * 9, 2.0, 3) - 0.02 * fx.smoothstep(0.1, 0.0, U)
    S["head"] = (V > head) & (V < 0.6) & (U < 0.36)
    S["rock"] = fx.fbm(X * 0.2, Y * 0.3, 3)
    # far hills on the right, faint in the haze
    S["far"] = (V > 0.53 + 0.04 * fx.fbm(U * 4 + 9, 1.0, 3)) & (V < 0.6) & (U > 0.45)
    # lighthouse: a tapering tower with red bands
    lx, base, top = 0.19, 0.5, 0.22
    k = np.clip((V - top) / (base - top), 0, 1)
    half = (0.016 + 0.012 * k) * rows / cols * 1.6
    S["tower"] = (np.abs(U - lx) < half) & (V > top) & (V < base)
    S["tower_side"] = np.clip((U - lx) / half * 0.5 + 0.5, 0, 1)
    S["band"] = (np.floor((V - top) / 0.045) % 2) == 1
    S["lamp"] = (cols * lx, rows * (top - 0.02))
    S["cap"] = (np.abs(U - lx) < half * 0.9) & (V > top - 0.045) & (V <= top - 0.025)
    # pier from the right, posts into the water
    S["deck"] = (U > 0.56) & (V > 0.665) & (V < 0.69)
    posts = np.zeros_like(U, bool)
    for px in np.arange(0.58, 1.0, 0.07):
        posts |= (np.abs(U - px) < 0.006) & (V >= 0.69) & (V < 0.76)
    S["posts"] = posts
    S["lantern"] = (cols * 0.585, rows * 0.6)
    S["plank"] = fx.noise(X * 0.6, 0.5)
    S["crater"] = fx.fbm(X * 0.4, Y * 0.4, 2)
    S["sky_rows"], S["fog_rows"] = int(rows * 0.5), (int(rows * 0.5), int(rows * 0.8))
    # particles
    S["stars"] = fx.Particles(6, seed=1)
    S["mist"] = fx.Particles(60, seed=2)
    S["next_star"] = 2.0


def boat(img, t, cols, rows):
    """A small sailing boat at anchor, bobbing on the swell."""
    bx = cols * 0.42 + math.sin(t * 0.3) * 2
    by = rows * 0.705 + math.sin(t * 1.4) * 0.9
    tilt = math.sin(t * 1.1 + 0.6) * 0.06
    X, Y, _, _ = fx.grid(cols, rows)
    dx, dy = X - bx, Y - by
    rx, ry = dx * math.cos(tilt) + dy * math.sin(tilt), -dx * math.sin(tilt) + dy * math.cos(tilt)
    w = cols * 0.055
    hull = (ry > -2) & (ry < 2.5) & (np.abs(rx) < w - (ry + 2) * 1.4)
    img[hull] = fx.mix(fx.rgb("#2a1c18"), fx.rgb("#6c4a36"), fx.smoothstep(-2, 2.5, -ry[hull]))
    stripe = hull & (np.abs(ry + 1.2) < 0.5)
    img[stripe] = fx.rgb("#c9b48a") * 0.55
    mx, my = bx + math.sin(tilt) * 0, by - 2
    fx.line(img, mx, my, mx + math.sin(tilt) * rows * 0.16, my - rows * 0.16, "#3c2e28", width=1)
    sail = (rx > 1) & (rx < w * 0.8) & (ry < -2.5) & (ry > -rows * 0.15) & (rx < (ry + rows * 0.15) * 0.55)
    img[sail] = fx.mix(fx.rgb("#8d97ad"), fx.rgb("#d9e0ee"), fx.smoothstep(0, w * 0.8, rx[sail]))
    return bx, by - 3


def render(t, cols, rows, mouse):
    global HUD
    X, Y, U, V = fx.grid(cols, rows)
    h = S["horizon"]
    moon = (cols * 0.74, rows * 0.2)

    # sky: deep navy to a teal glow at the horizon, stars, the moon and its halo
    img = fx.gradient([(0.0, "#05091c"), (0.4, "#0f1f45"), (0.6, "#2c5167"), (1.0, "#2c5167")], V)
    fx.glitter(img, (V < 0.55) * 1.0, t, colour="#e6eeff", density=0.018, speed=1.4, seed=3, strength=1.0)
    stars = fx.glitter.count
    img += ((fx.hash2(X, Y, 9) < 0.012) * (V < 0.55) * 0.35)[..., None] * fx.rgb("#c8d6ff")
    fx.glow(img, *moon, radius=rows * 0.16, colour="#4f6fa8", strength=0.5, falloff=1.6)
    disc = fx.ellipse(cols, rows, *moon, rows * 0.055, rows * 0.055, soft=1.0)
    img = fx.mix(img, fx.mix(fx.rgb("#fffbea"), fx.rgb("#d9d6c8"), fx.smoothstep(0.5, 0.7, S["crater"])), disc)
    fx.glow(img, *moon, radius=rows * 0.06, colour="#fff6dc", strength=0.6)
    # clouds drifting across, rim-lit where they pass the moon
    top = slice(0, S["sky_rows"])  # clouds only live in the upper half, so only compute them there
    cl = fx.fbm(X[top] * 0.02 + t * 0.05, Y[top] * 0.07, 3)
    dens = fx.smoothstep(0.52, 0.72, cl)
    rim = np.exp(-((X[top] - moon[0]) ** 2 + (Y[top] - moon[1]) ** 2) / (rows * 0.25) ** 2)
    cloud = fx.mix(fx.rgb("#1d2a4a"), fx.rgb("#b8c4e0"), rim)
    img[top] = fx.mix(img[top], cloud, dens * 0.8)

    # far hills and the headland with its rocks
    img[S["far"]] = fx.mix(fx.rgb("#13263a"), fx.rgb("#2c5167"), 0.35)
    rock = fx.mix(fx.rgb("#0b1220"), fx.rgb("#2b3a52"), S["rock"])
    img[S["head"]] = rock[S["head"]]

    # lighthouse tower, moonlit from the right
    side = 0.35 + 0.75 * S["tower_side"]
    paint = np.where(S["band"][..., None], fx.rgb("#a4352c"), fx.rgb("#e8e4da"))
    tw = S["tower"]
    img[tw] = (paint * side[..., None] * 0.55)[tw]
    img[S["cap"]] = fx.rgb("#1b1b22")

    # the sea: mirrored sky and moon, swell bands, the moon's glittering path
    sea = fx.gradient([(0.0, "#0b2238"), (1.0, "#040b16")], (V - 0.6) / 0.4)
    below = V >= 0.6
    img[below] = sea[below]
    fx.reflect(img, h, t, strength=0.6, wobble=1.8, tint=(0.7, 0.85, 1.0), ripple=0.6)
    path = np.exp(-((U - moon[0] / cols) / (0.035 + 0.12 * (V - 0.6))) ** 2) * below
    img += (path * 0.25)[..., None] * fx.rgb("#fff3d0")
    fx.glitter(img, path * 1.6 + below * 0.08, t, colour="#fff6dc", density=0.09, speed=2.2, seed=11)
    glints = fx.glitter.count

    # the lighthouse beam: a wedge that swings round, flaring when it points at us
    rot = t * 0.9
    lx, ly = S["lamp"]
    facing = math.sin(rot)
    reach = math.cos(rot)
    dx, dy = X - lx, Y - ly
    along = dx * np.sign(reach)
    spread = np.abs(dy) / np.maximum(along, 1e-3)
    beam = (along > 0) * np.exp(-(spread / 0.16) ** 2) * np.exp(-along / (cols * 0.6 * abs(reach) + 1)) * abs(reach)
    img += (beam * 0.6)[..., None] * fx.rgb("#ffe9b0")
    fx.glow(img, lx, ly, rows * 0.012, "#fff0c0", strength=0.9 + 2.0 * max(facing, 0) ** 4)

    # pier, its posts and the lantern on the end
    deck = fx.mix(fx.rgb("#2a1d16"), fx.rgb("#5e4331"), S["plank"])
    img[S["deck"]] = deck[S["deck"]]
    img[S["posts"]] = fx.rgb("#1d1411")
    lnx, lny = S["lantern"]
    fx.line(img, lnx, lny, lnx, rows * 0.665, "#1d1411", width=1)
    flick = 1.0 + 0.12 * math.sin(t * 9.0) + 0.08 * math.sin(t * 13.7)
    fx.glow(img, lnx, lny, rows * 0.03, "#ffb35a", strength=1.1 * flick)
    c0, c1 = max(int(lnx) - 5, 0), min(int(lnx) + 6, cols)
    cx = slice(c0, c1)
    streak = np.exp(-((X[:, cx] - lnx) / 1.6) ** 2) * fx.smoothstep(0.69, 0.75, V[:, cx]) * (1 - fx.smoothstep(0.85, 1.0, V[:, cx]))
    streak *= 0.6 + 0.4 * fx.noise(X[:, cx] * 0.5, Y[:, cx] * 0.8 - t * 3)
    img[:, cx] += (streak * 0.6)[..., None] * fx.rgb("#ffaa50")

    bx, by = boat(img, t, cols, rows)
    fx.glow(img, bx + 3, by, rows * 0.012, "#ffcc77", strength=0.7)

    # sea fog drifting along the water
    band = slice(*S["fog_rows"])
    fog = fx.fbm(X[band] * 0.03 - t * 0.08, Y[band] * 0.15, 2) * fx.smoothstep(0.5, 0.62, V[band]) * (1 - fx.smoothstep(0.7, 0.8, V[band]))
    img[band] = fx.mix(img[band], fx.rgb("#7f97b5"), fx.smoothstep(0.45, 0.8, fog) * 0.35)

    # now and then a shooting star
    st = S["stars"]
    if t > S["next_star"]:
        S["next_star"] = t + rng.uniform(3, 7)
        st.emit(1, x=rng.uniform(0.05, 0.6) * cols, y=rng.uniform(0.04, 0.25) * rows, vx=cols * 0.6, vy=rows * 0.18, life=0.7, colour="#ffffff", size=1.4)
    st.update(t, drag=0)
    for lag in (0.0, 0.03, 0.06, 0.09):  # a short fading tail
        st.x -= st.vx * lag * st.alive
        st.y -= st.vy * lag * st.alive
        st.draw(img, glow=0.5 - lag * 4, fade=0.15)
        st.x += st.vx * lag * st.alive
        st.y += st.vy * lag * st.alive

    if mouse:
        fx.glow(img, mouse[0], mouse[1], rows * 0.03, "#9fc4ff", strength=0.6)

    fx.vignette(img, 0.45)
    HUD = f"night   stars {stars:>3}   glints {glints:>3}   beam {math.degrees(rot) % 360:>5.1f}°   tide {math.sin(t * 0.3):+.2f}"
    return fx.quantize(fx.finish(img, exposure=1.1, saturation=1.05), PALETTE, dither=0.5)
