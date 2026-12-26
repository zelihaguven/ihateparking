"""A small Hybrid A* planner for nonholonomic parking manoeuvres."""
from __future__ import annotations

from dataclasses import dataclass
import heapq
from itertools import islice
import math
from typing import Optional

from .geometry import Pose, angle_error, distance
from .holonomic_heuristic import DistanceField, build_distance_field
from .reeds_shepp import ReedsSheppPath, iter_path, iter_paths
from .world import ParkingWorld

FREE_INTO_GOAL_M = 15.0  # further out, a curve is checked like the rest of it
ANALYTIC_STRIDE = 8  # samples (0.8 m) between the poses checked first; changes the time only, not the plan


@dataclass(frozen=True)
class PlannerConfig:
    # Fine enough for multi-shot parallel manoeuvres in a 6 m bay.
    xy_resolution: float = 0.30
    yaw_bins: int = 48
    primitive_length: float = 0.50
    primitive_sample: float = 0.10
    steering_samples: int = 5
    reverse_penalty: float = 0.35
    gear_switch_penalty: float = 1.8
    steering_change_penalty: float = 0.08
    goal_position_tolerance: float = 0.35
    goal_yaw_tolerance: float = math.radians(12.0)
    max_expansions: int = 100_000
    # Extra clearance (m) beyond the world margin while searching, so closed-loop
    # tracking error does not turn a grazing plan into a guard rejection.
    clearance_margin: float = 0.05
    # Reeds-Shepp shot to the exact goal pose. It is tried on every expansion
    # within analytic_radius of the goal and every analytic_interval otherwise.
    analytic_expansion: bool = True
    analytic_interval: int = 10
    analytic_radius: float = 8.0
    analytic_candidates: int = 4
    # Analytic curves use a slightly larger turning radius than the steering
    # limit so the tracker keeps authority in reserve.
    analytic_steering_fraction: float = 0.85
    analytic_sample: float = 0.10
    # Close to the goal, also try full-lock curves, which fit tighter bays.
    analytic_full_lock_radius: float = 3.0
    # After a node first lands inside the goal tolerance, keep searching this
    # many expansions for an exact analytic connection before settling.
    exact_goal_extra_expansions: int = 3_000
    # Obstacle-aware grid distance to the goal, combined with the straight-line
    # heuristic by max(); needed when the goal is behind a row of cars.
    obstacle_heuristic: bool = True
    heuristic_resolution: float = 0.5


@dataclass
class PlanResult:
    success: bool
    poses: list[Pose]
    gears: list[int]
    steerings: list[float]
    cost: float
    expanded: int
    message: str

    @property
    def path_length(self) -> float:
        return sum(distance(a, b) for a, b in zip(self.poses, self.poses[1:]))


@dataclass
class _Node:
    pose: Pose
    cost: float
    parent: Optional[int]
    gear: int
    steering: float


