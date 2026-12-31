/* The game: driving, traffic, the clock and the score. The parking itself is in brain.js, the picture in city.js. */
import * as T from 'three';
import { C, PLAZA, PLACES, JUNCTION, route, main, cut, take, go as follow, forget, car as makeCar, put, city, street, softDot, up, base as level, finish as finishLine, tag } from './city.js';
import * as Sound from './sound.js';
import * as Race from './race.js';
import * as Net from './net.js';
import * as Jobs from './missions.js';
import { t, plural, to, at as inPlace, weAreAt, page, other, tr } from './lang.js';
import { polish } from './finish.js';
import { load, rainfall, reflect, ripple, surroundings, wetter } from './look.js';
const { Stack, Streets, judge, carComputer } = window, { drive, dist, clamp, wrap, VEHICLE, RES, N } = Stack, { sin, cos, abs, sign, min, max, round, PI } = Math;
const $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, DT = 0.05, SECONDS = 75, FAST = 25, TURBO = 34; // m/s
let gate = [-3, 3], bumped = 0; // gate: how far left and right a car may be when it enters the street. bumped: bumps on the road, before the parking
let S_STREET, S_JUNCTION, S_AGAIN, S_FINISH, line, race = null, job = null, invited = null, resume = null, town, place_ = 0;
let phase = 'title', id = 0, round_ = 0, lot, world, me, speed = 0, steer = 0, clock = 0, codeClock = 0, left = SECONDS, bumps = 0, lastHit = -9, still = 0, here = 0, trip = 0, told = 0, steered = 0, turbo = 4, you = null, code = null, parkedYou = false, quick = false;
let scanning = false, waiting = false, tracker = null, plan = null, target = null, dots = [], near = 0, combo = 0, bestCombo = 0, lastNear = -9, boost = 0, boosting = false, tookCut = false, drove = 0, leg = 0, steps = 0, stuck = 0, shake = 0, hold = 0;
const held = new Set(); let stick = null, lane = null;

/* ---------- the car's computer runs in a worker, or here if workers are blocked ---------- */
let post; const local = () => { const run = carComputer(m => setTimeout(() => hear(m))); return m => setTimeout(() => run(m)); };
try { const w = new Worker('worker.js'), sent = []; let alive = false; w.onmessage = e => { alive = true; hear(e.data); }; w.onerror = () => { if (alive) return; const run = local(); post = run; sent.forEach(run); }; post = m => { if (!alive) sent.push(m); w.postMessage(m); }; } catch { post = local(); }

/* ---------- picture ---------- */
const gl = new T.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }), scene = new T.Scene(), eye = new T.PerspectiveCamera(40, 1, 0.3, 1300), eye2 = eye.clone();
gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.35;
scene.fog = new T.Fog(C.sky, 60, 260); scene.add(new T.HemisphereLight('#7f86d8', '#3a2440', 1.5));
const moon = new T.DirectionalLight('#9b8cff', 1.1); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, far: 120 }); moon.shadow.normalBias = 0.04; scene.add(moon, moon.target);
page(document.body); $('lang').textContent = tr ? 'English' : 'Türkçe'; $('lang').onclick = () => { try { sessionStorage.place = place_; } catch { /* private window */ } other(); }; // the same place in the other language
const invitedTo = location.hash.match(/^#race-(\w{4})$/)?.[1], [{ rest }] = await Promise.all([load(Net.clean(invitedTo ?? '') === invitedTo && invitedTo ? Net.roadOf(invitedTo) : 0, p => { $('where').textContent = t`Loading ${Math.round(p * 100)}%`; }), ...['TAKSİM BEŞİKTAŞ KADIKÖY', 'I HATE'].map(t => document.fonts.load('40px Anton', t).catch(() => {}))]).catch(e => { $('where').textContent = t('Could not load. Please reload'); throw e; });
const pink = makeCar(C.pink, { mine: true }), body = new T.Group(); body.add(pink); scene.add(body);
const beams = [-0.6, 0.6].map(z => { const s = new T.SpotLight('#ffeccb', 430, 42, 0.42, 0.75, 1.5); s.position.set(2.3, 0.95, z); s.target.position.set(16, -0.6, z * 3.4); body.add(s, s.target); return s; }); beams[0].castShadow = true; beams[0].shadow.mapSize.set(1024, 1024); beams[0].shadow.normalBias = 0.05;
const halo = new T.SpotLight('#ffd3e4', 60, 16, 0.55, 0.9, 1.6); halo.position.set(0, 9, 0); halo.target = pink; body.add(halo);
let block; const ground = (material, l, w, h) => { const m = new T.Mesh(new T.PlaneGeometry(l, w), material); m.rotation.x = -PI / 2; m.position.y = h; return m; };
// what the code knows: free ground softly lit, everything it has hit in blue-green
const mapBytes = new Uint8Array(N * N * 4), mapTexture = new T.DataTexture(mapBytes, N, N), known = ground(new T.MeshBasicMaterial({ map: mapTexture, transparent: true, depthWrite: false, toneMapped: false }), N * RES, N * RES, 0.17); known.visible = false; scene.add(known);
const points = new T.InstancedMesh(new T.SphereGeometry(0.085, 6, 5), new T.MeshBasicMaterial({ color: C.cyan, toneMapped: false }), 240), dashes = new T.InstancedMesh(new T.BoxGeometry(0.5, 0.03, 0.2), new T.MeshBasicMaterial({ color: '#fff', toneMapped: false }), 160), M = new T.Matrix4(), Q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), ONE = new T.Vector3(1, 1, 1); points.frustumCulled = dashes.frustumCulled = false; scene.add(points, dashes);
const goal = new T.Group(); { const m = new T.MeshBasicMaterial({ color: C.cyan, toneMapped: false }); for (const [l, w, x, z] of [[5, 0.18, 0, 1.2], [5, 0.18, 0, -1.2], [0.18, 2.4, 2.5, 0], [0.18, 2.4, -2.5, 0]]) { const g = ground(m, l, w, 0.2); g.position.x = x; g.position.z = z; goal.add(g); } goal.add(ground(new T.MeshBasicMaterial({ color: C.cyan, transparent: true, opacity: 0.25, depthWrite: false }), 5, 2.4, 0.19)); } scene.add(goal); const free = [0, 1, 2, 3].map(() => { const g = goal.clone(); scene.add(g); return g; });
const sparks = Array.from({ length: 14 }, () => { const m = new T.Mesh(new T.BoxGeometry(0.16, 0.16, 0.16), new T.MeshBasicMaterial({ color: '#ffd3e4', toneMapped: false })); m.v = new T.Vector3(); m.life = 0; m.visible = false; scene.add(m); return m; });

const rain = rainfall(); scene.add(rain);

/* ---------- traffic ---------- */
const traffic = [];
function traffickers() {
  const kinds = [[C.taxi, true], [C.cars[0]], [C.cars[4]], [C.taxi, true], [C.cars[2]], [C.cars[3]]], glowM = new T.MeshBasicMaterial({ map: softDot, color: '#ffe9c4', transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending });
  for (let i = 0; i < 22; i++) { const [colour, taxi] = kinds[i % kinds.length], g = makeCar(colour, { taxi, lit: true }), light = ground(glowM, 11, 5.5, 0.16); light.position.x = 6.5; g.add(light); scene.add(g); traffic.push({ g, taxi, dir: i % 2 ? 1 : -1, d: 0, s: 0, v: 0, p: null, halt: 0 }); }
  for (let i = 0; i < 7; i++) { const g = makeCar(C.cars[i % 5]); scene.add(g); parked.push({ g, parked: true, dir: 0 }); }
}
const parked = []; // left half on the pavement of the short cut, first on one side, then on the other
function leave() { parked.forEach((c, i) => { const s = cut.from + (cut.to - cut.from) * (0.15 + i * 0.115), side = i % 2 ? 1 : -1, q = cut.at(s, side * (cut.half(s) - 0.75)); c.s = s; c.d = side * (cut.half(s) - 0.75); c.off = c.slip = c.twist = c.hurt = 0; c.p = { x: q.x, y: q.y, yaw: q.yaw + side * 0.06 }; put(c.g, q.x, q.y, c.p.yaw); }); }
function fill() { // spread the cars along the road ahead
  traffic.forEach((c, i) => { const ahead = c.dir > 0, lane = i % 4 < 2 ? 1.65 : 4.55; c.d = -c.dir * lane; c.cruise = (ahead ? (lane < 2 ? 12 : 9.5) : 11) + (i * 7 % 5) * 0.5; c.v = c.cruise; c.near = 0; c.s = here + 30 + (i >> 1) * (ahead ? 21 : 26) + (i % 4 < 2 ? 0 : 9); if (ahead && c.s > S_JUNCTION - 5) c.s = -99; c.halt = 0; c.p = spot(c); });
}
function spot(c) { // where a traffic car is: on the route, or round the corner at the junction
  const u = c.s - S_JUNCTION, d = c.d + (c.off || 0), t = c.turn || 0; if (u < 0) { const q = main.at(c.s, d); return { x: q.x, y: q.y, yaw: wrap(q.yaw + (c.dir > 0 ? 0 : PI) + t), kerb: 0 }; }
  const r = abs(c.d) > 3 ? 4.2 : 7.2, a = min(u / r, PI / 2), rest = max(0, u - r * PI / 2), side = c.dir > 0 ? -1 : 1, q = main.at(S_JUNCTION, d); // each lane has its own way round the corner
  return { x: q.x + r * sin(a), y: q.y + side * (r * (1 - cos(a)) + rest), yaw: wrap((c.dir > 0 ? -a : PI + a) + q.yaw * (1 - a / (PI / 2)) + t), kerb: 0 };
}
const corners = p => { const [x, y] = Stack.footprintCentre(p), c = cos(p.yaw), s = sin(p.yaw), l = VEHICLE.length / 2 - 0.05, w = VEHICLE.width / 2 - 0.05; return [[l, w], [l, -w], [-l, -w], [-l, w]].map(([a, b]) => [x + c * a - s * b, y + s * a + c * b]); };
const rear = p => ({ x: p.x - Stack.AXLE_TO_CENTRE * cos(p.yaw), y: p.y - Stack.AXLE_TO_CENTRE * sin(p.yaw), yaw: p.yaw });
function overlap(p, q) { const a = corners(p), b = corners(q); for (const yaw of [p.yaw, p.yaw + PI / 2, q.yaw, q.yaw + PI / 2]) { const c = cos(yaw), s = sin(yaw), f = v => v.map(k => k[0] * c + k[1] * s), A = f(a), B = f(b); if (max(...A) < min(...B) || max(...B) < min(...A)) return false; } return true; }
const clear = s => { const p = main.at(s); return Math.hypot(p.x - me.x, p.y - me.y) > 105; }; // on a winding road a car could appear next door
function shareTraffic(t, now) { // in a race everybody sees the same cars: each of mine takes a place in the timetable
  const low = max(now - 50, 72), high = min(now + 245, S_JUNCTION + 80), used = new Set();
  for (const c of traffic) { if (c.race !== race) { c.race = race; c.due = null; c.s = -99; c.fresh = true; } if (c.due && (c.s < low - 5 || c.s > high + 5 || abs(Race.timetable(c.due.d, c.due.k, t) - c.s) > 60)) { c.due = null; c.s = -99; } if (c.due) used.add(c.due.d * 1e5 + c.due.k); }
  for (const d of [-1.65, -4.55, 1.65, 4.55]) for (const due of Race.dueCars(d, t, low, high, S_AGAIN + 12)) {
    if (used.has(d * 1e5 + due.k)) continue; const c = traffic.find(c => !c.due && c.dir === -sign(d) && (c.fresh || clear(due.s))); if (!c) continue;
    Object.assign(c, { due, d, s: due.s, v: Race.FLOW(d), off: 0, slip: 0, twist: 0, turn: 0, halt: 0, hurry: 0, hurt: 0, near: 0 }); c.p = spot(c);
  }
  traffic.forEach(c => { c.fresh = false; });
}
function moveTraffic(dt) {
  const f = route.find(me, here), active = onRoad() || phase === 'title', now = main.beside(here), away = route === cut && here > cut.from + 25 && here < cut.to - 25;
  const began = race?.lobby?.began ?? null, tide = began === null ? null : (performance.now() - began) / 1000; if (tide !== null) shareTraffic(tide, now);
  for (const c of traffic) {
    if (c.s < -50) { c.g.visible = false; if (tide === null && active && phase !== 'title' && c.dir > 0 && now + 230 < S_JUNCTION - 10 && clear(now + 230) && !traffic.some(o => o !== c && o.d === c.d && abs(o.s - now - 230) < 18)) c.s = now + 230; else continue; }
    let gap = 99; for (const o of traffic) if (o !== c && (o.d === c.d || abs(o.d + (o.off || 0) - c.d) < 1.9) && o.s > -50) { const e = (o.s - c.s) * c.dir; if (e > 0) gap = min(gap, e - 4.6); }
    if (race && phase !== 'grid') for (const o of race.others) if (o.on === 'main' && abs(o.d - c.d - (c.off || 0)) < 1.9) { const e = (o.s - c.s) * c.dir; if (e > 0) gap = min(gap, e - 5.4); } // traffic brakes for every racer, not only for me
    if (active && !away && abs(f.d - c.d) < 2.3) { const e = (now - c.s) * c.dir; if (e > 0) gap = min(gap, e - 5.4); }
    c.halt = max(0, c.halt - dt); c.hurry = max(0, (c.hurry || 0) - dt); const pace = tide === null || !c.due ? c.cruise : Race.FLOW(c.due.d) + clamp((Race.timetable(c.due.d, c.due.k, tide) - c.s) * c.dir * 0.8, -6, 9), want = c.halt ? 0 : min(pace * (c.hurry ? 1.5 : 1), max(0, (gap - 1.5) * 0.9)); c.v += clamp(want - c.v, -9 * dt, (c.hurry ? 6 : 2.5) * dt); c.s += c.v * dt * c.dir; Race.settle(c, dt, main.half(min(c.s, S_STREET))); c.p = spot(c);
    if (tide === null && (c.dir > 0 ? c.s > S_JUNCTION + 80 || c.s < now - 45 : c.s < max(now - 45, 72))) { if (!active) { c.s = -99; continue; } const s = c.dir > 0 ? now + 230 : min(now + 250, S_JUNCTION + 78); c.s = (c.dir > 0 && s > S_JUNCTION - 10) || (s < S_JUNCTION - 30 && !clear(s)) || traffic.some(o => o !== c && o.d === c.d && abs(o.s - s) < 18) ? (c.dir > 0 ? -99 : c.s - 0.01) : s; c.v = c.cruise; c.off = c.slip = c.twist = c.turn = 0; if (c.s > -50) c.p = spot(c); }
    c.g.visible = c.s > -50; put(c.g, c.p.x, c.p.y, c.p.yaw);
  }
  parked.forEach(c => { if (!c.hurt) return; Race.settle(c, dt, cut.half(c.s)); const q = cut.at(c.s, c.d + c.off); c.p = { x: q.x, y: q.y, yaw: q.yaw + sign(c.d) * 0.06 + c.turn }; put(c.g, q.x, q.y, c.p.yaw); });
}

