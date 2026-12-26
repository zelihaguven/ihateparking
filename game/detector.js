/* The bay detector (slot_detector.py and row_lattice.py), ported. Sees only the occupancy grid. */
(function (root) {
'use strict';
const S = typeof module !== 'undefined' ? require('./stack.js') : root.Stack;
const { PI, rad, mod, wrap, hyp, clamp, pyround, arange, UNKNOWN, FREE, OCCUPIED, PARALLEL_EDGE, RES, N, HL, HW, VEHICLE, AXLE_TO_CENTRE } = S;
const { sin, cos, atan2, abs } = Math;
const SIDE = 0.25, FLANK = 1.0, KERB = 0.9, OPEN = 0.75, HALF_L = HL + SIDE, HALF_W = HW + SIDE;
const vec = a => [cos(a), sin(a)], dot = (a, b) => a[0] * b[0] + a[1] * b[1], neg = a => [-a[0], -a[1]], add = (p, k, d) => [p[0] + k * d[0], p[1] + k * d[1]];
const axial = (a, b) => abs(mod(a - b + PI / 2, PI) - PI / 2);
const slot = (c, yaw, row, score) => ({ center: [c[0], c[1]], yaw: wrap(yaw), row, score });
const headings = s => [wrap(s.yaw), wrap(s.yaw + PI)];
const goalPose = (s, h) => S.pose(s.center[0] - AXLE_TO_CENTRE * cos(h), s.center[1] - AXLE_TO_CENTRE * sin(h), h);
const near = (a, b) => hyp(a[0] - b[0], a[1] - b[1]);

/* ---------- edges ---------- */
function kernel(sigma) { const r = Math.floor(4 * sigma + 0.5), k = []; let t = 0; for (let i = -r; i <= r; i++) t += k[k.push(Math.exp(-0.5 * i * i / (sigma * sigma))) - 1]; return k.map(v => v / t); }
class Field { // a crop of the grid round everything occupied, with room for the filters
  constructor(states) {
    let r0 = N, r1 = -1, c0 = N, c1 = -1, count = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (states[r * N + c] === OCCUPIED) { count++; if (r < r0) r0 = r; if (r > r1) r1 = r; if (c < c0) c0 = c; if (c > c1) c1 = c; }
    this.count = count; this.r0 = r0 - 16; this.c0 = c0 - 16; this.h = r1 - r0 + 33; this.w = c1 - c0 + 33;
    if (!count) return;
    let a = new Float64Array(this.w * this.h);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (states[r * N + c] === OCCUPIED) a[(r - this.r0) * this.w + c - this.c0] = 1;
    a = this.blur(a, 1); this.gx = this.sobel(a, 1, this.w); this.gy = this.sobel(a, this.w, 1);
  }
  blur(a, sigma) {
    const k = kernel(sigma), R = (k.length - 1) / 2, { w, h } = this;
    const pass = (src, stride) => { const out = new Float64Array(w * h); for (let i = R * stride; i < w * h - R * stride; i++) { let t = 0; for (let j = -R; j <= R; j++) t += k[j + R] * src[i + j * stride]; out[i] = t; } return out; };
    return pass(pass(a, this.w), 1);
  }
  sobel(a, d, s) { const out = new Float64Array(a.length), g = i => (a[i + d] || 0) - (a[i - d] || 0); for (let i = this.w + 1; i < a.length - this.w - 1; i++) out[i] = g(i - s) + 2 * g(i) + g(i + s); return out; }
  edges() {
    const { gx, gy, w } = this, n = gx.length, xx = new Float64Array(n), yy = new Float64Array(n), xy = new Float64Array(n);
    for (let i = 0; i < n; i++) { xx[i] = gx[i] * gx[i]; yy[i] = gy[i] * gy[i]; xy[i] = gx[i] * gy[i]; }
    const X = this.blur(xx, 2), Y = this.blur(yy, 2), Z = this.blur(xy, 2), dir = new Float64Array(N * N);
    for (let i = 0; i < n; i++) { const r = this.r0 + Math.floor(i / w), c = this.c0 + i % w; if (r >= 0 && r < N && c >= 0 && c < N) dir[r * N + c] = mod(0.5 * atan2(2 * Z[i], X[i] - Y[i]) + PI / 2, PI); }
    return dir;
  }
  axes() { // dominant edge directions
    if (this.count < 20) return [];
    const { gx, gy } = this; let top = 0; for (let i = 0; i < gx.length; i++) top = Math.max(top, hyp(gx[i], gy[i]));
    const hist = new Float64Array(90);
    for (let i = 0; i < gx.length; i++) { const m = hyp(gx[i], gy[i]); if (m > top * 0.1) hist[Math.min(89, Math.floor(mod(atan2(gy[i], gx[i]) + PI / 2, PI) / PI * 90))] += m; }
    const k = kernel(1), sm = hist.map((_, i) => k.reduce((t, v, j) => t + v * hist[mod(i + j - 4, 90)], 0)), peaks = []; let first = 0;
    for (let n = 0; n < 8; n++) {
      let b = 0; for (let i = 1; i < 90; i++) if (sm[i] > sm[b]) b = i;
      if (sm[b] <= 0 || (peaks.length && sm[b] < 0.05 * first)) break;
      if (!peaks.length) first = sm[b];
      peaks.push((b + 0.5) * PI / 90); for (let o = -4; o <= 4; o++) sm[mod(b + o, 90)] = 0;
    }
    return peaks;
  }
}

/* ---------- the map resampled along one axis, with summed-area tables ---------- */
class Aligned {
  constructor(grid, states, dir, axis, [xmin, xmax, ymin, ymax]) {
    const u = this.u = vec(axis), v = this.v = [-u[1], u[0]], cs = [[xmin, ymin], [xmax, ymin], [xmax, ymax], [xmin, ymax]];
    const pu = cs.map(p => dot(p, u)), pv = cs.map(p => dot(p, v)); this.u0 = Math.min(...pu); this.v0 = Math.min(...pv);
    this.nu = Math.floor((Math.max(...pu) - this.u0) / RES) + 1; this.nv = Math.floor((Math.max(...pv) - this.v0) / RES) + 1;
    const W = this.W = this.nu + 1, T = this.t = [0, 1, 2, 3].map(() => new Int32Array(W * (this.nv + 1)));
    for (let r = 0; r < this.nv; r++) {
      const row = [0, 0, 0, 0];
      for (let c = 0; c < this.nu; c++) {
        const a = this.u0 + c * RES, b = this.v0 + r * RES, k = grid.index(a * u[0] + b * v[0], a * u[1] + b * v[1]), st = k < 0 ? UNKNOWN : states[k];
        row[st]++; if (st === OCCUPIED && axial(dir[k], axis) <= rad(10)) row[PARALLEL_EDGE]++;
        const i = (r + 1) * W + c + 1; for (let q = 0; q < 4; q++) T[q][i] = T[q][i - W] + row[q];
      }
    }
  }
  count(st, r, c, b) {
    const { nu, nv, W } = this, t = this.t[st], cl = (v, n) => v < 0 ? 0 : v > n ? n : v;
    const a0 = cl(c + b[0], nu), a1 = cl(c + b[1], nu), b0 = cl(r + b[2], nv) * W, b1 = cl(r + b[3], nv) * W;
    return t[b1 + a1] - t[b0 + a1] - t[b1 + a0] + t[b0 + a0];
  }
  world(r, c) { const a = this.u0 + c * RES, b = this.v0 + r * RES; return [a * this.u[0] + b * this.v[0], a * this.u[1] + b * this.v[1]]; }
}
const box = (a, b, c, d) => { const q = [a, b, c, d].map(v => pyround(v / RES)); q.area = Math.max(1, pyround((b - a) / RES) * pyround((d - c) / RES)); return q; };
function strip(alongU, a0, a1, b0, b1, st = OCCUPIED) { // share of 0.5 m bins holding an occupied cell
  const bins = Array.from(arange(a0, a1, 0.5), lo => { const hi = Math.min(lo + 0.5, a1); return alongU ? box(lo, hi, b0, b1) : box(b0, b1, lo, hi); });
  return (m, r, c) => { let n = 0; for (const b of bins) if (m.count(st, r, c, b) > 0) n++; return n / Math.max(1, bins.length); };
}
const IL = HL, IW = HW, P = PARALLEL_EDGE, STAGGER = 3;
const FOOT = box(-HALF_L, HALF_L, -HALF_W, HALF_W);
const FLANKS = [[HALF_W, HALF_W + FLANK], [-HALF_W - FLANK, -HALF_W]].map(s => ({ cover: strip(true, -IL, IL, ...s, P), run: strip(true, -IL - STAGGER, IL + STAGGER, ...s, P), wall: { 1: strip(true, -IL - 5.5, -IL - 3.2, ...s, P), [-1]: strip(true, IL + 3.2, IL + 5.5, ...s, P) } }));
const BACKS = [1, -1].map(b => ({ b,
  cover: strip(false, -IW, IW, ...(b > 0 ? [HALF_L, HALF_L + 1.6] : [-HALF_L - 1.6, -HALF_L])),
  near: strip(false, -IW, IW, ...(b > 0 ? [HALF_L, HALF_L + 0.6] : [-HALF_L - 0.6, -HALF_L])),
  front: b > 0 ? box(-HALF_L - 2.5, -HALF_L, -IW, IW) : box(HALF_L, HALF_L + 2.5, -IW, IW) }));
const KERBS = [1, -1].map(k => { const lat = k > 0 ? [-HALF_W - 0.4, IW - 0.3] : [-IW + 0.3, HALF_W + 0.4]; return {
  endA: strip(true, HALF_L, HALF_L + 4, ...lat, P), endB: strip(true, -HALF_L - 4, -HALF_L, ...lat, P),
  cover: strip(true, -IL, IL, ...(k > 0 ? [HALF_W, HALF_W + KERB] : [-HALF_W - KERB, -HALF_W]), P),
  open: k > 0 ? box(-IL, IL, -HALF_W - 2.5, -HALF_W) : box(-IL, IL, HALF_W, HALF_W + 2.5) }; });
const NEAR_A = strip(false, -IW, IW, HALF_L, HALF_L + 0.8), NEAR_B = strip(false, -IW, IW, -HALF_L - 0.8, -HALF_L);

function detect(grid, tentative = false, states = grid.states()) {
  const maxUnknown = tentative ? 0.35 : 0.06, nearNeeded = tentative ? 0 : 0.25, runNeeded = tentative ? 1.5 : 3;
  let r0 = N, r1 = -1, c0 = N, c1 = -1;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (states[r * N + c]) { if (r < r0) r0 = r; if (r > r1) r1 = r; if (c < c0) c0 = c; if (c > c1) c1 = c; }
  if (r1 < 0) return [];
  const bounds = [grid.cx(c0) - 1, grid.cx(c1) + 1, grid.cy(r0) - 1, grid.cy(r1) + 1], field = new Field(states);
  if (!field.count) return [];
  const axes = field.axes(), dir = field.edges(), g = { grid, states, dir, axes, maxUnknown }, raw = [], inRun = [], tried = [];
  for (const edge of axes) for (const axis of [edge, edge + PI / 2]) {
    if (tried.some(o => abs(wrap(2 * (axis - o))) < rad(6))) continue; tried.push(axis);
    const m = new Aligned(grid, states, dir, axis, bounds), out = Array.from({ length: 8 }, () => []);
    for (let r = 0; r < m.nv; r += 2) for (let c = 0; c < m.nu; c += 2) {
      if (m.count(OCCUPIED, r, c, FOOT) || m.count(UNKNOWN, r, c, FOOT) > maxUnknown * FOOT.area) continue;
      let flanks = null;
      for (let i = 0; i < 2; i++) {
        const B = BACKS[i]; if (m.count(FREE, r, c, B.front) / B.front.area < OPEN) continue;
        const back = B.cover(m, r, c); if (back < 0.75) continue;
        const nb = B.near(m, r, c); if (nb < nearNeeded || FLANKS.some(f => f.wall[B.b](m, r, c) >= 0.3)) continue;
        flanks = flanks || FLANKS.map(f => [f.cover(m, r, c), f.run(m, r, c) * 2 * (IL + STAGGER)]);
        const ok = flanks.every(f => f[0] >= 0.3 && f[1] >= runNeeded);
        out[i * 2 + (ok ? 0 : 1)].push([back + flanks[0][0] + flanks[1][0] + 2 * nb, m.world(r, c), B.b > 0 ? axis : axis + PI, 'side_by_side']);
      }
      for (let i = 0; i < 2; i++) {
        const K = KERBS[i]; if (m.count(FREE, r, c, K.open) / K.open.area < OPEN) continue;
        const kerb = K.cover(m, r, c); if (kerb < 0.85) continue;
        const ok = K.endA(m, r, c) >= 0.4 && K.endB(m, r, c) >= 0.4;
        out[4 + i * 2 + (ok ? 0 : 1)].push([kerb + 2 * Math.max(NEAR_A(m, r, c), NEAR_B(m, r, c)), m.world(r, c), axis, 'end_to_end']);
      }
    }
    out.forEach((list, i) => { const into = i % 2 ? inRun : raw; for (const [score, p, yaw, row] of list) into.push(slot(p, yaw, row, score)); });
  }
  const refined = []; const keep = (s, score) => { if (s) refined.push({ s, score }); };
  for (const s of raw) keep(refine(g, s), s.score);
  for (const s of suppress(inRun.map(s => ({ s, score: s.score })), 1)) { const p = s.row === 'end_to_end' ? alongKerb(g, s) : placeInRun(g, s); if (p) keep(p, p.score - 10); }
  return suppress(refined, 2);
}
function suppress(items, radius) { const kept = []; for (const it of items.slice().sort((a, b) => b.score - a.score)) if (kept.every(k => near(k.center, it.s.center) > radius)) kept.push(it.s); return kept; }

/* ---------- placing the car in the bay ---------- */
const at = (g, p) => { const k = g.grid.index(p[0], p[1]); return k < 0 ? -1 : g.states[k]; };
const local = (c, a, u, b, v) => [c[0] + a * u[0] + b * v[0], c[1] + a * u[1] + b * v[1]];
function clear(g, c, yaw, hl, hw) {
  const u = vec(yaw), v = [-u[1], u[0]]; let unknown = 0, n = 0;
  for (const b of arange(-hw, hw + 1e-9, 0.15)) for (const a of arange(-hl, hl + 1e-9, 0.15)) { const st = at(g, local(c, a, u, b, v)); if (st < 0 || st === OCCUPIED) return false; n++; if (st === UNKNOWN) unknown++; }
  return unknown / n <= g.maxUnknown;
}
function firstHits(g, c, along, across, start, reach, offsets) { // distance to the first occupied cell per ray
  return Array.from(offsets, o => { for (const s of arange(0, reach, RES / 2)) if (at(g, local(c, o, across, start + s, along)) === OCCUPIED) return s; return null; });
}
const median = a => { a = a.slice().sort((x, y) => x - y); const h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
function freeRun(g, c, d, across, start, reach, span) {
  const offsets = arange(-span, span + 1e-9, 0.15), hit = firstHits(g, c, d, across, start, reach, offsets).filter(v => v !== null);
  return hit.length < Math.max(1, offsets.length >> 1) ? null : median(hit);
}
function freeShare(g, c, u, v, along, across) { let f = 0, n = 0; for (const a of arange(along[0], along[1] + 1e-9, 0.15)) for (const b of arange(across[0], across[1] + 1e-9, 0.15)) { n++; if (at(g, local(c, a, u, b, v)) === FREE) f++; } return f / n; }
function meanAxis(angles) { let s = 0, c = 0; for (const a of angles) { s += sin(2 * a); c += cos(2 * a); } return 0.5 * atan2(s / angles.length, c / angles.length); }
function edgeAngles(g, c, u, v, alongs, acrosses) { const out = []; for (const b of acrosses) for (const a of alongs) { const k = g.grid.index(...local(c, a, u, b, v)); if (k >= 0 && g.states[k] === OCCUPIED) out.push(g.dir[k]); } return out; }
function refine(g, s) {
  if (s.row !== 'side_by_side') { const p = centreEnds(g, s); return p && endsBesideAisle(g, p) ? p : null; }
  let u = vec(s.yaw), v = [-u[1], u[0]], c = s.center;
  const al = arange(-HL, HL, 0.15), ac = arange(HALF_W, HALF_W + FLANK, 0.15), angles = [...edgeAngles(g, c, u, v, al, ac), ...edgeAngles(g, c, u, neg(v), al, ac)].filter(a => abs(wrap(2 * (a - s.yaw))) <= rad(50)); // the neighbours' sides, not their ends or the kerb
  if (angles.length < 8) return null;
  const mean = meanAxis(angles), yaw = abs(wrap(mean - s.yaw)) <= PI / 2 ? mean : mean + PI;
  u = vec(yaw); v = [-u[1], u[0]];
  const side = (d, reach) => freeRun(g, c, d, u, HW, reach, HL - SIDE); let left = side(v, FLANK + SIDE), right = side(neg(v), FLANK + SIDE);
  if (left === null && right !== null) left = side(v, 2.5); else if (right === null && left !== null) right = side(neg(v), 2.5);
  if (left !== null && right !== null) c = add(c, clamp((left - right) / 2, -0.8, 0.8), v);
  if (!clear(g, c, yaw, HALF_L, HALF_W)) return null;
  return slot(pullIn(g, c, u), yaw, s.row, s.score);
}
function pullIn(g, c, u) {
  const v = [-u[1], u[0]], offs = arange(-HW, HW + 1e-9, 0.15), hit = firstHits(g, c, u, v, HL, 2.5, offs).filter(x => x !== null);
  if (hit.length < Math.max(1, offs.length >> 2)) return c;
  const gap = Math.min(...hit); if (Math.max(...hit) - gap > 0.4) return c;
  const shift = clamp(gap - 0.3, -0.5, 1.5), yaw = atan2(u[1], u[0]);
  for (const st of shift > 0 ? arange(-shift, 0.5 + 1e-9, 0.1).map(x => -x) : [shift]) { const p = add(c, st, u); if (clear(g, p, yaw, HALF_L, HALF_W)) return p; }
  return c;
}
function centreEnds(g, s) {
  let yaw = s.yaw, u = vec(yaw), v = [-u[1], u[0]], c = s.center; const reach = KERB + SIDE + 0.3, span = HL - SIDE;
  for (let side of [v, neg(v)]) {
    if (freeRun(g, c, side, u, HW, reach, span) === null || freeRun(g, c, neg(side), u, HW, reach, span) !== null) continue;
    const angles = edgeAngles(g, c, u, side, arange(-span, span, 0.15), arange(HW, HW + reach, 0.15));
    if (angles.length >= 8) { const m = meanAxis(angles), q = abs(wrap(m - yaw)) <= PI / 2 ? m : m + PI; if (abs(wrap(q - yaw)) <= rad(10)) yaw = q; }
    u = vec(yaw); const n = [-u[1], u[0]]; side = dot(side, v) > 0 ? n : neg(n); v = dot(side, v) > 0 ? side : neg(side);
    const kerb = freeRun(g, c, side, u, HW, reach, span);
    if (kerb !== null) for (const sh of arange(-(kerb - 0.4), 0, 0.1)) { const p = add(c, -sh, side); if (clear(g, p, yaw, HALF_L, HW + 0.1)) { c = p; break; } }
    break;
  }
  const here = slot(c, yaw, s.row, s.score), ahead = freeRun(g, c, u, v, HL, 6, HW), behind = freeRun(g, c, neg(u), v, HL, 6, HW);
  if (ahead === null || behind === null || ahead + behind + VEHICLE.length >= 2 * VEHICLE.length + 1.2) return here;
  const p = add(c, (ahead - behind) / 2, u); return clear(g, p, yaw, HALF_L, HALF_W) ? slot(p, yaw, s.row, s.score) : here;
}
function endsBesideAisle(g, s) {
  const u = vec(s.yaw), v = [-u[1], u[0]], c = s.center, across = [HALF_W, HALF_W + 2.5], score = d => freeShare(g, c, u, d, [-HL, HL], across);
  const aisle = score(neg(v)) > score(v) ? neg(v) : v, ends = [];
  for (const sg of [1, -1]) { const gap = freeRun(g, c, sg > 0 ? u : neg(u), v, HL, 6, HW); if (gap === null) return false; ends.push(sg > 0 ? [HL + gap, HL + gap + 4] : [-HL - gap - 4, -HL - gap]); }
  return ends.every(e => freeShare(g, c, u, aisle, e, across) >= 0.8);
}
function placeInRun(g, s) {
  const c = s.center; let u = vec(s.yaw), v = [-u[1], u[0]], yaw = s.yaw, kerb = kerbDirection(g, c, u);
  if (kerb) { const old = u; u = [kerb[1], -kerb[0]]; if (dot(u, old) <= 0) u = neg(u); v = [-u[1], u[0]]; if (dot(kerb, v) <= 0) kerb = neg(kerb); yaw = atan2(u[1], u[0]); }
  const rows = [v], bay = atan2(u[1], u[0]);
  for (const a of g.axes) { const q = axial(a, bay); if (q >= rad(20) && q <= rad(75)) { const d = vec(a); rows.push(dot(d, v) > 0 ? d : neg(d)); } }
  if (kerb) rows.unshift(kerb);
  let best = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], cars = carOutlines(g, c, u, r); if (!cars) continue;
    const across = abs(dot(r, v)), count = wholeCars(cars, across).length; if (count < 4) continue;
    if (kerb && i === 0) { best = { count, r, cars, across }; break; }
    if (!best || count > best.count) best = { count, r, cars, across };
  }
  let off = null, r = best ? best.r : kerb || v;
  if (best) { off = snapToRow(best.cars, best.across); if (off === null) for (const [end] of rowEnds(g, c, u, r)) if ((off = rowEnd(best.cars, best.across, end)) !== null) break; }
  else { // too few cars for a lattice: the last car of the row and the seen end of its kerb
    const across = abs(dot(r, v)), ends = rowEnds(g, c, u, r), cars = ends.length ? carOutlines(g, c, u, r) : null;
    if (cars && wholeCars(cars, across).length) for (const [end, back] of ends) if ((off = lastCar(cars, across, end, back)) !== null) break;
  }
  if (off === null) return null;
  const p = add(c, off, r);
  if (!clear(g, p, yaw, HALF_L, HALF_W) || !backClose(g, p, u)) return null;
  return slot(pullIn(g, p, u), yaw, s.row, s.score);
}
function kerbDirection(g, c, u) {
  const v = [-u[1], u[0]], offs = arange(-3, 3 + 1e-9, 0.15), hits = firstHits(g, c, u, v, HALF_L, 2.5, offs), n = offs.length; let pts = [];
  hits.forEach((h, i) => { if (h !== null) pts.push([offs[i], h]); }); if (pts.length / n < 0.6) return null;
  let keep = pts, a = 0, b = 0;
  for (let q = 0; q < 3; q++) {
    if (keep.length < 0.6 * n) return null;
    const mx = keep.reduce((t, p) => t + p[0], 0) / keep.length, my = keep.reduce((t, p) => t + p[1], 0) / keep.length;
    a = keep.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0) / keep.reduce((t, p) => t + (p[0] - mx) ** 2, 0); b = my - a * mx; keep = pts.filter(p => abs(p[1] - b - a * p[0]) <= 0.3);
  }
  if (keep.length < 0.6 * n || Math.sqrt(keep.reduce((t, p) => t + (p[1] - b - a * p[0]) ** 2, 0) / keep.length) > 0.12 || abs(Math.atan(a)) > rad(15)) return null;
  const d = add(v, a, u), l = hyp(d[0], d[1]); return [d[0] / l, d[1] / l];
}
function backClose(g, c, u) {
  const v = [-u[1], u[0]]; let n = 0, hit = 0;
  for (const b of arange(-HW, HW + 1e-9, 0.5)) { n++; for (const d of arange(HALF_L, HALF_L + 0.6 + 1e-9, 0.1)) if (at(g, local(c, d, u, b, v)) === OCCUPIED) { hit++; break; } }
  return hit / n >= 0.25;
}

