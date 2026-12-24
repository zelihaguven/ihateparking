/* The game: driving, traffic, the clock and the score. The parking itself is in brain.js, the picture in city.js. */
import * as T from 'three';
import { C, PLAZA, JUNCTION, route, roadHalf, car as makeCar, put, city, street, softDot } from './city.js';
const { Stack, Streets, judge, carComputer } = window, { drive, dist, clamp, wrap, VEHICLE, RES, N } = Stack, { sin, cos, abs, sign, min, max, round, PI } = Math;
const $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, DT = 0.05, SECONDS = 60;
const S_START = 53, S_STREET = route.sOf(1), S_JUNCTION = route.sOf(JUNCTION), S_AGAIN = S_STREET - 150;
let phase = 'title', id = 0, round_ = 0, lot, world, me, speed = 0, steer = 0, clock = 0, codeClock = 0, left = SECONDS, bumps = 0, lastHit = -9, still = 0, here = S_START, trip = 0, told = 0, turbo = 4, you = null, code = null, parkedYou = false, quick = false;
let scanning = false, waiting = false, tracker = null, plan = null, target = null, dots = [], leg = 0, steps = 0, stuck = 0, shake = 0, hold = 0;
const held = new Set();

/* ---------- the car's computer runs in a worker, or here if workers are blocked ---------- */
let post; const local = () => { const run = carComputer(m => setTimeout(() => hear(m))); return m => setTimeout(() => run(m)); };
try { const w = new Worker('worker.js'), sent = []; let alive = false; w.onmessage = e => { alive = true; hear(e.data); }; w.onerror = () => { if (alive) return; const run = local(); post = run; sent.forEach(run); }; post = m => { if (!alive) sent.push(m); w.postMessage(m); }; } catch { post = local(); }

/* ---------- picture ---------- */
const gl = new T.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }), scene = new T.Scene(), eye = new T.PerspectiveCamera(40, 1, 0.3, 900), eye2 = eye.clone();
gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.35;
scene.fog = new T.Fog(C.sky, 60, 260); scene.add(new T.HemisphereLight('#a18df0', '#372a68', 2.3));
const moon = new T.DirectionalLight('#9b8cff', 1.1); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, far: 120 }); moon.shadow.normalBias = 0.04; scene.add(moon, moon.target);
const pink = makeCar(C.pink, { mine: true }), body = new T.Group(); body.add(pink); scene.add(body);
const beams = [-0.6, 0.6].map(z => { const s = new T.SpotLight('#ffeccb', 700, 42, 0.42, 0.75, 1.5); s.position.set(2.3, 0.95, z); s.target.position.set(16, -0.6, z * 3.4); body.add(s, s.target); return s; }); beams[0].castShadow = true; beams[0].shadow.mapSize.set(1024, 1024); beams[0].shadow.normalBias = 0.05;
const halo = new T.SpotLight('#ffd3e4', 150, 16, 0.55, 0.9, 1.6); halo.position.set(0, 9, 0); halo.target = pink; body.add(halo);
let block; const ground = (material, l, w, h) => { const m = new T.Mesh(new T.PlaneGeometry(l, w), material); m.rotation.x = -PI / 2; m.position.y = h; return m; };
// what the code knows: free ground softly lit, everything it has hit in blue-green
const mapBytes = new Uint8Array(N * N * 4), mapTexture = new T.DataTexture(mapBytes, N, N), known = ground(new T.MeshBasicMaterial({ map: mapTexture, transparent: true, depthWrite: false, toneMapped: false }), N * RES, N * RES, 0.17); known.visible = false; scene.add(known);
const points = new T.InstancedMesh(new T.SphereGeometry(0.085, 6, 5), new T.MeshBasicMaterial({ color: C.cyan, toneMapped: false }), 240), dashes = new T.InstancedMesh(new T.BoxGeometry(0.5, 0.03, 0.2), new T.MeshBasicMaterial({ color: '#fff', toneMapped: false }), 160), M = new T.Matrix4(), Q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), ONE = new T.Vector3(1, 1, 1); points.frustumCulled = dashes.frustumCulled = false; scene.add(points, dashes);
const goal = new T.Group(); { const m = new T.MeshBasicMaterial({ color: C.cyan, toneMapped: false }); for (const [l, w, x, z] of [[5, 0.18, 0, 1.2], [5, 0.18, 0, -1.2], [0.18, 2.4, 2.5, 0], [0.18, 2.4, -2.5, 0]]) { const g = ground(m, l, w, 0.2); g.position.x = x; g.position.z = z; goal.add(g); } goal.add(ground(new T.MeshBasicMaterial({ color: C.cyan, transparent: true, opacity: 0.25, depthWrite: false }), 5, 2.4, 0.19)); } scene.add(goal);
const sparks = Array.from({ length: 14 }, () => { const m = new T.Mesh(new T.BoxGeometry(0.16, 0.16, 0.16), new T.MeshBasicMaterial({ color: '#ffd3e4', toneMapped: false })); m.v = new T.Vector3(); m.life = 0; m.visible = false; scene.add(m); return m; });

