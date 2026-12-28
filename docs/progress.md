# Progress log

Where the work stands against [prd.md](prd.md), so a new session can resume without redoing anything.

## Seed sets (do not mix them up)

| Set | Seeds | Use |
|-----|-------|-----|
| Baseline | 5000–5099 | Measured once before PRD step 1. Do not tune on it. |
| Development | 6000–6059 | Failure analysis and comparing fixes. |
| Acceptance | 7000–7099 | Untouched. Run only for the final PRD check. |

Run a set: `python -m ihateparking.mission --benchmark FIRST:LAST --workers 12 --json <path>`
(about 17 min for 60 lots on a 14-core Mac).

## Measurements (commit 5e82601 code + centre-error metric)

| Metric | PRD target | Baseline 5000–5099 | Dev 6000–6059 |
|--------|-----------|--------------------|---------------|
| Correct park | ≥ 95% | 74% (74/100) | 75% (45/60) |
| Wrong place | 0 | 1 (5026, parallel) | 1 (6055, parallel) |
| Collisions | 0 | 0 | 0 |
| NO_SPACE_FOUND / TIMEOUT | — | 24 / 1 | 13 / 1 |
| Median / max centre error | ≤ 20 cm | 21 / 129 cm | 26 / 84 cm |
| Median / max axis error | ≤ 5° | 1.9 / 11.2° | 1.7 / 9.0° |
| Median / max time when parked | ≤ 90 / 240 s | 41 / 255 s | 48 / 264 s |

Raw results: [benchmarks/](benchmarks/).

## Findings

1. **Centre error comes from target choice, not tracking.** The final pose lands on the
   detector's target; the target sits off the true bay centre (e.g. seed 5047: target 54 cm
   off, final 54 cm off). The detector keeps the best-scoring lattice anchor instead of the
   middle of the gap between neighbours.
2. **Both wrong parks are parallel bays** in long gaps, where "snug behind the end car"
   straddles two bays.
3. **NO_SPACE_FOUND is the biggest loss** (~24%). Not analysed per lot yet.

## Done (dev set 6000–6059, full missions)

| Commit | Change | Correct park | Wrong | Median / max centre error | Median / max time |
|--------|--------|--------------|-------|---------------------------|-------------------|
| 6193952 | baseline | 45/60 (75%) | 1 | 26 / 84 cm | 48 / 264 s |
| aa85b60 | centre bays between neighbours | 45/60 | 1 | 22 / 84 cm | 47 / 264 s |
| de3afc3 | detect bays in angled rows | 53/60 (88%) | 1 | — | — |
| 0f81706 | more row directions; parallel bays pulled to the kerb | 54/60 (90%) | 0 | 16 / 51 cm | 39 / 187 s |
| e4b2013 | bays in runs of free bays (row lattice) | 55/60 (92%) | 0 | 15 / 47 cm | 35 / 187 s |
| 042dc32 | recovery to seen-free space; waypoints to far frontiers | **58/60 (97%)** | 0 | 18 / 47 cm | 42 / 181 s |

Detector quality is checked in seconds on aisle-sweep maps (dev 6000–6119, held-out 8000–8199):
e4b2013 is 208/208 and 327/327 correct (precision 100%).

## Open failures (dev)

- 6010: no two-flanked free bay; runs of free bays in **angled** rows are not yet placed
  (row lattice works for perpendicular rows only so far).
- 6035: angled run of two free bays; a parallel bay closed by a car on one end and a wall on
  the other is rejected; recovery repeats to the same open spot.

## Acceptance (042dc32, unseen lots 7000–7099, run once)

| PRD metric | Target | Result | |
|---|---|---|---|
| Correct park | ≥ 95% | **99/100** (1 NO_SPACE_FOUND, stopped safely) | met |
| Wrong place | 0 | 0 | met |
| Collisions | 0 | 0 | met |
| Centre error | ≤ 20 cm | median 19.3 cm, max 55 cm; 48 of 99 parks above 20 cm | met as a median only |
| Axis error | ≤ 5° | median 2.2°, max 14.1°; 16 of 99 parks above 5° | met as a median only |
| Time when parked | ≤ 90 / 240 s | median 37 s, max 224 s | met |

Bays parked in: 63 perpendicular, 36 angled, 0 parallel (parallel parking is barely exercised).

## PRD step 2: pose estimation (branch feat/pose-estimation)

