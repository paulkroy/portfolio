"""studio: a small effects kit for the Studio's Python scenes (import studio as fx).

Everything works on whole numpy arrays at once, so a scene of ~30,000 glowing dots renders in a
few milliseconds. Images are float arrays of shape (rows, cols, 3) in linear 0..1 light; adding
light past 1.0 is fine, finish() rolls it off softly like film.

The kit is forgiving on purpose: masks and blend factors can be (rows, cols), (rows, cols, 1) or
(rows, cols, 1, 1), and every effect edits the image in place AND returns it, so both
`fx.glow(img, ...)` and `img = fx.glow(img, ...)` work.
"""
import math
import numpy as np

_rng = np.random.default_rng(1234)
_LATTICE = _rng.random((256, 256)).astype(np.float32)
_FLAT = _LATTICE.ravel()
_GRID = {}
_SPARKLE = {}
_NAMED = {"white": "#ffffff", "black": "#000000", "red": "#ff0000", "green": "#00ff00", "blue": "#0000ff",
          "yellow": "#ffff00", "orange": "#ff8800", "gold": "#ffd700", "pink": "#ffc0cb", "purple": "#800080",
          "cyan": "#00ffff", "grey": "#808080", "gray": "#808080", "brown": "#8b4513", "navy": "#000080"}


# ---------------------------------------------------------------- shapes

def _squeeze(a):
    """Drops stray size-1 axes after the first two: (r, c, 1, 1) -> (r, c), (r, c, 1, 3) -> (r, c, 3)."""
    a = np.asarray(a, np.float32)
    while a.ndim > 2:
        axes = [i for i in range(2, a.ndim) if a.shape[i] == 1]
        if not axes:
            break
        a = np.squeeze(a, axis=axes[0])
    return a


def field(a, shape):
    """Any mask-like value as a (rows, cols) float array: scalars, (r, c), (r, c, 1) or colour arrays."""
    a = _squeeze(a)
    if a.ndim == 3 and a.shape[-1] == 3:
        a = a.mean(axis=-1)
    return np.broadcast_to(a, shape[:2]) if a.ndim <= 2 else a.reshape(shape[:2])


def image(img):
    """img as a float32 (rows, cols, 3) array, sharing memory with the input whenever it can."""
    if img is None:
        raise ValueError("img is None: an fx call returned nothing into it? fx functions return the image")
    a = np.asarray(img)
    if a.dtype.kind != "f":  # integer images (e.g. uint8 0-255) become float 0..1
        a = a.astype(np.float32) / (255.0 if a.dtype == np.uint8 else 1.0)
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, axis=2)
    elif a.ndim > 3:
        a = _squeeze(a)
    if a.ndim != 3 or a.shape[-1] != 3:
        raise ValueError(f"img must have shape (rows, cols, 3), got {np.shape(img)}")
    return a


# ---------------------------------------------------------------- basics

def grid(cols, rows):
    """(X, Y, U, V): cell coordinates and the same normalised to 0..1. Cached per size."""
    key = (cols, rows)
    if key not in _GRID:
        Y, X = np.mgrid[0:rows, 0:cols].astype(np.float32)
        _GRID.clear()
        _GRID[key] = (X, Y, X / max(cols - 1, 1), Y / max(rows - 1, 1))
    return _GRID[key]


def canvas(cols, rows, colour=(0, 0, 0)):
    img = np.empty((rows, cols, 3), np.float32)
    img[:] = rgb(colour)
    return img


def rgb(c):
    """'#ffcc88', (255, 204, 136) or (1.0, 0.8, 0.5) -> float array 0..1."""
    if isinstance(c, str):
        c = _NAMED.get(c.strip().lower(), c).strip().lstrip("#")
        if len(c) in (3, 4):  # short form, '#fa0'
            c = "".join(ch * 2 for ch in c[:3])
        c = c[:6]
        return np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255.0
    a = np.asarray(c, np.float32)
    return a / 255.0 if a.max() > 1.0 else a


