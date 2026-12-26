// Canvas renderer, "Clean tactical" look: straight top-down, warm desert sand, olive / slate armour,
// team colour as trim, sun from the top-left with long shadows to the bottom-right.
// Every shape here is drawn in code. Assets.teamSprite(key, owner) replaces any of them with art.
// Visual-only state (turret aim, recoil, particles, craters) lives in vfx.ts.

import { Game, VIEW, BLD_H, ISO_K, proj, liftOf, tickView, HL, BIG_HULL, startInf } from './game';
import { Grid, CELL, LEVEL, MapDef } from './map';
import { Ent, Zone, World, Trap, Fuse, Shot } from './sim';
import { Side, SUPER, SUPERS, SUPER_FX, UNITS, BLDS, RULES, PCOL, PDARK, PowerKind, powerOf, DIR8, FIELD, CAPTURE, CARRIER, LASER, GENERATOR, TRAP, BOMB, ANDROID, glowOf, DERRICK, SIDE_POWER, RACE_SKILL, baseOf } from './data';
import { Assets } from './assets';
import { bldModel, hasModel, skinOf, drawModelIso, drawModelTop, infPose, MODELS, drawFallenIso, drawFallenTop, modelShadow, drawProp, prepareLive, drawBroken, BREAK_STEPS } from './models';
import { Vision } from './vision';
import { terrainPattern } from './terrain';
import { weatherMix, shake, glint, star as glintStar, drawWeather, WFX } from './weather';
import { matPattern, MAT_SCALE, Mat } from './materials';
import { dayNight, DayNight } from './daynight';
import { drawBoom, drawBoomNight, shakeOffset, shakeCam, Proj } from './boomfx';
import { drawChasms, barrierLook } from './barriers';
import { drawLand, drawRock, drawWoodFloor, treesOf, rocksOf, behindRock, hiddenBy, clutterOf, drawWater, drawBeyond, sceneryTick, VOID, Space } from './scenery';
import { PAL, LIGHT, groundFor, groundMarks, visOf, tickUnits, drawParticles, drawHigh, drawHighLights, hiveStep, Scr, glowImg, fallDust, killedIds, drawWrecks, lightParticles, drawFlashes, roundRect, Vis, biomeOf, obstacles } from './vfx';

const NEUTRAL = '#d8d4c4';

