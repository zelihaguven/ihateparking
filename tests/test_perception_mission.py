import contextlib
import io
import itertools
import math
import unittest

import numpy as np
from scipy import ndimage

from ihateparking.geometry import Pose, polygons_intersect
from ihateparking.lidar import LidarConfig, scan, sensor_origin
from ihateparking.mission import FRONTIER_SAME_M, MissionConfig, _frontier_goal, evaluate_parking, main, run_mission, scenario_lot
from ihateparking.occupancy_map import FREE, OCCUPIED, SEEN_MARGIN_M, MapWorld, OccupancyGrid
from ihateparking.procedural_lot import generate_lot
from ihateparking.row_lattice import fit_lattice, snap_to_row, two_car_offset
from ihateparking.slot_detector import detect_slots
from ihateparking.world import ParkingWorld, RectangleObstacle, VehicleSpec

EXACT = LidarConfig(beams=360, range_noise_std=0.0, dropout=0.0)


def _march(origin, angle, obstacles, max_range, step=0.005):
    for k in range(1, int(max_range / step)):
        x, y = origin[0] + math.cos(angle) * k * step, origin[1] + math.sin(angle) * k * step
        for obstacle in obstacles:
            c, s = math.cos(obstacle.yaw), math.sin(obstacle.yaw)
            dx, dy = x - obstacle.center[0], y - obstacle.center[1]
            if abs(c * dx + s * dy) <= obstacle.length / 2 and abs(-s * dx + c * dy) <= obstacle.width / 2:
                return k * step
    return math.inf


class LidarTests(unittest.TestCase):
    def test_ranges_match_ray_marching(self) -> None:
        obstacles = [RectangleObstacle("a", (6.0, 1.0), 4.5, 1.9, 0.4), RectangleObstacle("b", (-3.0, -5.0), 0.3, 12.0, 0.0)]
        pose = Pose(0.0, 0.0, 0.2)
        result = scan(pose, obstacles, VehicleSpec(), EXACT, np.random.default_rng(0))
        for index in range(0, 360, 9):
            expected = _march(result.origin, result.angles[index], obstacles, EXACT.max_range)
            if math.isinf(expected):
                self.assertFalse(result.hits[index])
            else:
                self.assertAlmostEqual(result.ranges[index], expected, delta=0.01)

    def test_beam_parallel_to_a_wall_does_not_hit_it(self) -> None:
        # Regression: an exactly parallel beam used to report range 0.
        wall = RectangleObstacle("wall", (0.0, 5.0), 20.0, 0.3, 0.0)
        result = scan(Pose(0.0, 0.0, 0.0), [wall], VehicleSpec(), EXACT, np.random.default_rng(0))
        self.assertGreater(result.ranges[result.hits].min(), 4.0)


class OccupancyGridTests(unittest.TestCase):
    def test_scan_marks_free_space_and_the_obstacle(self) -> None:
        wall = RectangleObstacle("wall", (0.0, 6.0), 30.0, 0.3, 0.0)
        pose = Pose(0.0, 0.0, 0.0)
        grid = OccupancyGrid((0.0, 0.0))
        for _ in range(3):
            grid.integrate(scan(pose, [wall], VehicleSpec(), EXACT, np.random.default_rng(0)))
        states = grid.states()
        ox, oy = sensor_origin(pose, VehicleSpec())
        row, col = grid.to_cell(ox, oy + 3.0)
        self.assertEqual(states[row, col], FREE)
        row, col = grid.to_cell(ox, 5.9)
        self.assertEqual(states[row, col], OCCUPIED)

    def test_dropouts_do_not_punch_free_space_through_walls(self) -> None:
        wall = RectangleObstacle("wall", (0.0, 6.0), 60.0, 0.3, 0.0)
        noisy = LidarConfig(dropout=0.2)
        grid = OccupancyGrid((0.0, 0.0))
        rng = np.random.default_rng(3)
        for _ in range(20):
            grid.integrate(scan(Pose(0.0, 0.0, 0.0), [wall], VehicleSpec(), noisy, rng))
        states = grid.states()
        rows, cols = np.nonzero(states == FREE)
        _, ys = grid.cell_center(rows, cols)
        self.assertLess(ys.max(), 6.2)

    def test_map_window_follows_what_was_seen(self) -> None:
        # Regression (9027, 9046, parallel scenario): the lot reached past the
        # map's edge 50 m from the start, and the car closing a row was cut off.
        wall = RectangleObstacle("wall", (60.0, 0.0), 0.3, 8.0, 0.0)
        grid = OccupancyGrid((0.0, 0.0))
        self.assertFalse(grid.recentre())
        grid.integrate(scan(Pose(25.0, 0.0, 0.0), [], VehicleSpec(), EXACT))
        grid.integrate(scan(Pose(40.0, 0.0, 0.0), [wall], VehicleSpec(), EXACT))
        seen = int(grid.observed.sum())
        inside = grid.states()[grid.to_cell(41.0, 1.0)]
        self.assertTrue(grid.recentre())
        self.assertEqual(int(grid.observed.sum()), seen)
        self.assertEqual(grid.states()[grid.to_cell(41.0, 1.0)], inside)
        grid.integrate(scan(Pose(40.0, 0.0, 0.0), [wall], VehicleSpec(), EXACT))
        self.assertEqual(grid.states()[grid.to_cell(59.9, 0.05)], OCCUPIED)


