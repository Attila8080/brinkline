// Three device adapters (touch, mouse + keyboard, Xbox controller) that translate raw input into
// the same Action vocabulary in game.ts. Nothing here touches the simulation directly.

import { Game, Action } from './game';

type GetGame = () => Game | null;

export class Input {
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  paintR = 0;
  hover: { x: number; y: number } | null = null; // last mouse position (aiming previews)
  padActive = false;
  keys = new Set<string>();
  menuNav: ((dx: number, dy: number) => void) | null = null;
  menuKey: ((e: KeyboardEvent) => boolean) | null = null; // a screen may take keys first (typing a code or a name)
  menuConfirm: (() => void) | null = null;
  menuBack: (() => void) | null = null;
  menuAlt: (() => void) | null = null; // Y on a menu (invite friends in the lobby)
  menuTab: ((d: number) => void) | null = null; // LB / RB on a menu
  menuScroll: ((v: number, dt: number) => boolean) | null = null; // sticks scroll the open screen (true = it took them)
  menuOpen: () => boolean = () => false;

  constructor(public canvas: HTMLCanvasElement, public get: GetGame) {
    this.setupPointers();
    this.setupKeyboard();
    window.addEventListener('gamepadconnected', () => { this.padActive = true; });
    try { (navigator as any).gamepadInputEmulation = 'gamepad'; } catch { /* Edge on Xbox: stop the pad acting as a mouse */ }
  }

  act(a: Action) { const g = this.get(); if (g) g.act(a); }
  world(sx: number, sy: number) { return this.get()!.s2w(sx, sy); }
  local(e: PointerEvent | WheelEvent | MouseEvent) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  steerPt: { x: number; y: number } | null = null; // where the finger that steers the Hunting Wind is, on screen

