# Wasteland terrain: recolours the rocky textures (ash tone, scorch, cracks, rust), keeping them seamless. Run from the repo root.
import random
from PIL import Image, ImageDraw, ImageFilter, ImageOps, ImageChops
random.seed(7)
def tone(im, dark, light, sat=0.25):
    g = ImageOps.grayscale(im)
    g = ImageOps.autocontrast(g, cutoff=1)
    col = ImageOps.colorize(g, dark, light)
    return Image.blend(col, im, sat)
def wblur(m, r):
    W, H = m.size; big = Image.new(m.mode, (W * 3, H * 3))
    for i in range(3):
        for j in range(3): big.paste(m, (i * W, j * H))
    return big.filter(ImageFilter.GaussianBlur(r)).crop((W, H, 2 * W, 2 * H))
def wrapdraw(size, fn):
    W, H = size
    for dx in (-W, 0, W):
        for dy in (-H, 0, H):
            fn(dx, dy)
def ground(src, out, cracks=True):
    im = Image.open(src).convert('RGB'); W, H = im.size
    t = tone(im, (52, 48, 44), (160, 150, 136), 0.18)
    # scorch: soft dark patches, wrapped so the tile still repeats
    m = Image.new('L', im.size, 0); d = ImageDraw.Draw(m)
    blobs = [(random.uniform(0, W), random.uniform(0, H), random.uniform(60, 170)) for _ in range(9)]
    for x, y, r in blobs:
        wrapdraw(im.size, lambda dx, dy: d.ellipse([x + dx - r, y + dy - r * 0.8, x + dx + r, y + dy + r * 0.8], fill=random.randint(70, 130)))
    m = wblur(m, 40)
    t = Image.composite(Image.new('RGB', im.size, (40, 36, 33)), t, m)
    if cracks:
        c = Image.new('L', im.size, 0); d = ImageDraw.Draw(c)
        for _ in range(26):
            x, y = random.uniform(0, W), random.uniform(0, H); pts = [(x, y)]
            for _ in range(random.randint(4, 9)):
                x += random.uniform(-45, 45); y += random.uniform(-45, 45); pts.append((x, y))
            wrapdraw(im.size, lambda dx, dy: d.line([(p[0] + dx, p[1] + dy) for p in pts], fill=150, width=random.choice([2, 2, 3])))
        c = wblur(c, 0.8)
        t = Image.composite(Image.new('RGB', im.size, (30, 26, 24)), t, c)
        # a rusty tint here and there
        r = Image.new('L', im.size, 0); d = ImageDraw.Draw(r)
        for _ in range(6):
            x, y, rr = random.uniform(0, W), random.uniform(0, H), random.uniform(50, 120)
            wrapdraw(im.size, lambda dx, dy: d.ellipse([x + dx - rr, y + dy - rr, x + dx + rr, y + dy + rr], fill=60))
        r = wblur(r, 45)
        t = Image.composite(Image.new('RGB', im.size, (122, 78, 48)), t, r)
    t.save(out, quality=86)
ground('terrain/rocky-ground.jpg', 'terrain/wasteland-ground.jpg')
ground('terrain/rocky-rocktop.jpg', 'terrain/wasteland-rocktop.jpg', cracks=False)
im = Image.open('terrain/rocky-cliff.jpg').convert('RGB')
tone(im, (38, 34, 31), (132, 120, 108), 0.2).save('terrain/wasteland-cliff.jpg', quality=86)