def _aisle_sweep(seed: int, scenario: str = "mixed", half_m: float = 20.0):
    """The lot and the map from driving straight along the start aisle, ``half_m`` each way."""
    lot = scenario_lot(seed, scenario)
    world = ParkingWorld(lot.bounds, list(lot.obstacles), lot.bays[0].slot, lot.start, lot.vehicle)
    grid = OccupancyGrid((lot.start.x, lot.start.y))
    rng = np.random.default_rng(seed)
    for d in np.arange(-half_m, half_m + 0.1, 1.0):
        pose = Pose(lot.start.x + d * math.cos(lot.start.yaw), lot.start.y + d * math.sin(lot.start.yaw), lot.start.yaw)
        if not world.is_collision(pose):
            grid.integrate(scan(pose, lot.obstacles, lot.vehicle, rng=rng))
    return lot, grid


class MapWorldTests(unittest.TestCase):
    def test_distances_are_those_of_the_whole_map(self) -> None:
        lot = generate_lot(6001)
        grid = OccupancyGrid((lot.start.x, lot.start.y))
        grid.integrate(scan(lot.start, lot.obstacles, lot.vehicle, rng=np.random.default_rng(0)))
        for unknown_is_obstacle in (True, False):
            world = MapWorld(grid, lot.vehicle, lot.start, unknown_is_obstacle=unknown_is_obstacle)
            whole = ndimage.distance_transform_edt(~world.blocked) * grid.config.resolution
            worked_out = np.isfinite(world.distance)
            np.testing.assert_array_equal(world.distance[worked_out], whole[worked_out])
            self.assertTrue((whole[~worked_out] > SEEN_MARGIN_M).all())


