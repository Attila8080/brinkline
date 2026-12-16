import * as THREE from 'three';
// Brinkline infantry base soldier (rifleman look from Leonardo rifle sheet 3): chunky proportions, olive suit,
// slate vest + backpack, magenta helmet, shoulder pads, chest plates and knee pads. Jointed so it can walk, kneel
// to fire and lie prone. Faces +X, Y up, ~1.8 m tall. Other infantry reuse this with a different weapon/gear.
const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: o.r ?? 0.8, metalness: o.m ?? 0.05, flatShading: true, emissive: o.e ?? 0x000000 });
export const MAT = { SUIT: M(0x737a58), SUIT_D: M(0x5a6045), VEST: M(0x585e5a), PACK: M(0x6a706c), BOOT: M(0x2a2b2c), GLOVE: M(0x232425),
  MAG: M(0xff00ff, { r: 0.6 }), VISOR: M(0x1c2428, { r: 0.2, m: 0.6 }), SKIN: M(0xb08a6e), STEEL: M(0x2b2e31, { r: 0.4, m: 0.6 }), FLASH: M(0xffe9a0, { e: 0xffc040 }) };
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const sph = (r, m, ws = 8, hs = 6) => new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), m);
const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
function limb(parent, x, y, z, len, w, mat) { const j = joint(parent, x, y, z); const b = box(w, len, w, mat); b.position.y = -len / 2; j.add(b); return j; }
export function rifle() { // compact assault rifle, along +X, grip at origin
  const g = new THREE.Group(); const { STEEL } = MAT;
  const body = box(0.55, 0.1, 0.07, STEEL); body.position.x = 0.1; g.add(body);
  const brl = box(0.35, 0.04, 0.04, STEEL); brl.position.x = 0.55; g.add(brl);
  const stock = box(0.25, 0.12, 0.06, STEEL); stock.position.set(-0.27, -0.02, 0); g.add(stock);
  const mag = box(0.07, 0.16, 0.05, STEEL); mag.position.set(0.12, -0.12, 0); mag.rotation.z = 0.2; g.add(mag);
  const sight = box(0.12, 0.05, 0.04, STEEL); sight.position.set(0.1, 0.08, 0); g.add(sight);
  const fl = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), MAT.FLASH); fl.position.x = 0.8; fl.scale.set(1.6, 0.8, 0.8); fl.visible = false; fl.name = 'flash'; g.add(fl);
  g.userData.muzzle = 0.75; return g;
}
export function makeSoldier(weapon = rifle(), opts = {}) {
  const { SUIT, SUIT_D, VEST, PACK, BOOT, GLOVE, MAG, VISOR, SKIN } = MAT;
  const tank = new THREE.Group(), body = joint(tank, 0, 0.95, 0), turret = new THREE.Group(); // turret unused for infantry
  const J = {};
  // pelvis + torso
  const pelvis = box(0.28, 0.2, 0.4, SUIT_D); body.add(pelvis);
  J.torso = joint(body, 0, 0.08, 0);
  const chest = box(0.34, 0.55, 0.5, SUIT); chest.position.y = 0.3; J.torso.add(chest);
  const vest = box(0.4, 0.42, 0.54, VEST); vest.position.y = 0.32; J.torso.add(vest);
  for (const z of [-0.12, 0.12]) { const p = box(0.05, 0.16, 0.16, MAG); p.position.set(0.21, 0.42, z); J.torso.add(p); }
  const belt = box(0.36, 0.08, 0.52, VEST); belt.position.y = 0.06; J.torso.add(belt);
  const pack = box(0.24, 0.42, 0.42, PACK); pack.position.set(-0.3, 0.36, 0); J.torso.add(pack);
  const flap = box(0.26, 0.06, 0.44, MAG); flap.position.set(-0.3, 0.6, 0); J.torso.add(flap);
  // head + helmet
  J.head = joint(J.torso, 0.02, 0.62, 0);
  const neck = box(0.12, 0.1, 0.14, SUIT_D); neck.position.y = 0.03; J.head.add(neck);
  const face = box(0.2, 0.2, 0.2, SKIN); face.position.set(0.02, 0.17, 0); J.head.add(face);
  const helm = sph(0.19, MAG, 10, 7); helm.scale.set(1.05, 0.85, 1.0); helm.position.set(-0.01, 0.25, 0); J.head.add(helm);
  const visor = box(0.04, 0.08, 0.26, VISOR); visor.position.set(0.15, 0.2, 0); J.head.add(visor);
  // arms (hang along -Y from the shoulder; rotation.z + = swing forward)
  for (const [k, z] of [['R', -0.33], ['L', 0.33]]) {
    const sh = joint(J.torso, 0, 0.5, z); J['sh' + k] = sh;
    const pad = sph(0.13, MAG, 8, 5); pad.scale.set(1, 0.8, 1); pad.position.y = 0.02; sh.add(pad);
    const ua = box(0.13, 0.3, 0.13, SUIT); ua.position.y = -0.15; sh.add(ua);
    const el = joint(sh, 0, -0.3, 0); J['el' + k] = el;
    const fa = box(0.12, 0.28, 0.12, SUIT); fa.position.y = -0.14; el.add(fa);
    const hand = box(0.1, 0.1, 0.1, GLOVE); hand.position.y = -0.31; el.add(hand);
  }
  // legs
  for (const [k, z] of [['R', -0.12], ['L', 0.12]]) {
    const hip = joint(body, 0, -0.05, z); J['hip' + k] = hip;
    const th = box(0.17, 0.42, 0.17, SUIT); th.position.y = -0.21; hip.add(th);
    const kn = joint(hip, 0, -0.42, 0); J['kn' + k] = kn;
    const pad = box(0.06, 0.13, 0.14, MAG); pad.position.set(0.09, 0, 0); kn.add(pad);
    const sh = box(0.15, 0.4, 0.15, SUIT_D); sh.position.y = -0.2; kn.add(sh);
    const boot = box(0.28, 0.1, 0.16, BOOT); boot.position.set(0.05, -0.43, 0); kn.add(boot);
  }
  if (opts.gear) opts.gear(J, { box, sph, MAT });
  // weapon lives in world (model) space so each pose can place it exactly
  const gun = new THREE.Group(); gun.add(weapon); tank.add(gun);
  tank.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const R = (j, x = 0, y = 0, z = 0) => { J[j].rotation.set(x, y, z); };
  function reset() { body.position.set(0, 0.95, 0); body.rotation.set(0, 0, 0); for (const k in J) J[k].rotation.set(0, 0, 0); weapon.traverse(o => { if (o.name.startsWith('flash')) o.visible = false; }); }
  function pose(name, t) {
    reset(); const a = t * Math.PI * 2;
    if (name === 'idle' || name === 'walk') {
      const s = name === 'walk' ? Math.sin(a) : 0, b = name === 'walk' ? Math.abs(Math.cos(a)) : 0;
      body.position.y = 0.95 + b * 0.04;
      R('hipR', 0, 0, s * 0.55); R('hipL', 0, 0, -s * 0.55);
      R('knR', 0, 0, -Math.max(0, -s) * 0.9 - 0.05); R('knL', 0, 0, -Math.max(0, s) * 0.9 - 0.05);
      R('torso', 0, 0, -0.06); // slight forward lean
      // carry rifle at port arms across the chest
      R('shR', -0.25, 0, 0.35); R('elR', 0, 0, 1.25); R('shL', 0.35, 0, 0.75); R('elL', 0, 0, 1.0);
      gun.position.set(0.32, 1.32 + b * 0.04, -0.05); gun.rotation.set(0.9, 0, 0.55);
    } else if (name === 'fire' || name === 'aim') { // kneel and fire
      body.position.y = 0.58; R('torso', 0, 0, -0.12);
      R('hipL', 0, 0, 1.45); R('knL', 0, 0, -1.45);      // front leg: foot planted
      R('hipR', 0, 0, -0.15); R('knR', 0, 0, -1.4);      // back leg: knee on the ground
      R('shR', -0.5, 0, 1.15); R('elR', 0, 0, 0.9); R('shL', 0.2, 0, 1.45); R('elL', 0, 0, 0.25);
      gun.position.set(0.34, 1.06, -0.1); gun.rotation.set(0, 0, 0);
      if (name === 'fire') { weapon.getObjectByName('flash').visible = true; gun.position.x -= 0.04; }
      R('head', 0, 0, -0.1);
    } else if (name === 'prone' || name === 'prone-fire') {
      body.rotation.z = -Math.PI / 2; body.position.set(-0.55, 0.17, 0); // lying along +X, head forward
      R('head', 0, 0, 1.2);
      R('hipR', 0.1, 0, 0); R('hipL', -0.1, 0, 0);
      R('shR', -0.15, 0, Math.PI - 0.5); R('elR', 0, 0, 0.9); R('shL', 0.15, 0, Math.PI - 0.25); R('elL', 0, 0, 0.6);
      gun.position.set(0.55, 0.24, -0.08); gun.rotation.set(0, 0, 0);
      if (name === 'prone-fire') weapon.getObjectByName('flash').visible = true;
    }
    if (weapon.userData.place) weapon.userData.place(name, gun, R, body, t, weapon);
  }
  return { tank, turret, pose, J };
}

