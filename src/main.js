// Browser entry: keys → game.step at a fixed 60 Hz → renderer. Saves the crew brain in localStorage.
import { createGame, step, DT } from './game.js';
import { makeRenderer, draw, burst, pushFeed, W, H } from './render.js';
import { makeAudio } from './audio.js';
import { saveBrain } from './clone.js';

const canvas = document.getElementById('game');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 2027;
const g = createGame({ seed, now: () => performance.now() });
const R = makeRenderer(canvas);
const audio = makeAudio();
const STORE = 'copycat-crew-v1';
try { const s = JSON.parse(localStorage.getItem(STORE) || 'null'); if (s && s.brain) g.saved = { ...s.brain, best: s.best || 0 }; if (s) g.best = s.best || 0; } catch { /* private mode */ }

const held = new Set(), edges = new Set();
const MAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
let paused = false;
addEventListener('keydown', (e) => {
  audio.start();
  if (paused) { paused = false; last = performance.now(); }
  if (e.repeat && !MAP[e.code]) return;                 // auto-repeat never fires Enter, 1–4, R or C twice
  if (MAP[e.code]) { held.add(MAP[e.code]); e.preventDefault(); }
  if (e.code === 'Enter' || e.code === 'Space') { edges.add('enter'); e.preventDefault(); }
  if (/^Digit[1-4]$/.test(e.code)) edges.add('focus' + (Number(e.code.slice(5)) - 1));
  if (e.code === 'Tab') { edges.add('cycle'); e.preventDefault(); }
  if (e.code === 'KeyR') edges.add('reaudition');
  if (e.code === 'KeyC') edges.add('continue');
  if (e.code === 'KeyM') audio.toggleMute();
});
addEventListener('keyup', (e) => { if (MAP[e.code]) held.delete(MAP[e.code]); });
addEventListener('blur', () => { held.clear(); if (g.phase === 'audition' || g.phase === 'heist') paused = true; });
addEventListener('pointerdown', () => { if (paused) { paused = false; last = performance.now(); } });
// automation hook for the recorded demo and the browser test: window.__copycat.press('left', true)
window.__copycat = { g, press: (k, on) => (on ? held.add(k) : held.delete(k)), tap: (k) => edges.add(k), stats: { frames: 0, slow: 0, worst: 0, ft: [] } };

function input() {
  const inp = { up: held.has('up'), down: held.has('down'), left: held.has('left'), right: held.has('right') };
  if (edges.has('enter')) inp.enter = true;
  if (edges.has('reaudition')) inp.reaudition = true;
  for (let i = 0; i < 4; i++) if (edges.has('focus' + i)) inp.focus = i;
  if (edges.has('cycle') && g.crew.length) {
    for (let k = 1; k <= 4; k++) { const j = (g.focus + k) % 4; if (!g.crew[j].busted && !g.crew[j].safe) { inp.focus = j; break; } }
  }
  if (edges.has('continue')) inp.cont = true;
  edges.clear();
  return inp;
}

let last = performance.now(), acc = 0;
function frame(nowT) {
  requestAnimationFrame(frame);                         // scheduled first: one bad frame can never stop the loop
  if (paused) { draw(R, g, 0, true); last = nowT; return; }
  const dt = Math.min(0.1, (nowT - last) / 1000);
  const st = window.__copycat.stats;
  st.frames++; if (dt > 1 / 45) st.slow++; st.worst = Math.max(st.worst, dt); if (st.ft.length < 20000) st.ft.push(dt);
  last = nowT; acc += dt;
  let n = 0;
  while (acc >= DT && n++ < 6) {
    const before = g.phase;
    step(g, input());
    for (const e of g.events) onEvent(e);
    if (before !== g.phase && g.phase === 'results') persist();
    acc -= DT;
  }
  const f = g.phase === 'audition' ? g.player : g.crew[g.focus];
  let cd = null;
  if (f) for (const p of g.cops) { const d = Math.hypot(p.x - f.x, p.y - f.y); cd = cd == null ? d : Math.min(cd, d); }
  audio.update(g.phase === 'audition' || g.phase === 'heist' ? (f ? f.v : 0) : 0, g.phase === 'heist' || g.phase === 'audition' ? cd : null, g.t);
  draw(R, g, dt);
}

function onEvent(e) {
  if (e.type === 'phase' && e.phase === 'heist') { audio.blip('start'); pushFeed(R, `run ${g.run} · ${g.cops.length} cops on patrol`, '#ffe14d'); }
  if (e.type === 'phase' && e.phase === 'training') audio.blip('learn');
  if (e.type === 'safe') { const c = g.crew[e.id - 1]; burst(R, c.x, c.y, '#7dff6b', 40, 220); audio.blip('safe'); pushFeed(R, `crew ${e.id} made it  +$${e.cash.toLocaleString('en-US')}`, '#7dff6b'); }
  if (e.type === 'busted') { const c = g.crew[e.id - 1]; burst(R, c.x, c.y, '#ff2244', 30, 160); audio.blip('busted'); pushFeed(R, `crew ${e.id} busted`, '#ff4466'); }
  if (e.type === 'takeover') { audio.blip('grab'); pushFeed(R, `you grabbed crew ${e.id}'s wheel`, '#ffffff'); }
  if (e.type === 'saveError') { try { localStorage.removeItem(STORE); } catch { /* blocked */ } }
  if (e.type === 'mirror') audio.blip('safe');
  if (e.type === 'retrain') { audio.blip('learn'); pushFeed(R, `crew re-learned: +${e.added} frames in ${e.ms.toFixed(0)} ms`, '#2ef2ff'); }
}

function persist() {
  try { localStorage.setItem(STORE, JSON.stringify({ best: g.best, brain: saveBrain(g.brain) })); } catch { /* storage full or blocked */ }
}

function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H), dpr = Math.min(2, devicePixelRatio || 1);
  canvas.style.width = `${W * s}px`; canvas.style.height = `${H * s}px`;
  canvas.width = W * dpr; canvas.height = H * dpr;
  R.ctx.setTransform(1, 0, 0, 1, 0, 0);
  R.scale = dpr;
}
addEventListener('resize', fit);
fit();
requestAnimationFrame(frame);
