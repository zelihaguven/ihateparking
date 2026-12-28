/* Short missions. Each one is a road, a street to park in and one rule. The playing itself is in game.js.
 * from: where it starts, in metres along the road. street: see street() in streets.js. time: seconds for the driving and the parking together. */
export const MISSIONS = [
  { name: 'Catch the ferry', rule: 'Be parked in 120 seconds.', place: 2, from: 230, time: 120, street: [31, 5.7, 1, 1], call: 'The ferry leaves in two minutes. Run.', near: 'I can see the ferry. Park anywhere.', won: 'You caught it', lost: 'The ferry left', tip: 'The short cut and turbo save a lot of time.' },
  { name: 'The wedding', rule: 'Not one scratch on the car.', place: 1, from: 1015, clean: true, street: [11, 2.5, 2, 0, { row: true }], call: 'It is the wedding car. Not one scratch.', near: 'Everybody is looking. Slowly.', won: 'Not one scratch', lost: 'Scratched', tip: 'Nobody said you have to hurry.' },
  { name: 'The last space', rule: 'Park before the taxi does.', place: 0, from: 1200, taxi: true, street: [16, 6.8, 1, 0, { rival: true }], call: 'One space left. A taxi has seen it too.', near: 'There it is. GO.', won: 'It was yours', lost: 'The taxi took it', tip: 'Stand in its way and it gives up.' },
];
/* Has the mission failed? Asked at every step. */
export const failed = (m, { trip, clock, bumps, left, taken }) => !!(m.time && trip + clock >= m.time || m.clean && bumps || m.taxi && taken || left <= 0);
/* What is left of the time when the street begins, or null if only the ordinary parking clock counts. */
export const timeLeft = (m, trip) => m.time ? m.time - trip : null;
/* The best times, kept in this browser. */
export function best(store, i, seconds) {
  let all = {}; try { all = JSON.parse(store.missions) ?? {}; } catch { /* nothing yet, or a private window */ }
  const old = Number.isFinite(all[i]) ? all[i] : null; if (seconds === undefined) return old;
  if (old !== null && old <= seconds) return old; try { store.missions = JSON.stringify({ ...all, [i]: seconds }); } catch { /* private window */ } return seconds;
}