// ---- other infantry weapons / gear ----
const showFlash = w => w.traverse(o => { if (o.name.startsWith('flash')) o.visible = true; });
export function launcher() { // shoulder rocket launcher, along +X, grip at origin
  const g = new THREE.Group(); const { STEEL, SUIT_D, MAG } = MAT;
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.35, 10), SUIT_D); tube.rotation.z = -Math.PI / 2; tube.position.set(0.15, 0.12, 0); g.add(tube);
  const front = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.2, 10), STEEL); front.rotation.z = -Math.PI / 2; front.position.set(0.82, 0.12, 0); g.add(front);
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.2, 10), STEEL); back.rotation.z = -Math.PI / 2; back.position.set(-0.53, 0.12, 0); g.add(back);
  const grip = box(0.06, 0.16, 0.05, STEEL); grip.position.set(0, -0.02, 0); g.add(grip);
  const sight = box(0.14, 0.1, 0.04, STEEL); sight.position.set(0.3, 0.27, -0.07); g.add(sight);
  const fl = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), MAT.FLASH); fl.position.x = 1.05; fl.position.y = 0.12; fl.scale.set(1.4, 0.9, 0.9); fl.visible = false; fl.name = 'flash'; g.add(fl);
  const bb = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 8), MAT.FLASH); bb.rotation.z = -Math.PI / 2; bb.position.set(-1.05, 0.12, 0); bb.visible = false; bb.name = 'flash-back'; g.add(bb);
  g.userData.place = (name, gun, R, body, t, w) => {
    if (name === 'idle' || name === 'walk') { gun.position.y += 0.18; gun.position.x -= 0.05; gun.rotation.set(0, 0, 0.45); gun.position.z = -0.36; R('shR', -0.2, 0, 0.6); R('elR', 0, 0, 1.1); }
    if (name === 'aim' || name === 'fire') { gun.position.set(0.05, 1.22, -0.33); gun.rotation.set(0, 0, 0.04); R('shR', -0.3, 0, 0.9); R('elR', 0, 0, 0.9); R('shL', -0.1, 0, 1.4); R('elL', 0, 0, 0.3); }
    if (name === 'fire') showFlash(w);
  };
  return g;
}
export function rocketGear(J, { box, MAT }) { // two spare rockets in the backpack
  for (const z of [-0.1, 0.1]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), MAT.SUIT_D); r.position.set(-0.32, 0.75, z); J.torso.add(r);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 8), MAT.STEEL); tip.position.set(-0.32, 1.09, z); J.torso.add(tip); }
}
export function torch() { // engineer: welding torch / repair tool, along +X
  const g = new THREE.Group(); const { STEEL } = MAT;
  const body = box(0.4, 0.09, 0.09, STEEL); body.position.x = 0.1; g.add(body);
  const nz = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.3, 6), STEEL); nz.rotation.z = -Math.PI / 2; nz.position.x = 0.45; g.add(nz);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), MAT.SUIT_D); tank.position.set(0.05, -0.12, 0); g.add(tank);
  const fl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12), MAT.FLASH); fl.position.x = 0.66; fl.visible = false; fl.name = 'flash'; g.add(fl);
  for (let k = 0; k < 5; k++) { const sp = box(0.18, 0.02, 0.02, MAT.FLASH); sp.position.set(0.7 + Math.cos(k) * 0.12, Math.sin(k * 2) * 0.1, Math.sin(k) * 0.12); sp.rotation.set(k, k * 2, k * 3); sp.visible = false; sp.name = 'flash-s' + k; g.add(sp); }
  g.userData.place = (name, gun, R, body, t, w) => {
    if (name === 'idle' || name === 'walk') { gun.rotation.set(0.9, 0, 0.3); }
    if (name === 'aim' || name === 'fire') { gun.position.set(0.55, 0.62, -0.1); gun.rotation.set(0, 0, -0.5); R('shR', -0.3, 0, 0.6); R('elR', 0, 0, 0.6); R('shL', 0.2, 0, 0.6); R('elL', 0, 0, 0.6); R('torso', 0, 0, -0.35); R('head', 0, 0, -0.3); }
    if (name === 'fire') showFlash(w);
  };
  return g;
}
export function engineerGear(J, { box, MAT }) { // toolbox pack, tool belt pouches, wrench on the back
  const tb = box(0.26, 0.3, 0.46, MAT.SUIT_D); tb.position.set(-0.32, 0.25, 0); J.torso.add(tb);
  const wr = box(0.05, 0.55, 0.08, MAT.STEEL); wr.position.set(-0.45, 0.45, 0.12); wr.rotation.x = 0.5; J.torso.add(wr);
  for (const z of [-0.2, 0, 0.2]) { const p = box(0.1, 0.12, 0.12, MAT.SUIT_D); p.position.set(0.2, 0.0, z); J.torso.add(p); }
}
export function sniperRifle() { // long rifle with scope and bipod, along +X
  const g = new THREE.Group(); const { STEEL } = MAT;
  const body = box(0.7, 0.09, 0.07, STEEL); body.position.x = 0.12; g.add(body);
  const brl = box(0.75, 0.035, 0.035, STEEL); brl.position.x = 0.85; g.add(brl);
  const stock = box(0.3, 0.13, 0.06, STEEL); stock.position.set(-0.35, -0.03, 0); g.add(stock);
  const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.38, 8), STEEL); scope.rotation.z = -Math.PI / 2; scope.position.set(0.15, 0.11, 0); g.add(scope);
  for (const z of [-0.06, 0.06]) { const bp = box(0.02, 0.28, 0.02, STEEL); bp.position.set(0.62, -0.13, z * 2); bp.rotation.x = z * 4; g.add(bp); }
  const fl = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), MAT.FLASH); fl.position.x = 1.3; fl.scale.set(1.8, 0.7, 0.7); fl.visible = false; fl.name = 'flash'; g.add(fl);
  g.userData.place = (name, gun, R, body, t, w) => {
    if (name === 'idle' || name === 'walk') { gun.rotation.set(0.9, 0, 0.7); gun.position.y += 0.05; }
  };
  return g;
}
export function sniperGear(J, { box, MAT }) { // olive camo cape over the pack (helmet and shoulders stay magenta for team colour)
  const cape = box(0.5, 0.06, 0.62, MAT.SUIT_D); cape.position.set(-0.18, 0.66, 0); cape.rotation.z = 0.5; J.torso.add(cape);
  for (let k = 0; k < 6; k++) { const s = box(0.05, 0.35, 0.08, MAT.SUIT); s.position.set(-0.38 - (k % 2) * 0.04, 0.42, -0.25 + k * 0.1); s.rotation.x = (k - 2.5) * 0.15; J.torso.add(s); }
}
