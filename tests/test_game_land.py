"""The five routes of the browser game: hills a car can climb, bends it can take, bridges above the water."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

LAND = Path(__file__).resolve().parents[1] / "game" / "land.js"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="Node.js is not installed")

SCRIPT = """
import * as L from '%s';
const out = L.PLACES.map((place, k) => {
  L.go(k);
  const roads = [L.main, L.cut].map(r => {
    let steep = 0, tight = 1e9, clear = 1e9, low = 1e9, high = -1e9;
    for (let s = 20; s < r.length - 20; s += 4) {
      const p = r.at(s), h = L.up(p.x, p.y); steep = Math.max(steep, Math.abs(r.slope(s))); tight = Math.min(tight, r.calm(s)); low = Math.min(low, h); high = Math.max(high, h);
      if (L.wet(p.x, p.y)) clear = Math.min(clear, h - L.base + 1.4);
    }
    return { length: r.length, steep, tight, clear, climb: high - low };
  });
  const street = []; for (let x = -70; x <= 60; x += 5) for (let y = -20; y <= 20; y += 5) street.push(Math.abs(L.up(x, y)));
  let woods = 0, bridge = 0; for (let s = 0; s < L.main.length; s += 4) { const p = L.main.at(s); if (L.air(p.x, p.y)) bridge += 4; else if (L.wood(p.x, p.y)) woods += 4; }
  return { name: place.name, roads, street: Math.max(...street), woods, bridge };
});
console.log(JSON.stringify(out));
"""


def test_routes_can_be_driven_and_are_not_flat():
    run = subprocess.run([NODE, "--input-type=module", "-e", SCRIPT % LAND.as_uri()], capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    places = json.loads(run.stdout)
    assert len(places) == 5
    for place in places:
        long, short = place["roads"]
        assert short["length"] < long["length"] - 40, place
        for road in (long, short):
            assert road["steep"] < 0.17 and road["tight"] > 12, place
            assert road["climb"] > 12, place
            assert road["clear"] > 3, place  # a bridge, not a ford
        assert place["street"] < 0.05, place  # parking is on level ground
        assert place["woods"] + place["bridge"] > 150, place
