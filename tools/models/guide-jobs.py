# Unit guide pictures (guide/<key>.webp, one still per unit and building). Usage, from this folder, after a new side or model:
#   python3 guide-jobs.py && node run-game.cjs jobs-guide.json && python3 guide-pics.py
# Add a new side's units here (its module in tools/models) and in guide-pics.py.
import json
m = json.load(open('meta-game.json'))['models']; J = {}
def one(key, span, cy, poses, mod=None):
    J[key] = [dict(name=f'g-{p}', w=760, h=760, span=span, cy=cy, elev=26, az=45, mask=1, pose=p, t=t, yaw=y, **(dict(u=mod, n=key.replace('_', '-')) if mod else {})) for p, t, y in poses]
AIM, IDLE, WALK = ('aim', 0, 14), ('idle', 0, 14), ('walk', .1, 14)
for u in 'tank apc scout artillery warden gunship carrier hq outpost pad barracks garage airpad turret gen super bunker'.split(): one(u, m[u]['span'] * 1.12, m[u]['cy'], [('idle', 0, 12)])
for u in 'ox mantis porcupine comet hornet tortoise trench'.split(): one(u, m[u]['span'] * 1.12, m[u]['cy'], [('idle', 0, 12)], 'cn')
for u in 'rifle rocket engineer'.split(): one(u, 4, 1.1, [AIM, IDLE])
one('sniper', 4.7, 1.0, [('prone', 0, 14)])
for u in 'runner guard lance lance_crew mortar mortar_crew sapper'.split(): one(u, 4, 1.1, [AIM, IDLE, WALK], 'cn')
for u in 'skiff drifter aegis manta needle strider'.split(): one(u, m[u]['span'] * 1.12, m[u]['cy'], [('idle', 0, 12)], 'al')
for u in 'hound trooper piercer binder'.split(): one(u, 4.6 if u == 'hound' else 4.2, 1.15, [AIM, IDLE, WALK], 'al')
for c in 'elders', 'shards': # the other two alien races, <race>_<unit>
    for u in 'skiff drifter aegis manta needle strider'.split(): one(f'{c}_{u}', m[f'{c}_{u}']['span'] * 1.12, m[f'{c}_{u}']['cy'], [('idle', 0, 12)], 'al')
    for u in 'hound trooper piercer binder'.split(): one(f'{c}_{u}', 4.6 if u == 'hound' else 4.2, 1.15, [AIM, IDLE, WALK], 'al')
    for u in 'skiff drifter aegis manta needle strider hound trooper piercer binder'.split():
        for j in J[f'{c}_{u}']: j.update(n=u, clan=c, **(dict(gem=.3) if c == 'shards' else {}))
for u in 'coyote mole rattler flak crow drumfire hauler'.split(): one(u, m[u]['span'] * 1.12, m[u]['cy'], [('idle', 0, 12)], 'ash')
for u in 'raider tube tube_crew rigger saboteur'.split(): one(u, 4, 1.1, [AIM, IDLE, WALK], 'ash')
for u in 'roller mule anvil relay quiver kite paragon'.split(): one(u, m[u]['span'] * 1.12, m[u]['cy'], [('idle', 0, 12)], 'an')
for u in 'picket riveter mender cipher'.split(): one(u, 4.2, 1.15, [AIM, IDLE, WALK], 'an')
# the Ashen's, the Recast's and the Drift's own buildings, <look>_<building> (gen_jobs.py LOOKS)
for l, mod, clan in (('ash', 'ash-bld', None), ('an', 'an-bld', None), ('veil', 'al-bld', 'veil'), ('elders', 'al-bld', 'elders'), ('shards', 'al-bld', 'shards')):
    for b in 'hq outpost pad barracks garage airpad turret gen super'.split():
        k = f'{l}_{b}'; one(k, m[k]['span'] * 1.12, m[k]['cy'], [('idle', 0, 12)], mod)
        for j in J[k]: j.update(n='hq' if b == 'outpost' else b, **(dict(clan=clan) if clan else {}))
one('cn_super', m['cn_super']['span'] * 1.12, m['cn_super']['cy'], [('idle', 0, 12)], 'cn')
for j in J['cn_super']: j.update(n='super')
json.dump(J, open('jobs-guide.json', 'w'))
