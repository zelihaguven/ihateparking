"""Find parking spaces in an occupancy grid without any prior map.

The detector sees only the LiDAR occupancy grid. Rather than segmenting
cars (fragile with partial views), it searches the map directly for
*bay-shaped* free space: a place the car fits that is enclosed the way a
parking bay is.

* Side-by-side bay (perpendicular or angled): the footprint plus a side
  clearance is observed free; something occupied lies just **behind** it
  (kerb, wall or the car parked opposite); at least one **flank** has a
  neighbour (car side or wall); and the **front** opens onto free space.
* End-to-end bay (parallel): one long side runs along a wall or kerb, the
  other long side opens onto free space, and a car or wall closes at least
  one **end**.

These rules reject the drive-through gap at a row end (nothing behind it)
and open aisle space (no flank, no back). Bay axes come from the dominant
edge directions in the map, so rotated lots and angled rows need no prior.

For each axis the map is resampled on a lattice aligned with it, and
summed-area tables give every box count in constant time, so all positions
are tested at once.
"""
from __future__ import annotations

from dataclasses import dataclass
import math

import numpy as np
from scipy import ndimage

from .geometry import Pose, wrap_angle
from . import row_lattice
from .occupancy_map import FREE, OCCUPIED, UNKNOWN, OccupancyGrid
from .world import VehicleSpec

SIDE_CLEARANCE_M = 0.25
MAX_UNKNOWN_FRACTION = 0.06
TENTATIVE_UNKNOWN_FRACTION = 0.35
BACK_SEARCH_M = 1.6
FLANK_SEARCH_M = 1.0
FRONT_OPEN_M = 2.5
KERB_SEARCH_M = 0.9
END_SEARCH_M = 4.0  # one free parallel bay leaves up to ~4 m to the far end car
OPEN_FRACTION = 0.75
ANCHOR_STRIDE = 2  # test every second lattice cell
NMS_RADIUS_M = 2.0
MAX_AXES = 8
PARALLEL_EDGE = 99  # pseudo-state: occupied cell whose edge runs along the lattice axis
PARALLEL_TOLERANCE = math.radians(10.0)


@dataclass(frozen=True)
class SlotCandidate:
    center: tuple[float, float]  # footprint centre
    axis_yaw: float  # side-by-side: heading into the bay (nose-in); parallel: along the kerb
    row: str  # "side_by_side" or "end_to_end"
    score: float

    def headings(self) -> list[float]:
        return [wrap_angle(self.axis_yaw), wrap_angle(self.axis_yaw + math.pi)]

    def goal(self, heading: float, vehicle: VehicleSpec) -> Pose:
        offset = vehicle.length / 2.0 - vehicle.rear_overhang
        return Pose(self.center[0] - offset * math.cos(heading), self.center[1] - offset * math.sin(heading), heading)


def edge_directions(states: np.ndarray) -> np.ndarray:
    """Local edge direction (mod pi) of the occupied structure, per cell.

    The structure tensor of the smoothed occupancy averages gradient
    orientations without their sign, so both faces of a thin line agree.
    """
    smooth = ndimage.gaussian_filter((states == OCCUPIED).astype(float), 1.0)
    gx = ndimage.sobel(smooth, axis=1)
    gy = ndimage.sobel(smooth, axis=0)
    jxx = ndimage.gaussian_filter(gx * gx, 2.0)
    jyy = ndimage.gaussian_filter(gy * gy, 2.0)
    jxy = ndimage.gaussian_filter(gx * gy, 2.0)
    gradient = 0.5 * np.arctan2(2 * jxy, jxx - jyy)
    return (gradient + math.pi / 2) % math.pi


def dominant_axes(states: np.ndarray, max_axes: int = MAX_AXES) -> list[float]:
    """Edge directions (mod pi) with the most occupied-edge support."""
    occupied = (states == OCCUPIED).astype(float)
    if occupied.sum() < 20:
        return []
    smooth = ndimage.gaussian_filter(occupied, 1.0)
    gy = ndimage.sobel(smooth, axis=0)
    gx = ndimage.sobel(smooth, axis=1)
    magnitude = np.hypot(gx, gy)
    mask = magnitude > magnitude.max() * 0.1
    # Gradient is normal to the edge; the edge runs at +90 degrees.
    angles = (np.arctan2(gy[mask], gx[mask]) + math.pi / 2) % math.pi
    histogram, edges = np.histogram(angles, bins=90, range=(0.0, math.pi), weights=magnitude[mask])
    histogram = ndimage.gaussian_filter1d(histogram, 1.0, mode="wrap")
    peaks = []
    for _ in range(max_axes):
        index = int(np.argmax(histogram))
        if histogram[index] <= 0 or (peaks and histogram[index] < 0.05 * peaks[0][1]):
            break
        peaks.append(((edges[index] + edges[index + 1]) / 2, histogram[index]))
        for offset in range(-4, 5):  # suppress +-8 degrees
            histogram[(index + offset) % len(histogram)] = 0.0
    return [angle for angle, _ in peaks]


