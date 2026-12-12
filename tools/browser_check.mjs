// Real-browser check: loads the game in headless Chrome, lets a scripted persona drive the audition
// through the same key hooks a player uses, plays two heists (one with wheel grabs), and records
// time-to-first-frame, frame times, console errors and screenshots. Writes results/browser_check.json.
//   CHROME=/path/to/chrome node tools/browser_check.mjs [outDir]
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const out = process.argv[2] || fileURLToPath(new URL('../results/shots/', import.meta.url));
mkdirSync(out, { recursive: true });
const server = await serve(8139);
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const t0 = Date.now();
await page.goto('http://127.0.0.1:8139/index.html');
await page.waitForFunction(() => window.__copycat && window.__copycat.stats.frames > 2);
const firstFrameMs = Date.now() - t0;
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/1_title.png` });

// In-page autopilot: a scripted keyboard persona presses the same keys a player would.
await page.evaluate(async () => {
  const P = await import('./src/pilots.js'), { rng } = await import('./src/rng.js');
  const pilot = P.personaPilot(P.PERSONAS.sloppy, rng(4));
  const C = window.__copycat;
  window.__auto = { on: true, grab: false };
  const tick = () => {
    const g = C.g;
    if (window.__auto.on && g.phase === 'audition') {
      g.tracker.update(g.player.x, g.player.y);
      const a = pilot(g.player, g.tracker, g.cops);
      C.press('up', a.throttle > 0); C.press('down', a.throttle < 0); C.press('left', a.steer < 0); C.press('right', a.steer > 0);
    } else if (window.__auto.grab && g.phase === 'heist') {
      const c = g.crew[g.focus];
      const near = g.cops.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 150);
      if (!c.busted && !c.safe && (near || c.unstick > 0 || Math.abs(c.tracker.lateral) > 30)) {
        c.tracker.update(c.x, c.y);
        const a = pilot(c, c.tracker, g.cops);
        C.press('up', a.throttle >= 0); C.press('down', a.throttle < 0); C.press('left', a.steer < 0); C.press('right', a.steer > 0);
      } else { for (const k of ['up', 'down', 'left', 'right']) C.press(k, false); }
    } else { for (const k of ['up', 'down', 'left', 'right']) C.press(k, false); }
    requestAnimationFrame(tick);
  };
  tick();
});
await page.keyboard.press('Enter');
await page.waitForTimeout(12000);
await page.screenshot({ path: `${out}/2_audition.png` });
await page.waitForFunction(() => window.__copycat.g.phase === 'training', null, { timeout: 40000 });
await page.waitForFunction(() => window.__copycat.g.mirror, null, { timeout: 20000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/3_training.png` });
await page.waitForFunction(() => window.__copycat.g.phase === 'heist', null, { timeout: 20000 });
await page.waitForTimeout(6000);
await page.screenshot({ path: `${out}/4_heist.png` });
await page.waitForFunction(() => window.__copycat.g.phase === 'results', null, { timeout: 80000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/5_results.png` });
const run1 = await page.evaluate(() => window.__copycat.g.result);
await page.evaluate(() => { window.__auto.grab = true; });
await page.keyboard.press('Enter');
await page.waitForTimeout(9000);
await page.screenshot({ path: `${out}/6_heist_grab.png` });
await page.waitForFunction(() => window.__copycat.g.phase === 'results', null, { timeout: 80000 });
const run2 = await page.evaluate(() => window.__copycat.g.result);
const stats = await page.evaluate(() => {
  const ft = window.__copycat.stats.ft.slice(30).sort((a, b) => a - b), q = (p) => ft[Math.floor(p * (ft.length - 1))] * 1000;
  return { frames: ft.length, medianMs: q(0.5), p95Ms: q(0.95), p99Ms: q(0.99), worstMs: ft.at(-1) * 1000, over25ms: ft.filter((x) => x > 0.025).length, over50ms: ft.filter((x) => x > 0.05).length, slowFrames: window.__copycat.stats.slowLog, retrain: (({ curve, ...r }) => r)(window.__copycat.g.lastRetrain || {}) };
});
const saved = await page.evaluate(() => !!localStorage.getItem('copycat-crew-v1'));
const res = { when: new Date().toISOString(), browser: await browser.version(), firstFrameMs, frameTimes: stats, run1, run2, savedCrew: saved, errors };
writeFileSync(new URL('../results/browser_check.json', import.meta.url), JSON.stringify(res, null, 1));
console.log(JSON.stringify(res, null, 1));
await browser.close();
server.close();