/* ---------- sound ---------- */
let sound = true;
function listen(dt, paused) {
  const driving = phase === 'road' || phase === 'park', moving = driving || (phase === 'auto' && !ended) || phase === 'grid' || phase === 'result', pushed = driving && (held.has('up') || boosting || stick?.y > 0.1), pulled = driving && (held.has('brake') || ((held.has('down') || stick?.y < -0.1) && speed > 0));
  const others = []; if (onRoad()) for (const c of traffic) if (c.s > -50) others.push({ key: c, x: c.p.x, y: c.p.y, v: c.v }); if (rival?.at && phase === 'park') others.push({ key: block.rival, x: rival.at.x, y: rival.at.y, v: 3 });
  if (race) for (const o of race.others) if (o.p) others.push({ key: o.g, x: o.p.x, y: o.p.y, v: o.v });
  Sound.hear({ x: seen.x, y: seen.y, yaw: seen.yaw, v: showSpeed, load: pushed ? 1 : phase === 'auto' ? 0.35 : 0, brake: pulled, boost: boosting, rain: lot.rain, running: moving && !paused, still: paused || phase === 'title' }, others, dt);
}

/* ---------- the story ---------- */
const show = p => { phase = p; document.body.className = race ? `${p} race` : job ? `${p} job${job.time ? ' timed' : ''}` : invited && p === 'title' ? 'title invited' : p; }, onRoad = () => phase === 'road' || phase === 'grid' || phase === 'result' || (phase === 'over' && !clock);
const MESSAGES = [[() => t`We are in ${weAreAt(PLACES[place_].name)}. Where are you?`, t('It is starting. PARK. Now.')], [t('We ordered for you. Come.'), t('There is a space. I think. PARK.')], [t('Your tea is getting cold.'), t('Just leave the car. PARK.')], [t('Are you still driving?'), t('You said five minutes. PARK.')]];
let phoneTimer; function phone(text) { $('message').textContent = text; $('phone').classList.add('on'); Sound.message(); clearTimeout(phoneTimer); phoneTimer = setTimeout(() => $('phone').classList.remove('on'), 4200); }
let shoutTimer; function shout(text, ms = 2000) { const e = $('shout'); e.textContent = text; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(shoutTimer); shoutTimer = setTimeout(() => e.classList.remove('on'), ms); }
let loaded = false; rest.then(() => { loaded = true; if (phase === 'title' && !town.houses.whole) travel(place_); }).catch(() => {});
function travel(k) { // build the city for one of the routes
  place_ = k; follow(k); if (town) forget(town); town = city(scene); S_STREET = route.sOf(1); S_JUNCTION = route.sOf(JUNCTION); S_AGAIN = route.sOf(PLAZA.x + 45); leave(); shot = false; line?.removeFromParent(); S_FINISH = S_STREET - 70; line = finishLine(S_FINISH); line.visible = false; scene.add(line);
  $('where').textContent = t`Drive to ${to(PLACES[k].name)}`; document.querySelectorAll('#places button').forEach((b, i) => b.setAttribute('aria-pressed', i === k));
}
function build() { // the street for this round
  lot = Streets.street(...(job?.street ?? Streets.ROUNDS[(round_ + place_) % Streets.ROUNDS.length])); world = new Stack.TrueWorld(lot); gate = [-1, 1].map(i => { let y = lot.start.y; while (abs(y) < 5 && [2, 5, 8, 11, 14].every(x => !world.hit({ x, y: y + i * 0.1, yaw: 0 }, 0.7))) y += i * 0.1; return y; });
  if (block) { scene.remove(block); block.traverse(o => { if (o.isMesh && !o.parent?.isScene && o.material.type === 'MeshLambertMaterial' && o.geometry.type !== 'PlaneGeometry') o.geometry.dispose(); }); } block = street(lot); scene.add(block); block.taxis.forEach(([c]) => { c.visible = false; }); rival = null; wetter(lot.rain); rain.visible = !!lot.rain;
}
function reset() { id++; ended = false; speed = steer = clock = codeClock = bumps = still = bumped = leg = steps = stuck = shake = trip = told = hold = 0; lastHit = -9; left = SECONDS; scanning = waiting = false; tracker = plan = target = null; take(main); near = combo = bestCombo = boost = drove = 0; lastNear = -9; boosting = tookCut = false; traffic.forEach(c => { c.near = c.hurt = c.off = c.slip = c.twist = c.turn = c.hurry = 0; }); parked.forEach(c => { c.near = 0; }); if (town) leave(); dots = []; you = code = null; parkedYou = quick = taken = false; held.clear(); lane = null; known.visible = false; mapBytes.fill(0); mapTexture.needsUpdate = true; $('shout').classList.remove('on'); $('phone').classList.remove('on'); $('count').textContent = ''; }
function title() { if (!town.houses.whole && loaded) travel(place_); reset(); me = rear({ x: PLAZA.x + 11.5, y: PLAZA.y + 4.6, yaw: 0.16 }); here = route.find(me).s; fill(); show('title'); }
function road() { if (phase === 'title') { Sound.ignition(); lane = -1.65; } else { Sound.wake(); reset(); const q = route.at(S_AGAIN, -1.65); me = rear(q); here = S_AGAIN; fill(); snap = true; } show('road'); }
function arrive() { // the moment the street begins: behind you the traffic closes up
  show('park'); left = (job && Jobs.timeLeft(job, trip)) ?? SECONDS + min(near, 20); clock = 0; drove = trip; bumped = bumps; boosting = false; const gap = shortGap(); phone(job ? t(job.near) : lot.row ? t`Nose in or back in. Space: ${lot.bays[0].w.toFixed(1)} m wide. Your car: ${VEHICLE.width} m.` : gap ? t`One space left: ${gap.toFixed(1)} m. Your car: ${VEHICLE.length} m.` : MESSAGES[round_ % MESSAGES.length][1]); shout(t('PARK. NOW.'), 1800); Sound.horn({ far: 0.15 }); if (Math.random() < 0.6) Sound.play('meow', { vol: 0.5, pan: 0.6, far: 0.3, after: 3 + Math.random() * 6 }); arrivedAt = performance.now(); computer();
  if (lot.rival) rival = { ...lot.rival, i: 0, back: false, wait: 0, told: false };
}
let arrivedAt = 0, rival = null, taken = false;
/* ---------- a taxi that wants a space too: it comes from the far end and backs in. Stand in its way or in its space and it gives up ---------- */
const RIVAL_AFTER = 9;
function stepRival(dt = DT) {
  const r = rival; if (!r || clock < RIVAL_AFTER) return; const g = block.rival, b = lot.bays[r.bay];
  if (!r.told) { r.told = true; g.visible = true; shout(t('That taxi wants your space'), 2200); Sound.horn({ far: 0.35 }); }
  if (r.back) { r.i -= 80 * dt; if (r.i <= 0) { g.visible = false; rival = null; return; } }
  else {
    const j = judge(lot, me), mine = j.bay === b && j.overlap > 0.3, blocked = [6, 14, 24].some(n => overlap(r.way[min(r.way.length - 1, Math.floor(r.i) + n)], me)); if (blocked && !r.wait) Sound.horn({ far: 0.05 }); r.wait = blocked ? r.wait + DT : 0;
    if ((mine && r.i > 120) || r.wait > 5) { r.back = true; shout(t('It gave up. PARK.'), 1800); }
    else if (!blocked) r.i += (r.i < r.turn - 20 ? 5 : r.i > r.turn && r.i < r.way.length - 6 ? 1.5 : 1) * DT / 0.1;
    if (r.i >= r.way.length - 1) { Streets.taken(lot); world = new Stack.TrueWorld(lot); rival = null; const p = r.way.at(-1), q = Stack.footprintCentre(p); put(g, q[0], q[1], p.yaw); post({ type: 'street', id, pose: me, obstacles: lot.obstacles, rain: lot.rain }); shout(t('Taxi took it'), 1800); taken = true; return; }
  }
  const k = Math.floor(r.i), a = r.way[k], c = r.way[min(k + 1, r.way.length - 1)], f = r.i - k, p = { x: a.x + (c.x - a.x) * f, y: a.y + (c.y - a.y) * f, yaw: a.yaw + wrap(c.yaw - a.yaw) * f }, q = Stack.footprintCentre(p); r.at = p; put(g, q[0], q[1], p.yaw);
}
function shortGap() { // metres between the two cars beside the only free space, or 0 if there are more spaces
  const free = lot.bays.filter(b => !b.occupied), b = free[0]; if (free.length !== 1) return 0;
  if (b.kind === 'row') return 0; const row = lot.obstacles.filter(o => o.kind === 'car' && abs(o.y - b.y) < 1), ahead = min(...row.filter(o => o.x > b.x).map(o => o.x - o.l / 2)), behind = max(...row.filter(o => o.x < b.x).map(o => o.x + o.l / 2)); return ahead - behind;
}
function computer() { post({ type: 'new', id, pose: me, obstacles: lot.obstacles, rain: lot.rain }); steps = 0; scan(); }
function straight() { // skip the driving, show the parking
  Sound.ignition(); reset(); quick = true; me = { ...lot.start }; here = S_STREET; snap = true; arrivedAt = performance.now(); traffic.forEach(c => { c.s = -99; }); computer(); auto(); }