/* ---------- traffic ---------- */
const traffic = [];
function traffickers() {
  const kinds = [[C.taxi, true], [C.cars[0]], [C.cars[4]], [C.taxi, true], [C.cars[2]], [C.cars[3]]], glowM = new T.MeshBasicMaterial({ map: softDot, color: '#ffe9c4', transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending });
  for (let i = 0; i < 18; i++) { const [colour, taxi] = kinds[i % kinds.length], g = makeCar(colour, { taxi, lit: true }), light = ground(glowM, 11, 5.5, 0.16); light.position.x = 6.5; g.add(light); scene.add(g); traffic.push({ g, taxi, dir: i % 2 ? 1 : -1, d: 0, s: 0, v: 0, p: null, halt: 0 }); }
}
function fill() { // spread the cars along the road ahead
  traffic.forEach((c, i) => { const ahead = c.dir > 0, lane = i % 4 < 2 ? 1.65 : 4.55; c.d = -c.dir * lane; c.cruise = (ahead ? 6 : 8) + (i * 7 % 5) * 0.5; c.v = c.cruise; c.s = here + 26 + (i >> 1) * (ahead ? 19 : 24) + (i % 4 < 2 ? 0 : 9); if (ahead && c.s > S_JUNCTION - 5) c.s = -99; c.halt = 0; c.p = spot(c); });
}
function spot(c) { // where a traffic car is: on the route, or round the corner at the junction
  const u = c.s - S_JUNCTION; if (u < 0) { const q = route.at(c.s, c.d); return { x: q.x, y: q.y, yaw: c.dir > 0 ? q.yaw : wrap(q.yaw + PI), kerb: 0 }; }
  const r = c.dir > 0 ? 7 : 5, a = min(u / r, PI / 2), rest = max(0, u - r * PI / 2), side = c.dir > 0 ? -1 : 1; return { x: JUNCTION + r * sin(a), y: c.d + side * (r * (1 - cos(a)) + rest), yaw: c.dir > 0 ? -a : wrap(PI + a), kerb: 0 };
}
const corners = p => { const [x, y] = Stack.footprintCentre(p), c = cos(p.yaw), s = sin(p.yaw), l = VEHICLE.length / 2 - 0.05, w = VEHICLE.width / 2 - 0.05; return [[l, w], [l, -w], [-l, -w], [-l, w]].map(([a, b]) => [x + c * a - s * b, y + s * a + c * b]); };
const rear = p => ({ x: p.x - Stack.AXLE_TO_CENTRE * cos(p.yaw), y: p.y - Stack.AXLE_TO_CENTRE * sin(p.yaw), yaw: p.yaw });
function overlap(p, q) { const a = corners(p), b = corners(q); for (const yaw of [p.yaw, p.yaw + PI / 2, q.yaw, q.yaw + PI / 2]) { const c = cos(yaw), s = sin(yaw), f = v => v.map(k => k[0] * c + k[1] * s), A = f(a), B = f(b); if (max(...A) < min(...B) || max(...B) < min(...A)) return false; } return true; }
function moveTraffic(dt) {
  const f = route.find(me, here), active = phase === 'road' || phase === 'title';
  for (const c of traffic) {
    if (c.s < -50) { c.g.visible = false; if (active && phase === 'road' && c.dir > 0 && here + 150 < S_JUNCTION - 10 && !traffic.some(o => o !== c && o.d === c.d && abs(o.s - here - 150) < 14)) c.s = here + 150; else continue; }
    let gap = 99; for (const o of traffic) if (o !== c && o.d === c.d && o.s > -50) { const e = (o.s - c.s) * c.dir; if (e > 0) gap = min(gap, e - 4.6); }
    if (active && abs(f.d - c.d) < 2.3) { const e = (f.s - c.s) * c.dir; if (e > 0) gap = min(gap, e - 5.4); }
    c.halt = max(0, c.halt - dt); const want = c.halt ? 0 : min(c.cruise, max(0, (gap - 1.5) * 0.9)); c.v += clamp(want - c.v, -9 * dt, 2.5 * dt); c.s += c.v * dt * c.dir; c.p = spot(c);
    if (c.dir > 0 ? c.s > S_JUNCTION + 60 || c.s < here - 45 : c.s < max(here - 45, 72)) { if (!active) { c.s = -99; continue; } const s = c.dir > 0 ? here + 150 : min(here + 190, S_JUNCTION + 58); c.s = (c.dir > 0 && s > S_JUNCTION - 10) || traffic.some(o => o !== c && o.d === c.d && abs(o.s - s) < 13) ? (c.dir > 0 ? -99 : c.s - 0.01) : s; c.v = c.cruise; if (c.s > -50) c.p = spot(c); }
    c.g.visible = c.s > -50; put(c.g, c.p.x, c.p.y, c.p.yaw);
  }
}

