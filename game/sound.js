/* What you hear. Every sound is a piece of a real recording, cut by tools/game_art/sounds.py. */
const LOOPS = { idle: 2.4336, mid: 2.567, high: 1.7417, road: 6, skid: 0.85, city: 16, rain: 10, wiper: 7.8529 }; // seconds, from that script
const SHOTS = ['start', 'pass', 'crash', 'handbrake', 'lock', 'meow', 'horn1', 'horn2', 'horn3'], STROKES = { idle: 27.9, mid: 67, high: 85 }; // engine strokes a second in the recordings
const { abs, min, max, hypot, cos, sin, sqrt, PI } = Math, clamp = (v, a, b) => max(a, min(b, v)), ramp = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
let files = null, audio = null, ready = null, out, room, on = true, lit = 0; const wave = {}, bed = {}, cars = [];

export function fetchAll() { files ??= Object.fromEntries([...Object.keys(LOOPS), ...SHOTS].map(n => [n, fetch(`sound/${n}.mp3`).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null)])); }
const gain = (v, to) => { const g = audio.createGain(); g.gain.value = v; g.connect(to); return g; }, slide = (p, v, s = 0.08) => p.setTargetAtTime(v, audio.currentTime, s);
const filter = (type, f, to) => { const b = audio.createBiquadFilter(); b.type = type; b.frequency.value = f; b.connect(to); return b; };
function spin(name, to) { const s = audio.createBufferSource(); s.buffer = wave[name]; s.loop = true; s.loopStart = 0.1; s.loopEnd = 0.1 + LOOPS[name]; s.connect(to); s.start(0, 0.1 + Math.random() * LOOPS[name]); return s; }

/* An engine: three recordings of the same car, each played only near the speed it was recorded at. */
function motor(to) {
  const parts = Object.keys(STROKES).filter(n => wave[n]).map(n => { const g = gain(0, to); return { n, g, s: spin(n, g) }; });
  return f => parts.forEach(({ n, g, s }) => { const up = ramp(f, 38, 56), top = ramp(f, 76, 98), k = n === 'idle' ? 1 - up : n === 'mid' ? up * (1 - top) : top; slide(g.gain, sqrt(k), 0.05); slide(s.playbackRate, f / STROKES[n], 0.04); });
}
export const wake = () => { if (audio) audio.resume(); return ready ??= open(); }; // browsers allow sound only after a tap
async function open() {
  fetchAll();
  try { audio = new AudioContext(); } catch { return; }
  audio.resume(); const squash = audio.createDynamicsCompressor(); squash.threshold.value = -16; squash.ratio.value = 5; squash.connect(audio.destination); out = gain(on ? 1 : 0, squash);
  const n = audio.sampleRate, echo = audio.createBuffer(2, n, n); for (let c = 0; c < 2; c++) { const d = echo.getChannelData(c); let low = 0; for (let i = 0; i < n; i++) { low += (Math.random() * 2 - 1 - low) * 0.35; d[i] = i < n * 0.018 ? 0 : low * Math.exp(-6 * i / n); } } // houses on both sides
  room = audio.createConvolver(); room.buffer = echo; room.connect(gain(0.5, out));
  document.addEventListener('visibilitychange', () => document.hidden ? audio.suspend() : audio.resume());
  await Promise.all(Object.entries(files).map(async ([k, f]) => { const b = await f; if (b) try { wave[k] = await audio.decodeAudioData(b.slice(0)); } catch { /* the game works without it */ } }));
  const mine = gain(0, out); mine.connect(gain(0.12, room)); const dull = filter('lowpass', 900, mine); bed.engine = { g: mine, dull, run: motor(dull), f: 28, gear: 0, dip: 0, load: 0 };
  for (const k of ['road', 'skid', 'city', 'rain', 'wiper']) if (wave[k]) { const g = gain(0, out), f = filter('lowpass', 9000, g); bed[k] = { g, f, s: spin(k, f) }; }
  for (let i = 0; i < 4; i++) { const p = audio.createStereoPanner(), g = gain(0, p), f = filter('lowpass', 3000, g); p.connect(out); p.connect(gain(0.15, room)); const e = gain(0.8, f), r = gain(0.7, f); cars.push({ p, g, f, run: motor(e), road: wave.road && spin('road', r), car: null, gap: 0 }); }
}
export function mute(v) { on = !v; if (audio) slide(out.gain, on ? 1 : 0, 0.03); }
/* far: 0 is here, 1 is down the street. Far sounds are quiet, dull and mostly echo. */
export function play(name, { vol = 1, rate = 1, pan = 0, far = 0, cut = 16000, after = 0, from = 0 } = {}) {
  if (!audio || !on || !wave[name]) return; const s = audio.createBufferSource(), p = audio.createStereoPanner(), g = gain(vol * (1 - far * 0.75), p), f = filter('lowpass', min(cut, 16000 - far * 14000), g);
  s.buffer = wave[name]; s.playbackRate.value = rate; p.pan.value = clamp(pan, -1, 1); p.connect(out); g.connect(gain(0.15 + far * 0.6, room)); s.connect(f); s.start(audio.currentTime + after, from);
}
const any = (a, b) => a + Math.random() * (b - a);
export const horn = (o = {}) => play(`horn${1 + Math.floor(Math.random() * 3)}`, { vol: 0.55, rate: any(0.9, 1.1), pan: any(-0.7, 0.7), far: any(0.2, 0.8), ...o });
export const crash = hard => { const k = ramp(hard, 0.5, 5); play('crash', { vol: 0.45 + k * 0.6, rate: any(0.92, 1.1) + (1 - k) * 0.12, cut: 1400 + k * 14000 }); };
export const pass = (side, fast) => play('pass', { vol: 0.9, rate: 1.2 + ramp(fast, 5, 30) * 0.6, pan: side * 0.8, from: 0.45 });
export const parked = () => { play('handbrake', { vol: 0.9 }); play('lock', { vol: 0.8, after: 1.05 }); play('lock', { vol: 0.8, after: 1.3 }); };
export const ignition = () => wake().then(() => { play('start', { vol: 0.8 }); lit = audio ? audio.currentTime + 0.7 : 0; });
/* a phone is the one thing here that should sound electronic */
export function message() { if (!audio || !on) return; for (const [f, at] of [[1318, 0], [1760, 0.11]]) { const o = audio.createOscillator(), g = gain(0, out), t = audio.currentTime + at; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45); o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + 0.5); } }