function auto() { // hands off
  if (rival) { if (rival.told) rival.back = true; else rival = null; }
  if (phase === 'park') you = { parked: false, late: left <= 0, time: clock, bumps: bumps - bumped, pose: { ...me } }; show('auto'); speed = 0; held.clear(); turbo = 4; $('speed').textContent = t('4x speed'); caption(t('Move over.'), t('My code has never seen this street.')); known.visible = true; decide({ takeover: true }); }
const caption = (a, b) => { $('capbig').textContent = a; $('capsmall').textContent = b; };
function finish() {
  const j = judge(lot, me), run = { parked: kind(j), time: phase === 'auto' ? codeClock : clock, bumps: phase === 'auto' ? 0 : bumps - bumped, angle: j.angle, pose: { ...me } };
  if (rival?.told) rival.back = true; else rival = null;
  if (phase === 'park') { you = run; parkedYou = true; Sound.parked(); shout(t('You parked it!'), 1600); show('pause'); const j = job, k = id; setTimeout(() => { if (phase !== 'pause' || k !== id) return; if (j) over(true); else myTurn(); }, j ? 1300 : 1900); return; }
  code = run; plan = null; if (run.parked) Sound.parked(); caption(run.parked ? t('Parked.') : t('No safe space.'), run.parked ? t('Nothing touched.') : t('So it stopped. Better than scratching someone.')); show('auto'); ended = true; const k = id; setTimeout(() => { if (k !== id) return; ended = false; if (phase === 'auto') end(); }, 2200);
}
function myTurn() { me = { ...lot.start }; snap = true; id++; mapBytes.fill(0); mapTexture.needsUpdate = true; computer(); auto(); caption(t('My turn.'), t('Same street. My code has never seen it.')); }
let ended = false;
function end() {
  known.visible = false; target = null; dots = []; const drive = drove ? t`\nDrove there in ${plural(round(drove), 'second')}, ${plural(near, 'near miss')}, ${plural(bumped, 'bump')}` : '', line = r => r.parked ? t`Parked in ${plural(round(r.time), 'second')}\n${plural(r.bumps, 'bump')}, ${round(r.angle)}° crooked` : null;
  $('you').textContent = you ? (line(you) || (you.late ? t`Time ran out after ${plural(round(you.time), 'second')}\n${plural(you.bumps, 'bump')}` : t`Gave up after ${plural(round(you.time), 'second')}\n${plural(you.bumps, 'bump')}`)) + drive : t('Did not even try'); $('code').textContent = line(code) || t('Found no safe space, so it stopped'); $('again').textContent = job ? t('Missions') : you ? t`Next: ${PLACES[(place_ + 1) % PLACES.length].name}` : t('Now let me try'); $('share').textContent = t('Share'); snap = true; show('end');
}
function again() { if (job) return missions(); if (you) { round_++; travel((place_ + 1) % PLACES.length); } build(); phase = 'end'; road(); }
/* ---------- missions ---------- */
let store = {}; try { store = localStorage; } catch { /* private window */ }
function missions() {
  $('list').replaceChildren(...Jobs.MISSIONS.map((m, i) => { const b = document.createElement('button'), best = Jobs.best(store, i); [['b', t(m.name)], ['span', t(m.rule)], ['i', best === null ? '' : t`Done in ${best} s`]].forEach(([tag, x]) => { const e = document.createElement(tag); e.textContent = x; b.append(e); }); b.onclick = () => { $('jobs').close(); mission(i); }; return b; })); $('jobs').showModal();
}
function mission(i) {
  Sound.wake(); if (phase === 'title') Sound.ignition(); endRace(); job = Jobs.MISSIONS[i]; if (job.place !== place_) travel(job.place); build(); reset(); boost = 0.5; me = rear(main.at(job.from, -1.65)); here = job.from; fill(); snap = true; $('gap').textContent = t(job.rule); show('road'); shout(t(job.name), 1800); phone(t(job.call)); told = 1;
}
function over(won) { // the mission is decided
  const i = Jobs.MISSIONS.indexOf(job), time = round(trip + clock), next = (i + 1) % Jobs.MISSIONS.length, was = Jobs.best(store, i); held.clear(); boosting = false; if (rival?.told) rival.back = true; else rival = null; target = null; $('gap').textContent = $('count').textContent = ''; $('shout').classList.remove('on'); $('phone').classList.remove('on');
  $('verdict').textContent = won ? `${t(job.won)}!` : taken || left > 0 || job.time ? t(job.lost) : t("Time's up"); const b = won ? Jobs.best(store, i, time) : was;
  $('score').textContent = won ? `${job.time ? t`${plural(job.time - time, 'second')} to spare.` : t`Done in ${plural(time, 'second')}.`}${was === null ? '' : b < was ? t('\nYour best so far.') : t`\nYour best: ${b} s`}` : taken || left > 0 || job.time ? t(job.tip) : t('You ran out of time.');
  $('onward').textContent = won ? t`Next: ${t(Jobs.MISSIONS[next].name)}` : t('Try again'); $('onward').onclick = () => mission(won ? next : i); $('mine2').hidden = !won; show('over'); setTimeout(() => $('onward').focus({ preventScroll: true }), 50);
}
function quit() { endRace(); job = null; build(); title(); snap = true; } // back to the start
async function share() {
  const where = inPlace(PLACES[place_].name), mine = !you ? t`I let her code park in ${where}.` : you.parked ? t`I parked in ${where} in ${plural(round(you.time), 'second')} with ${plural(you.bumps, 'bump')}.` : t`I gave up parking in ${where} after ${plural(you.bumps, 'bump')}.`, text = t`${mine} Her code: ${code.parked ? `${plural(round(code.time), 'second')}, ${plural(code.bumps, 'bump')}` : t('stopped safely')}.`, url = location.protocol === 'https:' && !location.hostname.includes('claude') ? location.href : 'https://github.com/zelihaguven/ihateparking', say = x => { $('share').textContent = x; };
  try { await navigator.share({ text, url }); } catch (e) { if (e.name !== 'AbortError') navigator.clipboard?.writeText(`${text} ${url}`).then(() => say(t('Copied')), () => say(t('Could not copy'))); }
}