/* ---------- sound ---------- */
let audio, sound = true, engine;
function tone(freqs, type = 'triangle', vol = 0.14) { if (!sound || !audio) return; const t = audio.currentTime; for (const [f, at, len] of freqs) { const o = audio.createOscillator(), g = audio.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t + at); g.gain.setValueAtTime(vol, t + at + len * 0.7); g.gain.exponentialRampToValueAtTime(0.001, t + at + len); o.connect(g).connect(audio.destination); o.start(t + at); o.stop(t + at + len); } }
const horn = () => tone([[392, 0, 0.32], [494, 0, 0.32], [392, 0.4, 0.5], [494, 0.4, 0.5]], 'square', 0.03), thud = () => tone([[85, 0, 0.16], [52, 0.03, 0.22]], 'square'), chime = () => tone([[523, 0, 0.14], [659, 0.12, 0.14], [784, 0.24, 0.35]]), ping = () => tone([[880, 0, 0.09], [1175, 0.1, 0.16]], 'sine');
function wake() { try { if (!audio) { audio = new AudioContext(); const o = audio.createOscillator(), f = audio.createBiquadFilter(); engine = audio.createGain(); engine.gain.value = 0; o.type = 'sawtooth'; o.frequency.value = 48; engine.pitch = o.frequency; f.frequency.value = 240; o.connect(f).connect(engine).connect(audio.destination); o.start(); } audio.resume(); } catch { audio = null; } }
function hum() { if (!engine) return; const on = sound && (phase === 'road' || phase === 'park' || phase === 'auto'), t = audio.currentTime; engine.gain.setTargetAtTime(on ? 0.05 : 0, t, 0.1); engine.pitch.setTargetAtTime(46 + abs(speed) * 7, t, 0.08); }

