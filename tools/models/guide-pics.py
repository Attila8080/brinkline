# outg/<key>/g-*.png -> guide/<key>.webp: squads put together, team parts painted cobalt, trimmed. See guide-jobs.py.
from PIL import Image, ImageChops
import os, sys
ONLY = sys.argv[1:]  # keys to redo (prefixes such as veil_ work too); none = everything
TEAM = (59, 140, 255); OUT = '../../guide/'; os.makedirs(OUT, exist_ok=True)
def load(u, p):
    if not os.path.exists(f'outg/{u}/g-{p}.png') and ONLY: return Image.new('RGBA', (760, 760))
    a = Image.open(f'outg/{u}/g-{p}.png').convert('RGBA'); m = Image.open(f'outg/{u}/g-{p}.m.png').convert('L')
    al = a.getchannel('A'); rgb = a.convert('RGB'); rgb.paste(ImageChops.multiply(rgb, Image.new('RGB', a.size, TEAM)), (0, 0), m)
    rgb = rgb.point(lambda v: min(255, int(v * 1.22))); rgb.putalpha(al); return rgb
def save(im, k):
    if ONLY and not k.startswith(tuple(ONLY)): return
    im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()); im.thumbnail((440, 360), Image.LANCZOS); im.save(f'{OUT}{k}.webp', quality=86)
def squad(men, s=190):  # men: (model, pose, metres forward, metres right); s = px per metre
    c = Image.new('RGBA', (2400, 2000))
    for u, p, x, z in sorted(men, key=lambda q: q[2] + q[3]): c.alpha_composite(load(u, p), (int(820 + .707 * (x - z) * s), int(620 + .31 * (x + z) * s)))
    return c
for u in 'tank apc scout artillery warden gunship carrier hq outpost pad barracks garage airpad turret gen super bunker engineer ox mantis porcupine comet tortoise trench'.split(): save(load(u, 'idle'), u)
save(load('sniper', 'prone'), 'sniper')
save(squad([('rifle', 'aim', .75, -.1), ('rifle', 'aim', -.35, -.9), ('rifle', 'idle', -.3, .85)]), 'rifle')
save(squad([('rocket', 'aim', .75, -.1), ('rocket', 'idle', -.35, -.9), ('rocket', 'idle', -.3, .85)]), 'rocket')
save(squad([('runner', 'walk', .9, -.5), ('runner', 'walk', .9, .7), ('runner', 'walk', -.5, -.7), ('runner', 'walk', -.5, .6)]), 'runner')
save(squad([('guard', 'aim', .8, -1.2), ('guard', 'aim', .8, 0), ('guard', 'aim', .8, 1.2), ('guard', 'idle', -.7, -1.2), ('guard', 'idle', -.7, 0), ('guard', 'idle', -.7, 1.2)]), 'guard')
save(squad([('lance', 'aim', .8, 0), ('lance_crew', 'aim', -.4, 1.3), ('lance_crew', 'aim', -.4, -1.2)]), 'lance')
save(squad([('mortar', 'aim', .8, 0), ('mortar_crew', 'aim', -.5, 1.3), ('mortar_crew', 'idle', -.5, -1.1)]), 'mortar')
save(squad([('sapper', 'aim', .5, .6), ('sapper', 'idle', -.3, -.6)]), 'sapper')
H = 760 / (5.49 * 1.12)
save(squad([('hornet', 'idle', x, z) for x, z in ((1.6, -1.9), (1.6, 0.2), (1.6, 2.3), (-.8, -2), (-.8, 0), (-.8, 2))], H), 'hornet')
for r in '', 'elders_', 'shards_': # the alien races; the Veil's names have no prefix
    for u in 'skiff drifter aegis manta needle strider binder'.split(): save(load(r + u, 'idle'), r + u)
    save(squad([(r + 'hound', 'walk', 1.1, -.3), (r + 'hound', 'aim', -.4, -1.4), (r + 'hound', 'idle', -.5, 1.1)], 760 / 4.6), r + 'hound')
    for u in 'trooper', 'piercer': save(squad([(r + u, 'aim', .5, -.7), (r + u, 'idle', -.3, .8)], 760 / 4.2), r + u)
for u in 'coyote mole rattler flak crow drumfire hauler'.split(): save(load(u, 'idle'), u)
save(squad([('raider', 'aim', .8, -.7), ('raider', 'aim', .8, .6), ('raider', 'idle', -.6, -.8), ('raider', 'idle', -.6, .7)]), 'raider')
save(squad([('tube', 'aim', .5, .5), ('tube_crew', 'idle', -.4, -.6)]), 'tube')
save(squad([('rigger', 'aim', .5, .6), ('rigger', 'idle', -.3, -.6)]), 'rigger')
save(squad([('saboteur', 'walk', .8, 0), ('saboteur', 'idle', -.4, -1.0), ('saboteur', 'walk', -.4, 1.0)]), 'saboteur')
for u in 'roller mule anvil relay quiver kite paragon mender cipher'.split(): save(load(u, 'idle'), u)
save(squad([('picket', 'aim', .75, -.1), ('picket', 'aim', -.35, -.9), ('picket', 'idle', -.3, .85)], 760 / 4.2), 'picket')
save(squad([('riveter', 'aim', .5, -.7), ('riveter', 'idle', -.3, .8)], 760 / 4.2), 'riveter')
for l in 'ash an veil elders shards'.split():
    for b in 'hq outpost pad barracks garage airpad turret gen super'.split(): save(load(f'{l}_{b}', 'idle'), f'{l}_{b}')
save(load('cn_super', 'idle'), 'cn_super')
