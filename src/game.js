// Game state machine — pure logic, no DOM. The browser feeds it keys and draws its state;
// the tests feed it scripted keys and read the same state.
//
//   title → audition (30 s, you drive, every 3rd frame is recorded)
//         → training (the clone net learns your frames, drawn live)
//         → heist (4 clones drive the getaway on your net; grab any wheel to correct it — DAgger)
//         → results → heist again with the same, now better, crew ("one more run")
import { makeCity, randomRoute } from './city.js';
import { makeCar, stepCar } from './car.js';
import { makeTracker, features } from './sensors.js';
import { makeBrain, addSample, train, act, loadBrain, startTraining as startJob, trainSlice, finishTraining } from './clone.js';
import { driveRoute } from './drive.js';
import { makeCop, stepCop, checkBusts, nearestNode } from './police.js';
import { rng } from './rng.js';

export const AUDITION_SECONDS = 30;
export const HEIST_SECONDS = 70;
export const DT = 1 / 60;
const SAMPLE_EVERY = 3;
const HANDBACK_SECONDS = 0.9;
const RETRAIN_PASSES = 8;
const SLICE_MS = 5;                                    // per-frame share of a hand-back retrain (a frame is 16.7 ms)
const BAG = 25000;
const MIRROR_HOLD = 4.5;                                // seconds the you-vs-clone card stays up before the heist
export const CREW_COLORS = ['#ff3df2', '#2ef2ff', '#ffe14d', '#7dff6b'];

export function createGame({ seed = 2027, now } = {}) {
  const g = {
    seed, city: makeCity(seed), r: rng(seed * 7 + 1), phase: 'title', t: 0, frame: 0,
    brain: makeBrain(seed % 997 + 3), player: null, route: null, tracker: null, cops: [],
    crew: [], focus: 0, events: [], heat: 1, run: 0, cash: 0, best: 0, trainLog: null,
    habits: null, demoStats: null, corrections: 0, lastRetrain: null, now,
  };
  return g;
}

export function step(g, input) {
  g.events.length = 0;
  g.t += DT; g.frame++;
  if (g.phase === 'title') {
    if (input.enter) startAudition(g);
    else if (input.cont && g.saved) continueSaved(g);
    return g;
  }
  if (g.phase === 'audition') return stepAudition(g, input);
  if (g.phase === 'training') return stepTraining(g);
  if (g.phase === 'heist') return stepHeist(g, input);
  if (g.phase === 'results') {
    g.phaseT += DT;
    stepRetrain(g);
    if (g.phaseT < 0.8) return g;                        // a key still held from the heist does not skip the results
    if (input.enter) startHeist(g);
    else if (input.reaudition) { g.brain = makeBrain(g.brain.seed + 1); g.run = 0; g.heat = 1; startAudition(g); }
  }
  return g;
}

// A saved crew that fails to load (edited or corrupt storage) is dropped, never fatal.
function continueSaved(g) {
  try { g.brain = loadBrain(g.saved); }
  catch { g.saved = null; g.events.push({ type: 'saveError' }); return; }
  startHeist(g);
}

// ── audition ──────────────────────────────────────────────────────────────
export function startAudition(g) {
  const { garage } = g.city.pois;
  g.route = randomRoute(g.city, g.r, garage, 5400, (m) => m.i === g.city.pois.bank.i && m.j === g.city.pois.bank.j);
  const a = g.route[0], b = g.route[1];
  g.player = makeCar(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), { color: '#ffffff' });
  g.tracker = makeTracker(g.route);
  g.cops = [0, 1].map(() => makeCop(g.city, { i: 1 + g.r.int(5), j: g.r.int(6) }, g.r));
  g.phase = 'audition'; g.phaseT = 0;
  g.demoStats = { frames: 0, speedSum: 0, top: 0, throttleOn: 0, brakeTaps: 0, steerFlips: 0, lastSteer: 0, lastBrake: false, copMin: Infinity };
  g.events.push({ type: 'phase', phase: 'audition' });
}

function stepAudition(g, input) {
  g.phaseT += DT;
  const car = g.player, k = keys(input);
  g.tracker.update(car.x, car.y);
  if (g.frame % SAMPLE_EVERY === 0) {
    addSample(g.brain, features(car, g.city, g.tracker, g.cops), k.steer, k.throttle, 'demo');
    const s = g.demoStats;
    s.frames++; s.speedSum += car.v; s.top = Math.max(s.top, car.v);
    if (k.throttle > 0) s.throttleOn++;
    if (k.throttle < 0 && !s.lastBrake) s.brakeTaps++;
    s.lastBrake = k.throttle < 0;
    if (k.steer !== 0 && k.steer !== s.lastSteer) s.steerFlips++;
    s.lastSteer = k.steer;
    for (const p of g.cops) s.copMin = Math.min(s.copMin, Math.hypot(p.x - car.x, p.y - car.y));
  }
  car.steer = k.steer; car.throttle = k.throttle;
  stepCar(car, g.city, DT);
  for (const p of g.cops) stepCop(p, g.city, [], DT, g.r, false);
  if (g.phaseT >= AUDITION_SECONDS || g.tracker.done) startTraining(g);
  return g;
}

