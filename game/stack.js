/* The ihateparking stack in JavaScript, for the browser game.
 *
 * A port of the Python package (same names, same constants): LiDAR, occupancy grid, bay
 * detector, row lattice, Reeds-Shepp curves, Hybrid A*, plan tracker and the mission's
 * decisions. tests/test_game_port.py checks it against the Python original.
 * One difference: the car knows its exact position here (localization "truth").
 */
(function (root) {
'use strict';
const PI = Math.PI, TAU = 2 * PI, rad = d => d * PI / 180;
const mod = (a, n) => { const r = a % n; return r < 0 ? r + n : r; };
const wrap = a => mod(a + PI, TAU) - PI;
const hyp = (x, y) => Math.sqrt(x * x + y * y);
const dist = (a, b) => hyp(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pyround = x => { const f = Math.floor(x), d = x - f; return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 ? f + 1 : f; };
const arange = (a, b, s) => { const n = Math.max(0, Math.ceil((b - a) / s)), d = a + s - a, out = new Float64Array(n); for (let i = 0; i < n; i++) out[i] = a + i * d; return out; }; // d: as numpy steps, to the last digit
const pose = (x, y, yaw) => ({ x, y, yaw });

const VEHICLE = { length: 4.4, width: 1.9, wheelbase: 2.7, rearOverhang: 0.7, maxSteering: rad(32) };
const AXLE_TO_CENTRE = VEHICLE.length / 2 - VEHICLE.rearOverhang;
const HL = VEHICLE.length / 2, HW = VEHICLE.width / 2;
const footprintCentre = p => [p.x + AXLE_TO_CENTRE * Math.cos(p.yaw), p.y + AXLE_TO_CENTRE * Math.sin(p.yaw)];

/* ---------- the true world (never shown to the stack) ---------- */
class TrueWorld {
  constructor(lot) {
    this.rain = lot.rain;
    this.boxes = lot.obstacles.map(o => ({ x: o.x, y: o.y, hl: o.l / 2, hw: o.w / 2, c: Math.cos(o.yaw), s: Math.sin(o.yaw), r: hyp(o.l, o.w) / 2, ref: o }));
  }
  /* The box the footprint touches at this pose, or null. */
  hit(p, margin = 0) {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), [cx, cy] = footprintCentre(p), radius = hyp(HL, HW);
    for (const o of this.boxes) {
      const ohl = o.hl + margin, ohw = o.hw + margin, dx = o.x - cx, dy = o.y - cy, reach = radius + hyp(ohl, ohw);
      if (dx * dx + dy * dy > reach * reach) continue;
      let apart = false;
      for (const [ax, ay] of [[c, s], [-s, c], [o.c, o.s], [-o.s, o.c]]) {
        const a = HL * Math.abs(c * ax + s * ay) + HW * Math.abs(-s * ax + c * ay);
        const b = ohl * Math.abs(o.c * ax + o.s * ay) + ohw * Math.abs(-o.s * ax + o.c * ay);
        if (Math.abs(dx * ax + dy * ay) > a + b) { apart = true; break; }
      }
      if (!apart) return o;
    }
    return null;
  }
}
const LIDAR = { beams: 720, maxRange: 25, noise: 0.02, dropout: 0.01 };
function gauss(rng) { return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(TAU * rng()); }
function lidarScan(world, p, rng = Math.random) {
  const [ox, oy] = footprintCentre(p), n = LIDAR.beams, noise = LIDAR.noise * (world.rain ? 2 : 1), dropout = LIDAR.dropout * (world.rain ? 5 : 1); // rain makes it see worse
  const angles = new Float64Array(n), ranges = new Float64Array(n), hits = new Uint8Array(n);
  const near = world.boxes.filter(o => hyp(o.x - ox, o.y - oy) - o.r <= LIDAR.maxRange);
  for (let i = 0; i < n; i++) {
    const a = angles[i] = p.yaw - PI + i * TAU / n, dx = Math.cos(a), dy = Math.sin(a);
    let best = Infinity;
    for (const o of near) {
      const px = o.c * (ox - o.x) + o.s * (oy - o.y), py = -o.s * (ox - o.x) + o.c * (oy - o.y);
      const ux = o.c * dx + o.s * dy, uy = -o.s * dx + o.c * dy;
      let lo = -Infinity, hi = Infinity;
      if (ux === 0) { if (Math.abs(px) > o.hl) continue; } else { const t1 = (-o.hl - px) / ux, t2 = (o.hl - px) / ux; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2)); }
      if (uy === 0) { if (Math.abs(py) > o.hw) continue; } else { const t1 = (-o.hw - py) / uy, t2 = (o.hw - py) / uy; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2)); }
      if (lo <= hi && hi > 0) best = Math.min(best, Math.max(lo, 0));
    }
    const hit = best <= LIDAR.maxRange && rng() >= dropout;
    hits[i] = hit ? 1 : 0;
    ranges[i] = hit ? clamp(best + gauss(rng) * noise, 0, LIDAR.maxRange) : LIDAR.maxRange;
  }
  return { ox, oy, angles, ranges, hits };
}

