// Trailer capture: records one real session in headless Chrome (Playwright video, 1280×720).
// A scripted keyboard player does the audition; in the heist it grabs clone 2's wheel once on purpose
// and later steps in when a cop closes on the focused clone. Writes results/video/frames/*.jpg (30 fps) + timeline.json (marks in seconds from the first frame).
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const dir = fileURLToPath(new URL('../results/video/', import.meta.url));
mkdirSync(dir, { recursive: true });
const server = await serve(8141);
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--window-size=1280,720'] });
// Playwright's own recorder needs its bundled ffmpeg; we use Chrome's screencast (CDP) and our ffmpeg instead.
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const frames = [];
const cdp = await ctx.newCDPSession(page);
cdp.on('Page.screencastFrame', async (f) => {
  frames.push({ t: f.metadata.timestamp, data: f.data });
  try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch { /* closing */ }
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });
const t0 = Date.now(), marks = [];
const wall0 = () => frames.length ? frames[0].t : Date.now() / 1000;
const mark = (name) => { marks.push({ name, t: Date.now() / 1000 - wall0() }); console.log(name, marks.at(-1).t.toFixed(2)); };
await page.goto(`http://127.0.0.1:8141/index.html?seed=${process.env.SEED || 2027}`);
await page.waitForFunction(() => window.__copycat && window.__copycat.stats.frames > 2);
mark('title');
await page.evaluate(async () => {
  const P = await import('./src/pilots.js'), { rng } = await import('./src/rng.js');
  const demo = P.personaPilot(P.PERSONAS.sloppy, rng(4)), rescue = P.personaPilot({ ...P.PERSONAS.hothead, jitter: 0, dodge: 1.2 }, rng(5));
  const C = window.__copycat, keys = (a) => { C.press('up', a.throttle > 0); C.press('down', a.throttle < 0); C.press('left', a.steer < 0); C.press('right', a.steer > 0); };
  const off = () => ['up', 'down', 'left', 'right'].forEach((k) => C.press(k, false));
  window.__auto = { forced: null };
  const tick = () => {
    const g = C.g;
    if (g.phase === 'audition') { g.tracker.update(g.player.x, g.player.y); keys(demo(g.player, g.tracker, g.cops)); }
    else if (g.phase === 'heist') {
      const c = g.crew[g.focus];
      const f = window.__auto.forced;
      const near = g.cops.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 170);
      if (!c.busted && !c.safe && ((f && g.phaseT < f) || (g.phaseT > 14 && near))) { c.tracker.update(c.x, c.y); keys(rescue(c, c.tracker, g.cops)); }
      else off();
    } else off();
    requestAnimationFrame(tick);
  };
  tick();
});
await page.waitForTimeout(3500);
await page.keyboard.press('Enter');
mark('audition');
await page.waitForFunction(() => window.__copycat.g.phase === 'training', null, { timeout: 40000 });
mark('training');
await page.waitForFunction(() => window.__copycat.g.phase === 'heist', null, { timeout: 20000 });
mark('heist');
await page.waitForTimeout(5000);
await page.keyboard.press('Digit2');
await page.evaluate(() => { window.__auto.forced = window.__copycat.g.phaseT + 3.5; });
mark('grab2');
await page.waitForFunction(() => window.__copycat.g.phase === 'results', null, { timeout: 90000 });
mark('results');
const r1 = await page.evaluate(() => window.__copycat.g.result);
await page.waitForTimeout(4500);
await page.keyboard.press('Enter');
await page.waitForFunction(() => window.__copycat.g.phase === 'heist', null, { timeout: 10000 });
mark('run2');
await page.waitForFunction(() => window.__copycat.g.phase === 'results', null, { timeout: 90000 });
mark('results2');
const r2 = await page.evaluate(() => window.__copycat.g.result);
await page.waitForTimeout(3500);
mark('end');
await cdp.send('Page.stopScreencast');
await ctx.close();
// constant 30 fps: each output frame shows the latest screencast frame at that moment
mkdirSync(dir + 'frames', { recursive: true });
const start = frames[0].t, end = frames.at(-1).t, n = Math.floor((end - start) * 30);
let j = 0;
for (let i = 0; i < n; i++) {
  const t = start + i / 30;
  while (j + 1 < frames.length && frames[j + 1].t <= t) j++;
  writeFileSync(`${dir}frames/${String(i).padStart(5, '0')}.jpg`, Buffer.from(frames[j].data, 'base64'));
}
const offset = start - (frames[0].t);
writeFileSync(dir + 'timeline.json', JSON.stringify({ marks, result1: r1, result2: r2, screencastStartWall: start, frames: frames.length, outFrames: n }, null, 1));
await browser.close();
server.close();
console.log(JSON.stringify(r1));
