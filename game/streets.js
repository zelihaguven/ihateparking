/* The street where the car has to park: parked cars, a few free spaces, bollards in front of the square
 * and the traffic you are holding up behind you. x runs along the street. */
(function (root) {
'use strict';
const S = typeof module !== 'undefined' ? require('./stack.js') : root.Stack;
const HALF = 6, LENGTH = 66, KERB = 0.25;
const random = seed => { let r = seed * 48271 % 2147483647; return () => (r = r * 16807 % 2147483647) / 2147483647; };
/* room: metres of kerb per car. free: how many spaces are empty.
 * hard: 0 for an ordinary street, 1 for one short gap, 2 for one short gap with a double-parked car across from it.
 * extra: { row, rain, rival }: cars parked nose to the kerb, rain, and a taxi that wants a space too. */
function street(seed, room, free, hard = 0, extra = {}) {
  const lot = extra.row ? row(seed, room, free) : parallel(seed, room, free, hard);
  Object.assign(lot, extra); if (extra.rival) lot.rival = rival(lot); return lot;
}
const kerb = side => ({ kind: 'kerb', x: LENGTH / 2 - 8, y: side * (HALF + KERB / 2), l: LENGTH + 16, w: KERB, yaw: 0 });
function parallel(seed, room, free, hard) {
  const rnd = random(seed + 11), obstacles = [], bays = [], w = 2.35, all = [];
  for (const side of [1, -1]) {
    obstacles.push(kerb(side));
    for (let x = 7 + rnd() * 3; x + room < LENGTH - 5; x += room) all.push({ kind: 'parallel', x: x + room / 2, y: side * (HALF - w / 2), l: room, w, yaw: side > 0 ? Math.PI : 0, occupied: true });
  }
  // Free spaces need a car on both sides, and none may touch another free one.
  const picks = all.filter((b, i) => all[i - 1]?.y === b.y && all[i + 1]?.y === b.y && b.x > 16 && (!hard || b.x < 40));
  while (free > 0 && picks.length) { const b = picks.splice(Math.floor(rnd() * picks.length), 1)[0]; if (all.some(o => !o.occupied && o.y === b.y && Math.abs(o.x - b.x) < room * 2.5)) continue; b.occupied = false; free--; }
  for (const b of all) { bays.push(b); if (b.occupied) obstacles.push({ kind: 'car', x: b.x + (rnd() - 0.5) * 0.3, y: b.y + (rnd() - 0.5) * 0.16, l: 4.2 + rnd() * 0.45, w: 1.78 + rnd() * 0.12, yaw: b.yaw + (rnd() - 0.5) * 0.05 }); }
  if (hard === 2) { const b = all.find(o => !o.occupied); obstacles.push({ kind: 'car', x: b.x + 1 + rnd() * 3, y: -Math.sign(b.y) * (HALF - w - 1.05), l: 4.4, w: 1.85, yaw: b.y > 0 ? 0 : Math.PI }); }
  return ends(seed, obstacles, bays);
}
/* One side parks nose to the kerb. Nobody parks on the other side, so 7 m stay free to turn in.
 * The pavement is wide before and after the row: without that, my code once parked beside the last car, where no space is painted. */
function row(seed, room, free) {
  const rnd = random(seed + 11), obstacles = [kerb(1), kerb(-1)], all = [], l = 5;
  for (let x = 8 + rnd() * 3; x < LENGTH - 8; x += room) all.push({ kind: 'row', x, y: HALF - l / 2, l, w: room, yaw: Math.PI / 2, occupied: true });
  for (const [a, b] of [[-LENGTH / 4, all[0].x - room / 2 - 0.1], [all[all.length - 1].x + room / 2 + 0.1, LENGTH + 8]]) obstacles.push({ kind: 'kerb', x: (a + b) / 2, y: HALF - l / 2, l: b - a, w: l, yaw: 0 });
  const picks = all.filter((b, i) => i > 3 && i < all.length - 4);
  while (free > 0 && picks.length) { const b = picks.splice(Math.floor(rnd() * picks.length), 1)[0]; if (all.some(o => !o.occupied && Math.abs(o.x - b.x) < room * 2.5)) continue; b.occupied = false; free--; }
  for (const b of all) if (b.occupied) { const back = rnd() < 0.3 ? Math.PI : 0, off = (rnd() - 0.5) * 0.3, e = (rnd() - 0.5) * 0.14, c = Math.cos(b.yaw), s = Math.sin(b.yaw); obstacles.push({ kind: 'car', x: b.x + c * off - s * e, y: b.y + s * off + c * e, l: 4.2 + rnd() * 0.4, w: 1.78 + rnd() * 0.12, yaw: b.yaw + back + (rnd() - 0.5) * 0.04 }); }
  return ends(seed, obstacles, all, -2.2, [-0.2, -2.5, -4.8]);
}
/* The taxi's way into one of the free spaces, worked out backwards: out of the space, then straight to the far end.
 * Returns the space, the poses 0.1 m apart and where it stops to change gear, or null if there is no clean way in. */
function rival(lot) {
  const world = new S.TrueWorld(lot);
  for (const bay of lot.bays.filter(b => !b.occupied).sort((a, b) => b.x - a.x)) {
    const yaw = bay.kind === 'row' ? -bay.yaw : bay.yaw, home = { x: bay.x - S.AXLE_TO_CENTRE * Math.cos(yaw), y: bay.y - S.AXLE_TO_CENTRE * Math.sin(yaw), yaw }; // always backwards in
    if (bay.y < 0) continue; // it would have to come from behind you
    for (const first of [0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.8, 3.2]) for (const lock of [0.52, 0.48, 0.44]) {
      const way = [home], go = (dir, steer, n) => { for (let i = 0; i < n; i++) way.push(S.drive(way[way.length - 1], dir, steer, 0.1)); }, arc = angle => Math.round(angle / (0.1 * Math.tan(lock) / S.VEHICLE.wheelbase));
      if (bay.kind === 'parallel') { const a = 0.55 + first * 0.18; go(1, lock, arc(a)); go(1, -lock, arc(a)); } else { go(1, 0, first * 10); go(1, -lock, arc(Math.PI / 2)); }
      const turn = way.length, p = way[turn - 1]; if (Math.abs(S.wrap(p.yaw - Math.PI)) > 0.06) continue;
      for (let x = p.x + 0.1; x < 58; x += 0.1) way.push({ x, y: p.y, yaw: Math.PI });
      if (way.every(q => !world.hit(q, 0.06))) return { bay: lot.bays.indexOf(bay), way: way.reverse(), turn: way.length - turn };
    }
  }
  return null;
}
/* The taxi got it: from now on that space is a parked car like any other. */
function taken(lot) {
  const b = lot.bays[lot.rival.bay]; b.occupied = true; lot.obstacles.push({ kind: 'taxi', x: b.x, y: b.y, l: 4.4, w: 1.85, yaw: b.kind === 'row' ? -b.yaw : b.yaw, rival: true });
}
function ends(seed, obstacles, bays, y0 = 0, queue = [-1.75, 1.75]) {
  for (let y = -HALF + 0.75; y < HALF; y += 1.5) obstacles.push({ kind: 'pillar', x: LENGTH - 2, y, l: 0.3, w: 0.3, yaw: 0 });
  for (const y of queue) obstacles.push({ kind: 'taxi', x: -9, y, l: 4.5, w: 1.85, yaw: 0 });
  return { seed, start: { x: 10, y: y0, yaw: 0 }, obstacles, bays, rotation: 0 };
}
/* [seed, metres of kerb per car, free spaces, hard, extra]. Picked for being awkward for people and reliable for my code: see README.md. */
const ROUNDS = [[31, 5.7, 1, 1], [11, 2.5, 2, 0, { row: true }], [4, 6.8, 3, 0, { rival: true }], [40, 5.7, 1, 2], [9, 2.5, 2, 0, { row: true, rain: true }], [1, 6.5, 3, 0, { rival: true }],
  [45, 5.5, 1, 2], [5, 2.5, 2, 0, { row: true, rival: true }], [63, 5.7, 1, 2, { rain: true }], [34, 5.7, 1, 2], [10, 2.5, 2, 0, { row: true, rival: true, rain: true }]];
const T = { street, taken, ROUNDS, HALF, LENGTH };
if (typeof module !== 'undefined') module.exports = T; else root.Streets = T;
})(typeof self !== 'undefined' ? self : this);
