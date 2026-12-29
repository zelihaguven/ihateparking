"""The race in the browser game: do the computer drivers reach the line, and is the order right?"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

GAME = Path(__file__).resolve().parents[1] / "game"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="Node.js is not installed")

SCRIPT = """
import * as Race from '%s';
// a straight main road, and a short cut between 300 and 600 m that is 60 m shorter
const at = (s, d) => ({ x: s, y: d, yaw: 0 }), main = { from: 300, to: 600, half: () => 6, at }, cut = { from: 300, to: 540, half: () => 3.6, at };
let seed = 5; Math.random = () => (seed = seed * 16807 %% 2147483647) / 2147483647;
const traffic = Array.from({ length: 16 }, (_, i) => ({ s: 60 + i * 55, d: i %% 3 ? (i %% 2 ? -1.65 : -4.55) : 1.65, dir: i %% 3 ? 1 : -1, v: 11, hurt: 0 }));
const world = { main, cut, traffic, parked: [], finish: 1000 }, all = Race.CREW.map((c, i) => Race.racer(i, 30, c));
let t = 0, touching = 0, knocks = 0;
for (; t < 200 && !all.every(r => r.done); t += 0.05) {
  for (const c of traffic) { if (c.hurt) { c.hurt = Math.max(0, c.hurt - 0.05); continue; } c.s += c.v * c.dir * 0.05; }
  for (const r of all) { const sore = r.sore; Race.drive(r, 0.05, world, all, 0); if (r.sore > sore) knocks++; if (!r.done && r.on === 'main' && r.s >= 1000) r.done = t; }
  for (const a of all) for (const b of all) if (a.seat < b.seat && a.on === b.on && !a.done && !b.done && Math.abs(a.s - b.s) < 4 && Math.abs(a.d - b.d) < 1.6) touching++;
}
const order = Race.order(all, world).map(r => r.done), on = (on, s) => Race.progress({ on, s }, world);
const tie = Race.order([{ seat: 3, done: 68.75, on: 'main', s: 1050 }, { seat: 1, done: 68.75, on: 'main', s: 1001 }], world).map(r => r.seat);
console.log(JSON.stringify({ tie, done: all.map(r => r.done), order, touching, knocks, middle: on('cut', 420), after: on('cut', 560), off: all.map(r => r.d) }));
"""


def test_computer_drivers_finish_in_traffic():
    run = subprocess.run([NODE, "--input-type=module", "-e", SCRIPT % (GAME / "race.js").as_uri()], capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    result = json.loads(run.stdout)
    assert all(35 < t < 90 for t in result["done"]), result
    assert result["order"] == sorted(result["done"])
    assert result["touching"] < 20 and result["knocks"] <= 6, result
    assert result["middle"] == 450 and result["after"] == 620  # half of the short cut is half of the long way
    assert all(abs(d) < 5 for d in result["off"])
    assert result["tie"] == [1, 3]  # the same on every screen, wherever the cars have rolled to


def test_page_ids_are_unique_and_exist():
    page, code = (GAME / "index.html").read_text(encoding="utf-8"), (GAME / "game.js").read_text(encoding="utf-8")
    ids = re.findall(r'\bid="([^"]+)"', page)
    assert sorted(ids) == sorted(set(ids))
    assert set(re.findall(r"\$\('([^']+)'\)", code)) <= set(ids)


MISSIONS = """
import { MISSIONS, failed, timeLeft, best } from '%s';
const now = { trip: 50, clock: 20, bumps: 0, left: 30, taken: false }, [ferry, wedding, taxi] = MISSIONS, store = {};
const is = (m, x) => failed(m, { ...now, ...x });
console.log(JSON.stringify({ fine: MISSIONS.map(m => is(m, {})), late: is(ferry, { clock: 70 }), scratched: [is(wedding, { bumps: 1 }), is(ferry, { bumps: 3 })], taken: is(taxi, { taken: true }),
  out: MISSIONS.map(m => is(m, { left: 0 })), left: [timeLeft(ferry, 50), timeLeft(wedding, 50)], best: [best(store, 0), best(store, 0, 90), best(store, 0, 95), best(store, 0, 80), best(store, 1), best({ missions: 'nonsense' }, 0)] }));
"""


def test_missions():
    run = subprocess.run([NODE, "--input-type=module", "-e", MISSIONS % (GAME / "missions.js").as_uri()], capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    result = json.loads(run.stdout)
    assert result["fine"] == [False] * 3 and result["out"] == [True] * 3
    assert result["late"] and result["taken"] and result["scratched"] == [True, False]
    assert result["left"] == [70, None]
    assert result["best"] == [None, 90, 90, 80, None, None]
