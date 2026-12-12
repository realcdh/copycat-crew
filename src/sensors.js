// What a driver "sees": 7 distance rays, its speed, where the route goes next (near and far), and the
// nearest police car. The same 16 numbers feed the scripted bots' logs and the clone network, so imitation is apples to apples.
import { CAR, wrap } from './car.js';

export const RAY_ANGLES = [-1.57, -0.87, -0.44, 0, 0.44, 0.87, 1.57];
export const RAY_LEN = 220;
export const N_FEATURES = 16;
export const FEATURE_NAMES = [
  'ray-90', 'ray-50', 'ray-25', 'ray0', 'ray+25', 'ray+50', 'ray+90',
  'speed', 'routeSin', 'routeCos', 'lateral', 'copNear', 'copSin', 'copCos', 'bendSin', 'bendCos',
];

// Route tracker over a polyline of {x,y}. Progress only moves forward, so a car cannot "skip" a loop.
export function makeTracker(path, lookahead = 90) {
  const seglen = [], cum = [0];
  for (let i = 0; i < path.length - 1; i++) {
    seglen.push(Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y));
    cum.push(cum[i] + seglen[i]);
  }
  const total = cum[cum.length - 1];
  const tr = { path, idx: 0, s: 0, total, lookahead, lateral: 0, done: false };
  tr.update = (x, y) => {
    let best = { d: Infinity };
    for (let i = tr.idx; i < Math.min(path.length - 1, tr.idx + 3); i++) {
      const a = path[i], b = path[i + 1], L = seglen[i] || 1;
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      const t = Math.max(0, Math.min(L, (x - a.x) * ux + (y - a.y) * uy));
      const px = a.x + ux * t, py = a.y + uy * t, d = Math.hypot(x - px, y - py);
      if (d < best.d) best = { d, i, t, lat: (x - a.x) * -uy + (y - a.y) * ux };
    }
    if (best.i !== undefined) {
      const s = cum[best.i] + best.t;
      if (s >= tr.s - 5) { tr.idx = best.i; tr.s = Math.max(tr.s, s); }
      tr.lateral = best.lat;
    }
    const end = path[path.length - 1];
    if (tr.s > total - 40 && Math.hypot(x - end.x, y - end.y) < 34) tr.done = true;
    return tr;
  };
  tr.pointAt = (s) => {
    s = Math.min(total, Math.max(0, s));
    let i = 0;
    while (i < seglen.length - 1 && cum[i + 1] < s) i++;
    const a = path[i], b = path[i + 1] || a, L = seglen[i] || 1, t = (s - cum[i]) / L;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  tr.target = () => tr.pointAt(tr.s + lookahead);
  tr.progress = () => (total ? tr.s / total : 1);
  return tr;
}

export function castRay(city, x, y, ang, maxLen = RAY_LEN, step = 6) {
  const c = Math.cos(ang), s = Math.sin(ang);
  for (let d = step; d <= maxLen; d += step) if (city.solidAt(x + c * d, y + s * d)) return d;
  return maxLen;
}

export function features(car, city, tracker, cops = []) {
  const f = new Float32Array(N_FEATURES);
  for (let k = 0; k < RAY_ANGLES.length; k++) f[k] = castRay(city, car.x, car.y, car.angle + RAY_ANGLES[k]) / RAY_LEN;
  f[7] = car.v / CAR.vmax;
  const tgt = tracker.target();
  const err = wrap(Math.atan2(tgt.y - car.y, tgt.x - car.x) - car.angle);
  f[8] = Math.sin(err);
  f[9] = Math.cos(err);
  f[10] = Math.max(-1, Math.min(1, tracker.lateral / 40));
  let best = null, bd = Infinity;
  for (const p of cops) {
    const d = Math.hypot(p.x - car.x, p.y - car.y);
    if (d < bd) { bd = d; best = p; }
  }
  if (best && bd < 320) {
    const b = wrap(Math.atan2(best.y - car.y, best.x - car.x) - car.angle);
    f[11] = 1 - bd / 320; f[12] = Math.sin(b); f[13] = Math.cos(b);
  }
  const far = tracker.pointAt(tracker.s + 170);
  const bend = wrap(Math.atan2(far.y - car.y, far.x - car.x) - car.angle);
  f[14] = Math.sin(bend); f[15] = Math.cos(bend);
  return f;
}