class HybridAStar:
    def __init__(self, world: ParkingWorld, config: PlannerConfig | None = None):
        self.world = world
        self.config = config or PlannerConfig()
        self._steering_values = self._make_steering_values()
        self._distance_field: Optional[DistanceField] = None
        self._clearance = self.config.clearance_margin

    def _make_steering_values(self) -> list[float]:
        maximum = self.world.vehicle.max_steering
        if self.config.steering_samples == 1:
            return [0.0]
        return [
            -maximum + (2 * maximum * i / (self.config.steering_samples - 1))
            for i in range(self.config.steering_samples)
        ]

    def _blocked(self, pose: Pose) -> bool:
        return self.world.is_collision(pose, extra_margin=self._clearance)

    def _analytic_radius(self, steering_fraction: float) -> float:
        steering = self.world.vehicle.max_steering * steering_fraction
        return self.world.vehicle.wheelbase / math.tan(steering)

    def _analytic_cost(self, lengths: tuple[float, ...], from_gear: int) -> float:
        """Cost of a curve's signed segment lengths, weighed like the search's own moves."""
        cfg = self.config
        cost = 0.0
        gear = from_gear
        for length in lengths:
            cost += length if length > 0 else -length * (1.0 + cfg.reverse_penalty)
            if gear and (length > 0) != (gear > 0):
                cost += cfg.gear_switch_penalty
            gear = length
        return cost

    def _free_into_goal(self, goal: Pose, kind: str, gear: int, radius: float) -> float:
        """How long the last segment of a curve into the goal can be before it hits something (m).

        Every curve ends in one of a few segments, and most of those that
        fail do so there, between the cars beside the bay: walking back out
        of the goal once per segment kind rules them out without a check.
        """
        key = (kind, gear, radius)
        if key not in self._goal_segments:
            step = self.config.analytic_sample
            back = ReedsSheppPath((-gear * FREE_INTO_GOAL_M,), kind, radius)
            free = next((index * step for index, sample in enumerate(iter_path(goal, back, step), 1) if self._blocked(sample.pose)), math.inf)
            self._goal_segments[key] = free
        return self._goal_segments[key]

    def _analytic_shot(self, node: "_Node", goal: Pose) -> Optional[tuple[list[Pose], list[int], list[float], float]]:
        """Try collision-free Reeds-Shepp connections, cheapest first."""
        cfg = self.config
        fractions = [cfg.analytic_steering_fraction]
        if distance(node.pose, goal) <= cfg.analytic_full_lock_radius and cfg.analytic_steering_fraction < 1.0:
            fractions.append(1.0)
        wheelbase = self.world.vehicle.wheelbase
        for fraction in fractions:
            paths = iter_paths(node.pose, goal, self._analytic_radius(fraction), lambda item: self._analytic_cost(item, node.gear))
            for path in islice(paths, cfg.analytic_candidates):
                if abs(path.lengths[-1]) > self._free_into_goal(goal, path.types[-1], 1 if path.lengths[-1] > 0 else -1, path.turning_radius):
                    continue
                # Most curves hit something: a few poses along the way tell sooner than walking there.
                if any(self._blocked(sample.pose) for sample in iter_path(node.pose, path, cfg.analytic_sample, ANALYTIC_STRIDE)):
                    continue
                samples = []
                for sample in iter_path(node.pose, path, cfg.analytic_sample):
                    if self._blocked(sample.pose):
                        break
                    samples.append(sample)
                else:
                    poses, gears, steerings = self._decimate(samples, wheelbase)
                    return poses, gears, steerings, self._analytic_cost(path.lengths, node.gear)
        return None

    def _decimate(self, samples, wheelbase: float) -> tuple[list[Pose], list[int], list[float]]:
        """Keep roughly primitive-length spacing, plus every cusp and the goal.

        Callers index plan poses as waypoints, so the analytic tail keeps the
        same spacing as graph nodes instead of the fine collision samples.
        """
        poses: list[Pose] = []
        gears: list[int] = []
        steerings: list[float] = []
        travelled = 0.0
        previous = None
        for index, sample in enumerate(samples):
            if previous is not None:
                travelled += distance(previous.pose, sample.pose)
            is_last = index == len(samples) - 1
            is_cusp = not is_last and samples[index + 1].gear != sample.gear
            if travelled >= self.config.primitive_length - 1e-9 or is_cusp or is_last:
                poses.append(sample.pose)
                gears.append(sample.gear)
                steerings.append(math.atan(wheelbase * sample.curvature))
                travelled = 0.0
            previous = sample
        return poses, gears, steerings

    def _nearest_free_goal(self, goal: Pose) -> Optional[Pose]:
        """Closest collision-free pose within the goal tolerance, if any."""
        cfg = self.config
        c, s = math.cos(goal.yaw), math.sin(goal.yaw)
        candidates = []
        steps = 7
        for i in range(-steps, steps + 1):
            along = cfg.goal_position_tolerance * 0.95 * i / steps
            for j in range(-2, 3):
                across = cfg.goal_position_tolerance * 0.45 * j / 2
                if math.hypot(along, across) > cfg.goal_position_tolerance * 0.95:
                    continue
                for k in range(-2, 3):
                    yaw = goal.yaw + cfg.goal_yaw_tolerance * 0.9 * k / 2
                    candidate = Pose(goal.x + c * along - s * across, goal.y + s * along + c * across, yaw)
                    cost = math.hypot(along, across) + 0.35 * abs(yaw - goal.yaw)
                    candidates.append((cost, candidate))
        for _, candidate in sorted(candidates, key=lambda item: item[0]):
            if not self._blocked(candidate):
                return candidate
        return None

    def _key(self, pose: Pose) -> tuple[int, int, int]:
        cfg = self.config
        x_bin = round(pose.x / cfg.xy_resolution)
        y_bin = round(pose.y / cfg.xy_resolution)
        yaw = (pose.yaw + math.pi) % (2 * math.pi)
        yaw_bin = int(yaw / (2 * math.pi) * cfg.yaw_bins) % cfg.yaw_bins
        return x_bin, y_bin, yaw_bin

    def _heuristic(self, pose: Pose, goal: Pose) -> float:
        base = distance(pose, goal) + 0.35 * abs(angle_error(goal.yaw, pose.yaw))
        if self._distance_field is None:
            return base
        grid = self._distance_field.lookup(pose.x, pose.y)
        # A rear axle can sit inside the inflated disc band; fall back there.
        return base if math.isinf(grid) else max(base, grid)

    def _propagate(self, pose: Pose, gear: int, steering: float) -> list[Pose]:
        cfg = self.config
        steps = max(2, math.ceil(cfg.primitive_length / cfg.primitive_sample))
        ds = gear * cfg.primitive_length / steps
        turn = ds / self.world.vehicle.wheelbase * math.tan(steering)
        x, y, yaw = pose.x, pose.y, pose.yaw
        states = []
        for _ in range(steps):
            # Rear-axle bicycle model; signed ds naturally handles reverse.
            x, y, yaw = x + ds * math.cos(yaw), y + ds * math.sin(yaw), (yaw + turn + math.pi) % (2 * math.pi) - math.pi
            states.append(Pose(x, y, yaw))
        return states

    def plan(self, start: Pose | None = None, goal: Pose | None = None, cost_limit: float = math.inf) -> PlanResult:
        """``cost_limit``: stop once nothing cheaper than this can be expected."""
        start = start or self.world.start_pose
        goal = goal or self.world.slot.goal_pose(self.world.vehicle)
        if self.world.is_collision(start):
            return PlanResult(False, [], [], [], math.inf, 0, "start pose is in collision")
        # If the start already sits inside the extra planning clearance (e.g.
        # structure seen only on arrival), every first move would be refused;
        # fall back to the world margin alone for this search.
        self._clearance = 0.0 if self.world.is_collision(start, extra_margin=self.config.clearance_margin) else self.config.clearance_margin
        # A goal blocked by e.g. an inserted dynamic obstacle cannot be reached
        # exactly. Aim instead at the nearest free pose inside the goal
        # tolerance; if there is none, fall back to the tolerance-only search.
        if self._blocked(goal):
            goal = self._nearest_free_goal(goal) or goal
        self._goal_segments: dict[tuple[str, int, float], float] = {}
        exact_goal_reachable = not self._blocked(goal)
        self._distance_field = (
            build_distance_field(self.world, (goal.x, goal.y), self.config.heuristic_resolution)
            if self.config.obstacle_heuristic else None
        )

        nodes: list[_Node] = [_Node(start, 0.0, None, 0, 0.0)]
        queue: list[tuple[float, int]] = [(self._heuristic(start, goal), 0)]
        best_cost: dict[tuple[int, int, int, int], float] = {(self._key(start) + (0,)): 0.0}
        expanded = 0
        goal_index: Optional[int] = None
        analytic_tail: Optional[tuple[list[Pose], list[int], list[float], float]] = None
        cfg = self.config
        tolerance_index: Optional[int] = None
        expansion_limit = cfg.max_expansions

        while queue and expanded < expansion_limit:
            estimate, index = heapq.heappop(queue)
            if estimate > cost_limit:
                break
            node = nodes[index]
            expanded += 1
            if cfg.analytic_expansion and exact_goal_reachable and (
                distance(node.pose, goal) <= cfg.analytic_radius or expanded % cfg.analytic_interval == 1
            ):
                analytic_tail = self._analytic_shot(node, goal)
                if analytic_tail is not None:
                    goal_index = index
                    break
            if distance(node.pose, goal) <= cfg.goal_position_tolerance and abs(angle_error(goal.yaw, node.pose.yaw)) <= cfg.goal_yaw_tolerance:
                if not (cfg.analytic_expansion and exact_goal_reachable):
                    goal_index = index
                    break
                if tolerance_index is None:
                    tolerance_index = index
                    expansion_limit = min(cfg.max_expansions, expanded + cfg.exact_goal_extra_expansions)

            for gear in (1, -1):
                for steering in self._steering_values:
                    states = self._propagate(node.pose, gear, steering)
                    next_pose = states[-1]
                    switch_cost = self.config.gear_switch_penalty if node.gear not in (0, gear) else 0.0
                    steering_cost = self.config.steering_change_penalty * abs(steering - node.steering)
                    motion_cost = self.config.primitive_length * (1.0 + (self.config.reverse_penalty if gear < 0 else 0.0))
                    new_cost = node.cost + motion_cost + switch_cost + steering_cost
                    state_key = self._key(next_pose) + (gear,)
                    if new_cost >= best_cost.get(state_key, math.inf):
                        continue
                    # The costly check last: most moves only return to a pose already reached for less.
                    if any(self._blocked(state) for state in reversed(states)):
                        continue
                    best_cost[state_key] = new_cost
                    new_index = len(nodes)
                    nodes.append(_Node(next_pose, new_cost, index, gear, steering))
                    estimate = new_cost + self._heuristic(next_pose, goal)
                    heapq.heappush(queue, (estimate, new_index))

        if goal_index is None:
            goal_index = tolerance_index
        if goal_index is None:
            message = f"no path found after {expanded} expansions"
            return PlanResult(False, [], [], [], math.inf, expanded, message)

        poses: list[Pose] = []
        gears: list[int] = []
        steerings: list[float] = []
        cursor: Optional[int] = goal_index
        while cursor is not None:
            node = nodes[cursor]
            poses.append(node.pose)
            gears.append(node.gear)
            steerings.append(node.steering)
            cursor = node.parent
        poses.reverse()
        gears.reverse()
        steerings.reverse()
        cost = nodes[goal_index].cost
        message = "path found"
        if analytic_tail is not None:
            tail_poses, tail_gears, tail_steerings, tail_cost = analytic_tail
            poses.extend(tail_poses)
            gears.extend(tail_gears)
            steerings.extend(tail_steerings)
            cost += tail_cost
            message = "path found (exact goal via Reeds-Shepp analytic expansion)"
        return PlanResult(True, poses, gears, steerings, cost, expanded, message)
