/* What you see: Istanbul at night, on five ways to a parking space. No game rules here.
 * Game coordinates are (x, y) in metres; on screen that is x to the right and y away from the viewer. */
import * as T from 'three';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
import { car, carPark, terrace, ground, isShared } from './look.js';
import { t } from './lang.js';
export { car };
const { PI, sin, cos, atan2, hypot, floor, abs, max, min } = Math;
export const C = { sky: '#2b1c66', road: '#2f2658', paint: '#cfc3e6', pink: '#ff2f86', cyan: '#6ff5e4', cream: '#fff1c9', cars: ['#8d93a3', '#15161c', '#d9dbe2', '#2a3560', '#5a1626'], taxi: '#0a6f78' };
export const PLAZA = { x: -1340, y: -150 }, JUNCTION = -52;

/* ---------- the five routes. They all leave the same car park and end in the same kind of street ----------
 * long: the main road's way round. cut: the short way through the back streets, leaving to the right and coming back.
 * land: rectangles [x from, x to, y from, y to]; everything else is water. */
const START = [[-1380, -150], [-1340, -150], [-1250, -150], [-1150, -150], [-1105, -150], [-1080, -150]], END = [[-70, 0], [-40, 0], [0, 0], [66, 0]], WEST = [-612, -352, -500, 200];
/* a road of straights and round corners: every corner of the line is cut with a curve of r metres */
const corners = (line, r) => line.flatMap((p, i) => {
  const a = line[i - 1], b = line[i + 1]; if (!a || !b) return [p]; const u = hypot(a[0] - p[0], a[1] - p[1]), v = hypot(b[0] - p[0], b[1] - p[1]), from = [(a[0] - p[0]) / u, (a[1] - p[1]) / u], to = [(b[0] - p[0]) / v, (b[1] - p[1]) / v];
  const half = Math.acos(max(-1, min(1, from[0] * to[0] + from[1] * to[1]))) / 2, back = min(r / Math.tan(half), u / 2, v / 2), R = back * Math.tan(half), m = hypot(from[0] + to[0], from[1] + to[1]), c = [p[0] + (from[0] + to[0]) / m * R / sin(half), p[1] + (from[1] + to[1]) / m * R / sin(half)];
  const w = atan2(p[1] + from[1] * back - c[1], p[0] + from[0] * back - c[0]), e = atan2(p[1] + to[1] * back - c[1], p[0] + to[0] * back - c[0]), turn = atan2(sin(e - w), cos(e - w)); return Array.from({ length: 7 }, (_, k) => [c[0] + R * cos(w + turn * k / 6), c[1] + R * sin(w + turn * k / 6)]);
});
export const PLACES = [
  { name: 'Taksim', sign: 'TAKSİM', long: [[-1020, -138], [-985, -84], [-935, -6], [-860, 44], [-740, 52], [-620, 40], [-560, -10], [-520, -84], [-470, -136]], cut: [[-1020, -156], [-965, -178], [-905, -168], [-850, -186], [-780, -190], [-715, -166], [-650, -172], [-590, -184], [-525, -164]], via: [[-420, -150], [-395, -150], [-340, -150], [-250, -150], [-205, -138], [-172, -98], [-140, -30], [-100, -2]], land: [[-1640, -600, -700, 66], WEST, [-252, 348, -350, 550]] },
  { name: 'Beşiktaş', sign: 'BEŞİKTAŞ', long: [[-1015, -134], [-990, -70], [-985, 20], [-930, 84], [-840, 92], [-780, 40], [-700, 20], [-610, 34], [-555, -20], [-515, -96], [-465, -140]], cut: [[-1015, -158], [-950, -186], [-880, -206], [-820, -180], [-750, -168], [-690, -196], [-620, -202], [-550, -172]], via: [[-420, -150], [-395, -150], [-340, -150], [-295, -155], [-245, -143], [-200, -146], [-158, -128], [-130, -88], [-116, -40], [-97, -9]], land: [[-1640, -600, -700, 106], WEST, [-353, 348, -167, 550]] },
  { name: 'Kadıköy', sign: 'KADIKÖY', long: [[-1020, -140], [-960, -100], [-925, -20], [-850, 20], [-770, -14], [-690, 10], [-640, 74], [-570, 70], [-530, -10], [-500, -96], [-455, -142]], cut: [[-1020, -157], [-955, -176], [-890, -200], [-830, -196], [-770, -170], [-700, -176], [-640, -206], [-570, -190], [-510, -162]], via: [[-420, -150], [-395, -150], [-350, -150], [-312, -138], [-240, -90], [-153, -32], [-112, -7]], land: [[-1640, -600, -700, 220], [-612, -322, -500, 200], [-168, 348, -350, 550]] },
  // hairpins up and down the hill
  { name: 'Galata', sign: 'GALATA', long: corners([[-1060, -150], [-996, -150], [-996, 45], [-930, 45], [-930, -65], [-864, -65], [-864, 45], [-798, 45], [-798, -150], [-600, -150]], 32), cut: corners([[-1060, -150], [-1010, -158], [-965, -270], [-880, -270], [-860, -190], [-770, -190], [-740, -270], [-680, -250], [-650, -150], [-600, -150]], 26), via: [[-420, -150], [-395, -150], [-340, -150], [-250, -150], [-205, -156], [-168, -134], [-150, -84], [-134, -30], [-104, -4]], land: [[-1640, -600, -700, 130], WEST, [-252, 348, -350, 550]] },
  // city blocks: straight, corner, straight
  { name: 'Şişli', sign: 'ŞİŞLİ', long: corners([[-1060, -150], [-1000, -150], [-1000, -30], [-890, -30], [-890, 80], [-750, 80], [-750, -40], [-640, -40], [-640, -150], [-560, -150]], 30), cut: corners([[-1060, -150], [-930, -150], [-930, -225], [-860, -225], [-860, -290], [-740, -290], [-740, -150], [-560, -150]], 20), via: [[-420, -150], [-395, -150], [-340, -150], [-250, -150], ...corners([[-240, -150], [-200, -150], [-200, -75], [-126, -75], [-126, 0], [-80, 0]], 24).slice(1, -1)], land: [[-1640, -600, -700, 200], WEST, [-252, 348, -350, 550]] },
];
/* a route is a list of points every half metre */
function trace(place, middle) {
  const v = [...START, ...middle, ...place.via, ...END].map(p => new T.Vector3(p[0], p[1], 0));
  const curve = new T.CatmullRomCurve3(v, false, 'centripetal'); curve.arcLengthDivisions = 2000; const n = floor(curve.getLength() * 2), pts = curve.getSpacedPoints(n).map(p => ({ x: p.x, y: p.y })), step = curve.getLength() / n;
  pts.forEach((p, i) => { const a = pts[max(0, i - 1)], b = pts[min(n, i + 1)]; p.yaw = atan2(b.y - a.y, b.x - a.x); });
  const at = (s, d = 0) => { const f = max(0, min(n - 1.001, s / step)), i = floor(f), a = pts[i], b = pts[i + 1], t = f - i, yaw = a.yaw + (b.yaw - a.yaw) * t; return { x: a.x + (b.x - a.x) * t - sin(yaw) * d, y: a.y + (b.y - a.y) * t + cos(yaw) * d, yaw }; };
  const find = (p, near) => { let best = 0, d = Infinity; const from = near === undefined ? 0 : max(0, floor(near / step) - 40), to = near === undefined ? n : min(n, floor(near / step) + 40); for (let i = from; i <= to; i++) { const e = hypot(pts[i].x - p.x, pts[i].y - p.y); if (e < d) { d = e; best = i; } } const q = pts[best], c = cos(q.yaw), k = sin(q.yaw), along = c * (p.x - q.x) + k * (p.y - q.y); return { s: best * step + max(-step, min(step, along)), d: -k * (p.x - q.x) + c * (p.y - q.y), yaw: q.yaw }; };
  // the speed a careful driver keeps through the bends of the next 20 m
  const calm = s => { let k = 0; for (let e = s; e < s + 20; e += 5) k = max(k, abs(at(e + 5).yaw - at(e).yaw) / 5); return Math.sqrt(11 / max(k, 0.001)); };
  return { place, pts, step, calm, half: roadHalf, length: n * step, at, find, sOf: x => { let k = 0; while (pts[k].x < x) k++; return k * step; }, wet: (x, y, edge = 0) => !place.land.some(l => x > l[0] + edge && x < l[1] - edge && y > l[2] + edge && y < l[3] - edge) };
}
/* how far from the middle of the main road to its edge */
const roadHalf = s => { const x = s - 40; return x < 26 ? 10 : x < 42 ? 10 - (x - 26) / 16 * 4 : 6; };

