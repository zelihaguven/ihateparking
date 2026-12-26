/* The street near Taksim where the car has to park: parked cars on both kerbs, a few free spaces,
 * bollards in front of the square and the traffic you are holding up behind you. x runs along the street. */
(function (root) {
'use strict';
const HALF = 6, LENGTH = 66, KERB = 0.25;
const random = seed => { let r = seed * 48271 % 2147483647; return () => (r = r * 16807 % 2147483647) / 2147483647; };
/* room: metres of kerb per car. free: how many spaces are empty.
 * hard: 0 for an ordinary street, 1 for one short gap, 2 for one short gap with a double-parked car across from it. */
function street(seed, room, free, hard = 0) {
  const rnd = random(seed + 11), obstacles = [], bays = [], w = 2.35, all = [];
  for (const side of [1, -1]) {
    obstacles.push({ kind: 'kerb', x: LENGTH / 2 - 8, y: side * (HALF + KERB / 2), l: LENGTH + 16, w: KERB, yaw: 0 });
    for (let x = 7 + rnd() * 3; x + room < LENGTH - 5; x += room) all.push({ kind: 'parallel', x: x + room / 2, y: side * (HALF - w / 2), l: room, w, yaw: side > 0 ? Math.PI : 0, occupied: true });
  }
  // Free spaces need a car on both sides, and none may touch another free one.
  const picks = all.filter((b, i) => all[i - 1]?.y === b.y && all[i + 1]?.y === b.y && b.x > 16 && (!hard || b.x < 40));
  while (free > 0 && picks.length) { const b = picks.splice(Math.floor(rnd() * picks.length), 1)[0]; if (all.some(o => !o.occupied && o.y === b.y && Math.abs(o.x - b.x) < room * 2.5)) continue; b.occupied = false; free--; }
  for (const b of all) { bays.push(b); if (b.occupied) obstacles.push({ kind: 'car', x: b.x + (rnd() - 0.5) * 0.3, y: b.y + (rnd() - 0.5) * 0.16, l: 4.2 + rnd() * 0.45, w: 1.78 + rnd() * 0.12, yaw: b.yaw + (rnd() - 0.5) * 0.05 }); }
  if (hard === 2) { const b = all.find(o => !o.occupied); obstacles.push({ kind: 'car', x: b.x + 1 + rnd() * 3, y: -Math.sign(b.y) * (HALF - w - 1.05), l: 4.4, w: 1.85, yaw: b.y > 0 ? 0 : Math.PI }); }
  for (let y = -HALF + 0.75; y < HALF; y += 1.5) obstacles.push({ kind: 'pillar', x: LENGTH - 2, y, l: 0.3, w: 0.3, yaw: 0 });
  for (const y of [-1.75, 1.75]) obstacles.push({ kind: 'taxi', x: -9, y, l: 4.5, w: 1.85, yaw: 0 });
  return { seed, start: { x: 10, y: 0, yaw: 0 }, obstacles, bays, rotation: 0 };
}
/* [seed, metres of kerb per car, free spaces, hard]. Picked for being awkward for people and reliable for my code: see README.md. */
const ROUNDS = [[31, 5.7, 1, 1], [40, 5.7, 1, 2], [18, 6.5, 3], [45, 5.5, 1, 2], [34, 5.7, 1, 2], [9, 6.8, 3], [63, 5.7, 1, 2], [8, 6.5, 3]];
const T = { street, ROUNDS, HALF, LENGTH };
if (typeof module !== 'undefined') module.exports = T; else root.Streets = T;
})(typeof self !== 'undefined' ? self : this);
