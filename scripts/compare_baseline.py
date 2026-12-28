"""The full stack against two simple parking rules, on the same lots.

* ``gap``: take the first gap between two obstacles that the car fits in.
* ``enclosed``: the same, but something must also stand behind the gap.

Only the park decision differs. Map, localization, exploration, planner, tracker,
safety checks and scoring are the ones every mission uses, and the simple rules even
get the stack's own centring in the gap. What they lack is the evidence that a gap
is a bay: a full back close behind, whole car sides rather than any obstacle, no wall
running on into the aisle, the aisle beside the end cars, and the row lattice.

    python scripts/compare_baseline.py enclosed 6000:6012 --json artifacts/mission/enclosed.json
    python scripts/compare_baseline.py --report docs/benchmarks/acceptance_dc49f04_7900-7999.json docs/benchmarks/simple_gap_7900-7999.json
"""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
from functools import partial
import json
import math
import os
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ihateparking import mission, slot_detector as sd  # noqa: E402

CLOSED = 0.7  # share of a side that must have an obstacle beside it; best of 0.5-0.9 on lots 6000-6023


def first_fit_slots(grid, vehicle, tentative: bool = False, need_back: bool = False, closed: float = CLOSED):
    """Every gap between two obstacles that the car fits in and can enter from the side."""
    if tentative:  # where to look next is not the park decision: unchanged
        return sd.detect_slots(grid, vehicle, tentative=True)
    states = grid.states()
    rows, cols = np.nonzero(states != sd.UNKNOWN)
    if rows.size == 0:
        return []
    xs, ys = grid.cell_center(rows, cols)
    bounds = (xs.min() - 1, xs.max() + 1, ys.min() - 1, ys.max() + 1)
    edge_dir = sd.edge_directions(states)
    inner_l, inner_w = vehicle.length / 2, vehicle.width / 2
    half_l, half_w = inner_l + sd.SIDE_CLEARANCE_M, inner_w + sd.SIDE_CLEARANCE_M
    found = []
    axes = sd.dominant_axes(states)
    for axis in {round(a % math.pi, 6) for edge in axes for a in (edge, edge + math.pi / 2)}:
        m = sd._AlignedMap(grid, states, edge_dir, axis, bounds)
        iv, iu = (a.ravel() for a in np.mgrid[0:m.nv:sd.ANCHOR_STRIDE, 0:m.nu:sd.ANCHOR_STRIDE])
        fits = (m.box(sd.OCCUPIED, iv, iu, -half_l, half_l, -half_w, half_w) == 0) & (
            m.box(sd.UNKNOWN, iv, iu, -half_l, half_l, -half_w, half_w) <= sd.MAX_UNKNOWN_FRACTION * m.area(-half_l, half_l, -half_w, half_w))

        def beside(low, high):  # obstacles along a long side
            return sd._coverage(m, iv, iu, True, -inner_l, inner_l, low, high)

        def beyond(low, high):  # obstacles past an end
            return sd._coverage(m, iv, iu, False, -inner_w, inner_w, low, high)

        def free(*box):
            return m.box(sd.FREE, iv, iu, *box) / m.area(*box) >= sd.OPEN_FRACTION

        def add(ok, row, heading, score):
            hits = np.nonzero(fits & ok)[0]
            for point, value in zip(m.world(iv[hits], iu[hits]), score[hits]):
                found.append((float(value), sd.SlotCandidate((float(point[0]), float(point[1])), sd.wrap_angle(heading), row, float(value))))

        # Nose in: something on both sides, open in front.
        left, right = beside(half_w, half_w + sd.FLANK_SEARCH_M), beside(-half_w - sd.FLANK_SEARCH_M, -half_w)
        between = (left >= closed) & (right >= closed)
        plus, minus = beyond(half_l, half_l + sd.BACK_SEARCH_M), beyond(-half_l - sd.BACK_SEARCH_M, -half_l)
        needed = closed if need_back else 0.0
        add(between & (plus >= needed) & free(-half_l - sd.FRONT_OPEN_M, -half_l, -inner_w, inner_w), "side_by_side", axis, left + right + plus)
        add(between & (minus >= needed) & free(half_l, half_l + sd.FRONT_OPEN_M, -inner_w, inner_w), "side_by_side", axis + math.pi, left + right + minus)
        # Parallel: something at both ends and along one long side, open on the other.
        ahead, behind = beyond(half_l, half_l + sd.END_SEARCH_M), beyond(-half_l - sd.END_SEARCH_M, -half_l)
        between = (ahead >= closed) & (behind >= closed)
        for kerb, open_side in (((half_w, half_w + sd.KERB_SEARCH_M), (-half_w - sd.FRONT_OPEN_M, -half_w)),
                                ((-half_w - sd.KERB_SEARCH_M, -half_w), (half_w, half_w + sd.FRONT_OPEN_M))):
            side = beside(*kerb)
            add(between & (side >= closed) & free(-inner_l, inner_l, *open_side), "end_to_end", axis, ahead + behind + side)
    placed = []
    for score, candidate in sd._non_maximum_suppression(found, keep_scores=True):
        place = sd._refine if candidate.row == "side_by_side" else sd._center_end_to_end
        placed.append((score, place(grid, states, edge_dir, vehicle, candidate, sd.MAX_UNKNOWN_FRACTION) or candidate))
    return sd._non_maximum_suppression(placed)


