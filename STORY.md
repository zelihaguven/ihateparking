# The story of ihateparking

*Parking turned out to be the easy half. The hard half was being sure the space was really free.*

## Where it started

The first version did what many parking exercises do: the bay was given, the car's position was
known, and the job was to drive in. It parked in 598 of 600 runs, with no collisions.

It also skipped the real problem. Nobody hands a driver the coordinates of a free bay.

## Changing the question

So I changed the goal. The car enters a lot it has never seen, builds a map with its own LiDAR,
finds a bay that is really free and parks in it. If it cannot, it stops and says why.

The success rate dropped to 74 out of 100, and once the car parked in the wrong place.

One rule was fixed from then on: **no wrong parks and no collisions.** A feature that breaks this
is not added, however many extra parks it brings.

## What broke, and what I did

- **The car missed free bays.** LiDAR cannot see painted lines, so three free bays side by side
  look like one big hole. But bays repeat at a fixed width, and the parked cars give that width
  away. Reading the row this way helped take the result to 99 out of 100.
- **The car knew its position too well.** Real cars do not. I took the exact position away. With
  wheel and steering sensors alone the estimate drifted by up to 10 m, so each scan is now matched
  to the map. A gyro was added later.
- **Bays next to a wall were tempting.** I tried four rules for them. One brought no gain and the
  other three reported bays that were not there, so I rejected all four. A later version looks at
  the whole row before it trusts the gap. Parallel-only lots went from 34 to 55 parks out of 59.

## Where it is now

On 100 new lots, run once with nothing tuned on them: **99 parked, 0 wrong parks, 0 collisions.**
In the other one the car did not park. It now works without knowing its exact position, which the
earlier results, 74 and the first 99, still relied on.

Not every check was clean. After the first 99, three more wrong parks showed up on the check lots. Each
was fixed and then checked again on lots that had never been used.

## Is the checking worth it?

I ran a simple rule on the same 100 lots: take the first gap the car fits in. Everything else,
from the map to the safety checks, stayed the same. It parked correctly 66 times and wrongly 34
times. Both versions had no collisions. In 27 of the wrong parks the car stood across several free
bays, because without lines they look like one big hole.

My first version of the simple rule did far worse, but it was set up badly, so beating it would have
proved little. I tuned it on development lots first and compared against its best setting.

## Next to published work

| Work | What it does | What it takes as given | Tested on |
|---|---|---|---|
| [Reeds & Shepp, 1990](https://msp.org/pjm/1990/145-2/p06.xhtml) | Shortest path for a car that can reverse | Start and goal, no obstacles | Mathematical proof |
| [Paromtchik & Laugier, 1996](https://doi.org/10.1109/IVS.1996.566343) * | Parallel parking with range sensors | | A real electric car |
| [Dolgov et al., 2008](https://cdn.aaai.org/Workshops/2008/WS-08-10/WS08-10-006.pdf) | Hybrid A*: drivable paths while the obstacle map is still being built | A goal and good localization | A real car, in the DARPA Urban Challenge |
| [Hu et al., 2019](https://doi.org/10.1109/icicip47338.2019.9012204) * | Explores a car park until it finds a free bay | No prior map needed | |
| [Chen et al., 2024](https://doi.org/10.3390/app14209181) | Finds free bays between parked cars with LiDAR and an IMU; does not park | No prior map needed | Real recordings, 989 bays |
| [E2E Parking Dataset, 2025](https://arxiv.org/abs/2504.10812) | A neural network drives into the bay from camera images | The bay, picked by the user | CARLA simulator |
| [Nawaz et al., 2025](https://arxiv.org/abs/2509.09206) | Explores, predicts which bays will free up, and parks among moving cars and people | A map of the lot, without which bays are free | 2-D simulation |
| **ihateparking** | Explores, finds a bay, checks it and parks | Usual bay sizes, nothing about this lot | 2-D and 3-D simulation |

\* Read as abstract only, because the full text is not open. An empty cell means the abstract does
not say.

**What is not new:** the planner, exploring without a map, and finding bays with LiDAR. All of
them were published before this project.

**Where others are ahead:** Dolgov et al. drove a real car and replanned in 50 to 300 ms. Chen et
al. worked on real LiDAR data. Nawaz et al. handle moving cars and pedestrians. This project does
none of these yet.

**A problem we share:** Chen et al. explain that when bays are larger than their preset size, two
free bays can be read as three. ihateparking ran into the same kind of trouble, because lines are
invisible to LiDAR. Its answer is to measure the bay width from the cars parked in that row,
within a normal range. That helps, but cars parked crooked could still fool it, and one such case
had to be fixed later.

**What this project adds:** the whole chain, from an unknown lot to a parked car, in one small open
repository and tested as one mission. A false bay counts as the worst error, "I found no safe bay"
is a valid answer, and every release is checked once on unseen lots, with the failures written down.

The numbers cannot be ranked against each other. E2E Parking Dataset reports 85.16% success and
Chen et al. report 98.89% detection precision, but the tasks, sensors and data are all different.

*This is a short comparison with seven papers, not a systematic review.*

## Limits

- Simulation only. It has never run on a real car.
- Nothing moves in the test lots: no pedestrians, no other cars driving.
- No camera, so painted lines are invisible. The typical position error is 17 cm.
- It skips free bays at the open end of a row on purpose. In the 3-D simulator (MetaDrive) this is
  why it parked in 30 of 40 lots.
- Planning speed has not been measured.

Every step and every number: [docs/roadmap.md](docs/roadmap.md) and
[docs/progress.md](docs/progress.md).