// ── training ──────────────────────────────────────────────────────────────
function startTraining(g) {
  g.auditionT = g.phaseT;
  g.phase = 'training'; g.phaseT = 0; g.mirror = null;
  g.habits = habits(g.demoStats, g.player);
  g.trainLog = { curve: [], epochsDone: 0, target: 60, ms: 0 };
  g.events.push({ type: 'phase', phase: 'training' });
}

function stepTraining(g) {
  g.phaseT += DT;
  const L = g.trainLog;
  if (L.epochsDone < L.target) {                       // 3 epochs per frame so the curve is drawn as it learns
    const res = train(g.brain, { epochs: 3, budgetMs: 10, now: g.now });
    L.curve.push(...res.curve); L.epochsDone += res.curve.length; L.ms += res.ms;
  } else if (!g.mirror) {
    g.mirror = mirrorCheck(g); g.mirror.at = g.phaseT;
    g.events.push({ type: 'mirror', match: g.mirror.match });
  } else if (g.phaseT - g.mirror.at > MIRROR_HOLD) startHeist(g);
  return g;
}

// Mirror check: the freshly trained clone drives your audition route for as long as you did (no police),
// and its numbers are put next to yours. This is the net's own driving, not a description of your lap.
export function mirrorCheck(g) {
  const h = g.habits, T = Math.max(1, Math.min(AUDITION_SECONDS, g.auditionT || AUDITION_SECONDS));
  const c = driveRoute(g.city, g.route, (car, tr, cops, f) => act(g.brain, f), { maxT: T, stuckT: T + 1 });
  const you = { avgSpeed: h.avgSpeed, topSpeed: h.topSpeed, covered: Math.round(100 * g.tracker.progress()), wallFrames: h.wallHits };
  const clone = { avgSpeed: Math.round(c.meanSpeed), topSpeed: Math.round(c.topSpeed), covered: Math.round(100 * c.progress), wallFrames: c.bumps };
  return { you, clone, match: styleMatch(you, clone), seconds: +T.toFixed(1) };
}

// Style match shown after training: mean of three ratios, each 1 - |a - b| / max(a, b):
// average speed, top speed and share of the route covered in the same seconds.
export function styleMatch(you, clone) {
  const near = (a, b) => 1 - Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1);
  return Math.round(100 * (near(you.avgSpeed, clone.avgSpeed) + near(you.topSpeed, clone.topSpeed) + near(you.covered, clone.covered)) / 3);
}

export function habits(s, car) {
  const n = Math.max(1, s.frames), secs = n / 20;
  return {
    avgSpeed: Math.round(s.speedSum / n), topSpeed: Math.round(s.top),
    throttlePct: Math.round((100 * s.throttleOn) / n), brakeTapsPerMin: Math.round((s.brakeTaps / secs) * 60),
    steerChangesPerSec: +(s.steerFlips / secs).toFixed(1), wallHits: car.bumps, frames: s.frames,
    copMin: Number.isFinite(s.copMin) ? Math.round(s.copMin) : null,
  };
}

// ── heist ─────────────────────────────────────────────────────────────────
export function startHeist(g) {
  g.run++;
  g.heat = Math.min(6, g.run);
  const { bank, safehouses } = g.city.pois;
  g.crew = safehouses.map((sh, k) => {
    const lead = randomRoute(g.city, g.r, bank, 1200 + 240 * k);
    const last = lead[lead.length - 1];
    const tail = g.city.route({ i: last.i, j: last.j }, sh) || [];
    const path = [...lead, ...tail.slice(1)];
    const a = path[0], b = path[1];
    const car = makeCar(a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), { color: CREW_COLORS[k], id: k + 1, delay: k * 0.7 });
    Object.assign(car, { path, tracker: makeTracker(path), safehouse: sh, busted: false, safe: false, stuckT: 0, unstick: 0, unsticks: 0, driver: 'ai', idle: 0, contact: 0 });
    return car;
  });
  const n = 2 + g.heat;
  g.cops = [];
  for (let i = 0; i < n; i++) {
    const node = { i: g.r.int(6), j: g.r.int(6) };
    if (Math.abs(node.i - bank.i) + Math.abs(node.j - bank.j) < 3) { i--; continue; }
    g.cops.push(makeCop(g.city, node, g.r));
  }
  g.focus = 0; g.phase = 'heist'; g.phaseT = 0; g.cash = 0; g.corrections = 0; g.dirty = 0;
  g.events.push({ type: 'phase', phase: 'heist' });
}