/* ---------- the story ---------- */
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, show = p => { phase = p; document.body.className = p; };
const MESSAGES = [['We are in Taksim. Where are you?', 'It is starting. PARK. Now.'], ['We ordered for you. Come.', 'There is a space. I think. PARK.'], ['Your tea is getting cold.', 'Just leave the car. PARK.'], ['Are you still driving?', 'You said five minutes. PARK.']];
let phoneTimer; function phone(text) { $('message').textContent = text; $('phone').classList.add('on'); ping(); clearTimeout(phoneTimer); phoneTimer = setTimeout(() => $('phone').classList.remove('on'), 4200); }
let shoutTimer; function shout(text, ms = 2000) { const e = $('shout'); e.textContent = text; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(shoutTimer); shoutTimer = setTimeout(() => e.classList.remove('on'), ms); }
function build() { // the street for this round
  lot = Streets.street(...Streets.ROUNDS[round_ % Streets.ROUNDS.length]); world = new Stack.TrueWorld(lot);
  if (block) { scene.remove(block); block.traverse(o => { if (o.isMesh && !o.parent?.isScene && o.material.type === 'MeshLambertMaterial' && o.geometry.type !== 'PlaneGeometry') o.geometry.dispose(); }); } block = street(lot); scene.add(block); block.taxis.forEach(([c]) => { c.visible = false; });
}
function reset() { id++; speed = steer = clock = codeClock = bumps = still = leg = steps = stuck = shake = trip = told = hold = 0; lastHit = -9; left = SECONDS; scanning = waiting = false; tracker = plan = target = null; dots = []; you = code = null; parkedYou = quick = false; held.clear(); known.visible = false; mapBytes.fill(0); mapTexture.needsUpdate = true; $('shout').classList.remove('on'); $('phone').classList.remove('on'); $('count').textContent = ''; }
function title() { reset(); me = rear({ x: PLAZA.x + 11.5, y: PLAZA.y + 4.6, yaw: 0.16 }); here = route.find(me).s; fill(); show('title'); }
function road() { wake(); if (phase !== 'title') { reset(); const q = route.at(S_AGAIN, -1.65); me = rear(q); here = S_AGAIN; fill(); snap = true; } show('road'); }
function arrive() { // the moment the street begins: behind you the traffic closes up
  show('park'); left = SECONDS; clock = 0; phone(MESSAGES[round_ % MESSAGES.length][1]); shout('PARK. NOW.', 1800); horn(); arrivedAt = performance.now(); computer();
}
let arrivedAt = 0;
function computer() { post({ type: 'new', id, pose: me, obstacles: lot.obstacles }); steps = 0; scan(); }
function straight() { // skip the driving, show the parking
  wake(); reset(); quick = true; me = { ...lot.start }; here = S_STREET; snap = true; arrivedAt = performance.now(); traffic.forEach(c => { c.s = -99; }); computer(); auto(); }
function auto() { // hands off
  if (phase === 'park') you = { parked: false, time: clock, bumps, pose: { ...me } }; show('auto'); speed = 0; held.clear(); turbo = 4; $('speed').textContent = '4x speed'; caption('Move over.', 'My code has never seen this street.'); known.visible = true; decide({ takeover: true }); }
