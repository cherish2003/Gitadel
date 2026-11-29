import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { CityModelInput } from '../src/contract';

test('explains change impact for a selected file and downloads the review checklist', async ({ page }) => {
  const date = '2026-01-01T00:00:00Z';
  const paths = ['config.ts', 'server.ts', 'frontend.ts', 'server.test.ts'];
  const fixture: CityModelInput = {
    schemaVersion: '1.3',
    repo: { owner: 'demo', name: 'review', generatedAt: date },
    contributors: [],
    nodes: [
      { id: 'root', parentId: null, path: '', name: 'review', kind: 'dir' },
      ...paths.map((path) => ({ id: path, parentId: 'root', path, name: path, kind: 'file' as const })),
    ],
    files: paths.map((path) => ({
      id: path,
      loc: 4,
      complexity: 1,
      language: 'TypeScript',
      role: path.endsWith('.test.ts') ? 'test' : 'source',
      createdAt: date,
      lastModifiedAt: date,
      commitCount: 1,
      debt: { score: 0, breakdown: { complexity: 0, duplication: 0, todos: 0, lint: 0, outdatedDeps: 0, missingTests: 0, smells: 0 } },
    })),
    edges: [
      { from: 'server.ts', to: 'config.ts', kind: 'import' },
      { from: 'frontend.ts', to: 'server.ts', kind: 'import' },
      { from: 'server.test.ts', to: 'server.ts', kind: 'test' },
    ],
  };

  await page.route((url) => url.pathname === '/review-fixture.json', (route) => route.fulfill({ json: fixture }));
  await page.goto('/?model=/review-fixture.json');
  await expect(page.getByTestId('hud')).toBeVisible();
  await page.getByTestId('open-palette').click();
  const search = page.getByTestId('palette-input');
  await search.fill('config.ts');
  await page.getByRole('option', { name: /config\.ts/ }).click({ timeout: 15_000 });
  await page.getByText('Change impact', { exact: true }).click();
  const report = page.getByTestId('change-impact-report');
  await expect(report).toContainText('Dependents (2)');
  await expect(report).toContainText('frontend.ts → server.ts → config.ts');
  await expect(report).toContainText('server.test.ts → server.ts → config.ts');

  const downloaded = page.waitForEvent('download');
  await report.getByRole('button', { name: 'Download review checklist' }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('gitadel-change-review.md');
  const reportText = await readFile(await file.path(), 'utf8');
  expect(reportText).toContain('- [ ] ` server.test.ts ` → ` server.ts ` → ` config.ts `');
});
