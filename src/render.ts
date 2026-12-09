// Canvas renderer: placeholder shapes in team colours. Assets.getSprite(key) overrides any shape.

import { Game } from './game';
import { Ent } from './sim';
import { UNITS, BLDS, RULES, TEAM_COLORS } from './data';
import { Assets } from './assets';

const DARK = ['#173a6b', '#6b2a17', '#174d2e', '#5c4c10'];
const NEUTRAL = '#b9b9ad';

export interface Overlay { box: { x0: number; y0: number; x1: number; y1: number } | null; paintR: number; cursor: boolean }

export function render(ctx: CanvasRenderingContext2D, g: Game, alpha: number, ov: Overlay, dpr: number) {
  const { w, h } = g.view; const z = g.cam.zoom;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1a1d17'; ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2); ctx.scale(z, z); ctx.translate(-g.cam.x, -g.cam.y);
  const m = g.world.map;

  // ground
  ctx.fillStyle = '#2c3326'; ctx.fillRect(0, 0, m.w, m.h);
  ctx.strokeStyle = 'rgba(255,255,255,0.035)'; ctx.lineWidth = 2 / z;
  ctx.beginPath();
  for (let x = 0; x <= m.w; x += 100) { ctx.moveTo(x, 0); ctx.lineTo(x, m.h); }
  for (let y = 0; y <= m.h; y += 100) { ctx.moveTo(0, y); ctx.lineTo(m.w, y); }
  ctx.stroke();
  // centre fault line decoration
  if (m.name === 'Fault Line') { ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 18; ctx.beginPath(); ctx.moveTo(m.w / 2 - 300, 0); ctx.lineTo(m.w / 2 - 80, m.h / 2 - 300); ctx.moveTo(m.w / 2 + 80, m.h / 2 + 300); ctx.lineTo(m.w / 2 + 300, m.h); ctx.stroke(); }
  else { ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 18; ctx.beginPath(); ctx.moveTo(m.w / 2, 420); ctx.lineTo(m.w / 2, m.h / 2 - 160); ctx.moveTo(m.w / 2, m.h / 2 + 160); ctx.lineTo(m.w / 2, m.h - 420); ctx.moveTo(420, m.h / 2); ctx.lineTo(m.w / 2 - 160, m.h / 2); ctx.moveTo(m.w / 2 + 160, m.h / 2); ctx.lineTo(m.w - 420, m.h / 2); ctx.stroke(); }

  // rocks
  for (const r of m.rocks) {
    ctx.fillStyle = '#3f3d36'; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#56534a'; ctx.fillRect(r.x + 6, r.y + 6, r.w - 12, r.h - 18);
    ctx.strokeStyle = '#211f1b'; ctx.lineWidth = 4; ctx.strokeRect(r.x, r.y, r.w, r.h);
  }

  const ents = [...g.world.ents.values()];
  // sites, towers, crates
  for (const e of ents) {
    if (e.type === 'site' && !e.taken) drawSite(ctx, e);
    else if (e.type === 'tower') drawTower(ctx, e);
    else if (e.type === 'crate') drawCrate(ctx, e);
  }
  // empty slots of own bases + rally line for the selected base
  for (const b of ents) if (b.type === 'bld' && b.slots.length && b.owner === g.me && b.built) {
    for (let i = 0; i < b.slots.length; i++) if (!b.slots[i]) {
      const p = g.world.slotPos(b, i);
      ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(160,200,255,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, 20, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(160,200,255,0.5)'; ctx.font = 'bold 20px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('+', p.x, p.y + 1);
    }
    if (g.selBld === b.id) {
      ctx.strokeStyle = 'rgba(255,224,102,0.7)'; ctx.setLineDash([10, 8]); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.rallyX, b.rallyY); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ffe066'; ctx.beginPath(); ctx.moveTo(b.rallyX, b.rallyY); ctx.lineTo(b.rallyX, b.rallyY - 30); ctx.lineTo(b.rallyX + 18, b.rallyY - 24); ctx.lineTo(b.rallyX, b.rallyY - 18); ctx.fill();
    }
  }
  // buildings
  for (const e of ents) if (e.type === 'bld') drawBld(ctx, g, e);
  // ground units, then shadows + air
  const units = ents.filter(e => e.type === 'unit');
  for (const u of units) if (UNITS[u.kind].cls !== 'air') drawUnit(ctx, g, u, alpha);
  for (const u of units) if (UNITS[u.kind].cls === 'air') drawUnit(ctx, g, u, alpha);

  // effects
  for (const f of g.fx) {
    const k = f.life / f.max;
    if (f.t === 'shot') {
      ctx.strokeStyle = f.color; ctx.globalAlpha = k; ctx.lineWidth = f.cls === 'veh' || f.cls === 'bld' ? 4 : f.cls === 'grenade' ? 5 : 2;
      ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke(); ctx.globalAlpha = 1;
    } else if (f.t === 'boom') {
      ctx.fillStyle = f.color; ctx.globalAlpha = k * 0.6;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.x2 * (1.2 - k * 0.6), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    } else if (f.t === 'ring') {
      ctx.strokeStyle = f.color; ctx.globalAlpha = k; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.x2 * (1.4 - k * 0.4), 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    } else if (f.t === 'text') {
      ctx.fillStyle = f.color; ctx.globalAlpha = k; ctx.font = 'bold 22px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(f.text!, f.x, f.y - 20 - (1 - k) * 30); ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  // screen-space overlays
  if (ov.box) {
    ctx.strokeStyle = '#9fffb0'; ctx.lineWidth = 1.5; ctx.fillStyle = 'rgba(159,255,176,0.12)';
    const x = Math.min(ov.box.x0, ov.box.x1), y = Math.min(ov.box.y0, ov.box.y1), bw = Math.abs(ov.box.x1 - ov.box.x0), bh = Math.abs(ov.box.y1 - ov.box.y0);
    ctx.fillRect(x, y, bw, bh); ctx.strokeRect(x, y, bw, bh);
  }
  if (ov.cursor) {
    const cx = w / 2, cy = h / 2;
    ctx.strokeStyle = g.targetMode ? '#ffe066' : '#ffffff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 24, cy); ctx.lineTo(cx - 8, cy); ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 24, cy); ctx.moveTo(cx, cy - 24); ctx.lineTo(cx, cy - 8); ctx.moveTo(cx, cy + 8); ctx.lineTo(cx, cy + 24); ctx.stroke();
    if (ov.paintR > 0) { ctx.strokeStyle = 'rgba(159,255,176,0.8)'; ctx.beginPath(); ctx.arc(cx, cy, ov.paintR, 0, Math.PI * 2); ctx.stroke(); }
    // hover hint
    const wpt = g.s2w(cx, cy); const e = g.entityAt(wpt.x, wpt.y, 34);
    if (e) { const s = g.w2s(e.x, e.y); ctx.strokeStyle = e.owner === g.me ? '#9fffb0' : e.owner >= 0 ? '#ff7a6a' : '#ffe066'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s.x, s.y, e.radius * z + 8, 0, Math.PI * 2); ctx.stroke(); }
  }
}

function sprite(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, size: number, fx = 1, fy = 0) {
  const img = Assets.getSprite(key); if (!img) return false;
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(fy, fx)); ctx.drawImage(img, -size / 2, -size / 2, size, size); ctx.restore();
  return true;
}

