/* The lie of the land: five ways to a parking space, each with its own hills, woods and bridges. No picture here.
 * Coordinates are (x, y) in metres and a height. The parking street is always level, at height 0. */
const { PI, sin, cos, atan2, hypot, floor, abs, max, min, exp } = Math, mix = (a, b, t) => a + (b - a) * t, soft = t => (t = max(0, min(1, t))) * t * (3 - 2 * t);
export const PLAZA = { x: -1340, y: -150 }, JUNCTION = -52;
const START = [[-1380, -150], [-1225, -150]], END = [[-100, 0], [66, 0]], ALL = [-1640, 348, -700, 550];
/* lead: from the car park to where the ways part. long: the main road's way round. cut: the short way. via: the last part, for both. A third number is the radius of that corner.
 * up: the heights of the main road, [how far along it from 0 to 1, metres]. over: the same for the short cut between its two ends.
 * land: rectangles [x from, x to, y from, y to]; everything else is water. woods: where trees stand instead of houses.
 * gaps: valleys [x from, x to, y from, y to, depth]; the road crosses them on a bridge. tunnel: from one point of the main road to another.
 * arches: the old aqueduct, [middle x, y]. */
export const PLACES = [
  // from the harbour up through the town, down through the park and over the valley to the square
  { name: 'Taksim', sign: 'TAKSİM', lead: [[-1175, -105, 45], [-1100, -150, 50]], long: [[-1020, -150], [-985, -60, 40], [-895, -75, 40], [-850, 30, 45], [-760, 20, 40], [-715, 120, 40], [-620, 135, 45], [-560, 60, 45], [-480, 60]], cut: [[-1020, -150], [-960, -185, 30], [-880, -165, 30], [-840, -90, 25], [-760, -80, 25], [-720, -20, 25], [-640, 0, 30], [-590, -30, 30], [-530, 20, 30], [-480, 60]],
    via: [[-420, 60, 60], [-300, 0, 70], [-225, 40, 40], [-170, 0, 40]], up: [[0, -34], [0.1, -34], [0.2, -14], [0.26, -13], [0.36, 4], [0.43, 5], [0.55, -16], [0.6, -17], [0.66, -12], [0.76, -14], [0.88, 0], [1, 0]], over: [[0.3, -6], [0.5, 6], [0.8, -14]],
    land: [ALL], woods: [[-800, -440, 42, 260], [-470, -250, -60, 260]], gaps: [[-432, -292, -400, 500, 26]] },
  // along the water, up into the woods of Yıldız and down again to the palace
  { name: 'Beşiktaş', sign: 'BEŞİKTAŞ', lead: [[-1170, -130, 60], [-1100, -150, 60]], long: [[-1020, -150], [-960, -95, 50], [-900, 10, 45], [-945, 95, 32], [-880, 165, 34], [-790, 130, 34], [-810, 35, 32], [-720, -5, 36], [-650, 70, 36], [-560, 45, 40], [-520, -70, 45], [-450, -130]], cut: [[-1020, -150], [-960, -195, 40], [-880, -180, 40], [-790, -198, 40], [-700, -180, 40], [-600, -198, 40], [-520, -150, 40], [-450, -130]],
    via: [[-390, -140, 60], [-300, -155, 60], [-215, -140, 50], [-150, -110, 45], [-125, -40, 35]], up: [[0, 0], [0.15, 0], [0.24, 16], [0.28, 15], [0.38, 34], [0.44, 30], [0.5, 36], [0.58, 22], [0.62, 24], [0.74, 0], [1, 0]], over: [[0.2, 2], [0.34, 15], [0.42, 13], [0.55, 24], [0.8, 4]],
    land: [[-1640, -1285, -700, 300], [-1285, -1200, -167, 300], [-1201, -1139, -153, 300], [-1140, -1050, -167, 300], [-1050, -480, -210, 300], [-480, -352, -170, 300], [-353, 348, -167, 550]], woods: [[-1000, -480, -55, 300]], gaps: [[-782, -668, -110, 420, 24]], tunnel: [[-551, 27], [-526, -52]] },
  // up to the Bosphorus Bridge, a long way over the water, and down on the other side
  { name: 'Kadıköy', sign: 'KADIKÖY', lead: [[-1180, -200, 45], [-1110, -190, 40], [-1080, -150, 40]], long: [[-1020, -150], [-985, -45, 40], [-900, -50, 36], [-875, 60, 36], [-780, 70, 36], [-750, -30, 36], [-680, -60, 40]], cut: [[-1020, -150], [-940, -190, 34], [-880, -140, 26], [-800, -175, 26], [-750, -110, 26], [-680, -60]],
    via: [[-600, -100, 90], [-240, -100, 80], [-165, -40, 45], [-130, 0, 30]], up: [[0, 0], [0.12, 0], [0.22, 15], [0.28, 13], [0.4, 32], [0.5, 36], [0.6, 40], [0.72, 36], [0.885, 0], [1, 0]], over: [[0.35, 4], [0.7, 24]],
    land: [[-1640, -590, -700, 260], [-262, 348, -350, 550]], woods: [[-960, -700, 5, 260]], gaps: [] },
  // hairpins down the hill, the low bridge with the fishermen, and up again to the tower
  { name: 'Galata', sign: 'GALATA', lead: [[-1190, -150, 34], [-1165, -70, 34], [-1105, -70, 34], [-1080, -150, 34]], long: [[-1040, -150], [-996, -150, 30], [-996, 40, 32], [-930, 40, 32], [-930, -80, 32], [-864, -80, 32], [-864, 40, 32], [-798, 40, 32], [-798, -110, 34], [-690, -110, 40], [-620, -150]], cut: [[-1040, -150], [-985, -215, 30], [-880, -200, 30], [-840, -150, 25], [-760, -170, 25], [-700, -200, 30], [-620, -150]],
    via: [[-560, -150, 60], [-300, -150, 60], [-250, -90, 32], [-180, -130, 30], [-140, -60, 30], [-125, 0, 24]], up: [[0, -16], [0.12, -16], [0.24, 6], [0.3, 5], [0.43, 30], [0.47, 30], [0.62, -12], [0.79, -12], [0.9, 0], [1, 0]], over: [[0.35, 14], [0.45, 12], [0.7, -3]],
    land: [[-1640, -545, -700, 260], [-352, 348, -350, 550]], woods: [[-968, -828, -108, 110]], gaps: [], arches: [-798, -32] },
  // through the forest and a tunnel, a village in the middle of it, over the high viaduct, and in among the towers
  { name: 'Şişli', sign: 'ŞİŞLİ', lead: [[-1185, -100, 40], [-1115, -100, 40], [-1080, -150, 40]], long: [[-1040, -150], [-985, -80, 40], [-1010, 20, 36], [-930, 90, 40], [-840, 40, 40], [-850, -60, 36], [-760, -100, 40], [-690, -10, 45], [-610, 40, 45], [-520, 0]], cut: [[-1040, -150], [-960, -200, 36], [-870, -180, 36], [-800, -225, 36], [-700, -200, 36], [-650, -110, 30], [-590, -60, 30], [-520, 0]],
    via: [[-460, 20, 90], [-300, 20, 70], [-225, 20, 26], [-225, -70, 24], [-135, -70, 24], [-135, 0, 24]], up: [[0, -14], [0.08, -14], [0.17, 6], [0.22, 2], [0.3, 20], [0.38, 4], [0.5, 26], [0.55, 22], [0.64, 26], [0.7, 20], [0.82, 10], [0.9, 0], [1, 0]], over: [[0.3, 12], [0.5, -4], [0.8, 14]],
    land: [ALL], woods: [[-1075, -872, -330, 280], [-700, -455, -330, 280], [-470, -300, -260, 260]], gaps: [[-478, -318, -400, 500, 42]], tunnel: [[-1000, 28], [-945, 77]] },
];
const inside = (l, x, y, edge = 0) => x > l[0] + edge && x < l[1] - edge && y > l[2] + edge && y < l[3] - edge;
/* straights and round corners, a point every half metre, and no sudden turn of the wheel anywhere */
function line(points) {
  const v = points.flatMap((p, i) => {
    const a = points[i - 1], b = points[i + 1]; if (!a || !b) return [p]; const u = hypot(a[0] - p[0], a[1] - p[1]), v = hypot(b[0] - p[0], b[1] - p[1]), f = [(a[0] - p[0]) / u, (a[1] - p[1]) / u], t = [(b[0] - p[0]) / v, (b[1] - p[1]) / v];
    const half = Math.acos(max(-1, min(1, f[0] * t[0] + f[1] * t[1]))) / 2; if (half > 1.565) return [p]; const back = min((p[2] ?? 50) / Math.tan(half), u / 2, v / 2), R = back * Math.tan(half), m = hypot(f[0] + t[0], f[1] + t[1]), c = [p[0] + (f[0] + t[0]) / m * R / sin(half), p[1] + (f[1] + t[1]) / m * R / sin(half)];
    const w = atan2(p[1] + f[1] * back - c[1], p[0] + f[0] * back - c[0]), e = atan2(p[1] + t[1] * back - c[1], p[0] + t[0] * back - c[0]), turn = atan2(sin(e - w), cos(e - w)), n = max(2, Math.ceil(abs(turn) * R / 2)); return Array.from({ length: n + 1 }, (_, k) => [c[0] + R * cos(w + turn * k / n), c[1] + R * sin(w + turn * k / n)]);
  });
  const spaced = v => { const L = [0]; for (let i = 1; i < v.length; i++) L.push(L[i - 1] + hypot(v[i][0] - v[i - 1][0], v[i][1] - v[i - 1][1])); const n = floor(L.at(-1) * 2), out = []; for (let i = 0, k = 0; i <= n; i++) { const s = L.at(-1) * i / n; while (k < L.length - 2 && L[k + 1] < s) k++; const t = (s - L[k]) / (L[k + 1] - L[k] || 1); out.push([mix(v[k][0], v[k + 1][0], t), mix(v[k][1], v[k + 1][1], t)]); } return out; };
  let p = spaced(v); for (const c of [0, 1]) p = p.map(q => [...q]).map((_, i, a) => [smooth(a, i, 10, 0), smooth(a, i, 10, 1)]); return spaced(p);
}
const smooth = (a, i, r, k) => { const w = min(r, i, a.length - 1 - i); let t = 0; for (let j = i - w; j <= i + w; j++) t += a[j][k]; return t / (2 * w + 1); };
/* how far from the middle of the main road to its edge */
const roadHalf = s => { const x = s - 40; return x < 26 ? 10 : x < 42 ? 10 - (x - 26) / 16 * 4 : 6; };
function trace(place, middle) {
  const pts = line([...START, ...place.lead, ...middle, ...place.via, ...END]).map(([x, y]) => ({ x, y })), n = pts.length - 1, length = pts.reduce((l, p, i) => i ? l + hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0, 0), step = length / n;
  pts.forEach((p, i) => { const a = pts[max(0, i - 1)], b = pts[min(n, i + 1)]; p.yaw = atan2(b.y - a.y, b.x - a.x); });
  const at = (s, d = 0) => { const f = max(0, min(n - 1.001, s / step)), i = floor(f), a = pts[i], b = pts[i + 1], t = f - i, yaw = a.yaw + atan2(sin(b.yaw - a.yaw), cos(b.yaw - a.yaw)) * t; return { x: a.x + (b.x - a.x) * t - sin(yaw) * d, y: a.y + (b.y - a.y) * t + cos(yaw) * d, yaw }; };
  const find = (p, near) => { let best = 0, d = Infinity; const from = near === undefined ? 0 : max(0, floor(near / step) - 40), to = near === undefined ? n : min(n, floor(near / step) + 40); for (let i = from; i <= to; i++) { const e = hypot(pts[i].x - p.x, pts[i].y - p.y); if (e < d) { d = e; best = i; } } const q = pts[best], c = cos(q.yaw), k = sin(q.yaw), along = c * (p.x - q.x) + k * (p.y - q.y); return { s: best * step + max(-step, min(step, along)), d: -k * (p.x - q.x) + c * (p.y - q.y), yaw: q.yaw }; };
  // the speed a careful driver keeps through the bends of the next 20 m
  const turned = (a, b) => abs(atan2(sin(a - b), cos(a - b))), calm = s => { let k = 0; for (let e = s; e < s + 20; e += 5) k = max(k, turned(at(e + 5).yaw, at(e).yaw) / 5); return Math.sqrt(11 / max(k, 0.001)); };
  const slope = s => (pts[min(n, floor((s + 3) / step))].h - pts[max(0, min(n, floor((s - 3) / step)))].h) / 6; // metres up for every metre forward
  return { place, pts, step, calm, slope, half: roadHalf, length, at, find, sOf: x => { let k = 0; while (pts[k].x < x) k++; return k * step; } };
}
/* heights between the given ones, with the edges of the slopes rounded off */
function profile(pts, knots, r) {
  const n = pts.length - 1; let k = 0; const h = pts.map((_, i) => { const t = i / n; while (k < knots.length - 2 && knots[k + 1][0] < t) k++; const [a, b] = [knots[k], knots[k + 1]]; return [mix(a[1], b[1], max(0, min(1, (t - a[0]) / (b[0] - a[0]))))]; });
  let run = h; for (let turn = 0; turn < 2; turn++) { const sum = [0]; run.forEach(v => sum.push(sum.at(-1) + v[0])); run = run.map((_, i) => { const w = min(r, i, n - i); return [(sum[i + w + 1] - sum[i - w]) / (2 * w + 1)]; }); } return run.map(v => v[0]);
}
/* route: the road the player is on. main and cut: both ways. The cut keeps its distance to the main road in apart. */
export let route, main, cut;
export const take = r => { route = r; };
/* the height of the road, and of the ground beside it, anywhere on the map */
const CELL = 5, X0 = -1640, Y0 = -400, NX = 400, NY = 190, hills = new Float32Array(NX * NY), close = new Float32Array(NX * NY);
export const near = (x, y) => close[min(NY - 1, max(0, Math.round((y - Y0) / CELL))) * NX + min(NX - 1, max(0, Math.round((x - X0) / CELL)))]; // metres to the nearest road, roughly
export function up(x, y) { // a smooth curve through the grid, so that no car ever jolts
  const f = min(NX - 2.01, max(1, (x - X0) / CELL)), g = min(NY - 2.01, max(1, (y - Y0) / CELL)), i = Math.round(f), j = Math.round(g), a = f - i, b = g - j, u = [(0.5 - a) ** 2 / 2, 0.75 - a * a, (0.5 + a) ** 2 / 2], v = [(0.5 - b) ** 2 / 2, 0.75 - b * b, (0.5 + b) ** 2 / 2]; let h = 0;
  for (let m = 0; m < 3; m++) for (let k = 0; k < 3; k++) h += hills[(j + m - 1) * NX + i + k - 1] * u[k] * v[m]; return h;
}
export const wet = (x, y, edge = 0) => !main.place.land.some(l => inside(l, x, y, edge)), wood = (x, y, edge = 0) => main.place.woods.some(l => inside(l, x, y, edge));
/* how deep the ground lies below the road's height: a valley, or the sea */
export const deep = (x, y) => main.place.gaps.reduce((d, l) => max(d, inside(l, x, y) ? l[4] * soft(min(x - l[0], l[1] - x, y - l[2], l[3] - y) / 38) : 0), 0);
export const air = (x, y) => wet(x, y) || deep(x, y) > 1.5; // the road is a bridge here
/* the hill over a tunnel: how high it is above the road, or 0 */
export const mound = d => 8.6 * soft((27 - abs(d)) / 17), LINING = 7.3;
export let base = 0; // the height of the car park, just above the sea
export function go(k) {
  const place = PLACES[k]; route = main = trace(place, place.long); cut = trace(place, place.cut); cut.apart = cut.pts.map(p => { const f = main.find(p); return hypot(main.at(f.s).x - p.x, main.at(f.s).y - p.y); });
  const first = cut.apart.findIndex(d => d > 0.6), last = cut.apart.findLastIndex(d => d > 0.6); cut.from = first * cut.step; cut.to = last * cut.step; main.from = main.find(cut.pts[first]).s; main.to = main.find(cut.pts[last]).s;
  cut.half = s => 6 - 2.4 * max(0, min(1, (cut.apart[min(cut.apart.length - 1, floor(s / cut.step))] - 3) / 8));
  // where on the main road somebody on the cut would be
  main.beside = s => route === main ? s : s < cut.from ? s : s > cut.to ? s - cut.to + main.to : main.from + (s - cut.from) / (cut.to - cut.from) * (main.to - main.from);
  main.tunnel = place.tunnel?.map(([x, y]) => main.find({ x, y }).s); base = place.up[0][1]; const long = profile(main.pts, place.up, 44), high = s => long[max(0, min(long.length - 1, Math.round(s / main.step)))], part = cut.pts.slice(first, last + 1), short = profile(part, [[0, high(main.from)], ...place.over, [1, high(main.to)]], 40);
  const nodes = []; main.pts.forEach((p, i) => { if (i % 5 === 0) nodes.push([p.x, p.y, long[i]]); }); part.forEach((p, i) => { if (i % 5 === 0) nodes.push([p.x, p.y, short[i]]); });
  const w = new Float32Array(NX * NY), add = (list, r, e, big) => { for (const [x, y, h] of list) for (let j = max(0, Math.ceil((y - r - Y0) / CELL)); j <= min(NY - 1, (y + r - Y0) / CELL); j++) for (let i = max(0, Math.ceil((x - r - X0) / CELL)); i <= min(NX - 1, (x + r - X0) / CELL); i++) { const d = (X0 + i * CELL - x) ** 2 + (Y0 + j * CELL - y) ** 2; if (d > r * r) continue; const k = big / (d + e) ** 2; hills[j * NX + i] += k * h; w[j * NX + i] += k; } };
  hills.fill(0); close.fill(1e9); add(nodes, 55, 2, 1); add([...nodes.filter((_, i) => i % 10 === 0), [120, 200, 0], [120, -200, 0]], 2000, 500, 5); // the road shapes the land beside it; far away it is a gentle mean of all of it
  for (const [x, y] of nodes) for (let j = max(0, floor((y - 90 - Y0) / CELL)); j <= min(NY - 1, (y + 90 - Y0) / CELL); j++) for (let i = max(0, floor((x - 90 - X0) / CELL)); i <= min(NX - 1, (x + 90 - X0) / CELL); i++) { const c = j * NX + i, d = hypot(X0 + i * CELL - x, Y0 + j * CELL - y); if (d < close[c]) close[c] = d; }
  for (let j = 0, c = 0; j < NY; j++) for (let i = 0; i < NX; i++, c++) { const x = X0 + i * CELL, y = Y0 + j * CELL, flat = soft((x + 125) / 45), start = soft((-1255 - x) / 30); hills[c] = mix(mix(hills[c] / w[c], 0, flat), base, start); }
  for (const r of [main, cut]) r.pts.forEach(p => { p.h = up(p.x, p.y); });
}
