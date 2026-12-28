# ihateparking

[![Tests](https://github.com/zelihaguven/ihateparking/actions/workflows/tests.yml/badge.svg)](https://github.com/zelihaguven/ihateparking/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> Autonomous parking in parking lots the car has never seen: it maps the lot with its own LiDAR,
> finds a bay that is really free, and parks in it without touching anything, or stops and says so.
>
> **Research prototype, simulation only.** Not for controlling a real vehicle.
> Earlier web lab: [ihateparking-zanntidj.manus.space](https://ihateparking-zanntidj.manus.space)
> (see [Earlier stages](docs/earlier-stages.md)).

### [Play: drive to Taksim, then try to park](https://ihateparking.dumpzgo.com)

[![A pink car slips through traffic in Istanbul at night, a taxi takes one of the two free spaces, and the algorithm takes over and parks in the other](assets/game.webp)](https://ihateparking.dumpzgo.com)

I hate parking, so I taught a car to do it. Drive through Istanbul at night, then find a space
before the clock runs out. Or give up, and my code parks the car from wherever you left it.
How the game was made: [game/README.md](game/README.md).

![The car explores an unknown lot, checks a gap between two parked cars and parks in it](assets/mission_104.gif)

*One mission in MetaDrive (seed 104), at 4x speed. Left: the lot as it is. Right: what the car
knows from its own LiDAR. The colours and commands are explained in
[docs/metadrive.md](docs/metadrive.md#watching-a-mission).*

## What it does

Every mission starts in a randomly generated lot the car knows nothing about: no map, no list of
bays, no occupancy. Rows can be perpendicular, angled or parallel, at any rotation, with cars
parked a little off centre.

```text
LiDAR scan -> occupancy grid -> pose estimate (odometry + gyro + scan matching)
           -> bay detector (row lattice, kerb, aisle checks) -> explore or verify a bay
           -> Hybrid A* + Reeds-Shepp -> PlanTracker -> re-check the plan on every scan
```

- **Only its own sensor.** The map is built from simulated LiDAR with noise and dropouts. Unseen
  space counts as an obstacle in the park manoeuvre.
- **It does not know where it is exactly.** Its pose comes from wheel and steering odometry, a
  gyro and LiDAR scan matching.
- **Precision first.** A bay is only taken when the row around it gives evidence that it is a
  real, free bay. A park plan must end within 0.25 m / 5 deg of the bay's goal.
- **Fails safe.** No bay, a timeout or a guard stop ends with the car stopped and a reason
  (`NO_SPACE_FOUND`, `TIMEOUT`, `GUARD_STOP`). Boxed in, it manoeuvres out without contact and keeps
  searching.
- **Same algorithm, two worlds.** The mission talks to the world only through the `Plant`
  interface (scan, odometry, apply a command). It runs in the built-in 2-D simulator and in the
  MetaDrive 3-D simulator.

## Why is this hard?

A car is **nonholonomic**: it cannot slide sideways. It can only roll forwards or backwards and
turn while it rolls. To move one metre to the side, it has to plan a small dance of curves and
gear changes. That is why parallel parking is hard, for people and for planners.

That part has well-known solutions, and this project uses them: Reeds-Shepp curves and Hybrid A*.
Most of the work here went into the question that comes first: **is this gap really a free bay?**

| | Typical parking exercise | ihateparking |
|---|---|---|
| The bay | given | found by the car in its own LiDAR map |
| The car's position | known exactly | estimated from noisy sensors |
| Unseen space | not an issue | treated as an obstacle while parking |
| No safe bay | not covered | the car stops and says why |
| Test | a few scenes | 100 lots it has never seen, run once |

The full story and a comparison with published work: [STORY.md](STORY.md).

## Results

Acceptance criteria are in [docs/prd.md](docs/prd.md) §5. Every acceptance run uses fresh lots,
is run once, and nothing is tuned on it. Latest release check
(26 December 2026, scan-matching localization):

| Check | Parked | Wrong parks | Collisions | Target |
|---|---|---|---|---|
| **Acceptance, fresh lots 16000–16099** | **99/100** | **0** | **0** | ≥ 95%, 0, 0 |
| Development lots 6000–6119 | 119/120 | 0 | 0 | |
| Parallel-only lots 9000–9059 | 57/59 with a free bay | 0 | 0 | |
| MetaDrive 3-D, 40 walled lots | 39/40 | 0 | 0 contacts | |

Acceptance details: position error median 17 cm / 95th percentile 37 cm (target 25 / 45 cm),
axis 1.1 / 5.1 deg (target 5 / 10 deg), worst bay overlap 90% (target ≥ 80% on every park),
longest park manoeuvre 62 s, 95% of the decisions under 3.4 s (target 5 s). History and every earlier run: [docs/progress.md](docs/progress.md);
raw results: [docs/benchmarks/](docs/benchmarks/).

**Against a simple rule**: "take the first gap between two obstacles that the car fits in". Both ran
on the same 100 lots (7900–7999), with the version before this one. Only the park decision differs;
map, planner and safety checks are the same.

| | Parked | Wrong parks | Stopped without parking | Collisions |
|---|---|---|---|---|
| ihateparking | **97** | **0** | 3 | 0 |
| First gap that fits | 70 | 27 | 3 | 0 |

In 24 of the 27 wrong parks the car stood across several free bays: to LiDAR they look like one big
hole. How the rule was tuned: [docs/progress.md](docs/progress.md#against-a-simple-rule).

## Quick start (macOS)

```bash
git clone https://github.com/zelihaguven/ihateparking.git
cd ihateparking
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -e . scipy opencv-python pytest fastapi "uvicorn[standard]" httpx
.venv/bin/python -m pytest -q
```

### Run one mission

```bash
.venv/bin/python -m ihateparking.mission --seed 7905 --localization scan_matching
```

It prints the outcome and its evaluation, and draws the lot, the car's map, the bays it found and
the path it drove to `artifacts/mission/mission.png`. Options: `--scenario mixed|parallel`,
`--localization truth|odometry|scan_matching`.

### Run a benchmark

```bash
.venv/bin/python -m ihateparking.mission --benchmark 6000:6120 --localization scan_matching --workers 10 --json artifacts/mission/dev.json
```

The summary counts parks, wrong parks and collisions and the error percentiles.
`scripts/eval_detector.py` measures the bay detector alone (true and false detections).

### Watch it in MetaDrive (3-D)

MetaDrive needs Python 3.11, so it has its own environment
([docs/metadrive.md](docs/metadrive.md)):

```bash
uv venv --python 3.11 .venv-metadrive
uv pip install --python .venv-metadrive/bin/python metadrive-simulator==0.4.3 -e . scipy opencv-python
.venv-metadrive/bin/python scripts/metadrive_mission.py --localization scan_matching --window 101
```

`--window` opens MetaDrive's 3-D view and a second window with what the car knows: its LiDAR map,
where it believes it is (blue) and where it really is (green outline), the bays it found and its
plan. `--speed 2` runs at twice real time; `--video` writes both views side by side to
`artifacts/metadrive/mission_<seed>.mp4`. Run `--window` from your own Terminal, not a background
shell.

## Where things are

| Module | Role |
|---|---|
| `procedural_lot.py` | Random lots (mixed and parallel scenarios); ground truth for scoring only |
| `lidar.py`, `occupancy_map.py` | Simulated LiDAR, occupancy grid (0.15 m cells) |
| `odometry.py`, `scan_matcher.py` | Pose estimate from odometry, gyro and scan matching |
| `slot_detector.py`, `row_lattice.py` | Bay detection: rows, kerbs, wall ends, aisle checks |
| `planner.py`, `reeds_shepp.py`, `controller.py` | Hybrid A*, Reeds-Shepp expansion, PlanTracker |
| `mission.py` | The mission: explore, verify, park, recover; benchmark CLI |
| `plant.py`, `metadrive_bridge.py` | The `Plant` interface; built-in simulator and MetaDrive |
| `mission_render.py`, `stack_view.py` | Mission figure; live view of what the car knows |

Documents: [docs/prd.md](docs/prd.md) (requirements and acceptance, Turkish),
[docs/progress.md](docs/progress.md) (what was tried and measured),
[docs/metadrive.md](docs/metadrive.md) (3-D simulator),
[docs/real-system-architecture.md](docs/real-system-architecture.md) (target vehicle architecture),
[docs/earlier-stages.md](docs/earlier-stages.md) (the v1 lab, research website, MPC and Docker).

## Roadmap

What was done, why, and what came of it: [docs/roadmap.md](docs/roadmap.md) (Turkish).
Requirements and acceptance criteria: [docs/prd.md](docs/prd.md).

```mermaid
flowchart TD
    V1["v1 lab · Oct 13–17<br/>park in a given bay, web lab, MPC"]
    PRD["PRD · Oct 20<br/>unseen lots, own sensor only"]
    S1["Step 1 · success rate · Oct 20–22<br/>74% → 99/100"]
    S2["Step 2 · pose estimation · Oct 25–Nov 1<br/>odometry + scan matching, 100/100"]
    S3["Step 3 · MetaDrive 3-D · Nov 1–2<br/>gyro, clearances, 29/29"]
    R1["Release check · PR 1 · Nov 2<br/>acceptance 97/100, 0 wrong"]
    P["Parallel + wall-end bays · Oct 25–Nov 4<br/>6/59 → 55/59"]
    VIS["Visualisation · Nov 4<br/>3-D window, what the car knows"]
    R2["Release check · PR 2 · Dec 20<br/>acceptance 97/100, 0 wrong"]
    B["Next · parallel misses, row-end bays,<br/>planning time"]
    C["ROS2 layer"]
    D["Camera line perception"]
    E["Moving obstacles"]
    F["Harder conditions<br/>calibration, delays, night, rain"]
    G["Real sensor recordings"]
    H["Small-scale real vehicle"]

    V1 --> PRD --> S1 --> S2 --> S3 --> R1
    S2 --> P --> R2
    R1 --> R2
    S3 --> VIS --> R2
    R2 --> B
    B --> C
    B --> E
    R2 --> D
    D --> F
    C --> G
    D --> G
    G --> H
    E --> H

    classDef done fill:#d8f0dc,stroke:#2e7d32,color:#1b3d1f
    classDef next fill:#fff4d6,stroke:#b7791f,color:#4a3300
    class V1,PRD,S1,S2,S3,R1,P,VIS,R2 done
    class B,C,D,E,F,G,H next
```

Every acceptance run uses lots never seen before and is run once. All of them since Oct 22 parked
94–100 of 100. Two of them had a wrong park (7474, 7760), as did a truth-pose rerun of 7100–7199 (7154); each was fixed and checked again on
fresh lots, and every release since has 0 wrong parks.

| Next | Why |
|---|---|
| Parallel misses, row-end bays, planning time | 4 of 59 parallel lots still `NO_SPACE_FOUND`; row-end bays are not taken by design; replanning at 5–10 Hz is not measured |
| ROS2 layer at the `Plant` boundary | Real vehicle software speaks ROS2; must give the same results as without it |
| Camera perception of bay lines | LiDAR cannot see lines: position error floor ~20 cm, along-kerb position in parallel bays, sparse lots |
| Moving obstacles | Pedestrians, cars and trolleys; so far only static obstacles were tested |
| Harder conditions | Calibration error, more LiDAR dropouts, actuator delay; night and rain once there is a camera |
| Real sensor recordings, then a small-scale real vehicle | Perception that works in simulation can break on real data |

Each step is a proposal, agreed at its start, and closes with a one-off acceptance run on unseen
lots. Details: [docs/roadmap.md](docs/roadmap.md#bundan-sonra).

## License

[MIT](LICENSE). The clip `assets/pexels_parking_pov.mp4` is stock footage from Pexels and stays
under the [Pexels license](https://www.pexels.com/license/).