`--localization truth | odometry | scan_matching`. The true pose drives the simulation, sensor,
guard and scoring; the stack sees only the estimate.

| Step | Commit | What |
|------|--------|------|
| 2.1 | 153cfce | noisy wheel/steering odometry (scale error, steering bias, noise) |
| 2.2 | 3e5eaaf | mission runs on the estimate |
| 2.3 | 0cf2693 | scan-to-map matching corrects the estimate every scan |

Dev 6000–6059, odometry alone: 58/60, 0 wrong, 0 collisions, but centre error median 24 cm /
p95 46 cm, longest mission 351 s, estimate off by up to 10 m — fails the PRD alignment and time
targets. Scan matching on 6 drifting lots: estimate error 0.18–1.65 m -> 0.03–0.21 m.

Dev 6000–6059 with scan matching (0cf2693): 57/60, 0 wrong, 0 collisions, centre error median
19 cm / p95 38 cm, axis 2.2° / 7.2°, longest 214 s, estimate error median 6 cm / max 59 cm. All
PRD targets met on dev, success right at 95%.

## Parallel parking (scenario `--scenario parallel`, seeds 9000–9059, scan matching)

| Commit | Correct park | Wrong |
|--------|--------------|-------|
| 0cf2693 | 6/59 | 1 (9021: parked past the end of a row) |
| 7428a63 | 23/59 | 0 |
| a9d9a69 | 32/59 | 1 (9016: kerb was the side of a perpendicular car) |
| ffc2211 | 34/59 | 0 |
| be69ac4 (wall-end bays) | **55/59** | **0** |

ffc2211 (parallel scenario): 0 collisions; axis error median 0.8° / p95 5.0°; centre error
median 42 cm / p95 109 cm, almost all along the bay (a 4.4 m car in a 6.2–7.0 m bay; bay ends
known only from parked cars that sit up to 1 m off centre; across the bay p95 is 25 cm); longest
mission 289 s. Remaining failures: 25 NO_SPACE_FOUND (mostly free bays only at the wall end of a
row), 1 TIMEOUT.

Mixed dev 6000–6059 at a9d9a69 (scan matching): 58/60, 0 wrong, 0 collisions; centre error p95
63 cm because the car now often picks the nearer parallel bay (missions are faster: parallel
parks in 25–37 s instead of 80–150 s).

PRD questions raised by this: centre error along a parallel bay, and the 240 s limit when the car
must explore a whole lot to find its only kind of free bay.

Failures at 7428a63: 22 lots whose free bays are only at the wall end of a row or in runs with
parked cars on one side, 13 lots with a free bay between two cars (being diagnosed: mostly
detected but rejected as "no route", i.e. the parallel manoeuvre is not planned), 1 lot with
no free bay.

### Wall-end bays (user decision b: park like a driver) — tried, not adopted

Detector precision must stay 100% (one false detection is a wrong park). Measured with
`scripts/eval_detector.py` on dev 6000–6119, held-out 8000–8199 and parallel 9000–9059:

1. Extend the kerb lattice towards a wall across the kerb: no gain (rows at the wall end show
   only 1–2 whole cars; the lattice needs 3), and it mislabelled some car ends as walls.
2. Accept any one-car gap closed at both ends: 26 + 54 false detections in mixed lots (a car
   placed sideways across perpendicular bays).
3. + require an unbroken kerb: 17 + 43 false.
4. + require each end to be a car parked along the kerb or a wall across it: 3 + 5 false, for
   +1 correct parallel detection.

