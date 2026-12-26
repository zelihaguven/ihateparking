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

The player gets help the code does not: the free spaces are marked. Both are judged by the same rule, 65% inside
the space and at most 22° crooked. The Python missions ask for 80% and 15°.

What differs from the Python missions:

- The code only parks. It does not drive in traffic.
- The car knows its exact position. The published 99/100 result does not have that help.
- When it explores, it does not stick to the direction it chose, as the Python version does. In a single street that
  sent it out of the street and round the block.
- It can be handed over touching something, so it may start by easing out with a smaller margin.
- The streets are parallel parking only, and they are picked, so this is not a benchmark. Five of the eight have a
  single gap of about 7 m, four of those with a double-parked car across from it. I tried about 200 such streets and
  kept ones where the code parked 32 times out of 32, then ran new tries with new LiDAR noise, half of them from random places
  a player might leave the car: 263 of 264 parked, 1 stopped, none hit anything.
- The code takes over 8 m or more into the street. From the very start of it, it misses short gaps more often.