/* route: the road the player is on. main and cut: both ways. The cut keeps its distance to the main road in apart. */
export let route, main, cut;
export const take = r => { route = r; };
export function go(k) {
  const place = PLACES[k]; route = main = trace(place, place.long); cut = trace(place, place.cut); cut.apart = cut.pts.map(p => { const f = main.find(p); return hypot(main.at(f.s).x - p.x, main.at(f.s).y - p.y); });
  const first = cut.apart.findIndex(d => d > 0.6), last = cut.apart.findLastIndex(d => d > 0.6); cut.from = first * cut.step; cut.to = last * cut.step; main.from = main.find(cut.pts[first]).s; main.to = main.find(cut.pts[last]).s;
  cut.half = s => 6 - 2.4 * max(0, min(1, (cut.apart[min(cut.apart.length - 1, floor(s / cut.step))] - 3) / 8));
  // where on the main road somebody on the cut would be
  main.beside = s => route === main ? s : s < cut.from ? s : s > cut.to ? s - cut.to + main.to : main.from + (s - cut.from) / (cut.to - cut.from) * (main.to - main.from);
}
go(0);

const seeded = seed => { let r = seed; return () => (r = r * 16807 % 2147483647) / 2147483647; };
const tint = (geo, colour) => { const g = geo.index ? geo.toNonIndexed() : geo, c = new T.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new T.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
const moved = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => geo.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1)));
const box = (l, h, w, x, y, z, colour) => tint(moved(new T.BoxGeometry(l, h, w), x, y, z), colour);
const tube = (r1, r2, h, x, y, z, colour, n = 20) => tint(moved(new T.CylinderGeometry(r1, r2, h, n), x, y, z), colour);

export const put = (o, x, y, yaw = 0) => { o.position.x = x; o.position.z = -y; o.rotation.set(0, yaw, 0); return o; };

/* ---------- textures drawn here, so there are no picture files ---------- */
const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
export const softDot = canvas(128, 128, q => { const g = q.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.35, '#ffffff70'); g.addColorStop(1, '#fff0'); q.fillStyle = g; q.fillRect(0, 0, 128, 128); });
const flat = (l, w, material, x, y, yaw = 0, h = 0.02) => { const m = new T.Mesh(new T.PlaneGeometry(l, w), material); if (material.normalMap) { const u = m.geometry.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, u.getX(i) * l / 5, u.getY(i) * w / 5); } m.rotation.set(-PI / 2, 0, yaw); m.position.set(x, h, -y); m.receiveShadow = true; return m; };
const paintMaterial = new T.MeshLambertMaterial({ color: C.paint, emissive: C.paint, emissiveIntensity: 0.16 });
export function words(text, wide, tall, x, y, yaw = 0, strength = 0.3) {
  const map = canvas(8, 8, () => {}); const c = map.image, q = c.getContext('2d'); q.font = '360px Anton'; const m = q.measureText(text); c.width = m.width + 16; c.height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + 16; q.font = '360px Anton'; q.fillStyle = '#fff'; q.fillText(text, 8, m.actualBoundingBoxAscent + 8);
  return flat(wide, tall, new T.MeshLambertMaterial({ map, transparent: true, color: '#efe6ff', emissive: '#efe6ff', emissiveMap: map, emissiveIntensity: strength, depthWrite: false }), x, y, yaw, 0.045);
}
export const bayLines = b => { const g = new T.Group(); for (const [l, w, x, z] of [[b.l, 0.12, 0, b.w / 2], [b.l, 0.12, 0, -b.w / 2], [0.12, b.w, b.l / 2, 0], [0.12, b.w, -b.l / 2, 0]]) g.add(flat(l, w, paintMaterial, x, z)); return put(g, b.x, b.y, b.yaw); };

