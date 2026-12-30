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
export const order = (all, roads) => [...all].sort((a, b) => (a.done || 1e9) - (b.done || 1e9) || (a.done ? a.seat - b.seat : progress(b, roads) - progress(a, roads))); // a tie: the same order on every screen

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
  const top = min(road.calm(r.s) * 1.05, r.boosting ? 31 : r.pace) * (1 + clamp(rush / 400, -0.1, 0.15)) * (r.on === 'cut' ? 0.9 : 1) * (1 - 1.1 * (road.slope?.(r.s) ?? 0)), safe = room >= ROOM ? top : max(0, lead + sign(room - 1.5) * sqrt(2 * 7 * abs(room - 1.5))), want = r.done ? max(0, sqrt(max(0, 2 * 7 * (finish + 34 - (r.seat % 2) * 9 - r.s)))) : min(top, safe);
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
function roads(r, { main, cut }) { // onto the short cut and off it again
  if (r.on === 'main' && r.short && r.s >= main.from && r.s < main.from + 25) { r.on = 'cut'; r.s += cut.from - main.from; r.short = false; } else if (r.on === 'cut' && r.s >= cut.to) { r.on = 'main'; r.s += main.to - cut.to; }
}
/* somebody else's car: go on as it was going, and slip towards what it last told us */
export function follow(r, dt, world) {
  const n = r.news; if (!n) return; n.age += dt; if (n.on !== r.on) { r.on = n.on; r.s = n.s; r.d = n.d; }
  const k = 1 - Math.exp(-dt * 6), s = n.s + n.v * min(n.age, 0.8), d = n.d; if (abs(s - r.s) > 30) r.s = s; r.v += (n.v - r.v) * k; const was = r.d; r.s += r.v * dt + (s - r.s) * k; r.d += (d - r.d) * k; r.lean += ((r.d - was) / max(dt, 0.005) - r.lean) * min(1, dt * 7);
  for (const c of r.on === 'main' ? world.traffic : world.parked) if (c.s > -50 && !c.hurt && abs(c.s - r.s) < 4 && abs(c.d - r.d) < 1.7) knock(c, sign(c.d - r.d) || 1);
}
export const pose = (r, { main, cut }) => { const q = (r.on === 'cut' ? cut : main).at(r.s, r.d); return { x: q.x, y: q.y, yaw: q.yaw + Math.atan2(r.lean, max(6, r.v)) * 0.9 }; };
