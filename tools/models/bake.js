// Runs inside render-game.html (see bake.cjs). Turns one model into a small mesh plus one texture for src/live3d.ts:
// 1. finds the triangles that can be seen from the game camera at any turn, 2. flattens every flat patch of them into
// the texture, 3. renders the page's own materials and lights into that texture, so the live model looks like the sheets.
// The sun belongs to the world, so a hull is lit once; a part that aims is lit for 8 headings and the game blends them.
window.bake = function ({ S, k = 3.2, headings = 8 }) {
  const { THREE, R, scene, tank, turret, meshes, edges, tpos, RAD, small, reset, setPart, inTurret } = window.rig;
  const V3 = THREE.Vector3; reset(); for (const e of edges) e.visible = false;
  const ortho = (r, cy, az) => { const c = new THREE.OrthographicCamera(-r, r, r, -r, 0.1, 400), e = Math.PI / 6, a = az * Math.PI / 180; c.position.set(Math.cos(e) * Math.cos(a) * 120, Math.sin(e) * 120 + cy, Math.cos(e) * Math.sin(a) * 120); c.lookAt(0, cy, 0); c.updateMatrixWorld(true); return c; };
  // every triangle as three positions in its part's own space (hull: model, turret: about the pivot)
  for (const o of meshes) { o.geometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry; o.userData.two = o.material.side === THREE.DoubleSide; o.userData.op = o.material.transparent ? o.material.opacity : 1; }
  const parts = [];
  for (const tur of [false, true]) {
    const list = meshes.filter(o => o.visible && o.name !== 'flash' && inTurret(o) === tur); if (!list.length) { parts.push(null); continue; }
    const tris = [], v = new V3();
    list.forEach((o, mi) => { const p = o.geometry.attributes.position, flip = o.matrixWorld.determinant() < 0;
      for (let i = 0; i < p.count; i += 3) { const P = [0, 1, 2].map(j => { v.fromBufferAttribute(p, i + j).applyMatrix4(o.matrixWorld); if (tur) { v.x -= tpos.x; v.z -= tpos.z; } return v.clone(); }); if (flip) P.reverse();
        const n = new V3().crossVectors(P[1].clone().sub(P[0]), P[2].clone().sub(P[0])), len = n.length(); if (len < 1e-7) continue;
        tris.push({ mi, i, flip, P, n: n.divideScalar(len), back: false }); if (o.userData.two) tris.push({ mi, i, flip, P: [P[2], P[1], P[0]], n: n.clone().negate(), back: true }); } });
    // ---- what can be seen: draw triangle numbers from 48 sides
    const box = new THREE.Box3(); tris.forEach(t => t.P.forEach(q => box.expandByPoint(q)));
    const cy = (box.min.y + box.max.y) / 2, rr = Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z)) + (box.max.y - box.min.y) / 2, N = 1100;
    const pos = new Float32Array(tris.length * 9), id = new Float32Array(tris.length * 9);
    tris.forEach((t, i) => t.P.forEach((q, j) => { pos.set([q.x, q.y, q.z], i * 9 + j * 3); id.set([((i + 1) & 255) / 255, ((i + 1) >> 8 & 255) / 255, ((i + 1) >> 16) / 255], i * 9 + j * 3); }));
    const sc = new THREE.Scene(), seen = new Uint8Array(tris.length), rt = new THREE.WebGLRenderTarget(N, N), px = new Uint8Array(N * N * 4);
    const mat = new THREE.ShaderMaterial({ vertexShader: 'attribute vec3 id; varying vec3 c; void main(){ c=id; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 c; void main(){ gl_FragColor=vec4(c,1.); }' });
    const solid = i => list[tris[i].mi].userData.op === 1, idx = [], see = []; tris.forEach((t, i) => (solid(i) ? idx : see).push(i * 3, i * 3 + 1, i * 3 + 2));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('id', new THREE.BufferAttribute(id, 3)); g.setIndex(idx); const me = new THREE.Mesh(g, mat); me.frustumCulled = false; sc.add(me);
    R.setClearColor(0, 0);
    for (let a = 0; a < 48; a++) { R.setRenderTarget(rt); R.clear(); R.render(sc, ortho(rr, cy, a * 7.5)); R.readRenderTargetPixels(rt, 0, 0, N, N, px); for (let i = 0; i < px.length; i += 4) { const q = px[i] | px[i + 1] << 8 | px[i + 2] << 16; if (q) seen[q - 1] = 1; } }
    see.forEach((q, i) => { if (i % 3 === 0) seen[q / 3] = 1; }); R.setRenderTarget(null); rt.dispose();
    // ---- flat patches: neighbours in one mesh that share an edge and face the same way
    const key = q => q.x.toFixed(3) + ',' + q.y.toFixed(3) + ',' + q.z.toFixed(3), ed = new Map(), par = tris.map((_, i) => i), root = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    tris.forEach((t, i) => { if (!seen[i]) return; const K = t.P.map(key); for (let j = 0; j < 3; j++) { const e = t.mi + (t.back ? 'b' : 'f') + [K[j], K[(j + 1) % 3]].sort().join('|'), l = ed.get(e) || []; for (const m of l) if (tris[m].n.dot(t.n) > 0.9995) par[root(i)] = root(m); l.push(i); ed.set(e, l); } });
    const ch = new Map(); tris.forEach((t, i) => { if (seen[i]) { const r = root(i); if (!ch.has(r)) ch.set(r, []); ch.get(r).push(i); } });
    const charts = [...ch.values()].map(l => { // lay it flat along its longest edge; (u, v, normal) stays right-handed, so faces keep their winding
      const n = tris[l[0]].n; let best = 0, u = null; for (const i of l) for (let j = 0; j < 3; j++) { const d = tris[i].P[(j + 1) % 3].clone().sub(tris[i].P[j]), L = d.length(); if (L > best) { best = L; u = d; } }
      u.addScaledVector(n, -u.dot(n)).normalize(); let w = new V3().crossVectors(n, u);
      let c = { l, u0: 1e9, v0: 1e9, u1: -1e9, v1: -1e9 }; const fit = () => { c.u0 = c.v0 = 1e9; c.u1 = c.v1 = -1e9; for (const i of l) for (const q of tris[i].P) { const a = q.dot(u), b = q.dot(w); c.u0 = Math.min(c.u0, a); c.u1 = Math.max(c.u1, a); c.v0 = Math.min(c.v0, b); c.v1 = Math.max(c.v1, b); } }; fit();
      if (c.v1 - c.v0 > c.u1 - c.u0) { const t = u; u = w; w = t.clone().negate(); fit(); } // long side across
      c.u = u; c.w = w; return c; });
    // ---- pack in rows; lower the detail until it fits a sensible size
    const PAD = 2, tile = tur ? 512 : 2048; let D = S * k, W, H;
    const pack = () => { let area = 0; for (const c of charts) { c.pw = Math.max(1, Math.ceil((c.u1 - c.u0) * D)); c.ph = Math.max(1, Math.ceil((c.v1 - c.v0) * D)); area += (c.pw + 2 * PAD) * (c.ph + 2 * PAD); }
      charts.sort((a, b) => b.ph - a.ph || b.pw - a.pw);
      for (const [w, h] of [[64, 64], [128, 64], [128, 128], [256, 128], [256, 256], [512, 256], [512, 512], [1024, 512], [1024, 1024], [2048, 1024]]) { if (w > tile || w * h < area) continue; let x = 0, y = 0, row = 0, ok = true; // shelves
        for (const c of charts) { const cw = c.pw + 2 * PAD, chh = c.ph + 2 * PAD; if (cw > w) { ok = false; break; } if (x + cw > w) { y += row; x = row = 0; } if (y + chh > h) { ok = false; break; } c.x = x + PAD; c.y = y + PAD; x += cw; row = Math.max(row, chh); }
        if (ok) { W = w; H = h; return true; } } return false; };
    while (!pack()) D *= 0.93;
    const uvOf = (c, q) => [(c.x + (q.dot(c.u) - c.u0) / Math.max(1e-6, c.u1 - c.u0) * Math.max(0.5, (c.u1 - c.u0) * D) ), (c.y + (q.dot(c.w) - c.v0) / Math.max(1e-6, c.v1 - c.v0) * Math.max(0.5, (c.v1 - c.v0) * D))];
    const uv = tris.map(() => null); for (const c of charts) for (const i of c.l) uv[i] = tris[i].P.map(q => uvOf(c, q));
    parts.push({ tur, list, tris, seen, uv, charts, W, H, D });
  }
  // ---- render the lit materials into the texture
  const patched = new Set();
  for (const o of meshes) { const m = o.material; if (patched.has(m)) continue; patched.add(m); const was = m.onBeforeCompile; m.side = THREE.FrontSide; m.transparent = false; m.opacity = 1; m.depthTest = m.depthWrite = false; m.polygonOffset = false; m.needsUpdate = true;
    m.onBeforeCompile = (s, r) => { was && was.call(m, s, r); s.fragmentShader = s.fragmentShader.replaceAll('totalEmissiveRadiance +=', 'totalEmissiveRadiance += 0. *'); /* crystal flashes are drawn by the game */ s.vertexShader = 'attribute vec2 aUV;\n' + s.vertexShader.replace(/\}\s*$/, ' gl_Position = vec4(aUV * 2. - 1., 0., 1.);\n}'); }; m.customProgramCacheKey = () => 'bake' + m.uuid; }
  const cv = R.domElement, SS = 2, out = [], cam = ortho(RAD * 1.6, 1, 45), src = [];
  for (const P of parts) { if (!P) continue; const { W, H } = P;
    // shadows need the whole model, the picture only this part: other meshes get their patches off the page
    for (const o of meshes) { const n = o.geometry.attributes.position.count; o.userData.uvs = [new Float32Array(n * 2).fill(-9), new Float32Array(n * 2).fill(-9)]; }
    P.tris.forEach((t, i) => { if (!P.seen[i]) return; const a = P.list[t.mi].userData.uvs[t.back ? 1 : 0]; [0, 1, 2].forEach(j => { const q = P.uv[i][j], at = (t.back ? 2 - j : j), s = t.flip ? 2 - at : at; a[(t.i + s) * 2] = q[0] / W; a[(t.i + s) * 2 + 1] = q[1] / H; }); });
    const hs = P.tur ? headings : 1, frames = [];
    for (let h = 0; h < hs; h++) {
      setPart(P.tur ? 'turret' : 'hull'); turret.rotation.y = P.tur ? -h * 2 * Math.PI / hs : 0; tank.updateMatrixWorld(true);
      const acc = document.createElement('canvas'); acc.width = W * SS; acc.height = H * SS; const x = acc.getContext('2d', { willReadFrequently: true });
      R.setPixelRatio(1); R.setSize(W * SS, H * SS, false);
      for (const back of [0, 1]) { if (back && !P.list.some(o => o.userData.two)) continue;
        for (const o of meshes) { o.geometry.setAttribute('aUV', new THREE.BufferAttribute(o.userData.uvs[back], 2)); o.frustumCulled = false; const m = o.material; m.side = back && o.userData.two ? THREE.DoubleSide : THREE.FrontSide; m.needsUpdate = true; }
        R.render(scene, cam); x.drawImage(cv, 0, 0); }
      const d = x.getImageData(0, 0, W * SS, H * SS).data, f = new Float32Array(W * H * 4); // average the covered samples only (the page is upside down: texture row 0 = bottom)
      for (let y = 0; y < H * SS; y++) for (let q = 0; q < W * SS; q++) { const i = (y * W * SS + q) * 4; if (d[i + 3] < 250) continue; const j = ((H - 1 - (y / SS | 0)) * W + (q / SS | 0)) * 4; f[j] += d[i]; f[j + 1] += d[i + 1]; f[j + 2] += d[i + 2]; f[j + 3]++; }
      for (let i = 0; i < f.length; i += 4) if (f[i + 3]) { f[i] /= f[i + 3]; f[i + 1] /= f[i + 3]; f[i + 2] /= f[i + 3]; f[i + 3] = 1; }
      for (let pass = 0; pass < 10; pass++) { const c = f.slice(); for (let y = 0; y < H; y++) for (let q = 0; q < W; q++) { const i = (y * W + q) * 4; if (c[i + 3]) continue; let r = 0, g = 0, b = 0, n = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) { const X = q + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = (Y * W + X) * 4; if (c[j + 3]) { r += c[j]; g += c[j + 1]; b += c[j + 2]; n++; } } if (n) { f[i] = r / n; f[i + 1] = g / n; f[i + 2] = b / n; f[i + 3] = 1; } } }
      frames.push(f);
    }
    const cols = hs > 1 ? 4 : 1, rows = hs / cols, t = document.createElement('canvas'); t.width = W * cols; t.height = H * rows; const x = t.getContext('2d');
    frames.forEach((f, h) => { const im = x.createImageData(W, H); for (let i = 0; i < f.length; i += 4) { im.data[i] = f[i]; im.data[i + 1] = f[i + 1]; im.data[i + 2] = f[i + 2]; im.data[i + 3] = 255; } x.putImageData(im, (h % cols) * W, (h / cols | 0) * H); });
    // ---- the mesh: solid triangles, then see-through ones, then the worn edges
    const ext = P.tris.reduce((m, q) => q.P.reduce((k, p) => Math.max(k, Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)), m), 0), vert = [], at = new Map(), I = [[], []], q16 = n => Math.round(n / ext * 32767);
    P.tris.forEach((q, i) => { if (!P.seen[i]) return; const o = P.list[q.mi], op = o.userData.op, gem = o.geometry.attributes.aG, flag = (o.userData.flat.color.r > 0.5 ? 1 : 0) + Math.round(op * 100) * 2 + (gem ? 256 * (1 + Math.floor(((gem.getW(q.i) + gem.getX(q.i) * 0.7 + gem.getY(q.i) * 0.4 + gem.getZ(q.i) * 0.5) % 1 + 1) % 1 * 126)) : 0); // team, opacity, facet number
      q.P.forEach((p, j) => { const [a, b] = P.uv[i][j], r = [q16(p.x), q16(p.y), q16(p.z), flag, Math.round(a / W * 65535), Math.round(b / H * 65535)], k2 = r.join(); let n = at.get(k2); if (n === undefined) { n = vert.length; vert.push(r); at.set(k2, n); } I[op < 1 ? 1 : 0].push(n); }); });
    const L = [], ends = new Set(); P.tris.forEach((q, i) => { if (P.seen[i]) q.P.forEach(p => ends.add(q.mi + ':' + [p.x, p.y, p.z].map(n => n.toFixed(2)).join())); });
    turret.rotation.y = 0; reset(); const v = new V3();
    for (const e of edges) { const mi = P.list.indexOf(e.parent); if (mi < 0) continue; const p = e.geometry.attributes.position; for (let i = 0; i < p.count; i += 2) { const two = [0, 1].map(j => { v.fromBufferAttribute(p, i + j).applyMatrix4(e.matrixWorld); if (P.tur) { v.x -= tpos.x; v.z -= tpos.z; } return [v.x, v.y, v.z]; }); if (two.every(a => ends.has(mi + ':' + a.map(n => n.toFixed(2)).join()))) L.push(...two.map(a => a.map(q16))); } }
    out.push({ tur: P.tur, w: W, h: H, cols, rows, ext: +ext.toFixed(4), line: small ? 0.1 : 0.2, D: +P.D.toFixed(1), tris: I[0].length / 3, vert, solid: I[0], glass: I[1], lines: L, img: t.toDataURL('image/png') });
  }
  return out;
};
