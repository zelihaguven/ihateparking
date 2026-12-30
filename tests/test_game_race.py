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
const at = (s, d) => ({ x: s, y: d, yaw: 0 }), main = { from: 300, to: 600, half: () => 6, calm: () => 99, at }, cut = { from: 300, to: 540, half: () => 3.6, calm: () => 99, at };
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


CARS = """
import { knock, settle, moveOver } from '%s';
const car = (dir, d, extra) => ({ dir, d, s: 100, v: 12, ...extra }), run = (c, seconds, half = 6) => { let out = 0, turn = 0; for (let t = 0; t < seconds; t += 0.05) { settle(c, 0.05, half); out = Math.max(out, Math.abs(c.d + c.off)); turn = Math.max(turn, Math.abs(c.turn)); } return { at: c.d + c.off, out, turn, end: c.turn }; };
const hit = (dir, d, side) => { const c = car(dir, d); knock(c, side); return run(c, 6); };
const wreck = car(0, 2.85, { parked: true, v: 0 }); knock(wreck, -1); run(wreck, 6, 3.6);
const one = car(1, -1.65), free = moveOver(one, [one, car(1, -4.55, { s: 130 })]), moved = run(one, 6), two = car(1, -1.65), full = moveOver(two, [two, car(1, -4.55, { s: 104 })]);
const still = car(1, -1.65); settle(still, 0, 6); const pushed = car(1, -1.65, { way: 1 }); knock(pushed, 1);
console.log(JSON.stringify({ noTime: Number.isNaN(still.off) || Number.isNaN(still.turn), way: pushed.way, hits: [hit(1, -4.55, -1), hit(1, -1.65, 1), hit(-1, 4.55, 1), hit(-1, 1.65, -1)], wreck: wreck.off, free, moved, full, stays: two.d }));
"""


