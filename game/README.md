# The game

You drive to Taksim through the middle of the city, to Beşiktaş along the Bosphorus, to Kadıköy over the
Bosphorus Bridge, up and down the hairpins of Galata, or round the square corners of Şişli, and then you have 75 seconds to park. Arrow keys, buttons or a joystick; Shift is turbo,
H is the horn (the car in front hurries up) and L flashes the lights (it moves over if the other lane is free).

Slip past a car with less than about a metre to spare (*makas*) and you win turbo and a second more for parking.
Every route has a short cut (*kestirme*): shorter, narrower, with cars parked half on the pavement. Some
evenings it rains and the brakes are slow, and on some streets a taxi comes for a space too. Stand in its
space or in its way and it gives up.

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
| `land.js` | The five routes: bends, hills, woods, valleys, water and bridges |
| `city.js` | The picture: Istanbul, cars, lights |
| `look.js` | What makes it look real: models, wet ground, reflections, rain |
| `finish.js` | The last step of the picture: lights glow, corners are darker. Phones get the glow only, and a slow machine drops both |
| `game.js` | Driving, traffic, the rival taxi, the clock, score |
| `art/` | Houses, landmarks, street things, cars and ground, made by the scripts in `tools/game_art` |
| `lang.js` | Every text in English and Turkish. The game starts in the browser's language, a button on the start screen changes it |
| `missions.js` | The short missions: road, street and rule of each one |
| `race.js` | The race: rules and the three computer drivers |
| `net.js` | Racing against other people, without a server of our own |
| `sound.js`, `sound/` | What you hear: engine, traffic, horns, rain, all from CC0 recordings ([list](sound/README.md)) |
| `lib/`, `fonts/` | three.js and its GLTFLoader (MIT), Anton and Archivo (OFL) |

The parking is a JavaScript port of the Python stack. `tests/test_game_port.py` gives both the same
scans and checks that they build the same map, find the same bays and plan routes of the same cost.

The player gets help the code does not: the free spaces are marked. Both are judged by the same rule, 65% inside
the space and at most 22° crooked. The Python missions ask for 80% and 15°.

Each place has its own houses and landmarks: old stone fronts, the tram and the Republic Monument in Taksim, plane trees and
Dolmabahçe in Beşiktaş, market stalls and the bull in Kadıköy, brick, cobbles and the tower in Galata, office blocks and bus
stops in Şişli. The roads themselves are made up, they do not follow the real map.

All of it is modelled by Python scripts in Blender. The night light is worked out once there and stored in the textures, or
in the corner colours of small things, so the browser only has to draw it. The page first loads what the first place needs and
gets the rest while you look at the start screen. To make them again: `pip install bpy pillow numpy fonttools`, then
`python tools/game_art/buildings.py OUT FONT.ttf`, `places.py OUT FONT.ttf`, `cars.py OUT` and `ground.py OUT`.
The sounds are cut by `python tools/game_art/sounds.py RECORDINGS game/sound`.

What differs from the Python missions:

- The code only parks. It does not drive in traffic.
- The car knows its exact position. The published 99/100 result does not have that help.
- When it explores, it does not stick to the direction it chose, as the Python version does. In a single street that
  sent it out of the street and round the block.
- It can be handed over touching something, so it may start by easing out with a smaller margin.
- The streets are picked, so this is not a benchmark. Five of the eleven have a single gap of about 7 m, four of those with
  a double-parked car across from it. Four have cars parked nose to the kerb in 2.5 m spaces, three have rain (twice the LiDAR
  noise, five times the lost beams) and four have the taxi. Last check, 32 new tries per street, half of them from random places
  a player might leave the car and half of the taxi streets with its space already taken: 345 of 352 parked, 2 stopped, 4 were
  still looking after 200 s, none hit anything. One parked in the right space in the rain but only 75% inside it: enough for the
  game's rule, not for the Python one.
- Slanted spaces are left out: the code parked in 2 of 5 tries.
- The code takes over 8 m or more into the street. From the very start of it, it misses short gaps more often.

## The race

Four cars, first to the finish line, on any of the five roads. *Race* starts within seconds: whoever
presses it at the same time is in the same race, and Big Bro, Auntie and Courier (Abi, Teyze and Kurye) take the empty seats.
*Race a friend* shows a code of four letters: a friend opens the link or types the code. The last letter also
says which road it is. The race waits until you are back from the app you sent the link with.

- Players tell each other where their car is ten times a second through three public MQTT brokers
  (HiveMQ, EMQX and Eclipse), all at once. Every message carries its time, so a car is drawn where it is now, not
  where it was when the message left. No accounts, no chat. The name you type only goes to a friend's race, never to
  strangers. Without the brokers the race still runs, against the computer drivers.
- The traffic follows one timetable, the same on every screen.
- A friend who loses the connection or looks at another app stays in the race: the car rolls to a stop and goes on when
  the friend is back. The clock keeps running, the same for everybody.
  If the friend is still away when you cross the line, the result says that it is not final yet.
- A friend behind you or outside the picture has a small arrow with the name on that side.
- One player's browser drives the computer cars for everybody. If that player leaves, the next one takes over.
- The brokers are free test services without any promise. Many players would need a server of our own.

## Missions

Three short ones: catch the ferry (120 seconds for driving and parking together), the wedding (not one
scratch) and the last space (a taxi wants it too). After a win you can watch my code park in the same
street. Best times stay in your browser. A new mission is one line in `missions.js`.
