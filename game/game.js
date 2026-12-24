/* The game: driving, drawing and score. The parking itself is in brain.js. */
{
const $ = id => document.getElementById(id), canvas = $('view'), ctx = canvas.getContext('2d'), { drive, dist, clamp, wrap, VEHICLE, RES, N } = Stack;
const DT = 0.05, SPEEDS = [1, 4, 8], calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PAINT = ['#e8483f', '#f4b41a', '#2f7fd6', '#f3f1ea', '#23a08c', '#8d5bd1', '#2b3440', '#ef7d2d', '#9fb4c4'];
let lotIndex = -1, lot, world, id = 0, car, speed, steer, mode, bumps, clock, codeClock, still, lastHit, scanning, tracker, leg, steps, waiting, plan, target, dots, fog, view, you, code, shake = 0, gaveUp, stuck, demo, turbo = 1;
const held = new Set();

/* ---------- the car's computer runs in a worker, or here if workers are blocked ---------- */
let post;
const local = () => { const run = carComputer(m => setTimeout(() => hear(m))); return m => setTimeout(() => run(m)); };
try {
  const w = new Worker(window.WORKER_SOURCE ? URL.createObjectURL(new Blob([window.WORKER_SOURCE], { type: 'text/javascript' })) : 'worker.js'), sent = [];
  let alive = false;
  w.onmessage = e => { alive = true; hear(e.data); };
  w.onerror = () => { if (alive) return; const run = local(); post = run; sent.forEach(run); };
  post = m => { if (!alive) sent.push(m); w.postMessage(m); };
} catch { post = local(); }

/* ---------- sound ---------- */
let audio, sound = true;
function noise(kind) {
  if (!sound || demo) return;
  try {
    audio = audio || new AudioContext(); const t = audio.currentTime;
    for (const [f, at, len] of kind === 'bump' ? [[85, 0, 0.16], [52, 0.03, 0.2]] : [[523, 0, 0.14], [659, 0.12, 0.14], [784, 0.24, 0.3]]) {
      const o = audio.createOscillator(), g = audio.createGain(); o.type = kind === 'bump' ? 'square' : 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0.16, t + at); g.gain.exponentialRampToValueAtTime(0.001, t + at + len); o.connect(g).connect(audio.destination); o.start(t + at); o.stop(t + at + len);
    }
  } catch { /* no sound then */ }
}