def test_a_car_that_was_hit_stays_on_the_road_and_straightens_up():
    run = subprocess.run([NODE, "--input-type=module", "-e", CARS % (GAME / "race.js").as_uri()], capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    result = json.loads(run.stdout)
    assert not result["noTime"]  # two frames can carry the same time
    assert result["way"] == 0  # whoever touches it next picks a side again
    for hit, lane in zip(result["hits"], (-4.55, -1.65, 4.55, 1.65)):
        assert abs(hit["at"] - lane) < 0.05 and hit["out"] <= 5.01, hit
        assert hit["turn"] < 0.26 and abs(hit["end"]) < 0.01, hit
    assert result["wreck"] >= 0  # a parked car is never pushed into the street
    assert result["free"] and abs(result["moved"]["at"] + 4.55) < 0.05
    assert not result["full"] and result["stays"] == -1.65


WORDS = """
import { TR } from '%s';
import { MISSIONS } from '%s';
import { CREW, NTH } from '%s';
console.log(JSON.stringify({ tr: TR, more: [...MISSIONS.flatMap(m => [m.name, m.rule, m.call, m.near, m.won, m.lost, m.tip]), ...CREW.map(c => c.name), ...NTH] }));
"""
TURKISH = re.compile("[çğıöşüÇĞİÖŞÜ]|[Mm]akas|[Kk]estirme|KESTİRME|Teyze|Kurye|Abi")


def test_every_text_exists_in_both_languages():
    files = [(GAME / f).as_uri() for f in ("lang.js", "missions.js", "race.js")]
    run = subprocess.run([NODE, "--input-type=module", "-e", WORDS % tuple(files)], capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert run.returncode == 0, run.stderr
    words = json.loads(run.stdout)
    used = set(words["more"])
    for name in ("game.js", "city.js"):
        code = (GAME / name).read_text(encoding="utf-8")
        used |= {a or b for a, b in re.findall(r"""\bt\((?:'([^'\n]*)'|"([^"\n]*)")\)""", code)}
        for text in re.findall(r"\bt`((?:\$\{(?:[^{}`]|\{[^{}]*\}|`[^`]*`)*\}|[^`$])*)`", code):
            count = iter(range(9))
            used.add(re.sub(r"\$\{(?:[^{}`]|\{[^{}]*\}|`[^`]*`)*\}", lambda _: "{%d}" % next(count), text))
    used = {u.replace("\\n", "\n") for u in used}
    page = (GAME / "index.html").read_text(encoding="utf-8").split("<body", 1)[1].split("<script", 1)[0]
    shown = {x.strip() for x in re.findall(r">([^<>]+)<", page)} | set(re.findall(r'(?:aria-label|placeholder)="([^"]+)"', page))
    used |= {x for x in shown if re.search("[a-z]{2}|CODE", x)} - {"I hate parking", "Türkçe", "Shift", "Drive to Taksim"}
    assert len(used) > 150
    assert sorted(used - set(words["tr"])) == []
    assert [k for k in words["tr"] if TURKISH.search(k)] == []  # no Turkish in the English game



FRIEND = """
import * as Race from '%s';
// a friend drives at 20 m/s with a gentle weave; its messages are 100 ms apart and arrive 60 to 240 ms late, sometimes 800 ms
const at = (s, d) => ({ x: s, y: d, yaw: 0 }), road = { from: 300, to: 600, half: () => 6, at }, world = { main: road, cut: road, traffic: [], parked: [], finish: 1000 };
let seed = 5; const random = () => (seed = seed * 16807 %% 2147483647) / 2147483647, truth = t => ({ s: 50 + 0.02 * t, d: -3 + Math.sin(t / 1500), v: 20 });
const mail = []; let free = 0; for (let t = 0; t < 20000; t += 100) { free = Math.max(free, t + 60 + random() * 180 + (t %% 5000 === 0 ? 800 : 0)); mail.push({ at: t, comes: free }); }
const r = Race.racer(0, 30, {}); let worst = 0, sum = 0, n = 0, jump = 0, last = null, speed = null;
for (let now = 0; now < 20000; now += 16) {
  while (mail.length && mail[0].comes <= now) { const { at } = mail.shift(); Race.hear(r, { on: 'main', ...truth(at), yaw: 0, done: 0, at }, now, world); }
  if (!r.news) continue; Race.follow(r, now, world); r.p = Race.pose(r, world, 0.016); const q = truth(now), off = Math.hypot(r.p.x - q.s, r.p.y - q.d);
  if (now > 1000) { worst = Math.max(worst, off); sum += off; n++; const v = (r.p.x - last.x) / 0.016; if (speed !== null) jump = Math.max(jump, Math.abs(v - speed)); speed = v; } last = r.p;
}
Race.follow(r, 40000, world); const stopped = r.s; Race.follow(r, 60000, world); // nothing heard any more: it stands
const cars = (now, t) => Race.dueCars(-1.65, t, now, now + 240, 60), a = cars(200, 12), b = cars(260, 12), grid = Race.dueCars(-1.65, 0, 0, 400, 60);
console.log(JSON.stringify({ worst, mean: sum / n, jump, rolls: stopped - truth(19900).s, stands: Math.abs(r.s - stopped), same: a.filter(c => c.s > 260).every(c => b.some(x => x.k === c.k && x.s === c.s)), count: a.length, clear: grid.every(c => c.s < 25 || c.s > 135) }));
"""


def test_a_friend_is_drawn_where_it_really_is():
    run = subprocess.run([NODE, "--input-type=module", "-e", FRIEND % (GAME / "race.js").as_uri()], capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr
    result = json.loads(run.stdout)
    assert result["mean"] < 0.2 and result["worst"] < 1.5, result  # metres
    assert result["jump"] < 3, result  # metres a second from one picture to the next
    assert result["rolls"] < 130 and result["stands"] < 5, result
    assert result["same"] and result["clear"] and result["count"] >= 4, result  # everybody meets the same traffic, nobody on the grid
