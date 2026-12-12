// Canvas 2D renderer. Reads game state, never changes it. The static city is painted once to an
// offscreen canvas; each frame draws routes, cars, lights, particles and the HUD on top.
import { TILE, SIZE, T, roadCenter } from './city.js';
import { CREW_COLORS, AUDITION_SECONDS, HEIST_SECONDS } from './game.js';
import { ARCH } from './clone.js';

export const W = 1280, H = 720;
const FONT = 'Geologica, "Avenir Next", "Segoe UI", system-ui, sans-serif';
const MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, monospace';

export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const R = { ctx, canvas, cam: { x: 760, y: 760, z: 1 }, city: null, layer: null, mini: null, particles: [], feed: [], t: 0 };
  R.setCity = (city) => { R.city = city; R.layer = paintCity(city); R.mini = paintMini(city); };
  return R;
}

// ── static city ─────────────────────────────────────────────────────────
function paintCity(city) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE * TILE;
  const g = c.getContext('2d'), rnd = mulberry(city.seed * 13 + 5);
  g.fillStyle = '#0d0a17'; g.fillRect(0, 0, c.width, c.height);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const v = city.grid[y * SIZE + x], px = x * TILE, py = y * TILE;
    if (v === T.WATER) {
      const gr = g.createLinearGradient(0, 0, 2 * TILE, 0);
      gr.addColorStop(0, '#04122b'); gr.addColorStop(1, '#0a2a4f');
      g.fillStyle = gr; g.fillRect(px, py, TILE, TILE);
    } else if (v === T.BEACH) { g.fillStyle = '#3d2f2a'; g.fillRect(px, py, TILE, TILE); }
    else if (v === T.ROAD) { g.fillStyle = '#17131f'; g.fillRect(px, py, TILE, TILE); }
  }
  // sidewalks: a lighter rim on solid tiles next to the road
  g.fillStyle = '#2a2437';
  for (let y = 1; y < SIZE - 1; y++) for (let x = 3; x < SIZE - 1; x++) {
    const v = city.grid[y * SIZE + x];
    if (v === T.ROAD || v === T.WATER || v === T.BEACH) continue;
    const r = (dx, dy) => city.grid[(y + dy) * SIZE + x + dx] === T.ROAD;
    if (r(0, -1)) g.fillRect(x * TILE, y * TILE, TILE, 5);
    if (r(0, 1)) g.fillRect(x * TILE, y * TILE + TILE - 5, TILE, 5);
    if (r(-1, 0)) g.fillRect(x * TILE, y * TILE, 5, TILE);
    if (r(1, 0)) g.fillRect(x * TILE + TILE - 5, y * TILE, 5, TILE);
  }
  // centre lines (dashed) along every open road
  g.strokeStyle = 'rgba(255, 214, 120, 0.35)'; g.lineWidth = 2; g.setLineDash([12, 14]);
  for (const n of city.nodes) {
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const m = { i: n.i + di, j: n.j + dj };
      const key = dj === 0 ? `h${n.i},${n.j}` : `v${n.i},${n.j}`;
      if (m.i > 5 || m.j > 5 || !city.open.has(key)) continue;
      g.beginPath();
      g.moveTo(roadCenter(n.i) + di * 44, roadCenter(n.j) + dj * 44);
      g.lineTo(roadCenter(m.i) - di * 44, roadCenter(m.j) - dj * 44);
      g.stroke();
    }
  }
  g.setLineDash([]);
  // crosswalk stripes at intersections
  g.fillStyle = 'rgba(230, 230, 255, 0.10)';
  for (const n of city.nodes) {
    const cx = roadCenter(n.i), cy = roadCenter(n.j);
    for (let k = -3; k <= 3; k++) { g.fillRect(cx - 40, cy + k * 11 - 2, 6, 5); g.fillRect(cx + 34, cy + k * 11 - 2, 6, 5); }
  }
  // blocks
  for (const b of city.blocks) {
    const x0 = b.x0 * TILE, y0 = b.y0 * TILE, w = 4 * TILE, h = 4 * TILE;
    if (b.kind === T.PARK) { paintPark(g, x0, y0, w, h, rnd); continue; }
    if (b.kind === T.LOT) { paintLot(g, x0, y0, w, h, rnd); continue; }
    paintBuildings(g, x0, y0, w, h, b, rnd);
  }
  // merged road segments became building tiles: give them a plain roof
  for (let y = 3; y < SIZE - 3; y++) for (let x = 3; x < SIZE - 3; x++) {
    if (city.grid[y * SIZE + x] !== T.BUILDING) continue;
    const inBlock = city.blocks.some((b) => x >= b.x0 && x < b.x0 + 4 && y >= b.y0 && y < b.y0 + 4);
    if (!inBlock) { g.fillStyle = '#1c1629'; g.fillRect(x * TILE + 5, y * TILE + 5, TILE - 10, TILE - 10); }
  }
  // the outer ring of the map: a wall of towers along the north, east and south edges
  const ring = [];
  for (let x = 3; x < SIZE; x += 4) { ring.push([x, 0, 4, 3]); ring.push([x, SIZE - 3, 4, 3]); }
  for (let y = 3; y < SIZE - 3; y += 4) ring.push([SIZE - 3, y, 3, 4]);
  for (const [x, y, w, h] of ring) {
    const ww = Math.min(w, SIZE - x), hh = Math.min(h, SIZE - y);
    paintBuildings(g, x * TILE - 2, y * TILE - 2, ww * TILE + 4, hh * TILE + 4, { hue: [300, 190, 280, 30][(x + y) % 4], h: 2 }, rnd);
  }
  // palms along the beach
  for (let y = 1; y < SIZE; y += 2) palm(g, 2 * TILE + 20, y * TILE + 10 + rnd() * 20, 14 + rnd() * 6, rnd);
  return c;
}

