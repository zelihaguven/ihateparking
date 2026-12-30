/* What you see: Istanbul at night, on five ways to a parking space. The ways themselves are in land.js. No game rules here.
 * Game coordinates are (x, y) in metres; on screen that is x to the right and y away from the viewer. */
import * as T from 'three';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
import { car, carPark, terrace, ground, hazy, isShared, model } from './look.js';
import { t } from './lang.js';
import { PLAZA, JUNCTION, PLACES, route, main, cut, base, up, wet, wood, deep, air, near, mound, LINING } from './land.js';
export { car };
export { PLAZA, JUNCTION, PLACES, route, main, cut, base, up, take, go } from './land.js';
const { PI, sin, cos, atan2, hypot, floor, abs, max, min } = Math;
export const C = { sky: '#2b1c66', road: '#2f2658', paint: '#cfc3e6', pink: '#ff2f86', cyan: '#6ff5e4', cream: '#fff1c9', cars: ['#8d93a3', '#15161c', '#d9dbe2', '#2a3560', '#5a1626'], taxi: '#0a6f78' };
const seeded = seed => { let r = seed; return () => (r = r * 16807 % 2147483647) / 2147483647; };
const tint = (geo, colour) => { const g = geo.index ? geo.toNonIndexed() : geo, c = new T.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new T.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
const moved = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => geo.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1)));
const box = (l, h, w, x, y, z, colour) => tint(moved(new T.BoxGeometry(l, h, w), x, y, z), colour);
const tube = (r1, r2, h, x, y, z, colour, n = 20) => tint(moved(new T.CylinderGeometry(r1, r2, h, n), x, y, z), colour);

/* on the road, as steep as the road is there */
export const put = (o, x, y, yaw = 0) => { const c = cos(yaw), k = sin(yaw), nose = up(x + c * 1.4, y + k * 1.4), tail = up(x - c * 1.4, y - k * 1.4), left = up(x - k * 0.8, y + c * 0.8), right = up(x + k * 0.8, y - c * 0.8); o.position.set(x, (nose + tail) / 2, -y); o.rotation.set(atan2(left - right, 1.6), yaw, atan2(nose - tail, 2.8), 'YZX'); return o; };
const upright = (o, x, y, yaw, h = 0) => { o.position.set(x, up(x, y) + h, -y); o.rotation.set(0, yaw, 0); return o; }; // upright, whatever the ground does
/* everything here is first made as if the world were flat, then lifted onto the hills */
const lift = g => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + up(p.getX(i), -p.getZ(i))); return g; }, solidly = (g, h) => { g.translate(0, h, 0); g.lifted = true; return g; };

/* ---------- textures drawn here, so there are no picture files ---------- */
const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
export const softDot = canvas(128, 128, q => { const g = q.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.35, '#ffffff70'); g.addColorStop(1, '#fff0'); q.fillStyle = g; q.fillRect(0, 0, 128, 128); });
const flat = (l, w, material, x, y, yaw = 0, h = 0.02) => { const m = new T.Mesh(new T.PlaneGeometry(l, w, Math.ceil(l / 6), Math.ceil(w / 6)), material), u = m.geometry.attributes.uv; if (material.normalMap) for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * l / 5, u.getY(i) * w / 5); lift(m.geometry.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, h, -y), new T.Quaternion().setFromEuler(new T.Euler(-PI / 2, 0, yaw)), new T.Vector3(1, 1, 1)))); m.receiveShadow = true; return m; };
/* the floor of the woods: moss, earth and old leaves */
const forestFloor = new T.MeshLambertMaterial({ map: canvas(256, 256, (q, w, h) => { const rnd = seeded(9); q.fillStyle = '#4a5f3e'; q.fillRect(0, 0, w, h); for (let i = 0; i < 2600; i++) { const x = rnd() * w, y = rnd() * h, r = 1 + rnd() * 5; q.fillStyle = ['#5c7846', '#3a4c32', '#5e5a3c', '#70664a', '#4a644a', '#7d6e52'][floor(rnd() * 6)]; q.globalAlpha = 0.35 + rnd() * 0.4; for (const a of [-w, 0, w]) for (const b of [-h, 0, h]) if (x + a > -9 && x + a < w + 9 && y + b > -9 && y + b < h + 9) { q.beginPath(); q.ellipse(x + a, y + b, r, r * 0.45, rnd() * 3, 0, 7); q.fill(); } } }) }); forestFloor.map.wrapS = forestFloor.map.wrapT = T.RepeatWrapping;
/* old cut stone, for the aqueduct and the front of the tunnel */
const stone = canvas(256, 256, (q, a, b) => { const rnd = seeded(4); q.fillStyle = '#75695f'; q.fillRect(0, 0, a, b); for (let y = 0; y < 8; y++) for (let x = -1; x < 5; x++) { const l = 52 + rnd() * 30; q.fillStyle = `rgb(${l + 86}, ${l + 72}, ${l + 62})`; q.fillRect(x * 64 + (y % 2) * 32 + 1, y * 32 + 1, 61, 29); } }); stone.wrapS = stone.wrapT = T.RepeatWrapping; stone.repeat.set(0.16, 0.16);
const quayside = new T.MeshLambertMaterial({ map: stone, color: '#8a8094' });
const paintMaterial = new T.MeshLambertMaterial({ color: C.paint, emissive: C.paint, emissiveIntensity: 0.16 });
export function words(text, wide, tall, x, y, yaw = 0, strength = 0.3) {
  const map = canvas(8, 8, () => {}); const c = map.image, q = c.getContext('2d'); q.font = '360px Anton'; const m = q.measureText(text); c.width = m.width + 16; c.height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent + 16; q.font = '360px Anton'; q.fillStyle = '#fff'; q.fillText(text, 8, m.actualBoundingBoxAscent + 8);
  return flat(wide, tall, new T.MeshLambertMaterial({ map, transparent: true, color: '#efe6ff', emissive: '#efe6ff', emissiveMap: map, emissiveIntensity: strength, depthWrite: false }), x, y, yaw, 0.045);
}
export const bayLines = b => { const g = new T.Group(); for (const [l, w, x, z] of [[b.l, 0.12, 0, b.w / 2], [b.l, 0.12, 0, -b.w / 2], [0.12, b.w, b.l / 2, 0], [0.12, b.w, -b.l / 2, 0]]) g.add(flat(l, w, paintMaterial, x, z)); return put(g, b.x, b.y, b.yaw); };

