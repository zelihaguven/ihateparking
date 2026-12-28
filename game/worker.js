/* The car's own computer. It gets scans and poses, never the lot's bays. */
if (typeof importScripts === 'function' && !self.Brain) importScripts('stack.js', 'detector.js', 'brain.js');
function carComputer(send) {
  let world, brain, id, n;
  return m => {
    if (m.type === 'new') { world = new Stack.TrueWorld(m); brain = new Brain(m.pose); id = m.id; n = 0; return; }
    if (m.id !== id) return;
    if (m.type === 'street') { world = new Stack.TrueWorld(m); brain = new Brain(m.pose); return; } // somebody parked: look again from here
    if (m.type === 'scan') {
      const s = Stack.lidarScan(world, m.pose), dots = []; brain.see(s);
      for (let i = 0; i < s.ranges.length; i += 4) if (s.hits[i]) dots.push(s.ox + Math.cos(s.angles[i]) * s.ranges[i], s.oy + Math.sin(s.angles[i]) * s.ranges[i]);
      send({ type: 'scan', id, dots, clear: !m.auto || brain.planClear(m.pose, m.t), map: m.auto && n++ % 3 === 0 ? brain.grid.states() : null, x0: brain.grid.x0, y0: brain.grid.y0 });
    } else if (m.type === 'decide') {
      if (m.takeover) brain.reset(); if (m.arrived) brain.arrived();
      send({ type: 'decision', id, ...brain.decide(m.pose, m.t), map: brain.grid.states(), x0: brain.grid.x0, y0: brain.grid.y0 });
    }
  };
}
if (typeof importScripts === 'function') { const run = carComputer(m => postMessage(m)); onmessage = e => run(e.data); }