function stepHeist(g, input) {
  g.phaseT += DT;
  if (input.focus != null && g.crew[input.focus]) g.focus = input.focus;
  const k = keys(input), touching = k.steer !== 0 || k.throttle !== 0;
  const focused = g.crew[g.focus];
  for (const c of g.crew) {
    if (c.busted || c.safe) continue;
    if (g.phaseT < c.delay) continue;
    c.tracker.update(c.x, c.y);
    if (Math.abs(c.tracker.lateral) > 110) replan(g, c);
    const f = features(c, g.city, c.tracker, g.cops);
    if (c === focused && touching) {
      if (c.driver !== 'you') g.events.push({ type: 'takeover', id: c.id });
      c.driver = 'you'; c.idle = 0;
      c.steer = k.steer; c.throttle = k.throttle;
      if (g.frame % SAMPLE_EVERY === 0) { addSample(g.brain, f, k.steer, k.throttle, 'fix'); g.corrections++; g.dirty++; }
    } else if (c.driver === 'you') {
      c.idle += DT; c.steer = 0; c.throttle = 0;
      if (c.idle > HANDBACK_SECONDS) { c.driver = 'ai'; retrain(g); }   // corrections made while a job runs wait for the next one
    } else if (c.unstick > 0) {
      c.unstick -= DT; c.steer = 0.6; c.throttle = -1;     // safety reflex: back out of a wall (counted, shown)
    } else {
      const a = act(g.brain, f);
      c.steer = a.steer; c.throttle = a.throttle;
    }
    stepCar(c, g.city, DT);
    c.stuckT = Math.abs(c.v) < 12 && c.driver === 'ai' ? c.stuckT + DT : 0;
    if (c.stuckT > 1.6) { c.unstick = 0.7; c.unsticks++; c.stuckT = 0; }
    if (c.tracker.done) {
      c.safe = true; c.v = 0;
      const bonus = Math.round(BAG * (1 + 0.25 * (g.heat - 1)) * Math.max(0.5, 1 - g.phaseT / (HEIST_SECONDS * 2)));
      c.payout = bonus; g.cash += bonus;
      g.events.push({ type: 'safe', id: c.id, cash: bonus });
    }
  }
  stepRetrain(g);
  if (!g.job && g.dirty && !g.crew.some((c) => c.driver === 'you')) retrain(g);
  for (const p of g.cops) stepCop(p, g.city, g.crew.filter((c) => g.phaseT >= c.delay), DT, g.r, g.phaseT > 2.5, copSpeed(g.heat));
  for (const c of checkBusts(g.crew, g.cops, DT)) g.events.push({ type: 'busted', id: c.id });
  for (const c of g.crew) if ((c.busted || c.safe) && c.doneAt == null) c.doneAt = g.phaseT;
  const fc = g.crew[g.focus];                           // a finished clone hands the camera to the next one after 1.2 s
  if (fc && fc.doneAt != null && g.phaseT - fc.doneAt > 1.2) {
    const j = g.crew.findIndex((x) => !x.busted && !x.safe);
    if (j >= 0) g.focus = j;
  }
  const live = g.crew.filter((c) => !c.busted && !c.safe);
  if (!live.length || g.phaseT >= HEIST_SECONDS) endHeist(g);
  return g;
}

export const copSpeed = (heat) => 165 + 18 * (heat - 1);

function replan(g, c) {
  const from = nearestNode(c.x, c.y), tail = g.city.route(from, c.safehouse);
  if (!tail) return;
  c.path = [{ x: c.x, y: c.y }, ...tail];
  c.tracker = makeTracker(c.path);
}

// A hand-back starts a retrain job that runs in ~5 ms slices over the next frames, so the game never stalls.
export function retrain(g) {
  if (!g.dirty || g.job) return null;
  g.job = startJob(g.brain, { epochs: RETRAIN_PASSES });
  g.job.added = g.dirty; g.job.frames = 0;
  g.dirty = 0;
  return g.job;
}

function stepRetrain(g, budgetMs = SLICE_MS) {
  const job = g.job;
  if (!job) return;
  job.frames++;
  if (!trainSlice(g.brain, job, { budgetMs, now: g.now })) return;
  g.lastRetrain = { ...finishTraining(g.brain, job), added: job.added, frames: job.frames, at: g.t };
  g.job = null;
  g.events.push({ type: 'retrain', ...g.lastRetrain });
}

function endHeist(g) {
  if (g.dirty && !g.job) retrain(g);                     // keeps running in slices on the results screen
  g.best = Math.max(g.best, g.cash);
  g.result = {
    cash: g.cash, delivered: g.crew.filter((c) => c.safe).length, busted: g.crew.filter((c) => c.busted).length,
    crashes: g.crew.reduce((s, c) => s + c.hardHits, 0), unsticks: g.crew.reduce((s, c) => s + c.unsticks, 0),
    corrections: g.corrections, generation: g.brain.generation, heat: g.heat, run: g.run, time: +g.phaseT.toFixed(1),
  };
  g.phase = 'results'; g.phaseT = 0;
  g.events.push({ type: 'phase', phase: 'results', result: g.result });
}

function keys(input) {
  return {
    steer: (input.right ? 1 : 0) - (input.left ? 1 : 0),
    throttle: (input.up ? 1 : 0) - (input.down ? 1 : 0),
  };
}