/* the sign over the road before the two ways part */
function fork(world, solid) {
  const s = main.from - 22, p = main.at(s), spot = (d, h) => { const q = main.at(s, d); return [q.x, h, -q.y]; }, sign = (d, w, big, small, colour) => {
    const map = canvas(512, 512 * 2.6 / w, (q, W, H) => { q.fillStyle = colour; q.fillRect(0, 0, W, H); q.strokeStyle = '#fff'; q.lineWidth = 10; q.strokeRect(12, 12, W - 24, H - 24); q.fillStyle = '#fff'; q.textAlign = 'center'; q.font = `${H * 0.4}px Anton`; q.fillText(big, W / 2, H * 0.5, W - 60); q.font = `${H * 0.24}px Anton`; q.fillText(small, W / 2, H * 0.83); });
    const m = new T.Mesh(new T.PlaneGeometry(w, 2.6), new T.MeshBasicMaterial({ map, toneMapped: false })); m.position.set(...spot(d, 7.1 + up(p.x, p.y))); m.rotation.y = p.yaw - PI / 2; m.translateZ(0.3); world.add(m);
  };
  sign(3.2, 5.6, route.place.sign + '  ↑', t('wide and long'), '#3d2f86'); sign(-3.2, 5.6, `${t('SHORT CUT')}  ↗`, t('short and narrow'), '#c2186a');
  for (const d of [7, -7]) solid.push(tube(0.16, 0.2, 8.6, ...spot(d, 4.3), '#3a3846', 10)); solid.push(tint(moved(new T.BoxGeometry(0.25, 0.25, 14), ...spot(0, 8.6), 0, p.yaw), '#3a3846'));
}