function paintBuildings(g, x0, y0, w, h, b, rnd) {
  const split = rnd() < 0.5;
  const parts = split ? [[x0 + 8, y0 + 8, w / 2 - 12, h - 16], [x0 + w / 2 + 4, y0 + 8, w / 2 - 12, h - 16]] : [[x0 + 8, y0 + 8, w - 16, h - 16]];
  for (const [x, y, ww, hh] of parts) {
    const hue = b.hue + (rnd() - 0.5) * 20, lift = 3 + b.h * 3;
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x + lift, y + lift, ww, hh);
    const gr = g.createLinearGradient(x, y, x + ww, y + hh);
    gr.addColorStop(0, `hsl(${hue}, 35%, 16%)`); gr.addColorStop(1, `hsl(${hue + 30}, 40%, 9%)`);
    g.fillStyle = gr; g.fillRect(x, y, ww, hh);
    g.save(); g.shadowColor = `hsl(${hue}, 100%, 60%)`; g.shadowBlur = 14;
    g.strokeStyle = `hsl(${hue}, 100%, 62%)`; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, ww - 2, hh - 2); g.restore();
    for (let k = 0; k < 2 + b.h; k++) {                          // rooftop units
      g.fillStyle = `hsl(${hue}, 15%, ${20 + rnd() * 10}%)`;
      g.fillRect(x + 8 + rnd() * (ww - 26), y + 8 + rnd() * (hh - 26), 8 + rnd() * 10, 6 + rnd() * 8);
    }
    for (let k = 0; k < 6; k++) {                                 // lit windows peeking at the edges
      g.fillStyle = rnd() < 0.5 ? 'rgba(255, 220, 140, 0.55)' : 'rgba(120, 240, 255, 0.45)';
      g.fillRect(x + 4 + rnd() * (ww - 8), y + (rnd() < 0.5 ? 3 : hh - 6), 3, 3);
    }
  }
}

function paintPark(g, x0, y0, w, h, rnd) {
  g.fillStyle = '#0d2219'; g.fillRect(x0 + 6, y0 + 6, w - 12, h - 12);
  g.strokeStyle = 'rgba(80, 255, 170, 0.25)'; g.lineWidth = 2; g.strokeRect(x0 + 7, y0 + 7, w - 14, h - 14);
  g.strokeStyle = 'rgba(200, 180, 140, 0.25)'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(x0 + 10, y0 + h / 2); g.quadraticCurveTo(x0 + w / 2, y0 + h / 2 - 30, x0 + w - 10, y0 + h / 2); g.stroke();
  for (let k = 0; k < 7; k++) palm(g, x0 + 22 + rnd() * (w - 44), y0 + 22 + rnd() * (h - 44), 12 + rnd() * 8, rnd);
}

function paintLot(g, x0, y0, w, h, rnd) {
  g.fillStyle = '#16141d'; g.fillRect(x0 + 6, y0 + 6, w - 12, h - 12);
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
  for (let x = x0 + 16; x < x0 + w - 16; x += 18) { g.beginPath(); g.moveTo(x, y0 + 16); g.lineTo(x, y0 + 50); g.moveTo(x, y0 + h - 50); g.lineTo(x, y0 + h - 16); g.stroke(); }
  const cols = ['#6b2b5e', '#2b4f6b', '#6b5a2b', '#3a3a3a'];
  for (let k = 0; k < 9; k++) {
    if (rnd() < 0.4) continue;
    g.fillStyle = cols[k % 4];
    g.fillRect(x0 + 19 + k * 18 - (k > 7 ? 18 : 0), rnd() < 0.5 ? y0 + 20 : y0 + h - 46, 12, 24);
  }
}

