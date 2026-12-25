# The five terrains of the paid campaigns, drawn by code: Salvage yards (Ashen), the Foundry (Recast), Living ground
# (Elders), Crystal fields (Shards) and Deep dust (Veil). Every picture repeats without a seam.
# Writes terrain/<look>-ground.jpg, -rocktop.jpg (1024 x 1024) and -cliff.jpg (1024 x 256).  Run: python3 tools/procpacks.py [out folder]
import sys
import numpy as np
from PIL import Image, ImageDraw
OUT = sys.argv[1] if len(sys.argv) > 1 else 'terrain'
N = 1024

class Tex:
    def __init__(s, seed, h=N):
        s.r = np.random.default_rng(seed); s.h = h
        fx, fy = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(h) * N); s.fx, s.fy, s.K = fx, fy, np.hypot(fx, fy)
    def band(s, lo, hi, sx=1, sy=1):  # noise with details between lo and hi per picture; sx, sy stretch it
        k = np.hypot(s.fx * sx, s.fy * sy)
        v = np.real(np.fft.ifft2(np.fft.fft2(s.r.standard_normal((s.h, N))) * ((k >= lo) & (k < hi)))); return ((v - v.mean()) / (v.std() + 1e-9)).astype(np.float32)
    def blot(s, lo, hi): return (s.band(lo, hi) + 0.55 * s.band(hi, hi * 4) + 0.3 * s.band(hi * 4, hi * 14)) / 1.18  # ragged stains
    def wrap(s, fn, n):  # n shapes, drawn again over every edge
        im = Image.new('L', (N, s.h), 0); d = ImageDraw.Draw(im)
        for _ in range(n):
            x, y, seed = s.r.random() * N, s.r.random() * s.h, int(s.r.integers(1 << 30))
            for ox in (-N, 0, N):
                for oy in (-s.h, 0, s.h): fn(d, x + ox, y + oy, np.random.default_rng(seed))
        return np.asarray(im).astype(np.float32) / 255
    def cells(s, m):  # voronoi: distance to the border between cells, and a random value per cell
        p = s.r.random((m, 2)) * [N, s.h]; P = np.concatenate([p + [ox, oy] for ox in (-N, 0, N) for oy in (-s.h, 0, s.h)])
        ys, xs = np.mgrid[0:s.h:2, 0:N:2].astype(np.float32); d1 = np.full(xs.shape, 1e9, np.float32); d2 = d1.copy(); idx = np.zeros(xs.shape, np.int32)
        for i, (px, py) in enumerate(P):
            d = (xs - px) ** 2 + (ys - py) ** 2; near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d)); idx = np.where(near, i % m, idx); d1 = np.where(near, d, d1)
        big = lambda a, q: np.asarray(Image.fromarray(a).resize((N, s.h), q))
        return big((np.sqrt(d2) - np.sqrt(d1)).astype(np.float32), Image.BILINEAR), (s.r.random(m) * 2 - 1)[big(idx, Image.NEAREST)].astype(np.float32)

c = lambda *a: np.array(a, np.float32)
mix = lambda a, b, t: a * (1 - t[..., None]) + b * t[..., None]
clip = lambda v: np.clip(v, 0, 1)
shade = lambda v, k=1.0: (v - np.roll(np.roll(v, 2, 0), 2, 1)) * k  # light from the top left
def save(name, a, q=80): Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/{name}.jpg', quality=q, optimize=True)
def poly(lo, hi, thin=1.0):
    def f(d, x, y, r):
        n = int(r.integers(3, 6)); a0 = r.random() * 6.28; s = lo + r.random() ** 2 * (hi - lo); t = r.random() * 6.28
        pts = []
        for i in range(n):
            a = a0 + i * 6.28 / n + r.random() * 0.5; px, py = np.cos(a) * s, np.sin(a) * s * thin
            pts.append((x + px * np.cos(t) - py * np.sin(t), y + px * np.sin(t) + py * np.cos(t)))
        d.polygon(pts, fill=int(90 + r.random() * 165))
    return f
def cliff(name, seed, base, dark, light, layers=1.0, col=None):  # upright layers, foot at the bottom
    t = Tex(seed, 256); y = np.linspace(0, 1, 256, dtype=np.float32)[:, None]
    # tall blocks side by side, split by upright cracks, with softer level layers across them
    xs = np.arange(N, dtype=np.float32)[None, :] + 16 * t.band(2, 10) + 5 * t.band(10, 40); cuts = np.sort((np.arange(22) + 0.75 * t.r.random(22)) * N / 22); q = t.r.random(22) * 2 - 1
    D = np.abs((xs[..., None] - cuts + N / 2) % N - N / 2); crack = clip(1 - D.min(2) / 5) * clip(0.75 + 0.4 * t.band(2, 9)); block = q[(np.searchsorted(cuts, xs % N) % 22)]
    v = 0.5 * block + 0.45 * t.band(3, 30, 0.2, 1) * layers + 0.35 * t.band(4, 40) + 0.25 * t.band(40, 200)
    a = mix(mix(base, dark, clip(-v * 0.45)), light, clip(v * 0.35)); a = a * (1 + shade(v, 0.2))[..., None]; a = mix(a, dark * 0.6, crack * 0.85)
    if col is not None: a = mix(a, col, clip((t.blot(3, 12) - 0.9) * 0.9) * 0.8)
    save(name, a * (1.12 - 0.42 * y)[..., None], 78)

