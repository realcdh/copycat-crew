// The clone brain: behaviour cloning from the player's own frames, plus DAgger-style corrections —
// when the player grabs the wheel of a clone, those frames (the clone's states, the player's actions)
// are appended and the same network is retrained in a few hundred milliseconds.
import { makeMLP, forward, trainBatch, paramCount, toJSON, fromJSON } from './mlp.js';
import { N_FEATURES } from './sensors.js';
import { rng } from './rng.js';

export const ARCH = [N_FEATURES, 24, 24, 2];
const OUT_WEIGHTS = [1.0, 0.6];                       // steer, throttle

export function makeBrain(seed = 7, { mirror = true } = {}) {
  return { net: makeMLP(ARCH, seed), data: [], losses: [], generation: 0, seed, mirror };
}

// Left/right mirror of one frame: rays swap sides, every signed sideways quantity flips, and so does the steer.
// A 30-second lap may hold three left turns and no right turn; the mirror copy teaches both.
export function mirrorFeatures(x) {
  const m = x.slice();
  for (let k = 0; k < 7; k++) m[k] = x[6 - k];
  m[8] = -x[8]; m[10] = -x[10]; m[12] = -x[12]; m[14] = -x[14];
  return m;
}

const CAP = 8000;
export const REPLACE_RADIUS = 0.35;
export function addSample(brain, f, steer, throttle, source = 'demo') {
  const x = Array.from(f);
  push(brain, x, [steer, throttle], source);
  if (brain.mirror) push(brain, mirrorFeatures(x), [-steer, throttle], source + '-mirror');
  while (brain.data.length > CAP) {                   // keep the newest corrections, drop the oldest demo frames
    const i = brain.data.findIndex((d) => d.source.startsWith('demo'));
    brain.data.splice(i >= 0 ? i : 0, 1);
  }
}

// A correction overwrites the old habit it contradicts: the nearest old demo frame (in feature space,
// within REPLACE_RADIUS) is dropped, so "brake here" is not averaged with "floor it here" into a crawl.
function push(brain, x, y, source) {
  if (source.startsWith('fix')) {
    const rr = brain.replaceRadius ?? REPLACE_RADIUS;
    let best = -1, bd = rr * rr;
    for (let i = 0; i < brain.data.length; i++) {
      const d = brain.data[i];
      if (!d.source.startsWith('demo')) continue;
      let s = 0;
      for (let k = 0; k < x.length && s < bd; k++) { const e = d.x[k] - x[k]; s += e * e; }
      if (s < bd) { bd = s; best = i; }
    }
    if (best >= 0) { brain.data.splice(best, 1); brain.replaced = (brain.replaced || 0) + 1; }
  }
  brain.data.push({ x, y, source });
}

// Train for a fixed number of epochs (or a time budget in ms, whichever ends first).
// Returns the per-epoch loss curve so the game can draw it while it trains.
export function train(brain, { epochs = 40, batch = 32, lr = 0.008, budgetMs = 900, now = defaultNow } = {}) {
  const job = startTraining(brain, { epochs, batch, lr });
  trainSlice(brain, job, { budgetMs, now });
  return finishTraining(brain, job);
}

// Resumable training, so the game can spread a retrain over several frames instead of stalling one.
// Corrections count 3× — they are the player's explicit "no, like this" on states the clone itself reached.
export function startTraining(brain, { epochs = 40, batch = 32, lr = 0.008 } = {}) {
  const data = brain.data.slice(), idx = [];         // a snapshot: frames added while a job runs wait for the next job
  data.forEach((d, i) => { idx.push(i); if (d.source.startsWith('fix')) idx.push(i, i); });
  return { r: rng(brain.seed * 31 + brain.generation + 1), data, idx, epochs, batch, lr, epoch: 0, pos: 0, sum: 0, nb: 0, curve: [], ms: 0, done: !idx.length };
}

// Runs batches until the time budget is spent (checked after every batch) or the job is done.
export function trainSlice(brain, job, { budgetMs = 900, now = defaultNow } = {}) {
  const t0 = now(), { idx, batch, data } = job;
  while (!job.done) {
    if (job.pos === 0) for (let i = idx.length - 1; i > 0; i--) { const j = job.r.int(i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const part = idx.slice(job.pos, job.pos + batch);
    job.sum += trainBatch(brain.net, part.map((i) => data[i].x), part.map((i) => data[i].y), { lr: job.lr, weights: OUT_WEIGHTS });
    job.nb++; job.pos += batch;
    if (job.pos >= idx.length) {
      job.curve.push(job.sum / job.nb); job.sum = 0; job.nb = 0; job.pos = 0;
      if (++job.epoch >= job.epochs) job.done = true;
    }
    if (now() - t0 > budgetMs) break;
  }
  job.ms += now() - t0;
  return job.done;
}

export function finishTraining(brain, job) {
  brain.generation++;
  brain.losses.push(...job.curve);
  return { curve: job.curve, ms: job.ms, samples: brain.data.length, passes: job.epoch };
}

// The player's keys are on/off; the net regresses their average, so both outputs are used as analog
// steer and pedal — a 0.27 pedal is the same push as a key held 27 % of the time.
export function act(brain, f) {
  const out = forward(brain.net, f);
  return { steer: out[0], throttle: out[1], raw: out };
}

export function summary(brain) {
  return { params: paramCount(brain.net), samples: brain.data.length, generation: brain.generation };
}

// Saved crews keep their weights and their own frames (mirrors are rebuilt on load), so a later
// correction is still weighed against the original lap instead of against nothing.
const r3 = (v) => Math.round(v * 1000) / 1000;
export function saveBrain(brain) {
  const data = brain.data.filter((d) => !d.source.endsWith('-mirror')).slice(-2400).map((d) => [d.x.map(r3), d.y.map(r3), d.source]);
  return { net: toJSON(brain.net), generation: brain.generation, seed: brain.seed, data };
}
export function loadBrain(obj) {
  const b = makeBrain(obj.seed || 7);
  b.net = fromJSON(obj.net);
  b.generation = obj.generation || 0;
  for (const [x, y, source] of obj.data || []) {
    b.data.push({ x, y, source });
    if (b.mirror) b.data.push({ x: mirrorFeatures(x), y: [-y[0], y[1]], source: source + '-mirror' });
  }
  return b;
}

function defaultNow() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