/* the sign over the road before the two ways part */
function fork(world, solid) {
  const s = main.from - 22, p = main.at(s), up = (d, h) => { const q = main.at(s, d); return [q.x, h, -q.y]; }, sign = (d, w, big, small, colour) => {
    const map = canvas(512, 512 * 2.6 / w, (q, W, H) => { q.fillStyle = colour; q.fillRect(0, 0, W, H); q.strokeStyle = '#fff'; q.lineWidth = 10; q.strokeRect(12, 12, W - 24, H - 24); q.fillStyle = '#fff'; q.textAlign = 'center'; q.font = `${H * 0.4}px Anton`; q.fillText(big, W / 2, H * 0.5, W - 60); q.font = `${H * 0.24}px Anton`; q.fillText(small, W / 2, H * 0.83); });
    const m = new T.Mesh(new T.PlaneGeometry(w, 2.6), new T.MeshBasicMaterial({ map, toneMapped: false })); m.position.set(...up(d, 7.1)); m.rotation.y = p.yaw - PI / 2; m.translateZ(0.3); world.add(m);
  };
  sign(3.2, 5.6, route.place.sign + '  ↑', t('wide and long'), '#3d2f86'); sign(-3.2, 5.6, `${t('SHORT CUT')}  ↗`, t('short and narrow'), '#c2186a');
  for (const d of [7, -7]) solid.push(tube(0.16, 0.2, 8.6, ...up(d, 4.3), '#3a3846', 10)); solid.push(tint(moved(new T.BoxGeometry(0.25, 0.25, 14), ...up(0, 8.6), 0, p.yaw), '#3a3846'));
}

/* the end of a race: a chequered line and a banner over it */
export function finish(s) {
  const g = new T.Group(), p = main.at(s), chequer = canvas(256, 64, (q, w, h) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { q.fillStyle = (x + y) % 2 ? '#f6f0ff' : '#160f33'; q.fillRect(x * 16, y * 16, 16, 16); } });
  g.add(flat(12, 3, new T.MeshLambertMaterial({ map: chequer, emissive: '#fff', emissiveMap: chequer, emissiveIntensity: 0.25 }), p.x, p.y, p.yaw - PI / 2, 0.05));
  const map = canvas(1024, 170, (q, w, h) => { q.fillStyle = C.pink; q.fillRect(0, 0, w, h); q.fillStyle = '#fff'; q.textAlign = 'center'; q.font = '130px Anton'; q.fillText(t('FINISH'), w / 2, 134); for (let x = 0; x < 4; x++) for (let y = 0; y < 3; y++) for (const e of [0, w - 228]) { q.fillStyle = (x + y) % 2 ? '#f6f0ff' : '#160f33'; q.fillRect(e + x * 57, y * 57, 57, 57); } });
  const banner = new T.Mesh(new T.PlaneGeometry(13.4, 2.2), new T.MeshBasicMaterial({ map, toneMapped: false })); banner.position.set(p.x, 6.6, -p.y); banner.rotation.y = p.yaw - PI / 2; g.add(banner);
  for (const d of [6.8, -6.8]) { const q = main.at(s, d); g.add(new T.Mesh(tube(0.16, 0.2, 7.8, q.x, 3.9, -q.y, '#3a3846', 10), trimLike)); }
  return g;
}
const trimLike = new T.MeshLambertMaterial({ vertexColors: true });
/* a name over a car */
export function tag(colour) {
  const map = canvas(512, 128, () => {}), s = new T.Sprite(new T.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false })); s.scale.set(4.4, 1.1, 1); s.position.y = 2.7; let now = '';
  s.write = text => { if (text === now) return; now = text; const q = map.image.getContext('2d'); q.clearRect(0, 0, 512, 128); q.font = '84px Anton'; q.textAlign = 'center'; q.lineWidth = 18; q.lineJoin = 'round'; q.strokeStyle = '#140d33'; q.strokeText(text, 256, 96, 480); q.fillStyle = colour; q.fillText(text, 256, 96, 480); map.needsUpdate = true; }; return s;
}