const caption = (a, b) => { $('capbig').textContent = a; $('capsmall').textContent = b; };
function finish() {
  const j = judge(lot, me), run = { parked: j.parked, time: phase === 'auto' ? codeClock : clock, bumps: phase === 'auto' ? 0 : bumps, angle: j.angle, pose: { ...me } };
  if (phase === 'park') { you = run; parkedYou = true; chime(); shout('You parked it!', 1600); show('pause'); setTimeout(() => { if (phase !== 'pause') return; me = { ...lot.start }; snap = true; id++; mapBytes.fill(0); mapTexture.needsUpdate = true; computer(); auto(); caption('My turn.', 'Same street. My code has never seen it.'); }, 1900); return; }
  code = run; plan = null; if (run.parked) chime(); caption(run.parked ? 'Parked.' : 'No safe space.', run.parked ? 'Nothing touched.' : 'So it stopped. Better than scratching someone.'); show('auto'); ended = true; setTimeout(() => { ended = false; if (phase === 'auto') end(); }, 2200);
}
let ended = false;
function end() {
  known.visible = false; target = null; dots = []; const line = r => r.parked ? `Parked in ${plural(round(r.time), 'second')}\n${plural(r.bumps, 'bump')}, ${round(r.angle)}° crooked` : null;
  $('you').textContent = you ? line(you) || `Gave up after ${plural(round(you.time), 'second')}\n${plural(you.bumps, 'bump')}` : 'Did not even try'; $('code').textContent = line(code) || 'Found no safe space, so it stopped'; $('again').textContent = you ? 'Again' : 'Now let me try'; $('share').textContent = 'Share'; snap = true; show('end');
}
function again() { if (you) round_++; build(); phase = 'end'; road(); }
async function share() {
  const mine = !you ? 'I let her code park in Taksim.' : you.parked ? `I parked in Taksim in ${plural(round(you.time), 'second')} with ${plural(you.bumps, 'bump')}.` : `I gave up parking in Taksim after ${plural(you.bumps, 'bump')}.`, text = `${mine} Her code: ${code.parked ? `${plural(round(code.time), 'second')}, ${plural(code.bumps, 'bump')}` : 'stopped safely'}.`, url = location.protocol === 'https:' && !location.hostname.includes('claude') ? location.href : 'https://github.com/zelihaguven/ihateparking', say = t => { $('share').textContent = t; };
  try { await navigator.share({ text, url }); } catch (e) { if (e.name !== 'AbortError') navigator.clipboard?.writeText(`${text} ${url}`).then(() => say('Copied'), () => say('Could not copy')); }
}

/* ---------- talking to the car's computer ---------- */
function scan() { scanning = true; post({ type: 'scan', id, pose: me, t: clock + codeClock, auto: phase === 'auto' }); }
function decide(extra) { waiting = true; tracker = null; post({ type: 'decide', id, pose: me, t: clock + codeClock, ...extra }); }
const SAYS = { explore: 'Looking for a space it can trust.', stage: 'Found one. Pulling up alongside.', inspect: 'Checking that gap.', park: 'Found a safe space. Parking.' };
function hear(m) {
  if (m.id !== id) return; if (m.map) { for (let k = 0; k < m.map.length; k++) { const s = m.map[k], i = k * 4; mapBytes[i] = 111; mapBytes[i + 1] = s === 2 ? 245 : 200; mapBytes[i + 2] = s === 2 ? 228 : 255; mapBytes[i + 3] = s === 2 ? 235 : s === 1 ? 26 : 0; } mapTexture.needsUpdate = true; known.position.set(m.x0 + N * RES / 2, 0.17, -(m.y0 + N * RES / 2)); }
  if (m.type === 'scan') { scanning = false; dots = m.dots; if (phase === 'auto' && !waiting && tracker && !m.clear) decide(); return; }
  if (phase !== 'auto') return; waiting = false; plan = m.plan; target = m.target; leg = 0; if (SAYS[m.mode] && codeClock > 1) $('capsmall').textContent = SAYS[m.mode]; if (plan) { tracker = new Stack.Tracker(plan); tracker.mode = m.mode; } else finish();
}