def mix(a, b, k):
    """a + (b - a) * k. k can be a number, a (rows, cols) mask or per-channel; shapes are lined up for you."""
    a, b = _squeeze(a), _squeeze(b)
    k = _squeeze(k)
    colour = (a.ndim and a.shape[-1] == 3) or (b.ndim and b.shape[-1] == 3)
    if k.ndim and colour and (k.shape[-1] != 3 or k.ndim >= max(a.ndim, b.ndim)):
        k = k[..., None]  # one blend factor per pixel, shared by r, g and b
    return a + (b - a) * k


def smoothstep(e0, e1, x):
    k = np.clip((np.asarray(x, np.float32) - e0) / (e1 - e0), 0.0, 1.0)
    return k * k * (3.0 - 2.0 * k)


def gradient(stops, k):
    """Colour ramp: stops = [(0.0, '#123'), (0.6, '#abc'), (1.0, '#fff')], k = any array 0..1."""
    k = np.clip(_squeeze(k), 0.0, 1.0)
    pos = np.array([s[0] for s in stops], np.float32)
    cols = np.stack([rgb(s[1]) for s in stops])
    out = np.empty(k.shape + (3,), np.float32)
    for ch in range(3):
        out[..., ch] = np.interp(k, pos, cols[:, ch])
    return out


def hash2(x, y, seed=0):
    """Stable pseudo-random 0..1 per integer cell, for twinkles and scatter."""
    h = (np.asarray(x, np.int64) * 374761393 + np.asarray(y, np.int64) * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFF).astype(np.float32) / float(0xFFFFFF)


# ---------------------------------------------------------------- noise

def noise(x, y):
    """Smooth value noise, about one feature per unit."""
    x = np.asarray(x, np.float32)
    y = np.asarray(y, np.float32)
    xf, yf = np.floor(x), np.floor(y)
    fx, fy = x - xf, y - yf
    fx = fx * fx * (3.0 - 2.0 * fx)
    fy = fy * fy * (3.0 - 2.0 * fy)
    xi = xf.astype(np.int32) & 255
    yi = (yf.astype(np.int32) & 255) << 8
    xi1 = (xi + 1) & 255
    yi1 = (yi + 256) & 0xFF00
    a, b = np.take(_FLAT, yi + xi), np.take(_FLAT, yi + xi1)
    c, d = np.take(_FLAT, yi1 + xi), np.take(_FLAT, yi1 + xi1)
    ab = a + (b - a) * fx
    return ab + (c + (d - c) * fx - ab) * fy


def fbm(x, y, octaves=4, lacunarity=2.03, gain=0.5):
    """Fractal noise in roughly 0..1: soft clouds, foliage clumps, bark, terrain."""
    total, amp, norm = 0.0, 0.5, 0.0
    x = np.asarray(x, np.float32)
    y = np.asarray(y, np.float32)
    for i in range(octaves):
        total = total + amp * noise(x, y)
        norm += amp
        x, y, amp = x * lacunarity + 17.3, y * lacunarity + 5.1 * (i + 1), amp * gain
    return total / norm


# ---------------------------------------------------------------- filters

def blur(a, r=2):
    """Fast box blur (twice, so it looks gaussian) over the first two axes."""
    r = int(r)
    if r < 1:
        return a
    out = np.asarray(a, np.float32)
    for _ in range(2):
        for axis in (0, 1):
            n = out.shape[axis]
            pad = [(0, 0)] * out.ndim
            pad[axis] = (r + 1, r)
            c = np.cumsum(np.pad(out, pad, mode="edge"), axis=axis, dtype=np.float32)
            hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
            lo = np.take(c, np.arange(0, n), axis=axis)
            out = (hi - lo) / (2 * r + 1)
    return out


def shift(a, dx, dy, fill=0.0):
    """Moves an array by whole cells (for shadows and parallax)."""
    dx, dy = int(round(dx)), int(round(dy))
    out = np.full_like(a, fill)
    h, w = a.shape[:2]
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = a[ys, xs]
    return out


# ---------------------------------------------------------------- light and atmosphere