# ---- Salvage yards: oily, rust-stained dirt with scrap trodden into it
t = Tex(41); w = t.band(1, 6); a = mix(c(122, 103, 84), c(96, 84, 74), clip(0.5 + 0.35 * w)); a = mix(a, c(140, 84, 50), clip((t.blot(3, 10) - 0.5) * 0.45))
a = mix(a, c(52, 48, 46), clip((t.blot(2, 7) - 0.95) * 0.8) * 0.6); a = a * (1 + 0.06 * t.band(60, 200) + 0.07 * t.band(200, 512))[..., None]
s = t.wrap(poly(2, 9, 0.6), 900); a = a * (1 - 0.35 * np.roll(np.roll(s, 3, 0), 3, 1))[..., None]; a = mix(a, c(150, 134, 118), s * 0.55); r = t.wrap(poly(3, 16, 0.35), 170)
a = a * (1 - 0.4 * np.roll(np.roll(r, 4, 0), 4, 1))[..., None]; a = mix(a, c(136, 78, 44), clip(r * 1.1) * 0.8); save('salvage-ground', a)
t = Tex(42); e, q = t.cells(26); a = c(124, 92, 68) * (1 + 0.13 * q + 0.05 * t.band(3, 20) + 0.06 * t.band(80, 400))[..., None]; a = mix(a, c(92, 96, 98), clip(q * 1.4 - 0.5)); a = mix(a, c(150, 80, 42), clip((t.blot(3, 10) - 0.4) * 0.5))
a = mix(a, c(38, 32, 28), clip(1 - e / 5) * 0.8); save('salvage-rocktop', a); cliff('salvage-cliff', 43, c(118, 84, 60), c(52, 42, 36), c(164, 128, 96), 1.4, c(158, 78, 38))

