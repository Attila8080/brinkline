// Buildings, masts and crates drawn live in 3D, at the exact camera angle, so free turning is smooth.
// tools/models/bake.cjs packs each model into mesh/<key>.bin (points) and mesh/<key>.webp (its colours with the light
// already in them), so drawing one is a single cheap WebGL call. The result is copied to a small canvas and reused until
// the camera turns or zooms, or the owner changes: a still camera costs nothing extra.
// No WebGL2, a file:// page, a lost context or a missing mesh: models.ts falls back to its 32-angle sheets.

declare const __MESH__: string[];

export interface Cell { cv: HTMLCanvasElement; px: number; used: number }
interface Part { v: Int16Array; uv: Uint16Array; lines: Int16Array; idx: Uint16Array; solid: number; glass: number; ext: number; alpha: number; cols: number; rows: number; gem: boolean; img: HTMLImageElement;
  gpu?: { vao: WebGLVertexArrayObject; lvao: WebGLVertexArrayObject; tex: WebGLTexture } }
export interface Want { key: string; tint: [number, number, number]; ang: number; char: boolean; span: number; cy: number; px: number; rim: number; rimA: number } // rim: width of the dark outline as a share of the picture, and its strength

const parts = new Map<string, Part>();
const TURN = Math.PI * 2, STEPS = 1440; // a quarter of a degree: under half a pixel at the edge of the biggest building
const MAX_CELL = 900, MAX_KEPT = 96, GEM_LOOP = 5, GEM_FPS = 12; // crystals: one round of flashes takes 5 s, repainted 12 times a second
let gl: WebGL2RenderingContext | null = null, glCv: HTMLCanvasElement | null = null, prog: WebGLProgram | null = null, off = false;
let U: Record<string, WebGLUniformLocation | null> = {};

const VS = `#version 300 es
layout(location=0) in vec4 p; layout(location=1) in vec2 uv;
uniform vec4 view; // cos, sin of the heading; size of the model; 2 / span
uniform float cy; uniform vec2 shift; out vec2 t; flat out float team; flat out float gem; out float alpha;
void main() {
  vec3 q = p.xyz / 32767. * view.z; float f = floor(p.w + .5); team = mod(f, 2.); alpha = floor(mod(f, 256.) / 2.) / 100.; gem = floor(f / 256.) / 128.;
  float x = q.x * view.x - q.z * view.y, z = q.x * view.y + q.z * view.x, y = q.y - cy; // turn, then look from the south-east, 30 degrees down
  float away = (x + z) * .70710678;
  gl_Position = vec4((x - z) * .70710678 * view.w, (y * .8660254 - away * .5) * view.w, -(y * .5 + away * .8660254) * view.w * .4, 1.);
  gl_Position.xy += shift;
  t = uv;
}`;
const FS = `#version 300 es
precision mediump float; precision highp int;
in vec2 t; flat in float team; flat in float gem; in float alpha; out vec4 o;
uniform sampler2D tex; uniform vec3 tint; uniform vec4 lit; // lit: offset of the two nearest light headings
uniform vec2 size; uniform float mixK, burnt, time; uniform vec4 plain; // plain: one flat colour (outline, worn edges)
void main() {
  if (plain.a > 0.) { o = plain; return; }
  vec3 c = texture(tex, t * size + lit.xy).rgb;
  if (mixK > 0.) c = mix(c, texture(tex, t * size + lit.zw).rgb, mixK);
  if (team > .5) c *= tint;
  if (gem > 0.) { // cut crystal: every facet flashes in its turn, with a hint of rainbow
    float fl = pow(max(0., sin(6.2832 * (time + gem))), 8.);
    c += fl * .75 * (vec3(.78) + .22 * cos(6.2832 * (gem * 5. + vec3(0., .33, .67))));
  }
  c = mix(c, vec3(.078, .063, .051), burnt * .8);
  o = vec4(c * alpha, alpha);
}`;