def glow(img, x, y, radius, colour, strength=1.0, falloff=2.0):
    """Adds a soft round light (sun, moon halo, lantern, fire). Returns img."""
    img = image(img)
    X, Y, _, _ = grid(img.shape[1], img.shape[0])
    d = np.sqrt((X - x) ** 2 + (Y - y) ** 2) / max(float(radius), 1e-3)
    light = strength / (1.0 + d ** falloff)
    img += light[..., None] * rgb(colour)
    return img


def god_rays(img, x, y, colour, t=0.0, strength=0.5, length=1.0, spread=(0, math.pi), beams=9.0, mask=None):
    """Shafts of light fanning out from (x, y): through leaves, clouds or a window.
    spread = (min angle, max angle) in radians, 0 = right, pi/2 = down. mask (0..1) blocks rays. Returns img."""
    img = image(img)
    X, Y, _, _ = grid(img.shape[1], img.shape[0])
    dx, dy = X - x, Y - y
    ang = np.arctan2(dy, dx)
    dist = np.sqrt(dx * dx + dy * dy) / max(img.shape[0], 1)
    shafts = noise(ang * beams + t * 0.15, t * 0.07) * 0.6 + noise(ang * beams * 2.7 - t * 0.1, 3.0) * 0.4
    shafts = smoothstep(0.45, 0.85, shafts)
    inside = smoothstep(spread[0], spread[0] + 0.15, ang) * (1 - smoothstep(spread[1] - 0.15, spread[1], ang))
    k = shafts * inside * np.exp(-dist / max(length, 1e-3)) * strength
    if mask is not None:
        k = k * (1.0 - field(mask, img.shape))
    img += k[..., None] * rgb(colour)
    return img


def haze(img, depth, colour, amount=0.6):
    """Atmospheric depth: far things (depth near 1) fade towards the haze colour. Returns img."""
    img = image(img)
    img[:] = mix(img, rgb(colour), np.clip(field(depth, img.shape), 0, 1) * amount)
    return img


def vignette(img, amount=0.35):
    """Darkens the corners. Returns img."""
    img = image(img)
    _, _, U, V = grid(img.shape[1], img.shape[0])
    d = (U - 0.5) ** 2 + (V - 0.5) ** 2
    img *= (1.0 - amount * smoothstep(0.08, 0.5, d))[..., None]
    return img


def shadow(img, mask, dx=2, dy=3, soft=2, strength=0.5):
    """Casts a soft drop shadow of mask (0..1) offset by (dx, dy). Returns img."""
    img = image(img)
    s = blur(shift(np.ascontiguousarray(field(mask, img.shape)), dx, dy), soft)
    s = np.clip(s, 0, 1) * strength
    img *= (1.0 - s)[..., None]
    return img


# ---------------------------------------------------------------- water

def reflect(img, horizon, t=0.0, strength=0.65, wobble=1.2, tint=(0.75, 0.85, 1.0), ripple=0.35):
    """Mirrors everything above row `horizon` into the water below it, with moving ripples. Returns img."""
    img = image(img)
    rows, cols = img.shape[:2]
    h = int(horizon if horizon > 1 else horizon * rows)  # a row, or a fraction of the height
    if h <= 0 or h >= rows:
        return img
    X, Y, _, _ = grid(cols, rows)
    y = Y[h:]
    depth = (y - h) / max(rows - h, 1)
    wob = wobble * (0.4 + depth) * (np.sin(y * 0.9 - t * 2.1) + 0.6 * np.sin(y * 2.3 + X[h:] * 0.15 + t * 3.0))
    sy = np.clip(2 * h - y - 1 + np.round(wob * 0.3), 0, h - 1).astype(np.int64)
    sx = np.clip(X[h:] + np.round(wob), 0, cols - 1).astype(np.int64)
    mirrored = img[sy, sx] * rgb(tint)
    bands = noise(X[h:] * 0.08 + t * 0.2, y * 0.9 - t * 0.6)
    lit = 1.0 + ripple * (smoothstep(0.55, 0.8, bands) - 0.5 * smoothstep(0.2, 0.05, bands))
    img[h:] = mix(img[h:], mirrored * lit[..., None], strength * (1 - depth * 0.35))
    return img


