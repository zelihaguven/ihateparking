"""Log-odds occupancy grid built from LiDAR scans, and a planning world on it.

The grid is the vehicle's only knowledge of its surroundings. ``MapWorld``
exposes the same interface the Hybrid A* planner uses for the ground-truth
world (``is_collision``, ``bounds``, ``vehicle``), but answers from the map:
occupied cells and, by default, unknown cells count as obstacles, so the
planner never routes through space the sensor has not seen.
"""
from __future__ import annotations

from dataclasses import dataclass
import math

import numpy as np
from scipy import ndimage

from .geometry import Pose
from .lidar import LidarScan
from .world import VehicleSpec

UNKNOWN, FREE, OCCUPIED = 0, 1, 2
SEEN_MARGIN_M = 6.0  # more than any clearance the stack asks for (car radius plus margins, frontier_clearance_m)


@dataclass(frozen=True)
class GridConfig:
    resolution: float = 0.15
    size_m: float = 100.0
    hit_log_odds: float = 0.85
    miss_log_odds: float = -0.4
    clamp: float = 4.0
    occupied_threshold: float = 0.6
    free_threshold: float = -0.4
    # A beam with no return marks free space only this far: a dropout may be
    # a beam that actually passed through a car.
    free_range_on_miss: float = 10.0
    # Beams either side searched for a return when a beam has none.
    dropout_window: int = 8


class OccupancyGrid:
    def __init__(self, center: tuple[float, float], config: GridConfig = GridConfig()):
        self.config = config
        cells = int(round(config.size_m / config.resolution))
        self.shape = (cells, cells)
        self.origin = (center[0] - config.size_m / 2.0, center[1] - config.size_m / 2.0)
        self.log_odds = np.zeros(self.shape, dtype=np.float32)
        self.observed = np.zeros(self.shape, dtype=bool)

    # -- coordinates --------------------------------------------------------
    def to_cell(self, x: np.ndarray | float, y: np.ndarray | float):
        res = self.config.resolution
        col = np.floor((np.asarray(x) - self.origin[0]) / res).astype(int)
        row = np.floor((np.asarray(y) - self.origin[1]) / res).astype(int)
        return row, col

    def cell_center(self, row: np.ndarray, col: np.ndarray):
        res = self.config.resolution
        return self.origin[0] + (col + 0.5) * res, self.origin[1] + (row + 0.5) * res

    def _inside(self, row: np.ndarray, col: np.ndarray) -> np.ndarray:
        return (row >= 0) & (row < self.shape[0]) & (col >= 0) & (col < self.shape[1])

    # -- updates ------------------------------------------------------------
    def integrate(self, scan: LidarScan) -> None:
        cfg = self.config
        ox, oy = scan.origin
        free_length = np.where(scan.hits, scan.ranges - cfg.resolution, np.minimum(scan.ranges, cfg.free_range_on_miss))
        # A beam without a return between beams that did return is most
        # likely a dropout, not open space: trust it only as far as its
        # neighbours saw, or it would punch free cells through walls.
        missed = ~scan.hits
        if missed.any() and scan.hits.any():
            hit_ranges = np.where(scan.hits, scan.ranges, np.inf)
            neighbour = np.full_like(hit_ranges, np.inf)
            for shift in range(1, cfg.dropout_window + 1):
                neighbour = np.minimum(neighbour, np.minimum(np.roll(hit_ranges, shift), np.roll(hit_ranges, -shift)))
            bounded = missed & np.isfinite(neighbour)
            free_length = np.where(bounded, np.minimum(free_length, neighbour - 0.5), free_length)
        step = cfg.resolution * 0.7
        longest = float(free_length.max(initial=0.0))
        if longest > 0:
            samples = np.arange(0.0, longest, step)
            dist = samples[None, :]
            mask = dist < free_length[:, None]
            xs = ox + np.cos(scan.angles)[:, None] * dist
            ys = oy + np.sin(scan.angles)[:, None] * dist
            rows, cols = self.to_cell(xs[mask], ys[mask])
            keep = self._inside(rows, cols)
            free_flat = np.unique(rows[keep] * self.shape[1] + cols[keep])
        else:
            free_flat = np.empty(0, dtype=int)
        hit_x = ox + np.cos(scan.angles[scan.hits]) * scan.ranges[scan.hits]
        hit_y = oy + np.sin(scan.angles[scan.hits]) * scan.ranges[scan.hits]
        rows, cols = self.to_cell(hit_x, hit_y)
        keep = self._inside(rows, cols)
        hit_flat = np.unique(rows[keep] * self.shape[1] + cols[keep])
        free_flat = np.setdiff1d(free_flat, hit_flat, assume_unique=True)
        flat = self.log_odds.reshape(-1)
        seen = self.observed.reshape(-1)
        flat[free_flat] = np.clip(flat[free_flat] + cfg.miss_log_odds, -cfg.clamp, cfg.clamp)
        flat[hit_flat] = np.clip(flat[hit_flat] + cfg.hit_log_odds, -cfg.clamp, cfg.clamp)
        seen[free_flat] = True
        seen[hit_flat] = True

    def recentre(self) -> bool:
        """Slide the map window over what has been seen, once that reaches its edge.

        The window starts centred on the car, which may stand in a corner of
        the lot: 9027 reaches 51 m from the start, and the far end of a row
        was cut off at 50 m. Nothing seen is dropped; True if the map moved.
        Snapshots (``MapWorld``) taken before a move no longer line up.
        """
        rows, cols = np.nonzero(self.observed)
        if rows.size == 0:
            return False
        first, last = np.array([rows.min(), cols.min()]), np.array([rows.max(), cols.max()])
        if first.min() > 0 and (last < np.array(self.shape) - 1).all():
            return False
        shift = (np.array(self.shape) - 1 - first - last) // 2
        if not shift.any():
            return False
        moved = np.zeros_like(self.log_odds), np.zeros_like(self.observed)
        for old, new in zip((self.log_odds, self.observed), moved):
            new[rows + shift[0], cols + shift[1]] = old[rows, cols]
        self.log_odds, self.observed = moved
        res = self.config.resolution
        self.origin = (self.origin[0] - shift[1] * res, self.origin[1] - shift[0] * res)
        return True

    def states(self) -> np.ndarray:
        cfg = self.config
        out = np.full(self.shape, UNKNOWN, dtype=np.uint8)
        out[self.observed & (self.log_odds <= cfg.free_threshold)] = FREE
        out[self.log_odds >= cfg.occupied_threshold] = OCCUPIED
        return out

    def known_bounds(self, margin: float = 1.0) -> tuple[float, float, float, float]:
        rows, cols = np.nonzero(self.observed)
        if rows.size == 0:
            return (self.origin[0], self.origin[0], self.origin[1], self.origin[1])
        res = self.config.resolution
        return (
            self.origin[0] + cols.min() * res - margin,
            self.origin[0] + (cols.max() + 1) * res + margin,
            self.origin[1] + rows.min() * res - margin,
            self.origin[1] + (rows.max() + 1) * res + margin,
        )


