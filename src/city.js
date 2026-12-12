// Procedural coastal city: a 6×6 street grid with some blocks merged, an ocean boulevard on the west edge,
// and a graph of intersections for routing. Pure data — no DOM — so Node tests and the browser share it.
import { rng } from './rng.js';

export const TILE = 40;
export const N_ROADS = 6;
export const SIZE = 38;                       // tiles per side
export const T = { ROAD: 0, BUILDING: 1, PARK: 2, WATER: 3, BEACH: 4, LOT: 5 };
const road0 = (k) => 3 + 6 * k;               // first tile of road k (each road is 2 tiles wide)
export const roadCenter = (k) => (road0(k) + 1) * TILE;   // world coord of the centre line of road k

export function makeCity(seed, { removeFrac = 0.14 } = {}) {
  const r = rng(seed);
  const grid = new Uint8Array(SIZE * SIZE).fill(T.BUILDING);
  const at = (x, y) => y * SIZE + x;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < 3; x++) grid[at(x, y)] = x < 2 ? T.WATER : T.BEACH;
  }
  for (let k = 0; k < N_ROADS; k++) {
    for (let i = 0; i < SIZE; i++) {
      for (const d of [0, 1]) {
        if (i >= 3 && i <= road0(N_ROADS - 1) + 1) {
          grid[at(road0(k) + d, i)] = T.ROAD;
          grid[at(i, road0(k) + d)] = T.ROAD;
        }
      }
    }
  }
  // Segments: h[i][j] joins intersection (i,j)-(i+1,j); v[i][j] joins (i,j)-(i,j+1).
  const seg = [];
  for (let j = 0; j < N_ROADS; j++) for (let i = 0; i < N_ROADS - 1; i++) seg.push({ dir: 'h', i, j });
  for (let i = 0; i < N_ROADS; i++) for (let j = 0; j < N_ROADS - 1; j++) seg.push({ dir: 'v', i, j });
  const open = new Set(seg.map(key));
  const target = Math.round(seg.length * removeFrac);
  let removed = 0, tries = 0;
  while (removed < target && tries++ < 500) {
    const s = r.pick(seg);
    if (!open.has(key(s)) || s.i === 0 && s.dir === 'v') continue;      // keep the ocean boulevard whole
    open.delete(key(s));
    if (connected(open) && minDegree(open) >= 2) { removed++; fillSegment(grid, s, at); } else open.add(key(s));
  }
  // Decorate solid blocks: parks and parking lots between buildings (render only; all are solid).
  const blocks = [];
  for (let bj = 0; bj <= N_ROADS - 2; bj++) {
    for (let bi = 0; bi <= N_ROADS - 2; bi++) {
      const x0 = road0(bi) + 2, y0 = road0(bj) + 2, kind = r() < 0.16 ? T.PARK : r() < 0.12 ? T.LOT : T.BUILDING;
      for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 4; x++) if (grid[at(x, y)] === T.BUILDING) grid[at(x, y)] = kind;
      blocks.push({ x0, y0, kind, h: 1 + r.int(4), hue: r.pick([300, 320, 190, 170, 280, 30]) });
    }
  }
  const nodes = [];
  for (let j = 0; j < N_ROADS; j++) for (let i = 0; i < N_ROADS; i++) nodes.push({ i, j, x: roadCenter(i), y: roadCenter(j) });
  const city = { seed, grid, blocks, nodes, open, size: SIZE, tile: TILE };
  city.solidAt = (wx, wy) => solidAt(grid, wx, wy);
  city.route = (a, b) => route(open, a, b);
  city.nodeXY = (n) => ({ x: roadCenter(n.i), y: roadCenter(n.j) });
  city.pois = placePois(r, open);
  return city;
}

const key = (s) => `${s.dir}${s.i},${s.j}`;
const edgeKey = (a, b) => {
  if (a.j === b.j) return key({ dir: 'h', i: Math.min(a.i, b.i), j: a.j });
  return key({ dir: 'v', i: a.i, j: Math.min(a.j, b.j) });
};