function palm(g, x, y, r, rnd) {
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(x + 5, y + 5, r, r * 0.8, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#1f7a4a'; g.lineWidth = 3;
  const a0 = rnd() * Math.PI;
  for (let k = 0; k < 6; k++) {
    const a = a0 + (k * Math.PI) / 3;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6 - 4, x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke();
  }
  g.fillStyle = '#5a3a1e'; g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill();
}

function paintMini(city) {
  const c = document.createElement('canvas'), s = 5;
  c.width = c.height = SIZE * s;
  const g = c.getContext('2d');
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const v = city.grid[y * SIZE + x];
    g.fillStyle = v === T.ROAD ? '#5a4f75' : v === T.WATER ? '#0b2a4f' : v === T.PARK ? '#12352a' : '#15111f';
    g.fillRect(x * s, y * s, s, s);
  }
  return c;
}

// ── per frame ───────────────────────────────────────────────────────────
export function draw(R, g, dt, paused = false) {
  const ctx = R.ctx;
  R.t += dt;
  if (g.city !== R.city) R.setCity(g.city);
  const sc = R.scale || 1;
  ctx.setTransform(sc, 0, 0, sc, 0, 0);
  ctx.fillStyle = '#05040a'; ctx.fillRect(0, 0, W, H);
  const focus = focusCar(g);
  let tx, ty;
  if (g.phase === 'title') { tx = 760 + Math.cos(R.t * 0.07) * 420; ty = 760 + Math.sin(R.t * 0.09) * 420; }
  else if (focus) { tx = focus.x + Math.cos(focus.angle) * focus.v * 0.35; ty = focus.y + Math.sin(focus.angle) * focus.v * 0.35; }
  else { tx = R.cam.x; ty = R.cam.y; }
  const k = 1 - Math.pow(0.002, dt);
  const z = g.phase === 'title' ? 0.8 : 1.0;
  R.cam.z += (z - R.cam.z) * k;
  const hw = W / 2 / R.cam.z, hh = H / 2 / R.cam.z, span = SIZE * TILE;   // keep the view inside the map
  tx = Math.max(hw, Math.min(span - hw, tx)); ty = Math.max(hh, Math.min(span - hh, ty));
  R.cam.x += (tx - R.cam.x) * k; R.cam.y += (ty - R.cam.y) * k;
  ctx.save();
  ctx.translate(W / 2, H / 2); ctx.scale(R.cam.z, R.cam.z); ctx.translate(-R.cam.x, -R.cam.y);
  drawWorld(R, g, ctx);
  ctx.restore();
  vignette(ctx);
  drawHUD(R, g, ctx, focus);
  R.feed = R.feed.filter((f) => R.t - f.t < 5);
  if (paused) {
    ctx.fillStyle = 'rgba(5,4,12,0.7)'; ctx.fillRect(0, 0, W, H);
    text(ctx, 'PAUSED', W / 2, H / 2 - 10, { size: 56, weight: 800, align: 'center', glow: '#2ef2ff' });
    text(ctx, 'click or press any key', W / 2, H / 2 + 30, { size: 16, align: 'center', color: '#a99fc9', font: MONO });
  }
}

function focusCar(g) {
  if (g.phase === 'audition') return g.player;
  if (g.phase === 'heist' || g.phase === 'results' || g.phase === 'training') {
    if (g.phase === 'training') return g.player;
    return g.crew[g.focus] || g.crew[0];
  }
  return null;
}

function drawWorld(R, g, ctx) {
  ctx.drawImage(R.layer, 0, 0);
  // moving shimmer on the water
  ctx.strokeStyle = 'rgba(120, 200, 255, 0.18)'; ctx.lineWidth = 1.5;
  for (let y = 0; y < SIZE * TILE; y += 26) {
    const o = Math.sin(R.t * 0.8 + y * 0.05) * 14;
    ctx.beginPath(); ctx.moveTo(10 + o, y); ctx.lineTo(40 + o, y + 4); ctx.stroke();
  }
  drawPois(R, g, ctx);
  if (g.phase === 'audition' && g.route) drawRoute(ctx, g.route, '#ffffff', 0.55, 5, R.t, g.tracker.s);
  if (g.phase === 'heist') g.crew.forEach((c, i) => { if (!c.safe && !c.busted) drawRoute(ctx, c.path, CREW_COLORS[i], i === g.focus ? 0.5 : 0.16, i === g.focus ? 4 : 2, R.t, c.tracker.s); });
  for (const p of g.cops || []) drawCar(ctx, p, R.t, { cop: true });
  if (g.phase === 'audition' || g.phase === 'training' || g.phase === 'title') { if (g.player) drawCar(ctx, g.player, R.t, { color: '#ffffff', label: 'YOU' }); }
  if (g.phase === 'heist' || g.phase === 'results') g.crew.forEach((c, i) => drawCar(ctx, c, R.t, { color: c.color, label: c.busted ? 'BUSTED' : c.safe ? 'SAFE' : c.driver === 'you' ? `${i + 1} · YOU` : `${i + 1} · AI`, focus: i === g.focus && g.phase === 'heist', dim: c.busted }));
  drawParticles(R, ctx);
}

