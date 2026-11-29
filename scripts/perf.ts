/* Dev utility: measures fps / draw calls per preset × zoom × quality in a real browser. */
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5173';
const args = ['--ignore-gpu-blocklist'];
if (process.env.PW_SOFTWARE_GL === '1') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL, args });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
type E = {
  setQuality: (q: string) => void;
  iso: { state: { x: number; z: number }; maxView: number; jumpTo: (x: number, z: number, v: number) => void };
  on: (ev: string, cb: (s: unknown) => void) => () => void;
};
for (const preset of ['medium', 'large']) {
  await page.goto(`${base}/?preset=${preset}&seed=7`);
  await page.waitForSelector('[data-testid="hud"]', { timeout: 120_000 });
  for (const quality of ['high', 'medium', 'low']) {
    for (const [label, view] of [
      ['near', 30],
      ['mid', 90],
      ['far', 99999],
    ] as const) {
      const r = await page.evaluate(
        async ({ quality, view }) => {
          const e = (globalThis as unknown as { __gitadel: E }).__gitadel;
          e.setQuality(quality);
          const v = Math.min(view, e.iso.maxView);
          e.iso.jumpTo(e.iso.state.x, e.iso.state.z, v);
          await new Promise((r) => setTimeout(r, 1500));
          return await new Promise((resolve) => {
            const off = e.on('stats', (s) => {
              off();
              resolve(s);
            });
          });
        },
        { quality, view },
      );
      const s = r as { fps: number; frameMs: number; drawCalls: number; triangles: number; buildings: number; particles: number };
      console.log(
        `${preset.padEnd(6)} ${quality.padEnd(6)} ${label.padEnd(4)} ${String(s.fps).padStart(3)} fps ${String(s.frameMs).padStart(5)} ms ${String(s.drawCalls).padStart(4)} draws ${(s.triangles / 1e6).toFixed(2)}M tris ${String(s.buildings).padStart(6)} bldg ${s.particles} fx`,
      );
    }
  }
}
await browser.close();
