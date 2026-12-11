"""Lakeside seasons: a tree, a swing and a lake in coloured ASCII, turning summer to autumn to winter."""
import numpy as np

MODE = "ascii"
CELL = 9
RAMP = " .,:;~-=+*%#@"
BACKGROUND_DIM = 0.42

SEASON_SECONDS = 10.0
SEASONS = [
    # sky top, sky horizon, leaves dark, leaves light, grass dark, grass light, hills, particle
    dict(sky=((70, 140, 215), (190, 225, 240)), leaf=((40, 110, 45), (150, 205, 80)),
         grass=((60, 130, 50), (160, 205, 85)), hills=(90, 140, 150), fall=None),
    dict(sky=((215, 120, 80), (250, 205, 140)), leaf=((170, 55, 25), (250, 175, 55)),
         grass=((150, 110, 40), (225, 190, 85)), hills=(150, 110, 110), fall=(240, 140, 50)),
    dict(sky=((95, 115, 150), (205, 215, 230)), leaf=((175, 190, 210), (250, 252, 255)),
         grass=((200, 210, 225), (250, 252, 255)), hills=(150, 165, 190), fall=(255, 255, 255)),
]

rng = np.random.default_rng(7)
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


def fbm(x, y, octaves=3):
    total, amp = 0.0, 0.5
    for _ in range(octaves):
        total = total + amp * noise(x, y)
        x, y, amp = x * 2.03 + 17.0, y * 2.03 + 5.0, amp * 0.5
    return total


def mix(a, b, k):
    return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * k


def setup(cols, rows):
    global X, Y, U, V, FALLERS
    Y, X = np.mgrid[0:rows, 0:cols].astype(float)
    U, V = X / cols, Y / rows
    FALLERS = rng.random((160, 3))  # x, y, speed


def season_at(t):
    phase = (t / SEASON_SECONDS) % len(SEASONS)
    i = int(phase)
    k = np.clip((phase - i - 0.75) / 0.25, 0, 1)
    k = k * k * (3 - 2 * k)
    a, b = SEASONS[i], SEASONS[(i + 1) % len(SEASONS)]
    blend = {key: (mix(a[key][0], b[key][0], k), mix(a[key][1], b[key][1], k)) for key in ("sky", "leaf", "grass")}
    blend["hills"] = mix(a["hills"], b["hills"], k)
    blend["fall"] = a["fall"]
    return blend