function start(): boolean {
  if (gl) return true; if (off) return false;
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024;
  const g = cv.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, depth: true });
  if (!g) { off = true; return false; }
  const sh = (type: number, src: string) => { const s = g.createShader(type)!; g.shaderSource(s, src); g.compileShader(s); return s; };
  const pr = g.createProgram()!; g.attachShader(pr, sh(g.VERTEX_SHADER, VS)); g.attachShader(pr, sh(g.FRAGMENT_SHADER, FS)); g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) { off = true; return false; }
  U = {}; for (const n of ['view', 'cy', 'tex', 'tint', 'lit', 'size', 'mixK', 'burnt', 'plain', 'shift', 'time']) U[n] = g.getUniformLocation(pr, n);
  cv.addEventListener('webglcontextlost', () => { if (glCv === cv) { gl = null; glCv = null; for (const p of parts.values()) p.gpu = undefined; } }); // a fresh context is made at the next draw
  gl = g; glCv = cv; prog = pr; return true;
}
function upload(g: WebGL2RenderingContext, p: Part) {
  if (p.gpu) return true;
  const tex = g.createTexture()!; g.bindTexture(g.TEXTURE_2D, tex); g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, p.img); // throws on file:// pages: see draw()
  g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAX_LOD, 2); // the patches have a narrow margin: smaller copies would bleed into each other
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
  const buf = (target: number, d: ArrayBufferView) => { const b = g.createBuffer(); g.bindBuffer(target, b); g.bufferData(target, d, g.STATIC_DRAW); };
  const vao = g.createVertexArray()!; g.bindVertexArray(vao);
  buf(g.ARRAY_BUFFER, p.v); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 4, g.SHORT, false, 0, 0);
  buf(g.ARRAY_BUFFER, p.uv); g.enableVertexAttribArray(1); g.vertexAttribPointer(1, 2, g.UNSIGNED_SHORT, true, 0, 0);
  buf(g.ELEMENT_ARRAY_BUFFER, p.idx);
  const lvao = g.createVertexArray()!; g.bindVertexArray(lvao); buf(g.ARRAY_BUFFER, p.lines); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 4, g.SHORT, false, 0, 0);
  g.bindVertexArray(null); p.gpu = { vao, lvao, tex }; return true;
}

async function load(key: string) {
  const img = new Image(); img.src = 'mesh/' + key + '.webp';
  const [r] = await Promise.all([fetch('mesh/' + key + '.bin'), img.decode()]); if (!r.ok) return;
  const b = await r.arrayBuffer(), h = new DataView(b), n = h.getUint32(0, true), solid = h.getUint32(4, true), glass = h.getUint32(8, true), ln = h.getUint32(12, true);
  let o = 32; const v = new Int16Array(b, o, n * 4); o += n * 8; const uv = new Uint16Array(b, o, n * 2); o += n * 4; const lines = new Int16Array(b, o, ln * 4); o += ln * 8;
  parts.set(key, { v, uv, lines, idx: new Uint16Array(b, o, solid + glass), solid, glass, ext: h.getFloat32(16, true), alpha: h.getFloat32(20, true), cols: h.getUint32(24, true), rows: h.getUint32(28, true), gem: v.some((f, i) => i % 4 === 3 && f > 255), img });
}
const names = typeof __MESH__ !== 'undefined' ? __MESH__ : [];
const LOOK_MESH = /^(veil|elders|shards|ash|an|cn)_/, canLoad = typeof location !== 'undefined' && location.protocol !== 'file:' && !/[?&]sprites=1/.test(location.search);
if (canLoad) for (const k of names) if (!LOOK_MESH.test(k)) load(k).catch(() => { /* the sheet is used instead */ });
// the other sides' buildings, <look>_<building>: fetched with their sheets (models.ts bldModel)
export function fetchLive(look: string) { if (canLoad) for (const k of names) if (k.startsWith(look + '_') && !parts.has(k)) load(k).catch(() => { /* the sheet is used instead */ }); }

// ready to draw live? A model with a turret needs both of its parts, or the two would be lit and turned differently.
export function hasLive(key: string) { return !off && parts.has(key) && (!names.includes(key + '_turret') || parts.has(key + '_turret')); }

// ---------- finished pictures ----------
const cells = new Map<string, Cell>(), spare: HTMLCanvasElement[] = [];
const stepOf = (a: number) => ((Math.round((a / TURN) * STEPS) % STEPS) + STEPS) % STEPS;
const sizeOf = (px: number) => Math.min(MAX_CELL, Math.max(24, Math.ceil(24 * Math.pow(2, Math.ceil(Math.log2(Math.max(1, px / 24)) * 5 - 0.01) / 5)))); // 15% steps, so zooming does not repaint every frame
const gemStep = () => Math.floor(((performance.now() / 1000) % GEM_LOOP) * GEM_FPS);
let frameNo = 0, gemNow = 0;
const idOf = (w: Want) => `${parts.get(w.key)?.gem ? gemNow : ''}|${w.key}|${w.tint}|${stepOf(w.ang)}|${sizeOf(w.px)}|${w.char ? 1 : 0}`;