/* Where the row is seen to end: its kerb stops and the ground beyond is seen free. [end, kerb seen back to], along r. */
function rowEnds(g, c, u, r) {
  const steps = (n, f) => Array.from({ length: n }, (_, i) => f(i)), cells = (ts, us) => ts.map(t => us.map(d => Math.max(0, at(g, local(c, t, r, d, u)))));
  const depth = steps(12, i => HALF_L - 0.3 + i * 0.1), back = cells(steps(11, i => -0.5 + i * 0.1), depth).map(l => l.indexOf(OCCUPIED)).filter(i => i >= 0).map(i => depth[i]);
  if (back.length / 11 < 0.8 || Math.max(...back) - Math.min(...back) > 0.25) return []; // no kerb here, or an angled row
  const kerb = median(back), line = steps(5, i => kerb - 0.2 + i * 0.1), n = 90, GAP = 8, ends = [];
  const lines = { 1: cells(steps(n, i => i * 0.1), line), [-1]: cells(steps(n, i => -i * 0.1), line) }, empty = l => !l.includes(OCCUPIED);
  for (const sg of [1, -1]) {
    const stops = lines[sg].map(empty); let gone = -1; for (let i = 0; i < n - GAP && gone < 0; i++) if (stops.slice(i, i + GAP).every(x => x)) gone = i;
    if (gone < 0 || lines[sg].slice(gone, gone + GAP).flat().filter(x => x === FREE).length / (GAP * line.length) < 0.6) continue;
    let end = gone; for (let i = Math.max(0, gone - 12); i < gone; i++) if (stops[i] && stops[i + 1]) { end = i; break; } // a gap and a pillar
    const proud = cells(steps(end + 1, i => sg * i * 0.1), [kerb - 0.35, kerb - 0.3, kerb - 0.25]).findIndex(l => l.includes(OCCUPIED)); if (proud >= 0) end = proud; // a pillar against the kerb
    const other = lines[-sg].map(empty); let miss = -1; for (let i = 0; i < n - 1 && miss < 0; i++) if (other[i] && other[i + 1]) miss = i;
    ends.push([sg * end * 0.1, -sg * (miss < 0 ? n - 1 : miss) * 0.1]);
  }
  return ends;
}

