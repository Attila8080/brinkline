import json, os
from PIL import Image
import sys
meta = json.load(open('meta-game.json')); OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'art')
def fr(k, n, px): return Image.open(f'outg/{k}/{n}.png').resize((px, px), Image.LANCZOS)
tot = 0
for k, m in meta.items():
    if len(sys.argv) > 1 and k not in sys.argv[1:]: continue  # only re-assemble the keys named
    px = m['px']; sheets = {}
    if m['inf']:
        S = Image.new('RGBA', (px * 9, px * 32))
        for d in range(32):
            for i in range(9): S.paste(fr(k, f'iso-d{d:02d}-p{i}', px), (i * px, d * px))
        T = Image.new('RGBA', (px * 9, px))
        for i in range(9): T.paste(fr(k, f'top-p{i}', px), (i * px, 0))
        sheets = {k: S, k + '_top': T}
    else:
        for part in (['hull', 'turret'] if m['tur'] else ['all']):
            S = Image.new('RGBA', (px * 8, px * 4))
            for d in range(32): S.paste(fr(k, f'iso-{part}-d{d:02d}', px), ((d % 8) * px, (d // 8) * px))
            suf = '_turret' if part == 'turret' else ''
            sheets[k + suf] = S; sheets[k + '_top' + suf] = fr(k, f'top-{part}', px)
    for n, im in sheets.items():
        p = f'{OUT}/{n}.png'; im.save(p); tot += os.path.getsize(p)
print('total KB', tot // 1024)
