# Split magenta team paint out of the model sheets so the game can recolour without reading pixels
# (reading pixels fails on file:// pages). <sheet>.png keeps the art with team areas turned grey (their
# brightness); <sheet>_team.png is white with alpha = how strongly each pixel is team paint.
# In the game the mask is filled with the player colour and multiplied over the grey.
import os, sys, json, numpy as np
from PIL import Image
ART = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'art')
keys = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'meta-game.json'))) if len(sys.argv) < 2 else sys.argv[1:]
for f in sorted(os.listdir(ART)):
    if not f.endswith('.png') or f.endswith('_team.png') or f.split('_')[0].replace('.png', '') not in keys: continue
    im = np.array(Image.open(os.path.join(ART, f)).convert('RGBA')).astype(np.float32)
    r, g, b, a = im[..., 0], im[..., 1], im[..., 2], im[..., 3]
    mx, mn = np.maximum(np.maximum(r, g), b), np.minimum(np.minimum(r, g), b)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0)
    team = (a >= 8) & (mx >= 40) & (g == mn) & (sat > 0.35) & (np.abs(r - b) < mx * 0.35)
    m = np.clip((sat - 0.35) / 0.25, 0, 1) * (mx / 255)
    k = np.where(team, np.minimum(1, m * 1.6), 0)
    v = np.maximum(r, b)
    out = im.copy()
    for c in range(3): out[..., c] = np.where(team, im[..., c] * (1 - k) + v * k, im[..., c])
    Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(os.path.join(ART, f))
    mask = np.zeros_like(im); mask[..., :3] = 255; mask[..., 3] = k * 255
    Image.fromarray(mask.astype(np.uint8)).save(os.path.join(ART, f.replace('.png', '_team.png')))
    print(f, int(team.sum()))
