// Police: plain scripted pursuers (no learning). Each cop re-plans a street route to its target's nearest
// intersection every second and pure-pursuits along it; inside 140 px it drives straight at the target.
import { makeCar, stepCar, wrap } from './car.js';
import { makeTracker } from './sensors.js';
import { neighbours, roadCenter, N_ROADS } from './city.js';

export const COP = { vmax: 232, bustRadius: 24, bustTime: 0.6, patrolV: 120 };

export function nearestNode(x, y) {
  const clamp = (v) => Math.max(0, Math.min(N_ROADS - 1, v));
  return { i: clamp(Math.round((x / 40 - 4) / 6)), j: clamp(Math.round((y / 40 - 4) / 6)) };
}

export function makeCop(city, node, r) {
  const car = makeCar(roadCenter(node.i), roadCenter(node.j), r() * Math.PI * 2);
  return Object.assign(car, { cop: true, target: null, plan: null, replan: 0, patrolNode: node, light: r() });
}

export function stepCop(cop, city, targets, dt, r, chase = true, vmax = COP.vmax) {
  cop.light += dt;
  cop.replan -= dt;
  const live = targets.filter((t) => !t.busted && !t.safe);
  let tgt = null, bd = Infinity;
  if (chase) for (const t of live) { const d = Math.hypot(t.x - cop.x, t.y - cop.y); if (d < bd) { bd = d; tgt = t; } }
  cop.target = tgt;
  if (tgt && bd < 140) {
    const err = wrap(Math.atan2(tgt.y - cop.y, tgt.x - cop.x) - cop.angle);
    cop.steer = Math.max(-1, Math.min(1, err * 2.5));
    cop.throttle = 1;
  } else {
    if (cop.replan <= 0 || !cop.plan) {
      cop.replan = 1;
      const from = nearestNode(cop.x, cop.y);
      let to;
      if (tgt) to = nearestNode(tgt.x, tgt.y);
      else { const ns = neighbours(city.open, from); to = ns.length ? ns[Math.floor(r() * ns.length)] : from; }
      let path = city.route(from, to) || [{ x: roadCenter(from.i), y: roadCenter(from.j) }];
      path = [{ x: cop.x, y: cop.y }, ...path];
      if (path.length < 2) path.push({ x: tgt ? tgt.x : cop.x + 1, y: tgt ? tgt.y : cop.y });
      cop.plan = makeTracker(path, 70);
    }
    cop.plan.update(cop.x, cop.y);
    const p = cop.plan.target();
    const err = wrap(Math.atan2(p.y - cop.y, p.x - cop.x) - cop.angle);
    const want = tgt ? vmax : COP.patrolV;
    cop.steer = Math.max(-1, Math.min(1, err * 2.2));
    cop.throttle = Math.abs(err) > 0.9 && cop.v > 110 ? -1 : cop.v < want ? 1 : 0;
  }
  const hit = stepCar(cop, city, dt, tgt ? vmax : COP.patrolV + 20);
  if (hit && Math.abs(cop.v) < 20) { cop.replan = 0; cop.plan = null; }
  return cop;
}

// Contact time accumulates while a cop touches a car; past COP.bustTime the car is busted.
export function checkBusts(cars, cops, dt) {
  const events = [];
  for (const c of cars) {
    if (c.busted || c.safe) continue;
    const touching = cops.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < COP.bustRadius);
    c.contact = touching ? (c.contact || 0) + dt : Math.max(0, (c.contact || 0) - dt * 0.5);
    if (c.contact > COP.bustTime) { c.busted = true; c.v = 0; events.push(c); }
  }
  return events;
}