/* ---------- occupancy grid ---------- */
const UNKNOWN = 0, FREE = 1, OCCUPIED = 2, PARALLEL_EDGE = 3;
const RES = 0.15, SIZE_M = 100, N = Math.round(SIZE_M / RES);
class Grid {
  constructor(cx, cy) {
    this.x0 = cx - SIZE_M / 2; this.y0 = cy - SIZE_M / 2;
    this.odds = new Float32Array(N * N); this.seen = new Uint8Array(N * N);
    this.stamp = new Int32Array(N * N); this.tick = 0;
  }
  col(x) { return Math.floor((x - this.x0) / RES); }
  row(y) { return Math.floor((y - this.y0) / RES); }
  index(x, y) { const c = this.col(x), r = this.row(y); return r >= 0 && r < N && c >= 0 && c < N ? r * N + c : -1; }
  cx(col) { return this.x0 + (col + 0.5) * RES; }
  cy(row) { return this.y0 + (row + 0.5) * RES; }
  integrate(scan) {
    const { ox, oy, angles, ranges, hits } = scan, n = angles.length, W = 8, step = RES * 0.7;
    const anyHit = hits.some(h => h), hitMark = ++this.tick, hitCells = [];
    for (let i = 0; i < n; i++) if (hits[i]) {
      const k = this.index(ox + Math.cos(angles[i]) * ranges[i], oy + Math.sin(angles[i]) * ranges[i]);
      if (k >= 0 && this.stamp[k] !== hitMark) { this.stamp[k] = hitMark; hitCells.push(k); }
    }
    const freeMark = ++this.tick;
    for (let i = 0; i < n; i++) {
      let len = hits[i] ? ranges[i] - RES : Math.min(ranges[i], 10);
      if (!hits[i] && anyHit) { // probably a dropout: trust it only as far as its neighbours saw
        let near = Infinity;
        for (let k = 1; k <= W; k++) for (const j of [mod(i - k, n), (i + k) % n]) if (hits[j]) near = Math.min(near, ranges[j]);
        if (near < Infinity) len = Math.min(len, near - 0.5);
      }
      const c = Math.cos(angles[i]), s = Math.sin(angles[i]);
      for (let j = 0, d = 0; d < len; d = ++j * step) {
        const k = this.index(ox + c * d, oy + s * d);
        if (k < 0 || this.stamp[k] >= hitMark) continue;
        this.stamp[k] = freeMark; this.seen[k] = 1; this.odds[k] = Math.max(-4, this.odds[k] - 0.4);
      }
    }
    for (const k of hitCells) { this.seen[k] = 1; this.odds[k] = Math.min(4, this.odds[k] + 0.85); }
  }
  recentre() { // slide the window over what was seen, once that reaches its edge; nothing seen is dropped
    let c0 = N, c1 = -1, r0 = N, r1 = -1; for (let k = 0; k < N * N; k++) if (this.seen[k]) { const r = Math.floor(k / N), c = k - r * N; if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
    if (c1 < 0 || (Math.min(r0, c0) > 0 && Math.max(r1, c1) < N - 1)) return;
    const dr = Math.floor((N - 1 - r0 - r1) / 2), dc = Math.floor((N - 1 - c0 - c1) / 2); if (!dr && !dc) return;
    const odds = new Float32Array(N * N), seen = new Uint8Array(N * N);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const k = r * N + c, j = (r + dr) * N + c + dc; odds[j] = this.odds[k]; seen[j] = this.seen[k]; }
    this.odds = odds; this.seen = seen; this.x0 -= dc * RES; this.y0 -= dr * RES;
  }
  touches(p, margin) { // an occupied cell under the footprint? (MapWorld.collides without building one)
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), [cx, cy] = footprintCentre(p), al = HL + margin + RES / 2, ac = HW + margin + RES / 2, R = hyp(al, ac), hi = Math.fround(0.6);
    for (let r = Math.max(0, this.row(cy - R)); r <= Math.min(N - 1, this.row(cy + R)); r++) for (let q = Math.max(0, this.col(cx - R)); q <= Math.min(N - 1, this.col(cx + R)); q++) {
      if (this.odds[r * N + q] < hi) continue;
      const dx = this.cx(q) - cx, dy = this.cy(r) - cy; if (Math.abs(c * dx + s * dy) <= al && Math.abs(-s * dx + c * dy) <= ac) return true;
    }
    return false;
  }
  states() {
    const out = new Uint8Array(N * N), lo = Math.fround(-0.4), hi = Math.fround(0.6);
    for (let k = 0; k < out.length; k++) out[k] = this.odds[k] >= hi ? OCCUPIED : this.seen[k] && this.odds[k] <= lo ? FREE : UNKNOWN;
    return out;
  }
  knownBounds(margin = 1) {
    let c0 = N, c1 = -1, r0 = N, r1 = -1;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (this.seen[r * N + c]) { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
    return [this.x0 + c0 * RES - margin, this.x0 + (c1 + 1) * RES + margin, this.y0 + r0 * RES - margin, this.y0 + (r1 + 1) * RES + margin];
  }
}