/* ---------- the race ---------- */
const SEAT = [['#fff1c9', 'hatch'], ['#a97bff', 'sedan'], ['#6ff5e4', 'van'], ['#4c93ff', 'hatch']], ORDER = [2, 3, 0, 1], world2 = () => ({ main, cut, traffic, parked, finish: S_FINISH });
const cars4 = SEAT.map(([colour, kind]) => { const g = makeCar(colour, { kind, lit: true }), t = tag(colour), glow = ground(new T.MeshBasicMaterial({ map: softDot, color: colour, transparent: true, opacity: 0.35, depthWrite: false, blending: T.AdditiveBlending }), 8, 5, 0.15); g.add(t, glow); g.name4 = t; t.colour = colour; g.visible = false; scene.add(g); return g; });
let myName = ''; try { myName = Net.nameOf(localStorage.name); } catch { /* private window */ }
let then = null; const ask = f => { then = f; $('name').value = myName; $('who').showModal(); $('name').select(); }, named = f => myName ? f() : ask(f); // asked once, then remembered in this browser
$('who').querySelector('form').onsubmit = () => { myName = Net.nameOf($('name').value).trim(); try { localStorage.name = myName; } catch { /* private window */ } $('mine').textContent = myName || t('Friend'); document.fonts.load('40px Anton', myName).catch(() => {}); then(); };
const begin = () => { if (invited) { const r = invited; named(() => { invited = null; joinRoom(r, resume?.room === r ? resume : null, true); resume = null; }); } else road(); };
function endRace() { if (race) try { sessionStorage.removeItem('racing'); } catch { /* private window */ } race?.lobby?.quit(); race = null; line.visible = false; cars4.forEach(g => { g.visible = false; }); $('count').textContent = $('gap').textContent = $('duel').textContent = ''; }
async function enterRace(room = null, { old = null, back = null, guest = !!race?.guest && race.room === room } = {}) {
  const were = race?.room && race.room === room && phase === 'result' ? race.others.filter(o => o.id) : [], left_ = were.length && were.every(o => o.left || performance.now() - o.heard > 4000) ? were[0].name : '';
  Sound.wake(); if (phase === 'title') Sound.ignition(); endRace(); if (phase === 'end' || job) { job = null; build(); } reset(); boost = 0.5; here = S_AGAIN + 12; const r = race = { room, lobby: null, others: [], mine: { seat: 2, me: true, name: myName || 'You', on: 'main', s: here, d: -1.65, v: 0, done: 0 }, ids: [], startAt: null, count: 9, place: 0, said: -9, sent: 0, over: 0, resting: back ? performance.now() + 9000 : 0, tick: 0, left_, guest, back, since: performance.now() };
  line.visible = true; seat([]); fill(); traffic.forEach(c => { if (c.dir > 0 && c.s < here + 70) c.s = -99; }); snap = true; show('grid'); $('waiting').textContent = t('Looking for other drivers'); $('invitation').textContent = room ?? ''; $('mine').textContent = myName || t('Friend'); $('gap').textContent = ''; $('send').textContent = t('Send link'); $('typed').value = '';
  let online = await Net.connect(); while (room && !online && race === r && !r.startAt) { r.cut = true; await new Promise(f => setTimeout(f, 1000)); online = race === r && !r.startAt && await Net.connect(); } if (race !== r || r.startAt) return; if (!online) { r.offline = true; r.startAt = performance.now() + 4000; return; }
  r.lobby = Net.enter({ road: place_, room, wait: Race.WAIT, seats: Race.SEATS, name: () => myName, changed: () => {}, state: (o, at) => news(r, o, at), old, own: !guest, back: !!back, elsewhere: c => { if (race === r) joinRoom(c); },
    gone: i => { const o = r.others.find(q => q.id === i); if (o && r.room && phase !== 'grid') { o.gone = o.left = true; o.quit = performance.now(); if (!o.done && phase === 'road') shout(t`${o.name} left the race`, 1800); } } });
}
document.addEventListener('visibilitychange', () => { const r = race; if (document.hidden && r?.lobby && phase === 'road') r.lobby.tell({ l: r.lead, r: Race.news({ ...r.mine, v: 0 }), z: 2 }); }); // looking at another app: my car stands, and the others know
/* who sits where: people first, in the order everybody agrees on, then my drivers */
function seat(ids) {
  const all = ids.length ? ids : [null], mineAt = max(0, all.indexOf(Net.me)), from = S_AGAIN + 12; race.ids = all; race.mine.seat = ORDER[mineAt]; Object.assign(race.mine, Race.slot(race.mine.seat, from)); let crew = 0;
  race.others = ORDER.map((n, i) => i === mineAt ? null : Object.assign(Race.racer(n, from, i < all.length ? { name: race.room ? race.lobby?.name(all[i]).trim() || t('Friend') : t`Player ${i + 1}`, id: all[i], heard: performance.now() } : { ...Race.CREW[crew % 3], name: t(Race.CREW[crew++ % 3].name) }), { g: cars4[n] })).filter(Boolean);
  cars4.forEach((g, n) => { g.visible = n !== race.mine.seat; }); race.others.forEach(o => o.g.name4.write(o.name)); const q = main.at(race.mine.s, race.mine.d); me = rear(q); here = main.find(me).s; speed = 0; snap = true;
}
const num = (v, a, b) => typeof v === 'number' && v >= a && v <= b;
const read = v => Array.isArray(v) && num(v[1], 0, main.length + cut.length) && num(v[2], -12, 12) && num(v[3], -45, 45) && num(v[4], -3.2, 3.2) && num(v[5], 0, 900) ? { on: v[0] ? 'cut' : 'main', s: v[1], d: v[2], v: v[3], yaw: v[4], done: v[5] } : null;
function news(r, o, at) { // from another player: its own car, and my drivers if it looks after them
  if (race !== r) return; const n = read(o.r), W2 = world2(), now = performance.now(); if (!n) return; if (num(o.l, -100, 100)) at += o.l; // the car is worked out a moment ahead of the picture
  let p = r.others.find(q => q.id === o.i || q.was === o.i);
  if (!p && r.room && phase !== 'grid') { const name = r.lobby.name(o.i).trim() || t('Friend'); p = r.others.find(q => q.id && !q.done && q.name === name && now - q.heard > 800) ?? r.others.find(q => !q.id && !q.was); if (p) { Object.assign(p, { name, news: null, off: null, done: 0 }); p.g.name4.write(p.name); } } // the friend has loaded the page again, or was not here for a moment when the list was closed
  if (!p) return; if (p.gone || now - p.heard > 1000) p.fresh = now; if (p.gone) { p.gone = p.left = false; } p.id = o.i; p.was = null; p.heard = now; p.resting = !!o.z; p.away = o.z === 2; Race.hear(p, { ...n, at }, now, W2); if (n.done) p.done = n.done; const called = r.room && r.lobby.name(o.i).trim(); if (called && called !== p.name) { p.name = called; p.g.name4.write(called); }
  if (Array.isArray(o.b) && o.b[0] === Net.me && num(o.b[1], 0, 8) && now - (r.hit ?? -999) > 400 && phase === 'road') { r.hit = now; speed = min(TURBO, speed + o.b[1]); Sound.crash(1); if (!calm) shake = 0.3; } // run into from behind
  if (o.i === keeper(r) && Array.isArray(o.n)) for (const [k, ...v] of o.n.filter(Array.isArray).slice(0, 3)) { const q = r.others.find(x => !x.id && x.seat === k), m = read(v); if (q && m) { Race.hear(q, { ...m, at }, now, W2); if (m.done && !q.done) q.done = m.done; } }
}
const keeper = r => [...r.resting > performance.now() ? [] : [Net.me], ...r.others.filter(o => o.id && !o.resting && performance.now() - o.heard < 3000).map(o => o.id)].sort()[0] ?? Net.me; // who has just come back does not know where my drivers are
function stepRace(dt, now = performance.now()) {
  const r = race, W2 = world2(), mine = r.mine; if (r.stepped && now - r.stepped > 1500) r.resting = now + 2000; r.stepped = now; if (phase === 'grid') {
    const left = r.lobby ? r.lobby.left() : r.startAt && r.startAt - now, ids = r.lobby?.list() ?? [], who = ids.map(i => i + r.lobby.name(i)).join(); if (r.lobby && who !== r.who && ids.includes(Net.me)) { r.who = who; document.fonts.load('40px Anton', who).then(() => { if (race === r && phase === 'grid') r.others.forEach(o => { o.g.name4.write(''); o.g.name4.write(o.name); }); }, () => {}); seat(ids); }
    const sec = left === null ? null : Math.ceil(left / 1000), others = ids.length - 1; $('waiting').textContent = left === null ? (!r.room ? t('Looking for other drivers') : r.lobby ? (r.left_ && !r.lobby.met ? t`${r.left_} has gone. Send the link again` : r.lobby.busy ? t('They are racing now. You are in the next one') : r.lobby.asleep || r.link && !r.lobby.met && now - r.since > 7000 ? t('Your friend is in another app. The race waits') : r.guest && !r.lobby.met && now - r.since > 7000 ? t('Nobody is here yet. Is the code right?') : t('Waiting for your friend')) : r.cut ? t('Could not connect. Trying again') : t('Connecting')) : sec > 3 ? `${r.lobby?.full ? t('That race is full\n') : others < 1 ? '' : r.room ? (others > 1 ? t`${r.others.filter(o => o.id).map(o => o.name === t('Friend') ? t('Your friend') : o.name).join(t(' and '))} are here\n` : t`${r.others.filter(o => o.id).map(o => o.name === t('Friend') ? t('Your friend') : o.name).join(t(' and '))} is here\n`) : t`${plural(others, 'driver')} joined\n`}${t`Racing in ${sec}`}` : ''; const wait = !!r.room && left === null; if ($('room').hidden === wait) { $('room').hidden = !wait; $('typed').blur(); }
    if (sec !== null && sec <= Race.COUNT && sec !== r.count && sec > 0) { r.count = sec; shout(String(sec), 900); Sound.message(); }
    if (left !== null && left <= 0) { show('road'); if (r.back) { take(r.back.on === 'cut' ? cut : main); me = rear(route.at(r.back.s, r.back.d)); here = r.back.s; snap = true; r.resting = now + 2000; r.began0 = now; } else shout(t('GO!'), 900); Sound.horn({ far: 0.1 }); trip = 0; r.began = r.lobby?.began ?? now; r.others.forEach(o => { o.heard = now; if (r.back) o.fresh = now + 1000; }); }
  } else {
    if (!mine.done && r.others.some(o => o.id)) { if (r.back) r.began = r.lobby?.began ?? r.began; trip = (now - r.began) / 1000; } // the same clock for everybody, also for who looks at another app
    const c = Stack.footprintCentre(me), f = route.find({ x: c[0], y: c[1] }, here); Object.assign(mine, { on: route === cut ? 'cut' : 'main', s: f.s, d: f.d, v: speed, yaw: wrap(me.yaw - f.yaw) }); const all = [mine, ...r.others], keep = keeper(r) === Net.me, people = all.filter(o => (o.me || o.id) && !o.done && !o.gone), front = people.length ? people.reduce((a, o) => a + Race.progress(o, W2), 0) / people.length : null;
    for (const o of r.others) {
      if (o.id && !o.done && now - o.heard > 3000 && !o.gone) { if (r.room) o.gone = true; else Object.assign(o, Race.CREW[0], { name: o.name, was: o.id, id: null, news: null, turbo: 0.5 }); } // a friend's car waits for its driver; a stranger's is taken over by one of mine
      if (o.id || !keep) { if (o.news) Race.follow(o, now, W2); else if (!o.id) Race.drive(o, dt, W2, all); } else { o.news = null; Race.drive(o, dt, W2, all, front === null ? 0 : front - Race.progress(o, W2)); if (!o.done && o.on === 'main' && o.s >= S_FINISH) o.done = round(trip * 100) / 100; }
    }
    if (!mine.done && mine.on === 'main' && mine.s >= S_FINISH) { mine.done = round((trip + done - seenAt - max(0, mine.s - S_FINISH) / max(3, speed)) * 100) / 100; r.over = now; } // the moment on the line, not the picture after it
    const table = Race.order(all, W2), place = table.indexOf(mine) + 1; duel(r, table, W2); if (!mine.done && r.place && place !== r.place && r.moved && now - r.moved > 500 && now - r.said > 1600) { const o = table[place < r.place ? place : place - 2]; r.said = now; if (o && trip > 3 && sure(o)) shout(place < r.place ? t`Past ${o.name}` : t`${o.name} got past`, 1100); } if (place === r.place || !r.place || mine.done || now - (r.moved ||= now) > 500) { r.place = place; r.moved = 0; } $('count').textContent = mine.done || trip < 1.5 || r.back && now - r.began0 < 2500 ? '' : t(Race.NTH[r.place - 1]); // side by side the number would flicker
    if (r.lobby && (now - r.sent > 100 || now - r.sent > 30 && abs(speed - r.told) > 3)) { r.sent = now; r.told = speed; // a bump is told at once
      if (r.room && r.tick % 5 === 0) try { if (mine.done) sessionStorage.removeItem('racing'); else sessionStorage.racing = JSON.stringify({ room: r.room, guest: r.guest, on: mine.on, s: mine.s, d: mine.d, at: Date.now() }); } catch { /* private window */ } const b = r.push; r.push = undefined; r.lobby.tell({ b, c: mine.done ? undefined : +((performance.now() - r.began) / 1000).toFixed(3), l: r.lead = round((done - seenAt) * 1000 + now - performance.now()), r: Race.news(mine), z: r.resting > now ? 1 : undefined, m: r.room && r.tick++ % 4 === 0 ? myName || undefined : undefined, n: keep ? r.others.filter(o => !o.id).map(o => [o.seat, ...Race.news(o)]) : undefined }); }
    const all_ = r.others.every(o => !o.id || o.done || o.gone || o.news?.at > r.over + 60), open = r.others.some(o => o.id && r.room && o.gone && !o.left && !o.done && now - o.heard < 20000); // a friend who was faster may not have told us yet
    if (mine.done && !all_) held.clear(); else if (mine.done) { if (phase === 'road') { shout(open ? t('Finished!') : place === 1 ? t('YOU WON!') : t`${t(Race.NTH[place - 1])}!`, 1500); show('result'); setTimeout(() => $('rematch').focus({ preventScroll: true }), 50); $('shout').classList.remove('on'); } held.clear(); if (S_FINISH + 52 - mine.s < speed * speed / 28 + 2) held.add('brake'); board(table, place, open); }
  }
  r.others.forEach(o => { o.g.visible = !(o.left && !o.done); o.q = Race.pose(o, W2, dt); o.p = r.room && o.id && phase === 'road' ? apart(o, o.q, dt) : o.q; put(o.g, o.p.x, o.p.y, o.p.yaw); const n = o.g.name4, person = !!(r.room && o.id), k = person ? max(1, Math.hypot(o.p.x - me.x, o.p.y - me.y) / 20 * clamp(720 / H, 1, 2)) : 1; n.visible = phase !== 'result' && $('room').hidden && cos(me.yaw) * (o.p.x - me.x) + sin(me.yaw) * (o.p.y - me.y) > -1 && Math.hypot(o.p.x - eye.position.x, o.p.y + eye.position.z) > 7; // no name in front of the camera
    n.scale.set(4.4 * k, 1.1 * k, 1); n.position.y = 2.2 + 0.5 * k; n.material.depthTest = n.material.fog = !person; n.renderOrder = person ? 9 : 0; }); // a friend's name can be read from far away and through houses
  mark(r);
}
/* a friend who is behind me or outside the picture: a small arrow with the name on that side */
const aimed = new T.Vector3();
function mark(r) {
  const e = $('mark'), o = phase === 'road' && r.room ? r.others.filter(o => o.id && !o.left && o.p).sort((a, b) => Math.hypot(a.p.x - me.x, a.p.y - me.y) - Math.hypot(b.p.x - me.x, b.p.y - me.y))[0] : null; let on = false;
  if (o) { aimed.copy(o.g.position).applyMatrix4(eye.matrixWorldInverse); const side = aimed.x, behind = aimed.z > -3; if (!behind) aimed.applyMatrix4(eye.projectionMatrix); on = behind || abs(aimed.x) > 0.92;
    if (on) { const at = behind ? 'v' : side < 0 ? '<' : '>', key = o.name + at; if (r.marked !== key) { r.marked = key; e.textContent = at === 'v' ? `▼ ${o.name}` : at === '<' ? `◀ ${o.name}` : `${o.name} ▶`; e.style.color = o.g.name4.colour; e.dataset.at = at; } e.style.left = behind ? `${clamp(50 + side * 3, W > H ? max(36, 28500 / W) : 36, 64)}%` : ''; e.style.top = behind ? '' : `${clamp(50 - aimed.y * 50, 35, W > H ? 46 : 58)}%`; } }
  if (on) o.g.name4.visible = false; // the name once, not twice
  if (r.markOn !== on) { r.markOn = on; e.classList.toggle('on', on); }
}
/* a friend's car is where the friend is, but never inside my own: it is drawn beside it */
function apart(o, p, dt) { // measured from my car in the picture (seen), which moves more smoothly than the one that is driven (me)
  const m = Stack.footprintCentre(seen), dx = p.x - m[0], dy = p.y - m[1], u = cos(seen.yaw), w = sin(seen.yaw), a = dx * u + dy * w, b = dy * u - dx * w, high = 1.8 + 1.2 * abs(sin(p.yaw - seen.yaw)), now = performance.now(); let k = o.aside; if (k && now - k.t > 500) k = o.aside = null;
  if (!k && abs(a) < 4.35 && abs(b) < high) k = o.aside = high - abs(b) < 4.35 - abs(a) ? { along: false, side: sign(b) || 1 } : { along: true, side: sign(a) || 1 }; // the side it came from, until the cars have been apart for a while: the news of the bump is still on its way
  let need = k && abs(b) < high && (k.along ? a * k.side : abs(a)) < 4.35 ? (k.along ? 4.35 - a * k.side : high - b * k.side) : 0; if (need > 5.5) { o.aside = null; need = 0; } if (need > 0) k.t = now; const to = need > 0 ? { x: need * k.side * (k.along ? u : -w), y: need * k.side * (k.along ? w : u) } : { x: 0, y: 0 };
  const is = o.push ?? { x: 0, y: 0 }, ex = to.x - is.x, ey = to.y - is.y, far = Math.hypot(ex, ey), step = min(12 * dt, 1, (need > 0 ? 12 : 4) * dt / max(far, 1e-6)); o.push = { x: is.x + ex * step, y: is.y + ey * step }; return { ...p, x: p.x + o.push.x, y: p.y + o.push.y }; // and back again without a jump
}
const sure = o => !o.id || performance.now() - o.heard < 1000 && performance.now() - (o.fresh ?? -1e9) > 1500; // no news about who passed whom from a friend we have just lost or found again
/* the friend: how far away, and a word every time one of us gets past the other */
function duel(r, table, W2) {
  const mine = r.mine, friends = r.room ? r.others.filter(o => o.id && (!o.left || o.done)) : [], at = Race.progress(mine, W2), gap = o => o.on === mine.on ? o.s - mine.s : Race.progress(o, W2) - at;
  if (!mine.done && trip > 3) for (const o of friends) { if (!sure(o)) { o.ahead = 0; continue; } const g = gap(o), ahead = g > 2.5 ? 1 : g < -2.5 ? -1 : o.ahead; if (o.ahead && ahead !== o.ahead && !o.done) { r.said = performance.now(); shout(ahead < 0 ? t`You passed ${o.name}!` : t`${o.name} passed you!`, 1500); } o.ahead = ahead; }
  const near = friends.filter(o => !o.done && !o.left).sort((a, b) => abs(gap(a)) - abs(gap(b)))[0], m = near ? round(abs(gap(near))) : 0; $('gap').textContent = mine.done || !near ? '' : r.lobby && Net.silent() > 2000 ? t('Connection lost. Trying again') : near.away ? t`${near.name} is in another app` : near.gone ? t`Lost ${near.name} for a moment` : m < 3 ? t`Side by side with ${near.name}` : near.on === 'cut' && mine.on === 'main' ? (gap(near) > 0 ? t`${near.name} is ${m} m ahead on the short cut` : t`${near.name} is ${m} m behind on the short cut`) : gap(near) > 0 ? t`${near.name} is ${m} m ahead` : t`${near.name} is ${m} m behind`;
  if (mine.done) $('duel').textContent = friends.map(o => { if (o.gone && !o.left && !o.done && performance.now() - o.heard < 20000) return o.away ? t`${o.name} is in another app. The result is not final` : t`No news from ${o.name}. The result is not final`; const d = abs(o.done.toFixed(1) - mine.done.toFixed(1)), by = d > 0.05 ? d.toFixed(1) : max(0.01, abs(o.done - mine.done)).toFixed(2); // the same as in the table
    return table.indexOf(o) > table.indexOf(mine) ? (o.done ? t`You beat ${o.name} by ${by} s` : t`You beat ${o.name}`) : t`${o.name} beat you by ${by} s`; }).concat(r.lobby?.again ? r.others.some(o => o.id === r.lobby.again) ? t`${r.lobby.name(r.lobby.again).trim() || t('Your friend')} wants to race again` : t`${r.lobby.name(r.lobby.again).trim() || t('Your friend')} waits for the next race` : r.others.filter(o => o.left && performance.now() - o.quit > 2500).map(o => o.done ? t`${o.name} has gone` : t`${o.name} left the race`)).join('\n');
}
function board(table, place, open) { // open: a friend was lost before the line, nobody knows yet who won
  const key = open + table.map(o => o.name + (o.done ? o.done.toFixed(1) : o.left ? '-' : o.gone ? o.away ? '!' : '?' : '')).join(); if (key === race.key) return; race.key = key; $('place').textContent = open ? t('Finished!') : place === 1 ? t('You won!') : t(Race.NTH[place - 1]);
  $('table').replaceChildren(...table.map((o, i) => { const li = document.createElement('li'), cells = [['b', open ? '?' : t(Race.NTH[i])], ['span', o.name], ['span', o.done ? t`${o.done.toFixed(1)} s` : o.left ? t('left the race') : o.away && o.gone ? t('in another app') : o.gone ? t('no connection') : t('still driving')]].map(([tag, x]) => { const e = document.createElement(tag); e.textContent = x; return e; }); if (o.me) li.className = 'me'; li.append(...cells); return li; }));
}
let rubbed = 0;
function rub(q) { // two racers side by side push each other, nobody is thrown off the road
  for (const o of race.others) {
    if (!o.q || o.left || !overlap(q, rear(o.q))) continue;
    const [x, y] = Stack.footprintCentre(q), dx = o.q.x - x, dy = o.q.y - y, along = cos(q.yaw) * dx + sin(q.yaw) * dy, beside = -sin(q.yaw) * dx + cos(q.yaw) * dy, side = sign(beside) || 1, out = clamp((1.9 - abs(beside)) * 0.5, 0.1, 0.45); lane = null; // the deeper, the harder
    if (trip - rubbed > 0.6 || trip < rubbed) { rubbed = trip; Sound.crash(1); if (!calm) shake = 0.3; if (o.id && along > 2.6 && speed > o.v) race.push = [o.id, +min(8, (speed - o.v) * 0.5).toFixed(1)]; }
    if (!o.id) { o.think = 0.3; o.lane = o.d + side * 1.6; }
    let back = 0; if (along > 2.6) { if (speed > o.v) speed = max(0, o.v - 0.5); back = min(0.3, max(0, 4.4 - along) * 0.3); } else if (along < -2.6) { if (!o.id) o.v = min(o.v, max(0, speed - 0.5)); }
    const into = wrap(q.yaw - o.q.yaw), yaw = abs(into) < 0.8 && into * side > 0 ? q.yaw - into * 0.4 : q.yaw; // the wheels do not win against a car
    q = { yaw, x: q.x + sin(q.yaw) * side * out - cos(q.yaw) * back, y: q.y - cos(q.yaw) * side * out - sin(q.yaw) * back };
  }
  return q;
}
async function sendLink() {
  const here2 = /^https?:$/.test(location.protocol) && !location.hostname.includes('claude') ? location.href.split('#')[0] : 'https://ihateparking.dumpzgo.com/', url = `${here2}#race-${race.room}`;
  try { if (navigator.share) await navigator.share({ text: t('Race me to a parking space.'), url }); else { await navigator.clipboard.writeText(url); $('send').textContent = t('Link copied'); } } catch (e) { if (e.name !== 'AbortError') prompt(t('Send this link to your friend'), url); }
}
function joinRoom(code, back = null, link = false) { // a friend's room: by link or by code
  const k = Net.roadOf(code), old = race?.room && !race.guest && race.room !== code && phase === 'grid' ? race.room : null; if (k !== place_) { endRace(); travel(k); title(); } enterRace(code, { old, back, guest: back ? back.guest : true }); race.link = link; }

