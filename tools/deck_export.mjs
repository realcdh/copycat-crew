// docs/deck.html → docs/copycat-crew-deck.pdf (1280×720 pages) + one PNG per slide in results/slides/.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(root + 'results/slides', { recursive: true });
const server = await serve(8143);
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:8143/docs/deck.html', { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: root + 'docs/copycat-crew-deck.pdf', width: '1280px', height: '720px', printBackground: true, preferCSSPageSize: true });
const n = await page.locator('section.s').count();
for (let i = 0; i < n; i++) await page.locator('section.s').nth(i).screenshot({ path: `${root}results/slides/slide_${String(i + 1).padStart(2, '0')}.png` });
const overflow = await page.evaluate(() => [...document.querySelectorAll('section.s')].map((s, i) => [...s.querySelectorAll('*')].some((e) => { const r = e.getBoundingClientRect(), p = s.getBoundingClientRect(); return r.bottom > p.bottom + 1 || r.right > p.right + 1; }) ? i + 1 : 0).filter(Boolean));
console.log('slides', n, 'overflowing slides', overflow);
await browser.close();
server.close();