/* Exact Euclidean distance (cells) from every cell to the nearest blocked one. */
function distanceTransform(blocked) {
  const INF = 1e12, f = new Float64Array(N * N), v = new Int32Array(N), z = new Float64Array(N + 1), line = new Float64Array(N);
  for (let k = 0; k < f.length; k++) f[k] = blocked[k] ? 0 : INF;
  const pass = (start, stride) => {
    for (let i = 0; i < N; i++) line[i] = f[start + i * stride];
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < N; q++) {
      let s;
      do { const p = v[k]; s = (line[q] + q * q - line[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < N; q++) { while (z[k + 1] < q) k++; f[start + q * stride] = (q - v[k]) ** 2 + line[v[k]]; }
  };
  for (let c = 0; c < N; c++) pass(c, N);
  for (let r = 0; r < N; r++) pass(r * N, 1);
  for (let k = 0; k < f.length; k++) f[k] = Math.sqrt(f[k]);
  return f;
}

/* A frozen snapshot of the map for the planner. Unknown space is an obstacle unless told otherwise. */
const BUCKET = 3;
class MapWorld {
  constructor(grid, margin, unknownIsObstacle = true, states = grid.states()) {
    this.grid = grid; this.margin = margin; this.states = states;
    const blocked = new Uint8Array(N * N);
    for (let k = 0; k < blocked.length; k++) blocked[k] = states[k] === OCCUPIED || (unknownIsObstacle && states[k] === UNKNOWN) ? 1 : 0;
    this.distance = distanceTransform(blocked);
    for (let k = 0; k < blocked.length; k++) this.distance[k] *= RES;
    this.bx0 = Math.floor(grid.x0 / BUCKET); this.by0 = Math.floor(grid.y0 / BUCKET); this.bn = Math.ceil(SIZE_M / BUCKET) + 2;
    this.buckets = Array.from({ length: this.bn * this.bn }, () => []);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const k = r * N + c;
      if (!blocked[k] || !((c && !blocked[k - 1]) || (c < N - 1 && !blocked[k + 1]) || (r && !blocked[k - N]) || (r < N - 1 && !blocked[k + N]))) continue;
      const x = grid.cx(c), y = grid.cy(r);
      this.buckets[(Math.floor(y / BUCKET) - this.by0) * this.bn + Math.floor(x / BUCKET) - this.bx0].push(x, y);
    }
    this.bounds = grid.knownBounds();
  }
  withMargin(margin) { const w = Object.create(this); w.margin = margin; return w; }
  collides(p, extra = 0) {
    const margin = this.margin + extra, c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const cx = p.x + AXLE_TO_CENTRE * c, cy = p.y + AXLE_TO_CENTRE * s, k = this.grid.index(cx, cy);
    const clearance = k < 0 ? 0 : this.distance[k];
    if (clearance <= 0) return true;
    const reach = hyp(HL, HW) + margin + RES;
    if (clearance > reach) return false;
    const pad = margin + RES / 2, al = HL + pad, ac = HW + pad;
    const x0 = Math.max(0, Math.floor((cx - reach) / BUCKET) - this.bx0), x1 = Math.min(this.bn - 1, Math.floor((cx + reach) / BUCKET) - this.bx0);
    const y0 = Math.max(0, Math.floor((cy - reach) / BUCKET) - this.by0), y1 = Math.min(this.bn - 1, Math.floor((cy + reach) / BUCKET) - this.by0);
    for (let by = y0; by <= y1; by++) for (let bx = x0; bx <= x1; bx++) {
      const pts = this.buckets[by * this.bn + bx];
      for (let i = 0; i < pts.length; i += 2) {
        const dx = pts[i] - cx, dy = pts[i + 1] - cy;
        if (Math.abs(c * dx + s * dy) <= al && Math.abs(-s * dx + c * dy) <= ac) return true;
      }
    }
    return false;
  }
}

/* ---------- distance field (holonomic heuristic) ---------- */
class Heap { // min-heap on (key, id)
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  less(i, j) { return this.k[i] < this.k[j] || (this.k[i] === this.k[j] && this.v[i] < this.v[j]); }
  swap(i, j) { const { k, v } = this; [k[i], k[j]] = [k[j], k[i]]; [v[i], v[j]] = [v[j], v[i]]; }
  push(key, val) { let i = this.k.push(key) - 1; this.v.push(val); while (i) { const p = (i - 1) >> 1; if (!this.less(i, p)) break; this.swap(i, p); i = p; } }
  pop() {
    const key = this.k[0], val = this.v[0], lk = this.k.pop(), lv = this.v.pop(), n = this.k.length;
    if (n) { this.k[0] = lk; this.v[0] = lv; for (let i = 0; ;) { let m = i; const a = 2 * i + 1; if (a < n && this.less(a, m)) m = a; if (a + 1 < n && this.less(a + 1, m)) m = a + 1; if (m === i) break; this.swap(i, m); i = m; } }
    this.lastKey = key; return val;
  }
}
function distanceField(world, gx, gy, res = 0.5, inflation = HW) {
  const [xmin, xmax, ymin, ymax] = world.bounds, cols = Math.floor((xmax - xmin) / res) + 1, rows = Math.floor((ymax - ymin) / res) + 1;
  const d = new Float64Array(rows * cols).fill(Infinity), blocked = new Uint8Array(rows * cols);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = xmin + res * c, y = ymin + res * r, k = world.grid.index(x, y);
    blocked[r * cols + c] = x < xmin + inflation || x > xmax - inflation || y < ymin + inflation || y > ymax - inflation || k < 0 || world.distance[k] < inflation ? 1 : 0;
  }
  const gc = pyround((gx - xmin) / res), gr = pyround((gy - ymin) / res), heap = new Heap();
  for (let q = 0; q < 6 && !heap.size; q++) for (let r = Math.max(0, gr - q); r <= Math.min(rows - 1, gr + q); r++) for (let c = Math.max(0, gc - q); c <= Math.min(cols - 1, gc + q); c++) {
    const k = r * cols + c; if (blocked[k]) continue;
    const off = hyp(xmin + res * c - gx, ymin + res * r - gy);
    if (off < d[k]) { d[k] = off; heap.push(off, k); }
  }
  while (heap.size) {
    const k = heap.pop(), cost = heap.lastKey; if (cost > d[k]) continue;
    const r = Math.floor(k / cols), c = k - r * cols;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr, cc = c + dc; if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
      const j = rr * cols + cc; if (blocked[j]) continue;
      const cand = cost + (dr && dc ? Math.SQRT2 : 1) * res;
      if (cand < d[j]) { d[j] = cand; heap.push(cand, j); }
    }
  }
  return { xmin, ymin, res, rows, cols, d, lookup(x, y) { const c = pyround((x - xmin) / res), r = pyround((y - ymin) / res); return r >= 0 && r < rows && c >= 0 && c < cols ? d[r * cols + c] : Infinity; } };
}