/* ---------- talking to the car's computer ---------- */
function scan() { scanning = true; post({ type: 'scan', id, pose: me, t: clock + codeClock, auto: phase === 'auto' }); }
function decide(extra) { waiting = true; tracker = null; post({ type: 'decide', id, pose: me, t: clock + codeClock, ...extra }); }
const SAYS = { explore: t('Looking for a space it can trust.'), stage: t('Found one. Pulling up alongside.'), inspect: t('Checking that gap.'), park: t('Found a safe space. Parking.') };
function hear(m) {
  if (m.id !== id) return; if (m.map) { for (let k = 0; k < m.map.length; k++) { const s = m.map[k], i = k * 4; mapBytes[i] = 111; mapBytes[i + 1] = s === 2 ? 245 : 200; mapBytes[i + 2] = s === 2 ? 228 : 255; mapBytes[i + 3] = s === 2 ? 235 : s === 1 ? 26 : 0; } mapTexture.needsUpdate = true; known.position.set(m.x0 + N * RES / 2, 0.17, -(m.y0 + N * RES / 2)); }
  if (m.type === 'scan') { scanning = false; dots = m.dots; if (phase === 'auto' && !waiting && tracker && !m.clear) decide(); return; }
  if (phase !== 'auto') return; waiting = false; plan = m.plan; target = m.target; leg = 0; if (SAYS[m.mode] && codeClock > 1) $('capsmall').textContent = SAYS[m.mode]; if (plan) { tracker = new Stack.Tracker(plan); tracker.mode = m.mode; } else finish();
}

