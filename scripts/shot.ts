/* Dev utility: opens the app in a real browser (Edge/Chrome via Playwright) and saves screenshots + console logs. */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://localhost:5173/?preset=medium';
const out = process.argv[3] ?? 'shot.png';
const actions = process.argv[4] ?? '';

const flags = ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'];
if (process.env.PW_SOFTWARE_GL === '1') flags.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL, args: flags });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const logs: string[] = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack?.split('\n').slice(0, 4).join('\n')}`));
const t0 = Date.now();
await page.goto(url);
await page.waitForSelector('[data-testid="hud"], [data-testid="game"]', { timeout: 120_000 });
console.log('ready in', Date.now() - t0, 'ms');
await page.waitForTimeout(2500);
for (const step of actions.split(';').filter(Boolean)) {
  const [cmd, ...args] = step.split(':');
  if (cmd === 'zoom') {
    await page.mouse.move(800, 450);
    await page.mouse.wheel(0, Number(args[0]));
  } else if (cmd === 'wait') await page.waitForTimeout(Number(args[0]));
  else if (cmd === 'click') await page.mouse.click(Number(args[0]), Number(args[1]));
  else if (cmd === 'tap') await page.click(args.join(':'));
  else if (cmd === 'key') await page.keyboard.press(args[0]);
  else if (cmd === 'lens') await page.click(`[data-testid="lens-${args[0]}"]`);
  else if (cmd === 'eval') await page.evaluate(args.join(':'));
  else if (cmd === 'js') await page.evaluate(readFileSync(args.join(':'), 'utf8'));
  else if (cmd === 'shot') await page.screenshot({ path: args.join(':') });
}
await page.waitForTimeout(800);
await page.screenshot({ path: out });
const stats = await page.evaluate(() => {
  const e = (globalThis as unknown as { __gitadel?: { renderer: { info: { render: { calls: number; triangles: number } } } } }).__gitadel;
  return e ? { calls: e.renderer.info.render.calls, tris: e.renderer.info.render.triangles } : null;
});
console.log('render info', stats);
console.log(logs.slice(0, 40).join('\n'));
await browser.close();
