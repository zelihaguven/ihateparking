/* The race: four cars, one road, first to the line. No picture here and no network.
 * A racer is on the main road or on the short cut: s metres along it, d metres left of its middle. */
const { abs, min, max, sqrt, sign, random } = Math, clamp = (v, a, b) => max(a, min(b, v));
export const SEATS = 4, WAIT = 7, COUNT = 3; // cars, seconds for others to join, seconds of countdown
export const NTH = ['1st', '2nd', '3rd', '4th'];
/* pace: metres a second on a free road. nerve: how small a gap is good enough. short: how often it takes the short cut. */
export const CREW = [
  { name: 'Big Bro', pace: 24.5, nerve: 1.9, short: 0.35, turbo: 1 },
  { name: 'Auntie', pace: 23, nerve: 2.5, short: 0, turbo: 0.35 },
  { name: 'Courier', pace: 23.5, nerve: 2.05, short: 1, turbo: 0.6 },
];
/* two rows of two, everybody behind the line */
export const slot = (seat, from) => ({ s: from - (seat >> 1) * 8, d: seat % 2 ? -4.55 : -1.65 });
export const racer = (seat, from, who) => ({ seat, on: 'main', ...slot(seat, from), v: 0, lean: 0, boost: 0.3, boosting: false, think: 0, sore: 0, done: 0, short: random() < (who.short ?? 0), ...who });

/* how far along the race a place on either road is, measured on the main road */
export const progress = (r, { main, cut }) => r.on === 'main' ? r.s : r.s < cut.from ? r.s : r.s > cut.to ? r.s - cut.to + main.to : main.from + (r.s - cut.from) / (cut.to - cut.from) * (main.to - main.from);
export const order = (all, roads) => [...all].sort((a, b) => !!(a.left && !a.done) - !!(b.left && !b.done) || (a.done || 1e9) - (b.done || 1e9) || (a.done ? 0 : Math.round(progress(b, roads) * 2) - Math.round(progress(a, roads) * 2)) || a.seat - b.seat); // a tie: the same order on every screen. Who has lost the connection keeps its place, who has left is last

