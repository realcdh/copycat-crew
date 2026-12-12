// Arcade top-down car: one physics model for the player, the clones, the police and the test bots.
export const CAR = {
  radius: 10,
  vmax: 270,          // px/s
  accel: 330,
  brake: 520,
  reverseMax: -70,
  drag: 0.55,
  turn: 3.1,          // rad/s at full lock and speed ≥ turnSpeed
  turnSpeed: 110,
};

export function makeCar(x, y, angle = 0, opts = {}) {
  return { x, y, angle, v: 0, steer: 0, throttle: 0, bumps: 0, hardHits: 0, odo: 0, ...opts };
}

// Advance one fixed step. Collision is resolved per axis against solid tiles so cars slide along walls.
export function stepCar(car, city, dt, vmax = CAR.vmax) {
  const s = Math.max(-1, Math.min(1, car.steer)), t = Math.max(-1, Math.min(1, car.throttle));
  if (t > 0) car.v += t * CAR.accel * dt;
  else if (t < 0) car.v += t * (car.v > 0 ? CAR.brake : CAR.accel * 0.4) * dt;
  car.v -= car.v * CAR.drag * dt;
  car.v = Math.max(CAR.reverseMax, Math.min(vmax, car.v));
  const grip = Math.max(-1, Math.min(1, car.v / CAR.turnSpeed));
  car.angle += s * CAR.turn * grip * dt;
  const dx = Math.cos(car.angle) * car.v * dt, dy = Math.sin(car.angle) * car.v * dt;
  let hit = false;
  if (!blocked(city, car.x + dx, car.y)) car.x += dx; else hit = true;
  if (!blocked(city, car.x, car.y + dy)) car.y += dy; else hit = true;
  if (hit) {
    if (Math.abs(car.v) > 140) car.hardHits++;
    car.bumps++;
    car.v *= 0.35;
  }
  car.odo += Math.abs(car.v) * dt;
  return hit;
}

function blocked(city, x, y) {
  const r = CAR.radius;
  return city.solidAt(x - r, y - r) || city.solidAt(x + r, y - r) || city.solidAt(x - r, y + r) || city.solidAt(x + r, y + r);
}

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