None is safe enough. Next idea if revisited: decide the bay kind of a whole row first
(parallel vs perpendicular, from the parked cars' orientation), then apply gap rules only in
rows known to be parallel.

## Against the PRD rules of 2026-10-29 (57ad0bd, scan matching)

Position error = centre error for perpendicular/angled bays, lateral error for parallel bays.
Park time = from committing to the bay to standing in it.

| Metric | Target | Mixed dev 6000–6059 | Parallel 9000–9059 |
|---|---|---|---|
| Correct park | ≥ 95% | 58/60 (97%) ✅ | 34/59 (58%) ❌ |
| Wrong park / collisions | 0 / 0 | 0 / 0 ✅ | 0 / 0 ✅ |
| Overlap, every park | ≥ 80% | min 89.6% ✅ | min 81.7% ✅ |
| Position error median / p95 | ≤ 20 / 40 cm | 17 / 39 cm ✅ | 20.4 / 26 cm (median 0.4 cm over) |
| Axis error median / p95 | ≤ 5° / 10° | 1.8° / 7.2° ✅ | 0.8° / 5.0° ✅ |
| Total time median | ≤ 90 s | 40 s ✅ | 72 s ✅ |
| Park time worst | ≤ 240 s | 50 s ✅ | 91 s ✅ |

Both are development sets (tuned on); the step 2 sign-off needs a fresh acceptance run.

## Step 2 acceptance (d4cbb6f, scan matching, unseen mixed lots 7100–7199, run once)

| PRD metric | Target | Result | |
|---|---|---|---|
| Correct park | ≥ 95% | **98/100** (2 NO_SPACE_FOUND, stopped safely) | met |
| Wrong park / collisions | 0 / 0 | 0 / 0 | met |
| Overlap, every park | ≥ 80% | min 90% | met |
| Position error median / p95 | ≤ 20 / 40 cm | **22.7 / 40.2 cm** | **missed** (by 2.7 cm / 2 mm) |
| Axis error median / p95 | ≤ 5° / 10° | 2.0° / 7.3° | met |
| Total time median | ≤ 90 s | 35 s | met |
| Park time worst | ≤ 240 s | 44 s | met |
| Pose estimate error at the end | — | median 5 cm, max 21 cm | |

Bays parked in: 60 perpendicular, 27 angled, 11 parallel. Position error by kind: perpendicular
25 / 38 cm, angled 26 / 45 cm, parallel (lateral) 16 / 26 cm. Step 1 acceptance (truth pose, lots
7000–7099) had perpendicular 19 / 40 cm and angled 21 / 38 cm; different lots, so how much of the
rise comes from pose estimation is not separated yet.

### Where the position error comes from

- Same lots 7100–7199 with the true pose: 96/100 correct, **1 wrong park (7154)**, position error
  median 20.6 / p95 39.1 cm. On the 65 parks into the same bay, pose estimation adds 0.7 cm on
  average: localization is not the cause.
- 7154 was a run bay placed from a lattice aliased onto the edge of the width range (2.45 m for a
  2.83 m row); fixed in 98c0062 (lattice on a range edge is refused). Lots 7100–7199 were opened
  for this bug, so the next acceptance run uses fresh lots (7200–7299).
- Tracking is not the cause either: on 34 dev missions the car stops 3.6 cm (median, p95 8.4 cm)
  from its target; the target itself is 20 cm (median, p95 37 cm) from the true bay centre.
- Detector target error on dev sweeps, perpendicular / angled: along 11 / 10 cm, lateral 10 / 12 cm
  (medians). With bay lines invisible and parked cars up to ~0.45 m off their bay centre, a ~20 cm
  median is close to the floor of what neighbours can tell; seeing the lines (camera) would lift it.

## Step 2 acceptance, second run (98c0062, scan matching, fresh lots 7200–7299, run once)

| PRD metric | Target | Result | |
|---|---|---|---|
| Correct park | ≥ 95% | **94/100** (5 NO_SPACE_FOUND, 1 TIMEOUT; all stopped safely) | **missed by 1** |
| Wrong park / collisions | 0 / 0 | 0 / 0 | met |
| Overlap, every park | ≥ 80% | min 95.2% | met |
| Position error median / p95 | ≤ 25 / 45 cm | 21.3 / 40.9 cm | met |
| Axis error median / p95 | ≤ 5° / 10° | 2.1° / 7.0° | met |
| Total time median | ≤ 90 s | 39 s | met |
| Park time worst | ≤ 240 s | 61 s | met |
| Pose estimate error at the end | — | median 5 cm, max 74 cm | |

Bays parked in: 58 perpendicular, 34 angled, 2 parallel. The two acceptance runs (98/100 on
7100–7199, 94/100 here) bracket the 95% target; step 2 is not signed off. These lots are not
to be analysed (no tuning on acceptance data).

## Step 2 acceptance, third run (8abb834, scan matching, fresh lots 7300–7399, run once) — signed off

| PRD metric | Target | Result | |
|---|---|---|---|
| Correct park | ≥ 95% | **100/100** | met |
| Wrong park / collisions | 0 / 0 | 0 / 0 | met |
| Overlap, every park | ≥ 80% | min 89.1% | met |
| Position error median / p95 | ≤ 25 / 45 cm | 21.5 / 42.0 cm | met |
| Axis error median / p95 | ≤ 5° / 10° | 2.1° / 5.9° | met |
| Total time median | ≤ 90 s | 35 s | met |
| Park time worst | ≤ 240 s | 48 s | met |
| Pose estimate error at the end | — | median 4.5 cm, max 41 cm | |

Bays parked in: 53 perpendicular, 35 angled, 12 parallel. Between the second (94/100) and this
run: lattice width-edge rule (7154), closing-side 2.1 m, snap reach 1.5 m, row direction by
whole-car evidence. The three step-2 acceptance runs were 98, 94 and 100 of 100 (0 wrong parks
in all), so the true rate is around 95–99%, not 100%.

Dev lots 6000–6119 at 8abb834: 115/120; the five failures are sparse lots whose free bays sit in
long runs with too few parked cars for a lattice (e.g. 6066: three cars per row). Placing a car
there needs the bay lines, i.e. camera perception.

## Step 3 (MetaDrive) and its fixes, then a fresh acceptance (f2ba1ea, lots 7600–7699)

MetaDrive (see docs/metadrive.md) exposed weaknesses the built-in simulator hid; fixed since the
step-2 sign-off:
- heading from a yaw-rate gyro when the plant has one (b143d67);
- 0.30 m clearance while exploring, 0.15 m in the park manoeuvre (f2cefed);
- acceptance 7400–7499 then had a wrong park (7474): lattice width edge rule widened, bays pulled
  in to a square back (bf9cd2a, f2ba1ea);
- evaluate_parking computed along/lateral error with the wrong bay's axis (94eda15): parallel
  lateral errors had been over-reported; parks and verdicts were never affected.

| PRD metric | Target | 7600–7699 (scan matching) |
|---|---|---|
| Correct park | ≥ 95% | **96/100** |
| Wrong park / collisions | 0 / 0 | 0 / 0 |
| Overlap, every park | ≥ 80% | min 84.3% |
| Position error median / p95 | ≤ 25 / 45 cm | 16.1 / 36.3 cm |
| Axis error median / p95 | ≤ 5° / 10° | 2.5° / 7.1° |
| Total time median / park time worst | ≤ 90 / 240 s | 38 / 69 s |

By kind: perpendicular 17 / 33 cm, angled 14 / 37 cm, parallel (lateral) 21 / 47 cm.
Acceptance lots used so far: 7000–7699. Next acceptance needs lots ≥ 7700.

MetaDrive, 40 walled lots at 0c353d2: 29 of 29 lots with a gap between cars parked correctly, the
11 without one stopped; 0 contacts, 0 wrong parks, 0 timeouts (see docs/metadrive.md). Built-in dev
6000–6119 at 0c353d2: 116/120, 0 wrong parks.

## Release check before merging to master (08f6bb0)

Acceptance 7700–7799 (6413938) had a wrong park (7760): a "near the goal" park plan ending 16 deg
off; fixed in 08f6bb0 (a park plan must end within 0.25 m / 5 deg of the bay's goal). Then:

| Check | Result |
|---|---|
| Acceptance, fresh lots 7800–7899 (scan matching) | **97/100, 0 wrong, 0 collisions**, overlap min 90%, position 16 / 35 cm, axis 1.9 / 6.8 deg, park time max 44 s |
| Built-in dev 6000–6119 | 116/120, 0 wrong, 0 collisions |
| MetaDrive, 40 walled lots | 29/29 lots with a gap parked; 0 contacts, 0 wrong parks, 0 timeouts |

Acceptance lots used so far: 7000–7899. Next acceptance needs lots ≥ 7900.

## Wall-end parallel bays adopted (be69ac4, scan matching)

The wip rule (wall across the kerb on one side, a car parked along the kerb on the other) plus
two row-level checks: the aisle beside the closing car runs on 2 m past its far end (8061), and
both end cars of a gap between two cars have the aisle beside them (11063, also on master).

| Check | Result |
|---|---|
| Parallel scenario 9000–9059 | **55/59** (was 34), 0 wrong, 0 collisions, lateral 24 / 34 cm, park time max 51 s, min overlap 86% |
| Dev 6000–6119 | 119/120, 0 wrong, 0 collisions |
| Detector, fresh 9100–9299 parallel | 160/160 true |
| Detector, 11000–12299 mixed | 1340 true, 1 false (12144, also on master, see below) |

Open: 12144, a run of three free perpendicular bays where the parked cars stand about 6 deg off
the painted lines; the lattice from the cars puts the bay 0.86 m off (overlap 76%). Lot
11000–12299 and 9100–9299 are now used for detector work.

## Detector fixes (1551495): run bays square to their kerb, whole closing cars, wider centring

Three false detections, all also on master: 12144 (cars skewed in their bays, row read 10 deg
off), 12014 (two cars seen as one outline closing a run), 13036 (a neighbour beyond the flank
search). Detector, true / false: fresh 14000–14299 764/0 (master 663/2), 6000–6119 273/0 (243),
8000–8199 439/0 (388), 11000–11299 714/0, 12000–12299 745/0, 13000–13299 667/0, parallel
9000–9299 246/0. Lots 13000–14299 are now used for detector work.

## Release check before merging to master (dc49f04 = 1551495 + docs, scan matching, 2026-12-20)

| Check | Result |
|---|---|
| Acceptance, fresh lots 7900–7999 (run once, nothing tuned on them) | **97/100, 0 wrong, 0 collisions**, overlap min 82%, position 17 / 32 cm, axis 1.7 / 7.0 deg, park time max 43 s |
| Built-in dev 6000–6119 | 119/120, 0 wrong, 0 collisions (one NO_SPACE_FOUND) |
| Parallel 9000–9059 | 55/59, 0 wrong, 0 collisions (same as be69ac4) |
| MetaDrive, 40 walled lots 101–140 | 30/40 parked, every lot with a gap between cars parked (plus 119, which had none); 0 contacts, 0 wrong parks |

Position error uses the PRD definition (parallel bays: lateral error only). The summary's
`p95_center_error_m` counts the along-kerb error of parallel bays too and reads 47 cm; the 14
parallel parks (6 at 08f6bb0) are the eight worst by that measure. Not parked: 7940, 7957, 7960,
all NO_SPACE_FOUND.

Acceptance lots used so far: 7000–7999. Next acceptance needs lots ≥ 8000 outside the detector
ranges (8000–8199 is used), e.g. 16000+.

## Roadmap B1-B3 (feat/short-term-b, scan matching, 2026-12-26)

Run in a 4-core cloud container, 4 missions at a time. Small numeric differences change which lots
are lost: the master code loses 9021 and 9030 there and parked in them on the Mac.

| Check | Before (dc49f04, Mac) | Now |
|---|---|---|
| **Acceptance, fresh lots 16000–16099, run once** | 97/100 (7900–7999) | **99/100**, 0 wrong, 0 collisions, position 17 / 37 cm, axis 1.1 / 5.1 deg, min overlap 90%, longest park 62 s |
| Parallel 9000–9059 (59 with a free bay) | 55 | **57** (58 in the run before), 0 wrong, 0 collisions, min overlap 90% |
| Dev 6000–6119 | 119/120 | 119/120, 0 wrong, 0 collisions, min overlap 90% |
| MetaDrive, 40 walled lots 101–140 | 30 | **39**, 0 wrong, 0 contacts |
| Detector, 1,980 lots, 360 of them on the whole-lot map | | 4,509 true, 0 false |
| Detector, MetaDrive 101–292, car driven down the aisle | | 449 true, 0 false |

Lots never used before in the detector check: 14300–14399, 15000–15399 mixed and 9300–9399
parallel. They count as used now. The whole-lot maps (45 random viewpoints) are a harder check
than one aisle.

B1, one line per lost lot:

- 9005: parks in most runs (4 recoveries on the way), lost in the last one: no way out of a tight spot.
- 9027: the car closing the row was cut off by the map's edge, 50 m from the start; and three free
  bays between only two cars had no lattice. Map window now follows what was seen; two cars that
  fit only one number of bays place them. Parks in one run and not in another: the coarse search
  finds no way out of a dead end (open).
- 9031: never reached the bay's aisle. Each scan swapped two far frontiers of nearly equal score
  and the car went to and fro; aiming at one three times also dropped it before arrival. The car
  now keeps to the frontier it set out for. Escape plans are re-checked with the clearance they
  were made with (they were dropped after every scan).
- 9046: map edge again, and two bays between two cars.
- 9021, 9030 (lost on this machine only): 9030 as 9031. 9021 parked in the last run; two cars bumper to
  bumper read as one 9.6 m outline there, kept as "a wall" on purpose.

B2: a bay beside the last car of a row is accepted when the row's kerb is *seen* to stop, the
kerb is seen all the way from the car to that end, and a whole bay fits in between. Perpendicular
rows only. Rejected on the way: a side wall as the end of a row (room to turn in MetaDrive), an
unseen end, angled rows (kerb runs on), a lattice carried two bays on (12167).

B3: every mission records its decisions (``decision_times_s``). Target, agreed on 2026-12-26: 95% of the
decisions (bay search and planning) under 5 s. Wall clock, four missions at once on 4 cores:

| Decision time | median | 95% | worst |
|---|---|---|---|
| Before (parallel and dev sets) | 3.1 s | 25.5 s | 58.6 s |
| Now, parallel and dev sets | 1.5 s | **3.6 s** | 7.6 s |
| Now, acceptance lots | 1.5 s | **3.4 s** | 6.2 s |

Three quarters of the slow decisions went into the curves tried from every search node into the
bay. Now a few poses along a curve are checked first; the last stretch into the bay, shared by
most curves, is checked once per kind; curves are ranked before they are verified; a move is
checked for collisions only if it reaches its pose for less than before; and the search for the
second heading stops once it cannot be cheaper than the first. All but the last leave the plans as
they were: 16 saved searches give the same costs, 2 of them through another curve of equal cost.
Detection had already become about 4x faster.

False detections of the old rules, also on master, now fixed:

- 11508: six bays of 2.5 m and five of 2.9 m both fit the cars of a row, and the wrong one won. No
  bay is placed when another width fits almost as well and puts the bay elsewhere (costs 14 of
  1,514 bays).
- 6040 on the whole-lot map: the bay's axis was the mean over all edges beside it, so a neighbour's
  end face and an oblique kerb turned it by 15 deg. Only edges that run along the bay count now.
  Axis error on whole-lot maps: 95% 6.9 -> 3.8 deg, worst 12.3 -> 5.7 deg.

Open: 9027, 6001 and 16066 end with "no reachable frontier" (no way out of a tight spot).

## Next steps

1. PR of feat/parallel-wall-end to master (release check above passed).
2. ROS2 layer over stack_contracts.
3. Camera line perception (sparse lots, position-error floor).

## Against a simple rule

`scripts/compare_baseline.py` swaps only the park decision for "take the first gap between two
obstacles that the car fits in" (`gap`), or the same with something behind it too (`enclosed`).
Exploration, including driving up to promising gaps, is unchanged.

The rule has one setting: how much of each side must be closed. Tuned on 24 development lots
(6000-6023), scan matching, correct parks:

| Share closed | 0.5 | 0.7 | 0.8 | 0.9 |
|---|---|---|---|---|
| `gap` | 7 | **16** | 14 | 12 of 23 (run cut short) |
| `enclosed` | 9 | **16** | 14 | 12 |

`gap` at 0.7 then ran once on 7900-7999: 70 correct, 27 wrong, 3 stopped, 0 collisions
([raw](benchmarks/simple_gap_7900-7999.json)). The full stack's 97 / 0 / 3 / 0 is the stored
dc49f04 acceptance run; the code had not changed when the rule ran, and lots 7900-7903 gave identical
results when run again. Of the 27 wrong parks, 24 stood more than 45 degrees off the bay they were mostly in,
across neighbouring free bays.

Repeated with the current version (28 December 2026). `gap` was tuned again on lots 6000-6023, correct
parks: 6 at 0.5, **14** at 0.7, 13 at 0.8, 11 at 0.9. At 0.7 it then ran once on 16000-16099:

| Lots 16000-16099 | Parked | Wrong parks | Stopped | Collisions |
|---|---|---|---|---|
| Full stack (stored acceptance run) | **99** | **0** | 1 | 0 |
| `gap` at 0.7 ([raw](benchmarks/simple_gap_16000-16099.json)) | 66 | 34 | 0 | 0 |

The parking code has not changed since that acceptance run. Of the 34 wrong parks, 27 stood more than 45
degrees off the bay they were mostly in. `enclosed` was not repeated.

A limit: this is one simple rule with one tuned setting. A better simple rule may exist.