class _AlignedMap:
    """The grid resampled on a lattice whose x axis is ``axis``."""

    def __init__(self, grid: OccupancyGrid, states: np.ndarray, edge_dir: np.ndarray, axis: float, bounds: tuple[float, float, float, float]):
        self.res = grid.config.resolution
        self.axis = axis
        self.u = np.array([math.cos(axis), math.sin(axis)])
        self.v = np.array([-math.sin(axis), math.cos(axis)])
        xmin, xmax, ymin, ymax = bounds
        corners = np.array([[xmin, ymin], [xmax, ymin], [xmax, ymax], [xmin, ymax]])
        pu, pv = corners @ self.u, corners @ self.v
        self.u0, self.v0 = pu.min(), pv.min()
        self.nu = int((pu.max() - pu.min()) / self.res) + 1
        self.nv = int((pv.max() - pv.min()) / self.res) + 1
        iu, iv = np.meshgrid(np.arange(self.nu), np.arange(self.nv))
        world = (self.u0 + iu[..., None] * self.res) * self.u + (self.v0 + iv[..., None] * self.res) * self.v
        rows, cols = grid.to_cell(world[..., 0], world[..., 1])
        inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
        image = np.full((self.nv, self.nu), UNKNOWN, dtype=np.uint8)
        image[inside] = states[rows[inside], cols[inside]]
        direction = np.zeros((self.nv, self.nu))
        direction[inside] = edge_dir[rows[inside], cols[inside]]
        offset = np.abs(((direction - axis) + math.pi / 2) % math.pi - math.pi / 2)
        self.tables = {state: self._table(image == state) for state in (FREE, OCCUPIED, UNKNOWN)}
        # Occupied cells whose local edge runs along the u axis.
        self.tables[PARALLEL_EDGE] = self._table((image == OCCUPIED) & (offset <= PARALLEL_TOLERANCE))

    @staticmethod
    def _table(mask: np.ndarray) -> np.ndarray:
        table = np.zeros((mask.shape[0] + 1, mask.shape[1] + 1), dtype=np.int32)
        table[1:, 1:] = np.cumsum(np.cumsum(mask, axis=0), axis=1)
        return table

    def box(self, state: int, iv: np.ndarray, iu: np.ndarray, du0: float, du1: float, dv0: float, dv1: float) -> np.ndarray:
        """Cell count of ``state`` in [du0,du1]x[dv0,dv1] (m) around each anchor."""
        table = self.tables[state]
        a0 = np.clip(iu + int(round(du0 / self.res)), 0, self.nu)
        a1 = np.clip(iu + int(round(du1 / self.res)), 0, self.nu)
        b0 = np.clip(iv + int(round(dv0 / self.res)), 0, self.nv)
        b1 = np.clip(iv + int(round(dv1 / self.res)), 0, self.nv)
        return table[b1, a1] - table[b0, a1] - table[b1, a0] + table[b0, a0]

    def area(self, du0: float, du1: float, dv0: float, dv1: float) -> int:
        return max(1, int(round((du1 - du0) / self.res)) * int(round((dv1 - dv0) / self.res)))

    def world(self, iv: np.ndarray, iu: np.ndarray) -> np.ndarray:
        return (self.u0 + iu[:, None] * self.res) * self.u + (self.v0 + iv[:, None] * self.res) * self.v


COVERAGE_BIN_M = 0.5
FLANK_COVERAGE = 0.3
FLANK_RUN_M = 3.0
TENTATIVE_FLANK_RUN_M = 1.5
FLANK_STAGGER_M = 3.0
BACK_COVERAGE = 0.75
KERB_COVERAGE = 0.85
END_COVERAGE = 0.4
WALL_RUN_START_M = 3.2
WALL_RUN_END_M = 5.5
NEAR_BACK_M = 0.6
NEAR_BACK_COVERAGE = 0.25
WALL_CONTINUATION = 0.3
NEIGHBOUR_SIDE_ALIGNMENT = math.radians(25.0)  # the lattice axis is within a few degrees of the bay's
MAX_CENTERING_SHIFT_M = 0.8
CENTERING_REACH_M = 2.5  # a neighbour further off than the flank search, still beside the bay
PARALLEL_GAP_SEARCH_M = 6.0
PARALLEL_END_GAP_M = 0.6
KERB_GAP_M = 0.4  # leaves the planner its 0.15 m margin even along a slightly skewed kerb
BACK_GAP_M = 0.3  # a side-by-side bay: the car's end this far from the nearest structure behind
PULL_SEARCH_M = 2.5
MAX_PULL_IN_M = 1.5
MAX_PULL_BACK_M = 0.5
SQUARE_BACK_SPREAD_M = 0.4
ROW_END_SEARCH_M = 9.0  # a row end further away than three bays is not this bay's business
ROW_END_BACK_SPREAD_M = 0.25  # over a metre of the back: under 15 degrees
ROW_END_GAP_STEPS = 8  # 0.8 m without kerb, in 0.1 m steps: longer than a few missed cells
ROW_END_PILLAR_STEPS = 12  # a gap and a pillar, in 0.1 m steps
ROW_END_SEEN_FREE = 0.6  # of the ground where the kerb stopped
WALL_END_SNAP_M = 6.0
AISLE_STRIP_M = 2.5
AISLE_FREE_FRACTION = 0.8
AISLE_ON_M = 2.0  # the aisle runs on past the closing car's far end
END_CAR_STRIP_M = 4.0  # along each end car, from the bay's end
KERB_FIT_SPAN_M = 3.0  # either side of the bay centre, along the row
KERB_FIT_MIN_HITS = 0.6  # fraction of rays behind the bay that must reach the kerb
KERB_FIT_OUTLIER_M = 0.3
KERB_FIT_MAX_RMS_M = 0.12
KERB_FIT_MAX_TILT = math.radians(15.0)
KERB_BETWEEN_COVERAGE = 0.95  # of the kerb between two cars seen; an opening is at least a car wide
KERB_MIN_LENGTH_M = 7.0  # a parked car's side is never this long (cars are 4.2-4.9 m)
RUN_PROBE_SPACING_M = 1.0
RUN_SCORE_PENALTY = 10.0


def _coverage(m: _AlignedMap, iv, iu, along_u: bool, a0: float, a1: float, b0: float, b1: float, state: int = OCCUPIED) -> np.ndarray:
    """Fraction of COVERAGE_BIN_M bins along a strip that contain an occupied cell.

    ``along_u`` strips run along the lattice u axis over [a0, a1], with
    [b0, b1] across them; otherwise the roles swap. Counting bins rather than
    cells demands an edge that spans the side, not one corner poking in.
    """
    edges = np.arange(a0, a1, COVERAGE_BIN_M)
    hits = np.zeros(iv.shape, dtype=float)
    for lo in edges:
        hi = min(lo + COVERAGE_BIN_M, a1)
        box = m.box(state, iv, iu, lo, hi, b0, b1) if along_u else m.box(state, iv, iu, b0, b1, lo, hi)
        hits += box > 0
    return hits / max(1, len(edges))