/* ---------- the city ---------- */
export function city(scene) {
  const rnd = seeded(5), solid = [], shine = [], world = new T.Group(); scene.add(world);
  const on = (r, p, edge) => { const f = r.find(p); return (r === main || (f.s > cut.from && f.s < cut.to)) && abs(f.d) < r.half(f.s) + edge; }, other = r => r === main ? cut : main, forked = (r, s) => s > r.from - 5 && s < r.to + 5;
  const ribbon = (from, to, a, b, colour, h, dash = 0, road = main, edge = null) => { // a strip along a road between two offsets, left out within edge of the other road
    const v = []; for (let s = from; s < to; s += dash ? dash * 2 : 2) { const e = min(to, s + (dash || 2)), p = road.at(s, a(s)), q = road.at(s, b(s)), r = road.at(e, b(e)), t = road.at(e, a(e)); if (edge !== null && forked(road, s) && [p, q, r, t].some(k => on(other(road), k, edge))) continue; v.push(p.x, h, -p.y, t.x, h, -t.y, r.x, h, -r.y, p.x, h, -p.y, r.x, h, -r.y, q.x, h, -q.y); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(v.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('uv', new T.Float32BufferAttribute(v.filter((_, i) => i % 3 !== 1).map(k => k / 5), 2)); const m = new T.Mesh(g, colour); m.receiveShadow = true; world.low.add(m);
  };
  const kind = PLACES.indexOf(route.place), wet = route.wet, shore = (s, side) => [12, 28].some(d => { const p = route.at(s, side * d); return wet(p.x, p.y); }), sJ = route.sOf(JUNCTION), sEnd = route.length, k = v => () => v, wide = i => s => i * main.half(s), stripe = paintMaterial, ROAD = ground('asphalt'), SLABS = ground('pavement'); world.low = new T.Group(); world.add(world.low);
  // ground: land on both shores, water between
  const land = new T.MeshLambertMaterial({ color: '#15131f' }), waterM = ground('water', '#0b1238');
  world.low.add(flat(3400, 2200, waterM, -500, 0, 0, -1.4), ...route.place.land.map(([a, b, c, d]) => flat(b - a, d - c, land, (a + b) / 2, (c + d) / 2, 0, -0.06)));
  for (let i = 0; i < 260; i++) { const x = -350 + rnd() * (kind === 1 ? 330 : 190), y = -150 + (rnd() < 0.5 ? -1 : 1) * (12 + rnd() * 130), near = route.find({ x, y }); if (!wet(x, y, -4) || abs(near.d) < 12) continue; shine.push(box(1.5 + rnd() * 5, 0.02, 0.18, x, -1.36, -y, rnd() < 0.7 ? '#4a47a8' : '#a9669b')); }
  const KERB = SLABS, narrow = 1.6; ribbon(0, sEnd + 1, wide(-1), wide(1), ROAD, 0.0); ribbon(cut.from - 4, cut.to + 4, s => -cut.half(s), s => cut.half(s), ROAD, 0.01, 0, cut);
  for (const i of [1, -1]) { const o = i > 0 ? 0 : 3.4, n = i > 0 ? 0 : narrow; ribbon(68, sEnd, s => i * main.half(s) - o, s => i * main.half(s) - o + 3.4, KERB, 0.12, 0, main, 0.1); ribbon(cut.from, cut.to, s => i * cut.half(s) - n, s => i * cut.half(s) - n + narrow, KERB, 0.12, 0, cut, 0.1); }
  world.low.add(flat(66, 96, ROAD, PLAZA.x - 6, PLAZA.y, 0, -0.01), flat(60, 700, SLABS, 98, 0, 0, -0.01));
  ribbon(82, sJ - 8, k(0.12), k(0.24), stripe, 0.03); ribbon(82, sJ - 8, k(-0.24), k(-0.12), stripe, 0.03); for (const d of [3.1, -3.1]) ribbon(84, sJ - 10, k(d - 0.07), k(d + 0.07), stripe, 0.03, 3);
  world.low.add(flat(11, 170, ROAD, JUNCTION + 6, 0, 0, 0.13)); // the cross street
  for (let i = 0; i < 9; i++) world.add(flat(2.6, 0.6, paintMaterial, JUNCTION - 5, -5.2 + i * 1.3, 0, 0.14), flat(2.6, 0.6, paintMaterial, JUNCTION + 16, -5.2 + i * 1.3, 0, 0.14));
  world.add(words(route.place.sign, 9.5, 54 / route.place.sign.length, -14, 0, -PI / 2, 0.12));
  for (const back of [75, 40]) { const p = main.at(main.from - back, -3.1); world.add(words(t('SHORT CUT'), 5, 9, p.x, p.y, p.yaw - PI / 2, 0.35)); } // the short cut
  fork(world, solid);

  // a rail wherever the road runs beside water, and the people who fish there day and night
  for (let s = 82; s < sJ; s += 4) for (const d of [9.6, -9.6]) { if (!shore(s + 2, Math.sign(d))) continue; const p = route.at(s + 2, d); solid.push(tint(moved(new T.BoxGeometry(4.1, 0.12, 0.12), p.x, 1.15, -p.y, 0, p.yaw), '#4a4856'), box(0.12, 1.1, 0.12, p.x, 0.6, -p.y, '#4a4856')); if (kind !== 2 && rnd() < 0.62) { const i = Math.sign(d), z = -(p.y - i * 0.55), x = p.x + rnd() * 2; solid.push(tube(0.2, 0.28, 0.95, x, 0.85, z, C.cars[floor(rnd() * 5)], 8), tint(moved(new T.SphereGeometry(0.19, 8, 6), x, 1.52, z), '#d8c6da'), tint(moved(new T.CylinderGeometry(0.025, 0.025, 3.4, 4), x, 2.2, z - i * 1.5, -i * 1.05), '#d8cdf0')); } }
  // lamps with a pool of light
  const pool = new T.MeshBasicMaterial({ map: softDot, color: '#ffb48a', transparent: true, opacity: 0.20, depthWrite: false, blending: T.AdditiveBlending }), pools = [];
  for (let s = 72, i = 0; s < sEnd - 6; s += 17, i++) { const side = i % 2 ? 1 : -1, x = route.at(s).x; if (abs(x - JUNCTION - 6) < 10) continue; const h = side * (main.half(s) + 0.7), p = route.at(s, h); if (forked(main, s) && on(cut, p, 0.6)) continue; const q = route.at(s, h - side * 2.2); pools.push(q); if (x > -8) continue; solid.push(tube(0.07, 0.11, 7, p.x, 3.5, -p.y, '#3a3846', 8)); const arm = moved(new T.BoxGeometry(0.1, 0.1, 2.4), 0, 0, 0, 0, p.yaw); solid.push(tint(arm.translate((p.x + q.x) / 2, 7, -(p.y + q.y) / 2), '#3a3846')); shine.push(tint(moved(new T.BoxGeometry(0.9, 0.12, 0.4), q.x, 6.9, -q.y, 0, p.yaw), '#ffe2bd')); }

  // strings of bulbs over the back street
  const bulbs = []; for (let s = cut.from + 45; s < cut.to - 40; s += 13) { const a = cut.at(s, 5.1), b = cut.at(s + 5, -5.1); for (let i = 0; i <= 12; i++) { const t = i / 12, h = 6.6 - 1.5 * 4 * t * (1 - t), x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; bulbs.push([x, h, -y]); if (i < 12) { const u = (i + 1) / 12, k = 6.6 - 1.5 * 4 * u * (1 - u), l = hypot(b.x - a.x, b.y - a.y) / 12; solid.push(tint(moved(new T.BoxGeometry(hypot(l, k - h), 0.025, 0.025).rotateZ(atan2(k - h, l)), x + (b.x - a.x) / 24, (h + k) / 2 + 0.06, -(y + (b.y - a.y) / 24), 0, atan2(b.y - a.y, b.x - a.x)), '#0c0b12')); } } pools.push(cut.at(s + 2, 0)); }
  const lamps = new T.InstancedMesh(new T.SphereGeometry(0.075, 8, 6), new T.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false }), bulbs.length); bulbs.forEach((p, i) => lamps.setMatrixAt(i, new T.Matrix4().setPosition(...p))); lamps.frustumCulled = false; world.add(lamps);

  for (const x of [-26, 0, 26]) for (const y of [-26, 22]) pools.push({ x: PLAZA.x + x, y: PLAZA.y + y }, { x: PLAZA.x + x, y: PLAZA.y + y });
  const lit = new T.InstancedMesh(new T.PlaneGeometry(19, 19), pool, pools.length), M = new T.Matrix4(), Q = new T.Quaternion().setFromEuler(new T.Euler(-PI / 2, 0, 0)), one = new T.Vector3(1, 1, 1); pools.forEach((p, i) => lit.setMatrixAt(i, M.compose(new T.Vector3(p.x, 0.15, -p.y), Q, one))); lit.frustumCulled = false; world.low.add(lit);

  // apartment blocks along the road
  const blocks = [], streetClear = p => cut.pts.every((q, i) => cut.apart[i] < 0.6 || hypot(q.x - p.x, q.y - p.y) > cut.half(i * cut.step) + narrow + 4.2) && blocks.every(b => hypot(b.x - p.x, b.y - p.y) > 9);
  for (const side of [1, -1]) for (let s = cut.from; s < cut.to;) { const p = cut.at(s, side * (cut.half(s) + narrow + 4.55)); if (main.pts.every(q => hypot(q.x - p.x, q.y - p.y) > 13.2) && streetClear(p)) { blocks.push({ ...p, side }); s += 9.1; } else s += 1; }
  for (const side of [1, -1]) for (let s = 104; s < sEnd - 3; ) { const w = 9, p = route.at(s, side * 14.2), clear = !shore(s - 6, side) && !shore(s + 6, side) && main.pts.every(q => hypot(q.x - p.x, q.y - p.y) > 13.2) && streetClear(p); if (clear && abs(p.x - JUNCTION - 6) > 10.5) { blocks.push({ ...p, side }); s += w + 0.15; } else s += 1; }
  for (const side of [1, -1]) for (let i = 0; i < 14; i++) { blocks.push({ x: JUNCTION + 6 + 11, y: side * (24 + i * 9.1), yaw: -PI / 2, side: 1 }, { x: JUNCTION + 6 - 11, y: side * (24 + i * 9.1), yaw: PI / 2, side: 1 }); }
  for (let i = 0; i < 26; i++) blocks.push({ x: 128, y: -120 + i * 9.1, yaw: PI / 2, side: -1 });
  world.houses = terrace(blocks); world.add(world.houses);

  // Galata Tower
  const tower = (x, z) => { solid.push(tube(5, 5.6, 26, x, 13, z, '#7566ad', 28), tube(5.7, 5.2, 1.4, x, 26.6, z, '#8f80c4', 28), tube(4.4, 4.4, 4, x, 29, z, '#6a5c9c', 28), tube(0.05, 4.9, 9.5, x, 35.6, z, '#3d3269', 28)); shine.push(tube(5.75, 5.75, 0.22, x, 27.4, z, '#ff6fb0', 28)); for (let i = 0; i < 14; i++) { const a = i / 14 * 2 * PI; shine.push(tint(moved(new T.BoxGeometry(0.9, 1.9, 0.3), x + 4.4 * sin(a), 29, z + 4.4 * cos(a), 0, a), C.cream)); if (i % 2) for (const y of [8, 15, 21]) shine.push(tint(moved(new T.BoxGeometry(0.6, 1.5, 0.3), x + (5.5 - y * 0.02) * sin(a), y, z + (5.5 - y * 0.02) * cos(a), 0, a), '#ffc9e2')); } };
  if (kind === 0) tower(-168, 176); if (kind === 3) tower(-190, 92);
  // the white ferries
  const ferry = (x, y, yaw) => { const add = (g, c, out = solid) => out.push(tint(moved(g, x, -1.4, -y, 0, yaw), c)); add(new T.BoxGeometry(30, 2.6, 7).translate(0, 1.3, 0), '#e8def8'); add(new T.BoxGeometry(36, 1.2, 5).translate(0, 2, 0), '#e8def8'); add(new T.BoxGeometry(25, 2.4, 6.4).translate(0, 3.9, 0), '#cfc3e6'); add(new T.BoxGeometry(16, 2.2, 5.4).translate(0, 6.2, 0), '#e8def8'); add(new T.CylinderGeometry(1, 1.2, 4, 12).translate(-1, 9, 0), '#c23a86'); for (let i = 0; i < 11; i++) add(new T.BoxGeometry(1.4, 0.9, 6.5).translate(-10.5 + i * 2.1, 4.1, 0), C.cream, shine); };
  // Dolmabahçe: the long palace on the water and its clock tower
  const palace = () => { const x = -272, z = 192, wall = '#cfc3e6'; solid.push(box(120, 1.4, 34, x, -0.6, z, '#5d4f94')); for (const [X, w, h] of [[0, 26, 15], [-32, 34, 10], [32, 34, 10]]) { solid.push(box(w, h, 13, x + X, h / 2, z, wall), box(w + 1, 0.7, 14, x + X, h, z, '#e8def8')); for (let i = 0; i < w / 3 - 1; i++) for (let f = 0; f * 4.4 + 4 < h; f++) shine.push(box(1.1, 2.4, 13.2, x + X - w / 2 + 2.6 + i * 3, 3 + f * 4.4, z, f % 2 ? '#ffd3e8' : C.cream)); } for (const X of [-54, 54]) solid.push(box(7, 13, 14, x + X * 0.97, 6.5, z, wall)); const c = -334; solid.push(box(7, 6, 7, c, 3, 176, wall), box(5.6, 6, 5.6, c, 9, 176, '#e8def8'), box(4.4, 6, 4.4, c, 15, 176, wall), box(3.4, 4, 3.4, c, 20, 176, '#e8def8'), tube(0.1, 1.8, 3, c, 23.5, 176, '#8577b8', 12), box(12, 1.4, 14, c, -0.6, 178, '#5d4f94')); for (const r of [0, PI / 2]) shine.push(tint(moved(new T.CylinderGeometry(1.25, 1.25, 4.5, 20).rotateX(PI / 2), c, 15.4, 176, 0, r), C.cream)); mosque(-172, 196, 0.8); solid.push(box(40, 1.4, 30, -172, -0.6, 196, '#5d4f94')); };
  // the Bosphorus Bridge you drive over: two gates, two cables, and the lights on every hanger
  const bridge = () => { const a = route.sOf(-306), b = route.sOf(-172), ends = [a, b], high = 38, sag = s => { const t = (s - a) / (b - a) * 2 - 1; return s < a || s > b ? max(1, high * (1 - (s < a ? a - s : s - b) / 34)) : 7 + (high - 7) * t * t; }; for (const s of ends) { const q = route.at(s); for (const d of [10.4, -10.4]) { const p = route.at(s, d); solid.push(tint(moved(new T.BoxGeometry(2, high + 2, 1.6), p.x, high / 2, -p.y, 0, p.yaw), '#8f80c4')); shine.push(tint(moved(new T.BoxGeometry(2.1, 0.5, 1.7), p.x, high + 1, -p.y, 0, p.yaw), '#ff9cc9')); } for (const y of [17, high - 2]) solid.push(tint(moved(new T.BoxGeometry(1.8, 2, 20), q.x, y, -q.y, 0, q.yaw), '#a79bd0')); } for (let s = a - 32; s < b + 32; s += 4) for (const d of [10.4, -10.4]) { const p = route.at(s, d), q = route.at(s + 4, d), h = sag(s), k = sag(s + 4), l = hypot(4, k - h); solid.push(tint(moved(new T.BoxGeometry(l + 0.1, 0.4, 0.4).rotateZ(atan2(k - h, 4)), (p.x + q.x) / 2, (h + k) / 2, -(p.y + q.y) / 2, 0, p.yaw), '#ff5aa5')); if (h > 2) shine.push(box(0.12, h - 1, 0.12, p.x, h / 2 + 0.5, -p.y, '#a34fd0')); } };
  // the mosque beside the bridge in Eminönü, seen across the water, and one on the far hill
  const mosque = (x, z, m) => { const add = (g, c) => solid.push(tint(moved(g.scale(m, m, m), x, 0, z), c)); const dome = (r, X, Y, Z) => new T.SphereGeometry(r, 24, 12, 0, 2 * PI, 0, PI / 2).translate(X, Y, Z); add(new T.BoxGeometry(26, 9, 22).translate(0, 4.5, 0), '#5d4f94'); add(new T.CylinderGeometry(8.4, 8.4, 3, 28).translate(0, 10.5, 0), '#6a5c9c'); add(dome(8.4, 0, 12, 0), '#8577b8'); for (const [X, Z] of [[9, 0], [-9, 0], [0, 8], [0, -8]]) add(dome(5, X, 9, Z), '#7566ad'); for (const X of [-16, 16]) { add(new T.CylinderGeometry(0.8, 1, 30, 12).translate(X, 15, 10), '#8f80c4'); add(new T.ConeGeometry(1.1, 5, 12).translate(X, 32.5, 10), '#463b72'); for (const Y of [19, 25]) { add(new T.CylinderGeometry(1.7, 1.2, 0.7, 12).translate(X, Y, 10), '#a79bd0'); shine.push(tint(moved(new T.CylinderGeometry(1.75, 1.75, 0.16, 12).translate(X, Y + 0.45, 10).scale(m, m, m), x, 0, z), C.cream)); } } for (let i = 0; i < 9; i++) shine.push(tint(moved(new T.BoxGeometry(1, 2.4, 0.3).translate(-10 + i * 2.5, 5, 11.1).scale(m, m, m), x, 0, z), C.cream)); };
  if (kind === 0) { mosque(-214, 262, 1.5); mosque(-196, 62, 1.25); } if (kind === 2) { mosque(-128, 92, 1.1); mosque(-150, -60, 1.2); }
  const FATIH = [[-735, -62], [-690, 30], [-560, 20], [-540, -230]].find(([x, y]) => [main, cut].every(r => abs(r.pts.reduce((d, p) => min(d, hypot(p.x - x, p.y - y)), 1e9)) > 45)); mosque(FATIH[0], -FATIH[1], 1.45);
  if (kind === 1) palace(); if (kind === 2) bridge();
  for (const [x, y, yaw] of [[[-318, -222, 0.5], [-300, -40, -0.4]], [[-236, -262, 0.3], [-120, -205, 0.1]], [[-210, -150, 0.7], [-285, -30, 0.5]], [[-318, -222, 0.5], [-300, -30, -0.4]], [[-300, -215, -0.4], [-318, -45, 0.5]]][kind]) ferry(x, y, yaw);
  // the Bosphorus Bridge, far away, all lights
  if (kind !== 2) for (let i = 0; i <= 60; i++) { const t = i / 60 * 2 - 1, x = -20 + t * 120, z = 330 - t * 40; shine.push(box(1.1, 0.8, 0.8, x, 18, z, '#ff5aa5')); if (abs(t) < 0.62) shine.push(box(1.1, 0.8, 0.8, x, 20 + 34 * (t / 0.62) ** 2, z, '#ff9cc9')); }
  if (kind !== 2) for (const t of [-0.62, 0.62]) shine.push(box(2.4, 56, 2.4, -20 + t * 120, 27, 330 - t * 40, '#8d5ad0'));
  // sky: a warm band of city light over the rooftops
  const dome = canvas(8, 256, (q, w, h) => { const g = q.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0e0830'); g.addColorStop(0.36, '#1d1250'); g.addColorStop(0.47, '#4a2784'); g.addColorStop(0.5, '#7a3592'); g.addColorStop(1, '#2b1c66'); q.fillStyle = g; q.fillRect(0, 0, w, h); });
  const sky = new T.Mesh(new T.SphereGeometry(700, 24, 24), new T.MeshBasicMaterial({ map: dome, side: T.BackSide, fog: false, toneMapped: false, depthWrite: false })); sky.renderOrder = -1; world.sky = new T.Group(); world.sky.add(sky); world.add(world.sky);
  const stars = new T.InstancedMesh(new T.OctahedronGeometry(1.1), new T.MeshBasicMaterial({ color: '#d9ccff', fog: false, toneMapped: false }), 130); for (let i = 0; i < 130; i++) { const a = rnd() * 2 * PI, e = 0.16 + rnd() * 1.1, r = 660, z = 0.4 + rnd(); stars.setMatrixAt(i, new T.Matrix4().makeScale(z, z, z).setPosition(r * cos(e) * cos(a), r * sin(e), r * cos(e) * sin(a))); } stars.frustumCulled = false; world.sky.add(stars);
  // the hills on both shores: roofs and a few lit windows
  for (let i = 0; i < 230; i++) { const x = -1320 + rnd() * 900, y = -330 + rnd() * 520, h = 9 + rnd() * 16, w = 8 + rnd() * 6, off = q => hypot(q.x - x, q.y - y) < 25; if (wet(x, y, 8) || (abs(x - PLAZA.x) < 50 && abs(y - PLAZA.y) < 60) || hypot(x - FATIH[0], y - FATIH[1]) < 36 || main.pts.some(off) || cut.pts.some(off)) continue; solid.push(box(w, h, w, x, h / 2, -y, ['#3d3269', '#493c78', '#352b5e'][i % 3])); for (let k = 0; k < 6; k++) if (rnd() < 0.7) shine.push(box(1, 1.3, w + 0.2, x + (rnd() - 0.5) * (w - 2), 3 + rnd() * (h - 5), -y, k % 2 ? C.cream : '#ff9cc9')); }
  for (let i = 0; i < 150; i++) { const far = i % 3, x = -232 + rnd() * 190, z = 150 + (rnd() < 0.5 ? -1 : 1) * (34 + rnd() * 230), h = 9 + rnd() * 12 + far * 5; if (wet(x, -z, 8) || route.pts.some(p => hypot(p.x - x, -p.y - z) < 24) || (kind === 0 && (hypot(x + 168, z - 176) < 16 || hypot(x + 214, z - 262) < 38 || hypot(x + 196, z - 62) < 34)) || (kind === 2 && (hypot(x + 128, z - 92) < 30 || hypot(x + 150, z + 60) < 32)) || abs(x - JUNCTION) < 30) continue; const w = 8 + rnd() * 6; solid.push(box(w, h, w, x, h / 2, z, ['#3d3269', '#493c78', '#352b5e'][i % 3])); for (let k = 0; k < 5; k++) if (rnd() < 0.7) shine.push(box(0.2, 1.3, 1, x - w / 2 - 0.1, 3 + rnd() * (h - 5), z + (rnd() - 0.5) * (w - 2), k % 2 ? C.cream : '#ff9cc9')); }
  // the square at the end: the Republic Monument and the old tram, the eagle, the bull, a cat or a clock
  solid.push(tube(8, 8.4, 0.5, 84, 0.25, 0, '#5d4f94', 36), tube(4.6, 5, 0.6, 84, 0.8, 0, '#6a5c9c', 28)); const bronze = (g, x, y, z, rx = 0, ry = 0, rz = 0, c = '#a79bd0') => solid.push(tint(moved(g, 84 + x, y, z, rx, ry, rz), c)), ball = (a, b, c) => new T.SphereGeometry(1, 16, 12).scale(a, b, c);
  if (kind === 0) {
    for (const z of [-2.1, 2.1]) solid.push(box(3, 8, 1.3, 84, 5, z, '#a79bd0')); solid.push(box(3, 2, 5.5, 84, 9.6, 0, '#b9aee0'), box(3.4, 0.5, 6, 84, 10.8, 0, '#d8cdf0'), tint(moved(new T.TorusGeometry(1.45, 0.35, 8, 20, PI), 82.6, 7.2, 0, 0, PI / 2), '#d8cdf0')); for (const [x, z, h] of [[81.6, 0, 1.9], [81.9, 0.9, 1.7], [81.9, -0.9, 1.7], [82.2, 1.5, 1.6], [82.2, -1.5, 1.6]]) solid.push(tube(0.18, 0.34, h, x, 1.1 + h / 2, z, '#463b72', 8), tint(moved(new T.SphereGeometry(0.2, 8, 6), x, 1.25 + h, z), '#463b72'));
    solid.push(box(2.5, 1.5, 8, 73, 1.1, -7.5, '#c23a86'), box(2.4, 1.1, 7.8, 73, 2.4, -7.5, '#e8def8'), box(2.7, 0.3, 8.4, 73, 3.1, -7.5, '#c23a86')); for (let i = 0; i < 6; i++) shine.push(box(2.46, 0.8, 0.95, 73, 2.4, -10.6 + i * 1.25, C.cream));
  } else solid.push(box(4, 3, 6.4, 84, 2.4, 0, '#6a5c9c'), box(4.5, 0.4, 6.9, 84, 4, 0, '#8f80c4'));
  if (kind === 1) { bronze(ball(0.9, 1.9, 1), 0, 6.4, 0); bronze(ball(0.62, 0.7, 0.6), -0.35, 8.6, 0, 0, 0, 0, '#e8def8'); bronze(new T.ConeGeometry(0.24, 0.8, 8), -1.15, 8.5, 0, 0, 0, PI / 2 + 0.3, '#ffe9bd'); for (const i of [1, -1]) { bronze(new T.BoxGeometry(0.35, 1.7, 3.4), 0.2, 7.9, i * 2.1, -i * 0.5); bronze(new T.BoxGeometry(0.3, 1.3, 2.6), 0.3, 9.4, i * 4.5, -i * 0.75, 0, 0, '#8577b8'); bronze(new T.BoxGeometry(0.4, 1, 0.4), 0, 4.7, i * 0.45, 0, 0, 0, '#ffe9bd'); } }
  if (kind === 2) { bronze(ball(1.1, 1.15, 2.4), 0, 6.5, 0.3); bronze(ball(1.05, 1.3, 1.1), 0, 7, -1.5); bronze(ball(0.62, 0.7, 0.9), -0.2, 6.5, -2.9, 0.5); for (const i of [1, -1]) { bronze(new T.ConeGeometry(0.16, 1.2, 8), i * 0.75 - 0.2, 7.3, -3.1, -0.3, 0, -i * 0.7, C.cream); for (const z of [-1.5, 1.7]) bronze(new T.CylinderGeometry(0.3, 0.2, 2, 8), i * 0.6, 5.1, z); } bronze(new T.CylinderGeometry(0.07, 0.07, 2, 6), 0, 6.6, 2.9, 0.5); }
  if (kind === 3) { bronze(ball(1.25, 1.7, 1.15), 0.2, 5.8, 0); bronze(ball(0.95, 0.9, 1), -0.3, 8, 0); for (const i of [1, -1]) { bronze(new T.ConeGeometry(0.36, 0.8, 4), -0.2, 8.95, i * 0.55); bronze(ball(0.3, 0.9, 0.3), -0.85, 5, i * 0.45); shine.push(box(0.1, 0.2, 0.2, 82.8, 8.15, i * 0.36, C.cyan)); } bronze(ball(0.25, 0.25, 1.4), 1.2, 4.6, 0.8); }
  if (kind === 4) { solid.push(box(2.2, 8, 2.2, 84, 8, 0, '#a79bd0'), box(2.8, 0.4, 2.8, 84, 12, 0, '#d8cdf0'), tint(moved(new T.ConeGeometry(1.9, 2.2, 4), 84, 13.3, 0, 0, PI / 4), '#6a5c9c')); for (const r of [0, PI / 2]) shine.push(tint(moved(new T.CylinderGeometry(0.85, 0.85, 2.36, 20).rotateX(PI / 2), 84, 10.4, 0, 0, r), C.cream)); }
  // cats own the pavement
  for (let i = 0; i < 16; i++) { const from = kind === 1 ? 110 : 200, s = from + rnd() * (sEnd - from - 10), p = route.at(s, (i % 2 ? 1 : -1) * 7.6), a = rnd() * 6, col = ['#e8def8', '#1a1235', '#a79bd0'][i % 3], g = [moved(new T.SphereGeometry(0.22, 10, 8).scale(1.25, 1.15, 0.9), 0, 0.3, 0), moved(new T.SphereGeometry(0.16, 10, 8), 0.2, 0.62, 0), moved(new T.ConeGeometry(0.06, 0.14, 4), 0.2, 0.8, 0.08), moved(new T.ConeGeometry(0.06, 0.14, 4), 0.2, 0.8, -0.08), moved(new T.CylinderGeometry(0.035, 0.035, 0.5, 5), -0.38, 0.4, 0, 0, 0, 0.6)]; for (const e of g) solid.push(tint(moved(e, p.x, 0.12, -p.y, 0, a), col)); }

  // the car park in Eminönü where the title is painted
  const stand = new T.Group(), spots = []; world.add(stand); let n = 0;
  for (const [z, dir, wideGap] of [[-13.4, -1, false], [15.8, 1, true], [-20, 1, false], [22.4, -1, false], [-32, -1, false], [34, 1, false], [-38.6, 1, false], [40.6, -1, false]]) for (let x = -30; x <= 30; x += 3) { if (wideGap && abs(x) <= 9) continue; stand.add(flat(0.14, 5.2, paintMaterial, PLAZA.x + x - 1.5, PLAZA.y - z)); if ((x * 7 + z * 3 + 400 | 0) % 6 !== 1) spots.push({ x: PLAZA.x + x + sin(n * 7) * 0.12, y: PLAZA.y - z + sin(n * 5) * 0.25, yaw: dir * PI / 2 + sin(n * 11) * 0.05, colour: C.cars[(n * 3 + (n >> 2)) % 5] }); n++; } stand.add(carPark(spots));
  world.add(words('I HATE', 17.5, 7.6, PLAZA.x - 7.6, PLAZA.y + 5.3, 0, 0.55), words('PARKING', 32.8, 10.4, PLAZA.x, PLAZA.y - 5.2, 0, 0.55));

  const strong = new T.MeshLambertMaterial({ vertexColors: true }), a = new T.Mesh(mergeGeometries(solid), strong), b = new T.Mesh(mergeGeometries(shine), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false })); a.castShadow = false; a.receiveShadow = true; world.add(a, b);
  return world;
}
/* give the memory of a finished city back; the cars' shapes are shared and stay */
export function forget(world) { world.traverse(o => { if (!o.isMesh) return; if (!isShared(o.geometry)) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); for (const m of [o.material].flat()) if (!m.normalMap && !o.isInstancedMesh) for (const t of [m.map, m.emissiveMap]) if (t && t !== softDot) t.dispose(); }); world.removeFromParent(); }