function drawPois(R, g, ctx) {
  const p = g.city.pois, pulse = 0.6 + 0.4 * Math.sin(R.t * 4);
  const mark = (n, text, color, glyph) => {
    const x = roadCenter(n.i), y = roadCenter(n.j);
    ctx.save(); ctx.globalAlpha = 0.85; ctx.shadowColor = color; ctx.shadowBlur = 18 * pulse;
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 30, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = color; ctx.font = `700 20px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph, x, y + 1);
    ctx.font = `700 11px ${MONO}`; ctx.fillText(text, x, y - 42); ctx.restore();
  };
  if (g.phase !== 'heist' && g.phase !== 'results') mark(p.garage, 'GARAGE', '#ffffff', '◆');
  mark(p.bank, 'BANK', '#ffd34d', '$');
  if (g.phase === 'heist' || g.phase === 'results') p.safehouses.forEach((s, i) => mark(s, `SAFEHOUSE ${i + 1}`, CREW_COLORS[i], '⌂'));
}

function drawRoute(ctx, path, color, alpha, width, t, s0 = 0) {
  if (!path || path.length < 2) return;
  ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.setLineDash([2, 16]); ctx.lineDashOffset = -t * 60;
  ctx.shadowColor = color; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.moveTo(path[0].x, path[0].y);
  for (const q of path) ctx.lineTo(q.x, q.y);
  ctx.stroke(); ctx.restore();
  const end = path[path.length - 1];
  ctx.save(); ctx.globalAlpha = Math.min(1, alpha * 1.8); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(end.x, end.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}

function drawCar(ctx, c, t, o) {
  ctx.save();
  ctx.translate(c.x, c.y); ctx.rotate(c.angle);
  if (!o.dim && Math.abs(c.v) > 5) {                           // headlight cone
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const gr = ctx.createRadialGradient(14, 0, 2, 70, 0, 80);
    gr.addColorStop(0, o.cop ? 'rgba(200,220,255,0.22)' : 'rgba(255,240,200,0.20)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(10, -6); ctx.lineTo(110, -38); ctx.lineTo(110, 38); ctx.lineTo(10, 6); ctx.fill(); ctx.restore();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(-12, -6, 26, 15);
  const body = o.cop ? '#e9ecf5' : o.dim ? '#3a3540' : o.color;
  if (o.focus) { ctx.shadowColor = o.color; ctx.shadowBlur = 22; }
  ctx.fillStyle = body; roundRect(ctx, -13, -7, 26, 14, 4); ctx.fill();
  ctx.shadowBlur = 0;
  if (o.cop) { ctx.fillStyle = '#10121a'; ctx.fillRect(-13, -7, 8, 14); ctx.fillRect(5, -7, 8, 14); }
  ctx.fillStyle = 'rgba(10, 12, 30, 0.85)'; ctx.fillRect(2, -5, 6, 10); ctx.fillRect(-9, -5, 4, 10);
  ctx.fillStyle = '#fff6d0'; ctx.fillRect(12, -6, 2, 3); ctx.fillRect(12, 3, 2, 3);
  ctx.fillStyle = '#ff3355'; ctx.fillRect(-14, -6, 2, 3); ctx.fillRect(-14, 3, 2, 3);
  if (o.cop) {
    const on = Math.floor((t + c.light) * 6) % 2 === 0;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [y, col] of [[-4, on ? '#ff2244' : '#2266ff'], [4, on ? '#2266ff' : '#ff2244']]) {
      const gr = ctx.createRadialGradient(-2, y, 1, -2, y, 26); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(-2, y, 26, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
  if (o.label) {
    ctx.save(); ctx.font = `700 11px ${MONO}`; ctx.textAlign = 'center';
    const w = ctx.measureText(o.label).width + 10;
    ctx.fillStyle = 'rgba(5,4,12,0.75)'; ctx.fillRect(c.x - w / 2, c.y - 34, w, 16);
    ctx.fillStyle = o.dim ? '#8a8494' : o.color || '#fff'; ctx.fillText(o.label, c.x, c.y - 22);
    if (c.contact > 0.05 && !c.busted && !c.safe) {                     // bust meter
      ctx.fillStyle = '#ff2244'; ctx.fillRect(c.x - 16, c.y - 40, 32 * Math.min(1, c.contact / 0.6), 3);
    }
    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function burst(R, x, y, color, n = 24, speed = 160) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random());
    R.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6 + Math.random() * 0.6, color });
  }
}

function drawParticles(R, ctx) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const p of R.particles) {
    p.x += p.vx / 60; p.y += p.vy / 60; p.vx *= 0.96; p.vy *= 0.96; p.life -= 1 / 60;
    ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color; ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  ctx.restore();
  R.particles = R.particles.filter((p) => p.life > 0);
}

function vignette(ctx) {
  const gr = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
}

// ── HUD ─────────────────────────────────────────────────────────────────
function text(ctx, s, x, y, { size = 16, color = '#fff', align = 'left', weight = 600, font = FONT, glow = null, base = 'alphabetic' } = {}) {
  ctx.save(); ctx.font = `${weight} ${size}px ${font}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base;
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = size * 0.6; }
  ctx.fillText(s, x, y); ctx.restore();
}