const GEARS = [[0, 7], [5, 12], [10, 18], [16, 25.5], [23, 40]]; // metres a second
/* Called every frame. at: { x, y, yaw, v, load, brake, boost, rain, running, still }, others: cars around as { key, x, y, v } */
export function hear(at, others, dt) {
  const e = bed.engine; if (!e || !audio) return; const v = abs(at.v), T = audio.currentTime;
  let g = e.gear; while (g < 4 && v > GEARS[g][1] - (at.boost ? 0 : 1)) g++; while (g > 0 && v < GEARS[g][0]) g--; if (g > e.gear) e.dip = 0.16; e.gear = g; e.dip = max(0, e.dip - dt);
  const [a, b] = GEARS[g], want = g ? 50 + ramp(v, a, b) * (at.boost ? 62 : 44) : 28 + v * 8.5 + at.load * 5; e.f += (want - e.f) * (1 - Math.exp(-dt * 9)); e.load += ((e.dip ? 0 : at.load) - e.load) * (1 - Math.exp(-dt * 10));
  e.run(e.f); const running = at.running && T > lit; slide(e.g.gain, running ? 0.2 + e.load * 0.2 + (at.boost ? 0.1 : 0) : 0, running ? 0.08 : 0.15); slide(e.dull.frequency, 500 + e.load * 2600 + e.f * 12 + (at.boost ? 2500 : 0));
  const set = (k, vol, cut, rate) => { const o = bed[k]; if (!o) return; slide(o.g.gain, vol, 0.12); if (cut) slide(o.f.frequency, cut, 0.12); if (rate) slide(o.s.playbackRate, rate, 0.12); }, live = at.running ? 1 : 0;
  set('road', live * min(0.75, (v / 30) ** 1.5), 500 + v * (at.rain ? 260 : 130), 0.75 + v / 60); set('skid', live * (at.brake && v > 7 ? ramp(v, 7, 20) * (at.rain ? 0.12 : 0.4) : 0), 0, 0.85 + v / 90);
  set('city', at.still ? 0 : 0.5); set('rain', at.rain ? 0.55 : 0); set('wiper', at.rain && at.running ? 0.3 : 0);
  // the four nearest cars, each with its own place, distance and change of pitch as it goes by
  const near = at.still ? [] : others.map(o => ({ ...o, gap: hypot(o.x - at.x, o.y - at.y) })).filter(o => o.gap < 60).sort((p, q) => p.gap - q.gap).slice(0, 4);
  for (const c of cars) if (!near.some(o => o.key === c.car)) c.car = null;
  for (const o of near) { const c = cars.find(k => k.car === o.key) ?? cars.find(k => !k.car); if (!c) continue; const fresh = c.car !== o.key; c.car = o.key; const away = fresh ? 0 : clamp((o.gap - c.gap) / max(dt, 0.008), -60, 60); c.shift = fresh ? 1 : c.shift + (343 / (343 + away * 1.6) - c.shift) * min(1, dt * 12); c.gap = o.gap;
    const side = (sin(at.yaw) * (o.x - at.x) - cos(at.yaw) * (o.y - at.y)) / max(o.gap, 3), w = abs(o.v); slide(c.p.pan, clamp(side, -0.9, 0.9), 0.05); slide(c.g.gain, 0.8 / (1 + (o.gap / 7) ** 2) * (0.35 + ramp(w, 0, 12) * 0.65), 0.06); slide(c.f.frequency, 5000 / (1 + o.gap / 12), 0.06); c.run((30 + w * 3) * c.shift); if (c.road) slide(c.road.playbackRate, (0.7 + w / 40) * c.shift, 0.05); }
  for (const c of cars) if (!c.car) slide(c.g.gain, 0, 0.1);
}
