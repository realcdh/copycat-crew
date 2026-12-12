// Core-claim experiment. Stand-in players are three scripted keyboard personas (NOT people).
//   C1  Does a clone trained on 30 s of a persona drive like THAT persona? (speed, crash rate, steering)
//   C2  Does it finish routes on streets it never saw, vs. its teacher and a hand-tuned waypoint follower?
//   C3  Do 20 s of "grab the wheel" corrections (DAgger) from a careful driver fix a reckless crew?
//   C4  How long does training take on one CPU thread?
// Writes results/experiment.json and results/experiment.md. Deterministic: same seeds, same numbers.
import { writeFileSync, mkdirSync } from 'node:fs';
import { makeCity, randomRoute } from '../src/city.js';
import { driveRoute } from '../src/drive.js';
import { PERSONAS, personaPilot, followerPilot } from '../src/pilots.js';
import { rng } from '../src/rng.js';
import { makeBrain, addSample, train, act, ARCH } from '../src/clone.js';
import { paramCount } from '../src/mlp.js';
import { makeCar, stepCar } from '../src/car.js';
import { makeTracker, features } from '../src/sensors.js';
import { styleMatch } from '../src/game.js';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const TEST_ROUTES = 8;
const KEYS = Object.keys(PERSONAS);
const now = () => performance.now();

function demo(personaKey, seed) {
  const city = makeCity(100 + seed), r = rng(seed);
  const route = randomRoute(city, r, { i: 0, j: r.int(6) }, 5400);
  const rec = [];
  const run = driveRoute(city, route, personaPilot(PERSONAS[personaKey], rng(seed)), { maxT: 30, record: rec });
  rec.city = city; rec.route = route; rec.run = run;
  return rec;
}

function testRoutes(seed) {
  const city = makeCity(900 + seed), r = rng(50 + seed);
  return { city, routes: Array.from({ length: TEST_ROUTES }, () => randomRoute(city, r, { i: r.int(6), j: r.int(6) }, 2400)) };
}

function bench(city, routes, pilotFor) {
  const out = { done: 0, n: 0, speed: 0, hard: 0, flips: 0, time: 0, stuck: 0, timeout: 0 };
  routes.forEach((p, i) => {
    const res = driveRoute(city, p, pilotFor(i), { maxT: 40 });
    out.done += res.done; out.n++; out.speed += res.meanSpeed; out.hard += res.hardHits; out.flips += res.flipsPerSec; out.time += res.time;
    if (!res.done) res.stuck ? out.stuck++ : out.timeout++;
  });
  return { completion: out.done / out.n, done: out.done, n: out.n, meanSpeed: out.speed / out.n, hardHitsPerRoute: out.hard / out.n, steerFlipsPerSec: out.flips / out.n, stuck: out.stuck, timeout: out.timeout };
}

const clonePilot = (b) => () => (car, t, c, f) => act(b, f);