class SlotDetectorTests(unittest.TestCase):
    def test_finds_bays_in_angled_rows(self) -> None:
        # Regression: staggered neighbours in angled rows used to be read as
        # a wall and a missing flank, so angled bays were never detected.
        for seed in (105, 112):
            lot, grid = _aisle_sweep(seed)
            kinds = [evaluate_parking(lot, c.goal(c.axis_yaw, lot.vehicle)).get("bay_kind") for c in detect_slots(grid, lot.vehicle)]
            with self.subTest(seed=seed):
                self.assertIn("angled", kinds)

    def test_finds_bays_in_a_run_of_free_bays(self) -> None:
        # Bays with no parked neighbour on one or both sides are placed from
        # the lattice of the row's parked cars.
        for seed in (131, 133):
            lot, grid = _aisle_sweep(seed)
            found = []
            for candidate in detect_slots(grid, lot.vehicle):
                verdict = evaluate_parking(lot, candidate.goal(candidate.axis_yaw, lot.vehicle))
                bay = next((b for b in lot.bays if b.bay_id == verdict.get("bay")), None)
                if bay is None or not verdict["in_bay"]:
                    continue
                neighbours = [o for o in lot.bays if o is not bay and o.kind == bay.kind and math.dist(o.slot.center, bay.slot.center) < bay.slot.width * 1.45]
                found.append(sum(o.occupied for o in neighbours))
            with self.subTest(seed=seed):
                self.assertTrue(any(flanks < 2 for flanks in found), found)

    def test_finds_parallel_bays_in_a_run_along_the_kerb(self) -> None:
        # Parallel bays with a parked car at one end only are placed from the
        # lattice of cars along the kerb; every detection must be a free bay.
        for seed in (333, 346):
            lot, grid = _aisle_sweep(seed, "parallel")
            found = []
            for candidate in detect_slots(grid, lot.vehicle):
                verdict = evaluate_parking(lot, candidate.goal(candidate.axis_yaw, lot.vehicle))
                with self.subTest(seed=seed, center=candidate.center):
                    self.assertTrue(verdict["in_bay"], verdict)
                bay = next((b for b in lot.bays if b.bay_id == verdict.get("bay")), None)
                if bay is not None:
                    neighbours = [o for o in lot.bays if o is not bay and o.kind == bay.kind and math.dist(o.slot.center, bay.slot.center) < bay.slot.length * 1.45]
                    found.append(sum(o.occupied for o in neighbours))
            with self.subTest(seed=seed):
                self.assertTrue(any(flanks < 2 for flanks in found), found)

    def test_detections_on_unseen_lots_are_real_free_bays(self) -> None:
        checked = 0
        for seed in (101, 102, 103, 104, 105, 112, 123, 131, 133):
            lot, grid = _aisle_sweep(seed)
            for candidate in detect_slots(grid, lot.vehicle):
                pose = candidate.goal(candidate.axis_yaw, lot.vehicle)
                verdict = evaluate_parking(lot, pose)
                with self.subTest(seed=seed, center=candidate.center):
                    self.assertTrue(verdict["in_bay"], verdict)
                checked += 1
        self.assertGreater(checked, 0)

    def test_no_false_bays_where_rows_mislead(self) -> None:
        # Regressions, each a false detection (a wrong park) found on fresh
        # lots, mapped as scripts/eval_detector.py maps them:
        # 8061 wall-end gap beside a row's end car parked square to the lot wall;
        # 11063 two rows' end cars along the aisle's end wall, read as a parallel gap;
        # 12144 cars skewed in their bays, the row read 10 deg off, a run bay 0.86 m off;
        # 12014 two cars seen as one outline closing a run, the lattice half a bay off;
        # 13036 a neighbour beyond the flank search, the bay left snug to the other;
        # past the end of a row: 9070, 9106, 11274 angled rows whose kerb runs on, 9095, 11075,
        # 11525 a car's nose read as the kerb, 12167 a pillar and a lattice carried two bays on;
        # 11508 a run that six bays of 2.5 m and five of 2.9 m both fit.
        for seed, scenario in ((8061, "mixed"), (11063, "mixed"), (12144, "mixed"), (12014, "mixed"), (13036, "mixed"), (9070, "parallel"), (9095, "parallel"), (9106, "parallel"), (11075, "mixed"), (11274, "mixed"), (11525, "mixed"), (12167, "mixed"), (11508, "mixed")):
            lot, grid = _aisle_sweep(seed, scenario, half_m=30.0)
            for candidate in detect_slots(grid, lot.vehicle):
                verdicts = [evaluate_parking(lot, candidate.goal(heading, lot.vehicle)) for heading in candidate.headings()]
                with self.subTest(seed=seed, center=candidate.center):
                    self.assertTrue(any(v["in_bay"] for v in verdicts), verdicts[0])


    def test_bay_at_the_seen_end_of_a_row(self) -> None:
        # MetaDrive's lot: a kerb as long as its row of six bays, a wall 0.5 m
        # behind it that runs on for 6 m to a corner. The free bay at the row
        # end is found; the room between the row and the corner is no bay
        # (110, 118 there), nor with a pillar just past the kerb (9027).
        width, length = 2.7, 5.2
        for occupied in ((1, 2, 3, 4, 5), (1, 4), (0, 2, 5), (0, 1, 2, 3, 4, 5)):
            for pillar in (False, True):
                things = [RectangleObstacle("kerb", (8.1, length + 0.1), 16.2, 0.2, 0.0), RectangleObstacle("wall", (8.1, length + 0.7), 28.2, 0.2, 0.0)]
                things += [RectangleObstacle("end", (x, 0.0), 0.2, 24.0, 0.0) for x in (-6.0, 22.2)]
                things += [RectangleObstacle(f"car{k}", (width * (k + 0.5), length / 2.0 + 0.2), 4.5, 1.85, math.pi / 2) for k in occupied]
                if pillar:
                    things += [RectangleObstacle("pillar", (x, length + 0.1), 0.6, 0.6, 0.0) for x in (-0.6, 16.8)]
                grid = OccupancyGrid((8.0, 0.0))
                rng = np.random.default_rng(0)
                for x in np.arange(-4.0, 20.1, 1.5):
                    grid.integrate(scan(Pose(float(x), -4.0, 0.0), things, VehicleSpec(), rng=rng))
                bays = {round(c.center[0] / width - 0.5, 1) for c in detect_slots(grid, VehicleSpec())}
                with self.subTest(occupied=occupied, pillar=pillar, bays=bays):
                    for bay in bays:
                        self.assertLess(abs(bay - round(bay)), 0.2)
                        self.assertIn(round(bay), range(6))
                        self.assertNotIn(round(bay), occupied)
                    if 0 not in occupied and 1 in occupied:
                        self.assertIn(0, {round(bay) for bay in bays})