function panel(ctx, x, y, w, h, a = 0.72) {
  ctx.save(); ctx.fillStyle = `rgba(8, 6, 18, ${a})`; ctx.strokeStyle = 'rgba(255, 61, 242, 0.35)'; ctx.lineWidth = 1;
  roundRect(ctx, x, y, w, h, 10); ctx.fill(); ctx.stroke(); ctx.restore();
}

function drawHUD(R, g, ctx, focus) {
  if (g.phase === 'title') return drawTitle(R, g, ctx);
  if (g.phase === 'audition') {
    panel(ctx, 20, 18, 470, 92);
    const blink = Math.floor(R.t * 2) % 2 === 0;
    ctx.fillStyle = blink ? '#ff2244' : '#55101c'; ctx.beginPath(); ctx.arc(44, 46, 8, 0, Math.PI * 2); ctx.fill();
    text(ctx, 'AUDITION', 62, 53, { size: 22, weight: 800, glow: '#ff3df2' });
    text(ctx, 'Drive the dotted route. Every move is recorded.', 40, 82, { size: 15, color: '#cfc7e6' });
    text(ctx, `${g.demoStats.frames} frames of you`, 40, 101, { size: 13, color: '#8f86ad', font: MONO });
    const left = Math.max(0, AUDITION_SECONDS - g.phaseT);
    text(ctx, left.toFixed(1), W - 40, 66, { size: 46, weight: 800, align: 'right', font: MONO, glow: '#2ef2ff', color: left < 5 ? '#ff6b8a' : '#fff' });
    text(ctx, 'seconds of driving left', W - 40, 90, { size: 13, align: 'right', color: '#8f86ad' });
    hint(ctx, '←↑→↓ / WASD drive');
    drawMini(R, g, ctx);
    return;
  }
  if (g.phase === 'training') return drawTraining(R, g, ctx);
  if (g.phase === 'heist') return drawHeist(R, g, ctx);
  if (g.phase === 'results') return drawResults(R, g, ctx);
}

function hint(ctx, s) { text(ctx, s, W / 2, H - 18, { size: 13, align: 'center', color: 'rgba(220,210,255,0.55)', font: MONO }); }

function drawTitle(R, g, ctx) {
  ctx.fillStyle = 'rgba(5,4,10,0.45)'; ctx.fillRect(0, 0, W, H);
  const y = 250;
  text(ctx, 'COPYCAT', W / 2, y, { size: 112, weight: 800, align: 'center', glow: '#ff3df2', color: '#ffe9fd' });
  text(ctx, 'CREW', W / 2, y + 96, { size: 112, weight: 800, align: 'center', glow: '#2ef2ff', color: '#e6fdff' });
  text(ctx, 'Drive for 30 seconds. A tiny neural net learns how you drive, in this tab.', W / 2, y + 160, { size: 20, align: 'center', color: '#d8d0f0' });
  text(ctx, 'Then four copies of you run the getaway — with all your bad habits.', W / 2, y + 188, { size: 20, align: 'center', color: '#d8d0f0' });
  const a = 0.55 + 0.45 * Math.sin(R.t * 4);
  text(ctx, 'PRESS ENTER', W / 2, y + 262, { size: 26, weight: 800, align: 'center', color: `rgba(255,225,77,${a})`, font: MONO, glow: '#ffe14d' });
  if (g.saved) text(ctx, `C — continue with your saved crew (generation ${g.saved.generation})`, W / 2, y + 298, { size: 15, align: 'center', color: '#9ff', font: MONO });
  text(ctx, 'drive ←↑→↓/WASD · pick a clone 1–4 · grab its wheel by steering · M mute', W / 2, H - 30, { size: 13, align: 'center', color: '#8f86ad', font: MONO });
}

