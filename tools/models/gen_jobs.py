import json, math
# measure.json -> jobs-game.json (what to render) + meta-game.json (what the game needs to know). Usage: python3 gen_jobs.py
# Only the models in measure.json get jobs; the rest of meta-game.json is kept, so one side or one model can be redone on its own.
import os
M = json.load(open('measure.json'))
# S = game px per metre. Vehicles share one scale; infantry are drawn larger than life so soldiers stay readable;
# buildings are fitted to their game radius in src/data.ts (hq 64, outpost 50, garage 36, barracks 31, airpad 31, gen 29, pad 28, bunker 28, turret 25)
S = dict(hq=4.693, outpost=7.13, garage=3.865, barracks=4.547, airpad=4.142, gen=5.1, pad=5.22, bunker=6.6, turret=7.333, super=5.0, mast=4.65, crate=10, cratep=10, cratev=10)
VEH = ['tank', 'apc', 'scout', 'artillery', 'warden', 'gunship', 'carrier']; INF = ['rifle', 'rocket', 'engineer', 'sniper']; SMALL = ['crate', 'cratep', 'cratev']
CN_VEH = ['ox', 'mantis', 'porcupine', 'comet', 'tortoise', 'hornet']; CN_INF = ['runner', 'guard', 'lance', 'lance_crew', 'mortar', 'mortar_crew', 'sapper'] # China: all in cn.js
CN = CN_VEH + CN_INF + ['trench']; VEH += CN_VEH; INF += CN_INF
ASH_VEH = ['coyote', 'mole', 'rattler', 'flak', 'crow', 'drumfire', 'hauler']; ASH_INF = ['raider', 'tube', 'tube_crew', 'rigger', 'saboteur'] # the Ashen: all in ash.js
ASH = ASH_VEH + ASH_INF + ['trap', 'rigcrate']; VEH += ASH_VEH; INF += ASH_INF
AL_VEH = ['skiff', 'drifter', 'aegis', 'manta', 'needle', 'strider']; AL_INF = ['hound', 'trooper', 'piercer', 'binder'] # aliens: all in al.js
AN_VEH = ['roller', 'mule', 'anvil', 'relay', 'quiver', 'kite', 'paragon']; AN_INF = ['picket', 'riveter', 'mender', 'cipher'] # the Recast, androids: all in an.js
AN = AN_VEH + AN_INF; VEH += AN_VEH; INF += AN_INF; BREAKS = [k for k in AN if k not in ('kite', 'paragon')] # these fall to pieces and pull back together
BSTEP, BDIR = 8, 8 # steps from pieces to whole, and directions, in a <key>_broken sheet
WALK = dict(strider=8, mule=8, paragon=8); AL = AL_VEH + AL_INF; VEH += AL_VEH; INF += AL_INF
CLANS = ['elders', 'shards'] # the other two alien clans: every alien unit again as <clan>_<unit>
for c in CLANS:
    AL += [f'{c}_{u}' for u in AL_VEH + AL_INF]; VEH += [f'{c}_{u}' for u in AL_VEH]; INF += [f'{c}_{u}' for u in AL_INF]; WALK[f'{c}_strider'] = 8
for k in VEH: S[k] = 6.45
for k in INF: S[k] = 10.0
S['trench'] = 6.6; S['hornet'] = 5.0; S['trap'] = 10; S['rigcrate'] = 10
# buildings of the other sides, <look>_<building>: same footprint as the US one, so the same scale. An outpost is that look's Command base, smaller.
LOOKS = dict(veil=('al-bld', 'veil'), elders=('al-bld', 'elders'), shards=('al-bld', 'shards'), ash=('ash-bld', None), an=('an-bld', None)); BLD = ['hq', 'barracks', 'garage', 'airpad', 'pad', 'gen', 'turret', 'outpost', 'super']
OWN = {f'{l}_{b}': dict(u=u, n='hq' if b == 'outpost' else b, **(dict(clan=c) if c else {})) for l, (u, c) in LOOKS.items() for b in BLD}
OWN['cn_super'] = dict(u='cn', n='super') # China shares the US buildings but has a superweapon of its own
for k in OWN: b = k.split('_')[1]; S[k] = round(S['hq'] * 50 / 64, 3) if b == 'outpost' else S[b]
POSES = [('walk', i / 6) for i in range(6)] + [('idle', 0), ('aim', 0), ('fire', 0)]
RES, CAP = 1.6, 440  # sheet px per game px (a 1080p TV at the default zoom shows about 1.56)
def frame(r, y0, y1, s, res=RES):  # square frame around a thing of radius r between heights y0..y1, seen 30 degrees from above
    half = max(r, 0.5 * r + 0.866 * (y1 - y0) / 2) * 1.05 + 1.5 / (s * res)
    return dict(span=round(2 * half, 2), cy=round((y0 + y1) / 2, 2), px=int(min(CAP, max(32, math.ceil(2 * half * s * res)))))