/* ---------- one step of 0.05 s ---------- */
const OUCH = { car: [t("They'll leave a note"), t('That was parked'), t('Nobody saw that')], taxi: [t('That was a taxi'), t('Oh no, a taxi'), t('He has a union')], kerb: [t('That is a kerb')], pillar: [t('Hello, bollard')], traffic: [t('That one was moving'), t("He's getting out"), t('Istanbul says hi')], rail: [t('The road is that way'), t('Not a boat')], wall: [t('Somebody lives there'), t('It said narrow')] };
function bump(kind, hard = 1) { if (clock + trip - lastHit < 1.1) return; combo = 0; boosting = false; lastHit = clock + trip; bumps++; Sound.crash(hard); if (!calm) { shake = min(1, 0.45 + hard * 0.1); hold = 0.05; } shout(OUCH[kind][bumps % OUCH[kind].length]); const p = Stack.footprintCentre(me); sparks.forEach(s => { s.visible = true; s.life = 0.5; s.position.set(p[0] + cos(me.yaw) * sign(speed || 1) * 2, up(p[0], p[1]) + 0.8, -p[1] - sin(me.yaw) * -sign(speed || 1) * -2); s.v.set(Math.random() * 8 - 4, 2 + Math.random() * 4, Math.random() * 8 - 4); }); }
const kind = j => !j.bay?.occupied && j.overlap > 0.65 && j.angle < 22; // the same rule for the player and for my code
/* makas: slipping past a car with less than a metre to spare. Every one buys turbo and a second for parking. */
function weave(q) {
  const [x, y] = Stack.footprintCentre(q), c = cos(q.yaw), s = sin(q.yaw);
  for (const o of route === cut ? [...parked, ...traffic] : traffic) {
    if (o.s < -50 || !o.p) continue; const dx = o.p.x - x, dy = o.p.y - y, along = c * dx + s * dy, gap = abs(-s * dx + c * dy) - VEHICLE.width;
    if (along > 3) o.near = 1; else if (along < 0 && o.near === 1) { // level with it now
      o.near = 0; if (gap > 1.05 || along < -6 || speed < 9 || speed - (o.v || 0) * o.dir < 3.5) continue;
      near++; combo++; bestCombo = max(bestCombo, combo); lastNear = trip; boost = min(1, boost + (o.dir < 0 || o.parked ? 0.3 : 0.2)); Sound.pass(sign(s * dx - c * dy) || 1, speed - (o.v || 0) * o.dir); shout(combo > 1 ? t`Near miss x${combo}` : near > 1 ? t('Near miss!') : t('Near miss! +turbo'), 900);
    }
  }
}
/* touching another car: it gets a push, and the player slides round it. Nothing goes through anything and nobody gets stuck */
function beside(q, c) {
  const f = route.find(q, here), at = c.d + (c.off || 0), same = c.dir > 0, ahead = cos(q.yaw) * (c.p.x - q.x) + sin(q.yaw) * (c.p.y - q.y) > 0;
  let way = c.hurt ? c.way : 0; if (!way) { // the first touch, also of a car that a rival has just hit: which side is free?
    const wide = route.half(f.s) - 1, fits = [1, -1].filter(i => abs(at + i * 2.15) <= wide), clear = fits.filter(i => !traffic.some(o => o !== c && abs(o.s - c.s) < 9 && abs(o.d + (o.off || 0) - at - i * 2.15) < 1.9)), near = l => l.sort((i, j) => abs(at + i * 2.15 - f.d) - abs(at + j * 2.15 - f.d))[0];
    way = (abs(f.d - at) > 1.2 ? sign(f.d - at) : near(clear) ?? near(fits)) ?? (sign(f.d - at) || 1);
  }
  if (!c.hurt) {
    const was = speed; lastHit = min(lastHit, clock + trip - 1.2); bump(c.parked ? 'car' : 'traffic', abs(speed) / 4); if (c.taxi || Math.random() < 0.4) Sound.horn({ far: 0, pan: way * 0.5, after: 0.35 });
    Race.knock(c, -way); if (same && ahead) { c.v = max(c.v, min(was, c.v + 6)); c.halt = 0; } speed *= c.dir < 0 ? 0.25 : 0.5;
  }
  c.way = way; c.hurt = max(c.hurt, 0.3); if (ahead) speed = min(speed, max(3, same ? c.v : 0)); const to = clamp(at + way * 2.15 - f.d, -0.25, 0.25); lane = at + way * 2.15; return { ...q, x: q.x - sin(f.yaw) * to, y: q.y + cos(f.yaw) * to };
}
/* ---------- horn and lights ---------- */
let honked = -9, blinked = -9;
function ahead() { // the car in front in the same lane
  if (phase !== 'road' || route !== main) return; const f = main.find(me, here); return traffic.filter(c => c.dir > 0 && c.s > f.s + 3 && c.s < f.s + 48 && abs(c.d + (c.off || 0) - f.d) < 2).sort((a, b) => a.s - b.s)[0];
}
const driving = () => phase === 'road' || phase === 'park';
function honk() { // whoever is in front hurries up, and some answer
  const now = performance.now() / 1000; if (!driving() || now - honked < 0.4) return; honked = now; Sound.play('horn2', { vol: 0.75 }); const c = ahead(); if (c) c.hurry = 3; if (Math.random() < (c?.taxi ? 0.9 : 0.3)) Sound.horn({ far: c ? 0.2 : 0.5, after: 0.5 }); }
function blink() { // selektör: two flashes, and the car in front moves over
  const now = performance.now() / 1000; if (!driving() || now - blinked < 0.7) return; blinked = now; const c = ahead(); if (c && !Race.moveOver(c, [...traffic, ...(race?.others.filter(o => o.on === 'main') ?? [])])) c.hurry = 2; }
function stepHuman() {
  if (job && (phase === 'road' || phase === 'park') && Jobs.failed(job, { trip, clock, bumps, left, taken })) return over(false);
  if (phase === 'over') held.add('brake');
  const parking = phase === 'park', ahead = S_STREET + 6 - main.beside(here); if (parking || boost <= 0 || !held.has('turbo')) boosting = false; else if (boost > 0.3) boosting = true;
  const top = parking ? 3.6 : min(boosting ? TURBO : FAST, Math.sqrt(144 + 16 * max(0, ahead))), go = clamp((held.has('up') || boosting) - held.has('down') + (stick ? stick.y : 0), -1, 1), turn = clamp(held.has('left') - held.has('right') - (stick ? stick.x : 0), -1, 1), hill = parking ? 0 : route.slope(here), fast = top * (go > 0 ? go : 1) * (1 - 2 * hill); // slower up a hill, faster down
  if (abs(speed) > 2) speed -= 9 * hill * DT;
  if (held.has('brake') || (go && speed * go < 0)) speed -= sign(speed) * min(abs(speed), (parking ? 11 : 16) * (lot.rain ? 0.55 : 1) * DT); else if (go && speed <= fast) speed = min(fast, speed + go * (parking ? 2.4 : boosting ? 11 : speed < 14 ? 7 : 4) * DT); else speed -= sign(speed) * min(abs(speed), (parking ? 1.8 : 1.2) * DT);
  if (speed > top) speed = max(top, speed - 14 * DT); speed = max(speed, -2.4);
  if (!parking) { const bend = route.calm(here) * (1 - hill); if (speed > bend) speed = max(bend, speed - 12 * DT); } // it slows down by itself before a sharp bend
  const lock = VEHICLE.maxSteering / (1 + max(0, abs(speed) - 3) * 0.32); let want = turn * lock;
  if (!parking) { // hands off the wheel and the car follows the road; on the wheel it cannot turn across it
    const f = route.find(me, here), off = wrap(me.yaw - f.yaw);
    if (turn) { lane = null; if (abs(off) > 0.5 && off * turn > 0) want = 0; } else if (speed > 0.5) {
      // a bend pulls the car to its outside: somebody has to steer. Scraping along the edge costs speed, not a bump
      const wide = route.half(f.s) - 1.4, k = wrap(route.at(f.s + 6).yaw - route.at(f.s - 6).yaw) / 12, slide = max(0, speed * speed * abs(k) - 3) * 0.45; lane = clamp((lane ?? f.d) - sign(k) * slide * DT, -wide, wide);
      if (slide > 0.6 && abs(lane) > wide - 0.05 && lane * k < 0) { speed = max(min(speed, 7), speed - 16 * DT); if (!steered) { steered = 1; shout(t('Steer!'), 900); } }
      if (route === main && f.s > S_STREET - 45) lane = clamp(lane, ...gate); const L = 5 + speed * 0.6, a = route.at(f.s + L, lane); want = clamp(Math.atan2(2 * VEHICLE.wheelbase * sin(wrap(Math.atan2(a.y - me.y, a.x - me.x) - me.yaw)), L), -lock, lock); }
  }
  const rate = (parking ? 2.3 : 1.8) * (lot.rain && !parking ? 0.75 : 1); steer += clamp(want - steer, -rate * DT, rate * DT); steer = clamp(steer, -lock, lock);
  let q = drive(me, speed, steer, DT);
  if (parking) {
    clock += DT; left -= DT; const hit = world.hit(q); if (hit) { bump(hit.ref.kind); speed = 0; } else if (rival?.at && !rival.back && overlap(q, rival.at) && !overlap(me, rival.at)) { bump('taxi'); speed = 0; } else me = q; stepRival();
    const j = judge(lot, me); target = j.overlap > 0.3 && !j.bay.occupied ? { center: [j.bay.x, j.bay.y], yaw: j.bay.yaw } : null; still = kind(j) && !go && abs(speed) < 0.05 ? still + DT : 0; if (still > (j.angle < 8 || job ? 0.6 : 2) || (left <= 0 && !job && kind(j))) return finish(); // crooked: time to put it right
    if (left <= 0 && !job) { shout(t("Time's up"), 1200); return auto(); }
  } else {
    trip += DT; if (boosting) boost = max(0, boost - DT / 3); if (combo && trip - lastNear > 5) combo = 0;
    let f = route.find(q, here); const o = route === main ? cut : main; if (f.s > route.from - 4 && f.s < route.to + 25) { // two roads here: off the edge of one, onto the other
      const e = o.find(q); if (e.s > o.from - 5 && e.s < o.to + 1 && abs(f.d) > route.half(f.s) - 1 && abs(e.d) < o.half(e.s) - 1) { take(o); f = e; here = e.s; lane = null; if (o === cut && !tookCut) { tookCut = true; shout(t('Short cut!'), 1200); } }
    } else if (route === cut && f.s > cut.to + 25) { take(main); f = main.find(q); here = f.s; }
    const half = route.half(f.s) - 1, first = f.s < 40 ? 8 : 0, close = route === main ? clamp((f.s - S_STREET + 30) / 34, 0, 1) : 0, right = -half + (gate[0] + half) * close, left = half + (gate[1] - half) * close; // the parked cars begin: the road gets narrower
    if (f.d > left || f.d < right || first) { const d = clamp(f.d, right, left), p = route.at(max(f.s, 40), d); if (abs(f.d) > half + 0.02 && abs(speed) > 4 && abs(wrap(q.yaw - f.yaw)) > 0.1 && !(f.d < 0 && route === main && abs(f.s - main.from) < 35)) bump(route === cut ? 'wall' : 'rail', abs(speed) / 4); q = { x: p.x, y: p.y, yaw: q.yaw + wrap(f.yaw - q.yaw) * 0.25 }; speed *= first ? 0.9 : 1 - min(0.1, abs(wrap(q.yaw - f.yaw)) * 0.3); }
    const block = [...traffic, ...(route === cut ? parked : [])].find(c => c.s > -50 && overlap(q, rear(c.p)));
    if (block) q = beside(q, block);
    else weave(q);
    if (race) q = rub(q);
    me = q; here = route.find(me, here).s; const pose = Stack.footprintCentre(me);
    if (!race && !told && route === main && here > S_STREET - 190) { told = 1; const m = MESSAGES[round_ % MESSAGES.length][0]; phone(lot.rain ? t('It is pouring here. Brakes are slow.') : m.call ? m() : m); }
    if (me.x >= 8 && route === main && here > S_JUNCTION && phase === 'road') { for (const turn of [0.3, 0]) if (world.hit(me, 0.1)) me = { ...me, y: clamp(me.y, ...gate), yaw: me.yaw * turn }; arrive(); }
  }
}
function stepCode() {
  const cmd = tracker.command(me); if (!cmd) { if (tracker.mode === 'park') finish(); else decide({ arrived: true }); return; }
  const q = drive(me, cmd.speed * cmd.gear, cmd.steer, DT); steer = cmd.steer; speed = cmd.speed * cmd.gear;
  if (world.hit(q)) { if (++stuck > 3) finish(); else decide(); return; }
  leg += dist(me, q); me = q; codeClock += DT; if (++steps % 4 === 0) { if (tracker.mode === 'explore' && leg >= 6) decide(); scan(); }
}

