"""The browser game's JavaScript stack against the Python original, on the same inputs."""
from __future__ import annotations

import json
import math
from pathlib import Path
import shutil
import subprocess
import sys

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
pytest.importorskip("scipy")

from ihateparking.lidar import scan  # noqa: E402
from ihateparking.occupancy_map import MapWorld, OccupancyGrid  # noqa: E402
from ihateparking.planner import HybridAStar, PlannerConfig  # noqa: E402
from ihateparking.geometry import Pose  # noqa: E402
from ihateparking.reeds_shepp import reeds_shepp_paths  # noqa: E402
from ihateparking.slot_detector import detect_slots  # noqa: E402
from ihateparking.mission import scenario_lot  # noqa: E402
from scripts.export_game_lots import lot_dict  # noqa: E402

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="needs node")


def node(code: str, data) -> object:
    code = "const S=require('./game/stack.js'),D=require('./game/detector.js'),B=require('./game/brain.js');const X=JSON.parse(require('fs').readFileSync(0));" + code
    done = subprocess.run(["node", "-e", code], input=json.dumps(data), capture_output=True, text=True, cwd=ROOT, check=False)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def mapped(seed: int, scenario: str):
    """Drive along the start aisle and record the same scans for both languages."""
    lot = scenario_lot(seed, scenario)
    grid = OccupancyGrid((lot.start.x, lot.start.y))
    rng = np.random.default_rng(seed)
    scans = []
    for d in np.arange(-6.0, 6.1, 1.5):
        at = Pose(lot.start.x + d * math.cos(lot.start.yaw), lot.start.y + d * math.sin(lot.start.yaw), lot.start.yaw)
        s = scan(at, lot.obstacles, lot.vehicle, rng=rng)
        grid.integrate(s)
        scans.append({"ox": s.origin[0], "oy": s.origin[1], "angles": s.angles.tolist(), "ranges": s.ranges.tolist(), "hits": s.hits.astype(int).tolist()})
    return lot, grid, scans


JS_MAP = "const g=new S.Grid(X.start.x,X.start.y);X.scans.forEach(s=>g.integrate(s));"


# 6004 and 6006 have a bay at the end of a row, 9001 one between two parallel cars.
@pytest.mark.parametrize("seed,scenario", [(6001, "mixed"), (6004, "mixed"), (6006, "mixed"), (6003, "mixed"), (6007, "mixed"), (6016, "mixed"), (9001, "parallel"), (9004, "parallel")])
def test_same_map_same_bays_same_plan(seed, scenario):
    lot, grid, scans = mapped(seed, scenario)
    slots = {t: detect_slots(grid, lot.vehicle, tentative=t) for t in (False, True)}
    start = {"x": lot.start.x, "y": lot.start.y, "yaw": lot.start.yaw}
    goals = [c.goal(c.headings()[0], lot.vehicle) for c in slots[False]][:2]
    out = node(JS_MAP + """
      const st=g.states(),f=t=>D.detect(g,t).map(b=>[...b.center,b.yaw,b.row,b.score]),w=new S.MapWorld(g,0.15);
      console.log(JSON.stringify({count:[0,1,2].map(v=>st.reduce((n,s)=>n+(s===v),0)),strict:f(false),loose:f(true),
        plans:X.goals.map(q=>{const p=S.plan(w,X.start,q,S.PARK_PLANNER);return p&&[p.cost,p.expanded]})}))""",
        {"start": start, "scans": scans, "goals": [{"x": g.x, "y": g.y, "yaw": g.yaw} for g in goals]})
    states = grid.states()
    assert out["count"] == [int((states == v).sum()) for v in (0, 1, 2)]
    for ours, theirs in ((slots[False], out["strict"]), (slots[True], out["loose"])):
        assert len(ours) == len(theirs)
        for a, b in zip(ours, theirs):
            assert math.dist(a.center, b[:2]) < 0.01 and a.row == b[3]
            assert abs(math.sin(a.axis_yaw - b[2])) < 0.01
    world = MapWorld(grid, lot.vehicle, lot.start, collision_margin=0.15)
    for goal, theirs in zip(goals, out["plans"]):
        plan = HybridAStar(world, PlannerConfig(max_expansions=12_000)).plan(start=lot.start, goal=goal)
        assert plan.success == (theirs is not None)
        if plan.success:
            assert theirs[0] == pytest.approx(plan.cost, abs=0.05)


def test_same_reeds_shepp_curves():
    rng = np.random.default_rng(0)
    pairs = [[{"x": a[0], "y": a[1], "yaw": a[2]} for a in rng.uniform([-8, -8, -3], [8, 8, 3], (2, 3)).tolist()] for _ in range(200)]
    out = node("console.log(JSON.stringify(X.map(([a,b])=>S.reedsShepp(a,b,4.3).map(p=>p.length))))", pairs)
    for (a, b), lengths in zip(pairs, out):
        assert lengths == pytest.approx([p.length for p in reeds_shepp_paths(Pose(**a), Pose(**b), 4.3)], abs=1e-6)


def test_missions_park_in_free_bays():
    out = node("console.log(JSON.stringify(X.map(l=>{const r=B.mission(l);return [r.outcome,r.parked]})))", [lot_dict(s) for s in (6000, 6013, 6020, 6021)])
    assert out == [["PARKED", True]] * 4


def test_streets_of_the_game_can_be_parked_in():
    out = node("""const T=require('./game/streets.js');
        // LiDAR noise from a fixed seed: with fresh noise about 1 try in 27 stops without parking
        const noise=s=>()=>(s=s*16807%2147483647)/2147483647;
        console.log(JSON.stringify(T.ROUNDS.slice(0,X).map(r=>{const lot=T.street(...r),m=B.mission(lot,lot.start,noise(7));return [m.outcome,m.parked]})))""", 5)
    assert out == [["PARKED", True]] * 5


def test_the_rival_taxi_touches_nothing_and_leaves_a_space():
    out = node("""const T=require('./game/streets.js');
        console.log(JSON.stringify(T.ROUNDS.filter(r=>r[4]?.rival).map(r=>{const lot=T.street(...r),w=new S.TrueWorld(lot),v=lot.rival,b=lot.bays[v.bay],end=S.footprintCentre(v.way.at(-1)),
          clean=v.way.every(q=>!w.hit(q,0.05)),there=Math.hypot(end[0]-b.x,end[1]-b.y)<0.05;T.taken(lot);return [clean,there,lot.bays.some(o=>!o.occupied)]})))""", None)
    assert len(out) >= 3
    assert out == [[True, True, True]] * len(out)
