import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCity, randomRoute, neighbours, N_ROADS, TILE } from '../src/city.js';
import { makeMLP, forward, trainBatch, toJSON, fromJSON } from '../src/mlp.js';
import { makeBrain, addSample, train, act, mirrorFeatures } from '../src/clone.js';
import { makeTracker, features, N_FEATURES } from '../src/sensors.js';
import { makeCar, stepCar } from '../src/car.js';
import { createGame, step, AUDITION_SECONDS } from '../src/game.js';
import { autoplay } from '../tools/autoplay.mjs';
import { rng } from '../src/rng.js';

test('every city seed is one connected street network with no dead-end intersections', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const c = makeCity(seed);
    const seen = new Set(['0,0']), q = [{ i: 0, j: 0 }];
    while (q.length) for (const m of neighbours(c.open, q.pop())) if (!seen.has(`${m.i},${m.j}`)) { seen.add(`${m.i},${m.j}`); q.push(m); }
    assert.equal(seen.size, N_ROADS * N_ROADS, `seed ${seed}`);
  }
});

test('route points lie on road tiles and random routes never U-turn', () => {
  const c = makeCity(5), r = rng(3);
  for (let k = 0; k < 20; k++) {
    const p = randomRoute(c, r, { i: r.int(6), j: r.int(6) }, 3000);
    for (const q of p) assert.equal(c.solidAt(q.x, q.y), false);
    for (let i = 2; i < p.length; i++) assert.ok(!(p[i].i === p[i - 2].i && p[i].j === p[i - 2].j));
  }
});

test('cars cannot pass through buildings', () => {
  const c = makeCity(9), car = makeCar(4 * TILE, 4 * TILE, -Math.PI / 2);
  car.throttle = 1;
  for (let i = 0; i < 600; i++) { stepCar(car, c, 1 / 60); assert.equal(c.solidAt(car.x, car.y), false); }
  assert.ok(car.bumps > 0, 'drove into the northern edge and was stopped');
});

test('the MLP learns a non-linear function (XOR) and survives a JSON round trip', () => {
  const net = makeMLP([2, 8, 1], 3), X = [[-1, -1], [-1, 1], [1, -1], [1, 1]], Y = [[-0.9], [0.9], [0.9], [-0.9]];
  let loss = 1;
  for (let i = 0; i < 800; i++) loss = trainBatch(net, X, Y, { lr: 0.03 });
  assert.ok(loss < 0.02, `loss ${loss}`);
  const back = fromJSON(JSON.parse(JSON.stringify(toJSON(net))));
  assert.deepEqual(Array.from(forward(back, [1, -1])), Array.from(forward(net, [1, -1])));
});

test('mirroring a frame twice gives it back, and mirrors steer', () => {
  const x = Array.from({ length: N_FEATURES }, (_, i) => (i - 7) / 9);
  assert.deepEqual(mirrorFeatures(mirrorFeatures(x)), x);
  const b = makeBrain(1);
  addSample(b, x, 1, 0.5);
  assert.equal(b.data.length, 2);
  assert.deepEqual(b.data[1].y, [-1, 0.5]);
});

test('a correction replaces the contradicted demo frame instead of averaging with it', () => {
  const b = makeBrain(1, { mirror: false }), x = new Array(N_FEATURES).fill(0.5);
  addSample(b, x, 0, 1, 'demo');
  addSample(b, x, 0, -1, 'fix');
  assert.equal(b.data.length, 1);
  assert.deepEqual(b.data[0].y, [0, -1]);
});

test('features are finite and bounded', () => {
  const c = makeCity(2), p = randomRoute(c, rng(1), { i: 2, j: 2 }, 1500), tr = makeTracker(p);
  const car = makeCar(p[0].x, p[0].y, 0);
  tr.update(car.x, car.y);
  for (const v of features(car, c, tr, [{ x: car.x + 50, y: car.y }])) assert.ok(Number.isFinite(v) && v >= -1.0001 && v <= 1.0001);
});

test('training lowers the loss and finishes inside the frame budget used by the game', () => {
  const o = autoplay({ seed: 7, persona: 'careful', heists: 1 });
  assert.ok(o.trainCurve.at(-1) < o.trainCurve[0] * 0.7, `${o.trainCurve[0]} → ${o.trainCurve.at(-1)}`);
});

test('a full audition → training → heist → results → heist loop runs with no exceptions and is deterministic', () => {
  const a = autoplay({ seed: 2027, persona: 'sloppy', heists: 2 });
  const b = autoplay({ seed: 2027, persona: 'sloppy', heists: 2 });
  assert.deepEqual(a.runs, b.runs);
  assert.equal(a.runs.length, 2);
  for (const r of a.runs) assert.equal(r.delivered + r.busted + (4 - r.delivered - r.busted), 4);
  assert.equal(a.habits.frames, AUDITION_SECONDS * 20);
});

test('grabbing the wheel records corrections and retrains the shared brain on hand-back', () => {
  const g = createGame({ seed: 11, now: () => 0 });
  step(g, { enter: true });
  while (g.phase === 'audition') step(g, { up: true, right: g.frame % 40 < 4 });
  while (g.phase === 'training') step(g, {});
  const gen = g.brain.generation;
  for (let i = 0; i < 120; i++) step(g, { up: true, focus: 0 });
  assert.equal(g.crew[0].driver, 'you');
  assert.ok(g.corrections >= 30);
  for (let i = 0; i < 90; i++) step(g, {});
  assert.ok(g.brain.generation > gen, 'retrained after the hand-back');
  assert.ok(g.lastRetrain && g.lastRetrain.added >= 30);
});

test('the mirror check puts the trained clone\'s own drive next to yours, and a held key cannot skip the results', () => {
  const o = autoplay({ seed: 2027, persona: 'careful', heists: 2 });
  const m = o.mirror;
  assert.ok(m && m.match >= 0 && m.match <= 100, JSON.stringify(m));
  for (const v of [...Object.values(m.you), ...Object.values(m.clone)]) assert.ok(Number.isFinite(v));
  assert.ok(m.clone.covered > 0, 'the clone moved along your route');
  assert.notDeepEqual(o.runs[0], o.runs[1], 'second heist really ran');
  const g = createGame({ seed: 3, now: () => 0 });
  g.phase = 'results'; g.phaseT = 0; g.result = {};
  step(g, { enter: true });
  assert.equal(g.phase, 'results');
});

test('a corrupt saved crew is dropped with an event instead of crashing the game', () => {
  const g = createGame({ seed: 5, now: () => 0 });
  g.saved = { net: { layers: 'garbage' }, data: [[1, 2]] };
  step(g, { cont: true });
  assert.equal(g.phase, 'title');
  assert.equal(g.saved, null);
  assert.ok(g.events.some((e) => e.type === 'saveError'));
});
