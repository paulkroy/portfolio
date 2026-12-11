"""Moonlit harbour: pixel art of a lighthouse, a pier and a boat under the moon, with the sea mirroring it all."""
import numpy as np

MODE = "pixel"
CELL = 5

rng = np.random.default_rng(11)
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


def setup(cols, rows):
    global X, Y, U, V, STARS, TWINKLE, HILLS, WINDOWS
    Y, X = np.mgrid[0:rows, 0:cols].astype(float)
    U, V = X / cols, Y / rows
    STARS = (rng.random((rows, cols)) > 0.993) & (V < 0.5)
    TWINKLE = rng.random((rows, cols)) * 6.28
    ridge = 0.5 - 0.06 * noise(X * 0.02, np.zeros_like(X)) - 0.03 * noise(X * 0.07, np.ones_like(X) * 9)
    HILLS = (V > ridge) & (V < 0.56)
    WINDOWS = HILLS & (rng.random((rows, cols)) > 0.985) & (V > ridge + 0.012)


def render(t, cols, rows, mouse):
    horizon = 0.56
    img = np.zeros((rows, cols, 3))

    # Night sky, warmer near the horizon, with twinkling stars
    k = np.clip(V / horizon, 0, 1)[..., None]
    img[:] = mix((8, 12, 34), (62, 48, 92), k ** 1.6)
    stars = STARS & (np.sin(t * 2.0 + TWINKLE) > -0.3)
    img[stars] = (230, 235, 255)

    # Moon with a soft halo; the pointer can move it across the sky
    mx, my = (0.72, 0.16) if mouse is None else (mouse[0] / cols, min(mouse[1] / rows, 0.42))
    aspect = cols / rows
    d = np.sqrt(((U - mx) * aspect) ** 2 + (V - my) ** 2)
    img += np.clip(0.09 - d, 0, 1)[..., None] / 0.09 * np.array([70, 70, 90]) * 0.8
    moon = d < 0.045
    crater = noise(X * 0.6, Y * 0.6) > 0.62
    img[moon] = np.where(crater[..., None], (205, 205, 215), (245, 243, 230))[moon]

    # Lighthouse beam sweeping across the sky
    lx, ly = 0.86, 0.3
    angle = np.arctan2(V - ly, (U - lx) * aspect)
    sweep = np.sin(t * 0.8)
    beam = np.clip(1 - np.abs(angle - (np.pi + sweep * 0.9)) / 0.08, 0, 1) * (V < horizon) * (U < lx)
    img += beam[..., None] * np.array([120, 110, 70]) * 0.6

    # Hills with a few lit windows
    img[HILLS] = mix((18, 20, 40), (30, 30, 58), (V[HILLS] - 0.44)[..., None] * 6)
    flicker = np.sin(t * 3 + X * 0.5) > -0.8
    img[WINDOWS & flicker] = (255, 200, 110)

    # Lighthouse: striped tower on dark rocks, glowing lamp
    tower = (np.abs(U - lx) < 0.022 - (V - ly) * 0.02) & (V > ly) & (V < horizon)
    stripes = ((V * rows).astype(int) // 4) % 2 == 0
    img[tower] = np.where(stripes[..., None], (220, 215, 205), (180, 55, 55))[tower]
    shade = tower & (U > lx)
    img[shade] *= 0.6
    lamp = (np.abs(U - lx) < 0.016) & (np.abs(V - (ly - 0.015)) < 0.015)
    img[lamp] = (255, 240, 170)
    glow = np.sqrt(((U - lx) * aspect) ** 2 + (V - ly) ** 2)
    img += np.clip(0.06 - glow, 0, 1)[..., None] / 0.06 * np.array([255, 220, 120]) * 0.5
    rocks = (V > horizon - 0.035 + 0.02 * noise(X * 0.3, Y * 0.1)) & (np.abs(U - lx) < 0.09) & (V < horizon)
    img[rocks] = mix((20, 22, 30), (50, 50, 60), noise(X * 0.8, Y * 0.8)[..., None])[rocks]

    # Sea: mirror everything above, rippled; a shimmering moon path
    sea = V >= horizon
    ripple = np.round(np.sin(Y * 0.9 + t * 1.8) * (1 + (V - horizon) * 6) + np.sin(X * 0.08 - t) * 0.5).astype(int)
    src_y = np.clip((2 * horizon * rows - Y - 1).astype(int), 0, rows - 1)
    src_x = np.clip(X.astype(int) + ripple, 0, cols - 1)
    mirrored = img[src_y, src_x]
    depth = ((V - horizon) / (1 - horizon))[..., None]
    water = mirrored * (0.55 - 0.2 * depth) + np.array([6, 16, 40]) * (0.6 + depth)
    img[sea] = water[sea]
    path = sea & (np.abs((U - mx) * aspect) < 0.03 + (V - horizon) * 0.25)
    glints = path & (noise(X * 0.4 + t * 2, Y * 1.8 - t) > 0.68)
    img[glints] = (235, 235, 220)

    # Pier on the left with posts, and a lantern casting warm light
    deck_y = 0.7
    deck = (U < 0.34) & (np.abs(V - deck_y) < 0.012)
    posts = (U < 0.34) & ((X.astype(int) % 14) < 2) & (V > deck_y) & (V < 0.86)
    img[posts] = (26, 20, 18)
    img[deck] = mix((60, 42, 30), (95, 68, 45), noise(X * 0.9, Y)[..., None])[deck]
    lantern = np.sqrt(((U - 0.3) * aspect) ** 2 + (V - (deck_y - 0.05)) ** 2)
    pole = (np.abs(U - 0.3) < 0.003) & (V > deck_y - 0.05) & (V < deck_y)
    img[pole] = (30, 24, 20)
    flame = 0.85 + 0.15 * np.sin(t * 9) * np.sin(t * 5.3)
    img += np.clip(0.12 - lantern, 0, 1)[..., None] / 0.12 * np.array([255, 160, 70]) * 0.55 * flame
    img[lantern < 0.009] = (255, 225, 150)

    # A small boat bobbing at its mooring
    bx, by = 0.5, 0.76 + 0.006 * np.sin(t * 1.4)
    hull = (np.abs(V - by) < 0.014) & (np.abs(U - bx) < 0.06 - (V - by) * 1.5)
    mast = (np.abs(U - bx) < 0.002) & (V > by - 0.11) & (V < by)
    sail = (U > bx + 0.002) & (U < bx + 0.045 * (V - (by - 0.11)) / 0.1) & (V > by - 0.11) & (V < by - 0.015)
    img[hull] = (70, 40, 32)
    img[mast] = (40, 30, 26)
    img[sail] = (200, 196, 182)
    img[sail & (U > bx + 0.025)] *= 0.75

    return img
