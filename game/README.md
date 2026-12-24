# The game

A page with no build step and no server: open it through any static file server.

```bash
python3 -m http.server --directory game 8000
```

| File | What it is |
|---|---|
| `stack.js` | LiDAR, map, Reeds-Shepp curves, Hybrid A*, plan tracker |
| `detector.js` | Bay detector and row lattice |
| `brain.js` | The mission's decisions: explore, inspect, park, recover, stop |
| `worker.js` | Runs the three above off the main thread. It gets scans, never the list of bays |
| `game.js` | Driving, drawing, score |
| `lots.js` | 16 lots written by `scripts/export_game_lots.py` |

The parking is a JavaScript port of the Python stack. `tests/test_game_port.py` gives both the same
scans and checks that they build the same map, find the same bays and plan routes of the same cost.

What differs from the Python missions:

- The car knows its exact position. The published 97/100 result does not have that help.
- It can be handed over touching something, so it may start by easing out with a smaller margin.
- The 16 lots are development lots picked for short missions, so the game is not a benchmark.
