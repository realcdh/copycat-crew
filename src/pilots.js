// Scripted drivers. They are NOT people: the experiment uses three of them as stand-in "players" with
// different habits (keyboard-style on/off inputs), and one analog waypoint follower as the baseline.
import { wrap } from './car.js';

export const PERSONAS = {
  careful: { name: 'Careful', cruise: 150, corner: 70, look: 70, far: 170, dead: 0.10, jitter: 0.0, dodge: 0.2 },
  hothead: { name: 'Hothead', cruise: 265, corner: 125, look: 95, far: 120, dead: 0.16, jitter: 0.04, dodge: 0.9 },
  sloppy: { name: 'Sloppy', cruise: 205, corner: 100, look: 60, far: 150, dead: 0.05, jitter: 0.03, dodge: 0.5 },
};

// Keyboard-like persona: every output is -1, 0 or +1, like arrow keys.
export function personaPilot(p, r) {
  let hold = 0, last = 0;
  return (car, tracker, cops = []) => {
    const tgt = tracker.pointAt(tracker.s + p.look), far = tracker.pointAt(tracker.s + p.far);
    let err = wrap(Math.atan2(tgt.y - car.y, tgt.x - car.x) - car.angle);
    const bend = Math.abs(wrap(Math.atan2(far.y - car.y, far.x - car.x) - car.angle));
    const cop = nearest(car, cops);
    if (cop && cop.d < 130) {                         // swerve away from a cop that is ahead
      const b = wrap(Math.atan2(cop.y - car.y, cop.x - car.x) - car.angle);
      if (Math.abs(b) < 1.0) err -= Math.sign(b) * p.dodge * 0.35;
    }
    if (r && r() < p.jitter) hold = (r() < 0.5 ? -1 : 1) * 6;
    let steer = err > p.dead ? 1 : err < -p.dead ? -1 : 0;
    if (hold) { steer = Math.sign(hold); hold -= Math.sign(hold); }
    if (steer !== 0 && Math.abs(err) < p.dead * 1.6 && last === steer && car.v > 120) steer = 0;   // tap, don't hold
    last = steer;
    const want = bend > 0.6 ? p.corner : p.cruise;
    const throttle = car.v < want - 10 ? 1 : car.v > want + 25 ? -1 : 0;
    return { steer, throttle };
  };
}

// Baseline: analog pure-pursuit waypoint follower with corner slow-down, hand-tuned.
export function followerPilot({ cruise = 210, corner = 110, look = 80, far = 160 } = {}) {
  return (car, tracker) => {
    const tgt = tracker.pointAt(tracker.s + look), farP = tracker.pointAt(tracker.s + far);
    const err = wrap(Math.atan2(tgt.y - car.y, tgt.x - car.x) - car.angle);
    const bend = Math.abs(wrap(Math.atan2(farP.y - car.y, farP.x - car.x) - car.angle));
    const want = bend > 0.6 ? corner : cruise;
    return { steer: Math.max(-1, Math.min(1, err * 2.2)), throttle: Math.max(-1, Math.min(1, (want - car.v) / 60)) };
  };
}

export function nearest(car, cops) {
  let best = null;
  for (const c of cops) {
    const d = Math.hypot(c.x - car.x, c.y - car.y);
    if (!best || d < best.d) best = { x: c.x, y: c.y, d };
  }
  return best;
}