class RowLatticeTests(unittest.TestCase):
    def test_two_cars_place_the_parallel_bays_between_them(self) -> None:
        # 9027: three free bays between two cars; the distance fits four bay
        # lengths only. 36 m fits five long bays or six short ones: no answer.
        def cars(gap):
            return [(-9.0, -4.5), (gap - 9.0, gap - 4.5)]

        offset, _ = two_car_offset(cars(27.7), [], 4.5)
        self.assertAlmostEqual(offset, -6.75 + 27.7 / 4.0, places=6)
        self.assertIsNone(two_car_offset(cars(36.0), [], 4.5))
        self.assertIsNone(two_car_offset(sorted(cars(27.7) + [(1.0, 1.4)]), [], 4.5))  # something in between

    def test_fit_recovers_bay_width_and_phase_from_jittered_cars(self) -> None:
        rng = np.random.default_rng(0)
        bays = [k for k in range(-6, 7) if k not in (0, 1, 2)]  # a run of three free bays
        centres = [0.4 + 2.62 * k + rng.uniform(-0.45, 0.45) for k in bays]
        width, phase = fit_lattice(centres)
        self.assertAlmostEqual(width, 2.62, delta=0.05)
        self.assertAlmostEqual((phase - 0.4 + width / 2) % width - width / 2, 0.0, delta=0.2)

    def test_no_bay_past_the_last_car_of_a_row(self) -> None:
        # Regression (seed 9021, parallel scenario): past the end of a row a
        # wall at a slight angle looked like a car closing a run, and the car
        # parked beyond the last parked car. Cars at -2..-14 m, "closer" at 6 m.
        cars = [(-1.95 - 2.65 * k, -0.05 - 2.65 * k, True) for k in range(5)] + [(6.0, 6.4, True)]
        self.assertIsNone(snap_to_row(sorted(cars), 1.0, 1.9))

    def test_fit_rejects_a_width_on_the_edge_of_the_range(self) -> None:
        # Regression (seed 7154): cars far apart aliased a 2.83 m row onto the
        # 2.45 m range edge and the car parked a third of a bay off.
        self.assertIsNone(fit_lattice([2.40 * k for k in range(6)]))
        self.assertIsNotNone(fit_lattice([2.70 * k for k in range(6)]))

    def test_fit_rejects_irregular_spacing(self) -> None:
        self.assertIsNone(fit_lattice([0.0, 2.1, 5.9, 7.3, 11.8]))
        self.assertIsNone(fit_lattice([0.0, 2.6, 5.2]))  # too few cars


class ProceduralLotTests(unittest.TestCase):
    def test_parallel_scenario_leaves_only_parallel_bays_free(self) -> None:
        for seed in range(9000, 9010):
            lot = scenario_lot(seed, "parallel")
            with self.subTest(seed=seed):
                self.assertTrue(any(bay.kind == "parallel" for bay in lot.bays))
                self.assertTrue(all(bay.kind == "parallel" for bay in lot.free_bays))
                self.assertEqual(scenario_lot(seed), generate_lot(seed))

    def test_lots_differ_and_are_consistent(self) -> None:
        first, second = generate_lot(1), generate_lot(2)
        self.assertNotEqual(first.rotation, second.rotation)
        for seed in range(20):
            lot = generate_lot(seed)
            fixed = [item for item in lot.obstacles if not item.name.startswith("car")]
            cars = [item for item in lot.obstacles if item.name.startswith("car")]
            world = ParkingWorld(lot.bounds, list(lot.obstacles), lot.bays[0].slot, lot.start, lot.vehicle)
            with self.subTest(seed=seed):
                self.assertFalse(world.is_collision(lot.start))
                self.assertFalse(any(polygons_intersect(car.polygon(), item.polygon()) for car in cars for item in fixed))


class MissionCommandTests(unittest.TestCase):
    def test_wrong_arguments_get_a_usage_error(self) -> None:
        for argv in (["--benchmark", "abc"], ["--benchmark", "10"], ["--benchmark", "12:10"], ["--benchmark", "0:1", "--workers", "0"], ["--seed", "-1"]):
            with self.subTest(argv=argv), contextlib.redirect_stderr(io.StringIO()) as err:
                with self.assertRaises(SystemExit) as stopped:
                    main(argv)
                self.assertEqual(stopped.exception.code, 2)
                self.assertIn(argv[-2], err.getvalue())


