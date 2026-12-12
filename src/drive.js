// Headless driving loop shared by the tests and the experiment: one car, one route, one pilot, fixed 60 Hz.
import { makeCar, stepCar } from './car.js';
import { makeTracker, features } from './sensors.js';

export const DT = 1 / 60;
export const SAMPLE_EVERY = 3;                         // 20 Hz recording, same as the game

export function startPose(path) {
  const a = path[0], b = path[1] || path[0];
  return { x: a.x, y: a.y, angle: Math.atan2(b.y - a.y, b.x - a.x) };
}

export function driveRoute(city, path, pilot, { maxT = 60, record = null, cops = [], stuckT = 3 } = {}) {
  const p = startPose(path), car = makeCar(p.x, p.y, p.angle), tr = makeTracker(path);
  let t = 0, frame = 0, stuck = 0, steerFlips = 0, lastSteer = 0, speedSum = 0, top = 0;
  while (t < maxT && !tr.done) {
    tr.update(car.x, car.y);
    const f = features(car, city, tr, cops);
    const a = pilot(car, tr, cops, f);
    car.steer = a.steer; car.throttle = a.throttle;
    if (record && frame % SAMPLE_EVERY === 0) record.push({ f, steer: a.steer, throttle: a.throttle });
    if (Math.sign(a.steer) !== Math.sign(lastSteer) && Math.abs(a.steer) > 0.3) steerFlips++;
    lastSteer = a.steer;
    stepCar(car, city, DT);
    speedSum += Math.abs(car.v); top = Math.max(top, car.v);
    stuck = Math.abs(car.v) < 15 ? stuck + DT : 0;
    if (stuck > stuckT) break;
    t += DT; frame++;
  }
  tr.update(car.x, car.y);
  return {
    done: tr.done, time: t, progress: tr.progress(), bumps: car.bumps, hardHits: car.hardHits,
    meanSpeed: speedSum / Math.max(1, frame), topSpeed: top, flipsPerSec: steerFlips / Math.max(t, 1e-6), stuck: stuck > stuckT,
  };
}