def _side_by_side(m: _AlignedMap, iv, iu, half_l: float, half_w: float, near_back_needed: float = NEAR_BACK_COVERAGE, flank_run_needed: float = FLANK_RUN_M) -> list[tuple[np.ndarray, np.ndarray, float, np.ndarray]]:
    """Anchors passing the side-by-side rules, for a back at +u and at -u.

    Returns (both flanks seen, enclosed but missing a flank, back, score).
    """
    inner_l = half_l - SIDE_CLEARANCE_M
    inner_w = half_w - SIDE_CLEARANCE_M
    flank_strips = ((half_w, half_w + FLANK_SEARCH_M), (-half_w - FLANK_SEARCH_M, -half_w))
    # A neighbour's side runs along the bay axis. In an angled row the
    # neighbours are staggered along that axis by width / tan(angle), so each
    # covers only part of the bay depth: demand a share of it, not both halves.
    flank_cover = [_coverage(m, iv, iu, True, -inner_l, inner_l, *strip, PARALLEL_EDGE) for strip in flank_strips]
    # Yet the neighbour's whole side is long. The end face of a car parked
    # along a kerb is also parallel to this axis, but only a car width long.
    reach = (-inner_l - FLANK_STAGGER_M, inner_l + FLANK_STAGGER_M)
    flank_run = [_coverage(m, iv, iu, True, *reach, *strip, PARALLEL_EDGE) * (reach[1] - reach[0]) for strip in flank_strips]
    results = []
    for back in (1.0, -1.0):
        back_box = (half_l, half_l + BACK_SEARCH_M) if back > 0 else (-half_l - BACK_SEARCH_M, -half_l)
        front_box = (-half_l - FRONT_OPEN_M, -half_l) if back > 0 else (half_l, half_l + FRONT_OPEN_M)
        # A staggered neighbour may poke past the bay mouth by up to ~3 m; a
        # wall carries on further into the aisle.
        beyond = (-inner_l - WALL_RUN_END_M, -inner_l - WALL_RUN_START_M) if back > 0 else (inner_l + WALL_RUN_START_M, inner_l + WALL_RUN_END_M)
        # Both flanks must be finite neighbours (car sides, not a wall that
        # runs on into the aisle). A gap between two parked cars is the least
        # ambiguous bay without line markings; accepting a single flank was
        # measured to halve precision (aisle and row-end false positives).
        flank_ok = np.ones(iv.shape, dtype=bool)
        no_wall = np.ones(iv.shape, dtype=bool)
        flank_score = np.zeros(iv.shape)
        for strip, cover, run in zip(flank_strips, flank_cover, flank_run):
            continues = _coverage(m, iv, iu, True, *beyond, *strip, PARALLEL_EDGE)
            no_wall &= continues < WALL_CONTINUATION
            flank_ok &= (cover >= FLANK_COVERAGE) & (run >= flank_run_needed)
            flank_score += cover
        back_cover = _coverage(m, iv, iu, False, -inner_w, inner_w, *back_box)
        front_free = m.box(FREE, iv, iu, *front_box, -inner_w, inner_w) / m.area(*front_box, -inner_w, inner_w)
        # The back must be seen close behind the footprint, so the car pulls
        # fully into the bay; a bay whose far end is not yet observed waits
        # until the car has seen it.
        near_box = (half_l, half_l + NEAR_BACK_M) if back > 0 else (-half_l - NEAR_BACK_M, -half_l)
        near_back = _coverage(m, iv, iu, False, -inner_w, inner_w, *near_box)
        # Without both flanks the anchor may still sit in a run of free bays;
        # the row's parked cars decide that (``row_lattice``).
        enclosed = (back_cover >= BACK_COVERAGE) & (near_back >= near_back_needed) & (front_free >= OPEN_FRACTION) & no_wall
        results.append((enclosed & flank_ok, enclosed & ~flank_ok, back, back_cover + flank_score + 2.0 * near_back))
    return results


def _end_to_end(m: _AlignedMap, iv, iu, half_l: float, half_w: float) -> list[tuple[np.ndarray, np.ndarray, float, np.ndarray]]:
    """Anchors passing the parallel-bay rules, for a kerb at +v and at -v.

    Returns (a car at both ends, along a kerb but missing an end car, kerb, score).
    """
    inner_l = half_l - SIDE_CLEARANCE_M
    inner_w = half_w - SIDE_CLEARANCE_M
    results = []
    for kerb in (1.0, -1.0):
        kerb_box = (half_w, half_w + KERB_SEARCH_M) if kerb > 0 else (-half_w - KERB_SEARCH_M, -half_w)
        open_box = (-half_w - FRONT_OPEN_M, -half_w) if kerb > 0 else (half_w, half_w + FRONT_OPEN_M)
        # The car closing an end shows its aisle-side flank, parallel to the
        # bay, beyond that end; a perpendicular wall at a corner does not.
        lateral = (-half_w - 0.4, inner_w - 0.3) if kerb > 0 else (-inner_w + 0.3, half_w + 0.4)
        end_a = _coverage(m, iv, iu, True, half_l, half_l + END_SEARCH_M, *lateral, PARALLEL_EDGE)
        end_b = _coverage(m, iv, iu, True, -half_l - END_SEARCH_M, -half_l, *lateral, PARALLEL_EDGE)
        end_ok = (end_a >= END_COVERAGE) & (end_b >= END_COVERAGE)
        kerb_cover = _coverage(m, iv, iu, True, -inner_l, inner_l, *kerb_box, PARALLEL_EDGE)
        open_free = m.box(FREE, iv, iu, -inner_l, inner_l, *open_box) / m.area(-inner_l, inner_l, *open_box)
        along_kerb = (kerb_cover >= KERB_COVERAGE) & (open_free >= OPEN_FRACTION)
        # Park close behind or ahead of a car, as a driver would, rather than
        # anywhere along a long gap: reward an end car within 0.8 m.
        near_a = _coverage(m, iv, iu, False, -inner_w, inner_w, half_l, half_l + 0.8)
        near_b = _coverage(m, iv, iu, False, -inner_w, inner_w, -half_l - 0.8, -half_l)
        # Without a car at each end the anchor may sit in a run of free
        # parallel bays; the cars along the kerb decide (``row_lattice``).
        results.append((along_kerb & end_ok, along_kerb & ~end_ok, kerb, kerb_cover + 2.0 * np.maximum(near_a, near_b)))
    return results