export function liveCell(w: Want): Cell | null {
  const id = idOf(w); let c = cells.get(id);
  if (!c) { paint([w]); c = cells.get(id); } else if (c.used !== frameNo) { cells.delete(id); cells.set(id, c); c.used = frameNo; } // newest last
  return c || null;
}
// Paint everything a frame needs in one go: many models on one page, then copied out together (one GPU hand-over, not one each).
export function prepare(list: Want[]) { 
  frameNo++; gemNow = gemStep(); const t = performance.now(), before = painted; paint(list);
  if (painted === before) return;
  // no real graphics chip behind WebGL (or a very weak one): after 20 slow frames go back to the sheets, which look the same
  slow = slow * 0.95 + (performance.now() - t) * 0.05; if (++busy > 20 && slow > 14) { off = true; cells.clear(); }
}
let painted = 0, busy = 0, slow = 0;
function paint(list: Want[]) {
  const todo = new Map<string, Want>(); for (const w of list) { const id = idOf(w), c = cells.get(id); if (c) c.used = frameNo; if (!c && !todo.has(id) && parts.has(w.key)) todo.set(id, w); }
  if (!todo.size || !start()) return;
  painted++; const g = gl!, cv = glCv!, jobs = [...todo].map(([id, w]) => ({ id, w, px: sizeOf(w.px), x: 0, y: 0 })).sort((a, b) => b.px - a.px);
  try {
    while (jobs.length) {
      const page: typeof jobs = []; let x = 0, y = 0, row = 0;
      for (let i = 0; i < jobs.length;) { const j = jobs[i]; if (x + j.px > cv.width) { x = 0; y += row; row = 0; } if (y + j.px > cv.height) { i++; continue; } j.x = x; j.y = y; x += j.px; row = Math.max(row, j.px); page.push(j); jobs.splice(i, 1); }
      g.clearColor(0, 0, 0, 0); g.depthMask(true); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL); g.useProgram(prog); g.uniform1i(U.tex, 0); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      for (const j of page) draw(g, j.w, j.x, cv.height - j.y - j.px, j.px);
      if (g.isContextLost()) return;
      for (const j of page) { const c = take(j.px); c.getContext('2d')!.drawImage(cv, j.x, j.y, j.px, j.px, 0, 0, j.px, j.px); cells.set(j.id, { cv: c, px: j.px, used: frameNo }); }
    }
  } catch { off = true; cells.clear(); } // textures refused: sheets from now on
}
function take(px: number) {
  while (cells.size >= MAX_KEPT) { const [id, c] = cells.entries().next().value!; if (c.used === frameNo) break; cells.delete(id); // never one that this frame still needs
     if (spare.length < 24) spare.push(c.cv); }
  const i = spare.findIndex(c => c.width === px), c = i >= 0 ? spare.splice(i, 1)[0] : spare.length > 12 ? spare.shift()! : document.createElement('canvas');
  if (c.width !== px || c.height !== px) c.width = c.height = px; else c.getContext('2d')!.clearRect(0, 0, px, px);
  return c;
}
function draw(g: WebGL2RenderingContext, w: Want, x: number, y: number, px: number) {
  const p = parts.get(w.key)!; upload(g, p); const a = (stepOf(w.ang) / STEPS) * TURN, n = p.cols * p.rows, f = (stepOf(w.ang) / STEPS) * n, h = Math.floor(f) % n;
  g.viewport(x, y, px, px); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, p.gpu!.tex);
  g.uniform4f(U.view, Math.cos(a), Math.sin(a), p.ext, 2 / w.span); g.uniform1f(U.cy, w.cy); g.uniform3f(U.tint, w.tint[0] / 255, w.tint[1] / 255, w.tint[2] / 255);
  const at = (i: number) => [(i % p.cols) / p.cols, Math.floor(i / p.cols) / p.rows], A = at(h), B = at((h + 1) % n);
  g.uniform4f(U.lit, A[0], A[1], B[0], B[1]); g.uniform2f(U.size, 1 / p.cols, 1 / p.rows); g.uniform1f(U.mixK, n > 1 ? f - Math.floor(f) : 0); g.uniform1f(U.burnt, w.char ? 1 : 0); g.uniform1f(U.time, gemNow / GEM_FPS / GEM_LOOP);
  g.bindVertexArray(p.gpu!.vao); g.enable(g.CULL_FACE); g.disable(g.BLEND);
  // the thin dark outline that the sheets have too: the whole shape in one dark colour, nudged four ways, under the real thing
  const a4 = w.rimA; g.uniform4f(U.plain, 0.086 * a4, 0.07 * a4, 0.055 * a4, a4); g.disable(g.DEPTH_TEST); g.depthMask(false);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.uniform2f(U.shift, dx * w.rim * 2, dy * w.rim * 2); g.drawElements(g.TRIANGLES, p.solid, g.UNSIGNED_SHORT, 0); }
  g.uniform2f(U.shift, 0, 0); g.uniform4f(U.plain, 0, 0, 0, 0); g.enable(g.DEPTH_TEST); g.depthMask(true); g.enable(g.POLYGON_OFFSET_FILL); g.polygonOffset(1, 1);
  g.drawElements(g.TRIANGLES, p.solid, g.UNSIGNED_SHORT, 0);
  g.enable(g.BLEND); g.depthMask(false);
  if (p.lines.length && !w.char) { const l = p.alpha * 0.5; g.uniform4f(U.plain, l, l * 0.953, l * 0.855, l); g.bindVertexArray(p.gpu!.lvao); g.drawArrays(g.LINES, 0, p.lines.length / 4); }
  if (p.glass) { g.uniform4f(U.plain, 0, 0, 0, 0); g.bindVertexArray(p.gpu!.vao); g.drawElements(g.TRIANGLES, p.glass, g.UNSIGNED_SHORT, p.solid * 2); }
  g.bindVertexArray(null);
}
