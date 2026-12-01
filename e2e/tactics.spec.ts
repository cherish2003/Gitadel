import { expect, test } from '@playwright/test';

test('tactical match generates code, verifies choices, wins and can be replayed', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?preset=small&tactics');
  const game = page.getByRole('dialog', { name: 'Hold the storefront' });
  await expect(game).toBeVisible({ timeout: 90_000 });
  await game.getByRole('button', { name: /^Build a cache/ }).click();
  await game.getByRole('button', { name: 'Inspect generated code' }).click();
  await expect(game.getByLabel('Generated service code')).toContainText('cache.set');
  await game.getByRole('button', { name: 'Commit move' }).click();
  await expect(game.getByRole('status')).toContainText('Position held');
  await expect(game.getByLabel('Move outcome')).toContainText('20 catalog operations');
  await game.getByRole('button', { name: 'Next event' }).click();
  await game.getByRole('button', { name: 'Invalidate on writes' }).click();
  await game.getByRole('button', { name: 'Commit move' }).click();
  await expect(game.getByRole('status')).toContainText('Position held');
  await game.getByRole('button', { name: 'Next event' }).click();
  await game.getByRole('button', { name: 'Isolate tenants' }).click();
  await game.getByRole('button', { name: 'Commit move' }).click();
  await expect(game.getByRole('status')).toContainText('Victory');
  await expect(game).toContainText('Unbroken defense');
  await page.screenshot({ path: 'test-results/tactical-victory.png' });
  await game.getByRole('button', { name: 'Play again' }).click();
  for (let i = 0; i < 3; i++) {
    await game.getByRole('button', { name: 'Hold resources' }).click();
    await game.getByRole('button', { name: 'Commit move' }).click();
    await expect(game.getByRole('status')).toContainText(i === 2 ? 'Defeat' : 'Pressure broke');
    if (i < 2) await game.getByRole('button', { name: 'Next event' }).click();
  }
  await page.keyboard.press('Escape'); await expect(game).not.toBeVisible();
  await page.getByRole('button', { name: 'tactical coding' }).click(); await expect(game).toBeVisible();
  await expect(game).toContainText('Effort 6 / 6');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await game.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/tactical-mobile.png' });
  await game.getByRole('button', { name: 'Close tactical match' }).click();
  expect(errors).toEqual([]);
});
