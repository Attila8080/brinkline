// Menu dropdowns drawn by the game itself (not <select>), so Edge on Xbox never opens its own picker.
// Each dropdown is a .mb button (the controller's menu navigation reaches it like any button) plus a list.
// Controller / keys: left-right changes the value in place, A / Enter opens, up-down moves, A picks, B / Esc closes.
// Touch / mouse: tap opens, tap an option picks, tap elsewhere closes.

// A locked option is listed with a lock: stepping passes over it, and picking it calls `locked` instead of `set`.
export type Opt = [value: string, label: string, sub?: string, locked?: boolean];
export interface DdSpec { opts: () => Opt[]; get: () => string; set: (v: string) => void; locked?: (v: string) => void }

interface Dd { root: HTMLElement; btn: HTMLButtonElement; list: HTMLUListElement; spec: DdSpec; hi: number }
const all: Dd[] = [];
const byKey = new Map<string, DdSpec>();
let openDd: Dd | null = null;

export function registerDropdown(key: string, spec: DdSpec) { byKey.set(key, spec); }

// build every <div class="dd" data-dd="key"> found in the page
export function mountDropdowns() {
  document.querySelectorAll<HTMLElement>('.dd[data-dd]').forEach(root => {
    const spec = byKey.get(root.dataset.dd!); if (!spec) return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'mb ddb';
    btn.setAttribute('aria-haspopup', 'listbox');
    const val = document.createElement('span'); val.className = 'v';
    const arrows = document.createElement('i'); arrows.setAttribute('aria-hidden', 'true');
    btn.append(val, arrows);
    const list = document.createElement('ul'); list.setAttribute('role', 'listbox');
    root.append(btn, list);
    const d: Dd = { root, btn, list, spec, hi: 0 };
    all.push(d);
    btn.addEventListener('click', () => (openDd === d ? close() : open(d)));
  });
  document.addEventListener('pointerdown', e => { if (openDd && !(e.target as HTMLElement).closest?.('.dd')) close(); }, true);
  refreshDropdowns();
}

function fill(d: Dd) {
  d.list.innerHTML = '';
  const cur = d.spec.get();
  d.spec.opts().forEach(([v, label, sub, locked], i) => {
    const li = document.createElement('li'); li.setAttribute('role', 'option'); li.dataset.v = v;
    li.setAttribute('aria-selected', String(v === cur));
    li.textContent = locked ? '🔒 ' + label : label; li.classList.toggle('locked', !!locked);
    if (sub) { const s = document.createElement('small'); s.textContent = sub; li.appendChild(s); }
    // pick on click (not pointerdown) so a finger can swipe the list to scroll it without picking
    li.addEventListener('pointerdown', e => { e.stopPropagation(); if (e.pointerType === 'mouse') e.preventDefault(); });
    li.addEventListener('click', e => { e.stopPropagation(); pick(d, v); });
    li.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') highlight(d, i); });
    d.list.appendChild(li);
  });
}

export function refreshDropdowns() {
  for (const d of all) {
    const cur = d.spec.get();
    const o = d.spec.opts().find(x => x[0] === cur);
    const v = d.btn.querySelector('.v') as HTMLElement;
    const t = o ? o[1] : cur;
    if (v.textContent !== t) v.textContent = t;
  }
}

function open(d: Dd) {
  close();
  fill(d);
  openDd = d; d.root.classList.add('open');
  d.list.scrollIntoView({ block: 'nearest' }); // bring the whole list into the panel's view (it opens in the flow, below the button)
  const i = d.spec.opts().findIndex(o => o[0] === d.spec.get());
  highlight(d, Math.max(0, i));
}
export function close() {
  if (!openDd) return;
  openDd.root.classList.remove('open'); openDd = null;
}
function highlight(d: Dd, i: number) {
  const lis = [...d.list.children] as HTMLElement[]; if (!lis.length) return;
  d.hi = (i + lis.length) % lis.length;
  lis.forEach((l, j) => l.classList.toggle('hi', j === d.hi));
  lis[d.hi].scrollIntoView({ block: 'nearest' });
}
function pick(d: Dd, v: string) {
  if (d.spec.opts().find(o => o[0] === v)?.[3]) { close(); d.spec.locked?.(v); return; }
  d.spec.set(v); close(); refreshDropdowns(); d.btn.focus({ preventScroll: true });
}

function ddOf(el: Element | null | undefined) { return all.find(d => d.btn === el) || null; }
// step the value of a closed dropdown (left / right)
function step(d: Dd, dir: number) {
  const o = d.spec.opts().filter(x => !x[3]); const i = o.findIndex(x => x[0] === d.spec.get());
  d.spec.set(o[(Math.max(0, i) + dir + o.length) % o.length][0]); refreshDropdowns();
}

export const isDropdownOpen = () => !!openDd;

// Hooks for the shared menu navigation. Each returns true when it handled the input.
// focused = the menu button that currently has focus (the controller's selection).
export function ddNav(focused: Element | null | undefined, dx: number, dy: number): boolean {
  if (openDd) { if (dy) highlight(openDd, openDd.hi + dy); return true; } // a list is open: it takes all movement
  const d = ddOf(focused);
  if (d && dx) { step(d, dx); return true; }
  return false;
}
export function ddConfirm(): boolean {
  if (!openDd) return false;
  const li = openDd.list.children[openDd.hi] as HTMLElement | undefined;
  if (li) pick(openDd, li.dataset.v!); else close();
  return true;
}
export function ddBack(): boolean { if (!openDd) return false; const d = openDd; close(); d.btn.focus({ preventScroll: true }); return true; }
export function ddKey(e: KeyboardEvent, focused: Element | null | undefined): boolean {
  const k = e.key;
  if (openDd) {
    if (k === 'ArrowDown' || k === 'ArrowUp') { ddNav(focused, 0, k === 'ArrowDown' ? 1 : -1); e.preventDefault(); return true; }
    if (k === 'Enter' || k === ' ') { ddConfirm(); e.preventDefault(); return true; }
    if (k === 'Escape') { ddBack(); e.preventDefault(); return true; }
    if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); return true; }
    return false;
  }
  if ((k === 'ArrowLeft' || k === 'ArrowRight') && ddOf(focused)) { ddNav(focused, k === 'ArrowRight' ? 1 : -1, 0); e.preventDefault(); return true; }
  return false;
}