def glitter(img, mask, t, colour="#fff8e0", density=0.06, speed=3.0, seed=0, strength=1.4):
    """Twinkling sparkles where mask > 0 (sun on water, frost, stars, magic). Returns img;
    how many are lit is in fx.glitter.count (handy for a HUD)."""
    img = image(img)
    rows, cols = img.shape[:2]
    key = (cols, rows, seed, round(density, 4))
    if key not in _SPARKLE:
        X, Y, _, _ = grid(cols, rows)
        idx = np.flatnonzero(hash2(X, Y, seed) < density)  # only these cells can ever sparkle
        if len(_SPARKLE) > 8:
            _SPARKLE.clear()
        _SPARKLE[key] = (idx, hash2(X, Y, seed + 7).ravel()[idx] * 6.283, 0.5 + hash2(X, Y, seed + 3).ravel()[idx])
    idx, phase, rate = _SPARKLE[key]
    tw = np.maximum(0.0, np.sin(t * speed * rate + phase)) ** 12
    s = tw * np.ascontiguousarray(field(mask, img.shape)).ravel()[idx]
    flat = img.reshape(-1, 3)
    c = rgb(colour) * strength
    flat[idx] += s[:, None] * c
    # a soft cross around the brightest ones
    big = s > 0.6
    if big.any():
        bi, bs = idx[big], s[big][:, None] * c * 0.35
        by, bx = bi // cols, bi % cols
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            ny, nx = by + dy, bx + dx
            ok = (ny >= 0) & (ny < rows) & (nx >= 0) & (nx < cols)
            np.add.at(flat, ny[ok] * cols + nx[ok], bs[ok])
    if not np.shares_memory(flat, img):  # img was a non-contiguous view, so write the result back
        img[...] = flat.reshape(img.shape)
    glitter.count = int((s > 0.3).sum())
    return img


glitter.count = 0


# ---------------------------------------------------------------- particles

class Particles:
    """A pool of particles: falling leaves, snow, embers, fireflies, rain, dust.

        leaves = fx.Particles(200)
        leaves.emit(5, x=..., y=..., vx=..., vy=..., life=6, colour='#e8a040')
        leaves.update(t, gravity=4, wind=2, sway=3)
        leaves.draw(img, glow=0.5)
    """

    def __init__(self, capacity=500, seed=0):
        self.n = capacity
        self.rng = np.random.default_rng(seed)
        z = lambda: np.zeros(capacity, np.float32)
        self.x, self.y, self.vx, self.vy = z(), z(), z(), z()
        self.age, self.life, self.size, self.phase = z(), z(), z(), self.rng.random(capacity).astype(np.float32) * 6.283
        self.colour = np.zeros((capacity, 3), np.float32)
        self.alive = np.zeros(capacity, bool)
        self.t = None

    @property
    def count(self):
        return int(self.alive.sum())

    def emit(self, k, x, y, vx=0.0, vy=0.0, life=4.0, colour="#ffffff", size=1.0):
        """Spawns up to k particles. Any argument can be a number or an array of k values."""
        free = np.flatnonzero(~self.alive)[: int(k)]
        m = len(free)
        if m == 0:
            return
        pick = lambda v: np.broadcast_to(np.asarray(v, np.float32), (int(k),))[:m] if np.ndim(v) else np.full(m, v, np.float32)
        self.x[free], self.y[free] = pick(x), pick(y)
        self.vx[free], self.vy[free] = pick(vx), pick(vy)
        self.life[free], self.size[free] = pick(life), pick(size)
        self.age[free] = 0.0
        c = rgb(colour) if isinstance(colour, str) or np.ndim(colour) == 1 else np.asarray(colour, np.float32)[:m]
        self.colour[free] = c
        self.alive[free] = True

    def update(self, t, gravity=0.0, wind=0.0, drag=1.0, sway=0.0, turbulence=0.0, bounds=None):
        """Moves everything by the time since the last update (cells per second)."""
        dt = 0.0 if self.t is None else float(np.clip(t - self.t, 0.0, 0.1))
        self.t = t
        a = self.alive
        if not a.any() or dt == 0.0:
            return
        self.vy[a] += gravity * dt
        if drag:
            self.vx[a] += (wind - self.vx[a]) * min(1.0, drag * dt)
        if turbulence:
            self.vx[a] += (noise(self.x[a] * 0.1, t * 0.5 + self.phase[a]) - 0.5) * turbulence * dt * 10
            self.vy[a] += (noise(self.y[a] * 0.1 + 9, t * 0.5 + self.phase[a]) - 0.5) * turbulence * dt * 10
        sw = np.sin(t * 1.7 + self.phase[a]) * sway if sway else 0.0
        self.x[a] += (self.vx[a] + sw) * dt
        self.y[a] += self.vy[a] * dt
        self.age[a] += dt
        dead = a & (self.age > self.life)
        if bounds is not None:
            cols, rows = bounds
            dead |= a & ((self.x < -4) | (self.x > cols + 4) | (self.y > rows + 4) | (self.y < -20))
        self.alive &= ~dead

    def draw(self, img, glow=0.4, fade=0.25, twinkle=0.0):
        """Adds every live particle as a bright dot with a soft halo, fading in and out."""
        img = image(img)
        a = np.flatnonzero(self.alive)
        if len(a) == 0:
            return img
        rows, cols = img.shape[:2]
        k = np.clip(self.age[a] / fade, 0, 1) * np.clip((self.life[a] - self.age[a]) / fade, 0, 1)
        if twinkle:
            k = k * (1 - twinkle + twinkle * (0.5 + 0.5 * np.sin(self.age[a] * 9 + self.phase[a] * 3)))
        c = self.colour[a] * (k * np.maximum(self.size[a], 0.2))[:, None]
        xi = np.round(self.x[a]).astype(np.int64)
        yi = np.round(self.y[a]).astype(np.int64)
        for dx, dy, w in ((0, 0, 1.0), (1, 0, glow), (-1, 0, glow), (0, 1, glow), (0, -1, glow)):
            if w <= 0:
                continue
            px, py = xi + dx, yi + dy
            ok = (px >= 0) & (px < cols) & (py >= 0) & (py < rows)
            np.add.at(img, (py[ok], px[ok]), c[ok] * w)
        return img