def render(t, cols, rows, mouse):
    s = season_at(t)
    img = np.zeros((rows, cols, 3))
    chars = np.zeros((rows, cols), dtype=np.uint8)
    horizon, shore = 0.5, 0.7

    # Sky: gradient to the horizon, slow clouds lit from the side
    k = np.clip(V / horizon, 0, 1)[..., None]
    img[:] = mix(s["sky"][0], s["sky"][1], k ** 0.8)
    cloud = fbm(X * 0.045 + t * 0.25, Y * 0.14, 4)
    cloudy = (cloud > 0.56) & (V < 0.38)
    img[cloudy] = img[cloudy] * 0.55 + np.array([255, 245, 235]) * 0.45
    chars[:] = np.where(cloudy, 9, np.where(V < horizon, 1, 0))

    # Far hills, faded by haze
    hill_top = 0.43 + 0.05 * fbm(X * 0.03, np.zeros_like(X) + 3.0, 3)
    hills = (V > hill_top) & (V < horizon)
    haze = np.clip((V - hill_top) * 8, 0, 1)[..., None]
    img[hills] = mix(s["hills"], s["sky"][1], 0.35 - 0.25 * haze)[hills]
    chars[hills] = 5

    # Ground: textured grass with blades that lean in the wind
    bank = 0.97 - (V - horizon) * 1.5 + 0.015 * np.sin(Y * 0.7)
    ground = (V >= shore) | ((V >= horizon) & (U > bank))
    blade = fbm(X * 0.5 + np.sin(t * 1.3 + Y * 0.4) * 0.6, Y * 1.6, 2)
    img[ground] = mix(s["grass"][0], s["grass"][1], blade[..., None])[ground]
    chars[ground] = np.where(blade > 0.55, 11, np.where(blade > 0.4, 4, 3))[ground]

    # Tree: trunk on the right, canopy of noisy leaves with sunlight breaking through
    sway = 0.015 * np.sin(t * 0.8)
    trunk_x = 0.83 - (V - 0.75) * 0.05
    trunk = (np.abs(U - trunk_x) < 0.018 + (V - 0.1) * 0.03) & (V > 0.08) & (V < shore + 0.06)
    branch = (np.abs(V - (0.2 + (0.83 - U) * 0.35)) < 0.012) & (U > 0.48) & (U < 0.83)
    bark = fbm(X * 0.8, Y * 0.15, 2)[..., None]
    wood = trunk | branch
    wood_rgb = mix((60, 38, 26), (125, 85, 52), bark)
    img[wood] = wood_rgb[wood]
    chars[wood] = 12

    cx, cy = (U - 0.64 - sway) / 0.5, (V - 0.08) / 0.3
    canopy_shape = cx * cx + cy * cy + (fbm(X * 0.12 + sway * 40, Y * 0.18, 3) - 0.5) * 1.1
    leaves = canopy_shape < 1.0
    light = fbm(X * 0.22 + t * 0.15, Y * 0.3, 3)
    dapple = np.clip((light - 0.35) * 2.2 + (0.5 - cy * 0.3), 0, 1)[..., None]
    img[leaves] = mix(s["leaf"][0], s["leaf"][1], dapple)[leaves]
    chars[leaves] = np.clip((dapple[..., 0] * 5 + 7).astype(int), 7, 12)[leaves]

    # Swing: two ropes from the branch and a seat, swinging gently
    swing = np.sin(t * 1.2) * 0.04 * np.clip((V - 0.3) / 0.33, 0, 1)
    ropes = ((np.abs(U - (0.47 + swing)) < 0.004) | (np.abs(U - (0.55 + swing)) < 0.004)) & (V > 0.3) & (V < 0.63)
    seat = (np.abs(V - 0.63) < 0.009) & (U > 0.46 + swing) & (U < 0.56 + swing)
    img[ropes] = (150, 120, 90)
    chars[ropes] = 4
    img[seat] = (165, 110, 60)
    chars[seat] = 11

    # Soft shadow of the tree on the grass, cooler and darker
    shadow = ((U - 0.66) / 0.4) ** 2 + ((V - 0.75) / 0.06) ** 2
    shadow = np.clip(1.6 - shadow, 0, 1) * ground * (0.8 + 0.2 * light)
    img *= 1 - shadow[..., None] * np.array([0.38, 0.34, 0.22])

    # Lake: the scene above, mirrored and rippled, darker and tinted toward the sky
    lake = (V >= horizon) & ~ground
    ripple = np.round(np.sin(Y * 1.3 + t * 2.2) * 1.4 + np.sin(X * 0.15 + t) * 0.6).astype(int)
    src_y = np.clip((2 * horizon * rows - Y - 1).astype(int), 0, rows - 1)
    src_x = np.clip(X.astype(int) + ripple, 0, cols - 1)
    mirrored = img[src_y, src_x]
    depth = ((V - horizon) / (shore - horizon))[..., None]
    water = mirrored * (0.62 - 0.12 * depth) + np.array([20, 55, 85]) * (0.3 + 0.2 * depth)
    sparkle = (noise(X * 0.7 + t * 3, Y * 2.5) > 0.88) & lake
    img[lake] = water[lake]
    img[sparkle] = img[sparkle] * 0.3 + np.array([255, 240, 200]) * 0.7
    chars[lake] = np.where((Y.astype(int) + ripple) % 3 == 0, 5, 6)[lake]
    chars[sparkle] = 9

    # Trunk and swing stand in front of the water, so draw them again on top
    front = wood & (V > horizon - 0.08)
    img[front] = wood_rgb[front]
    chars[front] = 12
    img[ropes] = (150, 120, 90)
    chars[ropes] = 4
    img[seat] = (165, 110, 60)
    chars[seat] = 11

    # Falling leaves in autumn, snow in winter
    if s["fall"] is not None:
        f = FALLERS
        f[:, 1] = (f[:, 1] + 0.0025 * (0.5 + f[:, 2])) % 1.0
        f[:, 0] = (f[:, 0] + 0.0008 + 0.0015 * np.sin(t * 1.5 + f[:, 2] * 9)) % 1.0
        px = (f[:, 0] * cols).astype(int)
        py = (f[:, 1] * rows).astype(int)
        img[py, px] = s["fall"]
        chars[py, px] = 10

    return img, chars