/* the end of a race: a chequered line and a banner over it */
export function finish(s) {
  const g = new T.Group(), p = main.at(s), chequer = canvas(256, 64, (q, w, h) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { q.fillStyle = (x + y) % 2 ? '#f6f0ff' : '#160f33'; q.fillRect(x * 16, y * 16, 16, 16); } });
  g.add(flat(12, 3, new T.MeshLambertMaterial({ map: chequer, emissive: '#fff', emissiveMap: chequer, emissiveIntensity: 0.25 }), p.x, p.y, p.yaw - PI / 2, 0.05));
  const map = canvas(1024, 170, (q, w, h) => { q.fillStyle = C.pink; q.fillRect(0, 0, w, h); q.fillStyle = '#fff'; q.textAlign = 'center'; q.font = '130px Anton'; q.fillText(t('FINISH'), w / 2, 134); for (let x = 0; x < 4; x++) for (let y = 0; y < 3; y++) for (const e of [0, w - 228]) { q.fillStyle = (x + y) % 2 ? '#f6f0ff' : '#160f33'; q.fillRect(e + x * 57, y * 57, 57, 57); } });
  const banner = new T.Mesh(new T.PlaneGeometry(13.4, 2.2), new T.MeshBasicMaterial({ map, toneMapped: false })); banner.position.set(p.x, 6.6 + up(p.x, p.y), -p.y); banner.rotation.y = p.yaw - PI / 2; g.add(banner);
  for (const d of [6.8, -6.8]) { const q = main.at(s, d); g.add(new T.Mesh(lift(tube(0.16, 0.2, 7.8, q.x, 3.9, -q.y, '#3a3846', 10)), trimLike)); }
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
  const rnd = seeded(5), inland = !main.place.land.some(l => l[0] > -1600 || l[1] < 340), solid = [], shine = [], world = new T.Group(); scene.add(world);
  const on = (r, p, edge) => { const f = r.find(p); return (r === main || (f.s > cut.from && f.s < cut.to)) && abs(f.d) < r.half(f.s) + edge; }, other = r => r === main ? cut : main, forked = (r, s) => s > r.from - 5 && s < r.to + 5;
  // a strip along a road between two offsets. edge: left out within that distance of the other road. skip: where it is left out
  const ribbon = (from, to, a, b, colour, h, { dash = 0, road = main, edge = null, k = h, skip = null } = {}) => {
    const v = [], across = abs(a(200) - b(200)) > 5 ? 4 : 1; for (let s = from; s < to; s += dash ? dash * 2 : 2) {
      const e = min(to, s + (dash || 2)); if (skip?.(road, s)) continue; const c = [a(s), b(s), b(e), a(e)]; if (edge !== null && forked(road, s) && c.some((d, i) => on(other(road), road.at(i < 2 ? s : e, d), edge))) continue;
      for (let n = 0; n < across; n++) { const f = n / across, g = (n + 1) / across, mix = (x, y, t) => x + (y - x) * t, [p, q, r, t] = [[s, mix(c[0], c[1], f), f], [s, mix(c[0], c[1], g), g], [e, mix(c[3], c[2], g), g], [e, mix(c[3], c[2], f), f]].map(([s, d, t]) => { const p = road.at(s, d); return [p.x, mix(h, k, t) + up(p.x, p.y), -p.y]; }); v.push(...p, ...t, ...r, ...p, ...r, ...q); }
    }
    if (!v.length) return; const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(v.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('uv', new T.Float32BufferAttribute(v.filter((_, i) => i % 3 !== 1).map(k => k / 5), 2)); const m = new T.Mesh(g, colour); m.receiveShadow = true; world.low.add(m);
  };
  const kind = PLACES.indexOf(route.place), shore = (s, side, road = main) => [6, 22].some(d => { const p = road.at(s, side * (road.half(s) + d)); return air(p.x, p.y); }), trees = (road, s) => { const p = road.at(s); return wood(p.x, p.y) && !air(p.x, p.y); }, sJ = route.sOf(JUNCTION), sEnd = route.length, k = v => () => v, wide = i => s => i * main.half(s), stripe = paintMaterial, ROAD = ground(kind === 3 ? 'cobble' : 'asphalt'), BACK = ground('cobble'), SLABS = ground('pavement'); world.low = new T.Group(); world.add(world.low);
  const taken = [], small = [], mark = (name, x, y, yaw = 0, size = 1, room = 0, h = 0) => { const m = model(name); if (room) taken.push([x, y, room]); if (!m) return; m.scale.setScalar(size); world.add(upright(m, x, y, yaw, h)); }, sea = (x, y) => base - 1.4 - up(x, y), inTunnel = (s, edge = 0) => main.tunnel && s > main.tunnel[0] - edge && s < main.tunnel[1] + edge, free = (x, y, r = 0) => taken.every(t => hypot(t[0] - x, t[1] - y) > t[2] + r);
  // the hills, the valleys and the shores; water everywhere else
  const land = ground('pavement', '#5d5866'), waterM = ground('water', '#0b1238'), sheet = new T.Mesh(new T.PlaneGeometry(3400, 2200), waterM); { const u = sheet.geometry.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, u.getX(i) * 680, u.getY(i) * 440); } sheet.rotation.x = -PI / 2; sheet.position.set(-500, base - 1.4, 0); sheet.receiveShadow = true; if (!inland) world.low.add(sheet);
  const bed = (x, y) => up(x, y) - deep(x, y) - (x > -1312 && near(x, y) < 26 && x < 60 ? 0.42 : 0.06); // under the road it stays out of the way
  for (const l of route.place.land) {
    const [x0, x1, y0, y1] = [l[0], l[1], max(l[2], -400), min(l[3], 520)], nx = Math.ceil((x1 - x0) / 8), ny = Math.ceil((y1 - y0) / 8), at = [], uv = [], town = [], wild = [], quay = [], id = (i, j) => j * (nx + 1) + i;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = x0 + (x1 - x0) * i / nx, y = y0 + (y1 - y0) * j / ny; at.push(x, bed(x, y), -y); uv.push(x / 5, y / 5); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = x0 + (x1 - x0) * (i + 0.5) / nx, y = y0 + (y1 - y0) * (j + 0.5) / ny, list = wood(x, y, -6) || deep(x, y) > 0.2 ? wild : town; list.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i, j + 1)); }
    // the quay: a wall down to the water
    const wall = (a, b) => { const n = at.length / 3; for (const k of [a, b]) at.push(at[k * 3], at[k * 3 + 1], at[k * 3 + 2], at[k * 3], base - 4, at[k * 3 + 2]); const along = k => at[k * 3] - at[k * 3 + 2]; for (const k of [a, b]) uv.push(along(k) / 5, at[k * 3 + 1] / 5, along(k) / 5, (base - 4) / 5); quay.push(n, n + 1, n + 3, n, n + 3, n + 2, n, n + 3, n + 1, n, n + 2, n + 3); }; if (!inland) { for (let i = 0; i < nx; i++) { wall(id(i, 0), id(i + 1, 0)); wall(id(i, ny), id(i + 1, ny)); } for (let j = 0; j < ny; j++) { wall(id(0, j), id(0, j + 1)); wall(id(nx, j), id(nx, j + 1)); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex([...town, ...wild, ...quay]); g.addGroup(0, town.length, 0); g.addGroup(town.length, wild.length, 1); g.addGroup(town.length + wild.length, quay.length, 2); g.computeVertexNormals(); for (let i = (nx + 1) * (ny + 1); i < at.length / 3; i++) g.attributes.normal.setXYZ(i, 0, 1, 0); /* a wall has two faces, and their normals cancel out */ const m = new T.Mesh(g, [land, forestFloor, quayside]); m.receiveShadow = true; world.low.add(m);
  }
  if (!inland) for (let i = 0; i < 900; i++) { const x = -1050 + rnd() * 1000, y = -330 + rnd() * 560, d = near(x, y); if (!wet(x, y, -4) || d < 14 || d > 190) continue; shine.push(box(1.5 + rnd() * 5, 0.02, 0.18, x, sea(x, y) + 0.04, -y, rnd() < 0.7 ? '#4a47a8' : '#a9669b')); }
  const KERB = SLABS, narrow = 1.6; ribbon(0, sEnd + 1, wide(-1), wide(1), ROAD, 0.0); ribbon(cut.from - 4, cut.to + 4, s => -cut.half(s), s => cut.half(s), BACK, 0.01, { road: cut });
  for (const i of [1, -1]) { const o = i > 0 ? 0 : 3.4, n = i > 0 ? 0 : narrow; ribbon(68, sEnd, s => i * main.half(s) - o, s => i * main.half(s) - o + 3.4, KERB, 0.12, { edge: 0.1, skip: trees }); ribbon(cut.from, cut.to, s => i * cut.half(s) - n, s => i * cut.half(s) - n + narrow, KERB, 0.12, { road: cut, edge: 0.1, skip: trees }); }
  // no pavement in the woods: the grass begins where the road ends
  for (const i of [1, -1]) for (const [road, from, to] of [[main, 68, sEnd], [cut, cut.from, cut.to]]) { const a = s => i * (road.half(s) - 0.1), b = s => i * (road.half(s) + 7), f = [0.02, -0.5]; ribbon(from, to, ...(i > 0 ? [a, b] : [b, a]), forestFloor, i > 0 ? f[0] : f[1], { k: i > 0 ? f[1] : f[0], road, edge: 1, skip: (r, s) => !trees(r, s) }); }
  // kerb stones: a granite edge on top and its side towards the road
  const granite = new T.MeshLambertMaterial({ color: '#8d8272', side: T.DoubleSide }), shade = new T.MeshLambertMaterial({ color: '#544c44', side: T.DoubleSide });
  for (const i of [1, -1]) for (const [road, from, to] of [[main, 68, sEnd], [cut, cut.from, cut.to]]) { const e = d => s => i * (road.half(s) + d), top = i > 0 ? [e(0), e(0.2)] : [e(0.2), e(0)], o = { road, edge: 0.1, skip: trees }; ribbon(from, to, ...top, granite, 0.135, o); ribbon(from, to, e(0), e(0.001), shade, 0, { ...o, k: 0.135 }); if (road === main) ribbon(from, to, e(3.4), e(3.42), shade, -1.5, { ...o, k: 0.12 }); }
  world.low.add(flat(66, 96, ROAD, PLAZA.x - 6, PLAZA.y, 0, -0.01), flat(60, 700, SLABS, 98, 0, 0, -0.01));
  ribbon(82, sJ - 8, k(0.12), k(0.24), stripe, 0.03); ribbon(82, sJ - 8, k(-0.24), k(-0.12), stripe, 0.03); for (const d of [3.1, -3.1]) ribbon(84, sJ - 10, k(d - 0.07), k(d + 0.07), stripe, 0.03, { dash: 3 });
  world.low.add(flat(11, 170, ROAD, JUNCTION + 6, 0, 0, 0.13)); // the cross street
  for (let i = 0; i < 9; i++) world.add(flat(2.6, 0.6, paintMaterial, JUNCTION - 5, -5.2 + i * 1.3, 0, 0.14), flat(2.6, 0.6, paintMaterial, JUNCTION + 16, -5.2 + i * 1.3, 0, 0.14));
  world.add(words(route.place.sign, 9.5, 54 / route.place.sign.length, -14, 0, -PI / 2, 0.12));
  for (const far of [75, 40]) { const p = main.at(main.from - far, -3.1); world.add(words(t('SHORT CUT'), 5, 9, p.x, p.y, p.yaw - PI / 2, 0.35)); } // the short cut
  fork(world, solid);

  // a rail wherever the road runs beside water or over a valley, and the people who fish there day and night
  for (const road of [main, cut]) for (let s = road === main ? 82 : cut.from + 10; s < (road === main ? sJ : cut.to - 10); s += 4) for (const i of [1, -1]) {
    const w = road === main ? 3.6 : 1.7, d = i * (road.half(s) + w), p = road.at(s + 2, d), h = (y) => [p.x, y, -p.y], tilt = 4.1 * road.slope(s + 2) / 2; if (forked(road, s) && on(other(road), p, 3.4)) continue;
    if (trees(road, s + 2)) { const q = road.at(s + 2, i * (road.half(s) + 0.9)); solid.push(tint(moved(new T.BoxGeometry(4.1, 0.3, 0.05), q.x, 0.62, -q.y, 0, q.yaw), '#6d6f7c'), box(0.09, 0.75, 0.09, q.x, 0.35, -q.y, '#4a4856')); if (s % 8 < 4) { const r = road.at(s + 2, i * (road.half(s) + 0.84)); shine.push(box(0.09, 0.09, 0.09, r.x, 0.86, -r.y, i > 0 ? '#ffb3c4' : '#fff2d8')); } continue; } // a crash barrier with cat's eyes
    if (!shore(s + 2, i, road)) continue; const over = air(road.at(s + 2, 0).x, road.at(s + 2, 0).y); solid.push(tint(moved(new T.BoxGeometry(4.1, 0.12, 0.12), ...h(1.15), 0, p.yaw), '#4a4856'), box(0.12, 1.1, 0.12, ...h(0.6), '#4a4856'));
    if (over) solid.push(tint(moved(new T.BoxGeometry(4.1, 1.5, 0.5), ...h(-0.68), 0, p.yaw), '#6a6470')); // the edge of the bridge
    if (road === main && kind !== 2 && kind !== 4 && wet(road.at(s, d * 2).x, road.at(s, d * 2).y) && s % 8 < 4 && rnd() < 0.7) small.push({ name: 'olta', ...road.at(s + 2, d - i * 0.75), yaw: p.yaw + (d > 0 ? PI : 0) });
  }
  // boards with arrows on the outside of every sharp bend
  const arrow = canvas(64, 64, q => { q.fillStyle = '#ff2f86'; q.fillRect(0, 0, 64, 64); q.strokeStyle = '#fff'; q.lineWidth = 13; q.beginPath(); q.moveTo(22, 8); q.lineTo(44, 32); q.lineTo(22, 56); q.stroke(); }), boards = [];
  for (let s = 100; s < sJ - 20; s += 9) { const turn = atan2(sin(main.at(s + 7).yaw - main.at(s - 7).yaw), cos(main.at(s + 7).yaw - main.at(s - 7).yaw)), i = turn > 0 ? -1 : 1, d = i * (main.half(s) + (trees(main, s) ? 1.5 : 3)), p = main.at(s, d); if (abs(turn) < 0.3 || forked(main, s) && on(cut, p, 2)) continue; const g = new T.PlaneGeometry(1.15, 1.15); if (i < 0) { const u = g.attributes.uv; for (let k = 0; k < 4; k++) u.setX(k, 1 - u.getX(k)); } boards.push(lift(moved(g, p.x, 1.55, -p.y, 0, p.yaw - PI / 2 + i * 0.35))); solid.push(box(0.08, 1.6, 0.08, p.x, 0.75, -p.y, '#3a3846')); }
  if (boards.length) world.add(new T.Mesh(mergeGeometries(boards), new T.MeshBasicMaterial({ map: arrow, color: '#d8c8dc', side: T.DoubleSide })));
  const pool = new T.MeshBasicMaterial({ map: softDot, color: '#ffb48a', transparent: true, opacity: 0.20, depthWrite: false, blending: T.AdditiveBlending }), pools = [];
  // the tunnel: a lining with lights, two stone fronts and a hill with trees over it
  if (main.tunnel) {
    const [a, b] = main.tunnel, N = 18, roof = d => 7.3 * max(0, 1 - (abs(d) / LINING) ** 5) ** 0.5, place = (s, d, h) => { const p = main.at(s, d); return [p.x, h + up(p.x, p.y), -p.y]; }, lining = Array.from({ length: N + 1 }, (_, i) => -LINING * cos(PI * i / N)), hill = Array.from({ length: 19 }, (_, i) => (i - 9) * 3);
    const shell = (list, height, material) => { const v = [], uv = []; for (let s = a; s < b; s += 3) for (let i = 0; i < list.length - 1; i++) { const e = min(b, s + 3), q = [[s, list[i]], [e, list[i]], [e, list[i + 1]], [s, list[i + 1]]]; for (const k of [0, 1, 2, 0, 2, 3]) { v.push(...place(q[k][0], q[k][1], height(q[k][1]))); uv.push(q[k][0] / 5, q[k][1] / 5); } } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); const m = new T.Mesh(g, material); m.castShadow = true; world.add(m); };
    shell(lining, d => abs(d) > LINING - 0.01 ? -0.3 : roof(d), new T.MeshLambertMaterial({ color: '#a39386', emissive: '#2e2226', side: T.DoubleSide })); shell(hill, d => mound(d) - (abs(d) > 26 ? 0.8 : 0), new T.MeshLambertMaterial({ map: forestFloor.map, side: T.DoubleSide }));
    for (const s of [a, b]) { const face = new T.Shape(), hole = new T.Path(), q = main.at(s); face.moveTo(-27, -1.5); for (const d of hill) face.lineTo(d, mound(d) + 0.7); face.lineTo(27, -1.5); hole.moveTo(-LINING, -0.6); for (const d of lining) hole.lineTo(d, abs(d) > LINING - 0.01 ? 0 : roof(d)); hole.lineTo(LINING, -0.6); face.holes.push(hole); const g = new T.ExtrudeGeometry(face, { depth: 0.9, bevelEnabled: false }); const m = new T.Mesh(lift(moved(g.translate(0, 0, -0.45), q.x, 0, -q.y, 0, q.yaw + PI / 2)), new T.MeshLambertMaterial({ map: stone, emissive: '#2a1a1c' })); world.add(m); }
    for (let s = a + 3; s < b - 1; s += 6) for (const d of [-4.6, 4.6]) { const q = main.at(s, d); shine.push(tint(moved(new T.BoxGeometry(2.6, 0.12, 0.3), q.x, 6.75, -q.y, 0, q.yaw), d < 0 ? '#ff9cc9' : '#ffe2b8')); if (d < 0) pools.push(main.at(s, 0)); }
  }
  // the legs of the bridges: pairs of columns with a beam on top, and arches between them
  if (kind !== 2) for (let s = 90; s < sJ; s += 26) { const q = main.at(s), foot = wet(q.x, q.y) ? up(q.x, q.y) - base + 5 : deep(q.x, q.y); if (foot < 3) continue; solid.push(tint(moved(new T.BoxGeometry(2.2, 1.7, 17), q.x, -1.6, -q.y, 0, q.yaw), '#7d7580')); for (const d of [5.6, -5.6]) { const p = main.at(s, d); solid.push(tint(moved(new T.BoxGeometry(1.7, foot, 2.6), p.x, -2 - foot / 2, -p.y, 0, q.yaw), '#6f6874')); shine.push(tint(moved(new T.BoxGeometry(0.5, 0.25, 0.5), main.at(s, d * 1.75).x, -1.6, -main.at(s, d * 1.75).y, 0, q.yaw), '#ff9cc9')); } }
  // lamps with a pool of light
  for (let s = 72, i = 0; s < sEnd - 6; s += 17, i++) { const side = i % 2 ? 1 : -1, x = route.at(s).x; if (abs(x - JUNCTION - 6) < 10 || trees(main, s) && i % 3 || inTunnel(s, 3)) continue; const h = side * (main.half(s) + 0.7), p = route.at(s, h); if (forked(main, s) && on(cut, p, 0.6)) continue; const q = route.at(s, h - side * 2.2); pools.push(q); if (x > -8) continue; solid.push(tube(0.07, 0.11, 7, p.x, 3.5, -p.y, '#3a3846', 8)); const arm = moved(new T.BoxGeometry(0.1, 0.1, 2.4), 0, 0, 0, 0, p.yaw); solid.push(tint(arm.translate((p.x + q.x) / 2, 7, -(p.y + q.y) / 2), '#3a3846')); shine.push(tint(moved(new T.BoxGeometry(0.9, 0.12, 0.4), q.x, 6.9, -q.y, 0, p.yaw), '#ffe2bd')); }

  // strings of bulbs over the back street
  const bulbs = []; for (let s = cut.from + 45; s < cut.to - 40; s += 13) { if (trees(cut, s) || shore(s, 1, cut) || shore(s, -1, cut)) continue; const a = cut.at(s, 5.1), b = cut.at(s + 5, -5.1); for (let i = 0; i <= 12; i++) { const t = i / 12, h = 6.6 - 1.5 * 4 * t * (1 - t), x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; bulbs.push([x, h, -y]); if (i < 12) { const u = (i + 1) / 12, k = 6.6 - 1.5 * 4 * u * (1 - u), l = hypot(b.x - a.x, b.y - a.y) / 12; solid.push(tint(moved(new T.BoxGeometry(hypot(l, k - h), 0.025, 0.025).rotateZ(atan2(k - h, l)), x + (b.x - a.x) / 24, (h + k) / 2 + 0.06, -(y + (b.y - a.y) / 24), 0, atan2(b.y - a.y, b.x - a.x)), '#0c0b12')); } } pools.push(cut.at(s + 2, 0)); }
  const lamps = new T.InstancedMesh(new T.SphereGeometry(0.075, 8, 6), new T.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false }), bulbs.length); bulbs.forEach((p, i) => lamps.setMatrixAt(i, new T.Matrix4().setPosition(p[0], p[1] + up(p[0], -p[2]), p[2]))); lamps.frustumCulled = false; world.add(lamps);

  for (const x of [-26, 0, 26]) for (const y of [-26, 22]) pools.push({ x: PLAZA.x + x, y: PLAZA.y + y }, { x: PLAZA.x + x, y: PLAZA.y + y });

  // apartment blocks along the road
  const blocks = [], streetClear = p => cut.pts.every((q, i) => cut.apart[i] < 0.6 || hypot(q.x - p.x, q.y - p.y) > cut.half(i * cut.step) + narrow + 4.2) && blocks.every(b => hypot(b.x - p.x, b.y - p.y) > 9) && free(p.x, p.y, 6) && !air(p.x, p.y) && !wood(p.x, p.y, -7);
  for (const side of [1, -1]) for (let s = cut.from; s < cut.to;) { const p = cut.at(s, side * (cut.half(s) + narrow + 4.55)); if (!shore(s - 6, side, cut) && !shore(s + 6, side, cut) && main.pts.every(q => hypot(q.x - p.x, q.y - p.y) > 13.2) && streetClear(p)) { blocks.push({ ...p, side }); s += 9.1; } else s += 1; }
  const back = blocks.length; // so many of them stand in the back street
  for (const side of [1, -1]) for (let s = 104; s < sEnd - 3; ) { const w = 9, p = route.at(s, side * 14.2), clear = !shore(s - 6, side) && !shore(s + 6, side) && main.pts.every(q => hypot(q.x - p.x, q.y - p.y) > 13.2) && streetClear(p); if (clear && abs(p.x - JUNCTION - 6) > 10.5) { blocks.push({ ...p, side }); s += w + 0.15; } else s += 1; }
  for (const side of [1, -1]) for (let i = 0; i < 14; i++) { blocks.push({ x: JUNCTION + 6 + 11, y: side * (24 + i * 9.1), yaw: -PI / 2, side: 1 }, { x: JUNCTION + 6 - 11, y: side * (24 + i * 9.1), yaw: PI / 2, side: 1 }); }
  for (let i = 0; i < 26; i++) blocks.push({ x: 128, y: -120 + i * 9.1, yaw: PI / 2, side: -1 });
  // the landmarks: [name, x, y, turn, size, the room it needs, height]
  const LANDMARKS = [
    [['kule', -928, 12, 0, 1, 14], ['cami', -664, -92, 0.3, 1.3, 34], ['cami', -176, -92, 0.4, 1.25, 34]],
    [['saray', -272, -192, PI, 1, 0], ['saat', -346, -180, 0, 1, 0], ['cami', -172, -198, PI, 0.8, 0]],
    [['cami', -222, 34, 0.2, 1.1, 30], ['cami', -92, -84, 0.3, 1.2, 32]],
    [['kule', -196, -66, 0, 1, 14], ['cami', -232, 52, 0.2, 1, 30]],
    [['cami', -172, 84, 0.3, 1.1, 32]],
  ][kind]; for (const m of LANDMARKS) mark(...m);
  if (kind === 1) solid.push(box(24, 1.4, 22, -346, -0.6, 180, '#4a4458'), box(40, 1.4, 34, -172, -0.6, 198, '#4a4458'));
  // the Bosphorus Bridge you drive over: two gates, two cables, and the lights on every hanger
  const bridge = () => { const a = route.sOf(-560), b = route.sOf(-292), ends = [a, b], high = 44, foot = up(-420, -100) - base + 4, sag = s => { const t = (s - a) / (b - a) * 2 - 1; return s < a || s > b ? max(1, high * (1 - (s < a ? a - s : s - b) / 34)) : 7 + (high - 7) * t * t; }; for (const s of ends) { const q = route.at(s); for (const d of [10.4, -10.4]) { const p = route.at(s, d); solid.push(tint(moved(new T.BoxGeometry(2, high + 2 + foot, 1.6), p.x, (high - foot) / 2, -p.y, 0, p.yaw), '#b3a9ad')); shine.push(tint(moved(new T.BoxGeometry(2.1, 0.5, 1.7), p.x, high + 1, -p.y, 0, p.yaw), '#ff9cc9')); } for (const y of [17, high - 2]) solid.push(tint(moved(new T.BoxGeometry(1.8, 2, 20), q.x, y, -q.y, 0, q.yaw), '#c4babd')); } for (let s = a - 32; s < b + 32; s += 4) for (const d of [10.4, -10.4]) { const p = route.at(s, d), q = route.at(s + 4, d), h = sag(s), k = sag(s + 4), l = hypot(4, k - h); solid.push(tint(moved(new T.BoxGeometry(l + 0.1, 0.4, 0.4).rotateZ(atan2(k - h, 4)), (p.x + q.x) / 2, (h + k) / 2, -(p.y + q.y) / 2, 0, p.yaw), '#e07ab0')); if (h > 2) shine.push(box(0.07, h - 1, 0.07, p.x, h / 2 + 0.5, -p.y, '#6d4a86')); }
    for (const s of [a - 33, b + 33]) for (const d of [10.6, -10.6]) { const p = route.at(s, d); solid.push(tint(moved(new T.BoxGeometry(5, 9, 3), p.x, -1.6, -p.y, 0, p.yaw), '#9a8f98')); } }; // the blocks that hold the cables
  // and one mosque on the hill you start from
  const FATIH = [[-735, -62], [-690, 30], [-560, 20], [-1090, -40], [-1120, -240], [-1130, 60]].find(([x, y]) => near(x, y) > 45 && !wood(x, y, -10) && !air(x, y)); if (FATIH) mark('cami', FATIH[0], FATIH[1], 0.3, 1.45, 36);
  if (kind === 2) bridge();
  // the old aqueduct over the street
  if (route.place.arches) {
    const [cx, cy] = route.place.arches, w = 88, top = 23, wall = new T.Shape([[-w / 2, -9], [w / 2, -9], [w / 2, top], [-w / 2, top]].map(p => new T.Vector2(...p))), arch = (x, y, r, h) => { const p = new T.Path(); p.moveTo(x - r, y); p.lineTo(x - r, y + h); p.absarc(x, y + h, r, PI, 0, true); p.lineTo(x + r, y); p.closePath(); wall.holes.push(p); };
    for (const x of [-24.4, 0, 24.4]) arch(x, x ? -8.9 : -1, x ? 8.4 : 9.7, x ? 11 : 2); for (let x = -38; x <= 38; x += 7.6) arch(x, 14.2, 2.3, 3.6);
    const m = new T.Mesh(new T.ExtrudeGeometry(wall, { depth: 5, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -2.5), new T.MeshLambertMaterial({ map: stone, emissive: '#2a1a1c' })); m.castShadow = m.receiveShadow = true; m.position.set(cx, up(cx, cy), -cy); world.add(m); for (let x = -w / 2; x <= w / 2; x += 8) taken.push([cx + x, cy, 5]);
    for (const x of [-12.2, 12.2]) for (const y of [-3.4, 3.4]) { pools.push({ x: cx + x * 0.75, y: cy + y * 2 }); shine.push(box(0.5, 0.25, 0.5, cx + x, 0.4, -cy - y, '#ff9cc9')); }
  }
  for (const [x, y, yaw] of [[], [[-236, -262, 0.3], [-120, -205, 0.1], [-560, -262, 0.2], [-900, -275, 0.1]], [[-500, -190, 0.7], [-380, -20, 0.5], [-430, 90, -0.4]], [[-470, -225, 0.5], [-430, -60, -0.4]], []][kind]) if (wet(x, y)) mark('vapur', x, y, yaw, 1, 0, sea(x, y));
  // the Bosphorus Bridge, far away, all lights
  if (kind === 1 || kind === 3) for (let i = 0; i <= 60; i++) { const t = i / 60 * 2 - 1, x = -20 + t * 120, z = 330 - t * 40; shine.push(box(1.1, 0.8, 0.8, x, 18, z, '#ff5aa5')); if (abs(t) < 0.62) shine.push(box(1.1, 0.8, 0.8, x, 20 + 34 * (t / 0.62) ** 2, z, '#ff9cc9')); }
  if (kind === 1 || kind === 3) for (const t of [-0.62, 0.62]) shine.push(box(2.4, 56, 2.4, -20 + t * 120, 27, 330 - t * 40, '#8d5ad0'));
  // sky: a warm band of city light over the rooftops
  const dome = canvas(1024, 512, (q, w, h) => { const g = q.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0b0726'); g.addColorStop(0.33, '#181042'); g.addColorStop(0.45, '#3a2170'); g.addColorStop(0.5, '#7a3592'); g.addColorStop(1, '#2b1c66'); q.fillStyle = g; q.fillRect(0, 0, w, h);
    for (let i = 0; i < 190; i++) { const y = h * (0.20 + 0.29 * rnd() ** 0.7), x = rnd() * w, l = 40 + rnd() * 130, k = (y / h - 0.18) / 0.32, a = q.createRadialGradient(0, 0, 0, 0, 0, l), c = `${floor(70 + 90 * k)}, ${floor(44 + 28 * k)}, ${floor(112 + 40 * k)}`; a.addColorStop(0, `rgba(${c}, ${0.10 + 0.10 * k})`); a.addColorStop(1, `rgba(${c}, 0)`); for (const e of [-w, 0, w]) { q.setTransform(1, 0, 0, 0.16, x + e, y); q.fillStyle = a; q.fillRect(-l, -l, 2 * l, 2 * l); } } q.setTransform(1, 0, 0, 1, 0, 0);
    const small = document.createElement('canvas'), z = small.getContext('2d'); small.width = w / 8; small.height = h / 8; z.imageSmoothingQuality = q.imageSmoothingQuality = 'high'; z.drawImage(q.canvas, 0, 0, w / 8, h / 8); q.drawImage(small, 0, 0, w, h); }); // browsers dot every gradient a little: made small and large again, the dots are gone
  const sky = new T.Mesh(new T.SphereGeometry(700, 24, 24), new T.MeshBasicMaterial({ map: dome, side: T.BackSide, fog: false, toneMapped: false, depthWrite: false })); sky.renderOrder = -1; world.sky = new T.Group(); world.sky.add(sky); world.add(world.sky);
  const stars = new T.InstancedMesh(new T.OctahedronGeometry(1.1), new T.MeshBasicMaterial({ color: '#d9ccff', fog: false, toneMapped: false }), 130); for (let i = 0; i < 130; i++) { const a = rnd() * 2 * PI, e = 0.16 + rnd() * 1.1, r = 660, z = 0.4 + rnd(); stars.setMatrixAt(i, new T.Matrix4().makeScale(z, z, z).setPosition(r * cos(e) * cos(a), r * sin(e), r * cos(e) * sin(a))); } stars.frustumCulled = false; world.sky.add(stars);
  // the hills on both shores: real walls with windows, tiled roofs, and towers behind Şişli
  const walls = [[], []], roofs = ['#3a1d2c', '#2e1a30', '#43212b'], fronts = ['#8a7f9c', '#9c8478', '#7a7690', '#a08c86', '#6f7a8c'];
  const house = (x, y, w, d, h, yaw, i, glass = 0) => { const lie = up(x, y) - deep(x, y) - 1, g = new T.BoxGeometry(w, h, d), u = g.attributes.uv; for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const n = f * 4 + k, a = f < 2 ? d : w; if (f === 2 || f === 3) u.setXY(n, 0.001, 0.001); else u.setXY(n, (u.getX(n) * max(1, Math.round(a / 3.2)) + i * 3) / 16, (u.getY(n) * max(1, Math.round(h / 3.2)) + i * 5) / 16); }
    const kept = u.clone(), t = tint(moved(g, x, h / 2, -y, 0, yaw), glass ? '#c8d2ea' : fronts[i % 5]), at = [0, 2, 1, 2, 3, 1]; t.setAttribute('uv', new T.Float32BufferAttribute(Array.from({ length: 36 }, (_, n) => { const v = floor(n / 6) * 4 + at[n % 6]; return [kept.getX(v), kept.getY(v)]; }).flat(), 2)); solidly(t, lie); walls[glass].push(t);
    if (!glass && h < 19) solid.push(solidly(tint(moved(new T.ConeGeometry(0.74, 1, 4, 1).rotateY(PI / 4).scale(w, 2.6, d), x, h + 1.3, -y, 0, yaw), roofs[i % 3]), lie)); if (glass) shine.push(solidly(box(0.5, 0.5, 0.5, x, h + 1.4, -y, '#ff2a48'), lie)); };
  for (let i = 0; i < 760; i++) { const x = -1330 + rnd() * 1420, y = -340 + rnd() * 660, h = 9 + rnd() * 15, w = 9 + rnd() * 6, d = near(x, y); if (d < 27 || d > 230 || wet(x, y, 8) || air(x, y) || wood(x, y, -8) || (abs(x - PLAZA.x) < 50 && abs(y - PLAZA.y) < 60) || abs(x - JUNCTION - 6) < 30 || x > 60 || !free(x, y, 7)) continue; house(x, y, w, w * (0.8 + rnd() * 0.5), h, rnd() * 0.5, i); }
  // the lights down in the valley, far below the bridge
  for (const [x0, x1, y0, y1, d] of route.place.gaps) for (let i = 0; i < 70; i++) { const x = x0 + 30 + rnd() * (x1 - x0 - 60), y = -190 + rnd() * 400, h = 6 + rnd() * 5; if (near(x, y) < 15 || deep(x, y) < d * 0.7) continue; house(x, y, 8 + rnd() * 5, 9 + rnd() * 4, h, rnd() * 3, i); if (i % 2) { const u = up(x, y) - deep(x, y); shine.push(solidly(box(0.4, 0.4, 0.4, x + 8, 5, -y, '#ffd9a0'), u)); pools.push({ x: x + 8, y, h: -deep(x, y) }); } }
  const towers = kind === 4 ? [[-215, 60, 92], [-190, 96, 118], [-150, 130, 84], [-108, 96, 140], [-225, 150, 104], [-88, 150, 96], [-20, 120, 124], [30, 150, 88], [-262, -150, 126], [-180, -170, 98], [-110, -140, 132], [-284, 90, 116]] : kind === 1 ? [[-60, 190, 74], [-10, 230, 96], [-120, 230, 88]] : kind === 0 ? [[-30, 250, 86], [20, 280, 70]] : [];
  towers.forEach(([x, y, h], i) => { if (near(x, y) > 34 && !wood(x, y, -14) && !air(x, y) && free(x, y, 12)) house(x, y, 24 - i % 3 * 3, 20 + i % 2 * 5, h, 0.2 + i * 0.3, i, 1); });
  const windows = (office, paint) => { const t = canvas(512, 512, q => { q.fillStyle = paint; q.fillRect(0, 0, 512, 512); for (let y = 0; y < 16; y++) { const busy = rnd() < 0.4; for (let x = 0; x < 16; x++) { const on = office ? busy ? rnd() < 0.85 : rnd() < 0.14 : rnd() < 0.36, X = x * 32, Y = y * 32; q.fillStyle = !on ? office ? '#0b0f1e' : '#0d0a18' : (office ? ['#cfe0ff', '#fff0d0', '#a9c4ff'] : ['#ffc98a', '#ffdca8', '#ffb36e', '#b9c4ff'])[floor(rnd() * (office ? 3 : 4))]; q.globalAlpha = on ? 0.45 + rnd() * 0.5 : 1; if (office) q.fillRect(X + 2, Y + 4, 28, 20); else { q.fillRect(X + 9, Y + 7, 14, 18); q.globalAlpha = 1; q.fillStyle = paint; q.fillRect(X + 15, Y + 7, 2, 18); } q.globalAlpha = 1; } } }); t.wrapS = t.wrapT = T.RepeatWrapping; return t; };
  const lit = new T.InstancedMesh(new T.PlaneGeometry(19, 19), pool, pools.length), M = new T.Matrix4(), Q = new T.Quaternion(), one = new T.Vector3(1, 1, 1), face = new T.Vector3(0, 0, 1); pools.forEach((p, i) => lit.setMatrixAt(i, M.compose(new T.Vector3(p.x, 0.17 + (p.h ?? 0) + up(p.x, p.y), -p.y), Q.setFromUnitVectors(face, new T.Vector3(up(p.x - 4, p.y) - up(p.x + 4, p.y), 8, up(p.x, p.y + 4) - up(p.x, p.y - 4)).normalize()), one))); lit.frustumCulled = false; world.low.add(lit);
  // the square at the end: the Republic Monument and the old tram, the eagle, the bull, a cat or a clock
  solid.push(tube(8, 8.4, 0.5, 84, 0.25, 0, '#4a4458', 36), tube(6.6, 7, 0.4, 84, 0.7, 0, '#5a5368', 36)); mark(['anit', 'kartal', 'boga', 'kedi', 'saat'][kind], 84, 0, kind === 2 ? PI / 2 : 0, [1, 1, 1, 1, 0.55][kind], 0, 0.9);
  if (kind === 0) { mark('tram', 73, 8.5, PI / 2, 1, 0, 0.02); for (const d of [-0.72, 0.72]) world.add(flat(0.07, 60, new T.MeshStandardMaterial({ color: '#8a8794', roughness: 0.25, metalness: 0.9 }), 73 + d, 8, 0, 0.02)); }

  // the pavement. Trees at the kerb between the lamps, tables, carts and scooters in front of the shops, cats everywhere
  const bus = (x, y) => abs(x - JUNCTION - 6) < 12 || x > -14, planes = [26, 11, 17, 60, 17][kind];
  for (let s = 96; s < sEnd - 20; s += planes) for (const side of [1, -1]) { const at = s + rnd() * 3, lamp = (at - 72) % 34, d = side * (main.half(at) + 1.35), p = main.at(at, d); if (abs(lamp - (side > 0 ? 17 : 0)) < 3 || lamp > 31 && side < 0 || bus(p.x, p.y) || at > main.from - 100 && at < main.from - 14 && side < 0 || forked(main, at) && on(cut, p, 4) || trees(main, at) || main.calm(at - 12) < 17.5 || shore(at, side) && kind !== 1) continue; if (!wet(p.x, p.y, 2)) small.push({ name: 'agac', x: p.x, y: p.y, yaw: rnd() * 6, size: 0.85 + rnd() * 0.35, colour: ['#fff', '#e8f0d8', '#fff0d8'][floor(rnd() * 3)] }); }
  const shops = [['masa', 'simit', 'tezgah', 'motor', 'masa', 'cop'], ['masa', 'motor', 'durak', 'simit', 'cop', 'motor'], ['tezgah', 'masa', 'tezgah', 'motor', 'simit', 'cop'], ['masa', 'masa', 'motor', 'tezgah', 'masa', 'cop'], ['durak', 'motor', 'cop', 'masa', 'motor', 'simit']][kind];
  blocks.forEach((b, i) => { if (i % 5 > 2 || bus(b.x, b.y)) return; const yaw = b.yaw + (b.side < 0 ? PI : 0), alley = i < back; let name = shops[floor(rnd() * 6)]; if (alley && (name === 'durak' || name === 'simit')) name = 'masa'; const out = 4.5 + (name === 'durak' ? 1.5 : name === 'simit' ? 1.4 : 0.8), e = name === 'cop' ? -4 : 0.6 + rnd() * 0.8; small.push({ name, x: b.x + sin(yaw) * out + cos(yaw) * e, y: b.y - cos(yaw) * out + sin(yaw) * e, yaw: yaw + (name === 'motor' ? 0.25 : 0), colour: name === 'motor' ? ['#fff', '#8fa8ff', '#9affd8', '#fff3a0'][i % 4] : '#fff' }); });
  if (kind === 0 || kind === 4) for (const s of [main.to + 60, sJ - 60]) { const p = main.at(s, -8.1); if (!shore(s, -1) && !trees(main, s)) small.push({ name: 'metro', x: p.x, y: p.y, yaw: p.yaw }); }
  { const p = main.at(sJ - 7, -main.half(sJ - 7) - 0.5); small.push({ name: 'isik', ...p }); }
  for (let i = 0; i < 22; i++) { const r = i % 3 ? main : cut, s = r === main ? 110 + rnd() * (sEnd - 130) : cut.from + 40 + rnd() * (cut.to - cut.from - 80), side = i % 2 ? 1 : -1, p = r.at(s, side * (r.half(s) + 0.8)); if (air(p.x, p.y) || wood(p.x, p.y) || forked(r, s) && on(other(r), p, 1)) continue; small.push({ name: 'pisi', x: p.x, y: p.y, yaw: rnd() * 6, colour: ['#fff', '#4a4450', '#d9a878', '#b8b0b8'][i % 4] }); }
  // the woods: pines and oaks near the road, bushes at its edge
  for (const [x0, x1, y0, y1] of route.place.woods) for (let x = x0 + 3; x < x1; x += 7) for (let y = y0 + 3; y < y1; y += 7) {
    const px = x + (rnd() - 0.5) * 5.6, py = y + (rnd() - 0.5) * 5.6, d = near(px, py), n = sin(px / 37) + cos(py / 29) + rnd() * 1.4 - 0.7; if (d > 88 || d > 40 && rnd() < 0.45 || wet(px, py, 3)) continue; const h = -deep(px, py) - 0.3; const q = main.tunnel ? main.find({ x: px, y: py }) : null; if (q && inTunnel(q.s, 2.5) && abs(q.d) < 28) { if (inTunnel(q.s, -2.5) && rnd() < 0.8) small.push({ name: rnd() < 0.6 ? 'mese' : 'cali', x: px, y: py, yaw: rnd() * 6, size: 0.6 + rnd() * 0.3, h: mound(q.d) - 0.35 }); continue; } if (h < -12 && rnd() < 0.4 || route.place.arches && abs(py - route.place.arches[1]) < 6) continue;
    if (d < 9.8) { if (d > 8 && rnd() < 0.8) small.push({ name: 'cali', x: px, y: py, yaw: rnd() * 6, size: 0.7 + rnd() * 0.5, h: -0.3 }); continue; }
    small.push({ name: n > 0.5 ? 'fistik' : n > -0.9 ? 'mese' : 'servi', x: px, y: py, yaw: rnd() * 6, size: 0.75 + rnd() * 0.5, h, colour: ['#fff', '#dfe8ff', '#e6f2dc'][floor(rnd() * 3)] }); if (d < 24 && rnd() < 0.4) small.push({ name: 'cali', x: px + 2.6, y: py + 1.5, yaw: rnd() * 6, size: 0.8 + rnd() * 0.8, h });
  }
  // a house stands on its lowest corner, so nothing hangs in the air on a slope
  blocks.forEach(b => { b.h = min(...[-4.4, 0, 4.4].flatMap(a => [-4.5, 4.5].map(e => up(b.x + cos(b.yaw) * a - sin(b.yaw) * e, b.y + sin(b.yaw) * a + cos(b.yaw) * e)))); }); small.forEach(o => { o.h = up(o.x, o.y) + (o.h ?? 0); });
  world.houses = terrace(blocks, kind, small); world.add(world.houses);

  // the car park in Eminönü where the title is painted
  const stand = new T.Group(), spots = []; world.add(stand); let n = 0;
  for (const [z, dir, wideGap] of [[-13.4, -1, false], [15.8, 1, true], [-20, 1, false], [22.4, -1, false], [-32, -1, false], [34, 1, false], [-38.6, 1, false], [40.6, -1, false]]) for (let x = -30; x <= 30; x += 3) { if (wideGap && abs(x) <= 9) continue; stand.add(flat(0.14, 5.2, paintMaterial, PLAZA.x + x - 1.5, PLAZA.y - z)); if ((x * 7 + z * 3 + 400 | 0) % 6 !== 1) spots.push({ x: PLAZA.x + x + sin(n * 7) * 0.12, y: PLAZA.y - z + sin(n * 5) * 0.25, h: base, yaw: dir * PI / 2 + sin(n * 11) * 0.05, colour: C.cars[(n * 3 + (n >> 2)) % 5] }); n++; } stand.add(carPark(spots));
  world.add(words('I HATE', 17.5, 7.6, PLAZA.x - 7.6, PLAZA.y + 5.3, 0, 0.55), words('PARKING', 32.8, 10.4, PLAZA.x, PLAZA.y - 5.2, 0, 0.55));

  const strong = new T.MeshLambertMaterial({ vertexColors: true }), merged = list => { list.forEach(g => { if (!g.lifted) lift(g); }); return mergeGeometries(list); }, a = new T.Mesh(merged(solid), strong), b = new T.Mesh(merged(shine), new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false })); a.castShadow = false; a.receiveShadow = true; world.add(a, b);
  walls.forEach((list, i) => { if (list.length) world.add(new T.Mesh(mergeGeometries(list), hazy(new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, map: windows(i, i ? '#1a2036' : '#3a3150') }), 0.5))); });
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
