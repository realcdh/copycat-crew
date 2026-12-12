// Headless play-through: a scripted persona drives the audition with on/off "keys", then the crew runs
// N heists on the learned net with no help. Used by the tests and for balancing.
import { createGame, step } from '../src/game.js';
import { PERSONAS, personaPilot } from '../src/pilots.js';
import { rng } from '../src/rng.js';

export const toKeys = (a) => ({ up: a.throttle > 0, down: a.throttle < 0, left: a.steer < 0, right: a.steer > 0 });

export function autoplay({ seed = 2027, persona = 'sloppy', heists = 3, help = null } = {}) {
  const g = createGame({ seed, now: () => 0 });
  step(g, { enter: true });
  const pilot = personaPilot(PERSONAS[persona], rng(seed + 5));
  while (g.phase === 'audition') {
    g.tracker.update(g.player.x, g.player.y);
    step(g, toKeys(pilot(g.player, g.tracker, g.cops)));
  }
  const out = { habits: g.habits, runs: [] };
  while (g.phase === 'training') step(g, {});
  out.mirror = g.mirror;
  for (let h = 0; h < heists; h++) {
    while (g.phase === 'heist') step(g, help ? help(g, pilot) || {} : {});
    out.runs.push(g.result);
    if (h < heists - 1) while (g.phase === 'results') step(g, { enter: true });
  }
  out.trainCurve = g.trainLog.curve;
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("autoplay.mjs")) {
  for (const p of Object.keys(PERSONAS)) for (const seed of [2027, 11, 42]) {
    const o = autoplay({ seed, persona: p, heists: 3 });
    console.log(p, seed, JSON.stringify(o.habits), o.runs.map((r) => `${r.delivered}/${r.busted} $${r.cash} crash${r.crashes} un${r.unsticks} t${r.time}`).join(' | '));
  }
}
