# ihateparking

> Autonomous parking in parking lots the car has never seen: it maps the lot with its own LiDAR,
> finds a bay that is really free, and parks in it without touching anything, or stops and says so.
>
> **Research prototype, simulation only.** Not for controlling a real vehicle.
> Earlier web lab: [ihateparking-zanntidj.manus.space](https://ihateparking-zanntidj.manus.space)
> (see [Earlier stages](#earlier-stages-v1-lab-and-research-website)).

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
is run once, and nothing is tuned on it. Latest release check (dc49f04, merged in
[PR #2](https://github.com/zelihaguven/ihateparking/pull/2), scan-matching localization):

| Check | Parked | Wrong parks | Collisions | Target |
|---|---|---|---|---|
| **Acceptance, fresh lots 7900–7999** | **97/100** | **0** | **0** | ≥ 95%, 0, 0 |
| Development lots 6000–6119 | 119/120 | 0 | 0 | |
| Parallel-only lots 9000–9059 | 55/59 with a free bay | 0 | 0 | |
| MetaDrive 3-D, 40 walled lots | 30/40, every lot with a gap between cars | 0 | 0 contacts | |

Acceptance details: position error median 17 cm / 95th percentile 32 cm (target 25 / 45 cm),
axis 1.7 / 7.0 deg (target 5 / 10 deg), worst bay overlap 82% (target ≥ 80% on every park),
longest park manoeuvre 43 s. History and every earlier run: [docs/progress.md](docs/progress.md);
raw results: [docs/benchmarks/](docs/benchmarks/).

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
[docs/real-system-architecture.md](docs/real-system-architecture.md) (target vehicle architecture).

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

## Earlier stages (v1 lab and research website)

Everything below describes the project before the mission work (October 2026): parking into a
bay that is given in advance, the web lab, the MPC experiments and the synthetic perception
pipeline. It still runs and its tests still pass, but it is not the current goal.

`ihateparking` is an independent project from RoadLens. RoadLens focuses on perception reliability; this repository is becoming an **AI-assisted, safety-supervised autonomous parking stack** for simulation first and vehicle integration later.

The generated tutorial video is an explanatory artifact only. It is not the autonomy core and must not be treated as a realistic sensor or actuator demo.

### v1 goal

Put a nonholonomic vehicle into a perpendicular parking slot in simulation without collision:

```text
parking world -> collision model -> Hybrid A* -> reverse-aware Pure Pursuit -> closed-loop trace
```

#### v1 scope

- 2-D parking world with two parked vehicles, a curb, and a target slot
- Rear-axle bicycle model
- Slot goals converted from footprint centers to rear-axle poses
- Oriented-rectangle collision checking using the separating-axis theorem
- Hybrid A* with forward/reverse motion primitives, steering discretisation and Reeds-Shepp analytic expansion to the exact goal pose
- Segment-aware path tracking: planned-curvature feedforward plus lateral/heading feedback, one gear segment at a time with a stop at every cusp (reverse-aware Pure Pursuit remains selectable)
- Headless matplotlib artifact and JSON metrics
- No dependency on YOLO or RoadLens

### Run

```bash
python3 -m ihateparking.run
```

Artifacts are written to `artifacts/`:

- `parking_run.png` — planned path, actual closed-loop trace, start and final poses
- `metrics.json` — planner/controller metrics
- `trace.json` — world, plan and per-frame trace consumed by the browser replay

### Browser demo

After generating the artifacts, serve the project root:

```bash
python3 -m http.server 8000 --bind 0.0.0.0
```

Open `/web/` to replay the real v1 trace. The dashboard has Play/Pause, step, reset and replay-speed controls, plus live position, heading, steering, gear and mission metrics.

### English Video Assist demo

The `/web/assist.html` page replays a real in-cabin Pexels clip and overlays the output of `ihateparking.video_assist`. The current v1 perception signal is a deterministic orange-boundary/cone detector implemented with OpenCV. It produces English human-in-the-loop suggestions such as `KEEP CENTERED`, `STEER RIGHT GENTLY`, `STEER LEFT GENTLY`, and `STOP — boundary is too close`.

```bash
python3 -m ihateparking.video_assist assets/pexels_parking_pov.mp4
```

The current clip contains a cone driving course, a turn, and a stop, but not a complete reverse parking manoeuvre. This limitation is recorded in `docs/footage-research.md`; the next dataset should add a fixed rear/360 camera view and a continuous parking-slot sequence.

### Self-generated virtual lesson

The `/web/tutorial.html` page plays a locally rendered English parking lesson. It is not stock footage: every frame is generated from the v1 world, Hybrid A* path and closed-loop trace. The lesson explains approach, turning, arc following, wheel straightening and the final stop while showing the steering gauge, path and zero-collision result.

```bash
python3 -m ihateparking.tutorial_video --output assets/ihateparking_virtual_parking_tutorial.mp4
```

### Architecture

```text
world.py       Scenario, vehicle dimensions, slot and collision queries
scenario_generator.py Seeded multi-scenario contract for CARLA/replay
carla_adapter.py Optional CARLA runtime boundary
ai_perception.py Model-independent AI perception interface and validation
lightweight_perception.py NumPy MLP detector for slots and dynamic obstacles
dynamic_safety.py Time-indexed prediction, replanning and emergency braking
ground_truth_benchmark.py Replayable sensor stream and benchmark runner
pedestrian_stress_test.py Deterministic pedestrian crossing safety benchmark
mock_carla_server.py GPU-free JSON-lines server and pipeline smoke test
dashboard.py FastAPI real-time dynamic safety visualization API
parking_search.py Synthetic slot-fit gate, no-go decisions and guarded park simulation
stack_contracts.py Sensor, perception, trajectory, control and safety messages
geometry.py    Pose, oriented rectangles, polygon intersection and distance
planner.py     Hybrid A* search with kinematic motion primitives
reeds_shepp.py Reeds-Shepp curves for the analytic expansion
controller.py  Segment-aware PlanTracker, Pure Pursuit law + simulator
scenario_sweep.py Multi-seed plan-and-execute benchmark
holonomic_heuristic.py Obstacle-aware grid distance for the Hybrid A* heuristic
parking_lot.py Seeded multi-row lot with mixed bay types and occupancy
autopark.py    Bay-level parking: chooses the manoeuvre, plans, executes
render.py      Static visualization for experiments
run.py         Reproducible CLI entry point + browser trace export
video_assist.py OpenCV-based footage perception and English guidance signals
 tutorial_video.py Self-generated instructional parking animation
web/           Static browser replay dashboard
assets/        Research footage used by the Video Assist demo
```

The target real-system architecture is documented in [`docs/real-system-architecture.md`](docs/real-system-architecture.md). The first transport-independent message contracts live in `stack_contracts.py`; they are designed to map to ROS2 messages later without importing ROS2 into the core planner.

### Phase 1–2: scenarios and AI perception boundary

Generate a deterministic scenario suite without requiring CARLA to be installed:

```bash
python3 - <<'PY'
from ihateparking.scenario_generator import ScenarioGenerator
path = ScenarioGenerator().write_suite("artifacts/scenario_suite.json", count=20, seed=100)
print(path)
PY
```

The suite covers perpendicular forward/reverse, parallel forward/reverse and angled forward/reverse parking, with weather, sensor, calibration, occlusion and dynamic-actor metadata. `carla_adapter.py` is intentionally optional and raises a clear error instead of pretending that the CARLA runtime is available.

Phase 2 exposes `ai_perception.py`: a PyTorch/ONNX/TensorRT backend only needs to implement `predict(SensorFrame) -> RawPerceptionOutput`. `NeuralPerceptionAdapter` validates confidence and geometry, then returns the stable `PerceptionFrame` consumed by planning. `GroundTruthBackend` exists only for offline benchmark/replay and is explicitly marked as not for vehicle control.

#### First sensor-flow benchmark

Run the CARLA-independent GroundTruthBackend flow before installing the simulator:

```bash
python3 -m ihateparking.ground_truth_benchmark --count 4 --frames 5
```

This exercises `ScenarioSpec -> SensorFrame stream -> GroundTruthBackend -> NeuralPerceptionAdapter -> PerceptionFrame` and writes `artifacts/ground_truth_benchmark.json`.

#### Lightweight neural perception

`lightweight_perception.py` contains a small fully connected neural network implemented with NumPy. Color/geometry candidate proposals are extracted from the synthetic BEV RGB artifact, fused with depth and LiDAR features, and classified as `slot`, `static_obstacle` or `dynamic_obstacle`. The result is converted to the same `RawPerceptionOutput` contract used by future ONNX/TensorRT backends.

Train the model without PyTorch or a GPU:

```bash
python3 -m ihateparking.lightweight_perception \
  --checkpoint artifacts/lightweight_perception_model.npz
```

The mock server trains or loads its own versioned checkpoint automatically. Its `reset` request accepts `dynamic_actor_count`; dynamic vehicles, pedestrians and shopping carts move along deterministic paths, appear in the GroundTruthBackend stream, and are rendered in the synthetic artifacts for neural detection.

#### CARLA connection and spawning

When the CARLA Python API and server are available, the adapter can load the requested map, enable synchronous mode, set weather, spawn the ego vehicle and attach front/rear RGB, front depth, LiDAR and IMU sensors:

```python
from ihateparking.carla_adapter import CarlaScenarioAdapter
from ihateparking.scenario_generator import ScenarioConfig, ScenarioGenerator

scenario = ScenarioGenerator().generate(ScenarioConfig(seed=7))
with CarlaScenarioAdapter() as adapter:
    plan = adapter.spawn_vehicle_and_sensors(scenario)
    adapter.tick()
```

The current sandbox does not contain CARLA, so the spawn path is validated through a serializable `CarlaSpawnPlan` and an explicit missing-runtime error rather than a fake live run.

#### Local mock CARLA server

For a GPU-free end-to-end contract test, start the local JSON-lines mock server:

```bash
# One-command smoke test: starts an ephemeral TCP server internally, then
# resets, streams synthetic sensors, runs Hybrid A*, and steps controls.
python3 -m ihateparking.mock_carla_server --mode smoke-test --frames 8

# Optional long-running endpoint for a separate client
python3 -m ihateparking.mock_carla_server --mode server --port 2100
```

The smoke test uses the same request boundary as a remote server and writes synthetic `.npy` RGB/depth/LiDAR artifacts. The mock image is explicitly a top-down debug representation, not a photorealistic camera. Supported operations are `health`, `reset`, `sensor_frame`, `plan`, `step`, `spawn_plan` and `shutdown`.

#### Dynamic replanning and safety braking

`dynamic_safety.py` predicts each confident dynamic track over a two-second horizon. It compares predicted overlap and time-to-collision against reaction time, braking distance and a safety margin:

```text
clear envelope       → PROCEED
approaching envelope → REPLAN with dynamic obstacles inserted
emergency TTC        → BRAKE / SAFE_STOP with zero speed
```

The safety layer is conservative by design. A failed replan is converted into an emergency stop rather than an unsafe fallback.

#### FastAPI real-time dashboard

Install the optional dashboard dependencies and start the local visualization:

```bash
python3 -m pip install -r requirements-dashboard.txt
python3 -m ihateparking.dashboard --host 0.0.0.0 --port 8010
```

Open `http://localhost:8010`. The default dashboard starts with **zero dynamic actors** so the basic parking demo is clean and does not manufacture a collision. Set `Dynamic actors` above zero when you explicitly want the moving-actor stress test. The dashboard shows the mock world, planned path, neural slot/obstacle detections, dynamic actor tracks, clearance, braking distance, time-to-collision, replanning events and safety-stop events. The color code is **cyan = ego vehicle**, **red = moving actor/hazard**, **orange = target slot**, and **gray = parked/static obstacle**. A `BRAKE` state holds the vehicle at zero speed but does not stop the telemetry loop; frames continue advancing so the supervisor can observe the hazard clear. `POST /api/tick` advances one perception/control cycle; `POST /api/reset` changes the seed, scenario kind and dynamic actor count.

### Expanded parking scenario coverage

`ScenarioKind` now exposes six deterministic manoeuvre variants:

- `perpendicular_forward`
- `perpendicular_reverse`
- `parallel_forward`
- `parallel_reverse`
- `angled_forward`
- `angled_reverse`

The parallel baseline uses a 6 m manoeuvring slot rather than a barely
vehicle-length gap. This keeps the scenario physically plausible while still
testing tight clearance around parked vehicles.

Forward variants finish nose-in. Reverse variants finish **tail-in**: the
generator flips the slot heading so the rear-axle goal faces out of the bay
(perpendicular reverse ends facing the lane; parallel reverse keeps the
direction of travel). A start pose that would overlap a parked car is slid
along the lane until it has 0.30 m clearance.

### Autopark: tell it which bay, it works out how

```bash
python3 -m ihateparking.autopark --seed 3 --list      # bays and occupancy
python3 -m ihateparking.autopark --seed 3 --bay C4    # park in C4
python3 -m ihateparking.autopark --seed 3             # nearest free bay
```

In a seeded 21-bay lot (parallel, perpendicular and angled rows; parked cars
in about half the bays) the caller names only the bay. The vehicle refuses
an occupied bay. Otherwise it plans nose-in and tail-in (or both kerb
directions), picks the best collision-free plan and drives it in closed
loop. On every free bay of five lots it parked 54 of 54 with no collisions.
See [`docs/autopark.md`](docs/autopark.md).

In the web app, open `/web/autopark.html` and click a bay. The page calls
`POST /api/autopark/run` with `{"seed": 3, "occupancy": 0.5, "bay": "B8"}`
(omit `bay` to take the nearest free bay) and replays the executed trace;
`GET /api/autopark/lot?seed=3` returns the lot geometry.

### Scenario sweep benchmark

Plan and execute every manoeuvre over 100 seeds each and report success rate,
collisions, final position/yaw error, minimum obstacle clearance, manoeuvre
time, path length, gear changes and planning time:

```bash
python3 -m ihateparking.scenario_sweep --seeds 100 --workers 8
```

Latest result (600 cases): **598 parked, 0 collisions**, median final error
0.028 m / 0.9°. The code before the Reeds-Shepp/tracker changes parked 35 of
120 cases on the same protocol. Per-manoeuvre tables, the two remaining
failures and the limitations are in [`docs/scenario-sweep.md`](docs/scenario-sweep.md).

### Deployment export and Docker

Export the NumPy perception checkpoint, algorithmic planner profiles, all six
scenario kinds and SHA-256 manifest:

```bash
python3 scripts/export_pipeline.py --output-dir deployment/export --scenario-count 24 --seed 100
```

The Hybrid A* planner has **no learned weights**; `planning_profiles.json`
exports its search/safety parameters. The exported NumPy checkpoint is a
baseline artifact for the mock pipeline, not a production-certified vehicle
perception model.

Build and run the clean deployment image on a host with Docker:

```bash
docker build -t ihateparking:deployment .
docker run --rm -p 3000:3000 ihateparking:deployment
```

The image is a transport-independent runtime skeleton. Real hardware still
needs validated camera/LiDAR/CAN or ROS2 adapters and a production perception
backend.

### Pedestrian safety stress test

Run a deterministic four-pedestrian crossing scenario. The pedestrians are
placed just outside the ego footprint so a safety stop can be evaluated without
manufacturing a collision:

```bash
python3 -m ihateparking.pedestrian_stress_test \
  --output artifacts/pedestrian_stress.json \
  --frames 90 --pedestrians 4
```

The report includes ground-truth pedestrian visibility, neural dynamic-track
visibility, PROCEED/REPLAN/BRAKE counts, first brake frame, minimum predicted
clearance and contact events.

### Initial experiment protocol

The first benchmark will keep the vehicle and slot fixed while varying:

1. start pose error (position and heading),
2. parking-slot width,
3. obstacle clearance,
4. controller choice (Pure Pursuit vs MPC in v2), and
5. planner expansion budget.

Primary metrics:

- parking success rate,
- collision count,
- final position/yaw error,
- minimum obstacle distance,
- manoeuvre time,
- path length,
- number of gear changes, and
- planning expansions/time.

### Constrained MPC demo

Install the optional SciPy optimizer and run the research comparison from the repository root:

```bash
python3 -m pip install -e '.[mpc]'
python3 scripts/demo_constrained_mpc.py
```

To compare CasADi automatic-differentiation Jacobians supplied to the same SciPy SLSQP optimizer, install the additional optional extra and select the mode:

```bash
python3 -m pip install -e '.[mpc-ad]'
python3 scripts/demo_constrained_mpc.py --horizon 4 --max-iterations 12 --derivative-mode casadi_ad
python3 scripts/benchmark_mpc_derivatives.py --runs 5
```

The benchmark runs the same synthetic scene/configuration in both derivative modes and writes JSON with setup time, callback/evaluation counts, full command-cycle latency including the independent footprint guard, feasibility and safety-stop outcomes. Percentiles are pooled across all measured cycles. CasADi is optional; finite-difference SLSQP remains available without the `mpc-ad` extra.

The script compares the existing reverse-aware Pure Pursuit controller with a direct-shooting
SLSQP MPC in a 2.50 m reverse-in perpendicular slot. Both controllers track the same smooth,
synthetic reverse-in reference and share an additional 0.05 m clearance beyond the configured
world margin; the reference is not a Hybrid A* output. The MPC predicts the rear-axle kinematic
bicycle model and constrains the full vehicle polygon against parked-car polygons and world
bounds. It saves a trajectory/clearance plot and JSON metrics under `artifacts/mpc_demo/`. The
maneuver is one reverse gear segment with static obstacles; it is a simulation demonstration,
not a CARLA, ROS 2, or real-vehicle safety validation. Horizon constraints are sampled at discrete
steps, and every executed MPC step is independently checked by the existing collision model.

### Roadmap

#### v1 — current

- [x] scenario and collision model
- [x] Hybrid A* planner
- [x] closed-loop controller
- [x] reproducible render + metrics
- [x] browser replay dashboard
- [x] automated scenario sweep (`python3 -m ihateparking.scenario_sweep`)

#### v2 — research layer

- [ ] compare Pure Pursuit, Stanley and MPC
- [x] add noisy parking-slot/obstacle estimates (mission: LiDAR noise and dropouts, estimated pose)
- [ ] model uncertainty-aware safety margins
- [ ] dynamic pedestrian/vehicle obstacle
- [x] success-rate benchmark across 100 randomized seeds ([results](docs/scenario-sweep.md))

#### v3 — perception and demo layer

- [ ] camera-based parking-slot segmentation
- [x] top-down local occupancy map (mission: LiDAR occupancy grid)
- [ ] browser-based scenario editor
- [ ] optional CARLA bridge

### Portfolio positioning

> **Built an independent closed-loop autonomous parking system using Hybrid A* motion planning, a rear-axle bicycle model, polygon-based collision checking, and reverse-aware Pure Pursuit control. Evaluated manoeuvre success, collision safety, and planning efficiency in constrained parking scenarios.**


### Permanent research website

The English-language site is served by the FastAPI container (default `PORT=3000`; the process honors the deployment-provided `PORT`). Its routes are `/` (live dynamic-safety console), `/web/` (static trace replay), `/web/assist.html` (sample-footage human-in-the-loop prototype), `/web/tutorial.html` (synthetic lesson), and `/docs` (interactive OpenAPI schema). `GET /manus-routes.json` declares the page routes for the hosting platform.

The console uses same-origin `GET /api/health`, `GET /api/state`, `POST /api/reset`, `POST /api/tick`, and `POST /api/step`. Request models reject unknown maneuvers, actor counts outside 0–6, out-of-range seeds, cycle lengths outside 0.01–0.20 seconds, and manual commands outside the demo’s bounded speed, steering and gear ranges. See `/docs` for the exact schema.

This public site is a **synthetic mock-CARLA research prototype only**. It has no connection to live CARLA, a vehicle, ROS 2, cameras, LiDAR, CAN, steering or braking and is not production-certified. Visitors share one in-memory demo session; resets and process replacement can change/reset its state. It does not save visitor runs. Never use the outputs to operate a real vehicle.

For local development, run `python3 -m ihateparking.dashboard --host 0.0.0.0 --port 3000` and open `http://localhost:3000`. The Docker image uses the same port by default and respects `PORT` when the host provides a different value.


### Interactive constrained-MPC lab

Open `/web/mpc-lab.html` from the FastAPI site or use the **Constrained MPC lab** link in the live console. The page runs the same Python simulation script used by the CLI; it does not approximate controller results in JavaScript. The bounded `POST /api/mpc/run` endpoint accepts `horizon_steps` (3–10), `max_iterations` (5–60), `dt` (0.10–0.25 s), `extra_clearance_m` (0–0.10 m), `warm_start` and `derivative_mode` (`finite_difference` or `casadi_ad`). It returns both trajectories, static-scene geometry, clearance profiles, setup time, callback/Jacobian counts, solver-only timing, full command-cycle p50/p95/p99/max, and deadline misses. The timed cycle includes SLSQP, feasibility checks and the independent next-footprint collision guard; it excludes perception, localization, transport, actuator and hardware scheduling. Runs are transient, and one CPU-intensive run is allowed at a time per worker.

The page distinguishes the selected simulation-step budget from the real-system control periods documented in [`docs/real-system-architecture.md`](docs/real-system-architecture.md). This SLSQP demo is not real-time-certified or suitable for vehicle control. Solver alternatives and reproducible measurements are discussed in [`docs/mpc-solver-performance.md`](docs/mpc-solver-performance.md).

`warm_start` is a boolean API field (default `true`). When enabled, the controller shifts the previous feasible control sequence by one step as the next SLSQP initial guess; the same hard polygon constraints and independent executed-footprint collision check still apply. Disable it to compare against the fresh Pure Pursuit seed.


The `casadi_ad` mode supplies automatic objective and constraint Jacobians to the same SLSQP solver; it is not an acados backend and does not provide a real-time guarantee. Graph setup is measured separately and must not be repeated inside the control cycle. See [`docs/mpc-solver-performance.md`](docs/mpc-solver-performance.md) for the paired benchmark and target-vehicle limitations.


### Synthetic parking suitability simulation

Open `/web/parking-search.html` in the FastAPI application to exercise the candidate assessment flow. The scene selector chooses only a deterministic synthetic layout; the backend derives the verdict from seeded neighboring-car geometry, slot confidence/uncertainty, vehicle dimensions and safety margins. It tests a clear generous bay, nearby cars leaving insufficient width, insufficient depth, an occupied footprint, low-confidence observations, and a case where the bounded planner cannot verify a route. A rejected candidate is `NO-GO / KEEP SEARCHING` and receives zero motion. Only an accepted plan enters the closed-loop simulator, whose independent footprint guard remains enabled.

The positive case is a deliberately spacious **5.0 m × 5.0 m** bay because the current planner has not yet demonstrated reliable search in ordinary compact bays. The observer uses synthetic geometric proposals, not camera images or a trained image detector; a bounded search failure means “no route verified,” not proof that no route exists. This is a simulation experiment, not a real-vehicle control interface.

The page calls the same-origin endpoint `POST /api/parking-search/run` with `{"case":"cars_too_close","seed":100}`. Supported case names are `clear_slot`, `cars_too_close`, `slot_too_short`, `occupied_slot`, `low_confidence`, and `no_verified_path`.