/* ---------- rounds ---------- */
function load(step = 1) {
  lotIndex = (lotIndex + step + LOTS.length) % LOTS.length; lot = LOTS[lotIndex]; world = new Stack.TrueWorld(lot); you = code = null; $('lotname').textContent = `Lot ${lotIndex + 1}`; fit();
}
function place(next) {
  id++; mode = next; car = { ...lot.start }; speed = steer = clock = codeClock = bumps = still = leg = steps = stuck = 0;
  lastHit = -9; scanning = waiting = gaveUp = false; tracker = plan = target = fog = null; dots = []; held.clear();
  post({ type: 'new', id, pose: car, obstacles: lot.obstacles }); scan();
}
function human() { demo = false; place('drive'); say('Find a free space and park in it'); show(null); }
function machine(isDemo) { place('auto'); demo = isDemo; turbo = 4; decide({ takeover: true }); if (!isDemo) show(null); ui(); }
function handOver() { if (mode !== 'drive') return; gaveUp = true; mode = 'auto'; speed = 0; turbo = 4; held.clear(); say('Okay, move over'); decide({ takeover: true }); ui(); }
function scan() { scanning = true; post({ type: 'scan', id, pose: car, t: clock, auto: mode === 'auto' }); }
function decide(extra) { waiting = true; tracker = null; post({ type: 'decide', id, pose: car, t: clock, ...extra }); }
function hear(m) {
  if (m.id !== id) return;
  if (m.map) paintFog(m);
  if (m.type === 'scan') { scanning = false; dots = m.dots; if (mode === 'auto' && !waiting && tracker && !m.clear) decide(); return; }
  waiting = false; plan = m.plan; target = m.target; leg = 0;
  if (!demo) say(m.message);
  if (plan) { tracker = new Stack.Tracker(plan); tracker.mode = m.mode; } else finish();
}
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
function finish() {
  const j = judge(lot, car), run = { parked: j.parked, time: clock, bumps, angle: j.angle, off: j.off }, byCode = mode === 'auto'; mode = 'done'; plan = null;
  if (demo) { setTimeout(() => { if (demo && mode === 'done') { load(); machine(true); } }, 1800); return; }
  if (gaveUp) gaveUp = { drove: clock - codeClock, bumps }; else if (byCode) code = run; else you = run;
  if (j.parked) noise('win'); say('');
  if (gaveUp && !j.parked) card('Even my code gave up on that one.', 'It could not find a safe way to park from there, so it stopped. Stopping beats scratching someone\'s car.', 'Try again', human, 'New lot', fresh);
  else if (gaveUp) card('See? Parked.', `You drove for ${count(Math.round(gaveUp.drove), 'second')} and bumped ${count(gaveUp.bumps, 'time')}. My code did the rest in ${count(Math.round(codeClock), 'second')} and touched nothing.`, 'Try again', human, 'New lot', fresh);
  else if (!byCode) { if (code) result(); else card('You parked!', `${count(Math.round(clock), 'second')}, ${count(bumps, 'bump')}, ${Math.round(j.angle)}° crooked. Now see how my code handles the same car park.`, 'Now watch my code', () => machine(false), 'New lot', fresh); }
  else if (!j.parked) card('No safe space, so it stopped.', 'It would rather stop than scratch someone\'s car.', 'Let me drive', human, 'New lot', fresh);
  else if (you) result(); else card('Parked. No hands.', `${count(Math.round(clock), 'second')}, nothing touched. Your turn on the same car park.`, 'Let me drive', human, 'New lot', fresh);
}
function result() {
  const fewer = you.bumps > 0, title = fewer ? 'My code wins. It hit nothing.' : you.time < code.time ? 'Okay, you beat my code. Rude.' : 'Clean, but my code was faster.';
  card(title, fewer ? 'You may have been quicker, but someone out there needs a new door.' : 'No bumps. Maybe you do not hate parking as much as I do.', 'New lot', fresh, 'Share', share);
  $('score').hidden = false; const body = $('score').tBodies[0]; body.replaceChildren();
  for (const [name, f] of [['Time', r => `${Math.round(r.time)} s`], ['Bumps', r => r.bumps], ['Crooked by', r => `${Math.round(r.angle)}°`]]) { const tr = body.insertRow(), th = document.createElement('th'); th.textContent = name; tr.append(th); for (const r of [you, code]) tr.insertCell().textContent = f(r); }
}
const fresh = () => { load(); human(); };
async function share() {
  const text = `I tried to park: ${count(Math.round(you.time), 'second')}, ${count(you.bumps, 'bump')}. Her code: ${count(Math.round(code.time), 'second')}, ${count(code.bumps, 'bump')}.`, url = location.hostname.endsWith('github.io') ? location.href : 'https://github.com/zelihaguven/ihateparking';
  try { await navigator.share({ text, url }); } catch (e) { if (e.name !== 'AbortError') navigator.clipboard?.writeText(`${text} ${url}`).then(() => { $('alt').textContent = 'Copied'; }, () => { $('alt').textContent = 'Could not copy'; }); }
}