class MissionTests(unittest.TestCase):
    def test_bay_axis_comes_from_the_sides_of_the_neighbours_only(self) -> None:
        # Regression (6040, the whole lot seen): a neighbour's end face and an
        # oblique kerb turned the axis of angled bays by up to 15 degrees.
        lot = scenario_lot(6040, "mixed")
        world = ParkingWorld(lot.bounds, list(lot.obstacles), lot.bays[0].slot, lot.start, lot.vehicle)
        xmin, xmax, ymin, ymax = lot.bounds
        grid = OccupancyGrid(((xmin + xmax) / 2, (ymin + ymax) / 2))
        rng = np.random.default_rng(6040)
        views = (Pose(rng.uniform(xmin, xmax), rng.uniform(ymin, ymax), rng.uniform(-3.14, 3.14)) for _ in range(3000))
        for pose in itertools.islice((pose for pose in views if not world.is_collision(pose, extra_margin=0.5)), 45):
            grid.integrate(scan(pose, lot.obstacles, lot.vehicle, rng=rng))
        found = [evaluate_parking(lot, candidate.goal(candidate.axis_yaw, lot.vehicle)) for candidate in detect_slots(grid, lot.vehicle)]
        self.assertTrue(found)
        for bay in found:
            self.assertTrue(bay["in_bay"], bay)
            self.assertLess(bay["axis_error_deg"], 8.0)

    def test_keeps_going_to_the_frontier_it_set_out_for(self) -> None:
        # Regression (9030, 9031, parallel scenario): two far frontiers scored
        # nearly the same, each scan swapped them, and the car went to and fro
        # until it gave up. A corridor open at both ends, the car in the middle.
        walls = [RectangleObstacle("wall", (0.0, y), 80.0, 0.3, 0.0) for y in (-6.0, 6.0)]
        grid = OccupancyGrid((0.0, 0.0))
        pose = Pose(0.0, 0.0, 0.0)
        for _ in range(3):
            grid.integrate(scan(pose, walls, VehicleSpec(), EXACT))
        world = MapWorld(grid, VehicleSpec(), pose, collision_margin=0.3, unknown_is_obstacle=False)
        _, first = _frontier_goal(grid, world, pose, MissionConfig(), [])
        _, other = _frontier_goal(grid, world, pose, MissionConfig(), [first])
        self.assertGreater(math.dist(first, other), FRONTIER_SAME_M)
        for chosen in (first, other):
            _, kept = _frontier_goal(grid, world, pose, MissionConfig(), [], chosen)
            self.assertLess(math.dist(kept, chosen), FRONTIER_SAME_M)

    def test_parks_in_an_unseen_lot_using_only_lidar(self) -> None:
        lot = generate_lot(8)
        result = run_mission(lot, seed=8)
        self.assertEqual(result.outcome, "PARKED", result.message)
        self.assertTrue(result.success, result.evaluation)
        self.assertEqual(result.collisions, 0)
        self.assertGreaterEqual(result.evaluation["overlap"], 0.8)
        evaluation = result.evaluation
        self.assertAlmostEqual(math.hypot(evaluation["along_error_m"], evaluation["lateral_error_m"]), evaluation["center_error_m"], delta=0.003)
        self.assertIsNotNone(result.park_time_s)
        self.assertLessEqual(result.park_time_s, result.time_s)

    def test_along_and_lateral_error_use_the_bay_found(self) -> None:
        # Regression: they used the axis of the last bay looped over, so a
        # parallel park in a lot with perpendicular rows had them swapped.
        lot = scenario_lot(7513)
        bay = next(b for b in lot.bays if b.bay_id == "P04")
        u = (math.cos(bay.slot.yaw), math.sin(bay.slot.yaw))
        offset = lot.vehicle.length / 2 - lot.vehicle.rear_overhang
        # Footprint centre 0.5 m along the bay and 0.1 m across it.
        cx, cy = bay.slot.center[0] + 0.5 * u[0] - 0.1 * u[1], bay.slot.center[1] + 0.5 * u[1] + 0.1 * u[0]
        verdict = evaluate_parking(lot, Pose(cx - offset * u[0], cy - offset * u[1], bay.slot.yaw))
        self.assertEqual(verdict["bay"], "P04")
        self.assertAlmostEqual(verdict["along_error_m"], 0.5, delta=0.002)
        self.assertAlmostEqual(verdict["lateral_error_m"], 0.1, delta=0.002)

    def test_evaluation_rejects_a_pose_in_the_aisle(self) -> None:
        lot = generate_lot(8)
        verdict = evaluate_parking(lot, lot.start)
        self.assertFalse(verdict["in_bay"])


if __name__ == "__main__":
    unittest.main()