def detect_slots(grid: OccupancyGrid, vehicle: VehicleSpec, tentative: bool = False) -> list[SlotCandidate]:
    """Verified bays, or with ``tentative`` the promising gaps worth a closer look.

    Tentative mode tolerates unobserved cells inside the footprint and an
    unseen back edge. It only chooses where to look next; a park decision
    always uses the strict rules.
    """
    max_unknown = TENTATIVE_UNKNOWN_FRACTION if tentative else MAX_UNKNOWN_FRACTION
    near_back_needed = 0.0 if tentative else NEAR_BACK_COVERAGE
    # A neighbour deep in its bay shows only part of its side from the aisle;
    # that is reason enough to drive up and look (tentative), not to park.
    flank_run_needed = TENTATIVE_FLANK_RUN_M if tentative else FLANK_RUN_M
    states = grid.states()
    rows, cols = np.nonzero(states != UNKNOWN)
    if rows.size == 0:
        return []
    xs, ys = grid.cell_center(rows, cols)
    bounds = (xs.min() - 1, xs.max() + 1, ys.min() - 1, ys.max() + 1)
    half_l = vehicle.length / 2 + SIDE_CLEARANCE_M
    half_w = vehicle.width / 2 + SIDE_CLEARANCE_M
    raw: list[tuple[float, SlotCandidate]] = []
    in_run: list[tuple[float, SlotCandidate]] = []
    axes = dominant_axes(states)
    edge_dir = edge_directions(states)
    tried: list[float] = []
    for edge in axes:
        for axis in (edge, edge + math.pi / 2):
            if any(abs(wrap_angle(2 * (axis - other))) < math.radians(6) for other in tried):
                continue
            tried.append(axis)
            m = _AlignedMap(grid, states, edge_dir, axis, bounds)
            iv, iu = np.mgrid[0:m.nv:ANCHOR_STRIDE, 0:m.nu:ANCHOR_STRIDE]
            iv, iu = iv.ravel(), iu.ravel()
            area = m.area(-half_l, half_l, -half_w, half_w)
            occupied = m.box(OCCUPIED, iv, iu, -half_l, half_l, -half_w, half_w)
            unknown = m.box(UNKNOWN, iv, iu, -half_l, half_l, -half_w, half_w)
            clear = (occupied == 0) & (unknown <= max_unknown * area)
            if not clear.any():
                continue
            iv, iu = iv[clear], iu[clear]  # the rules below are only asked where the car fits
            # Side-by-side: ego length along the lattice u axis.
            for ok, open_flank, back, snug in _side_by_side(m, iv, iu, half_l, half_w, near_back_needed, flank_run_needed):
                heading = axis if back > 0 else axis + math.pi
                hits = np.nonzero(ok)[0]
                for point, score in zip(m.world(iv[hits], iu[hits]), snug[hits]):
                    raw.append((float(score), SlotCandidate((float(point[0]), float(point[1])), wrap_angle(heading), "side_by_side", float(score))))
                hits = np.nonzero(open_flank)[0]
                for point, score in zip(m.world(iv[hits], iu[hits]), snug[hits]):
                    in_run.append((float(score), SlotCandidate((float(point[0]), float(point[1])), wrap_angle(heading), "side_by_side", float(score))))
            # Parallel: ego length also along u, kerb on a long side.
            for ok, open_end, _kerb, snug in _end_to_end(m, iv, iu, half_l, half_w):
                hits = np.nonzero(ok)[0]
                for point, score in zip(m.world(iv[hits], iu[hits]), snug[hits]):
                    raw.append((float(score), SlotCandidate((float(point[0]), float(point[1])), wrap_angle(axis), "end_to_end", float(score))))
                hits = np.nonzero(open_end)[0]
                for point, score in zip(m.world(iv[hits], iu[hits]), snug[hits]):
                    in_run.append((float(score), SlotCandidate((float(point[0]), float(point[1])), wrap_angle(axis), "end_to_end", float(score))))
    refined = [(score, _refine(grid, states, edge_dir, vehicle, candidate, max_unknown)) for score, candidate in raw]
    # Bays in a run of free bays rank below gaps between two cars.
    for _, candidate in _non_maximum_suppression(in_run, RUN_PROBE_SPACING_M, keep_scores=True):
        if candidate.row == "end_to_end":
            placed = _place_along_kerb(grid, states, edge_dir, vehicle, candidate, max_unknown)
        else:
            placed = _place_in_run(grid, states, edge_dir, axes, vehicle, candidate, max_unknown)
        if placed is not None:
            refined.append((placed.score - RUN_SCORE_PENALTY, placed))
    return [item for item in _non_maximum_suppression([(score, item) for score, item in refined if item is not None])]


def _place_along_kerb(grid: OccupancyGrid, states: np.ndarray, edge_dir: np.ndarray, vehicle: VehicleSpec, candidate: SlotCandidate, max_unknown: float) -> SlotCandidate | None:
    """Snap a parallel anchor missing an end car to its bay in a run along the kerb, or None."""
    snug = _center_end_to_end(grid, states, edge_dir, vehicle, candidate, max_unknown)
    if snug is None:
        return None
    yaw = snug.axis_yaw
    u = np.array([math.cos(yaw), math.sin(yaw)])
    v = np.array([-math.sin(yaw), math.cos(yaw)])
    center = np.array(snug.center)
    reach = KERB_SEARCH_M + SIDE_CLEARANCE_M + 0.3
    span = vehicle.length / 2 - SIDE_CLEARANCE_M
    sides = [side for side in (v, -v) if _free_run(grid, states, center, side, u, vehicle.width / 2, reach, span) is not None]
    if len(sides) != 1:
        return None  # the kerb must be on exactly one side
    aisle = -sides[0]
    # A kerb or wall runs on well past the bay; the side of a car parked
    # square to it, which also lines up with the bay, ends within a car length.
    if not _long_kerb(grid, states, center, u, sides[0], vehicle):
        return None
    band = (-vehicle.width / 2 + 0.2, vehicle.width / 2 + 0.6)
    offset = row_lattice.kerb_slot_offset(grid, states, center, u, aisle, band, vehicle.length)
    if offset is None:
        # Too few cars for a lattice: two cars that close a run of bays, or
        # the wall end of a parallel row. The evidence that this row is
        # parallel is the cars parked along the kerb that close the gap.
        runs, walls = row_lattice.kerb_profile(grid, states, center, u, aisle, band)
        found = row_lattice.two_car_offset(runs, walls, vehicle.length)
        if found is not None:
            offset, cars = found
            if not _kerb_between(grid, states, center, u, sides[0], vehicle, cars):
                return None
        else:
            end = row_lattice.wall_end_offset(runs, walls, vehicle.length)
            if end is None:
                return None
            offset, cars = end[0], (end[1],)
        # A car parked along the kerb has the aisle beside it; the last car
        # of a row parked square to a wall has the next car of that row.
        if not all(_aisle_beside(grid, states, center, u, aisle, car, band[1], offset) for car in cars):
            return None
    if offset is None or abs(offset) > WALL_END_SNAP_M:
        return None
    placed = center + offset * u
    if not _footprint_clear(grid, states, placed, yaw, vehicle.length / 2 + SIDE_CLEARANCE_M, vehicle.width / 2 + 0.1, max_unknown):
        return None
    return SlotCandidate((float(placed[0]), float(placed[1])), yaw, snug.row, snug.score)