interface Pal { hull: string; light: string; dark: string; metal: string; line: string; tread: string; glass: string; team: string; teamDark: string; concrete: string; concreteDark: string; roof: string; roofLight: string }
const palCache = new Map<string, Pal>(); // keyed by colour: player colours change from match to match
function palFor(owner: number): Pal {
  const team = PCOL[owner] || NEUTRAL, teamDark = PDARK[owner] || '#77756b';
  let p = palCache.get(team + teamDark);
  if (!p) {
    p = { hull: PAL.hull, light: PAL.hullLight, dark: PAL.hullDark, metal: PAL.metal, line: PAL.line, tread: PAL.tread, glass: PAL.glass,
      team, teamDark, concrete: PAL.concrete, concreteDark: PAL.concreteDark,
      roof: mixHex(PAL.hull, team, 0.5), roofLight: mixHex(PAL.hullLight, team, 0.4) }; // roofs painted in the side's colour
    palCache.set(team + teamDark, p);
  }
  return p;
}
const WHITE: Pal = { hull: '#fff', light: '#fff', dark: '#fff', metal: '#fff', line: '#fff', tread: '#fff', glass: '#fff', team: '#fff', teamDark: '#fff', concrete: '#fff', concreteDark: '#fff', roof: '#fff', roofLight: '#fff' };
function mixHex(a: string, b: string, k: number) {
  const h = (s: string) => { const v = s.replace('#', ''); const f = v.length === 3 ? v.split('').map(c => c + c).join('') : v; return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16)); };
  const A = h(a), B = h(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
// lay a building material over the current path: detail only, the colour underneath shows through
function mat(ctx: CanvasRenderingContext2D, kind: Mat, p: Pal, a = 0.75, m?: DOMMatrix) {
  if (p === WHITE) return;
  const pat = matPattern(ctx, kind); if (!pat) return;
  pat.setTransform(m || new DOMMatrix().scaleSelf(MAT_SCALE[kind]));
  ctx.save(); ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha *= a; ctx.fillStyle = pat; ctx.fill(); ctx.restore();
}

let lastT = 0, frame = 0, time = 0;

export interface Overlay { box: { x0: number; y0: number; x1: number; y1: number } | null; paintR: number; cursor: boolean; aim?: { x: number; y: number } | null }

// Quarter turns are a quick cross-fade: the last frame is kept, the camera jumps straight to the new side, and the
// old picture fades out over the new one. Buildings and units are only ever drawn at exact rendered angles, so
// nothing on screen steps or snaps while the view turns.
let fadeCv: HTMLCanvasElement | null = null, fadeT = 0;
const FADE = 0.32;
export function render(ctx: CanvasRenderingContext2D, g: Game, alpha: number, ov: Overlay, dpr: number) {
  if (VIEW.cutReq) {
    VIEW.cutReq = false;
    const cv = ctx.canvas;
    if (!fadeCv) fadeCv = document.createElement('canvas');
    if (fadeCv.width !== cv.width || fadeCv.height !== cv.height) { fadeCv.width = cv.width; fadeCv.height = cv.height; }
    const fx = fadeCv.getContext('2d')!; fx.setTransform(1, 0, 0, 1, 0, 0); fx.clearRect(0, 0, cv.width, cv.height); fx.drawImage(cv, 0, 0);
    fadeT = FADE;
  }
  renderScene(ctx, g, alpha, ov, dpr);
  if (fadeT > 0 && fadeCv) {
    const k = fadeT / FADE; // 1 -> 0
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = k * k * (3 - 2 * k); ctx.drawImage(fadeCv, 0, 0); ctx.restore();
    fadeT -= frameDt || 1 / 60;
  }
}
function renderScene(ctx: CanvasRenderingContext2D, g: Game, alpha: number, ov: Overlay, dpr: number) {
  const now = performance.now(); const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0; lastT = now; frame++; time += dt; frameDt = dt;
  const { w, h } = g.view; const z = g.cam.zoom;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = VOID[g.world.map.biome || 'desert'] || VOID.desert; ctx.fillRect(0, 0, w, h);
  tickView(dt);
  shakeCam(g.cam.x, g.cam.y, Math.max(w, h) / z);
  const SH = shakeOffset(dt); // explosions jolt the battlefield (not the HUD)
  RS = { w, h, z, dpr, cx: g.cam.x, cy: g.cam.y, sx: SH.x, sy: SH.y }; CUR_W = g.world; SCTX = ctx;
  const ISO = VIEW.iso;
  ground(ctx);
  const m = g.world.map;
  RW = g.world;
  // time of day: the sun's direction and height set every shadow this frame
  DN = dayNight(g.world);
  SUN.x = DN.sun.x; SUN.y = DN.sun.y; LIGHT.x = DN.sun.x * 10.56; LIGHT.y = DN.sun.y * 10.56;
  PAL.shadow = `rgba(40,24,8,${(0.38 * DN.shadowA).toFixed(3)})`;
  emissive.length = 0;

  // battlefield: painted once, craters and tracks stamped in as the match goes on
  const gr = groundFor(m);
  ctx.imageSmoothingEnabled = true;
  const gp = gr.textured ? terrainPattern(ctx, m.biome || 'desert', 'ground') : null;
  { // painted terrain at full resolution every frame, only the part of the map on screen
    const cc = [g.s2w(0, 0), g.s2w(w, 0), g.s2w(0, h), g.s2w(w, h)];
    SEEN = [Math.min(...cc.map(c => c.x)), Math.min(...cc.map(c => c.y)), Math.max(...cc.map(c => c.x)), Math.max(...cc.map(c => c.y))]; drawBeyond(ctx, m, gp, ...SEEN);
    const x0 = Math.max(0, Math.min(...cc.map(c => c.x)) - 4), y0 = Math.max(0, Math.min(...cc.map(c => c.y)) - 4);
    const x1 = Math.min(m.w, Math.max(...cc.map(c => c.x)) + 4), y1 = Math.min(m.h, Math.max(...cc.map(c => c.y)) + 4);
    if (gp && x1 > x0 && y1 > y0) { ctx.fillStyle = gp; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
  }
  ctx.drawImage(gr.cv, 0, 0, m.w, m.h);
  drawWater(ctx, m, time, 0.35 + 0.65 * Math.min(1, DN.tint[1] / 255), ...SEEN);
  // map edge
  ctx.strokeStyle = 'rgba(30,22,12,0.35)'; ctx.lineWidth = 6; ctx.strokeRect(-3, -3, m.w + 6, m.h + 6);
  // fog: enemy units and crates only where my team sees now; enemy buildings as they were when last seen
  const V = visionOf(g); V.update();
  tickUnits(g.world, dt, frame, e => !V.canSee(e));
  const ents: Ent[] = [];
  for (const e of g.world.ents.values()) {
    if (e.type === 'bld') { const b = V.bldView(e); if (b) ents.push(b); }
    else if (e.type === 'unit' || e.type === 'crate') { if (V.canSee(e)) ents.push(asSeen(g, e)); }
    else ents.push(e);
  }
  ents.push(...V.staleGhosts());
  // what is on screen (with margin), so off-screen things cost nothing
  const cs = [g.s2w(-80, -80), g.s2w(w + 80, -80), g.s2w(-80, h + 80), g.s2w(w + 80, h + 80)];
  const tl = { x: Math.min(...cs.map(c => c.x)), y: Math.min(...cs.map(c => c.y)) }, br = { x: Math.max(...cs.map(c => c.x)), y: Math.max(...cs.map(c => c.y)) };
  const vis = (e: Ent) => e.x + e.radius * 3 > tl.x && e.x - e.radius * 3 < br.x && e.y + e.radius * 3 > tl.y && e.y - e.radius * 3 < br.y;

  const units = ents.filter(e => e.type === 'unit' && !e.gar && vis(e)); // units in a bunker are drawn as helmets in it
  const blds = ents.filter(e => e.type === 'bld' && vis(e));
  const pos = new Map<number, { x: number; y: number }>();
  for (const u of units) pos.set(u.id, g.drawPos(u, alpha));
  noteFallen(g, units, pos); stepFallen(dt);
  const WM = weatherMix(g.world);
  if (WM.storm > 0) for (const u of units) if (UNITS[u.kind].cls === 'veh') { const p = pos.get(u.id)!, s = shake(u.id, time, WM.storm); p.x += s.x; p.y += s.y; } // storm shudder, on screen only

  // Elevated maps: high ground, cliffs and ramps (iso only); everything standing on it is lifted with it (ZB).
  // Whatever stands behind a cliff is drawn just before it, so the cliff really covers it.
  HG = ISO && g.world.grid.hgt ? g.world.grid : null; hidden.clear();
  if (ISO) { sceneryFrame(g); drawChasms(ctx, m, SP, SUN, SVIEW); if (HG) drawHigh3d(ctx, HG, m, ents, units, blds, pos, vis); ground(ctx); drawClutter(ctx, g, vis); ground(ctx); }

  for (const e of ents) {
    if (!vis(e) && e.type !== 'tower' && e.type !== 'derrick') continue;
    if (HG) { setZ(e.x, e.y); ground(ctx); }
    if (e.type === 'site' && !e.taken) drawSite(ctx, e);
    else if (e.type === 'tower' || e.type === 'derrick') drawTowerZone(ctx, e);
    clearZ(ctx);
  }
  // empty slots of own bases + rally line for the selected base
  for (const b of ents) if (b.type === 'bld' && b.slots.length && b.owner === g.me && b.built) {
    if (HG) { setZ(b.x, b.y); ground(ctx); }
    for (let i = 0; i < b.slots.length; i++) if (!b.slots[i]) {
      const p = g.world.slotPos(b, i);
      ctx.fillStyle = 'rgba(255,255,255,0.10)'; ctx.beginPath(); ctx.arc(p.x, p.y, 28, 0, Math.PI * 2); ctx.fill();
      ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 28, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('+', p.x, p.y + 1);
    }
    if (g.selBld === b.id) {
      ctx.strokeStyle = 'rgba(255,224,102,0.8)'; ctx.setLineDash([10, 8]); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.rallyX, b.rallyY); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ffe066'; ctx.beginPath(); ctx.moveTo(b.rallyX, b.rallyY); ctx.lineTo(b.rallyX, b.rallyY - 30); ctx.lineTo(b.rallyX + 18, b.rallyY - 24); ctx.lineTo(b.rallyX, b.rallyY - 18); ctx.fill();
    }
    clearZ(ctx);
  }

  drawParticles(ctx, dt, 'ground', HG ? (x, y) => { setZ(x, y); ground(ctx); } : undefined); clearZ(ctx);
  drawWrecks(ctx, dt, HG ? (x, y) => { setZ(x, y); ground(ctx); } : undefined, drawHulk); clearZ(ctx); // charred hulls, crash debris, blood marks // dust, rings: on the sand, under everything standing on it

  for (const t of g.world.traps) if (t.x > tl.x && t.x < br.x && t.y > tl.y && t.y < br.y) { // own and allied traps, and enemy ones someone has found
    const ours = g.world.isAlly(g.me, t.owner);
    if (ours || V.allSeen || g.world.foundBy(t, g.me)) { setZ(t.x, t.y); drawTrap(ctx, t, ours); clearZ(ctx); }
  }
  // team discs: a soft patch of team colour on the ground under every unit, so you can tell sides apart at a glance
  for (const u of units) {
    if (u.owner < 0 || !PCOL[u.owner] || hidden.has(u.id)) continue;
    const p = pos.get(u.id)!, air = UNITS[u.kind].cls === 'air', R = u.radius * (air ? 0.8 : 1.05) + 3, oy = air && !ISO ? 22 : 0;
    setZ(p.x, p.y); ground(ctx);
    teamDisc(ctx, u, p.x, p.y + oy + 1, R, air);
    clearZ(ctx);
  }
  // selection rings sit on the ground, under the unit
  for (const u of units) if (g.sel.has(u.id)) { const p = pos.get(u.id)!; setZ(p.x, p.y); ground(ctx); selRing(ctx, p.x, p.y + (UNITS[u.kind].cls === 'air' && !ISO ? 22 : 0), u.radius, '#9fffb0'); clearZ(ctx); }
  for (const b of blds) if (g.selBld === b.id) { setZ(b.x, b.y); ground(ctx); selRing(ctx, b.x, b.y, b.radius + 4, '#9fffb0'); clearZ(ctx); }
  for (const id of g.sel) { const u = g.world.get(id); if (u && u.gar) { setZ(u.x, u.y); ground(ctx); selRing(ctx, u.x, u.y, 6, '#9fffb0'); clearZ(ctx); } } // picked out of a bunker

  if (ISO) { drawIsoScene(ctx, g, ents, units, blds, pos, vis, dt); }
  else {
  // shadows (one pass, so they never draw on top of a neighbour)
  ctx.fillStyle = PAL.shadow;
  for (const b of blds) shadowBld(ctx, b);
  for (const e of ents) if (e.type === 'tower' && vis(e)) shadowTower(ctx, e);
  for (const u of units) { const p = pos.get(u.id)!; shadowUnit(ctx, u, p.x, p.y); }
  drawFallenAllTop(ctx);

  for (const e of ents) if (e.type === 'tower' && vis(e)) drawTower(ctx, e);
  for (const e of ents) if (e.type === 'derrick' && vis(e)) drawDerrick(ctx, e, false);
  for (const e of ents) if (e.type === 'crate' && vis(e)) drawCrate(ctx, e);
  for (const b of blds) drawBld(ctx, b);
  for (const u of units) if (UNITS[u.kind].cls !== 'air') { const p = pos.get(u.id)!; drawUnit(ctx, u, p.x, p.y); }
  drawParticles(ctx, dt, 'air'); // tracers, flashes, fire, smoke
  for (const u of units) if (UNITS[u.kind].cls === 'air') { const p = pos.get(u.id)!; drawUnit(ctx, u, p.x, p.y); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawHigh(ctx, dt, SCR, z); drawBoom(ctx, dt, BSCR, z); ground(ctx); // missiles, laser beams, drone bolts, fireballs
  }

  // bright sun: glints off vehicles turning side-on to the sun, a few at a time
  if (WM.sun > 0.05 && WFX.level !== 'off') {
    const gl: { u: Ent; a: number }[] = [];
    for (const u of units) if (UNITS[u.kind].cls === 'veh') { const a = glint(u.id, Math.atan2(u.fy, u.fx), time) * WM.sun; if (a > 0.05) gl.push({ u, a }); }
    gl.sort((p, q) => q.a - p.a);
    for (const { u, a } of gl.slice(0, 6)) { const p = pos.get(u.id)!; upright(ctx, p.x, p.y, unitH(u)); glintStar(ctx, p.x - u.radius * 0.3, p.y - u.radius * (ISO ? 0.5 : 0.3), u.radius * 1.7, a); }
  }

  // the sandstorm haze, on the ground plane over everything standing (works for top-down, iso and turned cameras)
  ground(ctx); V.draw(ctx, dt);
  // dusk, night and dawn: drain the colour, darken, then let lights and muzzle flashes cut through
  if (DN.tint[2] < 250 || DN.desat > 0.01) nightPass(ctx, g, units, blds, ents.filter(e => e.type === 'tower' && vis(e)), pos, dpr, w, h, dt);
  if (ISO) drawSky(ctx, dpr, w, h); // sun or moon over the far edge of the screen: turn the camera and it moves
  // rain, dust, tint and lightning: screen space, under strike warnings and bars so those stay readable
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawWeather(ctx, WM, w, h, dt); ground(ctx);
  // commander powers: flares, dust screens, repair rings and strike warnings sit over the haze (everyone sees warnings)
  for (const z of g.world.zones) drawZone(ctx, z, g);
  for (const s of g.world.shots) drawShot(ctx, s, g);
  for (const f of g.world.fuses) if (V.visibleAt(f.x, f.y) || g.world.isAlly(g.me, f.owner)) { setZ(f.x, f.y); ground(ctx); drawFuse(ctx, f, g.world.tick); clearZ(ctx); }
  if (ov.aim && g.targetMode?.bunker) { const kind = UNITS[g.world.get(g.targetMode.bunker)?.kind || '']?.field || 'bunker'; drawBunkerAim(ctx, ov.aim.x, ov.aim.y, !g.world.bunkerBlock(g.me, ov.aim.x, ov.aim.y, g.bunkersPending(kind), kind), kind); }
  if (g.targetMode?.super) { // the rods aimed so far, and where this one would go
    const side = g.pl.side, v = DIR8[g.aimDir];
    g.targetMode.super.forEach((p, i) => superMark(ctx, side, p.x, p.y, v[0], v[1], '255,224,102', 1, String(i + 1)));
    if (ov.aim) superMark(ctx, side, ov.aim.x, ov.aim.y, v[0], v[1], g.world.canStrike(g.me, ov.aim.x, ov.aim.y) ? '255,224,102' : '255,255,255', 0.8, '');
  }
  if (ov.aim && g.targetMode?.power) drawAim(ctx, g, g.targetMode.power, ov.aim.x, ov.aim.y, g.aimDir, g.world.canAim(g.me, g.targetMode.power, ov.aim.x, ov.aim.y));

  // bars and pips above everything
  for (const b of blds) {
    if (HG) { setZ(b.x, b.y); ground(ctx); }
    const d = BLDS[b.kind];
    const prog = !b.built ? b.prog / (d.time * 20) : b.queue.length ? b.prodT / g.world.trainTicks(b, b.queue[0]) : -1;
    const H = bldH(b);
    ground(ctx, H);
    if (prog >= 0) {
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 7, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = b.built ? '#9fffb0' : '#ffe066'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog); ctx.stroke();
      upright(ctx, b.x, b.y, H);
      if (b.queue.length > 1) { pill(ctx, b.x + b.radius + 12, b.y - (ISO ? b.radius * 0.5 : b.radius), '+' + (b.queue.length - 1), '#9fffb0'); }
    }
    if (b.built && (b.lvl > 1 || b.upProg > 0) && g.seesEnt(b)) { // factory level badge, and a brass ring while upgrading
      ground(ctx, H);
      if (b.upProg > 0) {
        const nx = g.world.nextLevel(b), k = nx ? b.upProg / (nx.time * 20) : 0;
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 14, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#d9a92b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
      }
      upright(ctx, b.x, b.y, H);
      if (b.lvl > 1) pill(ctx, b.x - b.radius - 10, b.y - (ISO ? b.radius * 0.5 : b.radius), 'L' + b.lvl, '#ffe066');
    }
    if (b.kind === 'super' && b.built && !b.sellT) { // its countdown, for everybody to see
      const low = g.world.starved(b), s = Math.ceil(b.chg / g.hz);
      if (!b.chg) { const p = 0.5 + 0.5 * Math.sin(time * 4); ground(ctx); ctx.strokeStyle = hexA(PCOL[b.owner], 0.35 + p * 0.6); ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 12 + p * 5, 0, Math.PI * 2); ctx.stroke(); }
      upright(ctx, b.x, b.y, 0); pill(ctx, b.x, b.y + (ISO ? b.radius * 0.6 + 20 : b.radius + 22), b.chg ? `${low ? 'no power ' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'READY', low ? '#ff8a7a' : b.chg ? '#ffffff' : '#ffe066');
    }
    if (b.dieT > 0 && b.kind !== 'bonewall') { upright(ctx, b.x, b.y, 0); pill(ctx, b.x, b.y + (ISO ? b.radius * 0.6 + 18 : b.radius + 20), `${Math.ceil(b.dieT / 20)}s`, '#ffe066'); } // a turret that will not stay
    if (b.breachBy >= 0 && g.seesEnt(b)) { // breached Command base: red ring runs down until the breach times out
      ground(ctx);
      const k = Math.max(0, (b.breachEnd - g.world.tick) / CAPTURE.hqWindow);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 22, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ff4a3a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(b.x, b.y, b.radius + 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
      upright(ctx, b.x, b.y, H);
      upright(ctx, b.x, b.y, 0); pill(ctx, b.x, b.y + (ISO ? b.radius * 0.6 + 30 : b.radius + 36), `BREACHED ${Math.ceil((b.breachEnd - g.world.tick) / 20)}s`, '#ff7a6a');
    }
    if (FIELD[b.kind] && b.built && g.world.isAlly(g.me, b.owner)) { // slots: filled = someone inside
      const occ = g.world.occupants(b).length;
      upright(ctx, b.x, b.y, H);
      const y0 = b.y + (ISO ? b.radius * 0.75 + 8 : b.radius + 9);
      const seats = FIELD[b.kind].seats;
      for (let i = 0; i < seats; i++) {
        ctx.fillStyle = i < occ ? '#9fffb0' : 'rgba(0,0,0,0.45)'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(b.x + (i - (seats - 1) / 2) * 8, y0, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
    upright(ctx, b.x, b.y, H);
    if (b.sh > 0) { shieldShell(ctx, b); upright(ctx, b.x, b.y, H); }
    if (b.hp < b.maxHp || (b.built && b.sh < b.shMax) || g.selBld === b.id) {
      const by = b.y - (ISO ? b.radius * 0.75 + 14 : b.radius + 16); hpBar(ctx, b.x, by, b.radius * 1.8, b, b.owner);
      if (b.shMax && b.built) shieldBar(ctx, b.x, by - 5, b.radius * 1.8, b.sh / b.shMax, b.maker);
    }
    clearZ(ctx);
  }
  for (const u of units) {
    const p = pos.get(u.id)!; const r = u.radius; const air = UNITS[u.kind].cls === 'air';
    if (!air && HG) { setZ(p.x, p.y); ground(ctx); }
    upright(ctx, p.x, p.y, 0);
    rankBadge(ctx, u.vet, p.x - r + 2, p.y + (ISO ? r * 0.7 + 5 : r + 7));
    upright(ctx, p.x, p.y, unitH(u));
    const full = UNITS[u.kind].shield || 0, by = p.y - (ISO ? r * 0.7 + 8 : r + (air ? 14 : 10)), bw = Math.max(22, r * 2);
    if (u.hp < u.maxHp || u.sh < full || g.sel.has(u.id)) { hpBar(ctx, p.x, by, bw, u, u.owner); if (full) shieldBar(ctx, p.x, by - 5, bw, Math.min(1, u.sh / full), u.owner); }
    ground(ctx);
    const seats = UNITS[u.kind].seats || 0;
    if (seats && g.world.isAlly(g.me, u.owner)) { // seats: filled = someone aboard
      upright(ctx, p.x, p.y, unitH(u));
      const y0 = p.y + (ISO ? r * 0.7 + 6 : r + 8);
      for (let i = 0; i < seats; i++) {
        ctx.fillStyle = i < u.cargo.length ? '#9fffb0' : 'rgba(0,0,0,0.45)'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x + (i - (seats - 1) / 2) * 8 + 6, y0, 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ground(ctx);
    }
    if ((UNITS[u.kind].disguised || u.maskT > 0) && u.revealT <= 0 && g.world.isAlly(g.me, u.owner)) { upright(ctx, p.x, p.y, unitH(u)); mask(ctx, p.x, p.y - r - (u.hp < u.maxHp || g.sel.has(u.id) ? 24 : 15)); ground(ctx); }
    if (u.stunT > 0) { // dazed: little stars circling over its head
      upright(ctx, p.x, p.y, unitH(u));
      ctx.fillStyle = '#ffe066';
      for (let i = 0; i < 3; i++) { const a = time * 4 + (i * Math.PI * 2) / 3; ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * 10, p.y - r - 8 + Math.sin(a) * 3, 2.4, 0, Math.PI * 2); ctx.fill(); }
      ground(ctx);
    }
    if (u.broken) { // in pieces: how long until it stands up again, for both sides to see
      const k = u.broken / (UNITS[u.kind].cls === 'inf' ? ANDROID.inf : ANDROID.veh);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(p.x, p.y, r + 8, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ff5a48'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.x, p.y, r + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - k)); ctx.stroke();
    }
    if (UNITS[u.kind].relay && !u.broken && g.world.isAlly(g.me, u.owner)) { // the circle in which the broken come back sooner
      const R = g.world.relayR(u); ctx.strokeStyle = `rgba(255,90,72,${u.buffT > 0 ? 0.75 : 0.4})`; ctx.lineWidth = 2; ctx.setLineDash([10, 12]); ctx.lineDashOffset = -time * 12; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    }
    powerMarks(ctx, u, p.x, p.y);
    if (u.slowT > 0) { // a Kite has hold of it
      ctx.strokeStyle = 'rgba(255,90,72,0.9)'; ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) { const a = time * 1.5 + i * 2.094; ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, a, a + 0.8); ctx.stroke(); }
    }
    if (u.jackT > 0) { // taken over by a Cipher: seconds left
      upright(ctx, p.x, p.y, unitH(u)); pill(ctx, p.x, p.y - r - 24, `${Math.ceil(u.jackT / 20)}s`, '#ff8a7a'); ground(ctx);
    }
    if (UNITS[u.kind].dome && u.sh > 0) { drawDome(ctx, p.x, p.y, u); ground(ctx); }
    else if (u.sh > 0 && visOf(u).flash > 0.1) { shieldHit(ctx, p.x, p.y, u); ground(ctx); }
    else if (u.sh > 0 && u.sh < (UNITS[u.kind].shield || 0) && g.world.players[u.owner].side === 'shards' && g.world.tick - u.shT > RACE_SKILL.shards.delay) { shieldFill(ctx, p.x, p.y, u); ground(ctx); }
    if (visOf(u).warp > 0) { warpLight(ctx, p.x, p.y, u, visOf(u).warp); ground(ctx); }
    if (u.buffT > 0) { ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]); ctx.lineDashOffset = -time * 20; ctx.beginPath(); ctx.arc(p.x, p.y, r + 9, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0; }
    clearZ(ctx);
  }

  // command feedback rings and floating text (game.fx); shots and booms are drawn by vfx.ts
  for (const f of g.fx) {
    const k = f.life / f.max;
    if (f.t === 'ring') {
      setZ(f.x, f.y); ground(ctx); ZSET = false; ZB = 0;
      ctx.strokeStyle = f.color; ctx.globalAlpha = k; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.x2 * (1.4 - k * 0.4), 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    } else if (f.t === 'text') {
      upright(ctx, f.x, f.y, 10);
      ctx.globalAlpha = k; ctx.font = 'bold 22px system-ui'; ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(f.text!, f.x, f.y - 20 - (1 - k) * 30);
      ctx.fillStyle = f.color; ctx.fillText(f.text!, f.x, f.y - 20 - (1 - k) * 30); ctx.globalAlpha = 1;
    }
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // screen-space overlays
  if (ov.box) {
    ctx.strokeStyle = '#9fffb0'; ctx.lineWidth = 1.5; ctx.fillStyle = 'rgba(159,255,176,0.12)';
    const x = Math.min(ov.box.x0, ov.box.x1), y = Math.min(ov.box.y0, ov.box.y1), bw = Math.abs(ov.box.x1 - ov.box.x0), bh = Math.abs(ov.box.y1 - ov.box.y0);
    ctx.fillRect(x, y, bw, bh); ctx.strokeRect(x, y, bw, bh);
  }
  if (ov.cursor) {
    const cx = w / 2, cy = h / 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = g.targetMode ? '#ffe066' : '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 24, cy); ctx.lineTo(cx - 8, cy); ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 24, cy); ctx.moveTo(cx, cy - 24); ctx.lineTo(cx, cy - 8); ctx.moveTo(cx, cy + 8); ctx.lineTo(cx, cy + 24); ctx.stroke();
    if (ov.paintR > 0) { ctx.strokeStyle = 'rgba(159,255,176,0.8)'; ctx.beginPath(); ctx.arc(cx, cy, ov.paintR, 0, Math.PI * 2); ctx.stroke(); }
    // hover hint
    const wpt = g.s2w(cx, cy); const e = g.entityAt(wpt.x, wpt.y, 34);
    if (e) { const s = g.w2s(e.x, e.y); ctx.strokeStyle = e.owner === g.me ? '#9fffb0' : e.owner >= 0 ? '#ff7a6a' : '#ffe066'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(s.x, s.y, e.radius * z + 8, (e.radius * z + 8) * (ISO ? VIEW.tilt * 1.05 : 1), 0, 0, Math.PI * 2); ctx.stroke(); }
  }
}

// ---------- sprites (Leonardo art) ----------
function sprite(ctx: CanvasRenderingContext2D, key: string, owner: number, x: number, y: number, size: number, ang = 0, tur?: number) {
  const img = Assets.teamSprite(key, owner); if (!img) return false;
  if (owner >= 0 && !Assets.hasTeam[key]) { // no magenta in the art: team ring under it instead
    ctx.strokeStyle = hexA(PCOL[owner], 0.85); ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x, y + 2, size * 0.42, size * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.drawImage(img, -size / 2, -size / 2, size, size); ctx.restore();
  const top = tur !== undefined ? Assets.teamSprite(key + '_turret', owner) : null;
  if (top) { ctx.save(); ctx.translate(x, y); ctx.rotate(tur!); ctx.drawImage(top, -size / 2, -size / 2, size, size); ctx.restore(); }
  return true;
}

// ---------- map objects ----------
function drawSite(ctx: CanvasRenderingContext2D, e: Ent) {
  const s = 38;
  if (sprite(ctx, 'site', -1, e.x, e.y, 90)) { siteLabel(ctx, e); return; }
  ctx.fillStyle = 'rgba(120,112,95,0.55)'; roundRect(ctx, e.x - s, e.y - s, s * 2, s * 2, 6); ctx.fill();
  ctx.strokeStyle = 'rgba(70,62,50,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = 'rgba(90,82,70,0.55)';
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) ctx.fillRect(e.x + i * 14 - 1.5, e.y + j * 14 - 1.5, 3, 3);
  ctx.strokeStyle = '#e8c440'; ctx.lineWidth = 4;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.beginPath(); ctx.moveTo(e.x + sx * s, e.y + sy * (s - 12)); ctx.lineTo(e.x + sx * s, e.y + sy * s); ctx.lineTo(e.x + sx * (s - 12), e.y + sy * s); ctx.stroke();
  }
  siteLabel(ctx, e);
}
function siteLabel(ctx: CanvasRenderingContext2D, e: Ent) {
  ctx.fillStyle = 'rgba(255,250,230,0.9)'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('EXPAND', e.x, e.y - 8);
  ctx.font = 'bold 12px system-ui'; ctx.fillStyle = '#ffe066'; ctx.fillText(`${BLDS.outpost.s}`, e.x, e.y + 8);
}

function drawTowerZone(ctx: CanvasRenderingContext2D, t: Ent) {
  const col = t.owner >= 0 ? PCOL[t.owner] : NEUTRAL;
  const R = RULES.towerRadius;
  ctx.fillStyle = t.owner >= 0 ? hexA(col, 0.14) : 'rgba(255,255,255,0.07)';
  ctx.beginPath(); ctx.arc(t.x, t.y, R, 0, Math.PI * 2); ctx.fill();
  ctx.setLineDash([10, 8]); ctx.lineDashOffset = -time * 8; ctx.strokeStyle = hexA(col, 0.8); ctx.lineWidth = 2.5; ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
  if (t.capOwner >= 0 && t.capProg > 0 && t.capProg < RULES.captureTicks) {
    ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(t.x, t.y, R - 4, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = PCOL[t.capOwner]; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(t.x, t.y, R - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (t.capProg / RULES.captureTicks)); ctx.stroke();
  }
}
function shadowTower(ctx: CanvasRenderingContext2D, t: Ent) {
  const s = t.value > 1 ? 1.3 : 1;
  if (hasModel('mast')) { shade3d(ctx, 'mast', t.x, t.y, 0, undefined, s); return; }
  ctx.beginPath(); ctx.arc(t.x + 3, t.y + 3, 16 * s, 0, Math.PI * 2); ctx.fill();
  ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(Math.atan2(LIGHT.y, LIGHT.x));
  ctx.beginPath(); ctx.moveTo(0, -6 * s); ctx.lineTo(62 * s, -2 * s); ctx.lineTo(62 * s, 2 * s); ctx.lineTo(0, 6 * s); ctx.fill(); ctx.restore(); // the mast's long shadow
}
function drawTower(ctx: CanvasRenderingContext2D, t: Ent) {
  const col = t.owner >= 0 ? PCOL[t.owner] : NEUTRAL;
  if (hasModel('mast')) drawModelTop(ctx, 'mast', t.owner, t.x, t.y, { ang: 0, scale: t.value > 1 ? 1.3 : 1 });
  else {
    const s = t.value > 1 ? 1.3 : 1;
    ctx.fillStyle = PAL.concreteDark; ctx.beginPath(); ctx.arc(t.x, t.y, 17 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PAL.concrete; ctx.beginPath(); ctx.arc(t.x - 1, t.y - 1, 14 * s, 0, Math.PI * 2); ctx.fill();
    // lattice mast seen from above: square frame with cross bracing
    const q = 8 * s;
    ctx.strokeStyle = PAL.metal; ctx.lineWidth = 2.5; ctx.strokeRect(t.x - q, t.y - q, q * 2, q * 2);
    ctx.beginPath(); ctx.moveTo(t.x - q, t.y - q); ctx.lineTo(t.x + q, t.y + q); ctx.moveTo(t.x + q, t.y - q); ctx.lineTo(t.x - q, t.y + q); ctx.stroke();
    // antenna arms
    ctx.strokeStyle = '#2a2c2a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(t.x - 15 * s, t.y); ctx.lineTo(t.x + 15 * s, t.y); ctx.moveTo(t.x, t.y - 15 * s); ctx.lineTo(t.x, t.y + 15 * s); ctx.stroke();
  }
  // pulsing beacon in the holder's colour
  const pulse = 0.6 + 0.4 * Math.sin(time * 3 + t.id);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = t.owner >= 0 ? 0.55 * pulse : 0.25;
  const gs = 34 * (t.value > 1 ? 1.3 : 1);
  ctx.drawImage(tinted(col), t.x - gs, t.y - gs, gs * 2, gs * 2);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = t.owner >= 0 ? col : '#f4f1e6'; ctx.beginPath(); ctx.arc(t.x, t.y, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1d1e1b'; ctx.lineWidth = 1.5; ctx.stroke();
  if (t.value > 1) pill(ctx, t.x, t.y + 44, '×2', '#fff');
  mastHead(ctx, t);
}
// laser emitter (red, bigger and hotter per level), generator coils (yellow), upgrade progress ring; screen-upright at the mast head
function mastHead(ctx: CanvasRenderingContext2D, t: Ent) {
  if (t.owner < 0) return;
  const lv = t.laser, gv = t.gen;
  if (gv > 0) { // generator: glowing yellow coils round the mast, one per level above 1
    for (let i = 0; i < gv; i++) {
      const yy = t.y + 10 + i * 6, a = 0.55 + 0.35 * Math.sin(time * 5 + i + t.id);
      ctx.strokeStyle = `rgba(255,214,70,${a})`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(t.x, yy, 9 - i, 3, 0, 0, Math.PI * 2); ctx.stroke();
    }
    pill(ctx, t.x + 22, t.y + 14, '⚡' + (gv + 1), '#ffe066');
  }
  if (lv > 0) {
    const pulse = 0.5 + 0.5 * Math.sin(time * (5 + lv * 2) + t.id), R = 5 + lv * 2;
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.45 + 0.35 * pulse;
    const gs = 14 + lv * 8; ctx.drawImage(tinted('#ff3020'), t.x - gs, t.y - gs, gs * 2, gs * 2);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#3a1a16'; ctx.beginPath(); ctx.arc(t.x, t.y, R + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = lv >= 3 ? '#ffd8d0' : lv >= 2 ? '#ff6a50' : '#ff8a6a'; ctx.beginPath(); ctx.arc(t.x, t.y, R * (0.7 + 0.3 * pulse), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ff3a2a'; ctx.lineWidth = 1.5 + lv * 0.5; ctx.beginPath(); ctx.arc(t.x, t.y, R + 4, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < lv; i++) { const a = time * 2 + (i * Math.PI * 2) / lv; ctx.fillStyle = '#ffb0a0'; ctx.beginPath(); ctx.arc(t.x + Math.cos(a) * (R + 4), t.y + Math.sin(a) * (R + 4), 1.8, 0, Math.PI * 2); ctx.fill(); }
    pill(ctx, t.x, t.y - 30, 'L' + lv, '#ff9a8a');
  }
  if (t.upProg > 0) {
    const nx = t.upGen ? GENERATOR.levels[gv] : LASER.levels[lv]; const f = nx ? Math.min(1, t.upProg / (nx.time * 20)) : 0;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(t.x, t.y, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = t.upGen ? '#ffe066' : '#ff9a8a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(t.x, t.y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); ctx.stroke();
  }
}
const tintCache = new Map<string, HTMLCanvasElement>();
function tinted(col: string) {
  let c = tintCache.get(col);
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, hexA(col, 1)); gr.addColorStop(0.3, hexA(col, 0.5)); gr.addColorStop(1, hexA(col, 0));
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); tintCache.set(col, c);
  }
  return c;
}

const CRATE_ART: Record<string, string> = { power: 'cratep', vehicle: 'cratev' };
// 3D crates with a pulsing glow on the ground; false until the art has loaded
function drawCrateModel(ctx: CanvasRenderingContext2D, c: Ent) {
  const rigged = c.rig >= 0 && !!RW && (RW.isAlly(c.rig, RME) || RW.foundBy(c, RME)); // everyone else sees an honest crate
  const key = rigged && hasModel('rigcrate') ? 'rigcrate' : CRATE_ART[c.kind] || 'crate'; if (!hasModel(key)) return false;
  const scale = c.kind === 'drop' ? 1.5 : 1, glow = rigged ? '#ff5a3a' : c.kind === 'power' ? '#ff4a3a' : c.kind === 'vehicle' ? '#3d9bff' : '#ffd34a', R = (c.kind === 'vehicle' ? 46 : 30) * scale;
  const bob = Math.sin(time * 2.5 + c.id) * 0.5 + 0.5;
  ground(ctx); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + bob * 0.3; ctx.drawImage(tinted(glow), c.x - R, c.y - R, R * 2, R * 2); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = PAL.shadow; shade3d(ctx, key, c.x, c.y, 0, undefined, scale);
  if (VIEW.iso) { drawModelIso(ctx, key, -1, c.x, c.y, { ang: 0, scale }, (px, py, l) => upright(ctx, px, py, l)); ground(ctx); }
  else drawModelTop(ctx, key, -1, c.x, c.y, { ang: 0, scale });
  return true;
}
function drawCrate(ctx: CanvasRenderingContext2D, c: Ent) {
  if (drawCrateModel(ctx, c)) return;
  if (c.kind === 'power' || c.kind === 'vehicle') { drawBonusCrate(ctx, c); return; }
  if (c.kind === 'drop') { ctx.save(); ctx.translate(c.x, c.y); ctx.scale(1.5, 1.5); ctx.translate(-c.x, -c.y); drawCrate1(ctx, c); ctx.restore(); return; }
  drawCrate1(ctx, c);
}
function drawCrate1(ctx: CanvasRenderingContext2D, c: Ent) {
  const bob = Math.sin(time * 2.5 + c.id) * 0.5 + 0.5;
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.25 + bob * 0.2;
  ctx.drawImage(tinted('#ffd34a'), c.x - 26, c.y - 26, 52, 52); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = PAL.shadow; ctx.fillRect(c.x - 10 + 4, c.y - 10 + 5, 22, 22);
  if (sprite(ctx, 'crate', -1, c.x, c.y, 30)) return;
  ctx.fillStyle = '#7a6a3a'; roundRect(ctx, c.x - 11, c.y - 11, 22, 22, 3); ctx.fill();
  ctx.fillStyle = '#a08c4c'; roundRect(ctx, c.x - 9, c.y - 9, 18, 18, 2); ctx.fill();
  ctx.fillStyle = '#e1b640'; ctx.fillRect(c.x - 11, c.y - 2, 22, 4); ctx.fillRect(c.x - 2, c.y - 11, 4, 22);
  ctx.strokeStyle = PAL.line; ctx.lineWidth = 1.5; roundRect(ctx, c.x - 11, c.y - 11, 22, 22, 3); ctx.stroke();
}

// red power crate with a lightning bolt; big blue vehicle crate with a white star
function drawBonusCrate(ctx: CanvasRenderingContext2D, c: Ent) {
  const power = c.kind === 'power', h = power ? 11 : 17; // half size
  const glow = power ? '#ff4a3a' : '#3d9bff';
  const bob = Math.sin(time * 2.5 + c.id) * 0.5 + 0.5;
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3 + bob * 0.25;
  ctx.drawImage(tinted(glow), c.x - h * 2.4, c.y - h * 2.4, h * 4.8, h * 4.8); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = PAL.shadow; ctx.fillRect(c.x - h + 4, c.y - h + 5, h * 2, h * 2);
  ctx.fillStyle = power ? '#8e1f17' : '#1b4f9a'; roundRect(ctx, c.x - h, c.y - h, h * 2, h * 2, 3); ctx.fill();
  ctx.fillStyle = power ? '#d8392b' : '#2f7fe0'; roundRect(ctx, c.x - h + 2, c.y - h + 2, h * 2 - 4, h * 2 - 4, 2); ctx.fill();
  ctx.strokeStyle = PAL.line; ctx.lineWidth = 1.5; roundRect(ctx, c.x - h, c.y - h, h * 2, h * 2, 3); ctx.stroke();
  if (power) { // lightning bolt
    const k = h / 11;
    ctx.fillStyle = '#ffe14a'; ctx.strokeStyle = '#5a1a10'; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(c.x + 2 * k, c.y - 9 * k); ctx.lineTo(c.x - 5 * k, c.y + 1 * k); ctx.lineTo(c.x - 0.5 * k, c.y + 1 * k);
    ctx.lineTo(c.x - 2.5 * k, c.y + 9 * k); ctx.lineTo(c.x + 5 * k, c.y - 1.5 * k); ctx.lineTo(c.x + 0.5 * k, c.y - 1.5 * k); ctx.closePath();
    ctx.fill(); ctx.stroke();
  } else { // straps and a star
    ctx.fillStyle = '#9cc8ff'; ctx.fillRect(c.x - h, c.y - 2, h * 2, 4); ctx.fillRect(c.x - 2, c.y - h, 4, h * 2);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#123a73'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? 3.6 : 8.5; ctx.lineTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}

// ---------- buildings ----------
// the real shadow of a 3D model, on the ground plane, in the current fill colour
function shade3d(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, ang: number, tur?: number, scale = 1) {
  const p = modelShadow(key, ang, SUN.x, SUN.y, tur, scale); if (!p) return;
  ctx.translate(x, y); ctx.fill(p); ctx.translate(-x, -y);
}
// a building keeps the look of the side that put it up, also after somebody takes it (the paint is the new owner's)
const modelOf = (b: Ent) => bldModel(b.kind, RW?.players[b.maker]?.side);
const keyOf = (b: Ent) => modelOf(b).key;
function shadowBld(ctx: CanvasRenderingContext2D, b: Ent) {
  if (!modelOf(b).ready) return;
  if (b.built && hasModel(keyOf(b))) { shade3d(ctx, keyOf(b), b.x, b.y, 0, visOf(b).tur); return; }
  const r = b.radius, hgt = b.built ? (b.kind === 'hq' ? 2.2 : b.kind === 'pad' || b.kind === 'airpad' ? 0.7 : 1.4) : 0.4;
  const ox = LIGHT.x * hgt, oy = LIGHT.y * hgt;
  if (b.kind === 'hq' || b.kind === 'outpost') { poly(ctx, b.x + ox, b.y + oy, r, 6, Math.PI / 6); ctx.fill(); }
  else if (b.kind === 'turret') { ctx.beginPath(); ctx.arc(b.x + ox, b.y + oy, r, 0, Math.PI * 2); ctx.fill(); }
  else { roundRect(ctx, b.x - r + ox, b.y - r + oy, r * 2, r * 2, 4); ctx.fill(); }
}

// a burnt-out vehicle: its own model, charred, with the turret knocked askew
function drawHulk(ctx: CanvasRenderingContext2D, kind: string, x: number, y: number, ang: number) {
  if (!hasModel(kind)) return false;
  ctx.fillStyle = PAL.shadow; shade3d(ctx, kind, x, y, ang, ang + 0.9);
  if (MODELS[kind].brk && drawBroken(ctx, kind, -1, x, y, ang, 0, { char: true }, (px, py, l) => upright(ctx, px, py, l))) { ground(ctx); return true; } // a finished android stays in pieces
  const o = { ang, tur: MODELS[kind].tur ? ang + 0.9 : undefined, char: true };
  const ok = VIEW.iso ? drawModelIso(ctx, kind, -1, x, y, o, (px, py, l) => upright(ctx, px, py, l - 2)) : drawModelTop(ctx, kind, -1, x, y, o);
  ground(ctx); return ok;
}

function drawBld(ctx: CanvasRenderingContext2D, b: Ent) {
  if (b.kind === 'bonewall') { drawBoneWall(ctx, b); return; }
  const { key, ready } = modelOf(b); if (!ready) return; // its pictures are still on their way
  const v = visOf(b);
  const p = palFor(b.owner);
  if (!b.built) {
    // construction: concrete footprint, scaffold hatching, the building rising as it completes
    const r = b.radius, k = b.prog / (BLDS[b.kind].time * 20);
    ctx.fillStyle = PAL.concreteDark; roundRect(ctx, b.x - r, b.y - r, r * 2, r * 2, 4); ctx.fill();
    ctx.save(); roundRect(ctx, b.x - r, b.y - r, r * 2, r * 2, 4); ctx.clip();
    ctx.globalAlpha = 0.35 + k * 0.5; if (!hasModel(key) || !drawModelTop(ctx, key, b.owner, b.x, b.y, { ang: 0 })) bldBody(ctx, b, p, v); ctx.globalAlpha = 1;
    ctx.strokeStyle = `rgba(232,196,64,${0.55 - k * 0.4})`; ctx.lineWidth = 3;
    for (let i = -r * 2; i < r * 2; i += 10) { ctx.beginPath(); ctx.moveTo(b.x + i, b.y - r); ctx.lineTo(b.x + i + r * 2, b.y + r); ctx.stroke(); }
    ctx.restore();
    ctx.strokeStyle = p.team; ctx.lineWidth = 2; roundRect(ctx, b.x - r, b.y - r, r * 2, r * 2, 4); ctx.stroke();
    return;
  }
  if (hasModel(key) && drawModelTop(ctx, key, b.owner, b.x, b.y, { ang: 0, tur: MODELS[key].tur ? v.tur : undefined, flash: v.flash, seed: b.id })) { /* 3D model art */ }
  else {
    bldBody(ctx, b, p, v);
    if (v.flash > 0) { ctx.globalAlpha = v.flash * 0.35; bldBody(ctx, b, WHITE, v); ctx.globalAlpha = 1; }
  }
  helmets(ctx, b);
  if (b.sellT > 0) { // being dismantled: red hatching that fills as the refund comes in
    const r = b.radius, k = 1 - b.sellT / RULES.sellTime;
    ctx.save(); roundRect(ctx, b.x - r, b.y - r, r * 2, r * 2, 4); ctx.clip();
    ctx.strokeStyle = `rgba(230,80,60,${0.35 + k * 0.4})`; ctx.lineWidth = 3;
    for (let i = -r * 2; i < r * 2; i += 9) { ctx.beginPath(); ctx.moveTo(b.x + i, b.y + r); ctx.lineTo(b.x + i + r * 2, b.y - r); ctx.stroke(); }
    ctx.restore();
  }
}

// whoever is inside a bunker: helmets and rifles at the firing slots
function helmets(ctx: CanvasRenderingContext2D, b: Ent) {
  if (!FIELD[b.kind] || !CUR_W) return;
  for (const u of CUR_W.occupants(b)) {
    const pu = palFor(u.owner);
    ctx.fillStyle = '#2a2b26'; ctx.beginPath(); ctx.arc(u.x + 0.8, u.y + 0.8, 4.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pu.team; ctx.beginPath(); ctx.arc(u.x, u.y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(u.x - 1.2, u.y - 1.2, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1b1b18'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(u.x, u.y); ctx.lineTo(u.x + u.fx * 9, u.y + u.fy * 9); ctx.stroke(); // rifle out of the slit
  }
}

function bldBody(ctx: CanvasRenderingContext2D, b: Ent, p: Pal, v: Vis) {
  const r = b.radius, x = b.x, y = b.y;
  ctx.lineJoin = 'round';
  switch (b.kind) {
    case 'hq': case 'outpost': {
      const hq = b.kind === 'hq';
      // walls
      ctx.fillStyle = p.concreteDark; poly(ctx, x, y, r, 6, Math.PI / 6); ctx.fill(); mat(ctx, 'concrete', p);
      ctx.strokeStyle = p.line; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = p.concrete; poly(ctx, x - 1, y - 1, r * 0.9, 6, Math.PI / 6); ctx.fill(); mat(ctx, 'concrete', p);
      if (!hq) { // sandbags round the outpost
        ctx.fillStyle = '#b49a68'; ctx.strokeStyle = '#6d5a38'; ctx.lineWidth = 1;
        for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95, 4, 2.6, a + Math.PI / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      }
      // roof
      ctx.fillStyle = p.roof; poly(ctx, x, y, r * 0.7, 6, Math.PI / 6); ctx.fill(); mat(ctx, 'armour', p);
      ctx.fillStyle = p.roofLight; poly(ctx, x - 2, y - 2, r * 0.55, 6, Math.PI / 6); ctx.fill(); mat(ctx, 'armour', p, 0.6);
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; poly(ctx, x, y, r * 0.7, 6, Math.PI / 6); ctx.stroke();
      // team trim: roof panels on alternate faces
      ctx.fillStyle = p.team;
      for (let i = 0; i < 6; i += 2) { const a = Math.PI / 6 + (i + 0.5) * (Math.PI / 3); ctx.save(); ctx.translate(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62); ctx.rotate(a + Math.PI / 2); ctx.fillRect(-r * 0.22, -2.5, r * 0.44, 5); ctx.restore(); }
      // command tower + glass
      ctx.fillStyle = p.dark; ctx.beginPath(); ctx.arc(x, y, r * 0.26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.glass; ctx.beginPath(); ctx.arc(x, y, r * 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(150,200,230,0.5)'; ctx.beginPath(); ctx.arc(x - r * 0.06, y - r * 0.06, r * 0.07, 0, Math.PI * 2); ctx.fill();
      if (hq) { // turning radar dish
        const a = time * 1.2;
        const rx = x + r * 0.42, ry = y - r * 0.32;
        ctx.fillStyle = p.metal; ctx.beginPath(); ctx.arc(rx, ry, 4, 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.translate(rx, ry); ctx.rotate(a);
        ctx.strokeStyle = '#d8dccf'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(-2, 0, 9, -1.1, 1.1); ctx.stroke(); ctx.restore();
        // landing marker
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x - r * 0.4, y + r * 0.35, 7, 0, Math.PI * 2); ctx.stroke();
      }
      // defence gun on the wall, aims at what it shoots
      gun(ctx, x - r * 0.48, y - r * 0.3, hq ? 7 : 6, v.tur, v.recoil, p, 1, true);
      break;
    }
    case 'turret': {
      ctx.fillStyle = p.concreteDark; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); mat(ctx, 'concrete', p);
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = p.concrete; ctx.beginPath(); ctx.arc(x - 1, y - 1, r * 0.82, 0, Math.PI * 2); ctx.fill(); mat(ctx, 'concrete', p);
      ctx.strokeStyle = p.team; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x - 1, y - 1, r * 0.82, 0, Math.PI * 2); ctx.stroke(); // painted rim
      gun(ctx, x, y, r * 0.55, v.tur, v.recoil, p, 2, true);
      break;
    }
    case 'bunker': {
      // log walls round a square pit, a plank roof with firing slits, sandbags on the corners, helmets of whoever is inside
      const t = r * 0.3;
      ctx.fillStyle = '#4a3220'; roundRect(ctx, x - r, y - r, r * 2, r * 2, 5); ctx.fill();
      ctx.strokeStyle = '#24170c'; ctx.lineWidth = 2; ctx.stroke();
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) { // logs, end to end along each wall
        for (let j = 0; j < 3; j++) {
          const k = -r + t + (j * (2 * r - 2 * t)) / 3, len = (2 * r - 2 * t) / 3 - 1;
          ctx.fillStyle = j % 2 ? '#8d6238' : '#9c6d3f'; ctx.strokeStyle = '#3a2614';
          if (i === 0) { ctx.fillRect(x + k, y - r + 1, len, t - 1); ctx.strokeRect(x + k, y - r + 1, len, t - 1); }
          if (i === 1) { ctx.fillRect(x + k, y + r - t, len, t - 1); ctx.strokeRect(x + k, y + r - t, len, t - 1); }
          if (i === 2) { ctx.fillRect(x - r + 1, y + k, t - 1, len); ctx.strokeRect(x - r + 1, y + k, t - 1, len); }
          if (i === 3) { ctx.fillRect(x + r - t, y + k, t - 1, len); ctx.strokeRect(x + r - t, y + k, t - 1, len); }
        }
      }
      ctx.fillStyle = '#1e160e'; ctx.fillRect(x - r + t, y - r + t, 2 * (r - t), 2 * (r - t)); // the dark slit all round
      const ri = r - t - 3; // plank roof, a little smaller than the pit
      ctx.fillStyle = '#7b5a36'; ctx.fillRect(x - ri, y - ri, ri * 2, ri * 2);
      ctx.strokeStyle = '#4a331c'; ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) { const px = x - ri + (i * ri * 2) / 4; ctx.beginPath(); ctx.moveTo(px, y - ri); ctx.lineTo(px, y + ri); ctx.stroke(); }
      ctx.fillStyle = p.team; ctx.fillRect(x - ri, y - 2, ri * 2, 4); // team stripe across the roof
      ctx.fillStyle = '#b49a68'; ctx.strokeStyle = '#6d5a38';
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.beginPath(); ctx.ellipse(x + sx * (r - 2), y + sy * (r - 2), 4.5, 3.2, sx * sy * 0.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      break;
    }
    case 'trench': { // a dug-out slot with an earth bank round it and a team flag
      ctx.fillStyle = '#8a7350'; roundRect(ctx, x - r, y - r * 0.6, r * 2, r * 1.2, 9); ctx.fill(); ctx.strokeStyle = '#5a4930'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#2b2116'; roundRect(ctx, x - r * 0.78, y - r * 0.24, r * 1.56, r * 0.48, 5); ctx.fill();
      ctx.fillStyle = p.team; ctx.fillRect(x + r * 0.7, y - r * 0.5, 7, 5);
      break;
    }
    case 'super': // drawn from its model; this is only for when no art loads
    case 'gen': {
      // power generator: slab, round turbine hall with a team band, a glowing core that pulses, two stacks, cable drums
      slab(ctx, x, y, r, p);
      const glow = 0.55 + 0.45 * Math.sin(time * 4 + b.id);
      ctx.fillStyle = p.roof; ctx.beginPath(); ctx.arc(x - r * 0.12, y + r * 0.05, r * 0.62, 0, Math.PI * 2); ctx.fill(); mat(ctx, 'metal', p);
      ctx.strokeStyle = p.team; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(x - r * 0.12, y + r * 0.05, r * 0.52, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x - r * 0.12, y + r * 0.05, r * 0.62, 0, Math.PI * 2); ctx.stroke();
      genCore(ctx, x - r * 0.12, y + r * 0.05, r * 0.3, glow);
      for (const [sx, sy] of [[0.62, -0.62], [0.62, -0.18]]) { // exhaust stacks
        ctx.fillStyle = p.metal; ctx.beginPath(); ctx.arc(x + sx * r, y + sy * r, r * 0.17, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1d1e1b'; ctx.beginPath(); ctx.arc(x + sx * r, y + sy * r, r * 0.1, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#e8c440'; ctx.fillRect(x + r * 0.45, y + r * 0.45, r * 0.4, r * 0.4); // warning plate
      ctx.fillStyle = '#2a2a26'; ctx.beginPath(); ctx.moveTo(x + r * 0.65, y + r * 0.5); ctx.lineTo(x + r * 0.55, y + r * 0.68); ctx.lineTo(x + r * 0.67, y + r * 0.66); ctx.lineTo(x + r * 0.6, y + r * 0.82); ctx.lineTo(x + r * 0.76, y + r * 0.6); ctx.lineTo(x + r * 0.65, y + r * 0.62); ctx.closePath(); ctx.fill();
      break;
    }
    case 'pad': {
      slab(ctx, x, y, r * 1.05, p);
      const s = r * 0.42;
      for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1]]) {
        const bx = x + cx * s * 1.05, by = y + cy * s * 1.05;
        ctx.fillStyle = p.roof; ctx.beginPath(); ctx.rect(bx - s * 0.9, by - s * 0.9, s * 1.8, s * 1.8); ctx.fill(); mat(ctx, 'metal', p);
        ctx.fillStyle = p.team; ctx.fillRect(bx - s * 0.7, by - s * 0.7, s * 1.4, s * 0.5);
        ctx.strokeStyle = p.line; ctx.lineWidth = 1; ctx.strokeRect(bx - s * 0.9, by - s * 0.9, s * 1.8, s * 1.8);
      }
      ctx.strokeStyle = '#e8c440'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + s * 0.4, y + s * 1.6); ctx.lineTo(x + s * 1.6, y + s * 0.4); ctx.stroke(); // crane arm
      break;
    }
    case 'barracks': case 'garage': case 'airpad': {
      if (b.kind === 'airpad') {
        slab(ctx, x, y, r, p);
        ctx.strokeStyle = p.team; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r * 0.62, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(x - r * 0.3, y); ctx.lineTo(x + r * 0.3, y); ctx.moveTo(x, y - r * 0.3); ctx.lineTo(x, y + r * 0.3); ctx.stroke();
        ctx.fillStyle = p.hull; ctx.fillRect(x + r * 0.55, y - r * 0.95, r * 0.4, r * 0.4); // control hut
        ctx.fillStyle = p.glass; ctx.fillRect(x + r * 0.6, y - r * 0.9, r * 0.3, r * 0.12);
        ctx.fillStyle = '#c9c4b0'; for (const k of [0, 1]) { ctx.beginPath(); ctx.arc(x - r * 0.75 + k * r * 0.3, y + r * 0.78, r * 0.13, 0, Math.PI * 2); ctx.fill(); }
        break;
      }
      // block building: wall, roof with light edge, team stripe, vents
      ctx.fillStyle = p.concreteDark; roundRect(ctx, x - r, y - r, r * 2, r * 2, 4); ctx.fill(); mat(ctx, 'concrete', p);
      ctx.strokeStyle = p.line; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = p.roof; roundRect(ctx, x - r + 3, y - r + 3, r * 2 - 6, r * 2 - 6, 3); ctx.fill(); mat(ctx, b.kind === 'barracks' ? 'metal' : 'armour', p);
      ctx.fillStyle = p.roofLight; ctx.fillRect(x - r + 3, y - r + 3, r * 2 - 6, 3); ctx.fillRect(x - r + 3, y - r + 3, 3, r * 2 - 6);
      if (b.kind === 'barracks') {
        ctx.fillStyle = p.dark; ctx.fillRect(x - 1, y - r + 4, 2, r * 2 - 8); // roof ridge
        ctx.fillStyle = p.team; ctx.fillRect(x - r + 4, y - r * 0.15, r * 2 - 8, r * 0.3);
        ctx.fillStyle = p.metal; for (const [vx, vy] of [[-0.5, -0.55], [0.5, -0.55], [-0.5, 0.55]]) ctx.fillRect(x + vx * r - 3, y + vy * r - 3, 6, 6);
        ctx.fillStyle = '#2a2a26'; ctx.fillRect(x + r * 0.3, y + r - 4, r * 0.5, 4); // door
      } else {
        ctx.fillStyle = p.team; ctx.fillRect(x - r + 4, y - r + 4, r * 0.55, r * 2 - 8);
        ctx.fillStyle = '#3a3b36'; ctx.fillRect(x - r * 0.1, y + r * 0.25, r * 0.95, r * 0.7); // roll-up door
        ctx.strokeStyle = '#5c5d55'; ctx.lineWidth = 1; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x - r * 0.1, y + r * 0.35 + i * r * 0.15); ctx.lineTo(x + r * 0.85, y + r * 0.35 + i * r * 0.15); ctx.stroke(); }
        ctx.fillStyle = p.metal; ctx.fillRect(x + r * 0.2, y - r * 0.7, 6, 6); ctx.fillRect(x + r * 0.55, y - r * 0.7, 6, 6);
        ctx.strokeStyle = '#e8c440'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x + r * 0.1, y - r * 0.2); ctx.lineTo(x + r * 0.9, y - r * 0.2); ctx.stroke(); // gantry
      }
      break;
    }
  }
}
// the power generator's core: a hot yellow-white disc with a soft halo and a few crackling arcs (k = 0..1 pulse)
function genCore(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.6);
  g.addColorStop(0, '#fffbe0'); g.addColorStop(0.35, `rgba(255,225,74,${0.75 + 0.25 * k})`); g.addColorStop(1, 'rgba(255,200,40,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff6c8'; ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(190,230,255,${0.4 + 0.6 * k})`; ctx.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) {
    const a = time * 2.3 + i * 2.1; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5);
    ctx.lineTo(x + Math.cos(a + 0.35) * r * 0.95, y + Math.sin(a + 0.35) * r * 0.95); ctx.lineTo(x + Math.cos(a + 0.1) * r * 1.3, y + Math.sin(a + 0.1) * r * 1.3); ctx.stroke();
  }
}
function slab(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, p: Pal) {
  ctx.fillStyle = p.concreteDark; roundRect(ctx, x - r, y - r, r * 2, r * 2, 3); ctx.fill(); mat(ctx, 'concrete', p);
  ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = p.concrete; roundRect(ctx, x - r + 2, y - r + 2, r * 2 - 4, r * 2 - 4, 2); ctx.fill(); mat(ctx, 'concrete', p);
  ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y - r + 2); ctx.lineTo(x, y + r - 2); ctx.moveTo(x - r + 2, y); ctx.lineTo(x + r - 2, y); ctx.stroke();
}
// a turning gun: round housing, barrel(s), team cap
function gun(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, ang: number, recoil: number, p: Pal, barrels: number, dome = false) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const back = recoil * s * 0.35;
  ctx.fillStyle = p.metal;
  for (let i = 0; i < barrels; i++) { const off = barrels > 1 ? (i - 0.5) * s * 0.42 : 0; ctx.fillRect(s * 0.3 - back, off - s * 0.11, s * 1.5, s * 0.22); }
  if (!dome) { // units keep their flat housing with a team cap
    ctx.fillStyle = p.hull; ctx.beginPath(); ctx.arc(0, 0, s * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = p.line; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = p.team; ctx.beginPath(); ctx.arc(-s * 0.1, 0, s * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore(); return;
  }
  ctx.restore();
  // housing: a hemispheric dome in the side's colour, lit from the sun side
  const R = s * 0.62, lx = -LIGHT.x / Math.hypot(LIGHT.x, LIGHT.y), ly = -LIGHT.y / Math.hypot(LIGHT.x, LIGHT.y);
  ctx.fillStyle = domeGrad(ctx, x, y, R, lx, ly, p); ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = p.line; ctx.lineWidth = 1.2; ctx.stroke();
}

function domeGrad(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, lx: number, ly: number, p: Pal) {
  if (p === WHITE) return '#fff';
  const g = ctx.createRadialGradient(x + lx * R * 0.45, y + ly * R * 0.45, R * 0.05, x + lx * R * 0.2, y + ly * R * 0.2, R * 1.15);
  g.addColorStop(0, '#f4f1e6'); g.addColorStop(0.18, p.roofLight); g.addColorStop(0.6, p.roof); g.addColorStop(1, shade(p.roof, 0.55));
  return g;
}
// iso dome: stacked rings shrinking like a hemisphere, each shaded toward the sun; barrels pass behind or in front
function isoDome(ctx: CanvasRenderingContext2D, x: number, y: number, H: number, R: number, ang: number, recoil: number, s: number, barrels: number, p: Pal) {
  const lx = -SUN.x / Math.hypot(SUN.x, SUN.y), ly = -SUN.y / Math.hypot(SUN.x, SUN.y);
  const bz = H + R * 0.35, len = s * 1.5, back = recoil * s * 0.35;
  const drawBarrels = () => {
    ground(ctx, bz); ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = p.metal;
    for (let i = 0; i < barrels; i++) { const off = barrels > 1 ? (i - 0.5) * s * 0.42 : 0; ctx.fillRect(R * 0.5 - back, off - s * 0.11, len + R * 0.3, s * 0.22); }
    ctx.restore();
  };
  const tipFront = depth(x + Math.cos(ang) * len, y + Math.sin(ang) * len) > depth(x, y);
  if (!tipFront) drawBarrels();
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const z = (R * i) / n, r = Math.sqrt(Math.max(0, R * R - z * z)) || 0.6;
    ground(ctx, H + z);
    ctx.fillStyle = domeGrad(ctx, x - lx * R * 0.1, y - ly * R * 0.1, R, lx, ly, p);
    if (i === 0) { ctx.fillStyle = shade(p.roof, 0.5); } // the rim, darkest
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  if (tipFront) drawBarrels();
  ground(ctx);
}
// ---------- units ----------
function height(u: Ent) { const c = UNITS[u.kind].cls; return c === 'air' ? 3.2 : c === 'inf' ? 0.35 : BIG_HULL.has(u.kind) ? 1.1 : 0.7; }

function shadowUnit(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  if (u.broken) return; // pieces lie flat
  const h = height(u), r = u.radius, ang = Math.atan2(u.fy, u.fx);
  if (hasModel(u.kind) && UNITS[u.kind].cls !== 'inf') { shade3d(ctx, skinOf(u.kind), x + (UNITS[u.kind].cls === 'air' ? LIGHT.x * h : 0), y + (UNITS[u.kind].cls === 'air' ? LIGHT.y * h : 0), ang, visOf(u).tur); return; }
  const ox = LIGHT.x * h, oy = LIGHT.y * h;
  ctx.save(); ctx.translate(x + ox, y + oy); ctx.rotate(ang);
  const c = UNITS[u.kind].cls;
  if (c === 'inf') { for (const [dx, dy] of squad(u)) { ctx.beginPath(); ctx.arc(dx, dy, r * 0.3, 0, Math.PI * 2); ctx.fill(); } }
  else if (c === 'air') { ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 1.05, r * 0.35, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 0.4; ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
  else { roundRect(ctx, -r * 1.02, -r * 0.82, r * 2.04, r * 1.64, r * 0.25); ctx.fill(); }
  ctx.restore();
}

function squad(u: Ent): number[][] {
  return places(u.kind).slice(0, Math.max(1, u.men));
}
// where each soldier of a full squad stands, in world px (forward, right); the first one is the last to fall
const PLACES: Record<number, number[][]> = {
  1: [[0, 0]], 2: [[0.35, -0.45], [-0.35, 0.45]], 3: [[0.5, 0], [-0.4, -0.6], [-0.4, 0.6]],
  4: [[0.6, 0], [-0.1, -0.7], [-0.1, 0.7], [-0.8, 0]], 6: [[0.6, -0.4], [0.6, 0.4], [-0.1, -0.95], [-0.1, 0.95], [-0.8, -0.4], [-0.8, 0.4]],
};
function places(kind: string) { const d = UNITS[kind], r = d.radius; return (PLACES[d.men || 1] || PLACES[3]).map(([x, y]) => [x * r, y * r]); }
// a weapon team: the first soldier carries the weapon, the rest are its crew
const crewOf = (kind: string, i: number) => (i > 0 && MODELS[kind + '_crew'] ? kind + '_crew' : kind);

// ---------- fallen soldiers ----------
// Squads lose soldiers one at a time (sim: Ent.men). Each one that falls topples over where he stood and fades out;
// when a whole squad (or a lone engineer or sniper) is killed, the last of them fall the same way.
interface Fallen { x: number; y: number; ang: number; kind: string; owner: number; side: number; t: number }
const FALL_T = 0.45, LIE_T = 3.5;
let fallen: Fallen[] = [];
const lastInf = new Map<number, { x: number; y: number; ang: number; men: number; kind: string; owner: number; frame: number }>();
function noteFallen(g: Game, units: Ent[], pos: Map<number, { x: number; y: number }>) {
  const drop = (id: number, x: number, y: number, ang: number, kind: string, owner: number, from: number, to: number) => {
    const c = Math.cos(ang), s = Math.sin(ang), all = places(kind);
    for (let i = to; i < from && i < all.length; i++) {
      const [dx, dy] = all[i], fx = x + dx * c - dy * s, fy = y + dx * s + dy * c;
      fallen.push({ x: fx, y: fy, ang, kind: crewOf(kind, i), owner, side: (id + i) % 2 ? 1 : -1, t: 0 });
    }
    if (fallen.length > 60) fallen.splice(0, fallen.length - 60);
  };
  for (const u of units) {
    if (UNITS[u.kind].cls !== 'inf' || !hasModel(u.kind)) continue;
    if (u.broken) { lastInf.delete(u.id); continue; } // nobody left standing to fall over
    const p = pos.get(u.id)!, ang = Math.atan2(u.fy, u.fx), was = lastInf.get(u.id);
    if (was && was.kind === u.kind && u.men < was.men && u.hp > 0) drop(u.id, p.x, p.y, ang, u.kind, u.owner, was.men, u.men);
    lastInf.set(u.id, { x: p.x, y: p.y, ang, men: u.men, kind: u.kind, owner: u.owner, frame });
  }
  for (const [id, l] of lastInf) {
    if (l.frame === frame) continue;
    if (killedIds.has(id) && frame - l.frame < 3) drop(id, l.x, l.y, l.ang, l.kind, l.owner, l.men, 0); // killed while on screen
    killedIds.delete(id);
    lastInf.delete(id);
  }
}
function stepFallen(dt: number) {
  for (const f of fallen) { const was = f.t; f.t += dt; if (was < FALL_T && f.t >= FALL_T) fallDust(f.x + Math.sin(f.ang) * f.side * 8, f.y - Math.cos(f.ang) * f.side * 8); }
  fallen = fallen.filter(f => f.t < FALL_T + LIE_T);
}
const fallK = (f: Fallen) => Math.min(1, f.t / FALL_T), fallA = (f: Fallen) => Math.min(1, (FALL_T + LIE_T - f.t) / 1.2);
function drawFallenAllTop(ctx: CanvasRenderingContext2D) { for (const f of fallen) drawFallenTop(ctx, f.kind, f.owner, f.x, f.y, f.ang, fallK(f), f.side, fallA(f)); }

let RW: World | null = null, RME = 0; // the world being drawn and who is looking (camouflage, disguises, traps)
// a camouflaged sniper of yours is drawn faded with a small leaf over it (enemies far off don't see it at all)
// (so are units under Fade, and Mirage's copies: the enemy sees those as solid as the real ones)
function camoFaded(u: Ent) { return !!RW && (u.kind === 'sniper' && RW.camoActive(u) || ((u.fadeT > 0 || u.decoy) && RW.isAlly(RME, u.owner))); }
function leaf(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-0.6);
  ctx.fillStyle = '#5fcf6a'; ctx.strokeStyle = '#1d3a1f'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-6, 0); ctx.quadraticCurveTo(0, -6, 6, 0); ctx.quadraticCurveTo(0, 6, -6, 0); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(5, 0); ctx.stroke();
  ctx.restore();
}
// Enemy Saboteurs in disguise are drawn as a full squad of the viewer's own infantry, everywhere: map, bars, minimap.
function asSeen(g: Game, e: Ent): Ent {
  if (!g.fooledBy(e)) return e;
  const kind = startInf(g.pl.side), d = UNITS[kind];
  return { ...e, kind, owner: g.me, men: d.men || 1, hp: d.hp, maxHp: d.hp, vet: 0, buffT: 0, radius: d.radius };
}
// a small mask over your own Saboteurs while the enemy is taken in
function mask(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = '#f2e6c8'; ctx.strokeStyle = '#2a2118'; ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.moveTo(x - 7, y - 4); ctx.quadraticCurveTo(x, y - 7, x + 7, y - 4); ctx.quadraticCurveTo(x + 7, y + 4, x, y + 8); ctx.quadraticCurveTo(x - 7, y + 4, x - 7, y - 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#2a2118'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + s * 3, y - 0.5, 1.9, 1.2, s * 0.25, 0, Math.PI * 2); ctx.fill(); }
}
// a Mole underground: a ridge of loose earth with the machine faintly under it
function mound(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  ground(ctx); const a = Math.atan2(u.fy, u.fx), r = u.radius;
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  for (let i = 0; i < 6; i++) { // the trail closing behind it, then the hump
    const k = i / 5, w = r * (0.4 + k * 0.6), px = -r * 2 + k * r * 2, j = Math.sin(u.id + i * 2.3) * 2.5;
    ctx.fillStyle = 'rgba(70,52,32,0.55)'; ctx.beginPath(); ctx.ellipse(px + 2, j + 3, w, w * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = i % 2 ? '#a08258' : '#8c7048'; ctx.beginPath(); ctx.ellipse(px, j, w * 0.92, w * 0.54, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = 'rgba(235,210,165,0.5)'; ctx.beginPath(); ctx.ellipse(-r * 0.1, -r * 0.12, r * 0.6, r * 0.25, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a452b'; for (let i = 0; i < 7; i++) { const q = i * 2.4 + u.id; ctx.beginPath(); ctx.arc(Math.cos(q) * r * 0.9, Math.sin(q) * r * 0.55, 1.4 + (i % 3) * 0.7, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}
function drawTrap(ctx: CanvasRenderingContext2D, t: Trap, ours: boolean) {
  const col = ours ? PCOL[t.owner] : '#ff5a4a', k = 0.5 + 0.5 * Math.sin(time * 3 + t.id);
  ground(ctx);
  if (t.mast) { // wired to a mast: a dashed ring round its foot
    ctx.strokeStyle = hexA(col, 0.55 + k * 0.35); ctx.lineWidth = 2.5; ctx.setLineDash([5, 6]); ctx.beginPath(); ctx.arc(t.x, t.y, 27, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    t = { ...t, x: t.x + 20, y: t.y + 20 };
  } else { ctx.fillStyle = hexA(col, 0.12 + k * 0.1); ctx.beginPath(); ctx.arc(t.x, t.y, 17, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = hexA(col, 0.5 + k * 0.4); ctx.lineWidth = 1.6; ctx.stroke(); }
  if (hasModel('trap')) {
    ctx.fillStyle = PAL.shadow; shade3d(ctx, 'trap', t.x, t.y, 0);
    if (VIEW.iso) { drawModelIso(ctx, 'trap', t.owner, t.x, t.y, { ang: 0 }, (px, py, l) => upright(ctx, px, py, l)); ground(ctx); } else drawModelTop(ctx, 'trap', t.owner, t.x, t.y, { ang: 0 });
  } else { ctx.fillStyle = '#4a4034'; ctx.beginPath(); ctx.arc(t.x, t.y, 7, 0, Math.PI * 2); ctx.fill(); }
}
// a destroyed Hauler burning down to its blast: how far it reaches and how long is left
function drawFuse(ctx: CanvasRenderingContext2D, f: Fuse, tick: number) {
  const left = Math.max(0, f.at - tick), k = 1 - left / BOMB.hauler.fuse, on = 0.5 + 0.5 * Math.sin(time * (8 + k * 22)), R = BOMB.hauler.r;
  ctx.fillStyle = `rgba(255,60,30,${(0.08 + on * 0.14).toFixed(3)})`; ctx.beginPath(); ctx.arc(f.x, f.y, R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(255,90,60,${(0.6 + on * 0.4).toFixed(3)})`; ctx.lineWidth = 3; ctx.stroke();
  ctx.lineWidth = 5; ctx.strokeStyle = '#ffd34a'; ctx.beginPath(); ctx.arc(f.x, f.y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - k)); ctx.stroke();
  upright(ctx, f.x, f.y, 40); pill(ctx, f.x, f.y, `Blows up in ${Math.ceil(left / 20)}s`, '#ffb46b'); ground(ctx);
}
function drawUnit(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  if (RW?.underground(u)) { mound(ctx, u, x, y); ctx.globalAlpha = 0.3; drawUnit0(ctx, u, x, y); ctx.globalAlpha = 1; return; }
  if (u.kind === 'carrier') { drawUnit0(ctx, u, x, y); drawHive(ctx, u, x, y); return; }
  if (camoFaded(u)) { ctx.globalAlpha = 0.45; drawUnit0(ctx, u, x, y); ctx.globalAlpha = 1; if (!u.decoy && !u.fadeT) leaf(ctx, x, y - u.radius - 10); return; }
  const warp = visOf(u).warp; // still forming in the light
  if (warp > 0) { const a = ctx.globalAlpha; ctx.globalAlpha = a * warpSolid(warp); drawUnit0(ctx, u, x, y); ctx.globalAlpha = a; return; }
  drawUnit0(ctx, u, x, y);
}
function drawUnit0(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  const v = visOf(u); const p = palFor(u.owner);
  const ang = Math.atan2(u.fy, u.fx);
  if (hasModel(u.kind) && drawUnitModel(ctx, u, x, y, v, ang)) return;
  unitBody(ctx, u, x, y, ang, v, p);
  if (v.flash > 0) { const a = ctx.globalAlpha; ctx.globalAlpha = a * v.flash * 0.45; unitBody(ctx, u, x, y, ang, v, WHITE); ctx.globalAlpha = a; }
}

// The carrier's drone hive (positions and behaviour in vfx hiveStep): small delta-wing drones with a team light
// and a blue engine glow, a shadow on the ground in the 3D view. Drawn in screen space, then the transform is put back.
let frameDt = 0;
function drawHive(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  const lift = VIEW.iso ? unitH(u) : 0;
  const h = hiveStep(u, x, y, lift, frameDt, time), z = RS.z, col = PCOL[u.owner] || '#ddd', G = glowImg();
  const before = ctx.getTransform();
  ctx.setTransform(RS.dpr, 0, 0, RS.dpr, 0, 0);
  for (const q of h.d) {
    const S = SCR(q.x, q.y, q.l), Pv = SCR(q.px, q.py, q.l);
    let a = Math.atan2(S.y - Pv.y, S.x - Pv.x); if (Math.hypot(S.y - Pv.y, S.x - Pv.x) < 0.05) a = 0;
    if (VIEW.iso) { const g = SCR(q.x, q.y, 0); ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(g.x, g.y, 5 * z, 2.5 * z, 0, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(S.x + 7 * z, S.y + 12 * z, 4 * z, 3 * z, 0, 0, Math.PI * 2); ctx.fill(); }
    const L = 10 * z;
    ctx.save(); ctx.translate(S.x, S.y); ctx.rotate(a);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8; ctx.drawImage(G, -L * 1.4, -L * 0.6, L * 1.2, L * 1.2); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = '#2f322e'; ctx.beginPath(); ctx.moveTo(L, 0); ctx.lineTo(-L * 0.7, -L * 0.75); ctx.lineTo(-L * 0.35, 0); ctx.lineTo(-L * 0.7, L * 0.75); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(230,230,220,0.7)'; ctx.lineWidth = Math.max(0.8, z * 0.8); ctx.stroke();
    ctx.fillStyle = q.mode === 'fix' ? '#7dffb0' : col; ctx.beginPath(); ctx.arc(L * 0.1, 0, 2.2 * z, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (q.mode === 'fix') { ctx.strokeStyle = 'rgba(160,240,255,0.8)'; ctx.lineWidth = 1.2 * z; ctx.beginPath(); ctx.moveTo(S.x, S.y); ctx.lineTo(S.x + (Math.random() - 0.5) * 3 * z, S.y + 7 * z); ctx.stroke(); } // welding arc down to the hull
  }
  ctx.setTransform(before);
}

// where each drone of a swarm is right now (drawing only: the simulation has one unit)
function swarm(u: Ent, x: number, y: number, ang: number) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return squad(u).map(([dx, dy], i) => {
    const t = time * 1.7 + u.id + i * 2.1, fx = dx * 1.15 + Math.sin(t) * 3, fy = dy * 1.15 + Math.cos(t * 0.8) * 3;
    return { x: x + fx * c - fy * s, y: y + fx * s + fy * c, h: Math.sin(t * 1.3) * 5 };
  });
}

// which step of its falling to pieces and coming back an android is at: down in a third of a second, twitching on the
// ground, then together over the last 2.4 seconds of its time (or at once, when a Mender does it)
const TOP = BREAK_STEPS - 0.01, TOGETHER = 48;
function brokenStep(u: Ent, v: Vis) {
  if (!u.broken) { v.rise = Math.min(1, (v.rise ?? 1) + frameDt * 2); return (v.rise) * TOP; }
  v.fell = (v.fell ?? 9) + frameDt; v.rise = 1;
  if (v.fell < 0.35) return (1 - v.fell / 0.35) * TOP;
  if (u.broken < TOGETHER) return (1 - u.broken / TOGETHER) * TOP;
  return Math.sin(time * 1.3 + u.id) > 0.93 ? 1 : 0;
}

// 3D model art: one sprite per vehicle (turret aims on its own), one small soldier per squad member
function drawUnitModel(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number, v: Vis, ang: number) {
  const cls = UNITS[u.kind].cls, c = Math.cos(ang), s = Math.sin(ang);
  if (u.broken || (v.rise ?? 1) < 1) { // an android in pieces, or pulling itself together
    const step = v.step = brokenStep(u, v), men = squad(u).map(([dx, dy], i) => ({ x: x + dx * c - dy * s, y: y + dx * s + dy * c, i }));
    if (VIEW.iso) men.sort((a, b) => depth(a.x, a.y) - depth(b.x, b.y));
    let ok = true;
    for (const m of men) ok = drawBroken(ctx, u.kind, u.owner, m.x, m.y, ang + m.i * 2.1 * (1 - step / (BREAK_STEPS - 1)), step, { flash: v.flash }, (px, py, l) => upright(ctx, px, py, l)) && ok;
    if (VIEW.iso) ground(ctx);
    if (ok) return true;
  }
  if (cls === 'inf') {
    const pose = infPose(v.still < 0.2, v.track, v.recoil, v.aimT);
    let men = squad(u).map(([dx, dy], i) => ({ x: x + dx * c - dy * s, y: y + dx * s + dy * c, i }));
    if (VIEW.iso) men = men.sort((a, b) => depth(a.x, a.y) - depth(b.x, b.y));
    let ok = true;
    for (const m of men) { // members out of step so a squad doesn't march in lockstep
      const o = { ang, pose: pose < 6 ? (pose + m.i * 2) % 6 : pose, flash: v.flash, seed: u.id * 7 + m.i };
      const k = crewOf(u.kind, m.i);
      ok = (VIEW.iso ? drawModelIso(ctx, k, u.owner, m.x, m.y, o, (px, py, l) => upright(ctx, px, py, l)) : drawModelTop(ctx, k, u.owner, m.x, m.y, o)) && ok;
    }
    if (VIEW.iso) ground(ctx);
    return ok;
  }
  if (cls === 'air' && UNITS[u.kind].men) { // a swarm: every drone drawn, each bobbing in its own time
    let ok = true;
    for (const m of swarm(u, x, y, ang).sort((a, b) => (VIEW.iso ? depth(a.x, a.y) - depth(b.x, b.y) : 0))) {
      const o = { ang, flash: v.flash, lift: unitH(u) + m.h };
      ok = (VIEW.iso ? drawModelIso(ctx, u.kind, u.owner, m.x, m.y, o, (px, py, l) => upright(ctx, px, py, l)) : drawModelTop(ctx, u.kind, u.owner, m.x, m.y, o)) && ok;
    }
    if (VIEW.iso) ground(ctx);
    return ok;
  }
  const hover = UNITS[u.kind].hover ? 4 + Math.sin(time * 2.2 + u.id) * 1.5 : 0; // floats, bobbing a little
  const o = { ang, seed: u.id, tur: v.tur, flash: v.flash, lift: cls === 'air' ? unitH(u) : hover, walk: v.still < 0.2 ? v.track / 7 : undefined };
  if (!VIEW.iso) return drawModelTop(ctx, u.kind, u.owner, x, y, o);
  const ok = drawModelIso(ctx, u.kind, u.owner, x, y, o, (px, py, l) => upright(ctx, px, py, l));
  ground(ctx); return ok;
}

function unitBody(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number, ang: number, v: Vis, p: Pal) {
  const r = u.radius;
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.lineJoin = 'round';
  const turRel = v.tur - ang;
  switch (baseOf(u.kind)) {
    case 'rifle': case 'rocket': case 'engineer': case 'runner': case 'guard': case 'lance': case 'mortar': case 'sapper': case 'raider': case 'tube': case 'rigger': case 'saboteur': case 'hound': case 'trooper': case 'piercer': case 'binder': case 'picket': case 'riveter': case 'mender': case 'cipher': {
      const step = Math.sin(v.track * 0.35);
      squad(u).forEach(([dx, dy], i) => {
        const s = u.kind === 'engineer' ? r * 0.5 : r * 0.38, b = (i % 2 ? step : -step) * s * 0.18;
        ctx.save(); ctx.translate(dx + b, dy); ctx.rotate(turRel * 0.8);
        if (u.kind === 'engineer') { ctx.fillStyle = p.team; roundRect(ctx, -s * 1.35, -s * 0.6, s * 0.7, s * 1.2, 2); ctx.fill(); } // tool pack
        // weapon
        ctx.fillStyle = '#26261f';
        if (u.kind === 'rocket' || ((u.kind === 'tube' || u.kind === 'lance' || u.kind === 'mortar') && i === 0)) { ctx.fillStyle = p.dark; ctx.fillRect(-s * 0.9, s * 0.25, s * 2.3, s * 0.42); ctx.fillStyle = '#26261f'; ctx.fillRect(s * 1.25, s * 0.2, s * 0.25, s * 0.52); }
        else if (UNITS[u.kind].dmg > 0) ctx.fillRect(s * 0.1, s * 0.12, s * 1.45, s * 0.22);
        else { ctx.strokeStyle = '#d8d0b0'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(s * 0.3, s * 0.4); ctx.lineTo(s * 1.2, s * 0.6); ctx.stroke(); }
        // shoulders + body armour
        ctx.fillStyle = p === WHITE ? '#fff' : '#a3a58c'; ctx.beginPath(); ctx.ellipse(0, 0, s * 0.62, s * 0.95, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = p.line; ctx.lineWidth = 1.3; ctx.stroke();
        // helmet (team colour) with a small highlight
        ctx.fillStyle = p.team; ctx.beginPath(); ctx.arc(s * 0.05, 0, s * 0.56, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = p.line; ctx.lineWidth = 1.3; ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(-s * 0.1, -s * 0.15, s * 0.18, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
      break;
    }
    case 'sniper': { // one marksman lying prone in a leafy ghillie cloak, long rifle ahead, team-colour scarf
      const s = r * 0.62;
      ctx.save(); ctx.rotate(turRel * 0.8);
      ctx.fillStyle = '#26261f'; ctx.fillRect(s * 0.3, -s * 0.09, s * 2.2, s * 0.18); ctx.fillRect(s * 0.75, -s * 0.2, s * 0.5, s * 0.16); // rifle + scope
      const cloak = p === WHITE ? '#fff' : '#7f8c58', tuft = p === WHITE ? '#fff' : '#5e6c3c';
      ctx.fillStyle = tuft; // ragged leafy edge
      for (const [lx, ly] of [[-1.5, 0], [-1.25, -0.55], [-1.25, 0.55], [-0.7, -0.75], [-0.7, 0.75], [-0.1, -0.7], [-0.1, 0.7]]) { ctx.beginPath(); ctx.arc(lx * s, ly * s, s * 0.32, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = cloak; ctx.beginPath(); ctx.ellipse(-s * 0.55, 0, s * 1.05, s * 0.7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = p.team; ctx.fillRect(-s * 0.1, -s * 0.62, s * 0.3, s * 1.24); // scarf
      ctx.fillStyle = p.team; ctx.beginPath(); ctx.arc(s * 0.32, 0, s * 0.42, 0, Math.PI * 2); ctx.fill(); // head (team colour, like infantry helmets)
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = tuft; ctx.beginPath(); ctx.arc(s * 0.2, 0, s * 0.24, 0, Math.PI * 2); ctx.fill(); // hood over it
      ctx.restore();
      break;
    }
    case 'scout': case 'coyote': case 'rattler': case 'skiff': case 'roller': {
      ctx.fillStyle = p.tread;
      for (const [wx, wy] of [[0.55, -0.72], [0.55, 0.72], [-0.6, -0.72], [-0.6, 0.72]]) roundRect(ctx, wx * r - r * 0.28, wy * r - r * 0.17, r * 0.56, r * 0.34, 2), ctx.fill();
      ctx.fillStyle = p.hull; ctx.beginPath();
      ctx.moveTo(r * 1.05, -r * 0.35); ctx.lineTo(r * 1.05, r * 0.35); ctx.lineTo(r * 0.3, r * 0.62); ctx.lineTo(-r * 0.95, r * 0.6); ctx.lineTo(-r * 0.95, -r * 0.6); ctx.lineTo(r * 0.3, -r * 0.62); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = p.team; ctx.fillRect(r * 0.35, -r * 0.14, r * 0.7, r * 0.28); // bonnet stripe
      ctx.fillStyle = p.glass; ctx.fillRect(r * 0.05, -r * 0.48, r * 0.22, r * 0.96);
      ctx.fillStyle = p.light; ctx.fillRect(-r * 0.85, -r * 0.5, r * 0.85, r * 0.12);
      ctx.restore(); gun(ctx, x - Math.cos(ang) * r * 0.35, y - Math.sin(ang) * r * 0.35, r * 0.42, v.tur, v.recoil, p, 1); return;
    }
    case 'apc': case 'ox': case 'mule': {
      // six wheels, a long boxy hull with a rear ramp, a team stripe and a small machine-gun turret
      ctx.fillStyle = p.tread;
      for (const wx of [-0.62, 0, 0.62]) for (const s of [-1, 1]) { roundRect(ctx, wx * r - r * 0.22, s * r * 0.66 - r * 0.15, r * 0.44, r * 0.3, 2); ctx.fill(); }
      ctx.fillStyle = p.dark; roundRect(ctx, -r * 1.05, -r * 0.58, r * 2.1, r * 1.16, 4); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = p.hull; ctx.beginPath();
      ctx.moveTo(r * 1.0, -r * 0.3); ctx.lineTo(r * 1.0, r * 0.3); ctx.lineTo(r * 0.7, r * 0.5); ctx.lineTo(-r * 0.95, r * 0.5); ctx.lineTo(-r * 0.95, -r * 0.5); ctx.lineTo(r * 0.7, -r * 0.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = p.light; ctx.fillRect(-r * 1.02, -r * 0.42, r * 0.22, r * 0.84); // rear ramp
      ctx.fillStyle = p.team; ctx.fillRect(-r * 0.7, -r * 0.5, r * 1.3, r * 0.13); ctx.fillRect(-r * 0.7, r * 0.37, r * 1.3, r * 0.13);
      ctx.fillStyle = p.glass; ctx.fillRect(r * 0.72, -r * 0.3, r * 0.12, r * 0.6);
      ctx.fillStyle = p.metal; for (const hx of [-0.5, -0.1]) { ctx.beginPath(); ctx.arc(hx * r, 0, r * 0.13, 0, Math.PI * 2); ctx.fill(); } // roof hatches
      ctx.restore(); gun(ctx, x + Math.cos(ang) * r * 0.35, y + Math.sin(ang) * r * 0.35, r * 0.3, v.tur, v.recoil, p, 1); return;
    }
    case 'tank': case 'warden': case 'mantis': case 'tortoise': case 'hauler': case 'drifter': case 'aegis': case 'strider': case 'anvil': case 'relay': case 'paragon': {
      const big = BIG_HULL.has(u.kind);
      const tw = r * (big ? 0.36 : 0.4), tl = r * (big ? 1.0 : 1.05), ty = r * (big ? 0.72 : 0.62);
      // tracks with moving tread lines
      for (const s of [-1, 1]) {
        ctx.fillStyle = p.tread; roundRect(ctx, -tl, s * ty - tw / 2, tl * 2, tw, 3); ctx.fill();
        ctx.strokeStyle = '#4a4b44'; ctx.lineWidth = 1.2;
        const off = v.track % 5;
        ctx.beginPath(); for (let k = -tl + off; k < tl; k += 5) { ctx.moveTo(k, s * ty - tw / 2 + 1); ctx.lineTo(k, s * ty + tw / 2 - 1); } ctx.stroke();
      }
      // hull
      ctx.fillStyle = p.dark; roundRect(ctx, -r * 0.95, -r * 0.55, r * 1.9, r * 1.1, 4); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = p.hull; roundRect(ctx, -r * 0.85, -r * 0.47, r * 1.65, r * 0.94, 3); ctx.fill();
      ctx.fillStyle = p.light; ctx.beginPath(); ctx.moveTo(r * 0.8, -r * 0.47); ctx.lineTo(r * 0.95, -r * 0.3); ctx.lineTo(r * 0.95, r * 0.3); ctx.lineTo(r * 0.8, r * 0.47); ctx.closePath(); ctx.fill(); // front glacis
      ctx.fillStyle = p.metal; ctx.fillRect(-r * 0.82, -r * 0.3, r * 0.22, r * 0.6); // engine deck
      if (big) { // missile pods and side armour
        ctx.fillStyle = p.team; ctx.fillRect(-r * 0.7, -r * 0.47, r * 1.2, r * 0.12); ctx.fillRect(-r * 0.7, r * 0.35, r * 1.2, r * 0.12);
        for (const s of [-1, 1]) { ctx.fillStyle = p.metal; ctx.fillRect(-r * 0.45, s * r * 0.3 - r * 0.1, r * 0.4, r * 0.2); ctx.fillStyle = '#c9512a'; for (let k = 0; k < 3; k++) ctx.fillRect(-r * 0.4 + k * r * 0.12, s * r * 0.3 - r * 0.04, r * 0.06, r * 0.08); }
      }
      ctx.restore();
      // turret turns on its own
      ctx.save(); ctx.translate(x, y); ctx.rotate(v.tur);
      const back = v.recoil * r * 0.25, tr = r * (big ? 0.42 : 0.44);
      ctx.fillStyle = p.metal;
      if (big) { ctx.fillRect(r * 0.2 - back, -r * 0.2, r * 1.3, r * 0.14); ctx.fillRect(r * 0.2 - back, r * 0.06, r * 1.3, r * 0.14); }
      else { ctx.fillRect(r * 0.2 - back, -r * 0.08, r * 1.25, r * 0.16); ctx.fillRect(r * 1.3 - back, -r * 0.12, r * 0.2, r * 0.24); }
      ctx.fillStyle = p.hull; roundRect(ctx, -tr * 1.25, -tr, tr * 2.15, tr * 2, tr * 0.5); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = p.team; roundRect(ctx, -tr * 0.9, -tr * 0.55, tr * 1.2, tr * 1.1, tr * 0.3); ctx.fill();
      ctx.fillStyle = p.metal; ctx.beginPath(); ctx.arc(tr * 0.5, -tr * 0.45, tr * 0.22, 0, Math.PI * 2); ctx.fill(); // hatch
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(-tr * 1.15, -tr * 0.92, tr * 1.9, tr * 0.2);
      ctx.restore(); return;
    }
    case 'artillery': case 'comet': case 'porcupine': case 'drumfire': case 'flak': case 'needle': case 'quiver': {
      ctx.fillStyle = p.tread;
      for (const wx of [-0.62, 0, 0.62]) for (const s of [-1, 1]) { roundRect(ctx, wx * r - r * 0.2, s * r * 0.6 - r * 0.13, r * 0.4, r * 0.26, 2); ctx.fill(); }
      ctx.fillStyle = p.dark; roundRect(ctx, -r * 0.98, -r * 0.5, r * 1.96, r * 1.0, 3); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = p.hull; roundRect(ctx, -r * 0.9, -r * 0.43, r * 1.8, r * 0.86, 2); ctx.fill();
      ctx.fillStyle = p.light; roundRect(ctx, r * 0.45, -r * 0.4, r * 0.48, r * 0.8, 2); ctx.fill(); // cab
      ctx.fillStyle = p.glass; ctx.fillRect(r * 0.78, -r * 0.32, r * 0.1, r * 0.64);
      ctx.fillStyle = p.team; ctx.fillRect(-r * 0.85, -r * 0.43, r * 1.25, r * 0.12);
      ctx.restore();
      ctx.save(); ctx.translate(x - Math.cos(ang) * r * 0.3, y - Math.sin(ang) * r * 0.3); ctx.rotate(v.tur);
      const back = v.recoil * r * 0.4;
      ctx.fillStyle = p.metal; ctx.fillRect(r * 0.1 - back, -r * 0.09, r * 1.9, r * 0.18); ctx.fillRect(r * 1.85 - back, -r * 0.13, r * 0.25, r * 0.26);
      ctx.fillStyle = p.hull; roundRect(ctx, -r * 0.42, -r * 0.36, r * 0.8, r * 0.72, 3); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = p.team; ctx.fillRect(-r * 0.3, -r * 0.12, r * 0.5, r * 0.24);
      ctx.restore(); return;
    }
    case 'carrier': {
      // Flying carrier (our own design): a broad arrowhead hull with a flight deck down the middle,
      // four big ducted lift fans in the wing roots, missile cells along the leading edges.
      ctx.fillStyle = p.dark; ctx.beginPath();
      ctx.moveTo(r * 1.25, 0); ctx.lineTo(r * 0.2, -r * 0.95); ctx.lineTo(-r * 0.95, -r * 0.95); ctx.lineTo(-r * 0.7, 0); ctx.lineTo(-r * 0.95, r * 0.95); ctx.lineTo(r * 0.2, r * 0.95); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = p.hull; ctx.beginPath();
      ctx.moveTo(r * 1.1, 0); ctx.lineTo(r * 0.15, -r * 0.82); ctx.lineTo(-r * 0.82, -r * 0.82); ctx.lineTo(-r * 0.58, 0); ctx.lineTo(-r * 0.82, r * 0.82); ctx.lineTo(r * 0.15, r * 0.82); ctx.closePath(); ctx.fill();
      // flight deck with centre line
      ctx.fillStyle = '#3c3f3a'; roundRect(ctx, -r * 0.75, -r * 0.16, r * 1.65, r * 0.32, 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,200,0.7)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(-r * 0.7, 0); ctx.lineTo(r * 0.85, 0); ctx.stroke(); ctx.setLineDash([]);
      // team trim on the wing edges, command tower on one side
      ctx.fillStyle = p.team; for (const s2 of [-1, 1]) { ctx.save(); ctx.scale(1, s2); ctx.beginPath(); ctx.moveTo(r * 1.1, 0); ctx.lineTo(r * 0.15, -r * 0.82); ctx.lineTo(r * 0.02, -r * 0.82); ctx.lineTo(r * 0.92, -r * 0.05); ctx.closePath(); ctx.fill(); ctx.restore(); }
      ctx.fillStyle = p.light; roundRect(ctx, -r * 0.2, -r * 0.42, r * 0.42, r * 0.2, 2); ctx.fill();
      ctx.fillStyle = p.glass; ctx.fillRect(r * 0.12, -r * 0.4, r * 0.07, r * 0.16);
      // missile cells
      ctx.fillStyle = v.recoil > 0.2 ? '#ffb46b' : p.metal;
      for (const s2 of [-1, 1]) for (let k = 0; k < 3; k++) ctx.fillRect(r * (0.45 - k * 0.2), s2 * r * (0.3 + k * 0.17) - r * 0.05, r * 0.1, r * 0.1);
      // ducted lift fans
      const spin = time * 22 + u.id;
      for (const [fx, fy] of [[-0.5, -0.55], [-0.5, 0.55], [0.05, -0.55], [0.05, 0.55]]) {
        ctx.fillStyle = p.metal; ctx.beginPath(); ctx.arc(r * fx, r * fy, r * 0.22, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(20,20,18,0.75)'; ctx.beginPath(); ctx.arc(r * fx, r * fy, r * 0.17, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(200,200,190,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath();
        for (let k = 0; k < 3; k++) { const a = spin + (k * Math.PI * 2) / 3; ctx.moveTo(r * fx, r * fy); ctx.lineTo(r * fx + Math.cos(a) * r * 0.16, r * fy + Math.sin(a) * r * 0.16); }
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    case 'gunship': case 'hornet': case 'crow': case 'kite': {
      // tail boom + fin
      ctx.fillStyle = p.hull; ctx.fillRect(-r * 1.35, -r * 0.1, r * 1.1, r * 0.2);
      ctx.fillStyle = p.team; ctx.fillRect(-r * 1.45, -r * 0.35, r * 0.22, r * 0.7);
      // stub wings with pods
      ctx.fillStyle = p.dark; ctx.fillRect(-r * 0.15, -r * 0.85, r * 0.35, r * 1.7);
      ctx.fillStyle = p.metal; for (const s of [-1, 1]) { roundRect(ctx, -r * 0.3, s * r * 0.75 - r * 0.12, r * 0.7, r * 0.24, r * 0.1); ctx.fill(); }
      // fuselage
      ctx.fillStyle = p.hull; ctx.beginPath(); ctx.ellipse(r * 0.1, 0, r * 0.8, r * 0.36, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = p.glass; ctx.beginPath(); ctx.ellipse(r * 0.55, 0, r * 0.28, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(170,210,235,0.45)'; ctx.beginPath(); ctx.ellipse(r * 0.6, -r * 0.06, r * 0.12, r * 0.06, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = p.light; ctx.fillRect(-r * 0.4, -r * 0.28, r * 0.6, r * 0.08);
      ctx.restore();
      // rotor: translucent disc + spinning blades (not rotated with the body)
      const spin = time * 28 + u.id;
      ctx.fillStyle = 'rgba(30,30,28,0.16)'; ctx.beginPath(); ctx.arc(x, y, r * 1.25, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(30,30,28,0.65)'; ctx.lineWidth = 2;
      ctx.beginPath(); for (let k = 0; k < 4; k++) { const a = spin + (k * Math.PI) / 2; ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * 1.25); } ctx.stroke();
      ctx.fillStyle = p.metal; ctx.beginPath(); ctx.arc(x, y, r * 0.12, 0, Math.PI * 2); ctx.fill();
      return;
    }
  }
  ctx.restore();
}

// ---------- overlays ----------
function teamDisc(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number, R: number, air: boolean) {
  ctx.fillStyle = hexA(PCOL[u.owner], air ? 0.18 : 0.3); ctx.beginPath(); ctx.ellipse(x, y, R, R * 0.85, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = hexA(PCOL[u.owner], 0.75); ctx.lineWidth = 1.6; ctx.stroke();
}
function selRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string) {
  const R = r + 6;
  ctx.fillStyle = hexA(col, 0.12); ctx.beginPath(); ctx.ellipse(x, y + 2, R, R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 2;
  for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2 + Math.PI / 4; ctx.beginPath(); ctx.ellipse(x, y + 2, R, R * 0.8, 0, a - 0.45, a + 0.45); ctx.stroke(); }
}

function hpBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, e: Ent, owner: number) {
  const v = visOf(e); const f = Math.max(0, e.hp / e.maxHp), lag = Math.max(f, Math.min(1, v.hpShown / e.maxHp));
  const h = 4, x0 = x - w / 2;
  ctx.fillStyle = 'rgba(15,12,8,0.75)'; roundRect(ctx, x0 - 1.5, y - 1.5, w + 3, h + 3, 2.5); ctx.fill();
  if (lag > f) { ctx.fillStyle = 'rgba(255,240,200,0.85)'; ctx.fillRect(x0, y, w * lag, h); }
  ctx.fillStyle = f > 0.6 ? '#62d98b' : f > 0.3 ? '#f2c94c' : '#ff5a4a'; ctx.fillRect(x0, y, w * f, h);
  const full = e.type === 'unit' ? UNITS[e.kind].men || 1 : 1;
  if (full > 1) { // squads: one block per soldier; a fallen soldier's block is crossed out in dark red (it can't be healed back)
    ctx.fillStyle = 'rgba(120,20,16,0.9)'; ctx.fillRect(x0 + (w * e.men) / full, y, w * (full - e.men) / full, h);
    ctx.fillStyle = 'rgba(15,12,8,0.9)'; for (let k = 1; k < full; k++) ctx.fillRect(x0 + (w * k) / full - 0.75, y - 1, 1.5, h + 2);
  } else { // segment ticks every 100 hp (so tougher things read as tougher)
    const seg = e.maxHp > 1500 ? 500 : 100; ctx.fillStyle = 'rgba(15,12,8,0.6)';
    for (let k = seg; k < e.maxHp; k += seg) ctx.fillRect(x0 + (w * k) / e.maxHp - 0.5, y, 1, h);
  }
  if (owner >= 0) { ctx.fillStyle = PCOL[owner]; ctx.fillRect(x0 - 1.5, y - 1.5, 2.5, h + 3); }
}
// the aliens' shields: a thin bar over the health bar, a glint round the unit when a hit lands on it, the Aegis's dome
function shieldBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, f: number, owner: number) {
  const GLOW = glowOf(owner).rgb;
  const x0 = x - w / 2;
  ctx.fillStyle = 'rgba(15,12,8,0.75)'; ctx.fillRect(x0 - 1.5, y - 1, w + 3, 4.5);
  ctx.fillStyle = `rgb(${GLOW})`; ctx.fillRect(x0, y, w * Math.max(0, Math.min(1, f)), 2.5);
}
function shieldHit(ctx: CanvasRenderingContext2D, x: number, y: number, u: Ent) {
  const GLOW = glowOf(u.owner).rgb;
  const R = u.radius * 1.25, a = visOf(u).flash * 0.8, top = VIEW.iso ? R * 0.3 : 0;
  upright(ctx, x, y, UNITS[u.kind].cls === 'air' ? unitH(u) : 0);
  ctx.fillStyle = `rgba(${GLOW},${(a * 0.22).toFixed(3)})`; ctx.strokeStyle = `rgba(${GLOW},${a.toFixed(3)})`; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(x, y - top, R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}
// a building's shield: a thin shell that fades as it wears down and lights up when a hit lands on it
function shieldShell(ctx: CanvasRenderingContext2D, b: Ent) {
  const GLOW = glowOf(b.maker).rgb;
  const R = b.radius * 1.3, f = b.sh / b.shMax, hit = visOf(b).flash, thin = f < 0.3 ? 0.7 + 0.3 * Math.sin(time * 14 + b.id) : 1; // nearly gone: it flickers
  const a = Math.min(1, (0.14 + 0.3 * f + hit * 0.5) * thin);
  const shape = () => { ctx.beginPath(); if (VIEW.iso) { ctx.ellipse(b.x, b.y, R, R * 0.95, 0, Math.PI, 0); ctx.ellipse(b.x, b.y, R, R * 0.5, 0, 0, Math.PI); } else ctx.arc(b.x, b.y, R, 0, Math.PI * 2); ctx.closePath(); };
  upright(ctx, b.x, b.y, 0);
  ctx.fillStyle = `rgba(${GLOW},${(a * 0.1 + hit * 0.08).toFixed(3)})`; shape(); ctx.fill();
  ctx.strokeStyle = `rgba(${GLOW},${(a * 0.3).toFixed(3)})`; ctx.lineWidth = 5; ctx.stroke();
  ctx.strokeStyle = `rgba(${GLOW},${a.toFixed(3)})`; ctx.lineWidth = 1.5; ctx.stroke();
}
// a new unit warping in: rings open on the ground, a column of light stands over them and thins out as the unit turns solid (left: 1 to 0)
const warpSolid = (left: number) => Math.max(0, Math.min(1, (0.85 - left) / 0.4));
function warpLight(ctx: CanvasRenderingContext2D, x: number, y: number, u: Ent, left: number) {
  const { rgb: GLOW, hex } = glowOf(u.owner), k = 1 - left, R = Math.max(15, u.radius * 1.25), open = Math.min(1, k / 0.2), a = Math.min(1, left / 0.45) * open, tall = R * 3.2 + 26;
  ctx.globalCompositeOperation = 'lighter';
  ground(ctx);
  ctx.strokeStyle = `rgba(${GLOW},${a.toFixed(3)})`; ctx.lineWidth = 2.4;
  for (const r of [R * open, R * 0.62 * open]) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
  const s = R * 1.5; ctx.globalAlpha = a * 0.8; ctx.drawImage(tinted(hex), x - s, y - s, s * 2, s * 2); ctx.globalAlpha = 1;
  if (VIEW.iso) {
    upright(ctx, x, y, 0);
    const g = ctx.createLinearGradient(0, y - tall, 0, y); g.addColorStop(0, `rgba(${GLOW},0)`); g.addColorStop(1, `rgba(${GLOW},${(a * 0.24).toFixed(3)})`);
    ctx.fillStyle = g;
    for (const w of [R, R * 0.8, R * 0.6]) { ctx.beginPath(); ctx.ellipse(x, y, w, w * 0.5, 0, 0, Math.PI); ctx.lineTo(x - w, y - tall); ctx.lineTo(x + w, y - tall); ctx.closePath(); ctx.fill(); } // three widths, so its sides are soft
  }
  ctx.globalCompositeOperation = 'source-over';
}
// the Shards' shields coming back: a ring that closes as the shield fills
function shieldFill(ctx: CanvasRenderingContext2D, x: number, y: number, u: Ent) {
  const R = u.radius * 1.25, f = u.sh / UNITS[u.kind].shield!;
  upright(ctx, x, y, UNITS[u.kind].cls === 'air' ? unitH(u) : 0);
  ctx.strokeStyle = `rgba(${glowOf(u.owner).rgb},0.75)`; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(x, y - (VIEW.iso ? R * 0.3 : 0), R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f); ctx.stroke();
}
function drawDome(ctx: CanvasRenderingContext2D, x: number, y: number, u: Ent) {
  const GLOW = glowOf(u.owner).rgb;
  const d = UNITS[u.kind], R = d.dome!, k = 0.35 + 0.65 * (u.sh / d.shield!), braced = u.buffT > 0, hit = visOf(u).flash;
  const a = (0.1 + 0.05 * Math.sin(time * 2 + u.id) + hit * 0.12 + (braced ? 0.08 : 0)) * k;
  ground(ctx); // the edge on the ground: what stands inside it is covered
  ctx.strokeStyle = `rgba(${GLOW},${(0.55 * k).toFixed(3)})`; ctx.lineWidth = braced ? 4 : 2; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
  upright(ctx, x, y, 0);
  const g = ctx.createRadialGradient(x, y - (VIEW.iso ? R * 0.2 : 0), R * 0.3, x, y, R);
  g.addColorStop(0, `rgba(${GLOW},0)`); g.addColorStop(1, `rgba(${GLOW},${(a * 1.9).toFixed(3)})`);
  ctx.fillStyle = g; ctx.beginPath();
  if (VIEW.iso) { ctx.arc(x, y, R, Math.PI, 0); ctx.ellipse(x, y, R, R * 0.5, 0, 0, Math.PI); } else ctx.arc(x, y, R, 0, Math.PI * 2); // half a ball standing on the ground, seen from 30 degrees up
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = `rgba(${GLOW},${Math.min(1, a * 2.2).toFixed(3)})`; ctx.lineWidth = 1.5; ctx.beginPath(); if (VIEW.iso) ctx.arc(x, y, R, Math.PI, 0); else ctx.arc(x, y, R, 0, Math.PI * 2); ctx.stroke();
}
// rank badge under a unit: Sergeant one chevron, Major two, General a star
function rankBadge(ctx: CanvasRenderingContext2D, rank: number, x: number, y: number) {
  if (rank >= 3) { star(ctx, x + 3, y); return; }
  for (let i = 0; i < rank; i++) chevron(ctx, x + i * 8, y);
}
function star(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.6 : 6; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.fillStyle = '#ffe066'; ctx.fill();
}
function chevron(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(x - 3, y - 2); ctx.lineTo(x, y + 1); ctx.lineTo(x + 3, y - 2); ctx.stroke();
  ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 2; ctx.stroke();
}
function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, col: string) {
  ctx.font = 'bold 12px system-ui'; const tw = ctx.measureText(text).width + 10;
  ctx.fillStyle = 'rgba(15,12,8,0.7)'; roundRect(ctx, x - tw / 2, y - 9, tw, 18, 9); ctx.fill();
  ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 1);
}

function poly(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const a = rot + (i * Math.PI * 2) / n; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.closePath();
}
function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
void glowImg;

export function renderMinimap(ctx: CanvasRenderingContext2D, g: Game, W: number, H: number, dpr: number) {
  const m = g.world.map; const s = Math.min(W / m.w, H / m.h);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const B = biomeOf(m);
  ctx.fillStyle = B.mini; ctx.fillRect(0, 0, W, H);
  for (const k of ['water', 'rock', 'trees']) {
    for (const o of obstacles(m, k)) { const look = k === 'rock' ? barrierLook(m, o) : ''; ctx.fillStyle = k === 'water' ? B.water : k === 'trees' ? B.canopy : look === 'chasm' ? '#1a100a' : look === 'peak' ? '#c9cfd8' : B.miniRock; ctx.beginPath(); if (o.rect) ctx.rect(o.rect.x * s, o.rect.y * s, o.rect.w * s, o.rect.h * s); else if (o.circ) ctx.arc(o.circ.x * s, o.circ.y * s, o.circ.r * s, 0, Math.PI * 2); ctx.fill(); }
  }
  if (g.world.grid.hgt) { // Elevated: lighter the higher it is, cliffs as dark lines
    const hc = heightCache(g.world.grid);
    ctx.save(); ctx.scale(s, s);
    for (const t of hc.tops) { ctx.fillStyle = t.h % LEVEL ? 'rgba(255,236,190,0.22)' : `rgba(255,246,222,${0.16 * (t.h / LEVEL)})`; ctx.fill(t.path); }
    ctx.strokeStyle = 'rgba(20,14,8,0.75)'; ctx.lineWidth = 1.2 / s; ctx.beginPath();
    for (const w of hc.walls) if (w.h1 - w.h0 >= LEVEL / 2) { ctx.moveTo(w.x0, w.y0); ctx.lineTo(w.x1, w.y1); }
    ctx.stroke(); ctx.restore();
  }
  if (m.arena) { const a = m.arena; ctx.fillStyle = B.edge; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.arc(a.cx * s, a.cy * s, a.r * s, 0, Math.PI * 2, true); ctx.fill('evenodd'); }
  const V = visionOf(g); V.drawMini(ctx, s);
  for (const e0 of g.world.ents.values()) {
    if ((e0.type === 'unit' || e0.type === 'crate') && !V.canSee(e0)) continue;
    const e = asSeen(g, e0);
    if (e.type === 'bld' && !V.bldView(e)) continue;
    const x = e.x * s, y = e.y * s;
    if (e.type === 'tower') { ctx.fillStyle = e.owner >= 0 ? PCOL[e.owner] : '#eee'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke(); }
    else if (e.type === 'derrick') { ctx.fillStyle = e.owner >= 0 ? PCOL[e.owner] : '#f08a24'; ctx.beginPath(); ctx.moveTo(x, y - 4.5); ctx.lineTo(x + 4, y + 3); ctx.lineTo(x - 4, y + 3); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke(); }
    else if (e.type === 'crate') { ctx.fillStyle = e.kind === 'power' ? '#ff4a3a' : e.kind === 'vehicle' ? '#3d9bff' : '#ffd34a'; const k = e.kind === 'vehicle' ? 2.5 : 1.5; ctx.fillRect(x - k, y - k, k * 2, k * 2); }
    else if (e.type === 'site' && !e.taken) { ctx.strokeStyle = '#e8c440'; ctx.lineWidth = 2; ctx.strokeRect(x - 4, y - 4, 8, 8); ctx.fillStyle = 'rgba(232,196,64,0.35)'; ctx.fillRect(x - 4, y - 4, 8, 8); }
    else if (e.type === 'bld') { ctx.fillStyle = PCOL[e.owner]; const k = e.kind === 'hq' ? 5 : 3; ctx.fillRect(x - k, y - k, k * 2, k * 2); ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; ctx.strokeRect(x - k, y - k, k * 2, k * 2); }
    else if (e.type === 'unit') { ctx.fillStyle = PCOL[e.owner]; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
  }
  for (const e of g.world.ents.values()) if (e.kind === 'super') { // superweapons: a star in the owner's colour, and what is on its way
    const x = e.x * s, y = e.y * s; ctx.fillStyle = PCOL[e.owner]; ctx.strokeStyle = e.built && !e.chg ? '#ffe066' : '#000'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 2.8 : 6.5; ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  for (const q of g.world.shots) {
    const L = SUPERS[q.side].aim === 'lane' ? SUPER_FX.lane.len / 2 : 0, now = g.world.tick >= q.start && SUPERS[q.side].aim === 'steer'; ctx.strokeStyle = q.owner === g.me ? '#ffe066' : '#ff5a3c'; ctx.lineWidth = 1.5 + (Math.sin(time * 8) > 0 ? 1 : 0);
    for (const p of now ? [q] : q.pts) { ctx.beginPath(); if (L) { ctx.moveTo((p.x - q.dx * L) * s, (p.y - q.dy * L) * s); ctx.lineTo((p.x + q.dx * L) * s, (p.y + q.dy * L) * s); } else ctx.arc(p.x * s, p.y * s, Math.max(4, q.r * s), 0, Math.PI * 2); ctx.stroke(); }
  }
  for (const h of g.heard) if (h.x !== undefined) { // a teammate's message that marks a place: a pulsing ring in their colour
    const k = (performance.now() - h.t) % 900 / 900, x = h.x * s, y = h.y! * s;
    ctx.fillStyle = PCOL[h.pid]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 1 - k; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 5 + k * 13, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
  }
  const cs = [g.s2w(0, 0), g.s2w(g.view.w, 0), g.s2w(g.view.w, g.view.h), g.s2w(0, g.view.h)];
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); cs.forEach((c, i) => i ? ctx.lineTo(c.x * s, c.y * s) : ctx.moveTo(c.x * s, c.y * s)); ctx.closePath(); ctx.stroke();
}

// ======================================================================================
// Isometric mock-up (VIEW.iso). Same code-drawn art, seen from a tilted camera:
// the top-down drawings become roofs and hull tops, lifted by a height, with walls made by
// stacking the outline downwards (cheap "slice" extrusion). Sun from the back-left, so
// shadows fall to the lower right of the screen. Draw order = depth (x + y).
// ======================================================================================
let RS = { w: 0, h: 0, z: 1, dpr: 1, cx: 0, cy: 0, sx: 0, sy: 0 };
// world point + height -> screen point (CSS px), for effects drawn in screen space (vfx drawHigh)
const SCR: Scr = (x, y, l) => { const p = proj(x - RS.cx, y - RS.cy); return { x: RS.w / 2 + RS.sx + p.x * RS.z, y: RS.h / 2 + RS.sy + (p.y - (VIEW.iso ? l + zAt(x, y) : 0)) * RS.z }; };
// battle effects: real height in the 3D view; seen from straight above, height shows as a lean up the screen
const BSCR: Proj = (x, y, l) => { const q = SCR(x, y, l); if (!VIEW.iso) q.y -= l * 0.5 * RS.z; return q; };
// ---- high ground (Elevated maps, iso view): ZB = how far (screen px before zoom) the ground under the thing
// being drawn is lifted. Set it around each thing with setZ / clearZ; ground(), scr() and upright() add it.
let HG: Grid | null = null, ZB = 0, ZSET = false;
function terrainZ(x: number, y: number) { return HG ? HG.liftAt(x, y) * HL / LEVEL : 0; }
function zAt(x: number, y: number) { return ZSET ? ZB : terrainZ(x, y); }
function setZ(x: number, y: number) { if (!HG) return; ZB = terrainZ(x, y); ZSET = true; }
function clearZ(ctx: CanvasRenderingContext2D) { if (!ZSET) return; ZB = 0; ZSET = false; ground(ctx); }
let SCTX: CanvasRenderingContext2D | null = null;
let CUR_W: World | null = null; // the world being drawn (bunker helmets)
// world drawing on the ground plane, or lifted `lift` px straight up (top-down view: lift ignored)
function ground(ctx: CanvasRenderingContext2D, lift = 0) {
  ctx.setTransform(RS.dpr, 0, 0, RS.dpr, 0, 0); ctx.translate(RS.w / 2 + RS.sx, RS.h / 2 + RS.sy); ctx.scale(RS.z, RS.z);
  if (VIEW.iso) { if (lift + ZB) ctx.translate(0, -(lift + ZB)); ctx.transform(ISO_K, ISO_K * VIEW.tilt, -ISO_K, ISO_K * VIEW.tilt, 0, 0); }
  if (VIEW.rot) ctx.rotate(VIEW.rot); // must match proj() in game.ts
  ctx.translate(-RS.cx, -RS.cy);
}
// screen-upright drawing (text, bars, pips) anchored at world (x, y), lifted `lift`; call with world coords as before
function upright(ctx: CanvasRenderingContext2D, x: number, y: number, lift = 0) {
  if (!VIEW.iso && !VIEW.rot) { ground(ctx); return; }
  const p = proj(x - RS.cx, y - RS.cy), L = VIEW.iso ? lift + zAt(x, y) : 0;
  ctx.setTransform(RS.dpr, 0, 0, RS.dpr, 0, 0); ctx.translate(RS.w / 2 + RS.sx, RS.h / 2 + RS.sy); ctx.scale(RS.z, RS.z);
  ctx.translate(p.x - x, p.y - L - y);
}

const bldH = liftOf;
function unitH(u: Ent) {
  if (!VIEW.iso) return 0;
  const c = UNITS[u.kind].cls;
  return c === 'air' ? 56 + Math.sin(time * 2 + u.id) * 2 : c === 'inf' ? 6 : BIG_HULL.has(u.kind) ? 17 : u.kind === 'scout' ? 10 : 13;
}
const SUN = { x: 0.85, y: 0.2 }; // shadow offset per px of height, in world units; moves with the time of day (daynight.ts)
const ROCK_H = 26, MAST_H = 52, TREE_H = 22;
// an obstacle outline as points (circles as 16-gons) for walls and shadows
function shapePts(o: { rect?: { x: number; y: number; w: number; h: number }; circ?: { x: number; y: number; r: number } }): Pt[] {
  if (o.rect) return rectPts(o.rect.x, o.rect.y, o.rect.w, o.rect.h);
  const c = o.circ!; return [...Array(16)].map((_, i) => ({ x: c.x + Math.cos(i * Math.PI / 8) * c.r, y: c.y + Math.sin(i * Math.PI / 8) * c.r }));
}
function polyPts(ctx: CanvasRenderingContext2D, p: Pt[]) { ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); }

// footprint outline as a sub-path (no beginPath, so several can be unioned into one shadow fill)
function footprint(ctx: CanvasRenderingContext2D, b: Ent, ox = 0, oy = 0) {
  const r = b.radius, x = b.x + ox, y = b.y + oy;
  if (b.kind === 'hq' || b.kind === 'outpost') {
    for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.closePath();
  } else if (b.kind === 'turret') { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
  else { const k = b.kind === 'pad' ? r * 1.05 : r; ctx.roundRect(x - k, y - k, k * 2, k * 2, 4); }
}
// convex outlines as world points (counter-clockwise on screen does not matter: normals are checked per edge)
type Pt = { x: number; y: number };
function fpPoints(b: Ent): Pt[] {
  const r = b.radius, x = b.x, y = b.y;
  if (b.kind === 'hq' || b.kind === 'outpost') return [0, 1, 2, 3, 4, 5].map(i => { const a = Math.PI / 6 + (i * Math.PI) / 3; return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }; });
  if (b.kind === 'turret') return Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }; });
  const k = b.kind === 'pad' ? r * 1.05 : r;
  return rectPts(x - k, y - k, k * 2, k * 2);
}
function rectPts(x: number, y: number, w: number, h: number): Pt[] { return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]; }
function centroid(pts: Pt[]) { let x = 0, y = 0; for (const p of pts) { x += p.x; y += p.y; } return { x: x / pts.length, y: y / pts.length }; }
// screen-space (before zoom, camera-relative) position of a world point lifted l
function scr(x: number, y: number, l = 0) { const p = proj(x - RS.cx, y - RS.cy); return { x: p.x, y: p.y - l - ZB }; }
function depth(x: number, y: number) { return proj(x - RS.cx, y - RS.cy).y; }
function screenT(ctx: CanvasRenderingContext2D) { ctx.setTransform(RS.dpr, 0, 0, RS.dpr, 0, 0); ctx.translate(RS.w / 2 + RS.sx, RS.h / 2 + RS.sy); ctx.scale(RS.z, RS.z); }
// walls of a convex outline raised H: one quad per camera-facing edge, lit on the left, dark on the right
function walls(ctx: CanvasRenderingContext2D, pts: Pt[], H: number, lit: string, dark: string, base = 'rgba(0,0,0,0.35)', wm?: Mat, wp?: Pal, z0 = 0) {
  screenT(ctx);
  const c = centroid(pts), n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const mx = (a.x + b.x) / 2 - c.x, my = (a.y + b.y) / 2 - c.y; // outward-ish
    let nx = b.y - a.y, ny = -(b.x - a.x); if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
    const A = scr(a.x, a.y, z0), B = scr(b.x, b.y, z0);
    const sn = proj(nx, ny); if (sn.y <= 0) continue; // faces away from the camera
    // the sun is fixed to the world, so turning the camera shows lit and shaded sides
    // the sun is behind -SUN: faces turned toward it are lit, the rest fall into shade (graded, not two-tone)
    const lum = (nx * -SUN.x + ny * -SUN.y) / Math.hypot(nx, ny) / Math.hypot(SUN.x, SUN.y);
    ctx.fillStyle = lum > -0.5 ? lit : dark;
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(B.x, B.y - H); ctx.lineTo(A.x, A.y - H); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.8; ctx.stroke(); // closes hairline seams between faces
    if (wm && wp) { // material runs along the face: u along the wall, v straight up
      const L = Math.hypot(B.x - A.x, B.y - A.y) || 1, k = MAT_SCALE[wm], ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
      const ax = Math.hypot(b.x - a.x, b.y - a.y) / L; // world length per screen length, so the texture is not squashed
      mat(ctx, wm, wp, 0.8, new DOMMatrix([ux * k / ax, uy * k / ax, 0, -k, A.x, A.y]));
    }
    ctx.strokeStyle = base; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
  }
}
// shadow of an outline raised H: convex hull of the outline and its copy pushed along the sun
function castShadow(ctx: CanvasRenderingContext2D, pts: Pt[], H: number) {
  const all = pts.concat(pts.map(p => ({ x: p.x + SUN.x * H, y: p.y + SUN.y * H })));
  const h = hull(all); ctx.beginPath(); h.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill();
}
function hull(ps: Pt[]): Pt[] {
  const p = ps.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const cr = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function unitPts(u: Ent, x: number, y: number): Pt[] {
  const r = u.radius, a = Math.atan2(u.fy, u.fx), c = Math.cos(a), s = Math.sin(a);
  return [[-r, -r * 0.8], [r, -r * 0.8], [r, r * 0.8], [-r, r * 0.8]].map(([dx, dy]) => ({ x: x + dx * c - dy * s, y: y + dx * s + dy * c }));
}
function slices(ctx: CanvasRenderingContext2D, H: number, fill: (lift: number) => void, minStep = 1) {
  const step = Math.max(minStep, 1.2 / RS.z);
  for (let l = 0; l < H; l += step) { ground(ctx, l); fill(l); }
}

// ---- Elevated maps: high ground as raised plateaus with cliff walls, ramps as slopes (stepped per 50px cell).
// Built once per map: the tops of each height as one path (row runs of cells), and every cliff edge as a wall
// segment (runs merged along a row or column). Drawn bottom up: each height band's walls, then its tops.
type HWall = { x0: number; y0: number; x1: number; y1: number; nx: number; ny: number; h0: number; h1: number };
type HCache = { grid: Grid; tops: { h: number; path: Path2D }[]; walls: HWall[] };
let HC: HCache | null = null;
function heightCache(G: Grid): HCache {
  if (HC && HC.grid === G) return HC;
  const H = G.hgt!, C = G.cols, R = G.rows, at = (x: number, y: number) => (x < 0 || y < 0 || x >= C || y >= R ? -1 : H[y * C + x]);
  const byH = new Map<number, Path2D>();
  for (let y = 0; y < R; y++) for (let x = 0; x < C;) {
    const h = H[y * C + x]; if (!h) { x++; continue; }
    let e = x + 1; while (e < C && H[y * C + e] === h) e++;
    let p = byH.get(h); if (!p) byH.set(h, p = new Path2D());
    p.rect(x * CELL - 0.5, y * CELL - 0.5, (e - x) * CELL + 1, CELL + 1); // a hair of overlap hides seams
    x = e;
  }
  const walls: HWall[] = [];
  // a wall on each cell side where the neighbour is lower; runs of the same drop along a line become one wall
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const alongX = dy !== 0, n1 = alongX ? R : C, n2 = alongX ? C : R;
    for (let a = 0; a < n1; a++) for (let b = 0; b < n2;) {
      const cx = alongX ? b : a, cy = alongX ? a : b, h = at(cx, cy), hn = Math.max(0, at(cx + dx, cy + dy)); // the map's edge drops to the ground
      if (h <= 0 || hn >= h) { b++; continue; }
      let e = b + 1;
      while (e < n2) { const ex = alongX ? e : a, ey = alongX ? a : e; if (at(ex, ey) !== h || Math.max(0, at(ex + dx, ey + dy)) !== hn) break; e++; }
      // the shared edge, in world px
      let x0, y0, x1, y1;
      if (alongX) { const yy = (cy + (dy > 0 ? 1 : 0)) * CELL; x0 = b * CELL; x1 = e * CELL; y0 = y1 = yy; }
      else { const xx = (cx + (dx > 0 ? 1 : 0)) * CELL; y0 = b * CELL; y1 = e * CELL; x0 = x1 = xx; }
      walls.push({ x0, y0, x1, y1, nx: dx, ny: dy, h0: hn, h1: h });
      b = e;
    }
  }
  return HC = { grid: G, tops: [...byH.entries()].sort((a, b) => a[0] - b[0]).map(([h, path]) => ({ h, path })), walls };
}
// ---- scenery that stands up (scenery.ts): cliffs, rocks, trees, clutter
// ids of things that a cliff, rock covers this frame: already drawn behind it, and shown as a faint ghost on top
const hidden = new Map<number, 'land' | 'rock'>();
let SEEN: [number, number, number, number] = [0, 0, 0, 0]; // world box round the screen
let SP: Space = { flat: () => {}, iso: () => {}, on: () => true, k: 1 };
let SVIEW = { x: 0, y: 0, w: 1, h: 1 }; // the screen in sheet space (proj of world)
function sceneryFrame(g: Game) {
  sceneryTick();
  const ctx = SCTX!, cs = [g.s2w(-60, -60), g.s2w(RS.w + 60, -60), g.s2w(-60, RS.h + 60 + 110 * RS.z), g.s2w(RS.w + 60, RS.h + 60 + 110 * RS.z)];
  const X0 = Math.min(...cs.map(c => c.x)), Y0 = Math.min(...cs.map(c => c.y)), X1 = Math.max(...cs.map(c => c.x)), Y1 = Math.max(...cs.map(c => c.y)), o = proj(-RS.cx, -RS.cy);
  SVIEW = { x: -o.x - (RS.w / 2 + 12) / RS.z, y: -o.y - (RS.h / 2 + 12) / RS.z, w: (RS.w + 24) / RS.z, h: (RS.h + 24) / RS.z };
  const hw = RS.w / 2 / RS.z + 60, hh = RS.h / 2 / RS.z;
  SP = { k: RS.dpr * RS.z, flat: l => { const z = ZB; ZB = 0; ground(ctx, l); ZB = z; }, iso: () => { screenT(ctx); ctx.translate(o.x, o.y); },
    on: (x0, y0, x1, y1) => { if (x1 < X0 || x0 > X1 || y1 < Y0 || y0 > Y1) return false; const p = proj((x0 + x1) / 2 - RS.cx, (y0 + y1) / 2 - RS.cy), r = (Math.abs(x1 - x0) + Math.abs(y1 - y0)) / 2 * ISO_K; return p.x > -hw - r && p.x < hw + r && p.y > -hh - r - 40 && p.y < hh + r + 120; } };
}
// one thing standing on the ground, drawn in full with its own shadow (used for things hidden behind a cliff)
function drawStanding(ctx: CanvasRenderingContext2D, e: Ent, x: number, y: number) {
  setZ(x, y); ground(ctx); ctx.fillStyle = PAL.shadow;
  if (e.type === 'unit') { if (e.owner >= 0) teamDisc(ctx, e, x, y + 1, e.radius * 1.05 + 3, false); ctx.fillStyle = PAL.shadow; if (hasModel(e.kind)) unitShade(ctx, e, x, y, unitH(e)); drawUnitIso(ctx, e, x, y); }
  else if (e.type === 'bld') { if (e.built && hasModel(keyOf(e))) shade3d(ctx, keyOf(e), x, y, 0, visOf(e).tur); drawBldIso(ctx, e); }
  else if (e.type === 'tower') { if (hasModel('mast')) shade3d(ctx, 'mast', x, y, 0, undefined, e.value > 1 ? 1.3 : 1); drawTowerIso(ctx, e); }
  else drawCrateIso(ctx, e);
  clearZ(ctx);
}
// the painted marks (patches, tracks, craters) as a pattern, so they carry on over slopes and plateau tops; refreshed once a second for new craters
let gpat: { cv: HTMLCanvasElement; p: CanvasPattern | null; t: number } | null = null;
function groundPattern(ctx: CanvasRenderingContext2D, m: MapDef) {
  const cv = groundFor(m).cv, now = performance.now();
  if (!gpat || gpat.cv !== cv || now - gpat.t > 1000) { const p = ctx.createPattern(cv, 'no-repeat'); p?.setTransform(new DOMMatrix([m.w / cv.width, 0, 0, m.h / cv.height, 0, 0])); gpat = { cv, p, t: now }; }
  return gpat.p;
}
function drawHigh3d(ctx: CanvasRenderingContext2D, G: Grid, m: MapDef, ents: Ent[], units: Ent[], blds: Ent[], pos: Map<number, { x: number; y: number }>, vis: (e: Ent) => boolean) {
  const beh: { e: Ent; x: number; y: number; L: number }[] = [];
  const test = (e: Ent, x: number, y: number) => { const L = hiddenBy(G, x, y); if (L) { beh.push({ e, x, y, L }); hidden.set(e.id, 'land'); } };
  for (const u of units) if (UNITS[u.kind].cls !== 'air') { const p = pos.get(u.id)!; test(u, p.x, p.y); }
  for (const b of blds) test(b, b.x, b.y);
  for (const e of ents) if ((e.type === 'tower' || e.type === 'crate') && vis(e)) test(e, e.x, e.y);
  beh.sort((a, b) => depth(a.x, a.y) - depth(b.x, b.y));
  drawLand(ctx, G, m, SP, SUN, PAL.shadow, groundPattern(ctx, m), SVIEW, groundMarks(), L => { for (const b of beh) if (b.L === L) drawStanding(ctx, b.e, b.x, b.y); });
}
function drawClutter(ctx: CanvasRenderingContext2D, g: Game, vis: (e: Ent) => boolean) {
  const m = g.world.map; void vis;
  for (const b of clutterOf(m, g.world.grid)) {
    if (!SP.on(b.x, b.y, b.x, b.y) || (HG && hiddenBy(HG, b.x, b.y))) continue;
    setZ(b.x, b.y); ground(ctx); const r = b.p.r * b.p.S * b.k * 0.6, h = b.p.h * b.p.S * b.k * 0.5;
    ctx.fillStyle = PAL.shadow; ctx.beginPath(); ctx.ellipse(b.x + SUN.x * h * 0.6, b.y + SUN.y * h * 0.6, r + Math.abs(SUN.x) * h * 0.5, r + Math.abs(SUN.y) * h * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    upright(ctx, b.x, b.y, 0); drawProp(ctx, b.p, b.x, b.y, b.k, true, b.flip); clearZ(ctx);
  }
}
function drawCrateIso(ctx: CanvasRenderingContext2D, c: Ent) {
  if (drawCrateModel(ctx, c)) return;
  const h = c.kind === 'vehicle' ? 17 : 11, H = c.kind === 'vehicle' ? 14 : 9;
  const [lit, dark] = c.kind === 'power' ? ['#b52a1f', '#7a1a12'] : c.kind === 'vehicle' ? ['#2a6cc4', '#17427e'] : ['#7a6a3a', '#5a4c28'];
  walls(ctx, rectPts(c.x - h, c.y - h, h * 2, h * 2), H, lit, dark); ground(ctx, H); drawCrate(ctx, c);
}
function drawIsoScene(ctx: CanvasRenderingContext2D, g: Game, ents: Ent[], units: Ent[], blds: Ent[], pos: Map<number, { x: number; y: number }>, vis: (e: Ent) => boolean, dt: number) {
  const m = g.world.map;
  const towers = ents.filter(e => e.type === 'tower' && vis(e)), crates = ents.filter(e => e.type === 'crate' && vis(e));
  // ---- shadows, all on the ground, unioned per object so they never stack darker
  const rocks = rocksOf(m).filter(r => SP.on(r.bb.x0, r.bb.y0, r.bb.x1, r.bb.y1)), trees = treesOf(m).filter(t => SP.on(t.x, t.y, t.x, t.y));
  drawWoodFloor(ctx, m, SP, PAL.shadow, SUN);
  ground(ctx); ctx.fillStyle = PAL.shadow;
  for (const r of rocks) { if (!r.peak) castShadow(ctx, r.tiers[0].top, r.tiers[0].h1); }
  { const one = new Path2D(); for (const r of rocks) for (const q of r.peak?.shade || []) { const T = { x: q.o.reduce((a, p) => a + p.x, 0) / 6 + SUN.x * q.h, y: q.o.reduce((a, p) => a + p.y, 0) / 6 + SUN.y * q.h }; hull(q.o.concat(T)).forEach((p, i) => (i ? one.lineTo(p.x, p.y) : one.moveTo(p.x, p.y))); one.closePath(); } ctx.fill(one); } // each summit's own pointed shadow
  const zOn = (x: number, y: number) => { if (HG) { setZ(x, y); ground(ctx); ctx.fillStyle = PAL.shadow; } };
  for (const b of blds) { if (hidden.has(b.id)) continue; zOn(b.x, b.y); const { key, ready } = modelOf(b); if (!ready) continue; if (b.built && hasModel(key)) { shade3d(ctx, key, b.x, b.y, 0, visOf(b).tur); continue; } castShadow(ctx, fpPoints(b), b.built ? bldH(b) : 4); if (b.built) for (const q of bldParts(b, palFor(b.owner))) castShadow(ctx, q.pts, q.z0 + q.h); }
  for (const t of towers) {
    if (hidden.has(t.id)) continue;
    zOn(t.x, t.y);
    if (hasModel('mast')) { shade3d(ctx, 'mast', t.x, t.y, 0, undefined, t.value > 1 ? 1.3 : 1); continue; }
    const L = MAST_H * (t.value > 1 ? 1.3 : 1);
    ctx.beginPath(); ctx.arc(t.x, t.y, 17, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(Math.atan2(SUN.y, SUN.x)); ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(L * Math.hypot(SUN.x, SUN.y), -3); ctx.lineTo(L * Math.hypot(SUN.x, SUN.y), 3); ctx.lineTo(0, 6); ctx.fill(); ctx.restore();
  }
  for (const u of units) { if (hidden.has(u.id)) continue; const p = pos.get(u.id)!; const H = unitH(u); zOn(p.x, p.y); if (hasModel(u.kind)) { unitShade(ctx, u, p.x, p.y, H); continue; } unitSil(ctx, u, p.x + SUN.x * H, p.y + SUN.y * H, UNITS[u.kind].cls === 'air' ? 0.9 : 1.05); }
  clearZ(ctx);

  prepareLive(RS.z * RS.dpr, [...blds.map(b => ({ key: keyOf(b), owner: b.owner, o: { ang: 0, tur: b.built && MODELS[keyOf(b)]?.tur ? visOf(b).tur : undefined } })),
    ...towers.map(t => ({ key: 'mast', owner: t.owner, o: { ang: 0, scale: t.value > 1 ? 1.3 : 1 } }))]);
  // ---- everything standing on the ground, back to front
  type Item = { d: number; x: number; y: number; f: () => void; id?: number }; // x, y: the point whose ground lifts it (high ground)
  const items: Item[] = [], put = (x: number, y: number, f: () => void, id?: number, bias = 0) => { if (id === undefined || !hidden.has(id)) items.push({ d: depth(x, y) + bias, x, y, f, id }); };
  for (const t of towers) put(t.x, t.y, () => drawTowerIso(ctx, t), t.id);
  for (const d of ents) if (d.type === 'derrick' && vis(d)) put(d.x, d.y, () => drawDerrick(ctx, d, true), d.id);
  for (const c of crates) put(c.x, c.y, () => drawCrateIso(ctx, c), c.id);
  for (const b of blds) put(b.x, b.y, () => drawBldIso(ctx, b), b.id);
  for (const u of units) if (UNITS[u.kind].cls !== 'air') { const p = pos.get(u.id)!; put(p.x, p.y, () => drawUnitIso(ctx, u, p.x, p.y), u.id); }
  for (const f of fallen) put(f.x, f.y, () => { drawFallenIso(ctx, f.kind, f.owner, f.x, f.y, f.ang, fallK(f), f.side, fallA(f), (px, py, l) => upright(ctx, px, py, l)); ground(ctx); }, undefined, -1);
  for (const t of trees) put(t.x, t.y, () => { upright(ctx, t.x, t.y, 0); drawProp(ctx, t.p, t.x, t.y, t.k, true, t.flip); });
  items.sort((a, b) => a.d - b.d);
  // rocks are long shapes, so sorting by their middle is not enough: whatever a rock hides is drawn before it, the rest after
  let left = items; const run = (l: Item[]) => { for (const it of l) { if (HG) { setZ(it.x, it.y); ground(ctx); } it.f(); clearZ(ctx); } };
  for (const r of rocks.sort((a, b) => depth(a.mid.x, a.mid.y) - depth(b.mid.x, b.mid.y))) {
    const back: Item[] = [], rest: Item[] = [];
    for (const it of left) { if (behindRock(r, it.x, it.y)) { back.push(it); if (it.id !== undefined) hidden.set(it.id, 'rock'); } else rest.push(it); }
    run(back); left = rest; drawRock(ctx, r, m, SP, SUN, SVIEW); ground(ctx);
  }
  run(left);
  // covered units still show faintly through the rock, so nothing you can see is ever lost
  for (const u of units) if (hidden.has(u.id)) { const p = pos.get(u.id)!; setZ(p.x, p.y); ground(ctx); ctx.globalAlpha = 0.34; drawUnitIso(ctx, u, p.x, p.y); ctx.globalAlpha = 1; clearZ(ctx); }

  ground(ctx, 9); drawParticles(ctx, dt, 'air', HG ? (x, y) => { setZ(x, y); ground(ctx, 9); } : undefined); clearZ(ctx); // tracers, flashes, fire, smoke at gun height
  for (const u of units) if (UNITS[u.kind].cls === 'air') { const p = pos.get(u.id)!; ground(ctx, unitH(u)); drawUnit(ctx, u, p.x, p.y); }
  ctx.setTransform(RS.dpr, 0, 0, RS.dpr, 0, 0); drawHigh(ctx, dt, SCR, RS.z); drawBoom(ctx, dt, BSCR, RS.z); // missiles, laser beams, drone bolts, fireballs, at their real height
  ground(ctx);
}

function unitShade(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number, H: number) {
  const cls = UNITS[u.kind].cls, ang = Math.atan2(u.fy, u.fx), c = Math.cos(ang), s = Math.sin(ang);
  if (cls === 'inf') { squad(u).forEach(([dx, dy], i) => { shade3d(ctx, skinOf(crewOf(u.kind, i)), x + dx * c - dy * s, y + dx * s + dy * c, ang); }); return; }
  if (cls === 'air' && UNITS[u.kind].men) { for (const m of swarm(u, x + SUN.x * H, y + SUN.y * H, ang)) shade3d(ctx, u.kind, m.x, m.y, ang); return; }
  if (cls === 'air') { x += SUN.x * H; y += SUN.y * H; }
  shade3d(ctx, skinOf(u.kind), x, y, ang, visOf(u).tur);
}

function drawBldIso(ctx: CanvasRenderingContext2D, b: Ent) {
  if (b.kind === 'bonewall') { drawBoneWall(ctx, b); return; }
  const H = bldH(b), r = b.radius, p = palFor(b.owner);
  const built = b.built, { key, ready } = modelOf(b); if (!ready) return;
  if (built && hasModel(key)) { // 3D model art, rendered at this camera angle
    const v = visOf(b);
    drawModelIso(ctx, key, b.owner, b.x, b.y, { ang: 0, tur: MODELS[key].tur ? v.tur : undefined, flash: v.flash, seed: b.id }, (px, py, l) => upright(ctx, px, py, l));
    if (key === 'gen') { // the core throbs through its roof grille
      const S = MODELS.gen.S, k = 0.55 + 0.45 * Math.sin(time * 4 + b.id), gx = b.x - 0.7 * S, gy = b.y + 0.8 * S;
      upright(ctx, gx, gy, 5.6 * S * 0.866); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + 0.4 * k;
      ctx.drawImage(tinted('#ffd34a'), gx - 20, gy - 16, 40, 32); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    ground(ctx, 12); helmets(ctx, b); ground(ctx);
    if (b.sellT > 0) { // being dismantled: red hatching on the ground around it
      const k = 1 - b.sellT / RULES.sellTime;
      ctx.strokeStyle = `rgba(230,80,60,${0.35 + k * 0.4})`; ctx.lineWidth = 4; ctx.setLineDash([10, 8]);
      ctx.beginPath(); footprint(ctx, b); ctx.stroke(); ctx.setLineDash([]);
    }
    return;
  }
  if (!built && hasModel(key)) { drawSiteIso(ctx, b); return; }
  // concrete walls; the garage is clad in corrugated metal, the bunker is bare logs
  const metalWall = built && b.kind === 'garage', wood = built && !!FIELD[b.kind];
  const lit = built ? (wood ? '#9c6d3f' : metalWall ? p.light : '#a8a190') : '#8a8472';
  const dark = built ? (wood ? '#5e4024' : metalWall ? p.dark : '#767061') : '#5d594e';
  walls(ctx, fpPoints(b), H, lit, dark, undefined, built && !wood ? (metalWall ? 'metal' : 'concrete') : undefined, p);
  // a broad band of the side's colour painted on the walls themselves (visible faces only), so it reads as paint, not a hoop
  if (built && !wood && H > 10) walls(ctx, fpPoints(b), Math.max(4, H * 0.22), p.team, p.teamDark, 'rgba(0,0,0,0)', undefined, undefined, H * 0.5);
  if (built && !wood && DN.lights > 0.02 && H > 10) litWindows(b, fpPoints(b), H);
  if (!built) { // scaffold poles at the corners
    ctx.strokeStyle = 'rgba(232,196,64,0.9)'; ctx.lineWidth = 2;
    for (const [sx, sy] of [[-1, 1], [1, 1], [1, -1]]) { upright(ctx, b.x + sx * r, b.y + sy * r, 0); ctx.beginPath(); ctx.moveTo(b.x + sx * r, b.y + sy * r); ctx.lineTo(b.x + sx * r, b.y + sy * r - H - 8); ctx.stroke(); }
  }
  ground(ctx, H); drawBld(ctx, b);
  ctx.strokeStyle = 'rgba(255,250,235,0.35)'; ctx.lineWidth = 1.5; ctx.beginPath(); footprint(ctx, b); ctx.stroke(); // roof edge catches the light
  if (!built || b.sellT > 0) return;
  // raised parts on the roof: each one a real block with lit and shaded sides, nearest the camera last
  const parts = bldParts(b, p, ctx).sort((a, c) => a.z0 - c.z0 || depth(centroid(a.pts).x, centroid(a.pts).y) - depth(centroid(c.pts).x, centroid(c.pts).y));
  for (const q of parts) {
    if (q.custom) { q.custom(); continue; }
    walls(ctx, q.pts, q.h, q.lit, q.dark, 'rgba(0,0,0,0.25)', q.mat, p, q.z0);
    ground(ctx, q.z0 + q.h); ctx.fillStyle = q.top; polyPts(ctx, q.pts); ctx.fill(); if (q.mat) mat(ctx, q.mat, p, 0.7);
    ctx.strokeStyle = 'rgba(255,250,235,0.3)'; ctx.lineWidth = 1; ctx.stroke();
    q.deco?.(ctx);
  }
  ground(ctx);
}
// going up: a fresh foundation, the real building rising out of it, and yellow scaffolding round the part being built
function drawSiteIso(ctx: CanvasRenderingContext2D, b: Ent) {
  const r = b.radius * 1.04, k = Math.min(1, b.prog / (BLDS[b.kind].time * 20)), H = Math.max(16, (BLD_H[b.kind] ?? 20) + 8), p = palFor(b.owner);
  const sq = rectPts(b.x - r, b.y - r, r * 2, r * 2);
  walls(ctx, sq, 4, '#a29a86', '#6f6959', 'rgba(0,0,0,0.35)', 'concrete', p);
  ground(ctx, 4); ctx.fillStyle = '#8f8875'; polyPts(ctx, sq); ctx.fill(); mat(ctx, 'concrete', p);
  ctx.strokeStyle = p.team; ctx.lineWidth = 2; ctx.stroke();
  // scaffolding: posts at the corners and mid-sides, ledgers every 11 px, one brace per bay; back faces before the building, front after
  const n = proj(0, 0), top = Math.max(12, H * Math.min(1, k + 0.25));
  const face = (front: boolean) => {
    screenT(ctx); ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const a = sq[i], c = sq[(i + 1) % 4], out = proj((a.x + c.x) / 2 - b.x, (a.y + c.y) / 2 - b.y); if ((out.y > n.y) !== front) continue;
      ctx.beginPath();
      for (let j = 0; j <= 3; j++) { const x = a.x + ((c.x - a.x) * j) / 3, y = a.y + ((c.y - a.y) * j) / 3, A = scr(x, y, 4), B = scr(x, y, 4 + top); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); }
      for (let l = 11; l <= top; l += 11) { const A = scr(a.x, a.y, 4 + l), B = scr(c.x, c.y, 4 + l); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); }
      { const A = scr(a.x, a.y, 4), B = scr(a.x + (c.x - a.x) / 3, a.y + (c.y - a.y) / 3, 4 + top); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); }
      ctx.strokeStyle = 'rgba(45,34,12,0.55)'; ctx.lineWidth = 2.4; ctx.stroke(); ctx.strokeStyle = front ? '#e3b93c' : '#a5852c'; ctx.lineWidth = 1.3; ctx.stroke();
    }
    ctx.lineCap = 'butt';
  };
  face(false);
  drawModelIso(ctx, keyOf(b), b.owner, b.x, b.y, { ang: 0, rise: k }, (px, py, l) => upright(ctx, px, py, l + 2));
  face(true);
  // welders at work
  const f = Math.floor(time * 9 + b.id), i = f % 4, t = hash01(f), a = sq[i], c = sq[(i + 1) % 4], wx = b.x + (a.x + (c.x - a.x) * t - b.x) * 0.8, wy = b.y + (a.y + (c.y - a.y) * t - b.y) * 0.8;
  upright(ctx, wx, wy, 4 + top * 0.7); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(tinted('#bfe4ff'), wx - 7, wy - 7, 14, 14); ctx.globalCompositeOperation = 'source-over';
  ground(ctx);
}
type Part = { pts: Pt[]; z0: number; h: number; lit: string; dark: string; top: string; mat?: Mat; deco?: (c: CanvasRenderingContext2D) => void; custom?: () => void };
const shade = (c: string, k: number) => mixHex(c, '#000000', k);
function circPts(x: number, y: number, r: number, n = 14): Pt[] { return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }; }); }
function hexPts(x: number, y: number, r: number): Pt[] { return [0, 1, 2, 3, 4, 5].map(i => { const a = Math.PI / 6 + (i * Math.PI) / 3; return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }; }); }
// the 3D pieces that stand on each building's roof (iso view only; top-down keeps the painted roof)
let ctx0: CanvasRenderingContext2D;
function bldParts(b: Ent, p: Pal, ctx?: CanvasRenderingContext2D): Part[] {
  if (ctx) ctx0 = ctx;
  const H = bldH(b), r = b.radius, x = b.x, y = b.y, v = visOf(b), out: Part[] = [];
  const conc = { lit: '#aaa391', dark: '#6f695b' }, roof = { lit: p.roof, dark: shade(p.roof, 0.4) }, steel = { lit: '#6b6e66', dark: '#3a3c37' };
  const box = (cx: number, cy: number, w: number, d: number, z0: number, h: number, c: { lit: string; dark: string }, top: string, m?: Mat, deco?: Part['deco']) =>
    out.push({ pts: rectPts(cx - w / 2, cy - d / 2, w, d), z0, h, ...c, top, mat: m, deco });
  switch (b.kind) {
    case 'hq': case 'outpost': {
      const hq = b.kind === 'hq', h1 = hq ? 10 : 7;
      // armoured upper storey in the side's colour, then the round command tower with its glass dome
      out.push({ pts: hexPts(x, y, r * 0.7), z0: H, h: h1, ...roof, top: p.roofLight, mat: 'armour', deco: c => {
        c.fillStyle = p.team; for (let i = 0; i < 6; i += 2) { const a = Math.PI / 6 + (i + 0.5) * (Math.PI / 3); c.save(); c.translate(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5); c.rotate(a + Math.PI / 2); c.fillRect(-r * 0.16, -2, r * 0.32, 4); c.restore(); }
      } });
      out.push({ pts: circPts(x, y, r * 0.26), z0: H + h1, h: hq ? 14 : 9, ...conc, top: p.dark, mat: 'concrete', deco: c => {
        c.fillStyle = p.glass; c.beginPath(); c.arc(x, y, r * 0.18, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(150,200,230,0.55)'; c.beginPath(); c.arc(x - r * 0.06, y - r * 0.06, r * 0.07, 0, Math.PI * 2); c.fill();
      } });
      if (hq) { // radar mast with the turning dish on top
        const rx = x + r * 0.42, ry = y - r * 0.32;
        out.push({ pts: circPts(rx, ry, 2.5, 8), z0: H, h: 22, ...steel, top: p.metal, deco: c => {
          c.save(); c.translate(rx, ry); c.rotate(time * 1.2); c.strokeStyle = '#d8dccf'; c.lineWidth = 3; c.beginPath(); c.arc(-2, 0, 9, -1.1, 1.1); c.stroke(); c.restore();
        } });
      }
      // wall gun in its own raised housing
      const gx = x - r * 0.48, gy = y - r * 0.3, gs = hq ? 7 : 6;
      out.push({ pts: circPts(gx, gy, gs * 0.7, 10), z0: H, h: gs * 0.7, ...steel, top: p.metal, custom: () => isoDome(ctx0, gx, gy, H, gs * 0.75, v.tur, v.recoil, gs, 1, p) });
      break;
    }
    case 'barracks': {
      // raised ridge roof in the side's colour, vents as little boxes
      box(x, y, r * 2 - 14, r * 2 - 14, H, 6, roof, p.roofLight, 'metal', c => {
        c.fillStyle = p.team; c.fillRect(x - r + 8, y - r * 0.12, r * 2 - 16, r * 0.24);
        c.fillStyle = shade(p.roof, 0.3); c.fillRect(x - 1, y - r + 7, 2, r * 2 - 14);
      });
      for (const [vx, vy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5]]) box(x + vx * r, y + vy * r, 7, 7, H + 6, 5, steel, p.metal);
      break;
    }
    case 'garage': {
      // tall vehicle hall over the back half, roof vents, gantry posts on the yard side
      box(x - r * 0.3, y - r * 0.05, r * 1.25, r * 1.7, H, 9, roof, p.roofLight, 'armour', c => {
        c.fillStyle = p.team; c.fillRect(x - r * 0.88, y - r * 0.85, r * 0.3, r * 1.6);
      });
      box(x + r * 0.15, y - r * 0.55, 6, 6, H + 9, 5, steel, p.metal);
      box(x - r * 0.35, y - r * 0.55, 6, 6, H + 9, 5, steel, p.metal);
      for (const gx of [0.45, 0.85]) box(x + gx * r, y - r * 0.2, 3, 3, H, 10, steel, '#e8c440');
      break;
    }
    case 'pad': {
      const s = r * 0.42; // stacked supply containers
      for (const [cx, cy, h] of [[-1, -1, 12], [1, -1, 9], [-1, 1, 7]] as const) {
        const bx = x + cx * s * 1.05, by = y + cy * s * 1.05;
        box(bx, by, s * 1.7, s * 1.7, H, h, roof, p.roofLight, 'metal', c => { c.fillStyle = p.team; c.fillRect(bx - s * 0.7, by - s * 0.7, s * 1.4, s * 0.45); });
      }
      box(x + s * 1.0, y + s * 1.0, 4, 4, H, 18, steel, '#e8c440'); // crane post
      break;
    }
    case 'airpad': {
      box(x + r * 0.75, y - r * 0.75, r * 0.42, r * 0.42, H, 14, conc, p.roof, 'concrete', c => { // control hut
        c.fillStyle = p.glass; c.fillRect(x + r * 0.58, y - r * 0.92, r * 0.34, r * 0.1);
      });
      break;
    }
    case 'super': // drawn from its model; this is only for when no art loads
    case 'gen': {
      // turbine hall as a drum in the side's colour, the core glowing on its roof, two tall exhaust stacks
      const cx = x - r * 0.12, cy = y + r * 0.05, k = 0.55 + 0.45 * Math.sin(time * 4 + b.id);
      out.push({ pts: circPts(cx, cy, r * 0.62), z0: H, h: 12, ...roof, top: p.roofLight, mat: 'metal', deco: c => {
        c.strokeStyle = p.team; c.lineWidth = 3.5; c.beginPath(); c.arc(cx, cy, r * 0.52, 0, Math.PI * 2); c.stroke();
        genCore(c, cx, cy, r * 0.3, k);
      } });
      for (const [sx, sy] of [[0.62, -0.62], [0.62, -0.18]]) out.push({ pts: circPts(x + sx * r, y + sy * r, r * 0.17, 10), z0: H, h: 26, ...steel, top: '#1d1e1b' });
      box(x + r * 0.65, y + r * 0.65, r * 0.4, r * 0.4, H, 5, steel, '#e8c440');
      break;
    }
    case 'turret': {
      out.push({ pts: circPts(x, y, r * 0.6), z0: H, h: r * 0.6, ...roof, top: p.roofLight, custom: () => isoDome(ctx0, x, y, H, r * 0.6, v.tur, v.recoil, r * 0.55, 2, p) });
      break;
    }
  }
  return out;
}

function drawUnitIso(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  if (camoFaded(u)) { ctx.globalAlpha = 0.45; drawUnitIso0(ctx, u, x, y); ctx.globalAlpha = 1; return; }
  drawUnitIso0(ctx, u, x, y);
}
function drawUnitIso0(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  if (hasModel(u.kind)) { drawUnit(ctx, u, x, y); return; } // the model art has its own height
  const H = unitH(u), p = palFor(u.owner);
  if (UNITS[u.kind].cls === 'inf') slices(ctx, H, l => unitSil(ctx, u, x, y, 1, l < 1 ? '#22231f' : p.dark), 2);
  else walls(ctx, unitPts(u, x, y), H, p.tread, '#2c2d28');
  ground(ctx, H); drawUnit(ctx, u, x, y);
}

// the unit's outline, filled (hull box, squad bodies or gunship body)
function unitSil(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number, k = 1, col?: string) {
  const r = u.radius, ang = Math.atan2(u.fy, u.fx), c = UNITS[u.kind].cls;
  if (col) ctx.fillStyle = col;
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  if (c === 'inf') { ctx.beginPath(); for (const [dx, dy] of squad(u)) { ctx.moveTo(dx + r * 0.3 * k, dy); ctx.arc(dx, dy, r * 0.3 * k, 0, Math.PI * 2); } ctx.fill(); }
  else if (c === 'air') { ctx.beginPath(); ctx.ellipse(-r * 0.1, 0, r * 1.05 * k, r * 0.35 * k, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
  else { roundRect(ctx, -r * 1.0 * k, -r * 0.8 * k, r * 2.0 * k, r * 1.6 * k, r * 0.25); ctx.fill(); }
  ctx.restore();
}

// Derrick (Large maps): a pumpjack on a concrete pad that nods while its owner holds it
function drawDerrick(ctx: CanvasRenderingContext2D, d: Ent, iso: boolean) {
  const col = d.owner >= 0 ? PCOL[d.owner] : '#8a4f2e', a = d.owner >= 0 ? Math.sin(time * 1.7 + d.id) * 0.28 : 0.12;
  if (iso) ground(ctx);
  ctx.fillStyle = PAL.shadow; ctx.beginPath(); ctx.ellipse(d.x + 4, d.y + 4, 28, 18, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAL.concreteDark; ctx.fillRect(d.x - 26, d.y - 14, 52, 28); ctx.fillStyle = PAL.concrete; ctx.fillRect(d.x - 24, d.y - 12, 48, 24);
  if (iso) {
    upright(ctx, d.x, d.y, 0); const X = d.x, Y = d.y; ctx.translate(X, Y); ctx.scale(1.4, 1.4); ctx.translate(-X, -Y); // a bit bigger than a soldier squad
    ctx.lineCap = 'round'; ctx.strokeStyle = '#2d2b28'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(X - 7, Y); ctx.lineTo(X, Y - 26); ctx.lineTo(X + 7, Y); ctx.stroke(); // samson post
    const c = Math.cos(a), s = Math.sin(a), B = (u: number) => ({ x: X + u * c, y: Y - 26 + u * s });
    const head = B(19), tail = B(-17);
    ctx.strokeStyle = '#1d1c1a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(head.x + 3, head.y + 4); ctx.lineTo(X + 21, Y - 2); ctx.stroke(); // polished rod to the wellhead
    ctx.fillStyle = '#3a3734'; ctx.fillRect(X + 18, Y - 5, 6, 5);
    ctx.beginPath(); ctx.arc(X - 15, Y - 9, 6.5, 0, Math.PI * 2); ctx.fillStyle = '#4a4540'; ctx.fill(); // crank + counterweight
    const k = { x: X - 15 + Math.cos(time * 1.7 + d.id) * 5 * (d.owner >= 0 ? 1 : 0), y: Y - 9 + Math.sin(time * 1.7 + d.id) * 5 * (d.owner >= 0 ? 1 : 0) };
    ctx.strokeStyle = '#2d2b28'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(k.x, k.y); ctx.lineTo(tail.x, tail.y); ctx.stroke(); // pitman arm
    ctx.strokeStyle = col; ctx.lineWidth = 4.5; ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(head.x, head.y); ctx.stroke(); // walking beam in team colour
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(head.x - 1, head.y - 4); ctx.quadraticCurveTo(head.x + 8, head.y - 2, head.x + 5, head.y + 7); ctx.lineTo(head.x - 1, head.y + 3); ctx.closePath(); ctx.fill(); // horse head
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1; ctx.stroke(); ctx.lineCap = 'butt';
    if (d.owner < 0) pill(ctx, X, Y + 22, `${DERRICK.cost}`, '#ffe066');
    return;
  }
  // seen from above: the beam over its frame, the crank at the back
  ctx.save(); ctx.translate(d.x, d.y); ctx.scale(1.3, 1.3);
  ctx.fillStyle = '#4a4540'; ctx.beginPath(); ctx.arc(-15, 0, 7, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2d2b28'; ctx.lineWidth = 3; ctx.strokeRect(-6, -6, 12, 12);
  const L = 18 * (1 - Math.abs(a) * 0.15); ctx.strokeStyle = col; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(L, 0); ctx.stroke();
  ctx.fillStyle = col; ctx.fillRect(L - 2, -5, 7, 10); ctx.restore();
  if (d.owner < 0) pill(ctx, d.x, d.y + 26, `${DERRICK.cost}`, '#ffe066');
}
function drawTowerIso(ctx: CanvasRenderingContext2D, t: Ent) {
  const col = t.owner >= 0 ? PCOL[t.owner] : NEUTRAL;
  const s = t.value > 1 ? 1.3 : 1, H = MAST_H * s, q = 6 * s;
  if (!hasModel('mast') || !drawModelIso(ctx, 'mast', t.owner, t.x, t.y, { ang: 0, scale: s }, (px, py, l) => upright(ctx, px, py, l))) {
  ground(ctx);
  ctx.fillStyle = PAL.concreteDark; ctx.beginPath(); ctx.arc(t.x, t.y, 17 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAL.concrete; ctx.beginPath(); ctx.arc(t.x - 1, t.y - 1, 14 * s, 0, Math.PI * 2); ctx.fill();
  // lattice mast: four legs tapering to the top, with cross bracing
  upright(ctx, t.x, t.y, 0);
  const P = (dx: number, dy: number, l: number, taper: number) => { const p = proj(dx * taper, dy * taper); return { x: t.x + p.x, y: t.y + p.y - l }; };
  const legs = [[-q, -q], [q, -q], [q, q], [-q, q]];
  ctx.strokeStyle = PAL.metal; ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [dx, dy] of legs) { const a = P(dx, dy, 0, 1), b = P(dx, dy, H, 0.35); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
  for (let k = 0; k < 4; k++) { const l0 = (H * k) / 4, l1 = (H * (k + 1)) / 4, t0 = 1 - 0.65 * (k / 4), t1 = 1 - 0.65 * ((k + 1) / 4);
    for (const [i, j] of [[0, 1], [1, 2], [2, 3]]) { const a = P(legs[i][0], legs[i][1], l0, t0), b = P(legs[j][0], legs[j][1], l1, t1); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); } }
  ctx.stroke();
  // antenna arms + beacon at the top
  ground(ctx, H);
  ctx.strokeStyle = '#2a2c2a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(t.x - 12 * s, t.y); ctx.lineTo(t.x + 12 * s, t.y); ctx.moveTo(t.x, t.y - 12 * s); ctx.lineTo(t.x, t.y + 12 * s); ctx.stroke();
  }
  const pulse = 0.6 + 0.4 * Math.sin(time * 3 + t.id);
  upright(ctx, t.x, t.y, H);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = t.owner >= 0 ? 0.6 * pulse : 0.25;
  const gs = 30 * s; ctx.drawImage(tinted(col), t.x - gs, t.y - gs, gs * 2, gs * 2);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = t.owner >= 0 ? col : '#f4f1e6'; ctx.beginPath(); ctx.arc(t.x, t.y, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1d1e1b'; ctx.lineWidth = 1.5; ctx.stroke();
  mastHead(ctx, t);
  if (t.value > 1) { upright(ctx, t.x, t.y, 0); pill(ctx, t.x, t.y + 26, '×2', '#fff'); }
}

// one Vision per game (made on first draw: it needs a canvas)
const visions = new WeakMap<Game, Vision>();
export function visionOf(g: Game) { let v = visions.get(g); if (!v || v.me !== g.me) { v = new Vision(g.world, g.me); visions.set(g, v); } const all = g.seesAll(); if (v.all !== all) { v.all = all; v.lastTick = -999; } return v; }

// ---------- commander powers on the map ----------
function strip(ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, r: number, len: number) {
  const ang = Math.atan2(dy, dx), L = len / 2;
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.beginPath(); ctx.moveTo(-L, -r); ctx.lineTo(L, -r); ctx.arc(L, 0, r, -Math.PI / 2, Math.PI / 2); ctx.lineTo(-L, r); ctx.arc(-L, 0, r, Math.PI / 2, Math.PI * 1.5);
  ctx.restore();
}
// how a power looks while it lasts: a ring of its colour on the ground ('' = no ring; its mark is on the units instead)
const POWER_COL: Partial<Record<PowerKind, string>> = {
  rally: '255,200,80', repair: '125,255,176', surge: '125,220,255', blood: '255,70,90', aircover: '150,215,255', spy: '255,236,170', gunship: '255,110,70', storm: '225,185,125', blackout: '150,120,255', stasis: '95,240,220',
};
function dashRing(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, stroke: string, w: number, dash: number[], off: number) {
  ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.lineDashOffset = off;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
}
// a thick, slowly churning dust cloud (same palette as the haze)
function dustCloud(ctx: CanvasRenderingContext2D, x0: number, y0: number, R: number, col: string, a0: number, spin: number) {
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + time * spin * (i % 2 ? 1 : -1), rr = R * (i ? 0.55 : 0.2), x = x0 + Math.cos(a) * rr, y = y0 + Math.sin(a) * rr, r = R * (i ? 0.6 : 0.8);
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${col},${a0.toFixed(3)})`); gr.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
// an aircraft of a power going round over the circle, with its shadow (size: half its span)
function circling(ctx: CanvasRenderingContext2D, z: Zone, size: number, spin: number, k0: number, owner: number) {
  const a = time * spin + k0, R = z.r * 0.6, x = z.x + Math.cos(a) * R, y = z.y + Math.sin(a) * R, ang = a + Math.PI / 2 * Math.sign(spin), s = size;
  const shape = () => { ctx.beginPath(); ctx.moveTo(s, 0); ctx.lineTo(s * 0.2, s * 0.16); ctx.lineTo(-s * 0.25, s); ctx.lineTo(-s * 0.45, s); ctx.lineTo(-s * 0.2, s * 0.14); ctx.lineTo(-s * 0.85, s * 0.1); ctx.lineTo(-s, s * 0.4); ctx.lineTo(-s, -s * 0.4); ctx.lineTo(-s * 0.85, -s * 0.1); ctx.lineTo(-s * 0.2, -s * 0.14); ctx.lineTo(-s * 0.45, -s); ctx.lineTo(-s * 0.25, -s); ctx.lineTo(s * 0.2, -s * 0.16); ctx.closePath(); };
  ground(ctx); ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = 'rgba(0,0,0,0.28)'; shape(); ctx.fill(); ctx.restore();
  ground(ctx, 90); ctx.save(); ctx.translate(x, y); ctx.rotate(ang); const p = palFor(owner);
  ctx.fillStyle = p.hull; ctx.strokeStyle = p.line; ctx.lineWidth = 1.5; shape(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = p.team; for (const q of [-1, 1]) ctx.fillRect(-s * 0.4, q * s * 0.72 - s * 0.1, s * 0.2, s * 0.2);
  ctx.restore(); ground(ctx);
}
function drawZone(ctx: CanvasRenderingContext2D, z: Zone, g: Game) {
  ground(ctx);
  const tick = g.world.tick, d = powerOf(g.world.players[z.owner].side, z.kind), pend = tick < z.start, mine = z.owner === g.me, friend = g.world.isAlly(z.owner, g.me);
  const lasts = pend || !!d.shells || z.kind === 'gunship';
  if (d.hostile && lasts) { // everyone sees the warning
    const k = pend ? 1 - (z.start - tick) / (d.delay * 20) : 1; // it fills up
    const pulse = 0.5 + 0.5 * Math.sin(time * 8);
    ctx.setLineDash([12, 9]); ctx.lineDashOffset = -time * 30; ctx.lineWidth = 3;
    ctx.strokeStyle = mine ? 'rgba(255,224,102,0.9)' : `rgba(255,90,60,${0.6 + pulse * 0.4})`;
    ctx.fillStyle = mine ? 'rgba(255,224,102,0.10)' : `rgba(255,80,50,${0.10 + k * 0.12})`;
    if (d.line) strip(ctx, z.x, z.y, z.dx, z.dy, z.r, d.line.len); else { ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); }
    ctx.fill(); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    if (z.kind === 'wrecks') for (const w of g.world.wrecks) if (Math.hypot(w.x - z.x, w.y - z.y) <= z.r) dashRing(ctx, w.x, w.y, d.shellR!, `rgba(255,90,60,${0.5 + pulse * 0.5})`, 3, [6, 6], 0);
    if (pend) { // countdown sweep
      ctx.strokeStyle = mine ? '#ffe066' : '#ff6a4a'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(z.x, z.y, 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
    } else if (z.kind === 'gunship') circling(ctx, z, 46, 1.1, 0, z.owner);
    return;
  }
  if (pend) { // help on its way (theirs too: a chance to be there first)
    const k = 1 - (z.start - tick) / (d.delay * 20);
    if (friend || g.seesPoint(z.x, z.y)) dashRing(ctx, z.x, z.y, z.kind === 'airlift' || z.kind === 'aircover' ? z.r : 40 - k * 20, mine ? 'rgba(255,224,102,0.85)' : friend ? 'rgba(160,220,255,0.85)' : 'rgba(255,110,80,0.85)', 3, [6, 6], 0);
    return;
  }
  const left = (z.end - tick) / 20, fade = Math.max(0, Math.min(1, left / 1.5, (tick - z.start) / 10 + 0.2));
  if (z.kind === 'flare' || z.kind === 'spy') {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.16 * fade;
    ctx.drawImage(tinted('#ffd9a0'), z.x - z.r, z.y - z.r, z.r * 2, z.r * 2);
    if (z.kind === 'flare') { ctx.globalAlpha = (0.7 + 0.3 * Math.sin(time * 20)) * fade; ctx.drawImage(tinted('#fff2c0'), z.x - 24, z.y - 24, 48, 48); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (z.kind === 'spy') circling(ctx, z, 17, 0.7, z.id, z.owner);
    return;
  }
  if (z.kind === 'screen' || z.kind === 'ambush') { dustCloud(ctx, z.x, z.y, z.r, '205,180,140', 0.55 * fade, 0.15); return; }
  if (z.kind === 'storm') dustCloud(ctx, z.x, z.y, z.r, '190,140,80', 0.34 * fade, 0.9);
  if (z.kind === 'dome') { // half a ball of glass; it thins out as it soaks up damage
    const rgb = glowOf(z.owner).rgb, k = 0.35 + 0.65 * (1 - z.n / SIDE_POWER.dome), a = (0.13 + 0.05 * Math.sin(time * 2)) * k * fade;
    ctx.strokeStyle = `rgba(${rgb},${(0.6 * k * fade).toFixed(3)})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.stroke();
    upright(ctx, z.x, z.y, 0);
    const half = () => { ctx.beginPath(); if (VIEW.iso) { ctx.arc(z.x, z.y, z.r, Math.PI, 0); ctx.ellipse(z.x, z.y, z.r, z.r * 0.5, 0, 0, Math.PI); } else ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.closePath(); };
    const gr = ctx.createRadialGradient(z.x, z.y, z.r * 0.3, z.x, z.y, z.r); gr.addColorStop(0, `rgba(${rgb},0.02)`); gr.addColorStop(1, `rgba(${rgb},${(a * 1.9).toFixed(3)})`);
    ctx.fillStyle = gr; half(); ctx.fill(); ctx.strokeStyle = `rgba(${rgb},${Math.min(1, a * 3).toFixed(3)})`; ctx.lineWidth = 1.5; half(); ctx.stroke();
    pill(ctx, z.x, z.y - (VIEW.iso ? z.r : z.r + 10), String(Math.ceil(SIDE_POWER.dome - z.n)), '#bee1ff'); ground(ctx);
    return;
  }
  const col = POWER_COL[z.kind]; if (!col) return;
  if (z.kind === 'stasis') { ctx.fillStyle = `rgba(${col},${0.12 * fade})`; ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2); ctx.fill(); }
  dashRing(ctx, z.x, z.y, z.r, `rgba(${col},${0.8 * fade})`, 3, [14, 8], -time * 30);
  if (z.kind === 'repair') { const p = (time * 0.8) % 1; ctx.strokeStyle = `rgba(${col},${(1 - p) * 0.5 * fade})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(z.x, z.y, z.r * p, 0, Math.PI * 2); ctx.stroke(); }
  if (z.kind === 'aircover') for (const k of [0, Math.PI]) circling(ctx, z, 24, 1.8, k, z.owner);
}
// ---------- superweapons on the map ----------
// the area one of them will hit: a circle, or a lane with an arrow
function superMark(ctx: CanvasRenderingContext2D, side: Side, x: number, y: number, dx: number, dy: number, rgb: string, a: number, label: string, fill = 0.12) {
  const d = SUPERS[side], L = SUPER_FX.lane.len;
  setZ(x, y); ground(ctx); ctx.setLineDash([14, 9]); ctx.lineDashOffset = -time * 30; ctx.lineWidth = 3.5; ctx.strokeStyle = `rgba(${rgb},${a})`; ctx.fillStyle = `rgba(${rgb},${fill})`;
  if (d.aim === 'lane') { ctx.beginPath(); for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ctx.lineTo(x + dx * p * L / 2 - dy * q * d.r, y + dy * p * L / 2 + dx * q * d.r); ctx.closePath(); }
  else { ctx.beginPath(); ctx.arc(x, y, d.r, 0, Math.PI * 2); }
  ctx.fill(); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
  if (d.aim === 'lane') for (let i = -2; i <= 2; i++) { const k = i * L / 6 + (time * 60) % (L / 6) - L / 12, w = d.r * 0.4, X = x + dx * k, Y = y + dy * k; ctx.beginPath(); ctx.moveTo(X - dx * w - dy * w, Y - dy * w + dx * w); ctx.lineTo(X, Y); ctx.lineTo(X - dx * w + dy * w, Y - dy * w - dx * w); ctx.stroke(); }
  if (side === 'elders') { ctx.beginPath(); ctx.arc(x, y, SUPER_FX.maw.eat, 0, Math.PI * 2); ctx.stroke(); }
  if (label) { upright(ctx, x, y, 0); ctx.font = 'bold 30px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(label, x, y); ctx.fillStyle = `rgb(${rgb})`; ctx.fillText(label, x, y); }
  ground(ctx); clearZ(ctx);
}
// a crack in the ground from a to b, as far as k (0..1); the same every frame
function crack(ctx: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, k: number, a: number) {
  const L = Math.hypot(bx - ax, by - ay) || 1, n = Math.max(3, Math.floor(L / 34)), nx = -(by - ay) / L, ny = (bx - ax) / L, m = Math.floor(n * k), off = (i: number) => (i <= 0 || i >= n ? 0 : (hash01(i * 7 + Math.floor(ax)) - 0.5) * 34);
  const line = () => { ctx.beginPath(); for (let i = 0; i <= m; i++) { const t = i / n, o = off(i); ctx.lineTo(ax + (bx - ax) * t + nx * o, ay + (by - ay) * t + ny * o); } ctx.stroke(); };
  ctx.lineJoin = 'round'; ctx.strokeStyle = `rgba(120,90,55,${0.6 * a})`; ctx.lineWidth = 11; line(); ctx.strokeStyle = `rgba(22,14,8,${0.95 * a})`; ctx.lineWidth = 5; line();
  for (let i = 2; i < m; i += 3) { const t = i / n, x = ax + (bx - ax) * t + nx * off(i), y = ay + (by - ay) * t + ny * off(i), q = hash01(i * 3) < 0.5 ? -1 : 1; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + nx * q * 26 + (bx - ax) / L * 14, y + ny * q * 26 + (by - ay) / L * 14); ctx.stroke(); }
}
function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, string][]) {
  const gr = ctx.createRadialGradient(x, y, 0, x, y, r); for (const [k, c] of stops) gr.addColorStop(k, c); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}
let windAt = { id: 0, x: 0, y: 0 };
function drawShot(ctx: CanvasRenderingContext2D, s: Shot, g: Game) {
  const t = g.world.tick, pend = t < s.start, mine = s.owner === g.me, friend = g.world.isAlly(s.owner, g.me), rgb = mine ? '255,224,102' : friend ? '160,220,255' : '255,90,60';
  const k = pend ? 1 - (s.start - t) / SUPER.delay : 1, age = (t - s.start) / 20, left = (s.end - t) / 20, fade = Math.max(0, Math.min(1, age / 0.4 + 0.1, left / 1.2)), d = SUPERS[s.side];
  if (s.side === 'ashen') crack(ctx, s.ox, s.oy, s.x, s.y, pend ? k : 1, pend ? 1 : Math.min(1, left / 6));
  // the warning stays until the last rod or rocket is down
  if (pend || d.aim === 'rods' || d.aim === 'lane') {
    const secs = Math.ceil((s.start - t) / g.hz);
    s.pts.forEach((p, i) => { if (pend || d.aim === 'lane' || i >= s.n) superMark(ctx, s.side, p.x, p.y, s.dx, s.dy, rgb, 0.7 + 0.3 * Math.sin(time * 8), pend ? String(secs) : '', 0.08 + k * 0.14); });
  }
  if (pend && s.side === 'shards') for (let i = 0; i < 4; i++) { const q = (time * (0.5 + k) + i / 4) % 1; setZ(s.x, s.y); ground(ctx); ctx.strokeStyle = `rgba(215,238,255,${q * 0.8 * k})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (1 - q), 0, Math.PI * 2); ctx.stroke(); }
  // rods and rockets still in the air
  if (d.aim === 'rods' || d.aim === 'lane') for (let n = s.n; n < s.n + 8; n++) {
    const p = g.world.rodAt(s, n); if (!p) break;
    const T = s.side === 'us' ? 10 : 16, h = (p.at - t) / T; if (h > 1 || h < 0) continue;
    const from = s.side === 'us' ? 900 : 620, H = h * from; setZ(p.x, p.y);
    ground(ctx); disc(ctx, p.x, p.y, 46 * (1.2 - h), [[0, `rgba(0,0,0,${0.5 * (1 - h)})`], [1, 'rgba(0,0,0,0)']]);
    upright(ctx, p.x, p.y, 0); const y = p.y - (VIEW.iso ? H : H * 0.5), lean = s.side === 'us' ? 0 : H * 0.35;
    const gr = ctx.createLinearGradient(0, y - 200, 0, y); gr.addColorStop(0, 'rgba(255,240,200,0)'); gr.addColorStop(1, s.side === 'us' ? 'rgba(255,255,255,0.95)' : 'rgba(255,190,110,0.9)');
    ctx.strokeStyle = gr; ctx.lineWidth = s.side === 'us' ? 9 : 5; ctx.beginPath(); ctx.moveTo(p.x - lean - (s.side === 'us' ? 0 : 60), y - 200); ctx.lineTo(p.x - lean, y); ctx.stroke();
    ctx.strokeStyle = s.side === 'us' ? '#3b4048' : '#5c6b46'; ctx.lineWidth = s.side === 'us' ? 6 : 4; ctx.beginPath(); ctx.moveTo(p.x - lean, y - (s.side === 'us' ? 46 : 20)); ctx.lineTo(p.x - lean, y); ctx.stroke();
    ground(ctx); clearZ(ctx);
  }
  if (pend) { clearZ(ctx); return; }
  setZ(s.x, s.y); ground(ctx);
  switch (s.side) {
    case 'ashen': { // the hole, and the fumes over it
      const o = Math.min(1, left / 4);
      disc(ctx, s.x, s.y, s.r * 0.94, [[0, `rgba(12,8,5,${0.92 * o})`], [0.62, `rgba(34,23,14,${0.85 * o})`], [0.86, `rgba(96,70,42,${0.65 * o})`], [1, 'rgba(120,90,55,0)']]);
      for (let i = 0; i < 16; i++) { const a = i * 0.3927 + hash01(i + s.id) * 0.3, q = s.r * (0.74 + hash01(i * 3 + s.id) * 0.2), w = 9 + hash01(i * 5) * 12; ctx.fillStyle = `rgba(${i % 2 ? '110,82,52' : '78,58,38'},${o})`; poly(ctx, s.x + Math.cos(a) * q, s.y + Math.sin(a) * q, w, 5, i); ctx.fill(); }
      dustCloud(ctx, s.x, s.y, s.r, '150,190,70', 0.26 * fade, 0.18);
      break;
    }
    case 'android': { // the swarm: a grey haze full of small bright machines going round
      disc(ctx, s.x, s.y, s.r, [[0, `rgba(30,32,36,${0.5 * fade})`], [0.7, `rgba(60,62,68,${0.42 * fade})`], [1, 'rgba(60,62,68,0)']]);
      dashRing(ctx, s.x, s.y, s.r, `rgba(255,90,72,${0.8 * fade})`, 3, [14, 8], -time * 40);
      for (let i = 0; i < 150; i++) {
        const h = hash01(i + 3), a = i * 2.4 + time * (1.4 + h * 2.2) * (i % 2 ? 1 : -1), q = Math.sqrt(hash01(i * 7)) * s.r, x = s.x + Math.cos(a) * q, y = s.y + Math.sin(a) * q, hi = 10 + 50 * (0.5 + 0.5 * Math.sin(time * 5 * h + i));
        ground(ctx, hi); ctx.fillStyle = i % 3 ? `rgba(225,228,232,${0.95 * fade})` : `rgba(255,90,72,${fade})`; ctx.fillRect(x - 2, y - 2, 4, 4);
      }
      break;
    }
    case 'elders': { // a pit with teeth; the sand runs into it in a spiral
      disc(ctx, s.x, s.y, s.r, [[0, `rgba(20,5,30,${0.75 * fade})`], [0.45, `rgba(70,30,90,${0.4 * fade})`], [1, 'rgba(120,70,150,0)']]);
      ctx.lineCap = 'round';
      for (let i = 0; i < 7; i++) { ctx.strokeStyle = `rgba(${i % 2 ? '205,140,255' : '225,195,150'},${0.5 * fade})`; ctx.lineWidth = 4; ctx.beginPath(); for (let j = 0; j <= 14; j++) { const q = 1 - j / 14, a = i * 0.8976 - time * 2.2 + (1 - q) * 3.4; ctx.lineTo(s.x + Math.cos(a) * q * s.r, s.y + Math.sin(a) * q * s.r); } ctx.stroke(); }
      const e = SUPER_FX.maw.eat * fade; disc(ctx, s.x, s.y, e, [[0, 'rgba(6,0,10,1)'], [0.75, 'rgba(24,6,34,0.97)'], [1, 'rgba(120,50,160,0.5)']]);
      for (let i = 0; i < 16; i++) { // the teeth close and open
        const a = i * Math.PI / 8 + time * 0.3, w = 0.16, bite = 0.5 + 0.16 * Math.sin(time * 6 + i % 2 * 3); ctx.fillStyle = i % 2 ? '#e9dcc0' : '#cbb893'; ctx.beginPath();
        ctx.moveTo(s.x + Math.cos(a - w) * e, s.y + Math.sin(a - w) * e); ctx.lineTo(s.x + Math.cos(a) * e * bite, s.y + Math.sin(a) * e * bite); ctx.lineTo(s.x + Math.cos(a + w) * e, s.y + Math.sin(a + w) * e); ctx.fill();
      }
      break;
    }
    case 'veil': { // the funnel: rings of dust, wider the higher they are, swaying
      const w0 = windAt.id === s.id ? windAt : (windAt = { id: s.id, x: s.x, y: s.y }); w0.x += (s.x - w0.x) * 0.25; w0.y += (s.y - w0.y) * 0.25; // glide between the ticks
      const x0 = w0.x, y0 = w0.y;
      disc(ctx, x0, y0, s.r, [[0, `rgba(120,95,60,${0.55 * fade})`], [0.7, `rgba(190,155,105,${0.4 * fade})`], [1, 'rgba(200,170,120,0)']]);
      dashRing(ctx, x0, y0, s.r, `rgba(${mine || friend ? '95,240,220' : '255,110,80'},${0.75 * fade})`, 3, [18, 10], -time * 90);
      if (mine && g.steering()) { ctx.strokeStyle = 'rgba(95,240,220,0.8)'; ctx.lineWidth = 3; ctx.setLineDash([8, 8]); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(s.tx, s.ty); ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(s.tx, s.ty, 14, 0, Math.PI * 2); ctx.stroke(); }
      const N = 22, tall = 300;
      for (let i = 0; i < N; i++) {
        const q = i / (N - 1), r = s.r * (0.2 + 0.75 * q * q + 0.1 * q), sway = Math.sin(time * 2.2 - q * 3) * 26 * q; upright(ctx, x0, y0, 0);
        const y = y0 - q * tall * (VIEW.iso ? 1 : 0.55), x = x0 + sway, a = (0.42 - q * 0.2) * fade; ctx.fillStyle = `rgba(${150 + q * 45 | 0},${122 + q * 40 | 0},${82 + q * 40 | 0},${a})`; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.36, 0, 0, Math.PI * 2); ctx.fill();
        const b = time * (9 - q * 4) + i; ctx.strokeStyle = `rgba(${i % 3 ? '245,225,185' : '95,240,220'},${(0.75 - q * 0.35) * fade})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.36, 0, b, b + 1.7); ctx.stroke();
      }
      for (let i = 0; i < 26; i++) { const h = hash01(i * 11), q = (h + time * 0.4) % 1, a = time * (5 + h * 4) + i, r = s.r * (0.3 + 0.8 * q); upright(ctx, x0, y0, 0); ctx.fillStyle = `rgba(70,52,34,${(1 - q) * fade})`; const w = 3 + h * 5; ctx.fillRect(x0 + Math.cos(a) * r, y0 - q * tall * 0.8 + Math.sin(a) * r * 0.36, w, w); }
      break;
    }
  }
  ground(ctx); clearZ(ctx);
}
// what commander powers are doing to a unit: up to three coloured arcs round its feet, turning
const MARKS: [keyof Ent, string][] = [['rallyT', '#ffc850'], ['bloodT', '#ff465a'], ['clockT', '#ff8a3c'], ['mirrorT', '#e8f4ff'], ['overT', '#7fd4ff'], ['dashT', '#5ff0dc'], ['howlT', '#b07cff'], ['quakeT', '#c79a5a'], ['dimT', '#d9a86a']];
function powerMarks(ctx: CanvasRenderingContext2D, u: Ent, x: number, y: number) {
  let n = 0;
  for (const [k, col] of MARKS) if ((u[k] as number) > 0 && n < 3) {
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.globalAlpha = Math.min(1, (u[k] as number) / 12);
    for (let i = 0; i < 3; i++) { const a = time * (n % 2 ? -2 : 2) + i * 2.094; ctx.beginPath(); ctx.arc(x, y, u.radius + 6 + n * 5, a, a + 1.1); ctx.stroke(); }
    ctx.globalAlpha = 1; n++;
  }
}
// a piece of the Elders' Bone wall: ribs and spikes that push up out of the ground, and sink again at the end
function drawBoneWall(ctx: CanvasRenderingContext2D, b: Ent) {
  const age = SIDE_POWER.wall.life - b.dieT, up = Math.max(0.05, Math.min(1, age / 10, b.dieT / 16)), r = b.radius;
  ground(ctx); ctx.fillStyle = 'rgba(40,28,20,0.45)'; ctx.beginPath(); ctx.arc(b.x, b.y, r * 1.05, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 7; i++) {
    const h = hash01(b.id * 7 + i), a = i * 2.4, x = b.x + Math.cos(a) * r * 0.62 * (i ? 1 : 0), y = b.y + Math.sin(a) * r * 0.62 * (i ? 1 : 0), tall = (VIEW.iso ? 26 + h * 22 : 9 + h * 6) * up, lean = (h - 0.5) * 16, w = 6 + h * 3;
    upright(ctx, x, y, 0);
    ctx.fillStyle = i % 2 ? '#e6dcc4' : '#cfc2a4'; ctx.strokeStyle = '#6d5f49'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x - w * 0.7 + lean * 0.3, y - tall * 0.6, x + lean, y - tall); ctx.quadraticCurveTo(x + w * 0.9 + lean * 0.3, y - tall * 0.5, x + w, y); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ground(ctx);
}
// where an APC would put a bunker: its footprint, yellow if it can go there, red if not
function drawBunkerAim(ctx: CanvasRenderingContext2D, x: number, y: number, ok: boolean, kind: string) {
  ground(ctx);
  const r = BLDS[kind].radius;
  ctx.setLineDash([8, 6]); ctx.lineDashOffset = -time * 25; ctx.lineWidth = 2.5;
  ctx.strokeStyle = ok ? '#ffe066' : '#ff6a5a'; ctx.fillStyle = ok ? 'rgba(255,224,102,0.18)' : 'rgba(255,90,74,0.18)';
  roundRect(ctx, x - r, y - r, r * 2, r * 2, 5); ctx.fill(); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
  if (!ok) { ctx.strokeStyle = '#ff6a5a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - 8, y - 8); ctx.lineTo(x + 8, y + 8); ctx.moveTo(x + 8, y - 8); ctx.lineTo(x - 8, y + 8); ctx.stroke(); }
}
// aiming preview at the cursor (green-ish = can call in here, grey = you have not seen this ground)
function drawAim(ctx: CanvasRenderingContext2D, g: Game, k: PowerKind, x: number, y: number, dir: number, ok: boolean) {
  ground(ctx);
  const d = powerOf(g.pl.side, k);
  ctx.setLineDash([10, 7]); ctx.lineDashOffset = -time * 25; ctx.lineWidth = 2.5;
  ctx.strokeStyle = ok ? '#ffe066' : 'rgba(255,255,255,0.6)'; ctx.fillStyle = ok ? 'rgba(255,224,102,0.12)' : 'rgba(255,255,255,0.08)';
  if (d.line) {
    const v = DIR8[dir], LEN = d.line.len, nb = d.line.bombs;
    strip(ctx, x, y, v[0], v[1], d.r, LEN); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    for (let i = 0; i < nb; i++) { const t = i / (nb - 1) - 0.5; ctx.beginPath(); ctx.arc(x + v[0] * LEN * t, y + v[1] * LEN * t, 7, 0, Math.PI * 2); ctx.stroke(); }
    // arrow: the direction the jets fly
    const ex = x - v[0] * (LEN / 2 + d.r + 10), ey = y - v[1] * (LEN / 2 + d.r + 10);
    ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(ex - v[0] * 40, ey - v[1] * 40); ctx.lineTo(ex, ey);
    ctx.moveTo(ex - v[0] * 14 - v[1] * 10, ey - v[1] * 14 + v[0] * 10); ctx.lineTo(ex, ey); ctx.lineTo(ex - v[0] * 14 + v[1] * 10, ey - v[1] * 14 - v[0] * 10); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(x, y, d.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    if (d.turns) { // the row it puts down, across the way the player points it
      const v = DIR8[dir], W = SIDE_POWER.wall, n = k === 'wall' ? W.n : 2, gap = k === 'wall' ? W.gap : SIDE_POWER.trenchGap * 2;
      ctx.lineWidth = 3; for (let i = 0; i < n; i++) { const q = (i - (n - 1) / 2) * gap; ctx.beginPath(); ctx.arc(x - v[1] * q, y + v[0] * q, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
    if (k === 'scrap' || k === 'wrecks') for (const w of g.world.wrecks) if (g.seesPoint(w.x, w.y)) { // every wreck it could use
      const on = Math.hypot(w.x - x, w.y - y) <= d.r; ctx.strokeStyle = on ? '#ffe066' : 'rgba(255,255,255,0.5)'; ctx.lineWidth = on ? 4 : 2; ctx.beginPath(); ctx.arc(w.x, w.y, 24, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.lineDashOffset = 0;
}

// ======================================================================================
// Day and night (draw-only). The scene is drawn as by day, then graded: colour drains, a light map
// (dark ambient + every lamp, headlight and flash added together) is multiplied over it, and finally
// window panes, lamp bulbs and muzzle flashes are added on top so they glow.
// ======================================================================================
let DN: DayNight = { phase: 0.31, elev: 1, sun: { x: 0.85, y: 0.2 }, shadowA: 1, tint: [255, 255, 255], desat: 0, lights: 0, label: 'Day' };
const emissive: { q: Pt[]; c: string }[] = []; // screen-space quads (screenT) of lit windows, this frame
let lightCv: HTMLCanvasElement | null = null, lightCx: CanvasRenderingContext2D | null = null;
function hash01(n: number) { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); }

function litWindows(b: Ent, pts: Pt[], H: number) {
  const c = centroid(pts), n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], e = pts[(i + 1) % n];
    const mx = (a.x + e.x) / 2 - c.x, my = (a.y + e.y) / 2 - c.y;
    let nx = e.y - a.y, ny = -(e.x - a.x); if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
    if (proj(nx, ny).y <= 0) continue;
    const L = Math.hypot(e.x - a.x, e.y - a.y), cnt = Math.floor((L - 8) / 13);
    for (let j = 0; j < cnt; j++) {
      const lit = hash01(b.id * 97 + i * 13 + j) < 0.7; if (!lit) continue;
      const t0 = (8 + j * 13) / L, t1 = t0 + 5.5 / L;
      const x0 = a.x + (e.x - a.x) * t0, y0 = a.y + (e.y - a.y) * t0, x1 = a.x + (e.x - a.x) * t1, y1 = a.y + (e.y - a.y) * t1;
      const lo = H * 0.2, hi = H * 0.4;
      const warm = hash01(b.id + j * 7 + i) < 0.75;
      emissive.push({ q: [scr(x0, y0, lo), scr(x1, y1, lo), scr(x1, y1, hi), scr(x0, y0, hi)], c: warm ? '255,206,120' : '190,225,255' });
    }
  }
}

function nightPass(ctx: CanvasRenderingContext2D, g: Game, units: Ent[], blds: Ent[], towers: Ent[], pos: Map<number, { x: number; y: number }>, dpr: number, w: number, h: number, dt: number) {
  const W = Math.round(w * dpr), Hh = Math.round(h * dpr);
  // 1. drain the colour
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (DN.desat > 0.01) { ctx.globalCompositeOperation = 'saturation'; ctx.fillStyle = `rgba(128,128,128,${DN.desat.toFixed(3)})`; ctx.fillRect(0, 0, w, h); ctx.globalCompositeOperation = 'source-over'; }
  // 2. the light map: ambient sky colour, plus every light source added on
  if (!lightCv) { lightCv = document.createElement('canvas'); lightCx = lightCv.getContext('2d')!; }
  if (lightCv.width !== W || lightCv.height !== Hh) { lightCv.width = W; lightCv.height = Hh; }
  const L = lightCx!;
  L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'source-over';
  L.fillStyle = `rgb(${DN.tint.map(v => Math.round(v)).join(',')})`; L.fillRect(0, 0, W, Hh);
  const k = DN.lights;
  if (k > 0.01) {
    L.globalCompositeOperation = 'lighter';
    const at = (lift: number) => { ground(ctx, lift); L.setTransform(ctx.getTransform()); };
    const pool = (x: number, y: number, r: number, col: string, a: number) => {
      const gr = L.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${col},${a.toFixed(3)})`); gr.addColorStop(0.45, `rgba(${col},${(a * 0.45).toFixed(3)})`); gr.addColorStop(1, `rgba(${col},0)`);
      L.fillStyle = gr; L.beginPath(); L.arc(x, y, r, 0, Math.PI * 2); L.fill();
    };
    const cone = (x: number, y: number, ang: number, len: number, half: number, col: string, a: number) => {
      const gr = L.createRadialGradient(x, y, 0, x, y, len); gr.addColorStop(0, `rgba(${col},${a.toFixed(3)})`); gr.addColorStop(0.5, `rgba(${col},${(a * 0.5).toFixed(3)})`); gr.addColorStop(1, `rgba(${col},0)`);
      L.fillStyle = gr; L.beginPath(); L.moveTo(x, y); L.arc(x, y, len, ang - half, ang + half); L.closePath(); L.fill();
    };
    // buildings: floodlit yards and a warm glow over the walls
    for (const b of blds) {
      if (!b.built) continue;
      at(0); pool(b.x, b.y, b.radius * 2.6, '255,214,150', 0.55 * k);
      at(bldH(b) * 0.6); pool(b.x, b.y, b.radius * 1.5, '255,226,180', 0.5 * k);
    }
    for (const t of towers) { at(0); pool(t.x, t.y, 70, t.owner >= 0 ? '255,170,140' : '200,210,255', 0.35 * k); }
    // units: headlights and weapon lights pointing where they face; aircraft sweep a searchlight on the ground
    for (const u of units) {
      const p = pos.get(u.id)!, cls = UNITS[u.kind].cls, ang = Math.atan2(u.fy, u.fx), fx = Math.cos(ang), fy = Math.sin(ang);
      at(0);
      if (cls === 'veh') {
        const big = u.kind === 'carrier' ? 2 : 1, len = (BIG_HULL.has(u.kind) ? 210 : 175) * big;
        cone(p.x + fx * u.radius * 0.8, p.y + fy * u.radius * 0.8, ang, len, 0.34, '255,236,196', 0.95 * k);
        pool(p.x, p.y, u.radius * 2.2, '255,220,170', 0.35 * k);
      } else if (cls === 'inf') {
        cone(p.x + fx * 6, p.y + fy * 6, ang, 85, 0.3, '235,240,255', 0.6 * k);
        pool(p.x, p.y, 24, '230,236,255', 0.25 * k);
      } else { // air: a searchlight swinging slowly ahead of it on the ground
        const sw = Math.sin(time * 0.8 + u.id) * 0.5, d = 70;
        pool(p.x + Math.cos(ang + sw) * d, p.y + Math.sin(ang + sw) * d, 58, '235,242,255', 0.85 * k);
        at(unitH(u)); pool(p.x, p.y, u.radius * 2, '220,230,255', 0.35 * k);
      }
    }
  }
  // flashes and fires light up the night around them (any time the scene is graded, strongest at night)
  ground(ctx, VIEW.iso ? 9 : 0); L.setTransform(ctx.getTransform()); L.globalCompositeOperation = 'lighter';
  const fk = Math.min(1, 0.3 + k);
  lightParticles((x, y, r, a, hot) => {
    const gr = L.createRadialGradient(x, y, 0, x, y, r); const col = hot ? '255,232,180' : '255,160,80';
    gr.addColorStop(0, `rgba(${col},${(a * fk).toFixed(3)})`); gr.addColorStop(1, `rgba(${col},0)`);
    L.fillStyle = gr; L.beginPath(); L.arc(x, y, r, 0, Math.PI * 2); L.fill();
  });
  L.globalCompositeOperation = 'source-over';
  // 3. multiply the light map over the scene
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(lightCv, 0, 0); ctx.globalCompositeOperation = 'source-over';
  if (k < 0.02) return;
  // 4. things that glow: window panes, headlight and lamp bulbs, muzzle flashes and fires
  ctx.globalCompositeOperation = 'lighter';
  if (emissive.length) {
    screenT(ctx);
    for (const e of emissive) { ctx.fillStyle = `rgba(${e.c},${(0.9 * k).toFixed(3)})`; polyPts(ctx, e.q); ctx.fill(); }
  }
  const gl = glowImg();
  for (const u of units) {
    const p = pos.get(u.id)!, cls = UNITS[u.kind].cls; if (cls === 'inf') continue;
    const ang = Math.atan2(u.fy, u.fx), fx = Math.cos(ang), fy = Math.sin(ang), r = u.radius;
    ground(ctx, unitH(u) * (cls === 'air' ? 1 : 0.6));
    ctx.globalAlpha = 0.85 * k;
    if (cls === 'veh') for (const sd of [-1, 1]) { const x = p.x + fx * r * 0.85 - fy * r * 0.42 * sd, y = p.y + fy * r * 0.85 + fx * r * 0.42 * sd; ctx.drawImage(gl, x - 5, y - 5, 10, 10); ctx.fillStyle = '#fffbe8'; ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    else { const blink = (time * 1.2 + u.id * 0.3) % 1 < 0.12; ctx.fillStyle = blink ? '#ff5040' : 'rgba(255,80,60,0.5)'; ctx.beginPath(); ctx.arc(p.x - fx * r * 0.8, p.y - fy * r * 0.8, blink ? 2.6 : 1.6, 0, Math.PI * 2); ctx.fill(); }
  }
  for (const b of blds) if (b.built) { // a red beacon on each roof, blinking slowly
    ground(ctx, bldH(b) + 6); const on = (time * 0.7 + b.id * 0.21) % 1 < 0.5;
    ctx.globalAlpha = (on ? 0.95 : 0.35) * k; ctx.drawImage(gl, b.x - 7, b.y - 7, 14, 14);
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ground(ctx, VIEW.iso ? 9 : 0); drawFlashes(ctx, k);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawHighLights(ctx, SCR, RS.z, k); drawBoomNight(ctx, BSCR, RS.z, k); ground(ctx);
  void dt;
}

// The sky at the far (top) edge of the 3D view: a band of sky colour, the sun or moon where it really is.
// Its left/right place follows the camera's turn; its height follows the sun's (low sun sits on the edge,
// high sun is above the screen and only its glare shows). Stars come out at night. Behind the camera = not shown.
const STARS = Array.from({ length: 70 }, (_, i) => ({ x: hash01(i * 3.1 + 1), y: hash01(i * 7.7 + 2), s: hash01(i * 1.3 + 5) }));
function skyCol(e: number): [number, number, number] {
  if (e > 0.25) return [150, 190, 230];
  if (e > 0.02) { const k = (e - 0.02) / 0.23; return [255 + (150 - 255) * k, 170 + (190 - 170) * k, 110 + (230 - 110) * k]; }
  if (e > -0.15) { const k = (e + 0.15) / 0.17; return [70 + (255 - 70) * k, 60 + (150 - 60) * k, 120 + (100 - 120) * k]; }
  return [24, 32, 60];
}
function drawSky(ctx: CanvasRenderingContext2D, dpr: number, w: number, h: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const night = DN.elev < 0;
  const body = night ? { e: Math.min(0.55, -DN.elev * 0.9), x: -0.55, y: -0.83 } : { e: DN.elev, x: -DN.sun.x, y: -DN.sun.y }; // toward the sun / moon, world
  if (night) { const m = Math.hypot(DN.sun.x, DN.sun.y) || 1; body.x = -DN.sun.x / m; body.y = -DN.sun.y / m; }
  const sp = proj(body.x, body.y), L = Math.hypot(sp.x, sp.y) || 1;
  const ang = Math.atan2(sp.x / L, -sp.y / L); // 0 = straight ahead (up the screen), + = to the right
  const band = h * 0.22, [r, g2, b] = skyCol(DN.elev);
  // sky band, brighter toward the sun or moon
  const gr = ctx.createLinearGradient(0, 0, 0, band);
  gr.addColorStop(0, `rgba(${r | 0},${g2 | 0},${b | 0},${night ? 0.75 : 0.35})`); gr.addColorStop(1, `rgba(${r | 0},${g2 | 0},${b | 0},0)`);
  ctx.fillStyle = gr; ctx.fillRect(0, 0, w, band);
  if (DN.lights > 0.3) { // stars
    ctx.fillStyle = '#fff';
    for (const st of STARS) { ctx.globalAlpha = (DN.lights - 0.3) * (0.3 + 0.7 * st.s) * (1 - st.y); ctx.fillRect(st.x * w, st.y * band * 0.8, st.s > 0.8 ? 2 : 1.2, st.s > 0.8 ? 2 : 1.2); }
    ctx.globalAlpha = 1;
  }
  if (Math.abs(ang) > 1.25) return; // behind the camera or off to the side: out of view
  const x = w / 2 + Math.tan(ang) * w * 0.42;
  const y = night ? 70 - body.e * 90 : 60 - body.e * 220;
  const R = night ? 16 : 24;
  ctx.globalCompositeOperation = 'lighter';
  const glare = ctx.createRadialGradient(x, y, 0, x, y, night ? 140 : 320);
  const gc = night ? '170,190,255' : DN.elev < 0.15 ? '255,170,90' : '255,240,200';
  glare.addColorStop(0, `rgba(${gc},${night ? 0.35 : 0.6})`); glare.addColorStop(0.3, `rgba(${gc},${night ? 0.12 : 0.22})`); glare.addColorStop(1, `rgba(${gc},0)`);
  ctx.fillStyle = glare; ctx.fillRect(x - 330, Math.max(0, y - 330), 660, 660);
  ctx.globalCompositeOperation = 'source-over';
  if (y + R < 0) return;
  if (night) { // a moon with its dark side
    ctx.fillStyle = '#eef2ff'; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(150,160,190,0.55)'; ctx.beginPath(); ctx.arc(x - R * 0.25, y + R * 0.2, R * 0.22, 0, Math.PI * 2); ctx.arc(x + R * 0.35, y - R * 0.3, R * 0.15, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = DN.elev < 0.15 ? '#ffd38a' : '#fffaf0'; ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fill();
  }
}