meta, jobs = {}, {}
for k, s in S.items():
    if k not in M: continue
    m = M[k]; mn, mx = m['min'], m['max']; inf = k in INF
    r = max(math.hypot(x, z) for x in (mn[0], mx[0]) for z in (mn[2], mx[2]))
    y0, y1 = max(0, mn[1]), mx[1]
    if inf: r, y0, y1 = max(r, 1.5), 0, 2.4
    tur = m['turretMeshes'] > 0 and not inf
    f = frame(r, y0, y1, s); t = frame(m['tr'], m['ty0'], m['ty1'], s) if tur else None
    meta[k] = dict(S=s, **f, tur=t, pivot=[round(m['pivot'][0], 3), round(m['pivot'][2], 3)], inf=inf, sh=m['shadow'][0][:5 if inf else 9], tsh=m['shadow'][1][:4])
    J = []
    if inf:
        b = dict(w=f['px'] * 2, h=f['px'] * 2, span=f['span'], cy=f['cy'], elev=30, az=45, mask=1)
        for d in range(32):
            for i, (p, tt) in enumerate(POSES): J.append(dict(b, name=f'iso-d{d:02d}-p{i}', yaw=-d * 11.25, pose=p, t=tt))
        for i, (p, tt) in enumerate(POSES): J.append(dict(b, name=f'top-p{i}', yaw=0, elev=90, az=0, pose=p, t=tt))
    else:
        for part, g in ([('hull', f), ('turret', t)] if tur else [('all', f)]):
            b = dict(w=g['px'] * 2, h=g['px'] * 2, span=g['span'], cy=g['cy'], elev=30, az=45, mask=1, part=part)
            for d in range(32): J.append(dict(b, name=f'iso-{part}-d{d:02d}', yaw=-d * 11.25))
            J.append(dict(b, name=f'top-{part}', yaw=0, elev=90, az=0))
    if k in WALK: # a walking machine: its hull again, once per step of the walk
        meta[k]['walk'] = WALK[k]; b = dict(w=f['px'] * 2, h=f['px'] * 2, span=f['span'], cy=f['cy'], mask=1, part='hull', pose='walk')
        for i in range(WALK[k]):
            for d in range(32): J.append(dict(b, name=f'walk-d{d:02d}-p{i}', elev=30, az=45, yaw=-d * 11.25, t=i / WALK[k]))
            J.append(dict(b, name=f'walktop-p{i}', elev=90, az=0, yaw=0, t=i / WALK[k]))
    if k in BREAKS:
        g = frame(2.0, 0, 2.6, s) if inf else frame(r * 1.5, 0, y1 * 1.05, s); meta[k]['brk'] = g
        b = dict(w=g['px'] * 2, h=g['px'] * 2, span=g['span'], cy=g['cy'], mask=1, pose='broken')
        for i in range(BSTEP):
            for d in range(BDIR): J.append(dict(b, name=f'brk-d{d:02d}-p{i}', elev=30, az=45, yaw=-d * 45, t=i / (BSTEP - 1)))
            J.append(dict(b, name=f'brktop-p{i}', elev=90, az=0, yaw=0, t=i / (BSTEP - 1)))
    if k in CN or k in ASH or k in AL or k in AN:
        clan = k.split('_')[0] if k.split('_')[0] in CLANS else ''
        for j in J:
            j.update(u='cn' if k in CN else 'ash' if k in ASH else 'an' if k in AN else 'al', n=(k[len(clan) + 1:] if clan else k).replace('_', '-'))
            if clan: j['clan'] = clan
            if clan == 'shards': j['gem'] = (-j['yaw'] / 11.25 / 12 + 0.31 * j.get('t', 0)) % 1 # other facets catch the light as it turns
    if k in OWN:
        for j in J:
            j.update(OWN[k])
            if k.startswith('shards_'): j['gem'] = (-j['yaw'] / 11.25 / 12) % 1
    jobs[k] = J
# scenery: one frame each (no facing), packed on one sheet, iso and top-down
PR = dict(pine=4, oak=4, dead=2, bush=3, dry=3, cactus=3, rockA=2, rockB=2, greyA=2, greyB=2); props = []
for kind, n in PR.items():
    if f'{kind}-0' not in M: continue
    s = 7.2 if kind in ('pine', 'oak', 'dead') else 6.5
    for i in range(n):
        m = M[f'{kind}-{i}']; mn, mx = m['min'], m['max']; r = max(math.hypot(x, z) for x in (mn[0], mx[0]) for z in (mn[2], mx[2]))
        f = frame(r * 0.85, max(0, mn[1]), mx[1], s, 2.0); props.append(dict(k=kind, S=s, r=round(r, 2), h=round(mx[1], 2), **f))
        b = dict(u='props', n=f'{kind}-{i}', w=f['px'] * 2, h=f['px'] * 2, span=f['span'], cy=f['cy'], yaw=0)
        jobs[f'{kind}-{i}'] = [dict(b, name='iso', elev=30, az=45), dict(b, name='top', elev=90, az=0)]
old = json.load(open('meta-game.json')) if os.path.exists('meta-game.json') else dict(models={}, props=[])
all_meta, props = {**old['models'], **meta}, props or old['props']
json.dump(jobs, open('jobs-game.json', 'w')); json.dump(dict(models=all_meta, props=props), open('meta-game.json', 'w'))
for k, v in meta.items(): print(k, v['span'], v['cy'], v['px'], v['tur'], len(v['sh']), len(v['tsh']))
print(sum(len(j) for j in jobs.values()), 'frames')
