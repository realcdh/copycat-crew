// "One more run" curve: five heists in a row with the same crew, heat rising each run.
// Hands-off crews vs crews whose player grabs the wheel when a cop closes in (a scripted rescuer, not a person).
import { writeFileSync } from 'node:fs';
import { autoplay, toKeys } from '../tools/autoplay.mjs';
import { PERSONAS, personaPilot } from '../src/pilots.js';
import { rng } from '../src/rng.js';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8], RUNS = 5, KEYS = Object.keys(PERSONAS);

function rescuer(seed) {
  const drive = personaPilot({ ...PERSONAS.careful, dodge: 1.2 }, rng(seed + 9));
  return (g) => {
    let best = -1, bd = 170;
    g.crew.forEach((c, j) => {
      if (c.busted || c.safe || g.phaseT < c.delay) return;
      for (const p of g.cops) { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; best = j; } }
    });
    if (best < 0) return {};
    const c = g.crew[best];
    c.tracker.update(c.x, c.y);
    return { focus: best, ...toKeys(drive(c, c.tracker, g.cops)) };
  };
}

const out = { setup: { seeds: SEEDS, runs: RUNS, note: 'Scripted personas audition; "with grabs" = a scripted rescuer takes the wheel of the clone nearest a cop (within 170 px). Not people.' }, curves: {} };
for (const mode of ['hands-off', 'with grabs']) {
  const per = Array.from({ length: RUNS }, () => ({ delivered: 0, busted: 0, cash: 0, corrections: 0, n: 0 }));
  for (const k of KEYS) for (const seed of SEEDS) {
    const o = autoplay({ seed: 100 + seed, persona: k, heists: RUNS, help: mode === 'with grabs' ? rescuer(seed) : null });
    o.runs.forEach((r, i) => { const p = per[i]; p.delivered += r.delivered; p.busted += r.busted; p.cash += r.cash; p.corrections += r.corrections; p.n++; });
  }
  out.curves[mode] = per.map((p, i) => ({ run: i + 1, heat: Math.min(6, i + 1), delivered: +(p.delivered / p.n).toFixed(2), busted: +(p.busted / p.n).toFixed(2), cash: Math.round(p.cash / p.n), corrections: Math.round(p.corrections / p.n) }));
}
writeFileSync(new URL('../results/runs.json', import.meta.url), JSON.stringify(out, null, 1));
for (const [m, c] of Object.entries(out.curves)) console.log(m.padEnd(10), c.map((r) => `run${r.run} ${r.delivered}/4 $${r.cash} fix${r.corrections}`).join(' | '));