/* ---------- cameras ---------- */
const at = new T.Vector3(), look = new T.Vector3(), wantAt = new T.Vector3(), wantLook = new T.Vector3(); let fov = 33, snap = true, W = 1, H = 1, blend = 1;
function aim(dt) {
  const [x, y] = Stack.footprintCentre(seen), tall = W / H < 1, side = -y; let f, rate = 3.2;
  scene.fog.far = phase === 'title' ? 900 : 260; if (phase === 'title') { /* a phone on its side: the title above the buttons */ const low = H < 520 && !tall, k = low ? 1.25 : max(1, 1.62 / (W / H)), z = -PLAZA.y + (low ? 9 : 2.4); f = 33; wantLook.set(PLAZA.x, level, z); wantAt.set(PLAZA.x, level + 43 * k, z + 27 * k); }
  else if (onRoad()) { const h = route.find(seen, here).s, q = route.at(h), b = route.at(h + 9), yaw = q.yaw + wrap(b.yaw - q.yaw) * 0.6, v = min(1.4, abs(showSpeed) / FAST); f = (tall ? 62 : 46) + v * 20; rate = trip < 2.2 && !told ? 1.7 : 5 + v * 7; const back = 12 - v * 2.5, high = 5.2 - v * 1.6; { const c = { x: x - cos(yaw) * back, y: -side - sin(yaw) * back }, e = route.find(c, h - back), wide = route.half(e.s) + 0.4, k = abs(e.d) > wide && e.s > 60 ? route.at(e.s, clamp(e.d, -wide, wide)) : c; wantAt.set(k.x, high + max(up(k.x, k.y), up(x, y) - 1), -k.y); } wantLook.set(x + cos(yaw) * 14, (tall ? 2.2 : 3.6) + 0.65 * up(x + cos(yaw) * 14, y + sin(yaw) * 14) + 0.35 * up(x, y), side - sin(yaw) * 14); }
  else { f = tall ? 56 : 42; rate = 2.4; const to = phase === 'park' ? min(...lot.bays.filter(b => !b.occupied).map(b => b.x)) - x : 0, dx = (tall ? 0 : phase === 'auto' ? 1.5 : 2) + clamp((to - 10) * 0.45, 0, 8); // a space far ahead: look that way
    wantAt.set(x - 15 + dx, 25, side * 0.6 + 6); wantLook.set(x + 1.5 + dx, 0, side * 0.6); }
  const a = snap || calm ? 1 : 1 - Math.exp(-rate * dt); at.lerp(wantAt, a); look.lerp(wantLook, a); fov += (f - fov) * a; snap = false;
  eye.position.copy(at); town.sky.position.set(at.x, at.y - 6, at.z); shake *= Math.exp(-9 * dt); if (shake > 0.02) { eye.position.x += sin(performance.now() / 14) * shake * 0.35; eye.position.y += cos(performance.now() / 11) * shake * 0.3; } eye.lookAt(look); if (eye.fov !== fov) { eye.fov = fov; eye.updateProjectionMatrix(); }
}
// the moon's shadow picture moves in whole pixels, or every edge would shimmer
const MOON = new T.Vector3(-14, 34, -12), mz = MOON.clone().normalize(), mx = new T.Vector3(0, 1, 0).cross(mz).normalize(), my = mz.clone().cross(mx), spotted = new T.Vector3(), PIXEL = 68 / 2048;
function place(p) { const [x, y] = Stack.footprintCentre(p); put(body, x, y, p.yaw); const t = spotted.set(x, up(x, y), -y), a = round(t.dot(mx) / PIXEL) * PIXEL, b = round(t.dot(my) / PIXEL) * PIXEL, c = t.dot(mz); moon.target.position.set(0, 0, 0).addScaledVector(mx, a).addScaledVector(my, b).addScaledVector(mz, c); moon.position.copy(moon.target.position).add(MOON); }
/* The car is worked out 20 times a second and drawn 60 times. The picture runs a moment behind and glides
 * between the worked-out places. The code's plan is worked out further ahead, so its thinking does not show as jerks. */
let trail = [], done = 0, seenAt = 0, seen, showSpeed = 0;
function glide(real, running) {
  if (trail.at(-1)?.p !== me) { trail = [{ t: 0, p: me }]; done = seenAt = 0; }
  if (running) {
    const auto = phase === 'auto', lead = auto ? turbo * 0.15 : 0, ease = auto ? clamp((done - seenAt) / (lead * 0.5), 0.15, 1) : 1, to = seenAt + real * (auto ? turbo * ease : 1);
    for (let k = 0; k < 40 && done < to + lead; k++) {
      if (phase === 'road' || phase === 'park' || phase === 'result' || (phase === 'over' && !clock && speed > 0.05)) { stepHuman(); if (phase === 'park' && ++steps % 4 === 0 && !scanning) scan(); } else if (phase === 'auto' && !ended && !waiting && !scanning && tracker) stepCode(); else break;
      done += DT; trail.push({ t: done, p: me });
    }
    seenAt = min(to, done);
  }
  while (trail.length > 2 && trail[1].t <= seenAt) trail.shift();
  const [a, b = a] = trail, k = b.t > a.t ? clamp((seenAt - a.t) / (b.t - a.t), 0, 1) : 1; seen = { x: a.p.x + (b.p.x - a.p.x) * k, y: a.p.y + (b.p.y - a.p.y) * k, yaw: a.p.yaw + wrap(b.p.yaw - a.p.yaw) * k };
  showSpeed += (speed - showSpeed) * (1 - Math.exp(-8 * real));
}
let sharp = 2, slow = 0; const touch = matchMedia('(pointer: coarse)').matches, screen_ = polish(gl, { corners: !touch }); // a phone gets the glow only
function resize() { W = innerWidth; H = innerHeight; gl.setPixelRatio(min(sharp, devicePixelRatio || 1)); gl.setSize(W, H, false); eye.aspect = W / H; eye.updateProjectionMatrix(); snap = true; }
function half(e, p, x, y, w, h, onto) { const [cx, cy] = Stack.footprintCentre(p); place(p); e.aspect = w / h; e.fov = 34; e.updateProjectionMatrix(); e.position.set(cx - 13, 17, -cy + sign(cy) * 6); e.lookAt(cx + 0.5, 0, -cy); const drop = h * 0.13; e.setViewOffset(w, h, 0, -drop, w, h); if (onto) { const k = gl.getPixelRatio(); onto.viewport.set(x, y, w, h).multiplyScalar(k).floor(); onto.scissor.copy(onto.viewport); onto.scissorTest = true; gl.setRenderTarget(onto); } else { gl.setViewport(x, y, w, h); gl.setScissor(x, y, w, h); } gl.render(scene, e); e.clearViewOffset(); }