# ---------------------------------------------------------------- drawing helpers

def line(img, x0, y0, x1, y1, colour, width=1.0, alpha=1.0):
    """A line (ropes, masts, branches). Returns img."""
    img = image(img)
    n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 2
    k = np.linspace(0, 1, n, dtype=np.float32)
    xs, ys = x0 + (x1 - x0) * k, y0 + (y1 - y0) * k
    rows, cols = img.shape[:2]
    c = rgb(colour)
    r = int(max(0, math.ceil(width / 2 - 0.5)))
    for oy in range(-r, r + 1):
        for ox in range(-r, r + 1):
            px, py = np.round(xs + ox).astype(np.int64), np.round(ys + oy).astype(np.int64)
            ok = (px >= 0) & (px < cols) & (py >= 0) & (py < rows)
            img[py[ok], px[ok]] = mix(img[py[ok], px[ok]], c, alpha)
    return img


def ellipse(cols, rows, x, y, rx, ry, soft=1.0):
    """0..1 mask of a soft ellipse (shadows, puddles, moons)."""
    X, Y, _, _ = grid(cols, rows)
    d = np.sqrt(((X - x) / max(rx, 1e-3)) ** 2 + ((Y - y) / max(ry, 1e-3)) ** 2)
    return 1.0 - smoothstep(1.0 - soft / max(rx, 1.0), 1.0, d)


def finish(img, exposure=1.0, gamma=1.0, saturation=1.0):
    """Soft filmic roll-off so stacked lights glow instead of clipping. Returns 0..255 uint8."""
    x = np.maximum(image(img) * exposure, 0.0)
    x = x / (1.0 + 0.35 * np.maximum(x - 0.7, 0.0))  # gentle shoulder above 0.7
    if saturation != 1.0:
        g = x.mean(axis=2, keepdims=True)
        x = g + (x - g) * saturation
    if gamma != 1.0:
        x = np.maximum(x, 0.0) ** (1.0 / gamma)
    return (np.clip(x, 0.0, 1.0) * 255.0).astype(np.uint8)