/* ---------- interface ---------- */
let onMain, onAlt;
function card(title, text, main, a, alt, b) { $('title').textContent = title; $('text').textContent = text; $('main').textContent = main; $('alt').textContent = alt; onMain = a; onAlt = b; $('score').hidden = $('keys').hidden = true; show('card'); }
function show(which) { $('card').hidden = which !== 'card'; if (which) $('main').focus({ preventScroll: true }); ui(); }
function say(t) { if ($('say').textContent !== t) $('say').textContent = t; }
function ui() { const driving = mode === 'drive'; $('help').hidden = !driving; $('pads').hidden = !driving; $('speed').hidden = mode !== 'auto' || demo; $('speed').textContent = `${turbo}× speed`; $('stats').hidden = demo; document.body.classList.toggle('driving', !demo && mode !== 'done'); }
$('main').onclick = () => onMain(); $('alt').onclick = () => onAlt(); $('help').onclick = handOver; $('next').onclick = fresh;
$('sound').onclick = () => { sound = !sound; $('sound').textContent = sound ? 'Sound on' : 'Sound off'; $('sound').setAttribute('aria-pressed', sound); };
$('speed').onclick = () => { turbo = SPEEDS[(SPEEDS.indexOf(turbo) + 1) % 3]; ui(); };
$('how').onclick = () => { held.clear(); $('about').showModal(); }; $('close').onclick = () => $('about').close();
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'brake' };
addEventListener('keydown', e => { if (mode !== 'drive' || $('about').open) return; if (e.code === 'KeyP') handOver(); const k = KEYS[e.code]; if (k) { held.add(k); e.preventDefault(); if (document.activeElement !== document.body) document.activeElement.blur(); } });
addEventListener('keyup', e => held.delete(KEYS[e.code])); addEventListener('blur', () => held.clear());
for (const b of document.querySelectorAll('#pads button')) { b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); held.add(b.dataset.k); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => held.delete(b.dataset.k); b.oncontextmenu = e => e.preventDefault(); }

/* ---------- one step of 0.05 s ---------- */
const OUCH = { car: ['That was someone\'s car.', 'They will leave a note.', 'Insurance is calling.'], wall: ['The wall was there first.'], kerb: ['That is a kerb.'], pillar: ['Hello, pillar.'] };
function stepHuman() {
  const go = held.has('up') - held.has('down'), turn = held.has('left') - held.has('right');
  if (held.has('brake') || (go && speed * go < 0)) speed -= Math.sign(speed) * Math.min(Math.abs(speed), 7 * DT); else if (go) speed = clamp(speed + go * 2.2 * DT, -2.2, 4.2); else speed -= Math.sign(speed) * Math.min(Math.abs(speed), 1.6 * DT);
  steer += clamp(turn * VEHICLE.maxSteering - steer, -1.5 * DT, 1.5 * DT);
  const q = drive(car, speed, steer, DT), hit = world.hit(q);
  if (hit) {
    if (clock - lastHit > 1) { bumps++; noise('bump'); if (!calm) shake = 1; const list = OUCH[hit.ref.kind] || OUCH.wall; say(list[bumps % list.length]); }
    lastHit = clock; speed = 0;
  } else car = q;
  clock += DT; const j = judge(lot, car);
  target = j.overlap > 0.3 && !j.bay.occupied ? { live: j } : null;
  still = j.parked && Math.abs(speed) < 0.02 ? still + DT : 0; if (still > 0.7) finish();
}
function stepCode() {
  const cmd = tracker.command(car);
  if (!cmd) { if (tracker.mode === 'park') finish(); else decide({ arrived: true }); return; }
  const q = drive(car, cmd.speed * cmd.gear, cmd.steer, DT); steer = cmd.steer; speed = cmd.speed * cmd.gear;
  if (world.hit(q)) { if (++stuck > 3) finish(); else decide(); return; }
  leg += dist(car, q); car = q; clock += DT; codeClock += DT;
  if (++steps % 4 === 0) { if (tracker.mode === 'explore' && leg >= 6) decide(); scan(); }
}
let before = 0, owed = 0;
function frame(now) {
  const real = Math.min(0.1, (now - before) / 1000); before = now;
  if (!$('about').open) {
    if (mode === 'drive') { owed += real; for (; owed >= DT && mode === 'drive'; owed -= DT) { stepHuman(); if (++steps % 4 === 0 && !scanning) scan(); } }
    else if (mode === 'auto') { owed = Math.min(owed + real * turbo, 1); while (owed >= DT && mode === 'auto' && !waiting && !scanning && tracker) { stepCode(); owed -= DT; } }
  }
  $('clock').textContent = `${Math.round(clock)} s`; $('bumps').textContent = count(bumps, 'bump'); draw(now); requestAnimationFrame(frame);
}