# ---- the Foundry: soot-dark floor plates with worn seams, a dull glow in the cracks
def plates(t, step, a, seam, amt):
    ys, xs = np.mgrid[0:N, 0:N]; row = ys // step; gx = (xs + (row % 2) * step // 2) % step; gy = ys % step
    q = t.r.random((N // step, N // step))[row, ((xs + (row % 2) * step // 2) // step) % (N // step)].astype(np.float32) * 2 - 1
    a = a * (1 + amt * q)[..., None]; edge = np.minimum(np.minimum(gx, step - gx), np.minimum(gy, step - gy)); line = clip(1 - edge / 2.6)
    a = a * (1 + 0.16 * clip(1 - np.abs(np.minimum(gx, gy) - 4) / 2.5))[..., None]
    for bx, by in ((11, 11), (step - 11, 11), (11, step - 11), (step - 11, step - 11)): a = a * (1 + 0.22 * (np.hypot(gx - bx, gy - by) < 3))[..., None]
    return mix(a, seam, line * 0.8)
t = Tex(51); a = np.ones((N, N, 3), np.float32) * c(98, 100, 104); a = mix(a, c(78, 80, 86), clip(0.5 + 0.4 * t.band(1, 7))); a = plates(t, 128, a, c(42, 42, 46), 0.07)
a = mix(a, c(118, 88, 66), clip((t.blot(3, 12) - 0.8) * 0.5)); a = mix(a, c(50, 48, 50), clip((t.blot(3, 9) - 0.9) * 0.7) * 0.5); a = a * (1 + 0.05 * t.band(80, 300) + 0.06 * t.band(250, 512) + 0.04 * t.band(20, 200, 0.15, 1))[..., None]
s = t.wrap(poly(2, 7), 500); a = a * (1 - 0.3 * np.roll(s, 2, 0))[..., None]; a = mix(a, c(140, 138, 136), s * 0.4); save('foundry-ground', a)
t = Tex(52); a = np.ones((N, N, 3), np.float32) * c(112, 110, 110); a = plates(t, 256, a, c(36, 34, 36), 0.1); a = mix(a, c(130, 90, 62), clip((t.blot(3, 10) - 0.7) * 0.5)); a = a * (1 + 0.05 * t.band(5, 60) + 0.05 * t.band(150, 500))[..., None]; save('foundry-rocktop', a)
cliff('foundry-cliff', 53, c(88, 86, 88), c(40, 38, 42), c(134, 130, 128), 0.7, c(176, 92, 44))

# ---- Living ground: hide and roots, veins under the skin
t = Tex(61); a = mix(c(116, 92, 96), c(94, 84, 74), clip(0.5 + 0.4 * t.band(1, 6))); e, q = t.cells(150); f = t.band(10, 60) * 1.6
a = a * (1 + 0.06 * q + 0.17 * clip((e + f) / 26) - 0.09)[..., None]; v = clip(1 - np.abs(t.band(3, 12)) / 0.075); a = a * (1 - 0.35 * np.roll(np.roll(v, 3, 0), 3, 1))[..., None]; a = mix(a, c(146, 96, 116), v * 0.65)
a = mix(a, c(104, 110, 74), clip((t.band(4, 22) - 1.0) * 0.6) * 0.6); a = a * (1 + 0.05 * t.band(90, 300) + 0.05 * t.band(250, 512))[..., None]; save('living-ground', a)
t = Tex(62); e, q = t.cells(60); a = c(150, 134, 122) * (1 + 0.07 * q + 0.05 * t.band(4, 40) + 0.05 * t.band(100, 500))[..., None]; a = mix(a, c(74, 50, 64), clip(1 - (e + 2 * t.band(8, 40)) / 7) * 0.75); save('living-rocktop', a)
cliff('living-cliff', 63, c(126, 104, 104), c(66, 44, 58), c(172, 152, 140), 0.35, c(150, 84, 112))

# ---- Crystal fields: pale frost-grey ground with splinters lying in it
t = Tex(71); a = mix(c(126, 134, 144), c(104, 112, 126), clip(0.5 + 0.4 * t.band(1, 6))); e, q = t.cells(90); a = a * (1 + 0.05 * q)[..., None]; a = mix(a, c(84, 92, 110), clip(1 - e / 3.5) * 0.45); a = a * (1 + 0.05 * t.band(60, 250) + 0.06 * t.band(200, 512))[..., None]
for lo, hi, n, col, k in ((2, 8, 900, c(176, 192, 206), 0.6), (6, 26, 110, c(158, 184, 208), 0.75)):
    s = t.wrap(poly(lo, hi, 0.32), n); a = a * (1 - 0.34 * np.roll(np.roll(s, 3, 0), 3, 1))[..., None]; a = mix(a, col, s * k); a = a * (1 + 0.5 * clip(shade(s)))[..., None]
save('crystal-ground', a)
t = Tex(72); e, q = t.cells(44); a = c(148, 164, 184) * (1 + 0.17 * q + 0.04 * t.band(60, 400))[..., None]; a = mix(a, c(214, 228, 240), clip(1 - np.abs(e - 4) / 3) * 0.55); a = mix(a, c(70, 84, 112), clip(1 - e / 2.5) * 0.8); save('crystal-rocktop', a)
cliff('crystal-cliff', 73, c(126, 146, 172), c(62, 76, 108), c(198, 216, 232), 0.12, c(180, 206, 232))

# ---- Deep dust: soft drifts, wind ripples, hardly a stone
t = Tex(81); w = t.band(1, 5); a = mix(c(142, 132, 112), c(118, 112, 100), clip(0.5 + 0.4 * w)); ys, xs = np.mgrid[0:N, 0:N].astype(np.float32); ph = (ys * 26 + xs * 6) / N * 6.2832 + 3.2 * t.band(1, 6)
rip = np.sin(ph) * 0.5 + 0.35 * np.sin(ph * 2 + t.band(2, 8)); a = a * (1 + 0.055 * rip * clip(0.55 + 0.4 * t.band(1, 7)) + 0.03 * t.band(30, 120) + 0.05 * t.band(200, 512))[..., None]
a = mix(a, c(118, 122, 112), clip((t.blot(2, 7) - 0.6) * 0.35)); s = t.wrap(poly(1.5, 5), 260); a = a * (1 - 0.25 * np.roll(s, 2, 0))[..., None]; a = mix(a, c(164, 154, 134), s * 0.4); save('deepdust-ground', a, 78)
t = Tex(82); e, q = t.cells(20); a = c(138, 128, 110) * (1 + 0.06 * q + 0.05 * t.band(3, 30, 0.4, 1) + 0.05 * t.band(100, 500))[..., None]; a = mix(a, c(82, 80, 74), clip(1 - (e + 3 * t.band(6, 40)) / 6) * 0.6); save('deepdust-rocktop', a)
cliff('deepdust-cliff', 83, c(126, 114, 96), c(74, 70, 64), c(172, 158, 134), 1.6)