/* ---------- row lattice: bays repeat, and the parked cars show the pitch ---------- */
function probe(g, c, u, r, ts, us, axis = null) {
  return Array.from(ts, t => Array.from(us, a => { const k = g.grid.index(...local(c, t, r, a, u)); return k >= 0 && g.states[k] === OCCUPIED && (axis === null || axial(g.dir[k], axis) <= rad(15)); }));
}
function longestRun(line) { let best = 0, run = 0; for (let i = 0; i < line.length; i++) { const on = line[i] || (i > 0 && i < line.length - 1 && line[i - 1] && line[i + 1]); run = on ? run + 1 : 0; best = Math.max(best, run); } return best; }
const any = l => l.some(x => x);
function carOutlines(g, c, u, r) {
  const d0 = -HL - 0.8, d1 = HL - 0.3, ts = arange(-16, 16 + 1e-9, 0.1), us = arange(d0, d1, 0.15);
  const hit = probe(g, c, u, r, ts, us).map(any), cars = []; let start = -1, side, walled;
  for (let i = 0; i <= hit.length; i++) {
    if (hit[i] && start < 0) start = i;
    else if (!hit[i] && start >= 0) {
      const len = (i - start) * 0.1; if (len > 4) return null;
      if (len >= 0.3) {
        side = side || probe(g, c, u, r, ts, us, atan2(u[1], u[0])).map(l => longestRun(l) * 0.15);
        if (!walled) { const a = probe(g, c, u, r, ts, arange(-HL - 4, -HL - 3.2, 0.15)).map(any), b = probe(g, c, u, r, ts, arange(d0, d1 + 3.5, 0.15)).map(l => longestRun(l) * 0.15 > 6); walled = a.map((x, j) => x || b[j]); }
        cars.push([ts[start], ts[i - 1], Math.max(...side.slice(start, i)) >= 2.1 && !any(walled.slice(start, i))]);
      }
      start = -1;
    }
  }
  return cars;
}
const isWhole = (car, across) => { const w = (car[1] - car[0]) * across; return w >= 1.6 && w <= 2.4; };
const wholeCars = (cars, across) => cars.filter(k => isWhole(k, across)).map(k => (k[0] + k[1]) / 2 * across);
const last = a => a.reduce((x, y) => y[0] > x[0] ? y : x), first = a => a.reduce((x, y) => y[0] < x[0] ? y : x);
function snapToRow(cars, across) {
  const behind = cars.filter(k => k[1] < 0), ahead = cars.filter(k => k[0] > 0); if (!behind.length || !ahead.length || across < 0.5) return null;
  const b = last(behind), a = first(ahead); if (!b[2] || !a[2] || !isWhole(b, across) || !isWhole(a, across)) return null;
  const whole = wholeCars(cars, across), fit = lattice(whole, 2.45, 2.95, 4); if (!fit) return null;
  const bay = fit.phase + pyround(-fit.phase / fit.width) * fit.width; if (!(Math.min(...whole) < bay && bay < Math.max(...whole))) return null;
  if (hasRival(whole, bay)) return null;
  const m = HW - 0.1; if (bay - m < b[1] * across || bay + m > a[0] * across) return null;
  return abs(bay / across) <= 1.5 ? bay / across : null;
}
/* Another bay width that fits the cars almost as well and puts the bay elsewhere: nothing says which is right. */
function hasRival(x, bay) {
  const all = Array.from(arange(2.45, 2.95 + 1e-9, 0.005), w => {
    let re = 0, im = 0; for (const q of x) { re += cos(2 * PI * q / w); im += sin(2 * PI * q / w); }
    const phase = atan2(im, re) / (2 * PI) * w; return [hyp(re, im) / x.length, abs(phase + pyround((bay - phase) / w) * w - bay)];
  }), best = Math.max(...all.map(a => a[0]));
  return all.some(a => a[1] > 0.5 && a[0] > best - 0.15);
}
/* The outlines before the row's end, mirrored so that the end is ahead, if the way to it is empty. */
function beforeEnd(cars, across, side, end) {
  if (across < cos(rad(10))) return null;
  const inside = cars.map(k => side > 0 ? k : [-k[1], -k[0], k[2]]).filter(k => k[0] < end - 0.1); if (!inside.length || inside.some(k => k[1] >= 0)) return null;
  const l = last(inside); return l[2] && isWhole(l, across) ? inside : null;
}
function rowEnd(cars, across, signed) { // the bay next to the last car, placed by the lattice, whole before the end
  const side = signed < 0 ? -1 : 1, end = abs(signed), b = beforeEnd(cars, across, side, end); if (!b) return null;
  const l = last(b), fit = lattice(wholeCars(b, across), 2.45, 2.95, 4); if (!fit) return null;
  const bay = fit.phase + pyround(-fit.phase / fit.width) * fit.width;
  if (bay - (l[0] + l[1]) / 2 * across > 1.5 * fit.width || bay - HW + 0.1 < l[1] * across || bay + fit.width / 2 > end * across + 0.1) return null;
  return abs(bay / across) <= 1.5 ? side * bay / across : null;
}
function lastCar(cars, across, signed, back) { // the same with too few cars for a lattice: a whole bay must fit
  const side = signed < 0 ? -1 : 1, end = abs(signed), b = beforeEnd(cars, across, side, end); if (!b) return null;
  const l = last(b); if (end - l[1] < 2.7 || side * back > l[1] + 0.3) return null;
  const bay = Math.min((l[0] + l[1]) / 2 + 2.7, end - HW - 0.1); return abs(bay) <= 1.5 ? side * bay : null;
}
function lattice(x, lo, hi, minCars) {
  if (x.length < minCars) return null;
  const widths = arange(lo, hi + 1e-9, 0.005); let best = -1, B = null, wi = 0;
  widths.forEach((w, i) => { let re = 0, im = 0; for (const q of x) { re += cos(2 * PI * q / w); im += sin(2 * PI * q / w); } const c = hyp(re, im) / x.length; if (c > best) { best = c; B = [re, im]; wi = i; } });
  const width = widths[wi]; if (best < 0.75 || width - widths[0] < 0.03 || widths[widths.length - 1] - width < 0.03) return null;
  const phase = atan2(B[1], B[0]) / (2 * PI) * width; let sq = 0; for (const q of x) sq += (mod(q - phase + width / 2, width) - width / 2) ** 2;
  return Math.sqrt(sq / x.length) > 0.4 ? null : { width, phase };
}
function alongKerb(g, s) {
  const p = centreEnds(g, s), yaw = p.yaw, u = vec(yaw), v = [-u[1], u[0]], c = p.center, reach = KERB + SIDE + 0.3, span = HL - SIDE;
  const sides = [v, neg(v)].filter(d => freeRun(g, c, d, u, HW, reach, span) !== null); if (sides.length !== 1) return null;
  const kerb = sides[0], aisle = neg(kerb);
  const kerbSeen = (a0, a1) => Array.from(arange(a0, a1 + 1e-9, 0.15), a => { for (const b of arange(HW, HW + KERB + SIDE + 0.3, 0.15)) if (at(g, local(c, a, u, b, kerb)) === OCCUPIED) return true; return false; });
  if (!kerbSeen(-3.5, 3.5).every(x => x)) return null;
  const band = [-HW + 0.2, HW + 0.6], { runs, walls } = kerbProfile(g, c, u, aisle, band); let off = kerbSlot(runs);
  if (off === null) {
    const two = twoCars(runs, walls), f = two || wallEnd(runs, walls); if (!f) return null; off = f.off;
    if (two) { const seen = kerbSeen(two.cars[0][1], two.cars[1][0]); if (seen.filter(x => x).length / seen.length < 0.95) return null; }
    for (const car of f.cars) if (freeShare(g, c, u, aisle, off < car[0] ? [car[0], car[1] + 2] : [car[0] - 2, car[1]], [band[1], band[1] + 2.5]) < 0.8) return null;
  }
  if (abs(off) > 6) return null;
  const q = add(c, off, u); return clear(g, q, yaw, HALF_L, HW + 0.1) ? slot(q, yaw, p.row, p.score) : null;
}
function kerbProfile(g, c, u, aisle, band) {
  const ts = arange(-20, 20 + 1e-9, 0.1), occ = probe(g, c, aisle, u, ts, arange(band[0], band[1], 0.15)).map(any);
  const need = band[1] - band[0] + 4.5, filled = probe(g, c, aisle, u, ts, arange(band[0], band[1] + 5.5, 0.15)).map(l => longestRun(l) * 0.15 >= need), runs = [], walls = []; let st = -1;
  for (let i = 0; i <= occ.length; i++) {
    if (occ[i] && st < 0) st = i;
    else if (!occ[i] && st >= 0) {
      let run = [ts[st], ts[i - 1]];
      if (run[1] - run[0] <= 0.8 && any(filled.slice(st, i))) { walls.push(run); runs.push(run); }
      else { const prev = runs[runs.length - 1]; if (prev && !walls.includes(prev) && run[0] - prev[1] <= 0.4) run = [runs.pop()[0], run[1]]; runs.push(run); }
      st = -1;
    }
  }
  return { runs, walls };
}
const carLong = r => r[1] - r[0] >= 3.8 && r[1] - r[0] <= 5.3;
function kerbSlot(runs) {
  if (runs.some(r => r[1] - r[0] > 6)) return null;
  const whole = runs.filter(carLong).map(r => (r[0] + r[1]) / 2), fit = lattice(whole, 6, 7.2, 3); if (!fit) return null;
  const bay = fit.phase + pyround(-fit.phase / fit.width) * fit.width; if (!(Math.min(...whole) < bay && bay < Math.max(...whole)) || abs(bay) > 3.5) return null;
  const h = HL - 0.1; return runs.some(r => r[0] < bay + h && bay - h < r[1]) ? null : bay;
}
/* Two parked cars with nothing between them, at a distance that fits only one number of bays. */
function twoCars(runs, walls) {
  const behind = runs.filter(r => r[1] < 0), ahead = runs.filter(r => r[0] > 0); if (!behind.length || !ahead.length || behind.length + ahead.length !== runs.length) return null;
  const cars = [last(behind), first(ahead)]; if (cars.some(r => walls.includes(r) || !carLong(r))) return null;
  const [a, b] = cars.map(r => (r[0] + r[1]) / 2), n = Math.ceil((b - a) / 7.2); if (n !== Math.floor((b - a) / 6) || n < 2) return null;
  const length = (b - a) / n, bay = a + clamp(pyround(-a / length), 1, n - 1) * length;
  return abs(bay) > 3.5 || bay - HL < cars[0][1] - 0.1 || bay + HL > cars[1][0] + 0.1 ? null : { off: bay, cars };
}
function wallEnd(runs, walls) {
  const behind = runs.filter(r => r[1] < 0), ahead = runs.filter(r => r[0] > 0); if (!behind.length || !ahead.length) return null;
  const b = last(behind), a = first(ahead), car = r => !walls.includes(r) && carLong(r); let wall, k, to;
  if (walls.includes(b) && car(a)) [wall, k, to] = [b[1], a, -1]; else if (walls.includes(a) && car(b)) [wall, k, to] = [a[0], b, 1]; else return null;
  const end = to < 0 ? k[0] : k[1]; if (abs(end - wall) < VEHICLE.length + 1.2) return null;
  const h = HL + 0.6, lim = [wall - to * h, end + to * h].sort((x, y) => x - y); return { off: clamp((k[0] + k[1]) / 2 + to * 6.6, lim[0], lim[1]), cars: [k] };
}
const D = { detect, headings, goalPose, near };
if (typeof module !== 'undefined') module.exports = D; else root.Detector = D;
})(typeof self !== 'undefined' ? self : this);