/* ---------- Reeds-Shepp curves ---------- */
const H = PI / 2, m2p = a => { let v = a % TAU; if (v < -PI) v += TAU; else if (v > PI) v -= TAU; return v; };
const { sin, cos, atan2, acos, asin, sqrt } = Math;
const minus = (x, y, p) => { const a = x - sin(p), b = y - 1 + cos(p); return [hyp(a, b), atan2(b, a)]; };
const plus = (x, y, p) => { const a = x + sin(p), b = y - 1 - cos(p); return [hyp(a, b), atan2(b, a)]; };
const unit = v => clamp(v, -1, 1);
const FORMULAS = [
  (x, y, p) => { const [u, t] = minus(x, y, p); if (t >= 0 && t <= PI) { const v = m2p(p - t); if (v >= 0 && v <= PI) return [[t, u, v], 'LSL']; } },
  (x, y, p) => { let [u1, t1] = plus(x, y, p); u1 *= u1; if (u1 >= 4) { const u = sqrt(u1 - 4), t = m2p(t1 + atan2(2, u)), v = m2p(t - p); if (t >= 0 && v >= 0) return [[t, u, v], 'LSR']; } },
  (x, y, p) => { const [u1, th] = minus(x, y, p); if (u1 <= 4) { const a = acos(0.25 * u1), t = m2p(a + th + H), u = m2p(PI - 2 * a); return [[t, -u, m2p(p - t - u)], 'LRL']; } },
  (x, y, p) => { const [u1, th] = minus(x, y, p); if (u1 <= 4) { const a = acos(0.25 * u1), t = m2p(a + th + H), u = m2p(PI - 2 * a); return [[t, -u, -m2p(-p + t + u)], 'LRL']; } },
  (x, y, p) => { const [u1, th] = minus(x, y, p); if (u1 > 1e-9 && u1 <= 4) { const u = acos(unit(1 - u1 * u1 * 0.125)), a = asin(unit(2 * sin(u) / u1)), t = m2p(-a + th + H); return [[t, u, -m2p(t - u - p)], 'LRL']; } },
  (x, y, p) => { const [u1, th] = plus(x, y, p); if (u1 <= 2) { const a = acos((u1 + 2) * 0.25), t = m2p(th + a + H), u = m2p(a), v = m2p(p - t + 2 * u); if (t >= 0 && u >= 0 && v >= 0) return [[t, u, -u, -v], 'LRLR']; } },
  (x, y, p) => { const [u1, th] = plus(x, y, p), u2 = (20 - u1 * u1) / 16; if (u2 >= 0 && u2 <= 1 && u1 > 1e-9) { const u = acos(u2), a = asin(unit(2 * sin(u) / u1)), t = m2p(th + a + H), v = m2p(t - p); if (t >= 0 && v >= 0) return [[t, -u, -u, v], 'LRLR']; } },
  (x, y, p) => { const [u1, th] = minus(x, y, p); if (u1 >= 2) { const u = sqrt(u1 * u1 - 4) - 2, a = atan2(2, u + 2), t = m2p(th + a + H), v = m2p(t - p + H); if (t >= 0 && v >= 0) return [[t, -H, -u, -v], 'LRSL']; } },
  (x, y, p) => { const [u1, th] = minus(x, y, p); if (u1 >= 2) { const u = sqrt(u1 * u1 - 4) - 2, a = atan2(u + 2, 2), t = m2p(th - a + H), v = m2p(t - p - H); if (t >= 0 && v >= 0) return [[t, u, H, -v], 'LSRL']; } },
  (x, y, p) => { const [u1, th] = plus(x, y, p); if (u1 >= 2) { const t = m2p(th + H), u = u1 - 2, v = m2p(p - t - H); if (t >= 0 && v >= 0) return [[t, -H, -u, -v], 'LRSR']; } },
  (x, y, p) => { const [u1, th] = plus(x, y, p); if (u1 >= 2) { const t = m2p(th), u = u1 - 2, v = m2p(p - t - H); if (t >= 0 && v >= 0) return [[t, u, H, -v], 'LSLR']; } },
  (x, y, p) => { const [u1, th] = plus(x, y, p); if (u1 >= 4) { const u = sqrt(u1 * u1 - 4) - 4, a = atan2(2, u + 4), t = m2p(th + a + H), v = m2p(t - p); if (t >= 0 && v >= 0) return [[t, -H, -u, -H, v], 'LRSLR']; } },
];
const mirror = s => s.replace(/[LR]/g, c => c === 'L' ? 'R' : 'L'), negate = w => w.map(v => -v);
function advance(x, y, yaw, len, kind) {
  if (kind === 'S') return [x + len * cos(yaw), y + len * sin(yaw), yaw];
  if (kind === 'L') return [x + sin(yaw + len) - sin(yaw), y - cos(yaw + len) + cos(yaw), yaw + len];
  return [x - sin(yaw - len) + sin(yaw), y + cos(yaw - len) - cos(yaw), yaw - len];
}
function reedsShepp(start, goal, radius) {
  const dx = goal.x - start.x, dy = goal.y - start.y, c = cos(start.yaw), s = sin(start.yaw);
  const x = (c * dx + s * dy) / radius, y = (-s * dx + c * dy) / radius, phi = wrap(goal.yaw - start.yaw);
  const paths = [], seen = new Set();
  const add = (word, types) => {
    const w = [], k = [];
    word.forEach((v, i) => { if (Math.abs(v) > 1e-10) { w.push(v); k.push(types[i]); } });
    if (!w.length) return;
    let q = [0, 0, 0]; w.forEach((v, i) => { q = advance(q[0], q[1], q[2], v, k[i]); });
    if (!(Math.abs(q[0] - x) < 1e-6 && Math.abs(q[1] - y) < 1e-6 && Math.abs(wrap(q[2] - phi)) < 1e-6)) return;
    const key = k.join('') + w.map(v => v.toFixed(9)); if (seen.has(key)) return; seen.add(key);
    const lengths = w.map(v => v * radius);
    let length = 0, reverse = 0, switches = 0;
    lengths.forEach((v, i) => { length += Math.abs(v); if (v < 0) reverse -= v; if (i && (v > 0) !== (lengths[i - 1] > 0)) switches++; });
    paths.push({ lengths, types: k, radius, length, reverse, switches });
  };
  for (const f of FORMULAS) {
    let r;
    if ((r = f(x, y, phi))) add(r[0], r[1]);
    if ((r = f(-x, y, -phi))) add(negate(r[0]), r[1]);
    if ((r = f(x, -y, -phi))) add(r[0], mirror(r[1]));
    if ((r = f(-x, -y, phi))) add(negate(r[0]), mirror(r[1]));
  }
  return paths.sort((a, b) => a.length - b.length);
}
/* stride: only every so many of the same samples, segment ends always included. */
function samplePath(start, path, step, stride = 1) {
  const out = [], c = cos(start.yaw), s = sin(start.yaw), R = path.radius; let x = 0, y = 0, yaw = 0;
  path.lengths.forEach((len, i) => {
    const kind = path.types[i], n = Math.max(1, Math.ceil(Math.abs(len) / step)), curvature = kind === 'S' ? 0 : (kind === 'L' ? 1 : -1) / R;
    for (let j = stride > 1 ? n % stride || stride : 1; j <= n; j += stride) { const [a, b, t] = advance(x, y, yaw, len / R * j / n, kind); out.push({ pose: pose(start.x + c * a * R - s * b * R, start.y + s * a * R + c * b * R, wrap(start.yaw + t)), gear: len > 0 ? 1 : -1, curvature }); }
    [x, y, yaw] = advance(x, y, yaw, len / R, kind);
  });
  return out;
}