/* ---------- every frame ---------- */
let before = 0, shot = false, mirrors = true;
function photograph() { shot = true; const p = main.at(main.from - 60), hidden = [body, known, points, dashes, goal, ...free]; hidden.forEach(o => { o.visible = false; }); town.houses.update({ x: p.x, z: -p.y }, 300); scene.environment?.dispose?.(); scene.environment = surroundings(gl, scene, p.x, up(p.x, p.y) + 1.6, -p.y).texture; body.visible = true; }
function frame(now) {
  const real = min(0.1, (now - before) / 1000); before = now; const paused = $('about').open && !race?.others.some(o => o.id); /* nobody can stop a race with other people */ if (paused || !seen) glide(real, false);
  slow = real > 0.03 ? slow + 1 : max(0, slow - 1); if (slow > 45 && screen_.level > 1) { slow = 0; screen_.level = 1; } else if (slow > 45 && mirrors) { slow = 0; mirrors = false; } else if (slow > 45 && sharp <= 0.8) { slow = 0; screen_.level = 0; } else if (slow > 45) { slow = 0; sharp = min(sharp, devicePixelRatio || 1) * 0.75; const s = snap; resize(); snap = s; } // slow machine: draw fewer pixels
  if (!paused) {
    if (hold > 0) hold -= real; const go = hold <= 0; glide(real, go && (phase === 'road' || phase === 'park' || phase === 'auto' || phase === 'result' || phase === 'over'));
    moveTraffic(real); if (race) stepRace(real, now); if (rival?.back && phase !== 'park') stepRival(real);
  }
  const queue = min(1, (now - arrivedAt) / 1300); block.taxis.forEach(([c, x], i) => { c.visible = phase !== 'title' && !onRoad(); c.position.x = x - (1 - queue) ** 2 * (26 + i * 9); }); if (phase === 'park' && !paused && Math.random() < real / 7) Sound.horn();
  sparks.forEach(s => { if (!s.visible) return; s.life -= real; s.v.y -= 14 * real; s.position.addScaledVector(s.v, real); if (s.life < 0) s.visible = false; });
  points.count = phase === 'auto' ? min(240, dots.length / 2) : 0; for (let i = 0; i < points.count; i++) points.setMatrixAt(i, M.makeTranslation(dots[i * 2], 0.62, -dots[i * 2 + 1])); points.instanceMatrix.needsUpdate = true;
  let n = 0; if (phase === 'auto' && plan) for (let i = 1, run = 0; i < plan.poses.length && n < 160; i++) { const a = Stack.footprintCentre(plan.poses[i - 1]), b = Stack.footprintCentre(plan.poses[i]); run += Stack.hyp(b[0] - a[0], b[1] - a[1]); if (run < 0.85) continue; run = 0; dashes.setMatrixAt(n++, M.compose(at2.set(b[0], 0.22, -b[1]), Q.setFromAxisAngle(UP, Math.atan2(b[1] - a[1], b[0] - a[0])), ONE)); } dashes.count = n; dashes.instanceMatrix.needsUpdate = true;
  goal.visible = !!target && (phase === 'park' || phase === 'auto'); free.forEach((g, i) => { const b = phase === 'park' && !target && lot.bays.filter(o => !o.occupied)[i]; g.visible = !!b; if (b) put(g, b.x, b.y, b.yaw); }); if (goal.visible) put(goal, target.center[0], target.center[1], target.yaw);
  const text = (e, v) => { if (e.textContent !== v) e.textContent = v; }, sec = round(phase === 'road' ? trip : clock); text($('clock'), String(sec)); text($('clockword'), t(sec === 1 ? 'second' : 'seconds')); text($('bumps'), String(bumps - bumped)); text($('bumpword'), t(bumps - bumped === 1 ? 'bump' : 'bumps')); if (phase === 'park') { text($('count'), String(max(0, Math.ceil(left)))); $('count').classList.toggle('low', left < 15); } else if (job?.time && phase === 'road') { const rest = Jobs.timeLeft(job, trip); text($('count'), String(max(0, Math.ceil(rest)))); $('count').classList.toggle('low', rest < 15); }
  if (phase === 'road') { text($('kmh'), String(round(abs(showSpeed) * 3.6))); $('bar').style.scale = `${boost} 1`; $('dash').classList.toggle('ready', boost > 0.3 || boosting); $('dash').classList.toggle('on', boosting); }
  { const t = now / 1000 - blinked, on = t < 0.13 || (t > 0.24 && t < 0.4); beams.forEach(b => { b.intensity = on ? 2600 : 430; b.distance = on ? 80 : 42; }); }
  listen(real, paused);
  if (phase === 'end') screen_.draw(onto => { if (!onto) gl.setScissorTest(true); const a = you?.pose || { ...lot.start }; if (W > 620) { half(eye2, a, 0, 0, W / 2, H, onto); half(eye2, code.pose, W / 2, 0, W / 2, H, onto); } else { half(eye2, a, 0, H / 2, W, H / 2, onto); half(eye2, code.pose, 0, 0, W, H / 2, onto); } if (onto) { onto.viewport.set(0, 0, onto.width, onto.height); onto.scissorTest = false; } else { gl.setScissorTest(false); gl.setViewport(0, 0, W, H); } });
  else { aim(real); place(seen); ripple(now / 1000); if (rain.visible) rain.fall(now / 1000, eye.position, cos(me.yaw) * showSpeed, -sin(me.yaw) * showSpeed); if (!shot) photograph(); town.houses.update(eye.position, phase === 'title' ? 500 : 270); reflect(gl, scene, eye, [town.low, rain, known, points, dashes, goal, ...free], mirrors, body.position, face.set(0, 1, 0).applyQuaternion(body.quaternion)); screen_.draw(() => gl.render(scene, eye), eye); if ($('shout').classList.contains('on')) { const v = at2.copy(body.position).add(at3.set(0, 2.6, 0)).project(eye), e = $('shout'), w = e.offsetWidth, x = clamp((v.x + 1) / 2 * W - w / 2, 12, max(12, W - w - 12)), y = clamp((1 - v.y) / 2 * H - e.offsetHeight - 26, 150, H); e.style.translate = `${x}px ${y}px`; } }
  requestAnimationFrame(frame);
}
const at2 = new T.Vector3(), at3 = new T.Vector3(), face = new T.Vector3();

/* ---------- controls ---------- */
$('go').onclick = begin; $('race').onclick = $('race2').onclick = () => named(() => enterRace()); $('rename').onclick = () => ask(() => {}); $('rematch').onclick = () => enterRace(race.room); $('park').onclick = () => { endRace(); drove = trip; held.clear(); show('road'); }; $('friend').onclick = () => named(() => enterRace(Net.invitation(place_))); $('send').onclick = sendLink; $('alone').onclick = () => { if (race.lobby) race.lobby.hurry(); else race.startAt = performance.now() + 3200; }; $('leave').onclick = $('quit').onclick = quit;
$('typed').oninput = e => { const c = e.target.value = Net.clean(e.target.value); if (c.length === 4 && c !== race?.room) { e.target.blur(); joinRoom(c); } };
 $('horn').onpointerdown = honk; $('flash').onpointerdown = blink; $('missions').onclick = missions; $('mine2').onclick = myTurn; $('others').onclick = missions; $('home').onclick = () => { $('jobs').close(); if (job) quit(); };
 $('watch').onclick = straight; $('help').onclick = () => { if (phase === 'park') auto(); }; $('again').onclick = again; $('share').onclick = share;
$('speed').onclick = () => { turbo = { 1: 4, 4: 8, 8: 1 }[turbo]; $('speed').textContent = t`${turbo}x speed`; }; $('sound').onclick = () => { sound = !sound; Sound.mute(!sound); $('sound').textContent = sound ? t('Sound on') : t('Sound off'); $('sound').setAttribute('aria-pressed', sound); };
$('how').onclick = () => { held.clear(); $('about').showModal(); $('about').scrollTop = 0; }; $('close').onclick = () => $('about').close();
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'brake', ShiftLeft: 'turbo', ShiftRight: 'turbo' };
addEventListener('keydown', e => { if (document.querySelector('dialog[open]')) return; const k = KEYS[e.code], driving = phase === 'road' || phase === 'park'; if (driving && !e.repeat && !e.ctrlKey && !e.metaKey) { if (e.code === 'KeyH') return honk(); if (e.code === 'KeyL') return blink(); } if (e.code === 'KeyP' && phase === 'park') return auto(); if (!k || (!driving && phase !== 'title') || ((k === 'brake' || k === 'turbo') && !driving)) return; e.preventDefault(); if (phase === 'title') { if (k !== 'up') return; begin(); } document.activeElement?.blur?.(); held.add(k); });
addEventListener('keyup', e => held.delete(KEYS[e.code])); addEventListener('blur', () => { held.clear(); if (stick) stick = { x: 0, y: 0 }; }); addEventListener('resize', resize);
for (const b of document.querySelectorAll('#pads button, #turbo')) { b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); held.add(b.dataset.k); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => held.delete(b.dataset.k); b.oncontextmenu = e => e.preventDefault(); }

const base = $('stick'), knob = base.firstElementChild, move = (x, y) => { knob.style.translate = `${x * 44}px ${y * 44}px`; const cut = v => sign(v) * max(0, abs(v) - 0.18) / 0.82; stick = { x: cut(x), y: cut(-y) }; };
base.onpointerdown = e => { e.preventDefault(); base.setPointerCapture(e.pointerId); base.onpointermove(e); }; base.onpointermove = e => { if (!base.hasPointerCapture(e.pointerId)) return; const q = base.getBoundingClientRect(), x = (e.clientX - q.x - q.width / 2) / 44, y = (e.clientY - q.y - q.height / 2) / 44, l = max(1, Math.hypot(x, y)); move(x / l, y / l); };
base.onpointerup = base.onpointercancel = base.onlostpointercapture = () => move(0, 0); base.oncontextmenu = e => e.preventDefault();
function controls(joystick) { document.documentElement.classList.toggle('joystick', joystick); $('mode').textContent = joystick ? t('Use arrows') : t('Use joystick'); held.clear(); if (joystick) move(0, 0); else stick = null; try { localStorage.controls = joystick ? 'joystick' : 'arrows'; } catch { /* private window */ } }
$('mode').onclick = () => controls(!stick); { let last; try { last = localStorage.controls; } catch { /* private window */ } controls(last === 'joystick'); }

PLACES.forEach((p, i) => { const b = document.createElement('button'); b.textContent = p.name; b.onclick = () => { if (i === place_) return; travel(i); title(); }; $('places').append(b); }); { let last = 0; try { last = +sessionStorage.place || 0; } catch { /* private window */ } travel(PLACES[last] ? last : 0); } traffickers(); build(); resize(); title(); addEventListener('hashchange', () => location.reload()); { const m = location.hash.match(/^#race-(\w{4})$/); if (m && Net.clean(m[1]) === m[1]) { invited = m[1]; travel(Net.roadOf(invited)); title(); $('where').textContent = t('Race your friend'); } try { const r = JSON.parse(sessionStorage.racing ?? 'null'); if (r && Date.now() - r.at < 60000 && Net.clean(r.room) === r.room && r.room.length === 4 && num(r.s, 0, main.length + cut.length + 999) && num(r.d, -12, 12)) { invited = r.room; resume = r; travel(Net.roadOf(invited)); title(); $('where').textContent = t('Back to the race'); } } catch { /* private window */ } } requestAnimationFrame(frame); Sound.fetchAll();
window.GAME = { eye, body, screen: screen_, tick: () => { stepHuman(); moveTraffic(DT); }, memory: () => [gl.info.memory.geometries, gl.info.memory.textures], state: () => ({ phase, me, speed, here, bumps, clock, codeClock, left, waiting, scanning, round: round_, near, combo, boost, boosting, trip, on: route === cut ? 'cut' : 'main', you, code, place: PLACES[place_].name, stick, calls: screen_.cost[0], tris: screen_.cost[1] }), put: (p, on = 'main') => { take(on === 'cut' ? cut : main); me = { ...p }; lane = null; speed = 0; here = route.find(me).s; snap = true; }, lot: () => lot, race: () => race, enterRace, moveTraffic, stepRace, finishAt: () => S_FINISH, grid: () => S_AGAIN + 12, rival: () => rival, start: k => { round_ = k; build(); }, get route() { return route; }, get main() { return main; }, get cut() { return cut; }, traffic, parked, honk, blink, hold: k => held.add(k), drop: () => held.clear() };
