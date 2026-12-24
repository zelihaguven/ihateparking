"""Write the lots the browser game plays on: the same generator as every benchmark.

    python scripts/export_game_lots.py 7900:7930 game/lots.js
"""
from __future__ import annotations

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ihateparking.mission import scenario_lot  # noqa: E402


def lot_dict(seed: int, scenario: str = "mixed") -> dict:
    lot = scenario_lot(seed, scenario)
    r = lambda value: round(value, 4)  # noqa: E731
    return {
        "seed": seed,
        "rotation": r(lot.rotation),
        "start": {"x": r(lot.start.x), "y": r(lot.start.y), "yaw": r(lot.start.yaw)},
        "obstacles": [{"kind": o.name.split("_")[0], "x": r(o.center[0]), "y": r(o.center[1]), "l": r(o.length), "w": r(o.width), "yaw": r(o.yaw)} for o in lot.obstacles],
        "bays": [{"kind": b.kind, "occupied": b.occupied, "x": r(b.slot.center[0]), "y": r(b.slot.center[1]), "l": r(b.slot.length), "w": r(b.slot.width), "yaw": r(b.slot.yaw)} for b in lot.bays],
    }


if __name__ == "__main__":
    seeds = [s for part in sys.argv[1].split(",") for s in (range(*map(int, part.split(":"))) if ":" in part else [int(part)])]
    data = json.dumps([lot_dict(seed) for seed in seeds], separators=(",", ":"))
    out = Path(sys.argv[2])
    out.write_text(data if out.suffix == ".json" else f"const LOTS = {data};\n", encoding="utf-8")