function drawTraining(R, g, ctx) {
  ctx.fillStyle = 'rgba(5,4,12,0.78)'; ctx.fillRect(0, 0, W, H);
  text(ctx, 'COPYING YOU', 60, 86, { size: 40, weight: 800, glow: '#ff3df2' });
  const L = g.trainLog;
  text(ctx, `${g.habits.frames} frames · ${L.epochsDone}/${L.target} passes · ${L.ms.toFixed(0)} ms on your CPU`, 60, 116, { size: 15, color: '#a99fc9', font: MONO });
  // loss curve
  panel(ctx, 60, 140, 520, 300);
  text(ctx, 'how far the copy is from you (error)', 80, 168, { size: 14, color: '#cfc7e6' });
  const c = L.curve, max = Math.max(...c, 0.01);
  ctx.save(); ctx.strokeStyle = '#2ef2ff'; ctx.lineWidth = 3; ctx.shadowColor = '#2ef2ff'; ctx.shadowBlur = 10; ctx.beginPath();
  c.forEach((v, i) => { const x = 80 + (i / Math.max(1, L.target - 1)) * 480, y = 420 - (v / max) * 230; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.stroke(); ctx.restore();
  if (c.length) text(ctx, c.at(-1).toFixed(3), 560, 190, { size: 22, weight: 800, align: 'right', font: MONO, color: '#2ef2ff' });
  drawNet(R, g, ctx, 640, 140, 580, 300);
  // your lap (from your keys) and, once trained, the mirror check (the clone's own drive on your route)
  const h = g.habits, M = g.mirror;
  panel(ctx, 60, 462, 1160, 200);
  text(ctx, 'YOUR LAP', 84, 494, { size: 15, weight: 800, color: '#ffe14d', font: MONO });
  text(ctx, habitTags(h).slice(0, 5).map((t2) => t2[0]).join('  ·  '), 190, 494, { size: 17, weight: 700, color: '#f3eaff' });
  if (!M) text(ctx, 'mirror check after training: your clone drives your route', 84, 560, { size: 16, color: '#8f86ad', font: MONO });
  else {
    text(ctx, `MIRROR CHECK  your clone drove your route for ${M.seconds} s (no police)`, 84, 530, { size: 15, weight: 800, color: '#2ef2ff', font: MONO });
    const rows = [['avg speed', M.you.avgSpeed, M.clone.avgSpeed, ''], ['top speed', M.you.topSpeed, M.clone.topSpeed, ''], ['route covered', M.you.covered, M.clone.covered, '%'], ['wall contact', M.you.wallFrames, M.clone.wallFrames, ' fr']];
    rows.forEach(([lab, a, b, u], i) => {
      const x = 84 + i * 215;
      text(ctx, lab, x, 566, { size: 13, color: '#8f86ad', font: MONO });
      text(ctx, `you ${a}${u}`, x, 596, { size: 19, weight: 800, font: MONO, color: '#ffffff' });
      text(ctx, `clone ${b}${u}`, x, 624, { size: 19, weight: 800, font: MONO, color: '#2ef2ff' });
    });
    text(ctx, `${M.match}%`, 1190, 606, { size: 54, weight: 800, align: 'right', font: MONO, color: '#7dff6b', glow: '#7dff6b' });
    text(ctx, 'style match', 1190, 630, { size: 13, align: 'right', color: '#8f86ad', font: MONO });
  }
  if (L.epochsDone >= L.target) {
    const a = 0.5 + 0.5 * Math.sin(R.t * 6);
    text(ctx, 'CREW READY — HEIST STARTING', W - 60, 86, { size: 22, weight: 800, align: 'right', color: `rgba(125,255,107,${a})`, font: MONO });
  }
}

export function habitTags(h) {
  return [
    [h.avgSpeed > 150 ? 'Lead foot' : h.avgSpeed > 105 ? 'Cruiser' : 'Sunday driver', `average speed ${h.avgSpeed} · top ${h.topSpeed}`, '#ff3df2'],
    [h.throttlePct > 60 ? 'Pedal to the floor' : h.throttlePct > 30 ? 'Feathers the gas' : 'Easy on the gas', `gas held ${h.throttlePct}% of the time`, '#2ef2ff'],
    [h.brakeTapsPerMin > 24 ? 'Brake tapper' : h.brakeTapsPerMin > 8 ? 'Brakes for corners' : 'Never brakes', `${h.brakeTapsPerMin} brake taps / min`, '#ffe14d'],
    [h.steerChangesPerSec > 3 ? 'Twitchy hands' : h.steerChangesPerSec > 1.6 ? 'Busy steering' : 'Smooth hands', `${h.steerChangesPerSec} steering changes / s`, '#7dff6b'],
    [h.wallHits > 60 ? 'Wall magnet' : h.wallHits > 0 ? 'Scrapes paint' : 'Clean lines', `${h.wallHits} frames touching walls`, '#ff8a3d'],
    [h.copMin == null ? 'Saw no cops' : h.copMin < 60 ? 'Brushes past cops' : 'Keeps distance', h.copMin == null ? 'no patrol came close' : `closest pass by a cop ${h.copMin} px`, '#9db4ff'],
  ];
}

function drawNet(R, g, ctx, x, y, w, h) {
  panel(ctx, x, y, w, h);
  text(ctx, `your copy: ${ARCH.join(' → ')} neurons, trained in this tab`, x + 20, y + 28, { size: 14, color: '#cfc7e6' });
  const layers = g.brain.net.layers, cols = ARCH.length, pos = [];
  for (let l = 0; l < cols; l++) {
    const n = ARCH[l], px = x + 50 + (l * (w - 100)) / (cols - 1);
    pos.push(Array.from({ length: n }, (_, i) => ({ x: px, y: y + 50 + ((i + 0.5) * (h - 70)) / n })));
  }
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let l = 0; l < layers.length; l++) {
    const L = layers[l];
    for (let o = 0; o < L.nout; o++) for (let i = 0; i < L.nin; i += 1) {
      const wv = L.W[o * L.nin + i];
      if (Math.abs(wv) < 0.25) continue;
      ctx.strokeStyle = wv > 0 ? `rgba(46,242,255,${Math.min(0.5, Math.abs(wv) * 0.25)})` : `rgba(255,61,242,${Math.min(0.5, Math.abs(wv) * 0.25)})`;
      ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pos[l][i].x, pos[l][i].y); ctx.lineTo(pos[l + 1][o].x, pos[l + 1][o].y); ctx.stroke();
    }
  }
  ctx.restore();
  pos.forEach((col, l) => col.forEach((p, i) => {
    const pulse = 0.5 + 0.5 * Math.sin(R.t * 5 + i * 0.7 + l);
    ctx.fillStyle = l === 0 ? '#d8d0f0' : l === cols - 1 ? '#ffe14d' : `rgba(255,255,255,${0.4 + 0.5 * pulse})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, l === cols - 1 ? 6 : 3, 0, Math.PI * 2); ctx.fill();
  }));
  text(ctx, 'what it sees', x + 50, y + h - 8, { size: 12, align: 'center', color: '#8f86ad', font: MONO });
  text(ctx, 'steer · gas', x + w - 50, y + h - 8, { size: 12, align: 'center', color: '#8f86ad', font: MONO });
}

function drawHeist(R, g, ctx) {
  panel(ctx, 20, 18, 380, 86);
  text(ctx, `HEIST · HEAT ${g.heat}`, 40, 52, { size: 22, weight: 800, glow: '#ffe14d' });
  text(ctx, `crew generation ${g.brain.generation} · ${g.corrections} corrections this run`, 40, 82, { size: 13, color: '#a99fc9', font: MONO });
  const left = Math.max(0, HEIST_SECONDS - g.phaseT);
  text(ctx, `$${g.cash.toLocaleString('en-US')}`, W - 260, 60, { size: 36, weight: 800, align: 'right', font: MONO, glow: '#7dff6b', color: '#eaffe5' });
  text(ctx, `${left.toFixed(0)}s`, W - 260, 88, { size: 15, align: 'right', color: '#8f86ad', font: MONO });
  drawMini(R, g, ctx);
  // crew cards
  g.crew.forEach((c, i) => {
    const x = 20 + i * 200, y = H - 112, sel = i === g.focus;
    panel(ctx, x, y, 188, 78, sel ? 0.9 : 0.65);
    if (sel) { ctx.save(); ctx.strokeStyle = c.color; ctx.lineWidth = 2; ctx.shadowColor = c.color; ctx.shadowBlur = 14; roundRect(ctx, x, y, 188, 78, 10); ctx.stroke(); ctx.restore(); }
    text(ctx, `${i + 1}`, x + 18, y + 48, { size: 34, weight: 800, color: c.color, font: MONO });
    const st = c.busted ? ['BUSTED', '#ff4466'] : c.safe ? [`SAFE +$${(c.payout / 1000).toFixed(0)}k`, '#7dff6b'] : c.driver === 'you' ? ['YOU DRIVE', '#ffffff'] : c.unstick > 0 ? ['BACKING UP', '#ffb35c'] : ['AI DRIVES', c.color];
    text(ctx, st[0], x + 56, y + 34, { size: 16, weight: 800, color: st[1] });
    text(ctx, c.busted || c.safe ? '' : `${Math.round(c.tracker.progress() * 100)}% to safehouse`, x + 56, y + 56, { size: 12, color: '#a99fc9', font: MONO });
  });
  // event feed
  R.feed.slice(-5).forEach((f, i) => text(ctx, f.s, W - 30, 330 + i * 24, { size: 14, align: 'right', color: f.c, font: MONO }));
  hint(ctx, '1–4 pick a clone · steer to grab its wheel · let go and it re-learns from you');
}

function drawResults(R, g, ctx) {
  ctx.fillStyle = 'rgba(5,4,12,0.8)'; ctx.fillRect(0, 0, W, H);
  const r = g.result;
  text(ctx, r.delivered === 4 ? 'CLEAN SWEEP' : r.delivered ? 'PAYDAY' : 'ALL BUSTED', W / 2, 150, { size: 64, weight: 800, align: 'center', glow: r.delivered ? '#7dff6b' : '#ff4466' });
  text(ctx, `$${r.cash.toLocaleString('en-US')}`, W / 2, 240, { size: 56, weight: 800, align: 'center', font: MONO, color: '#eaffe5', glow: '#7dff6b' });
  text(ctx, `best $${g.best.toLocaleString('en-US')}`, W / 2, 274, { size: 16, align: 'center', color: '#a99fc9', font: MONO });
  const rows = [
    ['delivered', `${r.delivered} / 4`], ['busted', `${r.busted}`], ['heat', `${r.heat}`],
    ['your corrections', `${r.corrections} frames`], ['crew generation', `${r.generation}`], ['backing-up reflexes', `${r.unsticks}`],
  ];
  rows.forEach(([a, b], i) => {
    const x = W / 2 - 300 + (i % 3) * 200, y = 340 + Math.floor(i / 3) * 70;
    text(ctx, b, x + 100, y, { size: 28, weight: 800, align: 'center', font: MONO });
    text(ctx, a, x + 100, y + 24, { size: 13, align: 'center', color: '#8f86ad' });
  });
  const tip = r.corrections === 0 ? 'Tip: press 1–4 and steer to grab a clone\'s wheel. It learns from every second you drive.' : 'Your corrections are now part of the crew. Same brain next run — more cops.';
  text(ctx, tip, W / 2, 520, { size: 16, align: 'center', color: '#d8d0f0' });
  const a = 0.55 + 0.45 * Math.sin(R.t * 4);
  text(ctx, 'ENTER — one more run (same crew, more heat)', W / 2, 590, { size: 20, weight: 800, align: 'center', font: MONO, color: `rgba(255,225,77,${a})` });
  text(ctx, 'R — new audition (teach a fresh crew)', W / 2, 624, { size: 15, align: 'center', font: MONO, color: '#a99fc9' });
}

function drawMini(R, g, ctx) {
  const s = 0.125 * 1, x0 = W - 218, y0 = 112, size = SIZE * TILE * s;
  ctx.save(); ctx.globalAlpha = 0.9; panel(ctx, x0 - 8, y0 - 8, size + 16, size + 16, 0.6);
  ctx.drawImage(R.mini, x0, y0, size, size);
  const dot = (x, y, c, r = 3) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x0 + x * s, y0 + y * s, r, 0, Math.PI * 2); ctx.fill(); };
  const p = g.city.pois;
  dot(roadCenter(p.bank.i), roadCenter(p.bank.j), '#ffd34d', 4);
  if (g.phase === 'heist') p.safehouses.forEach((q, i) => dot(roadCenter(q.i), roadCenter(q.j), CREW_COLORS[i], 4));
  for (const c of g.cops || []) dot(c.x, c.y, Math.floor(R.t * 6) % 2 ? '#ff2244' : '#2266ff', 2.5);
  if (g.phase === 'audition' && g.player) dot(g.player.x, g.player.y, '#fff', 3.5);
  if (g.phase === 'heist') g.crew.forEach((c) => { if (!c.busted && !c.safe) dot(c.x, c.y, c.color, 3.5); });
  ctx.restore();
}

export function pushFeed(R, s, c = '#d8d0f0') { R.feed.push({ s, c, t: R.t }); }

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