/* The street by Taksim, rebuilt for every round from the same list of boxes the car's LiDAR hits. */
export function street(lot) {
  const g = new T.Group(); let n = lot.seed; const taxis = [];
  for (const b of lot.bays) g.add(bayLines(b));
  for (const o of lot.obstacles) {
    if (o.kind === 'car') { const c = car(C.cars[(n++ * 3 + (n >> 2)) % 5]); c.scale.set(o.l / 4.4, 1, o.w / 1.9); g.add(put(c, o.x, o.y, o.yaw)); }
    else if (o.kind === 'taxi' && !o.rival) { const c = car(C.taxi, { taxi: true, lit: true }); g.add(put(c, o.x, o.y, o.yaw)); taxis.push([c, o.x]); }
    else if (o.kind === 'kerb' && o.w > 1) { const m = flat(o.l, o.w, ground('pavement'), o.x, o.y, 0, 0.13); m.receiveShadow = true; g.add(m, new T.Mesh(new T.BoxGeometry(o.l, 0.125, o.w).translate(o.x, 0.0625, -o.y), new T.MeshLambertMaterial({ color: '#7d7873' }))); }
    else { const m = new T.Mesh(o.kind === 'kerb' ? new T.BoxGeometry(o.l, 0.2, o.w) : new T.CylinderGeometry(0.15, 0.17, 0.9, 12), new T.MeshLambertMaterial({ color: '#7d7873' })); m.position.y = o.kind === 'kerb' ? 0.1 : 0.45; g.add(put(m, o.x, o.y, o.yaw)); }
  }
  if (lot.rival) { g.rival = car(C.taxi, { taxi: true, lit: true }); g.rival.visible = false; g.add(g.rival); }
  g.taxis = taxis; return g;
}