/* ---------- Hybrid A* ---------- */
const PLANNER = { xyRes: 0.3, yawBins: 48, primitive: 0.5, sample: 0.1, reverse: 0.35, gearSwitch: 1.8, steerChange: 0.08, posTol: 0.35, yawTol: rad(12), maxExpansions: 100000, clearance: 0.05, interval: 10, radius: 8, extra: 3000 };
const PARK_PLANNER = { ...PLANNER, maxExpansions: 12000 };
const EXPLORE_PLANNER = { ...PLANNER, xyRes: 0.5, yawBins: 36, primitive: 0.8, sample: 0.2, maxExpansions: 4000, posTol: 1.2, yawTol: PI, extra: 200, radius: 4, interval: 15 };
const RECOVERY_PLANNER = { ...PLANNER, maxExpansions: 12000, posTol: 1.2, yawTol: PI };
const STEER = [-1, -0.5, 0, 0.5, 1].map(f => f * VEHICLE.maxSteering);
function plan(world, start, goal, cfg, costLimit = Infinity) { // costLimit: stop once nothing cheaper can be expected
  if (world.collides(start)) return null;
  const clearance = world.collides(start, cfg.clearance) ? 0 : cfg.clearance, blocked = p => world.collides(p, clearance);
  if (blocked(goal)) {
    const c = cos(goal.yaw), s = sin(goal.yaw), cands = [];
    for (let i = -7; i <= 7; i++) for (let j = -2; j <= 2; j++) {
      const al = cfg.posTol * 0.95 * i / 7, ac = cfg.posTol * 0.45 * j / 2; if (hyp(al, ac) > cfg.posTol * 0.95) continue;
      for (let k = -2; k <= 2; k++) { const dy = cfg.yawTol * 0.9 * k / 2; cands.push([hyp(al, ac) + 0.35 * Math.abs(dy), pose(goal.x + c * al - s * ac, goal.y + s * al + c * ac, goal.yaw + dy)]); }
    }
    const found = cands.sort((a, b) => a[0] - b[0]).find(q => !blocked(q[1])); if (found) goal = found[1];
  }
  const exact = !blocked(goal), field = distanceField(world, goal.x, goal.y);
  const h = p => { const base = dist(p, goal) + 0.35 * Math.abs(wrap(goal.yaw - p.yaw)), g = field.lookup(p.x, p.y); return g === Infinity ? base : Math.max(base, g); };
  const key = (p, gear) => (((pyround(p.x / cfg.xyRes) + 4096) * 8192 + pyround(p.y / cfg.xyRes) + 4096) * cfg.yawBins + Math.floor(mod(p.yaw + PI, TAU) / TAU * cfg.yawBins) % cfg.yawBins) * 3 + gear + 1;
  const pathCost = (q, gear) => { const first = q.lengths[0] > 0 ? 1 : -1; return q.length + cfg.reverse * q.reverse + cfg.gearSwitch * q.switches + (gear && gear !== first ? cfg.gearSwitch : 0); };
  // How long the last stretch of a curve into the goal can be. Most curves that fail do so there, between the cars.
  const stretches = new Map(), intoGoal = (kind, gear, R) => {
    const k = kind + gear + R; if (!stretches.has(k)) { const i = samplePath(goal, { lengths: [-gear * 15], types: [kind], radius: R }, 0.1).findIndex(m => blocked(m.pose)); stretches.set(k, i < 0 ? Infinity : (i + 1) * 0.1); }
    return stretches.get(k);
  };
  const shot = node => {
    for (const fraction of dist(node.p, goal) <= 3 ? [0.85, 1] : [0.85]) {
      const R = VEHICLE.wheelbase / Math.tan(VEHICLE.maxSteering * fraction);
      for (const q of reedsShepp(node.p, goal, R).map(q => [pathCost(q, node.gear), q]).sort((a, b) => a[0] - b[0]).slice(0, 4)) {
        const len = q[1].lengths[q[1].lengths.length - 1], into = intoGoal(q[1].types[q[1].types.length - 1], len > 0 ? 1 : -1, R);
        if (Math.abs(len) > into || samplePath(node.p, q[1], 0.1, 8).some(m => blocked(m.pose))) continue;
        const samples = samplePath(node.p, q[1], 0.1); if (samples.some(m => blocked(m.pose))) continue;
        const tail = []; let run = 0;
        samples.forEach((m, i) => {
          if (i) run += dist(samples[i - 1].pose, m.pose);
          const last = i === samples.length - 1;
          if (run >= cfg.primitive - 1e-9 || last || samples[i + 1].gear !== m.gear) { tail.push({ p: m.pose, gear: m.gear, steer: Math.atan(VEHICLE.wheelbase * m.curvature) }); run = 0; }
        });
        return { tail, cost: q[0] };
      }
    }
    return null;
  };
  const steps = Math.max(2, Math.ceil(cfg.primitive / cfg.sample));
  const nodes = [{ p: start, cost: 0, parent: -1, gear: 0, steer: 0 }], heap = new Heap(), best = new Map([[key(start, 0), 0]]);
  heap.push(h(start), 0);
  let expanded = 0, end = -1, tail = null, tolerated = -1, limit = cfg.maxExpansions;
  while (heap.size && expanded < limit) {
    const index = heap.pop(), node = nodes[index]; if (heap.lastKey > costLimit) break; expanded++;
    const toGoal = dist(node.p, goal);
    if (exact && (toGoal <= cfg.radius || expanded % cfg.interval === 1) && (tail = shot(node))) { end = index; break; }
    if (toGoal <= cfg.posTol && Math.abs(wrap(goal.yaw - node.p.yaw)) <= cfg.yawTol) {
      if (!exact) { end = index; break; }
      if (tolerated < 0) { tolerated = index; limit = Math.min(cfg.maxExpansions, expanded + cfg.extra); }
    }
    for (const gear of [1, -1]) for (const steer of STEER) {
      const ds = gear * cfg.primitive / steps, turn = ds / VEHICLE.wheelbase * Math.tan(steer), way = []; let q = node.p;
      for (let i = 0; i < steps; i++) { q = pose(q.x + ds * cos(q.yaw), q.y + ds * sin(q.yaw), wrap(q.yaw + turn)); way.push(q); }
      const cost = node.cost + cfg.primitive * (1 + (gear < 0 ? cfg.reverse : 0)) + (node.gear && node.gear !== gear ? cfg.gearSwitch : 0) + cfg.steerChange * Math.abs(steer - node.steer);
      const k = key(q, gear), old = best.get(k); if ((old !== undefined && cost >= old) || way.reverse().some(blocked)) continue; // the costly check last
      best.set(k, cost); nodes.push({ p: q, cost, parent: index, gear, steer }); heap.push(cost + h(q), nodes.length - 1);
    }
  }
  if (end < 0) end = tolerated;
  if (end < 0) return null;
  const chain = []; for (let i = end; i >= 0; i = nodes[i].parent) chain.push(nodes[i]);
  chain.reverse(); let cost = nodes[end].cost;
  if (tail) { chain.push(...tail.tail); cost += tail.cost; }
  return { poses: chain.map(n => n.p), gears: chain.map(n => n.gear), steers: chain.map(n => n.steer), cost, expanded, exact: !!tail };
}