/* ---------- one step of 0.05 s ---------- */
const OUCH = { car: ["They'll leave a note", 'That was parked', 'Nobody saw that'], taxi: ['That was a taxi', 'Abi, no', 'He has a union'], kerb: ['That is a kerb'], pillar: ['Hello, bollard'], traffic: ['That one was moving', "He's getting out", 'Istanbul says hi'], rail: ['The road is that way', 'Not a boat'] };
function bump(kind, hard = 1) { if (clock + trip - lastHit < 1.1) return; lastHit = clock + trip; bumps++; thud(); if (!calm) { shake = min(1, 0.45 + hard * 0.1); hold = 0.05; } shout(OUCH[kind][bumps % OUCH[kind].length]); const p = Stack.footprintCentre(me); sparks.forEach(s => { s.visible = true; s.life = 0.5; s.position.set(p[0] + cos(me.yaw) * sign(speed || 1) * 2, 0.8, -p[1] - sin(me.yaw) * -sign(speed || 1) * -2); s.v.set(Math.random() * 8 - 4, 2 + Math.random() * 4, Math.random() * 8 - 4); }); }
function stepHuman() {
  const parking = phase === 'park', top = parking ? 4.2 : 14, go = held.has('up') - held.has('down'), turn = held.has('left') - held.has('right');
  if (held.has('brake') || (go && speed * go < 0)) speed -= sign(speed) * min(abs(speed), 11 * DT); else if (go) speed += go * (parking ? 2.4 : speed < 6 ? 5 : 3) * DT; else speed -= sign(speed) * min(abs(speed), (parking ? 1.8 : 1.2) * DT);
  if (speed > top) speed = max(top, speed - 14 * DT); speed = max(speed, -2.4);
  const lock = VEHICLE.maxSteering / (1 + max(0, abs(speed) - 3) * 0.32); steer += clamp(turn * lock - steer, -(turn ? 1.7 : 2.4) * DT, (turn ? 1.7 : 2.4) * DT); steer = clamp(steer, -lock, lock);
  let q = drive(me, speed, steer, DT);
  if (parking) {
    clock += DT; left -= DT; const hit = world.hit(q); if (hit) { bump(hit.ref.kind); speed = 0; } else me = q;
    const j = judge(lot, me); target = j.overlap > 0.3 && !j.bay.occupied ? { center: [j.bay.x, j.bay.y], yaw: j.bay.yaw } : null; still = j.parked && abs(speed) < 0.05 ? still + DT : 0; if (still > 0.6) return finish();
    if (left <= 0) { shout("Time's up", 1200); return auto(); }
  } else {
    trip += DT; const f = route.find(q, here), half = roadHalf(f.s) - 1, first = f.s < 40 ? 8 : 0;
    if (abs(f.d) > half || first) { const d = clamp(f.d, -half, half), p = route.at(max(f.s, 40), d); if (abs(f.d) > half + 0.02 && abs(speed) > 1) bump('rail', abs(speed) / 4); q = { x: p.x, y: p.y, yaw: q.yaw + wrap(f.yaw - q.yaw) * 0.25 }; speed *= 0.9; }
    const block = traffic.find(c => c.s > -50 && overlap(q, rear(c.p)));
    if (block) { block.halt = 1.6; block.v = 0; if (!overlap(me, rear(block.p))) { bump('traffic', abs(speed) / 4); if (block.taxi) horn(); speed *= -0.25; q = me; } }
    me = q; here = route.find(me, here).s; const pose = Stack.footprintCentre(me);
    if (!told && here > S_STREET - 125) { told = 1; phone(MESSAGES[round_ % MESSAGES.length][0]); }
    if (me.x >= 1 && here > S_JUNCTION) { if (world.hit(me)) me = { ...me, y: clamp(pose[1], -3, 3), yaw: me.yaw * 0.3 }; arrive(); }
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
  const [x, y] = Stack.footprintCentre(me), tall = W / H < 1, side = -y; let f, rate = 3.2;
  scene.fog.far = phase === 'title' ? 900 : 260; if (phase === 'title') { const k = max(1, 1.62 / (W / H)); f = 33; wantLook.set(PLAZA.x, 0, -PLAZA.y + 2.4); wantAt.set(PLAZA.x, 43 * k, -PLAZA.y + 2.4 + 27 * k); }
  else if (phase === 'road') { const q = route.at(here), b = route.at(here + 9), yaw = q.yaw + wrap(b.yaw - q.yaw) * 0.6, v = min(1, abs(speed) / 14); f = (tall ? 62 : 46) + v * 9; rate = trip < 2.2 && !told ? 1.7 : 5; wantAt.set(x - cos(yaw) * (13 + v * 2), 5.6, side + sin(yaw) * (13 + v * 2)); wantLook.set(x + cos(yaw) * 14, tall ? 2.2 : 3.6, side - sin(yaw) * 14); }
  else { f = tall ? 56 : 42; rate = 2.4; const dx = tall ? 0 : phase === 'auto' ? 1.5 : 2; wantAt.set(x - 15 + dx, 25, side * 0.6 + 6); wantLook.set(x + 1.5 + dx, 0, side * 0.6); }
  const a = snap || calm ? 1 : 1 - Math.exp(-rate * dt); at.lerp(wantAt, a); look.lerp(wantLook, a); fov += (f - fov) * a; snap = false;
  eye.position.copy(at); shake *= Math.exp(-9 * dt); if (shake > 0.02) { eye.position.x += sin(performance.now() / 14) * shake * 0.35; eye.position.y += cos(performance.now() / 11) * shake * 0.3; } eye.lookAt(look); if (eye.fov !== fov) { eye.fov = fov; eye.updateProjectionMatrix(); }
}
function place(p) { const [x, y] = Stack.footprintCentre(p); put(body, x, y, p.yaw); moon.position.set(x - 14, 34, -y - 12); moon.target.position.set(x, 0, -y); }
let sharp = 2, slow = 0;
function resize() { W = innerWidth; H = innerHeight; gl.setPixelRatio(min(sharp, devicePixelRatio || 1)); gl.setSize(W, H, false); eye.aspect = W / H; eye.updateProjectionMatrix(); snap = true; }
function half(e, p, x, y, w, h) { const [cx, cy] = Stack.footprintCentre(p); place(p); e.aspect = w / h; e.fov = 34; e.updateProjectionMatrix(); e.position.set(cx - 13, 17, -cy + sign(cy) * 6); e.lookAt(cx + 0.5, 0, -cy); const drop = h * 0.13; e.setViewOffset(w, h, 0, -drop, w, h); gl.setViewport(x, y, w, h); gl.setScissor(x, y, w, h); gl.render(scene, e); e.clearViewOffset(); }

/* ---------- every frame ---------- */
let before = 0, owed = 0;
function frame(now) {
  const real = min(0.1, (now - before) / 1000); before = now; const paused = $('about').open;
  slow = real > 0.03 ? slow + 1 : max(0, slow - 1); if (slow > 45 && sharp > 0.8) { slow = 0; sharp = min(sharp, devicePixelRatio || 1) * 0.75; const s = snap; resize(); snap = s; } // slow machine: draw fewer pixels
  if (!paused) {
    if (hold > 0) hold -= real; else if (phase === 'road' || phase === 'park') { owed += real; for (; owed >= DT && (phase === 'road' || phase === 'park'); owed -= DT) { stepHuman(); if (phase === 'park' && ++steps % 4 === 0 && !scanning) scan(); } }
    else if (phase === 'auto') { owed = min(owed + real * turbo, 1); while (owed >= DT && phase === 'auto' && !ended && !waiting && !scanning && tracker) { stepCode(); owed -= DT; } }
    moveTraffic(real);
  }
  const queue = min(1, (now - arrivedAt) / 1300); block.taxis.forEach(([c, x], i) => { c.visible = phase !== 'title' && phase !== 'road'; c.position.x = x - (1 - queue) ** 2 * (26 + i * 9); }); if (phase === 'park' && !paused && Math.random() < real / 7) horn();
  sparks.forEach(s => { if (!s.visible) return; s.life -= real; s.v.y -= 14 * real; s.position.addScaledVector(s.v, real); if (s.life < 0) s.visible = false; });
  points.count = phase === 'auto' ? min(240, dots.length / 2) : 0; for (let i = 0; i < points.count; i++) points.setMatrixAt(i, M.makeTranslation(dots[i * 2], 0.62, -dots[i * 2 + 1])); points.instanceMatrix.needsUpdate = true;
  let n = 0; if (phase === 'auto' && plan) for (let i = 1, run = 0; i < plan.poses.length && n < 160; i++) { const a = Stack.footprintCentre(plan.poses[i - 1]), b = Stack.footprintCentre(plan.poses[i]); run += Stack.hyp(b[0] - a[0], b[1] - a[1]); if (run < 0.85) continue; run = 0; dashes.setMatrixAt(n++, M.compose(at2.set(b[0], 0.22, -b[1]), Q.setFromAxisAngle(UP, Math.atan2(b[1] - a[1], b[0] - a[0])), ONE)); } dashes.count = n; dashes.instanceMatrix.needsUpdate = true;
  goal.visible = !!target && (phase === 'park' || phase === 'auto'); if (goal.visible) put(goal, target.center[0], target.center[1], target.yaw);
  const text = (e, v) => { if (e.textContent !== v) e.textContent = v; }, sec = round(phase === 'road' ? trip : clock); text($('clock'), String(sec)); text($('clockword'), sec === 1 ? 'second' : 'seconds'); text($('bumps'), String(bumps)); text($('bumpword'), bumps === 1 ? 'bump' : 'bumps'); if (phase === 'park') { text($('count'), String(max(0, Math.ceil(left)))); $('count').classList.toggle('low', left < 15); }
  hum();
  if (phase === 'end') { gl.setScissorTest(true); const a = you?.pose || { ...lot.start }; if (W > 620) { half(eye2, a, 0, 0, W / 2, H); half(eye2, code.pose, W / 2, 0, W / 2, H); } else { half(eye2, a, 0, H / 2, W, H / 2); half(eye2, code.pose, 0, 0, W, H / 2); } gl.setScissorTest(false); gl.setViewport(0, 0, W, H); }
  else { aim(real); place(me); gl.render(scene, eye); if ($('shout').classList.contains('on')) { const v = at2.copy(body.position).setY(2.6).project(eye), e = $('shout'), w = e.offsetWidth, x = clamp((v.x + 1) / 2 * W - w / 2, 12, max(12, W - w - 12)), y = clamp((1 - v.y) / 2 * H - e.offsetHeight - 26, 150, H); e.style.translate = `${x}px ${y}px`; } }
  requestAnimationFrame(frame);
}
const at2 = new T.Vector3();

/* ---------- controls ---------- */
$('go').onclick = () => road(); $('watch').onclick = straight; $('help').onclick = () => { if (phase === 'park') auto(); }; $('again').onclick = again; $('share').onclick = share;
$('speed').onclick = () => { turbo = { 1: 4, 4: 8, 8: 1 }[turbo]; $('speed').textContent = `${turbo}x speed`; }; $('sound').onclick = () => { sound = !sound; $('sound').textContent = sound ? 'Sound on' : 'Sound off'; $('sound').setAttribute('aria-pressed', sound); };
$('how').onclick = () => { held.clear(); $('about').showModal(); }; $('close').onclick = () => $('about').close();
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'brake' };
addEventListener('keydown', e => { if ($('about').open) return; const k = KEYS[e.code], driving = phase === 'road' || phase === 'park'; if (e.code === 'KeyP' && phase === 'park') return auto(); if (!k || (!driving && phase !== 'title') || (k === 'brake' && !driving)) return; e.preventDefault(); if (phase === 'title') { if (k !== 'up') return; road(); } document.activeElement?.blur?.(); held.add(k); });
addEventListener('keyup', e => held.delete(KEYS[e.code])); addEventListener('blur', () => held.clear()); addEventListener('resize', resize);
for (const b of document.querySelectorAll('#pads button')) { b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); held.add(b.dataset.k); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => held.delete(b.dataset.k); b.oncontextmenu = e => e.preventDefault(); }

await Promise.all([document.fonts.load('40px Anton', 'TAKSİM'), document.fonts.load('40px Anton', 'I HATE')]).catch(() => {});
city(scene); traffickers(); build(); resize(); title(); requestAnimationFrame(frame);
window.GAME = { state: () => ({ phase, me, speed, here, bumps, clock, codeClock, left, waiting, scanning, round: round_, you, code, calls: gl.info.render.calls, tris: gl.info.render.triangles }), put: p => { me = { ...p }; speed = 0; here = route.find(me).s; }, lot: () => lot, route, hold: k => held.add(k), drop: () => held.clear() };