/* ---------- drawing ---------- */
const fogCanvas = document.createElement('canvas'); fogCanvas.width = fogCanvas.height = N; const fogCtx = fogCanvas.getContext('2d'), fogData = fogCtx.createImageData(N, N), fogBytes = new Uint32Array(fogData.data.buffer);
function paintFog(m) { for (let k = 0; k < fogBytes.length; k++) fogBytes[k] = m.map[k] === 1 ? 0 : m.map[k] === 2 ? 0xffffe94d : 0xc8401c0a; fogCtx.putImageData(fogData, 0, 0); fog = { x: m.x0, y: m.y0 }; }
function fit() {
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1); canvas.width = W * dpr; canvas.height = H * dpr;
  const walls = lot.obstacles.filter(o => o.kind === 'wall'), ends = a => { const c = Math.cos(a), s = Math.sin(a), X = [], Y = []; for (const o of walls) for (const i of [-1, 1]) { const x = o.x + i * o.l / 2 * Math.cos(o.yaw) - 0, y = o.y + i * o.l / 2 * Math.sin(o.yaw); X.push(c * x - s * y); Y.push(-(s * x + c * y)); X.push(c * (o.x - i * o.w / 2 * Math.sin(o.yaw)) - s * (o.y + i * o.w / 2 * Math.cos(o.yaw))); Y.push(-(s * (o.x - i * o.w / 2 * Math.sin(o.yaw)) + c * (o.y + i * o.w / 2 * Math.cos(o.yaw)))); } return [Math.min(...X), Math.max(...X), Math.min(...Y), Math.max(...Y)]; };
  const best = [0, Math.PI / 2].map(e => { const a = e - lot.rotation, b = ends(a); return { a, b, k: Math.min((W - 24) / (b[1] - b[0]), (H - 90) / (b[3] - b[2])) }; }).sort((p, q) => q.k - p.k)[0];
  view = { a: best.a, b: best.b, k: Math.max(best.k, Math.min(15, W / 26)), dpr, W, H, trees: null };
  let r = lot.seed; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647, [x0, x1, y0, y1] = view.b;
  view.trees = Array.from({ length: 70 }, () => { const s = Math.floor(rnd() * 4), d = 2 + rnd() * 14, t = rnd() * 1.4 - 0.2; return { x: s < 2 ? x0 + t * (x1 - x0) : s === 2 ? x0 - d : x1 + d, y: s > 1 ? y0 + t * (y1 - y0) : s ? y1 + d : y0 - d, r: 0.9 + rnd() * 1.3 }; });
}
function camera() { // screen = matrix * world metres
  const { a, b, k, W, H, dpr } = view, c = Math.cos(a), s = Math.sin(a), fx = c * car.x - s * car.y, fy = -(s * car.x + c * car.y);
  const axis = (f, lo, hi, size, pad) => { const span = (hi - lo) * k + pad[0] + pad[1]; return span <= size ? (size + pad[0] - pad[1]) / 2 - (lo + hi) / 2 * k : clamp(size / 2 - f * k, size - pad[1] - hi * k, pad[0] - lo * k); };
  const j = shake > 0.02 ? Math.sin(shake * 40) * shake * 8 : 0; shake *= 0.88;
  const shown = !$('card').hidden, box = shown && $('card').getBoundingClientRect(), side = shown && W >= 1000; // keep the car clear of the card
  const to = [axis(fx, b[0], b[1], W, [side ? box.right + 16 : 12, 12]), axis(fy, b[2], b[3], H, [W < 700 ? 130 : 76, shown && !side ? H - box.top + 14 : W < 700 ? 190 : 14])];
  view.at = view.at ? view.at.map((v, i) => v + (to[i] - v) * (calm ? 1 : 0.14)) : to;
  const ex = view.at[0] + j, ey = view.at[1];
  return { flat: [k * dpr, 0, 0, k * dpr, ex * dpr, ey * dpr], world: [c * k * dpr, -s * k * dpr, -s * k * dpr, -c * k * dpr, ex * dpr, ey * dpr], c, s };
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); }
function onBox(o, f) { ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.yaw); f(o.l, o.w); ctx.restore(); }
function shadow(o, cam, r, d) { ctx.save(); ctx.translate(d * (cam.c - cam.s) * 0.7, d * (-cam.s - cam.c) * 0.7); ctx.fillStyle = '#0d142a55'; onBox(o, (l, w) => rr(-l / 2, -w / 2, l, w, r)); ctx.restore(); }
function carShape(o, colour, mine) {
  onBox(o, (l, w) => {
    const x = -l / 2, y = -w / 2; ctx.fillStyle = '#15181f'; for (const a of [0.14, 0.7]) for (const b of [-0.06, w - 0.16]) rr(x + l * a, y + b, l * 0.16, 0.22, 0.06);
    ctx.fillStyle = colour; rr(x, y, l, w, [0.55, 0.75, 0.75, 0.55].map(v => v * w / 1.9)); ctx.fillStyle = '#ffffff40'; rr(x + l * 0.72, y + 0.2, l * 0.2, w - 0.4, 0.3);
    ctx.fillStyle = '#1d2b3f'; rr(x + l * 0.17, y + 0.16, l * 0.55, w - 0.32, 0.4); ctx.fillStyle = colour; rr(x + l * 0.27, y + 0.24, l * 0.28, w - 0.48, 0.22);
    ctx.fillStyle = mine ? '#fff' : '#ffffff26'; rr(x + l * 0.27, mine ? -0.17 : y + 0.24, l * 0.28, mine ? 0.34 : 0.25, 0.08); if (mine) { rr(x + 0.05, -0.17, l * 0.14, 0.34, 0.05); rr(x + l * 0.75, -0.17, l * 0.23, 0.34, 0.05); }
    ctx.fillStyle = '#fff3b8'; rr(x + l - 0.2, y + 0.18, 0.17, 0.4, 0.08); rr(x + l - 0.2, -y - 0.58, 0.17, 0.4, 0.08); ctx.fillStyle = mine && speed < -0.05 ? '#fff' : '#d4152c'; rr(x + 0.03, y + 0.16, 0.13, 0.4, 0.05); rr(x + 0.03, -y - 0.56, 0.13, 0.4, 0.05);
  });
}
function draw(now) {
  const cam = camera(), { W, H, dpr, k } = view, set = m => ctx.setTransform(...m), [x0, x1, y0, y1] = view.b;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#5f9f52'; ctx.fillRect(0, 0, W * dpr, H * dpr); set(cam.flat);
  ctx.fillStyle = '#69ab5a'; for (let i = -12; i < 24; i += 2) ctx.fillRect(x0 - 60, y0 + i * 5, x1 - x0 + 120, 5);
  ctx.fillStyle = '#4d5159'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); ctx.fillStyle = '#555a62'; for (let i = 0; i < 90; i++) { const u = (i * 0.618) % 1, v = (i * 0.377) % 1; ctx.fillRect(x0 + u * (x1 - x0 - 2), y0 + v * (y1 - y0 - 1), 0.6 + u * 1.6, 0.25 + v * 0.4); }
  for (const t of view.trees) { for (const [f, d, r] of [['#2f5f3380', 0.5, 1.05], ['#3b7d3f', 0, 1], ['#4f9a4c', -0.22, 0.72], ['#6cb65c', -0.4, 0.38]]) { ctx.fillStyle = f; ctx.beginPath(); ctx.arc(t.x + d * t.r, t.y + d * t.r, t.r * r, 0, 7); ctx.fill(); } }
  set(cam.world); ctx.strokeStyle = '#eef0ee'; ctx.lineWidth = 0.11;
  for (const b of lot.bays) onBox(b, (l, w) => ctx.strokeRect(-l / 2, -w / 2, l, w));
  if (mode === 'drive' && target) onBox(target.live.bay, (l, w) => { ctx.fillStyle = target.live.parked ? '#35d07fb0' : '#ffffff45'; ctx.fillRect(-l / 2, -w / 2, l, w); });
  for (const o of lot.obstacles) shadow(o, cam, o.kind === 'car' ? 0.6 : 0.05, o.kind === 'car' ? 0.35 : 0.5);
  lot.obstacles.forEach((o, i) => { if (o.kind === 'car') return carShape(o, PAINT[(i * 7 + lot.seed) % PAINT.length]); onBox(o, (l, w) => { ctx.fillStyle = o.kind === 'pillar' ? '#ffd21f' : o.kind === 'kerb' ? '#cfd3d6' : '#e9dcc7'; ctx.fillRect(-l / 2, -w / 2, l, w); }); });
  const [cx, cy] = Stack.footprintCentre(car), me = { x: cx, y: cy, yaw: car.yaw, l: VEHICLE.length, w: VEHICLE.width };
  if (mode === 'auto' && fog) { ctx.save(); set(cam.flat); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip(); set(cam.world); ctx.imageSmoothingEnabled = false; ctx.drawImage(fogCanvas, fog.x, fog.y, N * RES, N * RES); ctx.restore(); ctx.fillStyle = '#7ffcff'; for (let i = 0; i < dots.length; i += 2) ctx.fillRect(dots[i] - 0.1, dots[i + 1] - 0.1, 0.2, 0.2); }
  if (mode === 'auto' && target) onBox({ x: target.center[0], y: target.center[1], yaw: target.yaw, l: VEHICLE.length + 0.5, w: VEHICLE.width + 0.5 }, (l, w) => { ctx.fillStyle = '#35d07f70'; ctx.fillRect(-l / 2, -w / 2, l, w); ctx.strokeStyle = '#35d07f'; ctx.lineWidth = 0.18; ctx.strokeRect(-l / 2, -w / 2, l, w); });
  if (mode === 'auto' && plan) { ctx.lineCap = 'round'; ctx.lineWidth = 0.28; for (let i = 1; i < plan.poses.length; i++) { const [ax, ay] = Stack.footprintCentre(plan.poses[i - 1]), [bx, by] = Stack.footprintCentre(plan.poses[i]); ctx.strokeStyle = plan.gears[i] < 0 ? '#ffd21f' : '#fff'; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); } }
  shadow(me, cam, 0.6, 0.35);
  if (mode === 'drive' || mode === 'auto') for (const i of [1, -1]) { ctx.save(); ctx.translate(car.x, car.y); ctx.rotate(car.yaw); ctx.translate(VEHICLE.wheelbase, i * 0.83); ctx.rotate(steer); ctx.fillStyle = '#15181f'; rr(-0.36, -0.14, 0.72, 0.28, 0.08); ctx.restore(); }
  carShape(me, '#ff3d81', true);
  if (mode === 'auto' && waiting) { set(cam.flat); const px = cam.c * cx - cam.s * cy, py = -(cam.s * cx + cam.c * cy); ctx.fillStyle = '#fff'; rr(px - 1.5, py - 4.2, 3, 1.5, 0.75); ctx.fillStyle = '#0b57c4'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(px - 0.75 + i * 0.75, py - 3.45, 0.18 + 0.1 * Math.sin(now / 130 - i), 0, 7); ctx.fill(); } }
}
addEventListener('resize', fit);
onMain = human; onAlt = () => machine(false);
load(); machine(true); requestAnimationFrame(frame);
window.GAME = { state: () => ({ mode, car, bumps, clock, codeClock, waiting, demo, lot: lot.seed, parked: judge(lot, car).parked }), put: p => { car = { ...p }; speed = 0; }, lot: () => lot };
}
