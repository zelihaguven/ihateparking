/* What to do next (mission.py), ported: explore, inspect a gap, park, recover, or stop and say so. */
(function (root) {
'use strict';
const node = typeof module !== 'undefined', S = node ? require('./stack.js') : root.Stack, D = node ? require('./detector.js') : root.Detector;
const { PI, RES, N, FREE, UNKNOWN, OCCUPIED, HL, HW, AXLE_TO_CENTRE, rad, wrap, hyp, dist, pose, Grid, MapWorld, distanceField, plan, PARK_PLANNER, EXPLORE_PLANNER, RECOVERY_PLANNER } = S;
const { near } = D, PARK_MARGIN = 0.15, EXPLORE_MARGIN = 0.3, ESCAPE_MARGIN = 0.03, ROOMY = 2.4;
const TURNS = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
const centred = (x, y, h) => pose(x - AXLE_TO_CENTRE * Math.cos(h), y - AXLE_TO_CENTRE * Math.sin(h), wrap(h));
const facing = (world, x, y, h, turns) => { for (const t of turns) { const q = centred(x, y, h + rad(t)); if (!world.collides(q)) return q; } return null; };

class Brain {
  constructor(start) { this.grid = new Grid(start.x, start.y); this.reset(); }
  /* Forget the decisions, keep the map: used when the car takes over from a person. */
  reset() { Object.assign(this, { mode: 'decide', plan: null, target: null, rejections: [], unreachable: [], visits: new Map(), exhausted: [], inspected: [], staged: [], recoveries: 0, idle: 0, escapes: 0, message: '' }); }
  see(scan) { this.grid.integrate(scan); }
  arrived() { this.recoveries = this.escapes = 0; this.rejections = []; }
  /* Is the rest of the plan still free of everything seen so far? Checked with the margin it was
   * planned with: mission.py always uses the exploring margin, which refuses its own escape routes.
   * Here people hand over the car in much tighter spots than a mission ever starts in. */
  planClear(p, t) {
    if (!this.plan) return true;
    const pts = this.plan.poses, margin = this.margin - 0.05;
    let i = 0, run = 0; pts.forEach((q, j) => { if (dist(q, p) < dist(pts[i], p)) i = j; });
    for (; i + 1 < pts.length; i++) {
      run += dist(pts[i], pts[i + 1]);
      if (this.grid.touches(pts[i + 1], margin)) { if (this.mode === 'park') this.rejections.push([this.target.center, t]); return false; }
      if (run > 5) break;
    }
    return true;
  }
  go(mode, pl, message, margin = mode === 'park' ? PARK_MARGIN : EXPLORE_MARGIN) { this.margin = margin; this.mode = mode; this.plan = pl; this.message = message; return { mode, plan: pl, message, target: mode === 'park' ? this.target : null }; }
  decide(p, t) {
    this.grid.recentre();
    const { grid } = this, states = grid.states(), seen = new MapWorld(grid, PARK_MARGIN, true, states), hopeful = new MapWorld(grid, EXPLORE_MARGIN, false, states), full = hopeful.withMargin(PARK_MARGIN);
    this.target = null;
    if (full.collides(p) && this.escapes < 3) {
      this.escapes++;
      // A person may have left it touching something: shrink the margin until the car can move at all.
      // The simulator still stops it before real contact.
      const margin = [ESCAPE_MARGIN, 0, -0.04, -0.08, -0.12, -0.16].find(m => !hopeful.withMargin(m).collides(p));
      const pl = margin !== undefined && this.openSpace(hopeful.withMargin(margin), full, p); if (pl) return this.go('explore', pl, 'Too close to something. Easing away first', margin);
    }
    const rejected = this.rejections.filter(r => t - r[1] < 20).map(r => r[0]), far = (c, list, d) => list.every(o => near(c, o) > d);
    const bays = D.detect(grid, false, states).filter(b => far(b.center, rejected, 1.5)).sort((a, b) => near(a.center, [p.x, p.y]) - near(b.center, [p.x, p.y]));
    for (const bay of bays.slice(0, 3)) {
      let best = null;
      for (const h of D.headings(bay)) {
        const goal = D.goalPose(bay, h); if (seen.collides(goal)) continue;
        const pl = plan(seen, p, goal, PARK_PLANNER, best && best.exact ? best.cost : Infinity); if (!pl) continue;
        const end = pl.poses[pl.poses.length - 1]; if (dist(end, goal) > 0.25 || Math.abs(wrap(end.yaw - goal.yaw)) > rad(5)) continue;
        if (!best || (pl.exact && !best.exact) || (pl.exact === best.exact && pl.cost < best.cost)) best = pl;
      }
      if (best) { this.target = bay; this.idle = 0; return this.go('park', best, 'Found a safe bay. Parking'); }
      if (bay.row === 'end_to_end' && far(bay.center, this.staged, 1.5)) {
        const stage = this.staging(seen, bay), pl = stage && plan(full, p, stage, EXPLORE_PLANNER) && plan(hopeful, p, stage, EXPLORE_PLANNER);
        if (pl) { this.staged.push(bay.center); return this.go('stage', pl, 'Parallel bay. Pulling up alongside to reverse in'); }
      }
      this.rejections.push([bay.center, t]);
    }
    const look = this.inspection(states, hopeful, p, rejected); if (look) { this.idle = 0; return this.go('inspect', look, 'That gap looks promising. Going to check it'); }
    for (let i = 0; i < 6; i++) {
      const f = this.frontier(states, hopeful, p, [...this.unreachable, ...this.exhausted]); if (!f) break;
      if (!f.goal) { this.unreachable.push(f.at); continue; }
      let pl = plan(hopeful, p, f.goal, EXPLORE_PLANNER);
      if (!pl) { const w = this.waypoint(hopeful, p, f.goal); if (w) pl = plan(hopeful, p, w, EXPLORE_PLANNER); }
      if (!pl) { this.unreachable.push(f.at); continue; }
      this.idle = 0; this.unreachable = [];
      const key = f.at.map(v => Math.round(v / 2.5)).join(), n = (this.visits.get(key) || 0) + 1; this.visits.set(key, n); if (n >= 3) this.exhausted.push(f.at);
      return this.go('explore', pl, 'No safe bay yet. Exploring');
    }
    if (this.idle < 3 && this.recoveries < 3) {
      this.recoveries++; this.idle++;
      const w = hopeful.collides(p) ? hopeful.withMargin(ESCAPE_MARGIN) : hopeful, f = this.frontier(states, w, p, []);
      const pl = (f && f.goal && plan(w, p, f.goal, RECOVERY_PLANNER)) || this.openSpace(w, w, p);
      if (pl) { this.unreachable = []; return this.go('explore', pl, 'Boxed in. Making some room', w.margin); }
    }
    return this.go('stopped', null, 'I found no safe bay, so I stopped');
  }
  staging(world, bay) {
    for (const h of D.headings(bay)) {
      const goal = D.goalPose(bay, h); if (world.collides(goal)) continue;
      const u = [Math.cos(h), Math.sin(h)];
      for (const a of [5.5, 6.5]) for (const l of [2.2, 2.6, 3]) for (const s of [1, -1]) {
        const q = centred(bay.center[0] + u[0] * a - u[1] * l * s, bay.center[1] + u[1] * a + u[0] * l * s, h);
        if (!world.collides(q) && plan(world, q, goal, PARK_PLANNER)) return q;
      }
    }
    return null;
  }
  inspection(states, world, p, rejected) {
    const gaps = D.detect(this.grid, true, states).filter(g => g.row === 'side_by_side' && [...this.inspected, ...rejected].every(o => near(g.center, o) > 1.5)).sort((a, b) => near(a.center, [p.x, p.y]) - near(b.center, [p.x, p.y]));
    for (const g of gaps.slice(0, 2)) {
      this.inspected.push(g.center); const d = HL + 3.5, q = facing(world, g.center[0] - d * Math.cos(g.yaw), g.center[1] - d * Math.sin(g.yaw), g.yaw, [0, 90, -90]);
      const pl = q && plan(world, p, q, EXPLORE_PLANNER); if (pl) return pl;
    }
    return null;
  }
  gain(states, x, y) { // unknown cells a scan from here would reveal
    const got = new Set();
    for (let i = 0; i < 180; i++) { const c = Math.cos(i * PI / 90), s = Math.sin(i * PI / 90); for (let d = RES; d < 25; d += RES) { const k = this.grid.index(x + c * d, y + s * d); if (k < 0 || states[k] === OCCUPIED) break; if (states[k] === UNKNOWN) got.add(k); } }
    return got.size;
  }
  frontier(states, world, p, avoid) { // the viewpoint revealing most per metre driven
    const { grid } = this, mark = new Uint8Array(N * N), groups = [];
    for (let r = 1; r < N - 1; r++) for (let c = 1; c < N - 1; c++) { const k = r * N + c; if (states[k] === FREE && (!states[k - 1] || !states[k + 1] || !states[k - N] || !states[k + N])) mark[k] = 1; }
    for (let k = 0; k < mark.length; k++) if (mark[k]) {
      const g = [k]; mark[k] = 0;
      for (let i = 0; i < g.length; i++) for (const d of [-N - 1, -N, -N + 1, -1, 1, N - 1, N, N + 1]) if (mark[g[i] + d]) { mark[g[i] + d] = 0; g.push(g[i] + d); }
      groups.push(g);
    }
    groups.sort((a, b) => b.length - a.length);
    const roomy = []; for (let k = 0; k < world.distance.length; k++) if (world.distance[k] >= ROOMY) roomy.push(k);
    if (!roomy.length) return null;
    const field = distanceField(world, p.x, p.y); let best = null;
    for (const g of groups.slice(0, 12)) {
      if (g.length < 12) continue;
      let x = 0, y = 0; for (const k of g) { x += grid.cx(k % N); y += grid.cy(Math.floor(k / N)); } const at = [x / g.length, y / g.length];
      const ac = (at[0] - grid.x0) / RES - 0.5, ar = (at[1] - grid.y0) / RES - 0.5; let bk = 0, bd = Infinity;
      for (const k of roomy) { const dc = k % N - ac, dr = Math.floor(k / N) - ar, d = dc * dc + dr * dr; if (d < bd) { bd = d; bk = k; } }
      const goal = [grid.cx(bk % N), grid.cy(Math.floor(bk / N))];
      if (near(goal, at) > 6 || avoid.some(o => near(at, o) < 3 || near(goal, o) < 2.5)) continue;
      const travel = field.lookup(goal[0], goal[1]); if (travel === Infinity || travel < 2) continue;
      const gain = this.gain(states, goal[0], goal[1]); if (gain < 40) continue;
      if (!best || gain / (travel + 8) > best.score) best = { score: gain / (travel + 8), goal, at };
    }
    if (!best) return null;
    const [x, y] = best.goal, q = facing(world, x, y, Math.atan2(y - p.y, x - p.x), TURNS);
    return { goal: q, at: best.goal };
  }
  waypoint(world, p, goal) { // a point about 10 m along the shortest route
    const f = distanceField(world, p.x, p.y); let c = S.pyround((goal.x - f.xmin) / f.res), r = S.pyround((goal.y - f.ymin) / f.res);
    const d = (rr, cc) => rr >= 0 && rr < f.rows && cc >= 0 && cc < f.cols ? f.d[rr * f.cols + cc] : Infinity;
    if (d(r, c) === Infinity || d(r, c) <= 12) return null;
    const path = [[r, c]];
    while (d(r, c) > 10) { let b = null; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((i || j) && (!b || d(r + i, c + j) < d(b[0], b[1]))) b = [r + i, c + j]; [r, c] = b; path.push(b); }
    const x = f.xmin + c * f.res, y = f.ymin + r * f.res, [ar, ac] = path[Math.max(0, path.length - 6)];
    return facing(world, x, y, Math.atan2(ar - r, ac - c), TURNS.slice(0, 7));
  }
  openSpace(planWorld, check, p) { // a short move to the most open place seen free within 8 m
    const { grid } = this, spots = [];
    for (let k = 0; k < check.distance.length; k++) if (check.distance[k] >= ROOMY && check.states[k] === FREE) { const x = grid.cx(k % N), y = grid.cy(Math.floor(k / N)), d = hyp(x - p.x, y - p.y); if (d > 3 && d < 8) spots.push([check.distance[k], x, y]); }
    for (const [, x, y] of spots.sort((a, b) => b[0] - a[0]).slice(0, 5)) for (let i = 0; i < 8; i++) {
      const q = centred(x, y, -PI + i * PI / 4); if (check.collides(q)) continue;
      const pl = plan(planWorld, p, q, RECOVERY_PLANNER); if (pl) return pl; break;
    }
    return null;
  }
}

/* The free bay the car stands in, judged as in evaluate_parking: 80% inside, within 15 degrees. */
function judge(lot, p) {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw), [cx, cy] = S.footprintCentre(p); let best = { overlap: 0, bay: null };
  for (const b of lot.bays) {
    const bc = Math.cos(b.yaw), bs = Math.sin(b.yaw); if (hyp(b.x - cx, b.y - cy) > 6) continue; let n = 0, inside = 0;
    for (const u of S.arange(-HL, HL + 1e-9, 0.2)) for (const v of S.arange(-HW, HW + 1e-9, 0.2)) { const x = cx + c * u - s * v - b.x, y = cy + s * u + c * v - b.y; n++; if (Math.abs(bc * x + bs * y) <= b.l / 2 && Math.abs(-bs * x + bc * y) <= b.w / 2) inside++; }
    if (inside / n > best.overlap) best = { overlap: inside / n, bay: b };
  }
  if (!best.bay) return { parked: false, overlap: 0 };
  const b = best.bay, d = Math.abs(wrap(p.yaw - b.yaw)), angle = Math.min(d, PI - d) * 180 / PI;
  return { parked: best.overlap >= 0.8 && angle <= 15 && !b.occupied, overlap: best.overlap, angle, bay: b, off: Math.abs(-Math.sin(b.yaw) * (cx - b.x) + Math.cos(b.yaw) * (cy - b.y)) };
}

/* A whole mission without a screen, for the tests. */
function mission(lot, start = lot.start, rng = Math.random, limit = 420) {
  const world = new S.TrueWorld(lot), brain = new Brain(start), dt = 0.05, log = []; let p = start, t = 0, step = 0, leg = 0, tracker = null, think = 0, stuck = 0;
  brain.see(S.lidarScan(world, p, rng));
  const decide = () => { const a = Date.now(), d = brain.decide(p, t); think = Math.max(think, Date.now() - a); log.push(`${t.toFixed(1)} ${d.mode}`); tracker = d.plan && new S.Tracker(d.plan); leg = 0; return !!d.plan; };
  const end = outcome => ({ outcome, t, think, log, pose: p, ...judge(lot, p) });
  if (!decide()) return end('STOPPED');
  while (t < limit) {
    const cmd = tracker.command(p);
    if (!cmd) { if (brain.mode === 'park') return end('PARKED'); brain.arrived(); if (!decide()) return end('STOPPED'); continue; }
    const q = S.drive(p, cmd.speed * cmd.gear, cmd.steer, dt); if (world.hit(q)) { if (++stuck > 3) return end('COLLISION'); if (!decide()) return end('STOPPED'); continue; }
    leg += dist(p, q); p = q; t += dt; if (++step % 4) continue;
    brain.see(S.lidarScan(world, p, rng));
    if ((brain.mode === 'explore' && leg >= 6) || !brain.planClear(p, t)) { if (!decide()) return end('STOPPED'); }
  }
  return end('TIMEOUT');
}
const B = { Brain, judge, mission };
if (node) module.exports = B; else Object.assign(root, B);
})(typeof self !== 'undefined' ? self : this);
