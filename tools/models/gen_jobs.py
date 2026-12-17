import json, math
M = json.load(open('measure.json'))
# game radius per key (keep in step with UNITS / BLDS radius in src/data.ts): buildings are fitted to it
R = {'scout':15,'apc':21,'rifle':12,'rocket':12,'tank':22,'gunship':21,'engineer':10,'sniper':11,'artillery':22,'warden':36,'carrier':48,
     'hq':64,'outpost':50,'pad':28,'barracks':31,'garage':36,'airpad':31,'turret':25}
VEH = ['tank','apc','scout','artillery','warden','gunship','carrier']
INF = ['rifle','rocket','engineer','sniper']
BLD = ['hq','barracks','garage','pad','airpad','turret','outpost']
AIR = {'gunship','carrier'}
S_VEH, S_INF = 6.45, 10.0  # game px per metre; infantry drawn larger than true scale so soldiers stay readable
POSES = [('walk', i / 6) for i in range(6)] + [('idle', 0), ('aim', 0), ('fire', 0)]
meta, jobs = {}, {}
for k in VEH + INF + BLD:
    m = M[k]; mn, mx = m['min'], m['max']
    rh = max(math.hypot(x, z) for x in (mn[0], mx[0]) for z in (mn[2], mx[2]))
    h = mx[1]
    if k in INF: rh, h = max(rh, 1.5), 2.4
    if k in BLD:
        ext = max(mx[2] - mn[2], mx[0] - mn[0]) if k != 'turret' else mx[2] - mn[2]
        if k == 'hq': ext = 30
        S = 2 * R[k] * 1.1 / ext
    else: S = S_INF if k in INF else S_VEH
    half = max(rh, 0.5 * rh + 0.866 * max(h - 1, 0) , 0.5 * rh + 0.866) * 1.06
    span = round(2 * half, 2)
    world = span * S
    px = int(min(320, max(40, round(world * 1.6))))
    tur = m['turretMeshes'] > 0 and k not in INF
    meta[k] = dict(S=round(S, 3), span=span, px=px, tur=tur, pivot=[round(m['pivot'][0], 3), round(m['pivot'][2], 3)], inf=k in INF)
    J = []; base = dict(w=px * 2, h=px * 2, elev=30, az=45, span=span, noShadow=True)
    if k in INF:
        for d in range(32):
            for i, (p, t) in enumerate(POSES): J.append(dict(base, name=f'iso-d{d:02d}-p{i}', yaw=-d * 11.25, pose=p, t=t))
        for i, (p, t) in enumerate(POSES): J.append(dict(base, name=f'top-p{i}', yaw=0, elev=90, az=0, pose=p, t=t))
    else:
        parts = ['hull', 'turret'] if tur else ['all']
        for part in parts:
            for d in range(32): J.append(dict(base, name=f'iso-{part}-d{d:02d}', yaw=-d * 11.25, part=part))
            J.append(dict(base, name=f'top-{part}', yaw=0, elev=90, az=0, part=part))
    jobs[k] = J
json.dump(jobs, open('jobs-game.json', 'w')); json.dump(meta, open('meta-game.json', 'w'), indent=0)
for k, v in meta.items(): print(k, v, len(jobs[k]))