/* ---------- plan tracker ---------- */
const SPEED = 0.8;
class Tracker {
  constructor(pl) {
    this.segments = []; this.i = 0; this.cursor = 0;
    for (let i = 1; i < pl.poses.length;) {
      const gear = pl.gears[i] || 1; let e = i; while (e + 1 < pl.poses.length && (pl.gears[e + 1] || 1) === gear) e++;
      const pts = pl.poses.slice(i - 1, e + 1), arc = [0]; for (let j = 1; j < pts.length; j++) arc.push(arc[j - 1] + dist(pts[j - 1], pts[j]));
      this.segments.push({ pts, gear, arc, steers: [0, ...pl.steers.slice(i, e + 1)], length: arc[arc.length - 1] }); i = e + 1;
    }
  }
  command(p) {
    let seg, s, left;
    for (; ;) {
      seg = this.segments[this.i]; if (!seg) return null;
      let best = this.cursor; for (let i = this.cursor; i < Math.min(seg.pts.length, this.cursor + 6); i++) if (dist(seg.pts[i], p) < dist(seg.pts[best], p)) best = i;
      this.cursor = best; const a = seg.pts[best];
      s = seg.arc[best] + (p.x - a.x) * seg.gear * cos(a.yaw) + (p.y - a.y) * seg.gear * sin(a.yaw); left = seg.length - s;
      if (left > 0.03) break; this.i++; this.cursor = 0;
    }
    s = Math.max(0, s); let i = 1; while (i < seg.pts.length - 1 && seg.arc[i] < s) i++;
    const a = seg.pts[i - 1], b = seg.pts[i], span = seg.arc[i] - seg.arc[i - 1], q = span <= 1e-12 ? 0 : (s - seg.arc[i - 1]) / span;
    const rx = a.x + (b.x - a.x) * q, ry = a.y + (b.y - a.y) * q, ryaw = wrap(a.yaw + wrap(b.yaw - a.yaw) * q);
    const lateral = -sin(ryaw) * (p.x - rx) + cos(ryaw) * (p.y - ry), heading = wrap(p.yaw - ryaw);
    const k = Math.tan(seg.steers[i]) / VEHICLE.wheelbase - lateral - seg.gear * 2 * heading;
    return { gear: seg.gear, steer: clamp(Math.atan(VEHICLE.wheelbase * k), -VEHICLE.maxSteering, VEHICLE.maxSteering), speed: SPEED * Math.max(0.25, Math.min(1, left)) };
  }
}
const drive = (p, speed, steer, dt) => pose(p.x + speed * cos(p.yaw) * dt, p.y + speed * sin(p.yaw) * dt, wrap(p.yaw + speed / VEHICLE.wheelbase * Math.tan(steer) * dt));

const S = { PI, TAU, rad, mod, wrap, hyp, dist, clamp, pyround, arange, pose, VEHICLE, AXLE_TO_CENTRE, HL, HW, footprintCentre, TrueWorld, lidarScan, UNKNOWN, FREE, OCCUPIED, PARALLEL_EDGE, RES, N, Grid, MapWorld, distanceField, reedsShepp, plan, PARK_PLANNER, EXPLORE_PLANNER, RECOVERY_PLANNER, Tracker, drive, SPEED };
if (typeof module !== 'undefined') module.exports = S; else root.Stack = S;
})(typeof self !== 'undefined' ? self : this);