export function neighbours(open, n) {
  const out = [];
  for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const m = { i: n.i + di, j: n.j + dj };
    if (m.i < 0 || m.j < 0 || m.i >= N_ROADS || m.j >= N_ROADS) continue;
    if (open.has(edgeKey(n, m))) out.push(m);
  }
  return out;
}

function connected(open) {
  const seen = new Set(['0,0']), q = [{ i: 0, j: 0 }];
  while (q.length) for (const m of neighbours(open, q.pop())) if (!seen.has(`${m.i},${m.j}`)) { seen.add(`${m.i},${m.j}`); q.push(m); }
  return seen.size === N_ROADS * N_ROADS;
}

function minDegree(open) {
  let d = 9;
  for (let j = 0; j < N_ROADS; j++) for (let i = 0; i < N_ROADS; i++) d = Math.min(d, neighbours(open, { i, j }).length);
  return d;
}

function fillSegment(grid, s, at) {
  const a = road0(s.i), b = road0(s.j);
  if (s.dir === 'h') { for (let x = a + 2; x < road0(s.i + 1); x++) for (const d of [0, 1]) grid[at(x, b + d)] = T.BUILDING; }
  else { for (let y = b + 2; y < road0(s.j + 1); y++) for (const d of [0, 1]) grid[at(a + d, y)] = T.BUILDING; }
}

export function solidAt(grid, wx, wy) {
  const x = Math.floor(wx / TILE), y = Math.floor(wy / TILE);
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return true;
  return grid[y * SIZE + x] !== T.ROAD;
}

// Breadth-first shortest path over intersections (all edges are the same length) → world-space polyline.
export function route(open, a, b) {
  const k = (n) => `${n.i},${n.j}`, prev = new Map([[k(a), null]]), q = [a];
  while (q.length) {
    const n = q.shift();
    if (n.i === b.i && n.j === b.j) break;
    for (const m of neighbours(open, n)) if (!prev.has(k(m))) { prev.set(k(m), n); q.push(m); }
  }
  if (!prev.has(k(b))) return null;
  const path = [];
  for (let n = b; n; n = prev.get(k(n))) path.unshift({ i: n.i, j: n.j, x: roadCenter(n.i), y: roadCenter(n.j) });
  return path;
}

function placePois(r, open) {
  const garage = { i: 0, j: r.int(N_ROADS) };                // on the ocean boulevard
  const bank = { i: 2 + r.int(2), j: 2 + r.int(2) };          // downtown
  const corners = [{ i: 5, j: 0 }, { i: 5, j: 5 }, { i: 1, j: 5 }, { i: 1, j: 0 }];
  const safehouses = corners.map((c) => ({ i: c.i, j: c.j }));
  return { garage, bank, safehouses };
}

// A drivable random route: a walk over intersections that never turns straight back on itself,
// at least `minLen` px long. Used for the audition lap, the clones' escape routes and the test bench.
export function randomRoute(city, r, start, minLen = 2400, avoid = null) {
  const path = [{ i: start.i, j: start.j, x: roadCenter(start.i), y: roadCenter(start.j) }];
  let prev = null, cur = start, len = 0, guard = 0;
  while (len < minLen && guard++ < 400) {
    let opts = neighbours(city.open, cur).filter((m) => !prev || m.i !== prev.i || m.j !== prev.j);
    if (avoid) { const keep = opts.filter((m) => !avoid(m)); if (keep.length) opts = keep; }
    if (!opts.length) opts = neighbours(city.open, cur);
    const m = r.pick(opts);
    path.push({ i: m.i, j: m.j, x: roadCenter(m.i), y: roadCenter(m.j) });
    len += 6 * TILE;
    prev = cur; cur = m;
  }
  return path;
}