/* everything on this racer's road that it could run into: { s, d, v along the road, it } */
function around(r, { traffic, parked }, all) {
  const list = r.on === 'main' ? traffic.filter(c => c.s > -50 && !c.hurt).map(c => ({ s: c.s, d: c.d + (c.off ?? 0), v: c.v * c.dir, it: c })) : parked.filter(c => !c.hurt).map(c => ({ s: c.s, d: c.d + (c.off ?? 0), v: 0, it: c }));
  for (const o of all) if (o !== r && o.on === r.on && !o.done) list.push({ s: o.s, d: o.d, v: o.v, racer: o });
  return list;
}
const ROOM = 90;
export function drive(r, dt, world, all, rush = 0) { // rush: metres behind (+) or ahead (-) of the people in the race
  const { main, cut, finish } = world, road = r.on === 'cut' ? cut : main, near = around(r, world, all).filter(o => o.s > r.s - 9 && o.s < r.s + ROOM);
  r.sore = max(0, r.sore - dt); r.think -= dt;
  if (r.think <= 0) { // which lane has the most road left?
    r.think = 0.22 + random() * 0.15; const wide = road.half(r.s + 12) - 1.3, lanes = r.on === 'cut' ? [-1.7, -0.6, 0.6, 1.7].filter(d => abs(d) <= wide) : [-4.55, -1.65, 1.65]; let best = -1e9;
    for (const d of lanes) {
      let free = ROOM; for (const o of near) if (abs(o.d - d) < r.nerve + 0.15) { const e = o.s - r.s; if (e > -5.5 && e < 5) free = min(free, abs(o.d - r.d) < 2 ? 6 : -20); else if (e > 0) free = min(free, o.v < 0 ? e * r.v / (r.v - o.v + 1) - 6 : o.v > r.v ? ROOM : e * (1 + o.v / 30)); }
      const worth = free - abs(d - r.d) * 4 - (d > 0 && r.on === 'main' ? 16 : 0) - (r.on === 'main' && r.short && r.s > main.from - 140 && r.s < main.from ? abs(d + 4.55) * 5 : 0); if (worth > best) { best = worth; r.lane = d; }
    }
  }
  let room = ROOM, lead = 0; for (const o of near) { const e = o.s - r.s - 4.7; if (e > -2 && abs(o.d - r.d) < 1.95 && e < room) { room = e; lead = o.v; } }
  r.boost = min(1, r.boost + dt * 0.05 * r.turbo); if (r.boosting && (r.boost <= 0.02 || room < 25)) r.boosting = false; else if (!r.boosting && r.boost > 0.45 && room > 70 && r.v > 18) r.boosting = true; if (r.boosting) r.boost -= dt / 3;
  const top = min(road.calm(r.s) * 1.05, r.boosting ? 31 : r.pace) * (1 + clamp(rush / 400, -0.1, 0.15)) * (r.on === 'cut' ? 0.9 : 1) * (1 - 2 * (road.slope?.(r.s) ?? 0)), safe = room >= ROOM ? top : max(0, lead + sign(room - 1.5) * sqrt(2 * 7 * abs(room - 1.5))), want = r.done ? max(0, sqrt(max(0, 2 * 7 * (finish + 34 - (r.seat % 2) * 9 - r.s)))) : min(top, safe);
  r.v += clamp(want - r.v, -15 * dt, (r.boosting ? 11 : r.v < 14 ? 7 : 4) * dt); r.v = max(0, r.v);
  const wide = road.half(r.s) - 1.05; let aim = clamp(r.lane ?? r.d, -wide, wide); // never into a car that is level with us
  for (const o of near) { const e = o.s - r.s, reach = 5.4 + abs(o.v - r.v) * 0.25; if (abs(e) < reach && (o.d - r.d) * (aim - r.d) > 0 && abs(o.d - r.d) < abs(aim - r.d) + 2) { const gap = abs(o.d - r.d) - 2.05, to = r.d + sign(aim - r.d) * gap; aim = aim > r.d ? min(aim, to) : max(aim, to); } }
  const slide = clamp((aim - r.d) * 2.2, -1, 1) * min(4.2, max(r.v, r.done ? 0 : 3) * 0.24); r.lean += (slide - r.lean) * min(1, dt * 7);
  r.d = clamp(r.d + r.lean * dt, -wide, wide); r.s += r.v * dt; roads(r, world);
  for (const o of near) if (o.it && !r.sore && !o.it.hurt && abs(o.s - r.s) < 4.2 && abs(o.d - r.d) < 1.8) { const side = sign(o.d - r.d) || 1, out = abs(o.d - side * 2.15) > wide ? -side : side; r.sore = 1; r.v *= 0.45; r.lane = o.d - out * 2.15; r.lean = -out * 4.2; r.think = 0.6; knock(o.it, out); } // round it, not through it
}
/* a car that was hit is pushed a little to one side (1: left of the road) and stops. It stays in one piece and on the road */
export function knock(c, side) { if (c.parked) side = sign(c.d); /* towards its wall, never into the street */ c.hurt = 1.2; c.way = 0; c.slip = side * 2.4; c.twist = side * 0.05; c.near = 0; c.halt = 0.6; }
/* where a car stands across the road: its lane, and off metres beside it after a push or during a change of lane. Called for every car at every step */
export function settle(c, dt, half) {
  if (!(dt > 0)) return; // two frames with the same time
  c.hurt = max(0, (c.hurt || 0) - dt); c.off ||= 0; c.slip = (c.slip || 0) * Math.exp(-5 * dt); c.twist = (c.twist || 0) * Math.exp(-4 * dt); let v = c.slip;
  if (!c.hurt && !c.parked) v -= sign(c.off) * min(abs(c.off) / dt, clamp(abs(c.off) * 1.6, 0.3, 2.2) * min(1, c.v / 4)); // back to the lane, as fast as wheels allow
  const edge = max(abs(c.d), half - 1), was = c.off; c.off = clamp(c.off + v * dt, -edge - c.d, edge - c.d); c.lean = (c.off - was) / dt; const to = clamp(Math.atan2(c.lean, max(6, abs(c.v || 0))), -0.2, 0.2) * (c.dir < 0 ? -1 : 1) + c.twist; c.turn = (c.turn || 0) + (to - (c.turn || 0)) * min(1, dt * 7);
}
/* flashing the lights: the car ahead moves over if the other lane is free. Returns whether it did */
export function moveOver(c, others) {
  const to = c.d < -3 ? -1.65 : -4.55; if (others.some(o => o !== c && abs(o.s - c.s) < 10 && abs(o.d + (o.off ?? 0) - to) < 2)) return false;
  c.off = (c.off || 0) + c.d - to; c.d = to; return true;
}
/* the same traffic for everybody in a race: car k of lane d follows a timetable that starts with the race. t may be negative: before the start */
export const FLOW = d => (abs(d) < 3 ? 12.5 : 10.5), timetable = (d, k, t) => k * 46 + (Math.imul(k * 31 + (d * 100 | 0), 0x9E3779B1) >>> 0) % 1000 / 50 - sign(d) * FLOW(d) * t;
export function dueCars(d, t, low, high, from) { // the cars of one lane between two places
  const out = [], shift = timetable(d, 0, t) - timetable(d, 0, 0); for (let k = Math.floor((low - shift) / 46) - 1; k * 46 + shift < high; k++) { const s = timetable(d, k, t), first = timetable(d, k, 0); if (s > low && s < high && !(d < 0 && first > from - 35 && first < from + 75)) out.push({ d, k, s }); } return out; // nobody stands on the grid
}
function roads(r, { main, cut }) { // onto the short cut and off it again
  if (r.on === 'main' && r.short && r.s >= main.from && r.s < main.from + 25) { r.on = 'cut'; r.s += cut.from - main.from; r.short = false; } else if (r.on === 'cut' && r.s >= cut.to) { r.on = 'main'; r.s += main.to - cut.to; }
}
/* ---------- somebody else's car ----------
 * What it told us is a little old. From how old it is follows where the car must be now; so it is drawn where it really is.
 * When the next word comes and says something else, the car does not jump: the difference (r.off) melts away. */
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), lean = r => Math.atan2(r.lean, max(6, r.v)) * 0.9;
export const news = r => [r.on === 'cut' ? 1 : 0, +r.s.toFixed(2), +r.d.toFixed(2), +(r.v * Math.cos(r.yaw ?? 0)).toFixed(2), +(r.yaw ?? lean(r)).toFixed(3), +r.done.toFixed(2)];
function reckon(n, now, { main, cut }) {
  const road = n.on === 'cut' ? cut : main, age = max(-200, now - n.at) / 1000, hold = n.done ? 0.3 : 1.2, roll = n.done ? 0.8 : 5, late = Math.exp(min(0, hold - age) / roll), go = min(age, hold) + roll * (1 - late), a = min(age, 0.4), slower = n.v > 0 ? max(n.pull, -n.v / 0.4) : 0; // nothing heard for a while: it goes on, slower and slower; behind the finish it stops soon
  const s = min(road.length ?? 1e9, n.s + n.v * go + slower * a * (go - a / 2)), wide = max(road.half(s) - 1, abs(n.d)), d = clamp(n.d + n.side * min(age, 0.3), -wide, wide), q = road.at(s, d); return { on: n.on, s, d, v: age > hold ? n.v * late : max(0, n.v + slower * a) || min(0, n.v), x: q.x, y: q.y, yaw: q.yaw + n.yaw };
}
const less = (a, b) => a * b <= 0 ? 0 : abs(a) < abs(b) ? a : b;
export function hear(r, n, now, world) {
  const o = r.news, gap = o ? (n.at - o.at) / 1000 : 0; if (o && gap <= 0) return; const same = o && o.on === n.on && gap > 0.02 && gap < 0.5; const pull = same ? (n.v - o.v) / gap : 0; n.pull = pull < -25 ? 0 : clamp(pull, -16, 11); /* a bump, not the brakes: that is over */ n.side = !same ? 0 : gap < 0.06 ? o.side : abs(n.yaw) > 0.5 && abs(n.yaw) < 2.6 ? clamp((n.d - o.d) / gap, -15, 15) : less((n.d - o.d) / gap, n.v * Math.tan(clamp(n.yaw, -0.5, 0.5))); // it goes on sideways only if it points there: a push is over at once
 
  if (r.p) { const is = reckon(n, now, world), was = o ? reckon(o, now, world) : { ...r.p, x: r.p.x - (r.off?.x ?? 0), y: r.p.y - (r.off?.y ?? 0) }, x = (r.off?.x ?? 0) + was.x - is.x, y = (r.off?.y ?? 0) + was.y - is.y; r.off = Math.hypot(x, y) > 40 ? null : { x, y, yaw: wrap((r.off?.yaw ?? 0) + was.yaw - is.yaw) }; }
  r.news = n;
}
export function follow(r, now, world) {
  const q = reckon(r.news, now, world); Object.assign(r, { on: q.on, s: q.s, d: q.d, v: q.v, yaw: r.news.yaw });
  if (r.on === 'cut') { for (const c of world.parked) if (!c.hurt && abs(c.s - r.s) < 4 && abs(c.d - r.d) < 1.7) knock(c, 1); return; }
  for (const c of world.traffic) { const side = c.d + (c.off ?? 0) - r.d; if (c.s > -50 && abs(c.s - r.s) < 5.5 && abs(side) < 2) { c.slip = (sign(side) || 1) * 5; c.hurt = max(c.hurt || 0, 0.3); } } // on its own screen it went round this car or pushed it: here the car makes way
}
export function pose(r, { main, cut }, dt = 0) {
  const q = (r.on === 'cut' ? cut : main).at(r.s, r.d), o = r.off, p = { x: q.x, y: q.y, yaw: q.yaw + (r.news ? r.yaw : lean(r)) }; if (!o) return p;
  const k = Math.exp(-5 * dt), c = Math.cos(p.yaw), s = Math.sin(p.yaw), melt = (e, pace) => e * max(k, 1 - (pace + max(0, abs(e) - 4) * 1.5) * dt / max(abs(e), 1e-6)), a = melt(o.x * c + o.y * s, min(6, 1.5 + abs(r.v) * 0.6)), b = melt(o.y * c - o.x * s, r.news && abs(Math.sin(r.yaw)) > 0.4 ? 8 : min(2.5, 1 + abs(r.v) * 0.2)); o.x = a * c - b * s; o.y = a * s + b * c; o.yaw *= k; // never faster than a car could do it, and never backwards while it drives on
  if (Math.hypot(o.x, o.y) < 0.01 && abs(o.yaw) < 0.002) r.off = null; return { x: p.x + o.x, y: p.y + o.y, yaw: p.yaw + o.yaw };
}