@dataclass
class _Slot:
    """Placeholder so planner defaults (``world.slot``) exist; goals are explicit."""

    center: tuple[float, float] = (0.0, 0.0)


def _seen_window(states: np.ndarray, resolution: float, unknown_is_obstacle: bool) -> tuple[slice, slice]:
    """Rows and columns seen so far, and enough around them for exact distances inside.

    With unknown as an obstacle one cell more is enough: that ring is blocked,
    and nearer than anything behind it.
    """
    known = states != UNKNOWN
    if not known.any():
        return slice(None), slice(None)
    pad = 1 if unknown_is_obstacle else math.ceil(SEEN_MARGIN_M / resolution)
    rows, cols = np.flatnonzero(known.any(axis=1)), np.flatnonzero(known.any(axis=0))
    return slice(max(0, int(rows[0]) - pad), int(rows[-1]) + pad + 1), slice(max(0, int(cols[0]) - pad), int(cols[-1]) + pad + 1)


class MapWorld:
    """A frozen snapshot of the grid, shaped like ``ParkingWorld`` for the planner."""

    def __init__(self, grid: OccupancyGrid, vehicle: VehicleSpec, start: Pose, collision_margin: float = 0.15, unknown_is_obstacle: bool = True):
        self.grid = grid
        self.vehicle = vehicle
        self.start_pose = start
        self.collision_margin = collision_margin
        self.obstacles: list = []
        self.slot = _Slot()
        states = grid.states()
        self.states = states
        blocked = states == OCCUPIED
        if unknown_is_obstacle:
            blocked |= states == UNKNOWN
        self.blocked = blocked
        res = grid.config.resolution
        # Distance (m) from every cell centre to the nearest blocked cell. Only
        # worked out around what has been seen: further away it is 0 if unknown
        # counts as blocked, and otherwise more than SEEN_MARGIN_M, kept as inf.
        window = _seen_window(states, res, unknown_is_obstacle) if blocked.any() else (slice(None), slice(None))
        self.distance = np.full(states.shape, 0.0 if unknown_is_obstacle else np.inf)
        self.distance[window] = ndimage.distance_transform_edt(~blocked[window]) * res
        # Single lookups are faster in a list; each row becomes one when first asked for.
        self._distance_rows: list = [None] * states.shape[0]
        boundary = blocked[window] & ndimage.binary_dilation(~blocked[window])
        rows, cols = np.nonzero(boundary)
        rows, cols = rows + (window[0].start or 0), cols + (window[1].start or 0)
        xs, ys = grid.cell_center(rows, cols)
        self._points = np.column_stack([xs, ys])
        self._bucket = 3.0
        keys = np.floor(self._points / self._bucket).astype(int)
        self._buckets: dict[tuple[int, int], np.ndarray] = {}
        if len(keys):
            order = np.lexsort((keys[:, 1], keys[:, 0]))
            keys, points = keys[order], self._points[order]
            splits = np.nonzero(np.any(np.diff(keys, axis=0) != 0, axis=1))[0] + 1
            for chunk_keys, chunk in zip(np.split(keys, splits), np.split(points, splits)):
                self._buckets[(int(chunk_keys[0, 0]), int(chunk_keys[0, 1]))] = chunk
        self.bounds = grid.known_bounds()
        self._half_length = vehicle.length / 2.0
        self._half_width = vehicle.width / 2.0
        self._radius = math.hypot(self._half_length, self._half_width)

    def distance_at(self, x: float, y: float) -> float:
        # Plain floats: the planner asks a million times per mission, and numpy
        # calls on single numbers are ten times slower.
        origin, res = self.grid.origin, self.grid.config.resolution
        row, col = math.floor((y - origin[1]) / res), math.floor((x - origin[0]) / res)
        if not (0 <= row < self.grid.shape[0] and 0 <= col < self.grid.shape[1]):
            return 0.0
        cells = self._distance_rows[row]
        if cells is None:
            cells = self._distance_rows[row] = self.distance[row].tolist()
        return cells[col]

    def is_collision(self, pose: Pose, extra_margin: float = 0.0) -> bool:
        margin = self.collision_margin + extra_margin
        offset = self._half_length - self.vehicle.rear_overhang
        c, s = math.cos(pose.yaw), math.sin(pose.yaw)
        cx, cy = pose.x + offset * c, pose.y + offset * s
        clearance = self.distance_at(cx, cy)
        res = self.grid.config.resolution
        if clearance <= 0.0:
            return True
        if clearance > self._radius + margin + res:
            return False
        # Three discs settle most of the rest without looking at any cell:
        # together they cover the inflated footprint, and smaller ones lie
        # inside it. ``rounding``: the clearance is that of a cell centre.
        half_length, half_width = self._half_length + margin + res / 2.0, self._half_width + margin + res / 2.0
        rounding = 0.75 * res
        ahead = half_length * 2.0 / 3.0
        front, back = self.distance_at(cx + ahead * c, cy + ahead * s), self.distance_at(cx - ahead * c, cy - ahead * s)
        if min(clearance, front, back) - rounding > math.hypot(half_length / 3.0, half_width):
            return False
        inner = min(half_width, half_length / 3.0)
        if clearance + rounding < half_width or 0.0 < front < inner - rounding or 0.0 < back < inner - rounding:
            return True
        reach = self._radius + margin + res
        bx0, bx1 = int(math.floor((cx - reach) / self._bucket)), int(math.floor((cx + reach) / self._bucket))
        by0, by1 = int(math.floor((cy - reach) / self._bucket)), int(math.floor((cy + reach) / self._bucket))
        chunks = [self._buckets[(bx, by)] for bx in range(bx0, bx1 + 1) for by in range(by0, by1 + 1) if (bx, by) in self._buckets]
        if not chunks:
            return False
        points = chunks[0] if len(chunks) == 1 else np.concatenate(chunks)
        dx, dy = points[:, 0] - cx, points[:, 1] - cy
        along = np.abs(c * dx + s * dy)
        across = np.abs(-s * dx + c * dy)
        # A blocked cell is a square; inflate by half a cell so cells that
        # graze the footprint count.
        pad = margin + res / 2.0
        return bool(np.any((along <= self._half_length + pad) & (across <= self._half_width + pad)))

    def blocked_mask(self, xs: np.ndarray, ys: np.ndarray, inflation: float) -> np.ndarray:
        rows, cols = self.grid.to_cell(xs, ys)
        inside = (rows >= 0) & (rows < self.grid.shape[0]) & (cols >= 0) & (cols < self.grid.shape[1])
        out = np.ones(xs.shape, dtype=bool)
        out[inside] = self.distance[rows[inside], cols[inside]] < inflation
        return out