// DAgger-style session: the clone drives; whenever it drifts (lateral > 22 px), hits a wall, or slows
// to a crawl, the corrector "grabs the wheel" for 1.5 s and those frames are recorded. 20 s of wheel time.
// Same rule as the game: each time the corrector lets go, the crew retrains for 8 passes (the game also caps that
// into 5 ms slices across frames; here it runs in one go so the result is deterministic).
function correct(brain, correctorKey, seed, wheelSeconds = 20) {
  const city = makeCity(500 + seed), r = rng(seed + 77), corrector = personaPilot(PERSONAS[correctorKey], rng(seed + 3));
  let wheel = 0, frames = 0, guard = 0, pending = 0, retrains = 0, ms = 0;
  const handBack = () => { if (!pending) return; const r2 = train(brain, { epochs: 8, budgetMs: 1e9, now }); ms += r2.ms; retrains++; pending = 0; };
  while (wheel < wheelSeconds && guard++ < 40) {
    const path = randomRoute(city, r, { i: r.int(6), j: r.int(6) }, 2400), tr = makeTracker(path);
    const car = makeCar(path[0].x, path[0].y, Math.atan2(path[1].y - path[0].y, path[1].x - path[0].x));
    let hold = 0, t = 0, f = 0;
    while (t < 40 && !tr.done && wheel < wheelSeconds) {
      tr.update(car.x, car.y);
      const feats = features(car, city, tr, []);
      const bumps = car.bumps;
      if (hold <= 0 && (Math.abs(tr.lateral) > 22 || (car.v < 40 && t > 1.5))) hold = 1.5;
      let a;
      if (hold > 0) {
        a = corrector(car, tr, []);
        if (f % 3 === 0) { addSample(brain, feats, a.steer, a.throttle, 'fix'); frames++; pending++; }
        hold -= 1 / 60; wheel += 1 / 60;
        if (hold <= 0) handBack();
      } else a = act(brain, feats);
      car.steer = a.steer; car.throttle = a.throttle;
      stepCar(car, city, 1 / 60);
      if (car.bumps > bumps && hold <= 0) hold = 1.5;
      t += 1 / 60; f++;
    }
  }
  handBack();
  return { frames, wheelSeconds: +wheel.toFixed(1), retrains, retrainMs: +(ms / Math.max(1, retrains)).toFixed(0) };
}

function styleOf(b) { return [b.meanSpeed / 270, Math.min(1, b.hardHitsPerRoute / 3), Math.min(1, b.steerFlipsPerSec / 5)]; }
const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));

const rows = [], trainMs = [], ident = { hit: 0, n: 0, matrix: {} };
const teacherStyle = {}, mirror = { hit: 0, n: 0, own: [], other: [] };
for (const k of KEYS) ident.matrix[k] = Object.fromEntries(KEYS.map((j) => [j, 0]));
const follower = { done: 0, n: 0 };
const dag = [];
for (const seed of SEEDS) {
  const { city, routes } = testRoutes(seed);
  const fb = bench(city, routes, () => followerPilot());
  follower.done += fb.done; follower.n += fb.n;
  const perSeed = {}, demos = {}, mirrorClone = {};
  for (const k of KEYS) {
    const rec = demo(k, seed);
    demos[k] = rec;
    const brain = makeBrain(7 + seed);
    rec.forEach((s) => addSample(brain, s.f, s.steer, s.throttle));
    const tr = train(brain, { epochs: 60, budgetMs: 1e9, now });
    trainMs.push(tr.ms);
    const teacher = bench(city, routes, (i) => personaPilot(PERSONAS[k], rng(1000 + i)));
    const clone = bench(city, routes, clonePilot(brain));
    perSeed[k] = { teacher, clone };
    // the in-game mirror check: the clone drives the audition route for 30 s with no police
    const mc = driveRoute(rec.city, rec.route, (car, t, c, f) => act(brain, f), { maxT: 30, stuckT: 31 });
    mirrorClone[k] = { avgSpeed: mc.meanSpeed, topSpeed: mc.topSpeed, covered: 100 * mc.progress };
    rows.push({ seed, persona: k, demoFrames: rec.length, finalLoss: +tr.curve.at(-1).toFixed(4), trainMs: +tr.ms.toFixed(0), teacher, clone });
    if (k === 'hothead') {
      const before = clone;
      // ablation twin: the same clone (same frames, same seed, same training) without habit replacement
      const twin = makeBrain(7 + seed); twin.replaceRadius = 0;
      rec.forEach((s) => addSample(twin, s.f, s.steer, s.throttle));
      train(twin, { epochs: 60, budgetMs: 1e9, now });
      const fix = correct(brain, 'careful', seed);
      correct(twin, 'careful', seed);
      const after = bench(city, routes, clonePilot(brain)), noReplace = bench(city, routes, clonePilot(twin));
      dag.push({ seed, before: before.completion, after: after.completion, beforeHard: before.hardHitsPerRoute, afterHard: after.hardHitsPerRoute, beforeSpeed: before.meanSpeed, afterSpeed: after.meanSpeed,
        noReplaceCompletion: noReplace.completion, noReplaceHard: noReplace.hardHitsPerRoute, noReplaceSpeed: noReplace.meanSpeed, ...fix });
    }
  }
  for (const k of KEYS) (teacherStyle[k] ||= []).push(styleOf(perSeed[k].teacher));
  // does the style-match % rank the clone's own teacher first? (all three teachers drove the same audition route)
  const lap = (j) => ({ avgSpeed: demos[j].run.meanSpeed, topSpeed: demos[j].run.topSpeed, covered: 100 * demos[j].run.progress });
  for (const k of KEYS) {
    const m = Object.fromEntries(KEYS.map((j) => [j, styleMatch(lap(j), mirrorClone[k])]));
    mirror.own.push(m[k]); KEYS.filter((j) => j !== k).forEach((j) => mirror.other.push(m[j]));
    mirror.n++; if (KEYS.every((j) => j === k || m[k] > m[j])) mirror.hit++;
  }
  // identification: which teacher (same seed, same streets) is this clone's style closest to?
  for (const k of KEYS) {
    const cs = styleOf(perSeed[k].clone);
    const guess = KEYS.reduce((best, j) => (dist(cs, styleOf(perSeed[j].teacher)) < dist(cs, styleOf(perSeed[best].teacher)) ? j : best), KEYS[0]);
    ident.matrix[k][guess]++; ident.n++; if (guess === k) ident.hit++;
  }
}

