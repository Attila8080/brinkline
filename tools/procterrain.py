# Code-made terrain textures: wind-rippled desert sand and the rock faces of cliffs for all three biomes.
# python3 tools/procterrain.py  -> terrain/desert-ground.jpg, terrain/<biome>-cliff.jpg
import os
import numpy as np
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'terrain')
rng = np.random.default_rng(23)
def band(w, h, lo, hi, sx=1, sy=1):  # tileable noise with lo..hi features across the image (sx, sy stretch it)
    fx, fy = np.meshgrid(np.fft.fftfreq(w) * w * sx, np.fft.fftfreq(h) * h * sy); k = np.hypot(fx, fy)
    r = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((h, w))) * np.exp(-((np.log(k + 1e-6) - np.log(np.sqrt(lo * hi))) / (0.5 * np.log(hi / lo) + 1e-6)) ** 2)))
    return ((r - r.mean()) / r.std()).astype(np.float32)
def shade(z, lx=-0.6, ly=-0.6, k=1.0):  # sunlight on a height field, light from the upper left
    gx = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) * k; gy = (np.roll(z, -1, 0) - np.roll(z, 1, 0)) * k
    n = np.sqrt(gx * gx + gy * gy + 1); return (-gx * -lx * -1 * -1 + -gy * -ly * -1 * -1 + 0.62) / n
def save(col, name, q=86): Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).save(os.path.join(OUT, name), quality=q, optimize=True)

def sand(N=1024):
    y = np.mgrid[0:N, 0:N][0].astype(np.float32) / N
    warp = 0.75 * band(N, N, 1, 3) + 0.30 * band(N, N, 4, 9) + 0.05 * band(N, N, 14, 30)
    ph = (y * 34 + warp) % 1.0; rip = np.where(ph < 0.7, ph / 0.7, (1 - ph) / 0.3); rip = rip * rip * (3 - 2 * rip)  # long windward slope, short lee slope
    amp = np.clip(0.55 + 0.42 * band(N, N, 1.5, 4), 0.06, 1)          # ripples come and go
    z = rip * amp * 5.0 + 9 * band(N, N, 1, 3) + 0.35 * band(N, N, 90, 300)
    l = shade(z, k=0.35); l = (l - l.mean()) / l.std()
    base = np.array([186, 150, 108.]); warm = np.array([200, 166, 122.]); cool = np.array([166, 131, 95.])
    t = np.clip(0.5 + 0.24 * band(N, N, 1, 3) + 0.1 * band(N, N, 5, 14), 0, 1)[..., None]
    col = (cool * (1 - t) + warm * t) * 0.6 + base * 0.4
    col = col * (1 + 0.062 * np.clip(l, -2.4, 2.4) + 0.028 * band(N, N, 150, 480))[..., None]
    # scattered grit and small stones, each with a shadow
    yy, xx = np.mgrid[0:N, 0:N]
    for _ in range(420):
        r = 0.8 + rng.random() ** 4 * 3.6; px, py = rng.random(2) * N; b = 0.72 + rng.random() * 0.5; R = int(r + 4)
        ix = (np.arange(int(px) - R, int(px) + R + 1)) % N; iy = (np.arange(int(py) - R, int(py) + R + 1)) % N; gx, gy = np.meshgrid(np.arange(-R, R + 1) - px % 1, np.arange(-R, R + 1) - py % 1)
        s = np.clip(r + 0.5 - np.hypot(gx - r * 0.6, (gy - r * 0.55) * 1.2), 0, 1)[..., None]; m = np.clip(r + 0.5 - np.hypot(gx, gy * 1.25), 0, 1)[..., None]
        c = col[np.ix_(iy, ix)]; c = c * (1 - 0.32 * s); lit = (1 - 0.22 * (gx + gy) / (r + 0.5))[..., None]; col[np.ix_(iy, ix)] = c * (1 - m) + np.array([170, 148, 122.]) * b * lit * m
    save(col, 'desert-ground.jpg')

def cliff(name, base, light, dark, layers, crack, W=1024, H=256):
    y = np.mgrid[0:H, 0:W][0].astype(np.float32) / H
    # (made tall and cropped, so only left and right have to join)
    B = lambda *a, **k: band(W, H * 2, *a, **k)[:H]
    w = 0.030 * B(2, 6) + 0.012 * B(8, 30); s = (y + w) * layers; f = s % 1; i = np.floor(s).astype(int)
    prot = rng.random(layers + 6)[np.clip(i + 2, 0, layers + 5)]; tone = rng.random(layers + 6)[np.clip(i + 2, 0, layers + 5)]
    ledge = prot * 7 + np.where(f < 0.22, f / 0.22, 1) * 4                     # beds stick out by different amounts, with a shadowed joint
    fr = np.abs(B(7, 18, sy=5)); fr2 = np.abs(B(24, 60, sy=5))  # upright fractures
    cr = np.clip(1 - fr / 0.10, 0, 1) * crack + np.clip(1 - fr2 / 0.10, 0, 1) * crack * 0.45
    z = ledge + 9 * B(9, 26, sy=7) + 3 * B(3, 9) + 1.7 * B(12, 40) + 0.55 * B(60, 200) - 7 * cr
    l = shade(z, lx=-0.45, ly=-0.75, k=0.55); l = (l - l.mean()) / l.std()
    t = np.clip(0.5 + 0.55 * (tone - 0.5) + 0.14 * B(2, 8), 0, 1)[..., None]
    col = (np.array(dark) * (1 - t) + np.array(light) * t) * 0.55 + np.array(base) * 0.45
    col = col * np.clip(1 + 0.20 * np.clip(l, -2.6, 2.2), 0.25, 2)[..., None] * (1 - 0.42 * np.clip(cr, 0, 1))[..., None]
    col = col * (1.10 - 0.30 * np.clip((y - 0.45) / 0.55, 0, 1) ** 1.6)[..., None]  # darker toward the foot
    save(col, f'{name}-cliff.jpg', 88)
sand()
cliff('desert', [164, 122, 84.], [194, 153, 110.], [126, 90, 62.], 7, 0.9)
cliff('grassland', [134, 126, 106.], [160, 152, 130.], [94, 90, 74.], 5, 1.0)
cliff('rocky', [128, 126, 120.], [160, 156, 146.], [88, 90, 90.], 4, 1.0)
