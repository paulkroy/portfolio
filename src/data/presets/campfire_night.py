"""Campfire night: a fire crackling in a clearing, sparks rising past the pines, its light dancing on a tent."""
import numpy as np

MODE = "ascii"
CELL = 9
RAMP = " .'`,:;-=+*^%#@"
BACKGROUND_DIM = 0.4

rng = np.random.default_rng(3)
LATTICE = rng.random((64, 64))


def noise(x, y):
    """Smooth value noise on a wrapping 64x64 lattice, for whole arrays at once."""
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - xi, y - yi
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    x0, y0 = xi & 63, yi & 63
    x1, y1 = (x0 + 1) & 63, (y0 + 1) & 63
    a, b = LATTICE[y0, x0], LATTICE[y0, x1]
    c, d = LATTICE[y1, x0], LATTICE[y1, x1]
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy


def mix(a, b, k):
    return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * k


def pines(seed, count, base, height):
    """A row of pine silhouettes as a mask, for one depth layer."""
    r = np.random.default_rng(seed)
    mask = np.zeros_like(U, dtype=bool)
    for cx in np.linspace(-0.05, 1.05, count) + r.normal(0, 0.02, count):
        h = height * r.uniform(0.7, 1.2)
        top = base - h
        width = 0.35 * h * (V - top) / h
        jag = 0.012 * np.sin((V - top) * 120)
        mask |= (V > top) & (V < base + 0.02) & (np.abs(U - cx) < np.clip(width + jag, 0, None))
    return mask


def setup(cols, rows):
    global X, Y, U, V, STARS, FAR, NEAR, SPARKS
    Y, X = np.mgrid[0:rows, 0:cols].astype(float)
    U, V = X / cols, Y / rows
    STARS = (rng.random((rows, cols)) > 0.985) & (V < 0.45)
    FAR = pines(1, 22, 0.62, 0.22)
    NEAR = pines(2, 9, 0.7, 0.4)
    SPARKS = rng.random((36, 3))  # x offset, age, speed


def render(t, cols, rows, mouse):
    img = np.zeros((rows, cols, 3))
    chars = np.zeros((rows, cols), dtype=np.uint8)
    fx, fy = 0.42, 0.8
    aspect = cols / rows
    flicker = 0.85 + 0.1 * np.sin(t * 7.3) + 0.05 * np.sin(t * 13.1)

    # Sky and stars
    img[:] = mix((10, 14, 36), (64, 52, 92), np.clip(V / 0.62, 0, 1)[..., None] ** 1.4)
    twinkle = STARS & (np.sin(t * 1.7 + X * 3.1 + Y * 1.7) > -0.2)
    img[twinkle] = (220, 225, 245)
    chars[:] = np.where(twinkle, 7, np.where(V < 0.6, 1, 0))

    # Firelight: warm falloff from the fire over everything
    dist = np.sqrt(((U - fx) * aspect) ** 2 + ((V - fy) * 1.6) ** 2)
    light = np.clip(1 - dist / 0.95, 0, 1) ** 1.6 * flicker

    # Pines in two layers: far ones hazy blue, near ones darker with firelit edges
    img[FAR] = mix((30, 40, 66), (110, 70, 45), light[..., None] * 0.7)[FAR]
    chars[FAR] = 9
    img[NEAR] = mix((16, 24, 30), (170, 90, 40), light[..., None])[NEAR]
    chars[NEAR] = 12

    # Ground: a clearing of grass and dirt lit by the fire
    ground = V > 0.68 + 0.02 * noise(X * 0.05, np.zeros_like(X))
    texture = noise(X * 0.6, Y * 1.4)
    base = mix((26, 32, 26), (60, 54, 40), texture[..., None])
    img[ground] = (base * (0.4 + 0.6 * (1 - light[..., None])) + np.array([255, 140, 60]) * light[..., None] * 0.8)[ground]
    chars[ground] = np.where(texture > 0.6, 6, np.where(texture > 0.35, 4, 3))[ground]

    # Tent on the right: lit face toward the fire, dark side away from it
    tx, ty, tw, th = 0.72, 0.8, 0.13, 0.22
    inside = (V < ty) & (V > ty - th) & (np.abs(U - tx) < tw * (V - (ty - th)) / th)
    lit_face = inside & (U < tx)
    img[inside] = (55, 60, 75)
    img[lit_face] = mix((90, 70, 55), (240, 150, 80), light[..., None] * 1.4)[lit_face]
    door = inside & (np.abs(U - tx) < 0.03 * (V - (ty - th * 0.55)) / (th * 0.55)) & (V > ty - th * 0.55)
    img[door] = (20, 18, 22)
    chars[inside] = 10
    chars[door] = 0

    # Logs and stones around the fire
    logs = (np.abs(V - fy - 0.015) < 0.012) & (np.abs(U - fx) < 0.05)
    img[logs] = (70, 40, 22)
    chars[logs] = 14
    ring = (np.abs(np.sqrt(((U - fx) * aspect) ** 2 + ((V - fy - 0.02) * 4) ** 2) - 0.07) < 0.012) & (V > fy)
    img[ring] = mix((60, 60, 65), (150, 120, 90), light[..., None])[ring]
    chars[ring] = 13

    # Flames: noise rising out of a teardrop, white-hot at the core
    up = (fy - V) / 0.26
    width = 0.07 * np.clip(1 - up, 0, 1) ** 0.7
    turb = noise(X * 0.35, Y * 0.35 + t * 6.0) - 0.5
    flame_d = np.abs(U - fx + turb * 0.03 * up) / np.maximum(width, 1e-3)
    heat = np.clip(1 - flame_d, 0, 1) * np.clip(1 - up, 0, 1) * (up > 0) * (0.8 + 0.4 * noise(X * 0.5, Y * 0.5 + t * 9))
    flame = heat > 0.15
    color = np.where((heat > 0.7)[..., None], (255, 245, 200), np.where((heat > 0.4)[..., None], (255, 180, 60), (230, 80, 30)))
    img[flame] = color[flame]
    chars[flame] = np.clip((heat * 10 + 5).astype(int), 6, 14)[flame]

    # Sparks drifting up and fading out
    s = SPARKS
    s[:, 1] += 0.008 * (0.4 + s[:, 2])
    done = s[:, 1] > 1
    s[done, 1] = 0
    s[done, 0] = rng.random(done.sum())
    sx = fx + (s[:, 0] - 0.5) * 0.1 + np.sin(t * 2 + s[:, 2] * 9) * 0.06 * s[:, 1]
    sy = fy - 0.12 - s[:, 1] * 0.5
    px = np.clip((sx * cols).astype(int), 0, cols - 1)
    py = np.clip((sy * rows).astype(int), 0, rows - 1)
    fade = (1 - s[:, 1])[:, None]
    img[py, px] = np.array([255, 170, 70]) * fade + img[py, px] * (1 - fade)
    chars[py, px] = 7

    return img, chars