def _aisle_beside(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, aisle: np.ndarray, car: tuple[float, float], band_end: float, bay: float) -> bool:
    """The strip on the aisle side of a parked car, AISLE_STRIP_M deep, is seen free.

    It runs along the car and AISLE_ON_M past its far end (away from the
    bay at offset ``bay``): beside a parallel row the aisle runs on along
    the kerb, while the last car of a row parked square to a wall has its
    row's back kerb at its far end.
    """
    first, last = (car[0], car[1] + AISLE_ON_M) if bay < car[0] else (car[0] - AISLE_ON_M, car[1])
    along = np.arange(first, last + 1e-9, 0.15)
    across = np.arange(band_end, band_end + AISLE_STRIP_M + 1e-9, 0.15)
    points = center + along[:, None, None] * u + across[None, :, None] * aisle
    rows, cols = grid.to_cell(points[..., 0], points[..., 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    free = np.zeros(rows.shape, dtype=bool)
    free[inside] = states[rows[inside], cols[inside]] == FREE
    return bool(free.mean() >= AISLE_FREE_FRACTION)


def _free_fraction(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, v: np.ndarray, along: tuple[float, float], across: tuple[float, float]) -> float:
    """Fraction of the box (``along`` u, ``across`` v from ``center``) seen free; unseen and off-map count as not free."""
    a = np.arange(along[0], along[1] + 1e-9, 0.15)
    b = np.arange(across[0], across[1] + 1e-9, 0.15)
    points = center + a[:, None, None] * u + b[None, :, None] * v
    rows, cols = grid.to_cell(points[..., 0], points[..., 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    free = np.zeros(rows.shape, dtype=bool)
    free[inside] = states[rows[inside], cols[inside]] == FREE
    return float(free.mean())


def _ends_beside_aisle(grid: OccupancyGrid, states: np.ndarray, candidate: SlotCandidate, vehicle: VehicleSpec) -> bool:
    """A parallel bay between two cars: both end cars have the aisle beside them.

    A car parked along a kerb has the aisle on its aisle side. The last car
    of a row parked square to a wall can lie along that wall too, and then
    looks the same from the gap; but beside it stands the next car of its
    row (11063: the aisle's end wall between two rows' end cars).
    """
    yaw = candidate.axis_yaw
    u = np.array([math.cos(yaw), math.sin(yaw)])
    v = np.array([-math.sin(yaw), math.cos(yaw)])
    center = np.array(candidate.center)
    half_l, half_w = vehicle.length / 2, vehicle.width / 2
    across = (half_w + SIDE_CLEARANCE_M, half_w + SIDE_CLEARANCE_M + AISLE_STRIP_M)
    # The aisle is on the side where the strip beside the bay itself is free.
    aisle = max((v, -v), key=lambda side: _free_fraction(grid, states, center, u, side, (-half_l, half_l), across))
    ends = []
    for direction in (u, -u):
        gap = _free_run(grid, states, center, direction, v, half_l, PARALLEL_GAP_SEARCH_M, half_w)
        if gap is None:
            return False
        ends.append((half_l + gap, half_l + gap + END_CAR_STRIP_M) if direction is u else (-half_l - gap - END_CAR_STRIP_M, -half_l - gap))
    return all(_free_fraction(grid, states, center, u, aisle, end, across) >= AISLE_FREE_FRACTION for end in ends)


def _long_kerb(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, kerb_side: np.ndarray, vehicle: VehicleSpec) -> bool:
    """Occupied structure beside the car on the kerb side, unbroken for KERB_MIN_LENGTH_M."""
    return bool(_kerb_seen(grid, states, center, u, kerb_side, vehicle, -KERB_MIN_LENGTH_M / 2, KERB_MIN_LENGTH_M / 2).all())


def _kerb_between(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, kerb_side: np.ndarray, vehicle: VehicleSpec, cars: tuple[tuple[float, float], tuple[float, float]]) -> bool:
    """The kerb runs on from one car to the other: no opening between them that would not be a bay."""
    return bool(_kerb_seen(grid, states, center, u, kerb_side, vehicle, cars[0][1], cars[1][0]).mean() >= KERB_BETWEEN_COVERAGE)


def _kerb_seen(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, kerb_side: np.ndarray, vehicle: VehicleSpec, first: float, last: float) -> np.ndarray:
    """For each step from ``first`` to ``last`` along the kerb, whether structure stands beside the row."""
    half_w = vehicle.width / 2
    along = np.arange(first, last + 1e-9, 0.15)
    across = np.arange(half_w, half_w + KERB_SEARCH_M + SIDE_CLEARANCE_M + 0.3, 0.15)
    points = center + along[:, None, None] * u + across[None, :, None] * kerb_side
    rows, cols = grid.to_cell(points[..., 0], points[..., 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    hit = np.zeros(rows.shape, dtype=bool)
    hit[inside] = states[rows[inside], cols[inside]] == OCCUPIED
    return hit.any(axis=1)


def _place_in_run(grid: OccupancyGrid, states: np.ndarray, edge_dir: np.ndarray, axes: list[float], vehicle: VehicleSpec, candidate: SlotCandidate, max_unknown: float) -> SlotCandidate | None:
    """Snap an anchor missing a flank to its bay in a run of free bays, or None."""
    yaw = candidate.axis_yaw
    u = np.array([math.cos(yaw), math.sin(yaw)])  # nose-in: the back is at +u
    center = np.array(candidate.center)
    half_l = vehicle.length / 2
    v = np.array([-u[1], u[0]])
    best = None
    # The row direction is the one along which the parked cars line up as
    # whole, regular outlines. The kerb behind a run of free bays shows it
    # directly, where the map's dominant edge directions can be a few
    # degrees off (12144: cars skewed in their bays): try it first, and
    # take it whenever it shows enough whole cars.
    kerb = _kerb_row_direction(grid, states, center, u, half_l + SIDE_CLEARANCE_M)
    if kerb is not None:
        # A perpendicular bay is square to its kerb: take the bay axis from it too.
        u = np.array([kerb[1], -kerb[0]])
        u = u if u @ np.array([math.cos(yaw), math.sin(yaw)]) > 0 else -u
        v = np.array([-u[1], u[0]])
        kerb = kerb if kerb @ v > 0 else -kerb
        yaw = math.atan2(u[1], u[0])
    rows = row_lattice.row_candidates(u, axes)
    if kerb is not None:
        rows = [kerb] + rows
    probe = (-half_l - 0.8, half_l - 0.3), (-half_l - 4.0, -half_l - 3.2)
    for index, r in enumerate(rows):
        across = abs(float(r @ v))
        cars = row_lattice.car_centres(grid, states, edge_dir, center, u, r, across, *probe)
        if cars is None:
            continue
        count = len(row_lattice.whole_cars(cars, across))
        if kerb is not None and index == 0:
            best = (count, r, cars, across)
            break
        if best is None or count > best[0]:
            best = (count, r, cars, across)
    offset = None
    if best is not None:
        _, r, cars, across = best
        offset = row_lattice.snap_to_row(cars, across, vehicle.width)
        if offset is None:
            for end, _ in _row_ends(grid, states, center, u, r, half_l + SIDE_CLEARANCE_M):
                offset = row_lattice.row_end_offset(cars, across, vehicle.width, end)
                if offset is not None:
                    break
    else:
        # At a row end the back often steps (kerb, then a wall further back)
        # and no line fits it; the row is then taken square to the bay, and
        # ``_row_ends`` requires the back to be square to it too.
        r = kerb if kerb is not None else v
        across = abs(float(r @ v))
        ends = _row_ends(grid, states, center, u, r, half_l + SIDE_CLEARANCE_M)
        cars = row_lattice.car_centres(grid, states, edge_dir, center, u, r, across, *probe, min_cars=1) if ends else None
        for end, back_to in ends if cars else ():
            offset = row_lattice.last_car_offset(cars, across, vehicle.width, end, back_to)
            if offset is not None:
                break
    if offset is None:
        return None
    placed = center + offset * r
    if not _footprint_clear(grid, states, placed, yaw, half_l + SIDE_CLEARANCE_M, vehicle.width / 2 + SIDE_CLEARANCE_M, max_unknown):
        return None
    # The snap moves the car along the row; where the row direction is a
    # little off (angled rows) that also moves it out of the bay. The back
    # of the bay must still be close behind it, as for any anchor.
    if not _back_close_behind(grid, states, placed, u, half_l + SIDE_CLEARANCE_M, vehicle.width / 2):
        return None
    placed = _pull_in(grid, states, placed, u, vehicle, max_unknown)
    return SlotCandidate((float(placed[0]), float(placed[1])), yaw, candidate.row, candidate.score)


def _kerb_row_direction(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, start: float) -> np.ndarray | None:
    """Row direction from the kerb behind a bay (a unit vector, roughly square to ``u``), or None.

    Rays along the bay axis, spread along the row, find the first occupied
    cell behind the bay; the kerb is the straight line through them, once
    the rays stopped short by parked cars' ends are left out.
    """
    v = np.array([-u[1], u[0]])
    res = grid.config.resolution
    steps = np.arange(0.0, PULL_SEARCH_M, res / 2.0)
    offsets = np.arange(-KERB_FIT_SPAN_M, KERB_FIT_SPAN_M + 1e-9, 0.15)
    points = center + offsets[:, None, None] * v + (start + steps)[None, :, None] * u
    rows, cols = grid.to_cell(points[..., 0], points[..., 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    occupied = np.zeros(rows.shape, dtype=bool)
    occupied[inside] = states[rows[inside], cols[inside]] == OCCUPIED
    hit = occupied.any(axis=1)
    if hit.mean() < KERB_FIT_MIN_HITS:
        return None
    x, depth = offsets[hit], steps[np.argmax(occupied[hit], axis=1)]
    keep = np.ones(x.shape, dtype=bool)
    for _ in range(3):
        if keep.sum() < KERB_FIT_MIN_HITS * len(offsets):
            return None
        slope, intercept = np.polyfit(x[keep], depth[keep], 1)
        keep = np.abs(depth - (intercept + slope * x)) <= KERB_FIT_OUTLIER_M
    residual = depth[keep] - (intercept + slope * x[keep])
    if keep.sum() < KERB_FIT_MIN_HITS * len(offsets) or float(np.sqrt(np.mean(residual ** 2))) > KERB_FIT_MAX_RMS_M:
        return None
    if abs(math.atan(slope)) > KERB_FIT_MAX_TILT:
        return None
    direction = v + slope * u
    return direction / np.linalg.norm(direction)


def _row_ends(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, r: np.ndarray, start: float) -> list[tuple[float, float]]:
    """Where the row around ``center`` is seen to end, as up to two (offset of the end, offset the kerb is seen back to), signed along ``r``.

    Walking along the back of the bay, the row ends where its kerb stops and
    the ground beyond is seen free. An end that was not seen is no end, nor
    is a wall across the row: the space between the last bay and a side wall
    can be room to turn (MetaDrive lots 110 and 118).
    """
    def cells(ts: np.ndarray, us: np.ndarray) -> np.ndarray:
        points = center + ts[:, None, None] * r + us[None, :, None] * u
        rows, cols = grid.to_cell(points[..., 0], points[..., 1])
        inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
        out = np.full(rows.shape, UNKNOWN, dtype=np.uint8)
        out[inside] = states[rows[inside], cols[inside]]
        return out

    depth = np.arange(start - 0.3, start + NEAR_BACK_M + 0.3, 0.1)
    here = (cells(np.arange(-0.5, 0.51, 0.1), depth) == OCCUPIED)
    if here.any(axis=1).mean() < 0.8:
        return []
    back_depth = depth[np.argmax(here, axis=1)[here.any(axis=1)]]
    if np.ptp(back_depth) > ROW_END_BACK_SPREAD_M:
        return []  # an angled row: its kerb runs away from the line walked below
    kerb = float(np.median(back_depth))
    steps = np.arange(0.0, ROW_END_SEARCH_M, 0.1)
    lines = {side: cells(steps * side, np.arange(kerb - 0.2, kerb + 0.26, 0.1)) for side in (1.0, -1.0)}
    ends = []
    for side in (1.0, -1.0):
        ts, back = steps * side, lines[side]
        stops = (back != OCCUPIED).all(axis=1)
        gone = [index for index in range(len(ts) - ROW_END_GAP_STEPS) if stops[index:index + ROW_END_GAP_STEPS].all()]
        if not gone or (back[gone[0]:gone[0] + ROW_END_GAP_STEPS] == FREE).mean() < ROW_END_SEEN_FREE:
            continue
        # A pillar can stand just past the end of the kerb (9027): then the
        # row ends at the gap before it, not behind the pillar.
        before = range(max(0, gone[0] - ROW_END_PILLAR_STEPS), gone[0])
        end = next((index for index in before if stops[index:index + 2].all()), gone[0])
        # Or it stands against the kerb (12167): nothing in a free bay reaches
        # out in front of its kerb, so the first thing that does ends the row.
        proud = (cells(ts[:end + 1], np.arange(kerb - 0.35, kerb - 0.2, 0.05)) == OCCUPIED).any(axis=1)
        end = int(np.argmax(proud)) if proud.any() else end
        missing = (lines[-side] != OCCUPIED).all(axis=1)
        missing = missing[:-1] & missing[1:]
        ends.append((float(ts[end]), float(-side * steps[int(np.argmax(missing)) if missing.any() else -1])))
    return ends


def _back_close_behind(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, start: float, half_w: float) -> bool:
    """Occupied structure within NEAR_BACK_M behind the footprint over enough of its width."""
    v = np.array([-u[1], u[0]])
    across = np.arange(-half_w, half_w + 1e-9, COVERAGE_BIN_M)
    depth = np.arange(start, start + NEAR_BACK_M + 1e-9, 0.1)
    points = center + depth[None, :, None] * u + across[:, None, None] * v
    rows, cols = grid.to_cell(points[..., 0], points[..., 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    occupied = np.zeros(rows.shape, dtype=bool)
    occupied[inside] = states[rows[inside], cols[inside]] == OCCUPIED
    return bool(occupied.any(axis=1).mean() >= NEAR_BACK_COVERAGE)


def _refine(grid: OccupancyGrid, states: np.ndarray, edge_dir: np.ndarray, vehicle: VehicleSpec, candidate: SlotCandidate, max_unknown: float = MAX_UNKNOWN_FRACTION) -> SlotCandidate | None:
    """Snap the axis to the neighbours' edge direction and re-check clearance.

    The lattice axes come from global histogram peaks; a bay's own
    neighbours give its true axis to within a few degrees.
    """
    if candidate.row != "side_by_side":
        centred = _center_end_to_end(grid, states, edge_dir, vehicle, candidate, max_unknown)
        if centred is None or not _ends_beside_aisle(grid, states, centred, vehicle):
            return None
        return centred
    yaw = candidate.axis_yaw
    u = np.array([math.cos(yaw), math.sin(yaw)])
    v = np.array([-math.sin(yaw), math.cos(yaw)])
    center = np.array(candidate.center)
    half_l = vehicle.length / 2
    half_w = vehicle.width / 2 + SIDE_CLEARANCE_M
    along, across = np.meshgrid(np.arange(-half_l, half_l, 0.15), np.arange(half_w, half_w + FLANK_SEARCH_M, 0.15))
    directions = []
    for side in (1.0, -1.0):
        points = center + along.ravel()[:, None] * u + side * across.ravel()[:, None] * v
        rows, cols = grid.to_cell(points[:, 0], points[:, 1])
        inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
        rows, cols = rows[inside], cols[inside]
        occupied = states[rows, cols] == OCCUPIED
        directions.append(edge_dir[rows[occupied], cols[occupied]])
    angles = np.concatenate(directions)
    # Only the neighbours' sides say how the bay lies. Their end faces and an
    # oblique kerb are in reach too, and pulled the mean 15 deg off (6040).
    angles = angles[np.abs(wrap_angle(2 * (angles - yaw))) <= 2 * NEIGHBOUR_SIDE_ALIGNMENT]
    if angles.size < 8:
        return None
    # Circular mean of axial (mod pi) directions via angle doubling.
    mean = 0.5 * math.atan2(np.mean(np.sin(2 * angles)), np.mean(np.cos(2 * angles)))
    refined = mean if abs(wrap_angle(mean - yaw)) <= math.pi / 2 else mean + math.pi
    # Without line markings the bay is best estimated as the middle of the
    # gap between the two neighbours, not wherever the lattice anchor fell.
    u = np.array([math.cos(refined), math.sin(refined)])
    v = np.array([-math.sin(refined), math.cos(refined)])
    left = _free_run(grid, states, center, v, u, vehicle.width / 2, FLANK_SEARCH_M + SIDE_CLEARANCE_M, half_l - SIDE_CLEARANCE_M)
    right = _free_run(grid, states, center, -v, u, vehicle.width / 2, FLANK_SEARCH_M + SIDE_CLEARANCE_M, half_l - SIDE_CLEARANCE_M)
    # A neighbour parked off to the far side of its own bay is beyond the
    # flank search; left uncentred, the car stays snug against the other
    # neighbour, half over the line (13036). Look further for it.
    if left is None and right is not None:
        left = _free_run(grid, states, center, v, u, vehicle.width / 2, CENTERING_REACH_M, half_l - SIDE_CLEARANCE_M)
    elif right is None and left is not None:
        right = _free_run(grid, states, center, -v, u, vehicle.width / 2, CENTERING_REACH_M, half_l - SIDE_CLEARANCE_M)
    if left is not None and right is not None:
        center = center + v * float(np.clip((left - right) / 2.0, -MAX_CENTERING_SHIFT_M, MAX_CENTERING_SHIFT_M))
    if not _footprint_clear(grid, states, center, refined, half_l + SIDE_CLEARANCE_M, half_w, max_unknown):
        return None
    center = _pull_in(grid, states, center, u, vehicle, max_unknown)
    return SlotCandidate((float(center[0]), float(center[1])), wrap_angle(refined), candidate.row, candidate.score)


def _pull_in(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, vehicle: VehicleSpec, max_unknown: float) -> np.ndarray:
    """Move the car along the bay axis until its end is BACK_GAP_M from the
    nearest structure behind it, as a driver pulls fully into a bay.

    The anchor's depth is wherever the best-scoring lattice cell fell; the
    nearest point behind (a corner of an oblique kerb in an angled row)
    sets a consistent depth instead. Unchanged when nothing is seen close
    behind or the moved footprint would not be clear.
    """
    behind = _distances_behind(grid, states, center, u, vehicle.length / 2.0, vehicle.width / 2.0)
    # Only a back square to the bay (a kerb or wall along a perpendicular
    # row, the fronts of the row opposite) says where the bay ends. An
    # oblique kerb behind an angled bay is nearest at one corner, which
    # would pull the car past the bay's end.
    if behind is None or behind.max() - behind.min() > SQUARE_BACK_SPREAD_M:
        return center
    gap = float(behind.min())
    shift = float(np.clip(gap - BACK_GAP_M, -MAX_PULL_BACK_M, MAX_PULL_IN_M))
    for step in np.arange(shift, -MAX_PULL_BACK_M - 1e-9, -0.1) if shift > 0 else (shift,):
        moved = center + u * step
        if _footprint_clear(grid, states, moved, math.atan2(u[1], u[0]), vehicle.length / 2.0 + SIDE_CLEARANCE_M, vehicle.width / 2.0 + SIDE_CLEARANCE_M, max_unknown):
            return moved
    return center


def _distances_behind(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, u: np.ndarray, start: float, half_w: float) -> np.ndarray | None:
    """Free distance from the car's end to occupied cells behind it, for rays across its width that hit."""
    v = np.array([-u[1], u[0]])
    res = grid.config.resolution
    steps = np.arange(0.0, PULL_SEARCH_M, res / 2.0)
    offsets = np.arange(-half_w, half_w + 1e-9, 0.15)
    points = center + offsets[:, None, None] * v + (start + steps)[None, :, None] * u
    rows, cols = grid.to_cell(points[..., 0], points[..., 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    occupied = np.zeros(rows.shape, dtype=bool)
    occupied[inside] = states[rows[inside], cols[inside]] == OCCUPIED
    hit = occupied.any(axis=1)
    if hit.sum() < max(1, len(offsets) // 4):
        return None
    return steps[np.argmax(occupied[hit], axis=1)]


def _center_end_to_end(grid: OccupancyGrid, states: np.ndarray, edge_dir: np.ndarray, vehicle: VehicleSpec, candidate: SlotCandidate, max_unknown: float) -> SlotCandidate | None:
    """Centre a parallel bay between its end cars when only one car fits."""
    yaw = candidate.axis_yaw
    u = np.array([math.cos(yaw), math.sin(yaw)])
    v = np.array([-math.sin(yaw), math.cos(yaw)])
    center = np.array(candidate.center)
    half_w = vehicle.width / 2
    # Pull in to the kerb as a driver would; the kerb rules alone allow the
    # car to stand up to a metre out, half in the aisle.
    reach = KERB_SEARCH_M + SIDE_CLEARANCE_M + 0.3
    span = vehicle.length / 2 - SIDE_CLEARANCE_M
    for side in (v, -v):
        if _free_run(grid, states, center, side, u, half_w, reach, span) is None or _free_run(grid, states, center, -side, u, half_w, reach, span) is not None:
            continue
        # Align with the kerb first: a few degrees off and a corner touches
        # it before the car is close.
        yaw = _kerb_yaw(grid, states, edge_dir, center, side, u, half_w, reach, span, yaw)
        u = np.array([math.cos(yaw), math.sin(yaw)])
        side = np.array([-math.sin(yaw), math.cos(yaw)]) * (1.0 if side @ v > 0 else -1.0)
        v = side if side @ v > 0 else -side
        kerb = _free_run(grid, states, center, side, u, half_w, reach, span)
        if kerb is not None:
            for shift in np.arange(kerb - KERB_GAP_M, 0.0, -0.1):
                moved = center + side * shift
                if _footprint_clear(grid, states, moved, yaw, vehicle.length / 2 + SIDE_CLEARANCE_M, half_w + 0.1, max_unknown):
                    center = moved
                    break
        break
    candidate = SlotCandidate((float(center[0]), float(center[1])), wrap_angle(yaw), candidate.row, candidate.score)
    ahead = _free_run(grid, states, center, u, v, vehicle.length / 2, PARALLEL_GAP_SEARCH_M, half_w)
    behind = _free_run(grid, states, center, -u, v, vehicle.length / 2, PARALLEL_GAP_SEARCH_M, half_w)
    if ahead is None or behind is None:
        return candidate
    gap = ahead + behind + vehicle.length
    if gap >= 2.0 * vehicle.length + 2.0 * PARALLEL_END_GAP_M:
        return candidate  # room for two cars: stay snug behind one end car
    moved = center + u * (ahead - behind) / 2.0
    if not _footprint_clear(grid, states, moved, yaw, vehicle.length / 2 + SIDE_CLEARANCE_M, half_w + SIDE_CLEARANCE_M, max_unknown):
        return candidate
    return SlotCandidate((float(moved[0]), float(moved[1])), yaw, candidate.row, candidate.score)


def _kerb_yaw(grid: OccupancyGrid, states: np.ndarray, edge_dir: np.ndarray, center: np.ndarray, side: np.ndarray, u: np.ndarray, start: float, reach: float, span: float, yaw: float) -> float:
    """Heading along the kerb beside ``center``, or ``yaw`` when it is unclear."""
    along, across = np.meshgrid(np.arange(-span, span, 0.15), np.arange(start, start + reach, 0.15))
    points = center + along.ravel()[:, None] * u + across.ravel()[:, None] * side
    rows, cols = grid.to_cell(points[:, 0], points[:, 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    rows, cols = rows[inside], cols[inside]
    angles = edge_dir[rows, cols][states[rows, cols] == OCCUPIED]
    if angles.size < 8:
        return yaw
    mean = 0.5 * math.atan2(np.mean(np.sin(2 * angles)), np.mean(np.cos(2 * angles)))
    snapped = mean if abs(wrap_angle(mean - yaw)) <= math.pi / 2 else mean + math.pi
    return snapped if abs(wrap_angle(snapped - yaw)) <= math.radians(10.0) else yaw


def _free_run(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, direction: np.ndarray, across: np.ndarray, start: float, reach: float, half_span: float) -> float | None:
    """Median free distance beyond ``start`` along ``direction`` before an occupied cell.

    Rays are spread over +-``half_span`` along ``across``; None when fewer
    than half of them meet anything within ``reach``.
    """
    res = grid.config.resolution
    steps = np.arange(0.0, reach, res / 2.0)
    offsets = np.arange(-half_span, half_span + 1e-9, 0.15)
    points = center + offsets[:, None, None] * across + (start + steps)[None, :, None] * direction
    rows, cols = grid.to_cell(points[..., 0], points[..., 1])
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    occupied = np.zeros(rows.shape, dtype=bool)
    occupied[inside] = states[rows[inside], cols[inside]] == OCCUPIED
    hit = occupied.any(axis=1)
    if hit.sum() < max(1, len(offsets) // 2):
        return None
    return float(np.median(steps[np.argmax(occupied[hit], axis=1)]))


def _footprint_clear(grid: OccupancyGrid, states: np.ndarray, center: np.ndarray, yaw: float, half_l: float, half_w: float, max_unknown: float) -> bool:
    samples_u, samples_v = np.meshgrid(np.arange(-half_l, half_l + 1e-9, 0.15), np.arange(-half_w, half_w + 1e-9, 0.15))
    c, s = math.cos(yaw), math.sin(yaw)
    xs = center[0] + c * samples_u - s * samples_v
    ys = center[1] + s * samples_u + c * samples_v
    rows, cols = grid.to_cell(xs.ravel(), ys.ravel())
    inside = (rows >= 0) & (rows < grid.shape[0]) & (cols >= 0) & (cols < grid.shape[1])
    if not inside.all():
        return False
    cells = states[rows, cols]
    return not (np.any(cells == OCCUPIED) or np.mean(cells == UNKNOWN) > max_unknown)


def _non_maximum_suppression(raw: list[tuple[float, SlotCandidate]], radius: float = NMS_RADIUS_M, keep_scores: bool = False):
    kept: list[tuple[float, SlotCandidate]] = []
    for score, candidate in sorted(raw, key=lambda item: -item[0]):
        if all(math.dist(candidate.center, other.center) > radius for _, other in kept):
            kept.append((score, candidate))
    return kept if keep_scores else [candidate for _, candidate in kept]