function drawSite(ctx: CanvasRenderingContext2D, e: Ent) {
  if (sprite(ctx, 'site', e.x, e.y, 90)) return;
  ctx.setLineDash([12, 8]); ctx.strokeStyle = 'rgba(220,220,200,0.55)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(e.x, e.y, 40, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(220,220,200,0.55)'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('EXPAND', e.x, e.y);
}

function drawTower(ctx: CanvasRenderingContext2D, t: Ent) {
  const col = t.owner >= 0 ? TEAM_COLORS[t.owner] : NEUTRAL;
  const R = RULES.towerRadius;
  ctx.fillStyle = t.owner >= 0 ? hexA(col, 0.10) : 'rgba(255,255,255,0.04)';
  ctx.beginPath(); ctx.arc(t.x, t.y, R, 0, Math.PI * 2); ctx.fill();
  ctx.setLineDash([8, 8]); ctx.strokeStyle = hexA(col, 0.6); ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
  // capture progress
  if (t.capOwner >= 0 && t.capProg > 0 && t.capProg < RULES.captureTicks) {
    ctx.strokeStyle = TEAM_COLORS[t.capOwner]; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(t.x, t.y, R - 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (t.capProg / RULES.captureTicks)); ctx.stroke();
  }
  if (sprite(ctx, 'tower', t.x, t.y, 70)) return;
  const s = t.value > 1 ? 1.35 : 1;
  ctx.fillStyle = '#26282a'; ctx.beginPath(); ctx.arc(t.x, t.y, 18 * s, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(t.x - 12 * s, t.y + 12 * s); ctx.lineTo(t.x, t.y - 26 * s); ctx.lineTo(t.x + 12 * s, t.y + 12 * s); ctx.moveTo(t.x - 7 * s, t.y); ctx.lineTo(t.x + 7 * s, t.y); ctx.stroke();
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(t.x, t.y - 28 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
  if (t.value > 1) { ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center'; ctx.fillText('×2', t.x, t.y + 40); }
}

function drawCrate(ctx: CanvasRenderingContext2D, c: Ent) {
  if (sprite(ctx, 'crate', c.x, c.y, 30)) return;
  ctx.fillStyle = '#d9a821'; ctx.fillRect(c.x - 11, c.y - 11, 22, 22);
  ctx.strokeStyle = '#6e520b'; ctx.lineWidth = 3; ctx.strokeRect(c.x - 11, c.y - 11, 22, 22);
  ctx.beginPath(); ctx.moveTo(c.x - 11, c.y - 11); ctx.lineTo(c.x + 11, c.y + 11); ctx.moveTo(c.x + 11, c.y - 11); ctx.lineTo(c.x - 11, c.y + 11); ctx.stroke();
}

function drawBld(ctx: CanvasRenderingContext2D, g: Game, b: Ent) {
  const col = TEAM_COLORS[b.owner] || NEUTRAL, dark = DARK[b.owner] || '#333';
  const d = BLDS[b.kind]; const r = b.radius;
  ctx.globalAlpha = b.built ? 1 : 0.55;
  if (g.selBld === b.id) { ctx.strokeStyle = '#9fffb0'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(b.x, b.y, r + 10, 0, Math.PI * 2); ctx.stroke(); }
  if (!sprite(ctx, b.kind, b.x, b.y, r * 2.4)) {
    ctx.fillStyle = dark; ctx.strokeStyle = col; ctx.lineWidth = 4;
    if (b.kind === 'hq' || b.kind === 'outpost') {
      poly(ctx, b.x, b.y, r, 6, Math.PI / 6); ctx.fill(); ctx.stroke();
      poly(ctx, b.x, b.y, r * 0.55, 6, Math.PI / 6); ctx.strokeStyle = hexA(col, 0.6); ctx.stroke();
    } else if (b.kind === 'turret') {
      ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (b.kind === 'pad') {
      poly(ctx, b.x, b.y, r * 1.1, 4, 0); ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.roundRect(b.x - r, b.y - r, r * 2, r * 2, 5); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#fff'; ctx.font = `bold ${b.kind === 'hq' ? 16 : 11}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(d.short, b.x, b.y + 1);
  }
  ctx.globalAlpha = 1;
  // construction or production progress
  const prog = !b.built ? b.prog / (d.time * 20) : b.queue.length ? b.prodT / (UNITS[b.queue[0]].time * 20) : -1;
  if (prog >= 0) {
    ctx.strokeStyle = b.built ? '#9fffb0' : '#ffe066'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(b.x, b.y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog); ctx.stroke();
    if (b.queue.length > 1) { ctx.fillStyle = '#9fffb0'; ctx.font = 'bold 12px system-ui'; ctx.fillText('+' + (b.queue.length - 1), b.x + r + 8, b.y - r); }
  }
  if (b.hp < b.maxHp || g.selBld === b.id) hpBar(ctx, b.x, b.y - r - 12, r * 2, b.hp / b.maxHp);
}

function drawUnit(ctx: CanvasRenderingContext2D, g: Game, u: Ent, alpha: number) {
  const d = UNITS[u.kind]; const p = g.drawPos(u, alpha); const x = p.x, y = p.y;
  const col = TEAM_COLORS[u.owner], dark = DARK[u.owner];
  const r = u.radius; const sel = g.sel.has(u.id);
  const ang = Math.atan2(u.fy, u.fx);
  if (d.cls === 'air') { ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(x + 10, y + 22, r, r * 0.6, 0, 0, Math.PI * 2); ctx.fill(); }
  if (sel) { ctx.strokeStyle = '#9fffb0'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(x, y + (d.cls === 'air' ? 22 : 3), r + 6, (r + 6) * 0.75, 0, 0, Math.PI * 2); ctx.stroke(); }
  if (u.buffT > 0) { ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 9, 0, Math.PI * 2); ctx.stroke(); }
  if (!sprite(ctx, u.kind, x, y, r * 2.6, u.fx, u.fy)) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = col; ctx.strokeStyle = dark; ctx.lineWidth = 2.5;
    switch (u.kind) {
      case 'rifle': case 'rocket': case 'engineer': {
        const dots = u.kind === 'engineer' ? [[0, 0]] : [[5, 0], [-4, -6], [-4, 6]];
        for (const [dx, dy] of dots) { ctx.beginPath(); ctx.arc(dx, dy, u.kind === 'engineer' ? 8 : 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
        if (u.kind === 'rocket') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(10, -6); ctx.stroke(); }
        if (u.kind === 'engineer') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.moveTo(0, -5); ctx.lineTo(0, 5); ctx.stroke(); }
        break;
      }
      case 'scout':
        ctx.beginPath(); ctx.moveTo(r + 2, 0); ctx.lineTo(-r, -r * 0.75); ctx.lineTo(-r * 0.6, 0); ctx.lineTo(-r, r * 0.75); ctx.closePath(); ctx.fill(); ctx.stroke(); break;
      case 'tank': case 'artillery':
        ctx.beginPath(); ctx.roundRect(-r, -r * 0.75, r * 2, r * 1.5, 4); ctx.fill(); ctx.stroke();
        ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ddd'; ctx.lineWidth = u.kind === 'tank' ? 4 : 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(u.kind === 'tank' ? r * 1.3 : r * 1.8, 0); ctx.stroke(); break;
      case 'gunship':
        ctx.beginPath(); ctx.moveTo(r + 3, 0); ctx.lineTo(-r, -r); ctx.lineTo(-r * 0.4, 0); ctx.lineTo(-r, r); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, r * 1.1, 0, Math.PI * 2); ctx.stroke(); break;
      case 'warden':
        poly(ctx, 0, 0, r, 8, Math.PI / 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#eee'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(r * 1.3, -5); ctx.moveTo(0, 5); ctx.lineTo(r * 1.3, 5); ctx.stroke(); break;
    }
    ctx.restore();
  }
  // veterancy pips
  for (let i = 0; i < u.vet; i++) { ctx.fillStyle = '#ffe066'; ctx.fillRect(x - r + i * 7, y + r + 4, 5, 5); }
  if (u.hp < u.maxHp || sel) hpBar(ctx, x, y - r - 9, Math.max(24, r * 2), u.hp / u.maxHp);
}

function hpBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, f: number) {
  ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 6);
  ctx.fillStyle = f > 0.6 ? '#5fe08a' : f > 0.3 ? '#f2c94c' : '#ff5a4a'; ctx.fillRect(x - w / 2, y, w * Math.max(0, f), 4);
}

function poly(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) { const a = rot + (i * Math.PI * 2) / n; const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
  ctx.closePath();
}
function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function renderMinimap(ctx: CanvasRenderingContext2D, g: Game, W: number, H: number, dpr: number) {
  const m = g.world.map; const s = Math.min(W / m.w, H / m.h);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#20251c'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#4a4740'; for (const r of m.rocks) ctx.fillRect(r.x * s, r.y * s, r.w * s, r.h * s);
  for (const e of g.world.ents.values()) {
    const x = e.x * s, y = e.y * s;
    if (e.type === 'tower') { ctx.fillStyle = e.owner >= 0 ? TEAM_COLORS[e.owner] : '#ccc'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke(); }
    else if (e.type === 'crate') { ctx.fillStyle = '#d9a821'; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
    else if (e.type === 'site' && !e.taken) { ctx.strokeStyle = '#aaa'; ctx.lineWidth = 1; ctx.strokeRect(x - 3, y - 3, 6, 6); }
    else if (e.type === 'bld') { ctx.fillStyle = TEAM_COLORS[e.owner]; const k = e.kind === 'hq' ? 5 : 3; ctx.fillRect(x - k, y - k, k * 2, k * 2); }
    else if (e.type === 'unit') { ctx.fillStyle = TEAM_COLORS[e.owner]; ctx.fillRect(x - 1.5, y - 1.5, 3, 3); }
  }
  const tl = g.s2w(0, 0), br = g.s2w(g.view.w, g.view.h);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(tl.x * s, tl.y * s, (br.x - tl.x) * s, (br.y - tl.y) * s);
}