const agg = (k, who, f) => rows.filter((r) => r.persona === k).reduce((s, r) => s + f(r[who]), 0) / SEEDS.length;
const summary = KEYS.map((k) => ({
  persona: PERSONAS[k].name,
  teacherCompletion: agg(k, 'teacher', (b) => b.completion), cloneCompletion: agg(k, 'clone', (b) => b.completion),
  teacherSpeed: agg(k, 'teacher', (b) => b.meanSpeed), cloneSpeed: agg(k, 'clone', (b) => b.meanSpeed),
  teacherHard: agg(k, 'teacher', (b) => b.hardHitsPerRoute), cloneHard: agg(k, 'clone', (b) => b.hardHitsPerRoute),
}));
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const sorted = [...trainMs].sort((a, b) => a - b);
const result = {
  setup: { seeds: SEEDS, testRoutesPerSeed: TEST_ROUTES, demoSeconds: 30, net: ARCH, params: paramCount(makeBrain(1).net), epochs: 60, mirrorAugmentation: true, note: 'Stand-in players are scripted keyboard personas, not people. Test streets come from city seeds never used for training.' },
  summary,
  followerCompletion: follower.done / follower.n,
  mirrorCheck: { ownTeacherRankedFirst: mirror.hit, n: mirror.n, meanOwn: mean(mirror.own), meanOther: mean(mirror.other) },
  failures: Object.fromEntries(KEYS.map((k) => [k, ['teacher', 'clone'].map((who) => rows.filter((r) => r.persona === k).reduce((s, r) => ({ stuck: s.stuck + r[who].stuck, timeout: s.timeout + r[who].timeout, n: s.n + r[who].n }), { stuck: 0, timeout: 0, n: 0 }))])),
  identification: { accuracy: ident.hit / ident.n, hit: ident.hit, n: ident.n, chance: 1 / KEYS.length, matrix: ident.matrix },
  dagger: { seeds: dag.length, beforeCompletion: mean(dag.map((d) => d.before)), afterCompletion: mean(dag.map((d) => d.after)), beforeHardHits: mean(dag.map((d) => d.beforeHard)), afterHardHits: mean(dag.map((d) => d.afterHard)), beforeSpeed: mean(dag.map((d) => d.beforeSpeed)), afterSpeed: mean(dag.map((d) => d.afterSpeed)), noReplaceCompletion: mean(dag.map((d) => d.noReplaceCompletion)), noReplaceHardHits: mean(dag.map((d) => d.noReplaceHard)), noReplaceSpeed: mean(dag.map((d) => d.noReplaceSpeed)), meanRetrains: mean(dag.map((d) => d.retrains)), meanFrames: mean(dag.map((d) => d.frames)), meanRetrainMs: mean(dag.map((d) => d.retrainMs)), perSeed: dag },
  trainMs: { median: sorted[Math.floor(sorted.length / 2)], max: sorted.at(-1), runtime: `node ${process.version}` },
  rows,
};
mkdirSync(new URL('../results/', import.meta.url), { recursive: true });
writeFileSync(new URL('../results/experiment.json', import.meta.url), JSON.stringify(result, null, 1));
const pct = (x) => `${(100 * x).toFixed(0)}%`;
const md = [
  '# Experiment: does the clone drive like you?',
  '',
  `Stand-in players: three scripted keyboard personas (not people). ${SEEDS.length} seeds × ${TEST_ROUTES} test routes on streets never seen in training. Net ${ARCH.join('-')} (${result.setup.params} weights), 60 epochs, mirror augmentation.`,
  '',
  '| Persona | Teacher finishes | Clone finishes | Teacher speed | Clone speed | Teacher hard crashes/route | Clone hard crashes/route |',
  '|---|---|---|---|---|---|---|',
  ...summary.map((s) => `| ${s.persona} | ${pct(s.teacherCompletion)} | ${pct(s.cloneCompletion)} | ${s.teacherSpeed.toFixed(0)} | ${s.cloneSpeed.toFixed(0)} | ${s.teacherHard.toFixed(2)} | ${s.cloneHard.toFixed(2)} |`),
  '',
  `Hand-tuned waypoint follower (baseline) finishes ${pct(result.followerCompletion)} of the same routes, and drives the same way whoever is playing.`,
  '',
  `Mirror check (the in-game style-match %): the clone's own teacher scores highest in ${result.mirrorCheck.ownTeacherRankedFirst}/${result.mirrorCheck.n} cases; mean ${result.mirrorCheck.meanOwn.toFixed(0)}% for the own teacher vs ${result.mirrorCheck.meanOther.toFixed(0)}% for the other two.`,
  `Unfinished routes (stuck = stopped for 3 s, timeout = still driving at 40 s), teacher / clone: ${KEYS.map((k) => `${PERSONAS[k].name} ${result.failures[k][0].stuck}+${result.failures[k][0].timeout} / ${result.failures[k][1].stuck}+${result.failures[k][1].timeout}`).join(', ')} (of 64).`,
  `Style identification: each clone's (speed, crash rate, steering changes) is closest to its own teacher in ${result.identification.hit}/${result.identification.n} cases (${pct(result.identification.accuracy)}; chance ${pct(result.identification.chance)}).`,
  '',
  `DAgger ("grab the wheel"): reckless Hothead crews, then ${result.dagger.meanFrames.toFixed(0)} correction frames (20 s) from a careful driver → finish rate ${pct(result.dagger.beforeCompletion)} → ${pct(result.dagger.afterCompletion)}, hard crashes/route ${result.dagger.beforeHardHits.toFixed(2)} → ${result.dagger.afterHardHits.toFixed(2)}, speed ${result.dagger.beforeSpeed.toFixed(0)} → ${result.dagger.afterSpeed.toFixed(0)}. ${result.dagger.meanRetrains.toFixed(1)} hand-backs, each retraining 8 passes (mean ${result.dagger.meanRetrainMs.toFixed(0)} ms). Per seed, finish rate after: ${result.dagger.perSeed.map((d) => pct(d.after)).join(' ')}.`,
  '',
  `Ablation, same corrections without habit replacement: finish rate ${pct(result.dagger.noReplaceCompletion)}, hard crashes/route ${result.dagger.noReplaceHardHits.toFixed(2)}, speed ${result.dagger.noReplaceSpeed.toFixed(0)}.`,
  '',
  `Training 60 epochs on a 30-second lap: median ${result.trainMs.median.toFixed(0)} ms, max ${result.trainMs.max.toFixed(0)} ms (${result.trainMs.runtime}, one thread).`,
].join('\n');
writeFileSync(new URL('../results/experiment.md', import.meta.url), md + '\n');
console.log(md);
