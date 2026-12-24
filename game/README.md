# The game

You drive to Taksim over the Galata Bridge, to Beşiktaş along the Bosphorus, or to Kadıköy over the
Bosphorus Bridge, and then you have 90 seconds to park. Arrow keys, buttons or a joystick.
No build step and no server: open it through any static file server.

```bash
python3 -m http.server --directory game 8000
```

| File | What it is |
|---|---|
| `stack.js` | LiDAR, map, Reeds-Shepp curves, Hybrid A*, plan tracker |
| `detector.js` | Bay detector and row lattice |
| `brain.js` | The mission's decisions: explore, inspect, park, recover, stop |
| `worker.js` | Runs the three above off the main thread. It gets scans, never the list of bays |
| `streets.js` | The parking streets, made from a seed |
| `city.js` | The three routes and the picture: Istanbul, cars, lights |
| `game.js` | Driving, traffic, the clock, score |
| `lib/`, `fonts/` | three.js (MIT), Anton and Archivo (OFL) |

The parking is a JavaScript port of the Python stack. `tests/test_game_port.py` gives both the same
scans and checks that they build the same map, find the same bays and plan routes of the same cost.

The player gets help the code does not: the free spaces are marked, and parking counts at 65% inside
and 22° crooked (80% and 15° for the code).

What differs from the Python missions:

- The code only parks. It does not drive in traffic.
- The car knows its exact position. The published 97/100 result does not have that help.
- It can be handed over touching something, so it may start by easing out with a smaller margin.
- The streets are parallel parking only. The nine in the game were picked from twelve because my code did
  well there, so this is not a benchmark. On those nine, 108 tries from the entrance with different LiDAR
  noise: 104 parked correctly, 4 stopped without parking, none hit anything or parked in the wrong place.