  // ---------------- touch + mouse (pointer events) ----------------
  setupPointers() {
    const c = this.canvas;
    const pts = new Map<number, { x: number; y: number; sx: number; sy: number }>();
    let gesture: 'none' | 'pending' | 'pan' | 'box' | 'steer' | 'pinch' | 'mouseLeft' | 'mouseBox' | 'mousePan' = 'none';
    let longTimer = 0; let pinch = { d: 0, mx: 0, my: 0, ang: 0 };
    let lastTap = { t: 0, x: 0, y: 0 };

    const pinchState = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, ang: Math.atan2(b.y - a.y, b.x - a.x) }; };

    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      const g = this.get(); if (!g) return;
      c.setPointerCapture(e.pointerId);
      const p = this.local(e);
      if (e.pointerType === 'mouse') {
        g.mode = 'mouse';
        if (e.button === 0) { gesture = 'mouseLeft'; pts.set(e.pointerId, { ...p, sx: p.x, sy: p.y }); }
        else if (e.button === 2) { const w = this.world(p.x, p.y); this.act({ a: 'command', x: w.x, y: w.y }); }
        else if (e.button === 1) { gesture = 'mousePan'; pts.set(e.pointerId, { ...p, sx: p.x, sy: p.y }); e.preventDefault(); }
        return;
      }
      g.mode = 'touch';
      pts.set(e.pointerId, { ...p, sx: p.x, sy: p.y });
      if (pts.size === 1 && g.steering() && !g.targetMode && !g.radial) { gesture = 'steer'; this.steerPt = p; }
      else if (pts.size === 1) {
        gesture = 'pending';
        clearTimeout(longTimer);
        longTimer = window.setTimeout(() => {
          if (gesture === 'pending') { gesture = 'box'; const q = pts.values().next().value!; this.box = { x0: q.sx, y0: q.sy, x1: q.x, y1: q.y }; try { navigator.vibrate?.(15); } catch { /* */ } }
        }, 320);
      } else if (pts.size === 2) {
        clearTimeout(longTimer); this.box = null; this.steerPt = null; gesture = 'pinch'; pinch = pinchState();
      }
    });
    c.addEventListener('pointermove', e => {
      const g = this.get(); if (!g) return;
      const q = pts.get(e.pointerId);
      const p = this.local(e);
      if (e.pointerType === 'mouse') this.hover = p;
      if (!q) return;
      const dx = p.x - q.x, dy = p.y - q.y;
      q.x = p.x; q.y = p.y;
      if (e.pointerType === 'mouse') {
        if (gesture === 'mouseLeft' && Math.hypot(p.x - q.sx, p.y - q.sy) > 6) gesture = 'mouseBox';
        if (gesture === 'mouseBox') this.box = { x0: q.sx, y0: q.sy, x1: p.x, y1: p.y };
        if (gesture === 'mousePan') this.act({ a: 'pan', dx: -dx / g.cam.zoom, dy: -dy / g.cam.zoom });
        return;
      }
      if (gesture === 'pending' && Math.hypot(p.x - q.sx, p.y - q.sy) > 12) { gesture = 'pan'; clearTimeout(longTimer); }
      if (gesture === 'steer') { if (g.steering()) this.steerPt = p; else gesture = 'pan'; }
      if (gesture === 'pan') this.act({ a: 'pan', dx: -dx / g.cam.zoom, dy: -dy / g.cam.zoom });
      else if (gesture === 'box') this.box = { x0: q.sx, y0: q.sy, x1: p.x, y1: p.y };
      else if (gesture === 'pinch' && pts.size === 2) {
        const n = pinchState();
        if (pinch.d > 0) this.act({ a: 'zoom', f: n.d / pinch.d, sx: n.mx, sy: n.my });
        this.act({ a: 'pan', dx: -(n.mx - pinch.mx) / g.cam.zoom, dy: -(n.my - pinch.my) / g.cam.zoom });
        // two-finger twist turns the camera (the map follows the fingers)
        let da = n.ang - pinch.ang; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
        if (Math.abs(da) < 0.5) this.act({ a: 'rotate', d: da });
        pinch = n;
      }
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      const g = this.get();
      const q = pts.get(e.pointerId); pts.delete(e.pointerId);
      if (!g || !q) { if (!pts.size) gesture = 'none'; return; }
      const p = this.local(e);
      if (e.pointerType === 'mouse') {
        if (gesture === 'mouseBox' && this.box && !cancelled) {
          const a = this.world(this.box.x0, this.box.y0), b = this.world(this.box.x1, this.box.y1);
          this.act({ a: 'box', x0: a.x, y0: a.y, x1: b.x, y1: b.y, add: e.shiftKey });
        } else if (gesture === 'mouseLeft' && !cancelled) {
          const w = this.world(p.x, p.y);
          const now = performance.now();
          if (now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 12) { this.act({ a: 'pickType', x: w.x, y: w.y }); lastTap.t = 0; }
          else { this.act({ a: 'pick', x: w.x, y: w.y, add: e.shiftKey, clearOnEmpty: true }); lastTap = { t: now, x: p.x, y: p.y }; }
        }
        this.box = null; gesture = 'none';
        return;
      }
      clearTimeout(longTimer); this.steerPt = null;
      if (gesture === 'pending' && !cancelled) {
        const w = this.world(p.x, p.y);
        const now = performance.now();
        const e2 = g.entityAt(w.x, w.y, 26);
        if (now - lastTap.t < 330 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 40 && e2 && e2.type === 'unit' && e2.owner === g.me) {
          this.act({ a: 'pickType', x: w.x, y: w.y }); lastTap.t = 0;
        } else { this.act({ a: 'tap', x: w.x, y: w.y }); lastTap = { t: now, x: p.x, y: p.y }; }
      } else if (gesture === 'box' && this.box && !cancelled) {
        const a = this.world(this.box.x0, this.box.y0), b = this.world(this.box.x1, this.box.y1);
        this.act({ a: 'box', x0: a.x, y0: a.y, x1: b.x, y1: b.y });
      }
      if (gesture === 'box') this.box = null;
      if (!pts.size) gesture = 'none';
      else if (gesture === 'pinch') gesture = 'none'; // lift one finger of a pinch: ignore the rest
    };
    c.addEventListener('pointerup', e => end(e, false));
    c.addEventListener('pointercancel', e => end(e, true));
    c.addEventListener('wheel', e => {
      e.preventDefault(); const g = this.get(); if (!g) return; g.mode = 'mouse';
      const p = this.local(e); this.act({ a: 'zoom', f: Math.exp(-e.deltaY * 0.0015), sx: p.x, sy: p.y });
    }, { passive: false });
    // stop iOS page gestures, but let menus (any open overlay) and dropdown lists scroll with a swipe
    document.addEventListener('touchmove', e => { if ((e.target as HTMLElement)?.closest?.('.scrollable, .overlay.show, .dd ul')) return; e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', e => e.preventDefault());
  }

  // ---------------- keyboard ----------------
  setupKeyboard() {
    window.addEventListener('keydown', e => {
      const g = this.get();
      if (this.menuOpen()) {
        if (this.menuKey?.(e)) return;
        if (e.key === 'ArrowDown') { this.menuNav?.(0, 1); e.preventDefault(); }
        if (e.key === 'ArrowUp') { this.menuNav?.(0, -1); e.preventDefault(); }
        if (e.key === 'ArrowRight') { this.menuNav?.(1, 0); e.preventDefault(); }
        if (e.key === 'ArrowLeft') { this.menuNav?.(-1, 0); e.preventDefault(); }
        if (e.key === 'Escape') this.menuBack?.();
        return;
      }
      if (!g) return;
      g.mode = 'mouse';
      this.keys.add(e.key.toLowerCase());
      const k = e.key.toLowerCase();
      if (g.radial && /^[1-9]$/.test(k)) { this.act({ a: 'radialPick', index: +k - 1 }); e.preventDefault(); return; }
      const map: Record<string, Action> = {
        q: { a: 'selectScreen' }, e: { a: 'selectAll' }, tab: { a: 'cycleType' }, f: { a: 'ability' }, x: { a: 'stop' },
        h: { a: 'home' }, ' ': { a: 'alert' }, b: { a: 'cycleBase' }, g: { a: 'cycleArmy' }, m: { a: 'overview' }, t: { a: 'powers' }, enter: { a: 'messages' },
        n: { a: 'north' }, '=': { a: 'zoom', f: 1.2 }, '+': { a: 'zoom', f: 1.2 }, '-': { a: 'zoom', f: 1 / 1.2 }, '0': { a: 'zoomReset' },
      };
      if (k === 'escape') { if (g.radial || g.sel.size || g.selBld || g.targetMode || g.steering()) this.act({ a: 'cancel' }); else this.act({ a: 'pause' }); e.preventDefault(); return; }
      if (k === 'p') { this.act({ a: 'pause' }); return; }
      if (k === 'delete') { this.act({ a: 'sell' }); e.preventDefault(); return; }
      if (map[k]) { this.act(map[k]); e.preventDefault(); }
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  // ---------------- per-frame: held keys + gamepad polling ----------------
  prevBtn: boolean[] = []; aDownAt = 0; lastA = 0; lastStick = { x: 0, y: 0 }; menuRepeat = 0; downAt = 0; rtWas = false; ltWas = false;

  update(dt: number) {
    const g = this.get();
    if (g && !this.menuOpen()) {
      const sp = 900 * dt / g.cam.zoom;
      let dx = 0, dy = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) dy -= sp;
      if (this.keys.has('s') || this.keys.has('arrowdown')) dy += sp;
      if (this.keys.has('a') || this.keys.has('arrowleft')) dx -= sp;
      if (this.keys.has('d') || this.keys.has('arrowright')) dx += sp;
      if (dx || dy) this.act({ a: 'pan', dx, dy });
      const rot = (this.keys.has('z') ? 1 : 0) - (this.keys.has('c') ? 1 : 0); // Z / C turn the camera left / right (the world turns the other way)
      if (rot) this.act({ a: 'rotate', d: rot * 1.6 * dt });
    }
    this.pollPad(dt);
  }

  pollPad(dt: number) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }
    if (!pad) { this.paintR = 0; return; }
    const btn = pad.buttons.map(b => b.pressed || b.value > 0.5);
    const pressed = (i: number) => btn[i] && !this.prevBtn[i];
    const ax = (i: number) => pad!.axes[i] || 0;
    const dz = (x: number, y: number, d = 0.18) => { const m = Math.hypot(x, y); if (m < d) return { x: 0, y: 0, m: 0 }; const k = (m - d) / (1 - d) / m; return { x: x * k, y: y * k, m: Math.min(1, (m - d) / (1 - d)) }; };
    const ls = dz(ax(0), ax(1)), rs = dz(ax(2), ax(3), 0.25);
    const any = btn.some(b => b) || ls.m > 0 || rs.m > 0;
    const g = this.get();
    if (any) { this.padActive = true; if (g) g.mode = 'gamepad'; }

    // menus (start / pause / game over)
    if (this.menuOpen()) {
      this.menuRepeat -= dt; this.downAt = 0;
      const v = pressed(12) ? -1 : pressed(13) ? 1 : 0, hz = pressed(14) ? -1 : pressed(15) ? 1 : 0;
      const big = Math.max(Math.abs(ls.x), Math.abs(ls.y));
      let sx = 0, sy = 0;
      const scrolls = this.menuScroll?.(Math.abs(rs.y) > Math.abs(ls.y) ? rs.y : ls.y, dt);
      if (!scrolls && big > 0.6 && this.menuRepeat <= 0) { if (Math.abs(ls.y) >= Math.abs(ls.x)) sy = Math.sign(ls.y); else sx = Math.sign(ls.x); }
      if (v || hz || sx || sy) { this.menuNav?.(hz || sx, v || sy); this.menuRepeat = 0.25; }
      if (big < 0.3) this.menuRepeat = 0;
      if (pressed(0)) this.menuConfirm?.();
      if (pressed(1) || pressed(9)) this.menuBack?.();
      if (pressed(3)) this.menuAlt?.();
      if (pressed(4) || pressed(5)) this.menuTab?.(pressed(5) ? 1 : -1);
      this.prevBtn = btn; return;
    }
    if (!g) { this.prevBtn = btn; return; }

    const rt = (pad.buttons[7]?.value || 0) > 0.5, lt = (pad.buttons[6]?.value || 0) > 0.5;
    if (lt && !this.ltWas) this.act({ a: 'powers' }); // also with a wheel open: closes the powers wheel, or swaps to it
    else if (g.radial) {
      this.downAt = 0;
      if (ls.m > 0.5) this.act({ a: 'radialDir', dx: ls.x, dy: ls.y });
      if (pressed(15) || pressed(13)) this.act({ a: 'radialStep', d: 1 }); // the D-pad steps round the wheel
      if (pressed(14) || pressed(12)) this.act({ a: 'radialStep', d: -1 });
      if (pressed(0)) this.act({ a: 'radialConfirm' });
      if (pressed(1)) this.act({ a: 'radialBack' });
      if (pressed(2)) this.act({ a: 'radialBack' });
    } else {
      // camera + cursor: the cursor sits in the screen centre and the map moves under it
      if (ls.m > 0) {
        const centre = g.s2w(g.view.w / 2, g.view.h / 2);
        const sticky = ls.m < 0.6 && g.entityAt(centre.x, centre.y, 26) ? 0.45 : 1; // soft aim assist
        const speed = (260 + 900 * ls.m * ls.m) * sticky / g.cam.zoom * dt;
        this.act({ a: 'pan', dx: ls.x / ls.m * speed, dy: ls.y / ls.m * speed });
      }
      // right stick: up/down zooms, left/right turns the camera (whichever way it is pushed more)
      if (Math.abs(rs.x) > Math.abs(rs.y) * 0.7) this.act({ a: 'rotate', d: -rs.x * Math.abs(rs.x) * 2.2 * dt }); // push right = camera turns right
      else if (Math.abs(rs.y) > 0) this.act({ a: 'zoom', f: Math.exp(-rs.y * 1.6 * dt), sx: g.view.w / 2, sy: g.view.h / 2 });
      const c = g.s2w(g.view.w / 2, g.view.h / 2);
      if (pressed(0)) {
        const now = performance.now();
        if (now - this.lastA < 330 && !g.targetMode) { this.act({ a: 'pickType', x: c.x, y: c.y }); this.lastA = 0; }
        else { this.act({ a: 'pick', x: c.x, y: c.y }); this.lastA = now; }
        this.aDownAt = now;
      }
      // hold A and sweep: paint-select
      if (btn[0] && performance.now() - this.aDownAt > 220 && !g.radial) { this.paintR = 46; this.act({ a: 'paint', x: c.x, y: c.y, r: 46 / g.cam.zoom }); }
      else this.paintR = 0;
      if (pressed(2)) this.act({ a: 'command', x: c.x, y: c.y });
      if (pressed(3)) this.act({ a: 'ability' });
      if (pressed(1)) this.act({ a: 'cancel' });
      if (pressed(5)) this.act({ a: 'selectScreen' });
      if (pressed(4)) this.act({ a: 'selectAll' });
      if (rt && !this.rtWas) this.act({ a: 'cycleType' });
      if (pressed(12)) this.act({ a: 'home' });
      // D-pad down: jump to the last alert. With other people online, holding it opens the quick messages (so the jump waits for the release)
      if (pressed(13)) { if (g.canSay()) this.downAt = performance.now(); else this.act({ a: 'alert' }); }
      else if (this.downAt && !btn[13]) { this.downAt = 0; this.act({ a: 'alert' }); }
      else if (this.downAt && performance.now() - this.downAt > 300) { this.downAt = 0; this.act({ a: 'messages' }); }
      if (pressed(14)) this.act({ a: 'cycleBase' });
      if (pressed(15)) this.act({ a: 'cycleArmy' });
      if (pressed(11)) this.act({ a: 'zoomReset' });
      if (pressed(10)) this.act({ a: 'north' }); // left stick click: face north again
      if (pressed(8)) this.act({ a: 'overview' });
    }
    this.rtWas = rt; this.ltWas = lt;
    if (pressed(9)) this.act({ a: 'pause' });
    this.prevBtn = btn;
  }
}