def run_rule(rule: str, seed: int, scenario: str, closed: float) -> dict:
    # This worker process only; "full" leaves the stack's own detector in place.
    if rule != "full":
        mission.detect_slots = partial(first_fit_slots, need_back=rule == "enclosed", closed=closed)
    return mission._run_seed(seed, "scan_matching", scenario)


def tally(rows: list[dict]) -> dict:
    parked = [row for row in rows if row["outcome"] == "PARKED"]
    return {
        "lots": len(rows),
        "lots_with_a_free_bay": sum(row["free_bays"] > 0 for row in rows),
        "parked_correctly": sum(row["success"] for row in rows),
        "wrong_parks": sum(not row["success"] for row in parked),
        "stopped_without_parking": len(rows) - len(parked),
        "collisions": sum(row["collisions"] for row in rows),
        "median_time_s_when_parked": float(np.median([row["time_s"] for row in parked])) if parked else None,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("rule", nargs="?", choices=("gap", "enclosed", "full"))
    parser.add_argument("lots", nargs="?", metavar="FIRST:LAST")
    parser.add_argument("--scenario", choices=mission.SCENARIOS, default="mixed")
    parser.add_argument("--closed", type=float, default=CLOSED, help="share of each side that must be closed (simple rules)")
    parser.add_argument("--workers", type=int, default=min(8, os.cpu_count() or 1))
    parser.add_argument("--json", type=Path, default=Path("artifacts/mission/compare.json"))
    parser.add_argument("--report", nargs="+", type=Path, metavar="JSON", help="compare saved results")
    args = parser.parse_args()
    if args.report:
        runs = [json.loads(path.read_text(encoding="utf-8"))["missions"] for path in args.report]
        if any([row["seed"] for row in run] != [row["seed"] for row in runs[0]] for run in runs):
            parser.error("the files cover different lots")
        tallies = [tally(run) for run in runs]
        for key in tallies[0]:
            print(f"{key:28s}" + "".join(f"{t[key]!s:>10}" for t in tallies))
        return 0
    if not args.lots:
        parser.error("give a rule and FIRST:LAST, or --report")
    first, last = map(int, args.lots.split(":"))
    rows = []
    with ProcessPoolExecutor(max_workers=args.workers) as executor:
        for future in as_completed([executor.submit(run_rule, args.rule, seed, args.scenario, args.closed) for seed in range(first, last)]):
            row = future.result()
            rows.append(row)
            print(f"seed {row['seed']}  {row['outcome']:15s} success={row['success']}  {row['time_s']:6.1f} s  {row['evaluation']}", flush=True)
    rows.sort(key=lambda row: row["seed"])
    args.json.parent.mkdir(parents=True, exist_ok=True)
    args.json.write_text(json.dumps({"summary": tally(rows), "missions": rows}, indent=2), encoding="utf-8")
    print(json.dumps(tally(rows), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
