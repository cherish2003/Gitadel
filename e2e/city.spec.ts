import { expect, test, type Page } from '@playwright/test';

type EngineHandle = {
  lens: string;
  view: { commit: number | null };
  sampleScene: () => number;
  data: { files: { count: number } } | null;
};

async function engine<T>(page: Page, fn: (e: EngineHandle) => T): Promise<T> {
  return page.evaluate(`(${fn.toString()})(window.__gitadel)`) as Promise<T>;
}

async function boot(page: Page, query = '?preset=small&seed=7') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/${query}`);
  await expect(page.getByTestId('hud')).toBeVisible({ timeout: 90_000 });
  return errors;
}

test('boots, builds the village and renders a non-blank scene', async ({ page }) => {
  const errors = await boot(page);
  await expect(page.getByTestId('structure-count')).not.toHaveText('—');
  await page.waitForTimeout(1000);
  const colours = await engine(page, (e) => e.sampleScene());
  expect(colours).toBeGreaterThan(12);
  await expect(page.locator('.cc-label').first()).toBeAttached();
  await page.screenshot({ path: 'test-results/village.png' });
  expect(errors).toEqual([]);
});

test('search flies to a building and opens the inspector', async ({ page }) => {
  await boot(page);
  await page.getByTestId('open-palette').click();
  const input = page.getByTestId('palette-input');
  await expect(input).toBeVisible();
  await input.fill('main.tsx');
  await input.press('Enter');
  const inspector = page.getByTestId('hud-inspector');
  await expect(inspector).toBeVisible();
  await expect(inspector).toContainText('main.tsx');
  await expect(inspector).toContainText('technical debt');
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden();
});

test('clicking a building in the world selects it', async ({ page }) => {
  await boot(page);
  // ask the engine where the Town Hall is on screen and click it
  const pos = await page.evaluate(() => {
    const e = (window as unknown as { __gitadel: { data: { layout: { townHall: { building: number } } }; buildingScreenPos: (b: number) => { x: number; y: number } } }).__gitadel;
    return e.buildingScreenPos(e.data.layout.townHall.building);
  });
  await page.mouse.move(pos.x, pos.y + 20);
  await expect(page.getByTestId('tooltip').or(page.locator('.tooltip'))).toBeVisible();
  await page.mouse.click(pos.x, pos.y + 20);
  await expect(page.getByTestId('hud-inspector')).toBeVisible();
});

test('lenses recolour the city', async ({ page }) => {
  await boot(page);
  await page.getByTestId('lens-debt').click();
  await expect(page.getByTestId('lens-debt')).toHaveAttribute('aria-checked', 'true');
  expect(await engine(page, (e) => e.lens)).toBe('debt');
  await page.getByTestId('lens-coverage').click();
  expect(await engine(page, (e) => e.lens)).toBe('coverage');
});

test('timeline replays history and returns to HEAD', async ({ page }) => {
  await boot(page);
  await page.getByTestId('timeline-play').click();
  await page.waitForTimeout(1500);
  const commit = await engine(page, (e) => e.view.commit);
  expect(commit).not.toBeNull();
  await expect(page.getByTestId('hud-timeline')).toContainText('replaying');
  await page.getByRole('button', { name: 'HEAD' }).click();
  expect(await engine(page, (e) => e.view.commit)).toBeNull();
});

test('loads a CityModel JSON from a URL', async ({ page }) => {
  await boot(page, '?model=/fixtures/small.json');
  await expect(page.getByTestId('structure-count')).toHaveText('486');
});

type CodeLevelHandle = {
  data: { files: { count: number; flags: Uint8Array; loc: Float32Array }; symbols: { offset: Int32Array; flags: Uint8Array } };
  select: (b: number, o?: { fly?: boolean }) => void;
  facadeHighlight: [number, number];
  sampleScene: () => number;
};

/** Selects the building with the most functions (then the most lines) and returns its index. */
async function selectRichBuilding(page: Page): Promise<number> {
  return page.evaluate(() => {
    const e = (window as unknown as { __gitadel: CodeLevelHandle }).__gitadel;
    const s = e.data.symbols;
    const f = e.data.files;
    const score = (b: number) => (f.flags[b] & 12 ? -1 : (s.offset[b + 1] - s.offset[b]) * 1e6 + Math.min(900, f.loc[b]));
    let best = 0;
    for (let b = 0; b < f.count; b++) if (score(b) > score(best)) best = b;
    e.select(best, { fly: true });
    return best;
  });
}

test('goes inside a building: facade bands, cutaway floors, tracks beside the code, back out with Esc', async ({ page }) => {
  const errors = await boot(page);
  const b = await selectRichBuilding(page);
  const inspector = page.getByTestId('hud-inspector');
  await expect(inspector).toBeVisible();
  const floors = page.getByTestId('floors').locator('button');
  expect(await floors.count()).toBeGreaterThan(3);
  // hovering a function lights its band on the facade
  await floors.nth(1).hover();
  await expect.poll(() => engine(page, (e) => (e as unknown as CodeLevelHandle).facadeHighlight[0])).toBe(b);

  await page.getByTestId('enter-building').click();
  await expect(page.getByTestId('interior')).toBeVisible();
  await expect(page.getByTestId('hud')).toBeHidden();
  await expect(page.getByTestId('cut-floor').first()).toBeVisible();
  // one floor per function, the riskiest preselected and drawn as tracks
  const callable = await app(page, ({ useApp }) => useApp.getState().interior!.detail!.symbols.filter((s) => ['function', 'method', 'constructor', 'test'].includes(s.kind)).length);
  await expect(page.getByTestId('cut-floor')).toHaveCount(callable);
  await expect(page.locator('[data-testid="cut-floor"][data-selected]')).toHaveCount(1);
  const tracks = page.getByTestId('tracks-code');
  await expect(tracks.locator('.tc-station').first()).toBeVisible();
  // clicking a line selects the station that runs it
  await tracks.locator('.tc-row').nth(2).click();
  await expect(page.getByTestId('room-info')).toBeVisible();
  await page.getByTestId('cut-floor').first().click();
  await expect(page.getByTestId('floor-head')).toBeVisible();
  await page.screenshot({ path: 'test-results/interior.png' });

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('hud')).toBeVisible();
  await expect(page.getByTestId('interior')).toBeHidden();
  expect(errors).toEqual([]);
});

test('double-clicking the selected building goes inside; models without line data still open', async ({ page }) => {
  await boot(page, '?model=/fixtures/small.json');
  const b = await selectRichBuilding(page);
  const selectedAt = Date.now();
  let x = 0;
  let y = 0;
  await expect.poll(async () => {
    if (Date.now() - selectedAt < 650) return undefined;
    const pos = await page.evaluate((i) => (window as unknown as { __gitadel: { buildingScreenPos: (b: number) => { x: number; y: number } } }).__gitadel.buildingScreenPos(i), b);
    x = pos.x;
    y = pos.y + 10;
    await page.mouse.move(x, y);
    return app(page, ({ useApp }) => useApp.getState().hover?.building);
  }).toBe(b);
  await page.mouse.dblclick(x, y);
  await expect(page.getByTestId('interior')).toBeVisible();
  await expect(page.getByTestId('interior')).toContainText('city model only');
  await expect(page.getByTestId('cut-floor')).toHaveCount(1);
  await page.getByTestId('exit-building').click();
  await expect(page.getByTestId('hud')).toBeVisible();
});

interface AppHandle {
  useApp: {
    getState: () => {
      session: { puzzle: { bugHunt: { fileId: string; symbolId: string; nodeId?: string; line: number; report: { stack: { line?: number }[] } }; blastRadius: { answer: string[] } } };
      interior: { building: number; detail?: { symbols: { id: string; kind: string; cfg?: { nodes: { id: string; kind: string; lines: [number, number] }[] } }[] } } | null;
      hover: { building: number } | null;
    };
  };
  training: { buildingOf: (id: string) => number };
  actions: { enterBuilding: (b: number, opts?: { symbolId?: string; line?: number }) => Promise<void>; selectFloor: (id: string) => void; selectStation: (node: string | null, line?: number) => void };
}
interface EngineHandle2 {
  select: (b: number) => void;
}

/** Runs a function against the app store/actions and the engine (both exposed on window for tests). */
async function app<T>(page: Page, fn: (a: AppHandle, e: EngineHandle2) => T): Promise<T> {
  return page.evaluate(`(${fn.toString()})(window.__gitadelApp, window.__gitadel)`) as Promise<T>;
}

test('training: predict a blast radius with probes and marks, then get graded', async ({ page }) => {
  const errors = await boot(page, '?preset=small&seed=7&train');
  await expect(page.getByTestId('training')).toBeVisible();
  await page.locator('[data-testid^="puzzle-blast-radius"]').first().click();
  await expect(page.getByTestId('hud-mission')).toContainText('Blast Radius');
  // fog of war: dependencies stay hidden until probed
  await expect(page.getByTestId('hud-inspector')).not.toContainText('used by');
  const answer = await app(page, ({ useApp, training }) => useApp.getState().session.puzzle.blastRadius.answer.map(training.buildingOf));
  for (const b of answer) {
    await page.evaluate((i) => (window as unknown as { __gitadel: EngineHandle2 }).__gitadel.select(i), b);
    await page.getByTestId('probe-building').click();
    await expect(page.getByTestId('probe-result')).toContainText('epicenter');
    await page.getByTestId('mark-building').click();
  }
  await expect(page.getByTestId('marked-list').locator('.mark-row')).toHaveCount(answer.length);
  await page.getByTestId('submit-blast').click();
  const result = page.getByTestId('result');
  await expect(result).toContainText('Perfect prediction');
  await expect(page.getByTestId('result-score')).toHaveText(/^(9\d|100)$/);
  await page.getByTestId('share-result').click();
  await expect(result.locator('textarea')).toHaveValue(/Blast Radius/);
  await page.getByTestId('view-board').click();
  await expect(result).toBeHidden();
  await page.screenshot({ path: 'test-results/blast-radius.png' });
  expect(errors).toEqual([]);
});

test('training: hunt a bug along the failing route, with a wrong guess first', async ({ page }) => {
  const errors = await boot(page, '?preset=small&seed=7&puzzle=bug-hunt-01');
  await expect(page.getByTestId('hud-mission')).toContainText('Bug Hunt');
  await expect(page.getByTestId('bug-report')).toBeVisible();
  const target = await app(page, ({ useApp, training }) => training.buildingOf(useApp.getState().session.puzzle.bugHunt.fileId));
  // easy: the top stack frame points where the failure surfaced; following it goes inside the building
  const withLine = await app(page, ({ useApp }) => useApp.getState().session.puzzle.bugHunt.report.stack[0]?.line !== undefined);
  if (withLine) await page.getByTestId('frame-0').click();
  else await page.evaluate((b) => (window as unknown as { __gitadelApp: AppHandle }).__gitadelApp.actions.enterBuilding(b), target);
  await expect(page.getByTestId('interior')).toBeVisible();
  await expect.poll(() => app(page, ({ useApp }) => useApp.getState().interior?.building)).toBe(target);
  // Failing-run coverage marks clues without implying an execution sequence.
  await app(page, ({ useApp, actions }) => actions.selectFloor(useApp.getState().session.puzzle.bugHunt.symbolId));
  await expect(page.locator('.tc-route-ring').first()).toBeVisible();
  await expect(page.locator('.tc-route')).toHaveCount(0);
  const clues = page.getByRole('region', { name: 'Bug Hunt clues' });
  const previous = clues.getByRole('button', { name: 'Previous clue' });
  const next = clues.getByRole('button', { name: 'Next clue' });
  const position = clues.getByRole('status');
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(position).toHaveText(/Clue 1 of \d+ · line \d+/);
  const firstClue = await page.locator('.tc-row[data-focus][data-route]').getAttribute('data-line');
  expect(firstClue).toBeTruthy();
  await next.click();
  await expect(position).toHaveText(/Clue 2 of \d+ · line \d+/);
  await previous.click();
  await expect(page.locator('.tc-row[data-focus][data-route]')).toHaveAttribute('data-line', firstClue!);
  await expect(page.getByTestId('fix-diff')).toHaveCount(0);
  const symptom = clues.getByRole('button', { name: /Error surfaced here/ });
  if (withLine) {
    await symptom.click();
    await expect(page.locator('.tc-row[data-focus] .tc-symptom')).toBeVisible();
    await expect(page.getByTestId('station-card')).toContainText('The stack trace points here');
  } else {
    await expect(symptom).toHaveCount(0);
  }
  // accuse another station of the same function
  await app(page, ({ useApp, actions }) => {
    const st = useApp.getState();
    const bh = st.session.puzzle.bugHunt;
    const sym = st.interior!.detail!.symbols.find((s) => s.id === bh.symbolId)!;
    const other = sym.cfg!.nodes.find((n) => n.id !== bh.nodeId && n.kind !== 'entry' && n.kind !== 'exit')!;
    actions.selectStation(other.id, other.lines[0]);
  });
  await page.getByTestId('accuse').click();
  await expect(page.getByTestId('verdict')).toContainText('Right function');
  await expect(page.getByTestId('guesses-left')).toContainText('2 left');
  // then the station the fix changed
  await app(page, ({ useApp, actions }) => {
    const bh = useApp.getState().session.puzzle.bugHunt;
    actions.selectStation(bh.nodeId ?? null, bh.line);
  });
  await page.getByTestId('accuse').click();
  await expect(page.getByTestId('result')).toContainText('Bug found');
  await expect(page.getByTestId('result-score')).toHaveText('80');
  await page.getByTestId('view-board').click();
  await expect(page.getByTestId('fix-diff')).toBeVisible();
  await page.screenshot({ path: 'test-results/bug-hunt.png' });
  expect(errors).toEqual([]);
});

test('reports contract errors for a bad model', async ({ page }) => {
  await page.goto('/?model=/fixtures/missing.json');
  await expect(page.getByTestId('loading')).toContainText('Survey failed');
});

test('rebuilding cities releases GPU resources', async ({ page }) => {
  await boot(page);
  const memory = () =>
    page.evaluate(() => {
      const e = (window as unknown as { __gitadel: { renderer: { info: { memory: { geometries: number; textures: number } } } } }).__gitadel;
      return { ...e.renderer.info.memory };
    });
  await page.getByRole('button', { name: 'Expand Settings' }).click();
  const count = () => page.evaluate(() => (window as unknown as { __gitadel: { data: { files: { count: number } } } }).__gitadel.data.files.count);
  const rebuild = async (preset: string) => {
    const before = await count();
    await page.getByTestId('preset-select').selectOption(preset);
    await page.getByTestId('generate').click();
    await expect.poll(count, { timeout: 90_000 }).not.toBe(before);
    await expect(page.getByTestId('hud')).toBeVisible({ timeout: 90_000 });
    await page.waitForTimeout(1200);
  };
  await rebuild('medium');
  await rebuild('small');
  const first = await memory();
  await rebuild('medium');
  await rebuild('small');
  const second = await memory();
  expect(second.textures).toBeLessThanOrEqual(first.textures + 2);
  expect(second.geometries).toBeLessThanOrEqual(first.geometries + 10);
});

test('large monorepo (60k files) loads within budget and stays interactive', async ({ page }) => {
  const t0 = Date.now();
  await boot(page, '?preset=large&seed=7');
  const loadMs = Date.now() - t0;
  expect(loadMs).toBeLessThan(45_000);
  expect(await engine(page, (e) => e.data!.files.count)).toBeGreaterThan(55_000);
  await page.getByRole('button', { name: 'Expand Settings' }).click();
  await page.getByRole('button', { name: 'perf hud' }).click();
  await page.waitForTimeout(2500);
  const perf = await page.getByTestId('perf').textContent();
  const fps = Number(/(\d+) fps/.exec(perf ?? '')?.[1] ?? 0);
  console.log(`large: loaded in ${loadMs} ms · ${perf}`);
  expect(fps).toBeGreaterThan(process.env.PW_ENFORCE_PERF === '1' ? 10 : 0);
});

test('defend: build trains from cards, catch every goblin and earn three stars', async ({ page }) => {
  const errors = await boot(page, '?preset=small&seed=7&defend=shipping');
  await expect(page.getByTestId('defend')).toBeVisible();
  await expect(page.getByTestId('defend-tracks').locator('.tc-station').first()).toBeVisible();
  const addTrain = async (total: number, country: number, expected: string) => {
    await page.getByTestId(`card-0-${total}`).click();
    await page.getByTestId(`card-1-${country}`).click();
    await page.getByTestId('expected-input').fill(expected);
    await page.getByTestId('add-train').click();
    // the cards stay picked for quick variations: unpick them for the next train
    await page.getByTestId(`card-0-${total}`).click();
    await page.getByTestId(`card-1-${country}`).click();
  };
  // a wrong expectation first: a €120 order ships free, so expecting €9.95 is a false alarm
  await addTrain(3, 2, '9.95');
  await page.getByTestId('run-trains').click();
  await expect(page.getByTestId('train-0')).toContainText('false alarm');
  await page.getByTestId('train-0').getByRole('button', { name: 'Remove train 1' }).click();
  // exactly on the limit, below it at home and below it abroad
  await addTrain(2, 0, '0');
  await addTrain(0, 0, '4.95');
  await addTrain(0, 2, '9.95');
  await page.getByTestId('run-trains').click();
  const result = page.getByTestId('defend-result');
  await expect(result).toContainText('Perfect defence');
  await expect(result.getByTestId('stars')).toHaveAttribute('data-count', '3');
  await expect(page.getByTestId('goblins').locator('li[data-caught="true"]')).toHaveCount(6);
  await page.getByTestId('show-test-file').click();
  await expect(page.getByTestId('test-file')).toContainText('expect(shippingFee(50, "NL")).toBe(0);');
  await page.screenshot({ path: 'test-results/defend.png' });
  // the next level is unlocked
  await page.getByTestId('defend-back').click();
  await expect(page.getByTestId('defend-level-discount')).toBeEnabled();
  await expect(page.getByTestId('defend-level-loyalty')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('defend: a test copied from the output approves the real bug, a test from the spec catches it', async ({ page }) => {
  await boot(page, '?preset=small&seed=7&defend=refund');
  await expect(page.getByTestId('real-bug')).toContainText('real bug');
  // €20 item, day 14, intact
  for (const id of ['card-0-0', 'card-1-2', 'card-2-0']) await page.getByTestId(id).click();
  await page.getByTestId('copy-output').click();
  await expect(page.getByTestId('expected-input')).toHaveValue('10');
  await page.getByTestId('add-train').click();
  await page.getByTestId('run-trains').click();
  await expect(page.getByTestId('train-0')).toContainText('false alarm');
  await expect(page.getByTestId('real-bug')).not.toContainText('found');
  // the spec says day 14 still gets everything back
  await page.getByTestId('expected-input').fill('20');
  await page.getByTestId('add-train').click();
  await page.getByTestId('run-trains').click();
  await expect(page.getByTestId('train-1')).toContainText('bug!');
  await expect(page.getByTestId('real-bug')).toContainText('Real bug found');
});

test('opens the repository window and explains where the analysis runs', async ({ page }) => {
  await boot(page);
  await page.getByTestId('open-repo').click();
  await expect(page.getByTestId('repo-panel')).toBeVisible();
  await expect(page.getByTestId('repo-mode')).toContainText(/analyzing in your browser|Analysis server online/);
  await page.getByTestId('repo-input').fill('not a repo');
  await expect(page.getByTestId('repo-go')).toBeDisabled();
  await page.getByTestId('repo-input').fill('https://github.com/acme/tiny');
  await expect(page.getByTestId('repo-go')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('repo-panel')).toBeHidden();
});

test('analyzes a GitHub repository in the browser (GitHub faked) and goes inside a real file', async ({ page }) => {
  const sha = 'a'.repeat(40);
  const files: Record<string, string> = {
    'package.json': '{ "name": "tiny" }\n',
    'src/money.ts': 'export const cents = (n: number) => Math.round(n * 100) / 100;\n',
    'src/cart.ts':
      "import { cents } from './money';\n\nexport function total(prices: number[], coupon?: string) {\n  let sum = 0;\n  for (const p of prices) {\n    if (p < 0) {\n      throw new Error('negative');\n    }\n    sum += p;\n  }\n  return cents(coupon === 'HALF' ? sum / 2 : sum);\n}\n",
    'src/cart.test.ts': "import { total } from './cart';\n\nit('adds', () => {\n  if (total([1, 2]) !== 3) throw new Error('bad');\n});\n",
    'README.md': '# tiny\n\nTODO: docs\n',
  };
  const commit = { sha, commit: { author: { name: 'Ada', email: '1+ada@users.noreply.github.com', date: '2025-01-02T10:00:00Z' }, committer: { date: '2025-01-02T10:00:00Z' }, message: 'first city' }, author: { login: 'ada' } };
  await page.route('**/api/health', (r) => r.fulfill({ status: 502, body: 'no server' }));
  await page.route('https://api.github.com/**', (r) => {
    const url = new URL(r.request().url());
    const json = (body: unknown) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (url.pathname === '/repos/acme/tiny') return json({ default_branch: 'main', private: false, html_url: 'https://github.com/acme/tiny', created_at: '2024-01-01T00:00:00Z', pushed_at: '2025-01-02T10:00:00Z' });
    if (url.pathname === '/repos/acme/tiny/commits/main') return json(commit);
    if (url.pathname === `/repos/acme/tiny/git/trees/${sha}`) return json({ truncated: false, tree: Object.entries(files).map(([path, text]) => ({ path, type: 'blob', size: text.length })) });
    if (url.pathname === '/repos/acme/tiny/commits') return json([commit]);
    return r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
  });
  await page.route('https://raw.githubusercontent.com/**', (r) => {
    const path = new URL(r.request().url()).pathname.split('/').slice(4).join('/');
    return files[path] !== undefined ? r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: files[path] }) : r.fulfill({ status: 404, body: '' });
  });
  const errors = await boot(page, '?repo=acme/tiny');
  await expect(page.getByTestId('hud-console')).toContainText('analyzed in your browser');
  await expect(page.getByTestId('structure-count')).toHaveText('5');
  await page.getByRole('button', {name:'Cartographer',exact:true}).click();
  const nav = page.getByRole('dialog',{name:'Cartographer'});
  await nav.getByLabel('Search entities').fill('total');
  await nav.getByRole('button',{name:'function · total · src/cart.ts'}).click();
  await nav.getByRole('button',{name:'Bookmark entity',exact:true}).click();
  await expect(nav.getByLabel('Bookmarks')).toContainText('total');
  await nav.getByRole('button',{name:/src\/cart.ts · L3/}).first().click();
  await expect(page.locator('.tc-row[data-focus="true"]')).toContainText('export function total');
  await expect(page.getByTestId('interior')).toContainText('analyzed in the browser');
  await expect(page.getByTestId('floor-head')).toContainText('total');
  await expect(page.getByTestId('tracks-code').locator('.tc-station[data-kind="loop"]')).toHaveCount(1);
  await expect(page.getByTestId('station-card')).toContainText('cents');
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------------------------------------ games

interface GameHandle {
  siege: {
    useGame: { getState: () => Record<string, unknown> & { phase: string; season: { days: number; towers: unknown[]; threats: { building: number }[]; users: number; sprint: number } | null; board: { inFront: number[]; candidates: number[] } | null; raid: { defense: { towers: { host: number }[]; walls: number[] } } | null; live: { budget: number; t: number } | null } };
    currentBattle: () => { bugs: { id: number; kind: string; phase: string; x: number; z: number }[]; result: () => { hotfixes: number } } | null;
    autoPlanSprint: () => void;
    startRelease: () => void;
    skipBattle: () => void;
    continueSeason: () => void;
  };
  useApp: { getState: () => { hover: { building: number } | null } };
}

async function game<T>(page: Page, fn: (a: GameHandle) => T): Promise<T> {
  return page.evaluate(`(${fn.toString()})(window.__gitadelApp)`) as Promise<T>;
}

/** Clicks the first of the given buildings whose roof is under the cursor (not hidden behind a taller one or a panel). */
async function clickBuilding(page: Page, candidates: number[]): Promise<number> {
  for (const b of candidates) {
    const p = await page.evaluate((i) => (window as unknown as { __gitadel: { buildingScreenPos: (b: number) => { x: number; y: number } | null } }).__gitadel.buildingScreenPos(i), b);
    if (!p || p.x < 20 || p.y < 20 || p.x > 1580 || p.y > 880) continue;
    await page.mouse.move(p.x, p.y + 4);
    await page.waitForTimeout(150);
    const hovered = await game(page, (a) => a.useApp.getState().hover?.building ?? -1);
    if (hovered === b) {
      await page.mouse.click(p.x, p.y + 4);
      return b;
    }
  }
  throw new Error('no candidate building was clickable');
}

test('siege: plan a sprint with cards on the map, release, hotfix a bug live and read the debrief', async ({ page }) => {
  const errors = await boot(page);
  await page.getByTestId('open-siege').click();
  await expect(page.getByTestId('siege-intro')).toBeVisible();
  await expect(page.getByTestId('hud')).toBeHidden();
  await page.getByTestId('siege-start').click();
  await expect(page.getByTestId('siege-intel')).toBeVisible();
  await expect(page.getByTestId('game-banner')).toContainText('Off-by-one Imp');
  await expect(page.getByTestId('game-days')).toContainText('6');
  // locked cards say when they unlock
  await expect(page.getByTestId('card-integration')).toBeDisabled();
  // build a unit tower on a threatened file by clicking it in the city, then teach it the edge cases
  const threatened = await game(page, (a) => [...new Set(a.siege.useGame.getState().season!.threats.map((t) => t.building))]);
  await page.getByTestId('card-unit').click();
  const host = await clickBuilding(page, threatened);
  await expect(page.getByTestId('game-days')).toContainText('5');
  await expect(page.getByTestId('game-building')).toContainText('Unit tests');
  await page.getByTestId('card-boundary').click();
  await clickBuilding(page, [host]);
  await expect(page.getByTestId('game-days')).toContainText('4');
  await expect(page.getByTestId('siege-forecast')).toContainText('✓ ');
  // ship the roadmap ticket quickly: users now, fresh bugs later
  await page.getByTestId('siege-ship').first().click();
  const threatsBefore = await game(page, (a) => a.siege.useGame.getState().season!.threats.length);
  await page.getByTestId('ship-quick').click();
  await expect(page.getByTestId('siege-ticket').first()).toContainText('shipped quick');
  expect(await game(page, (a) => a.siege.useGame.getState().season!.threats.length)).toBeGreaterThan(threatsBefore);
  // release: night falls and the bugs walk
  await page.getByTestId('siege-release').click();
  await expect(page.getByTestId('siege-live')).toBeVisible();
  await expect(page.getByTestId('game-oncall')).toContainText('3');
  await expect.poll(() => game(page, (a) => a.siege.currentBattle()?.bugs.filter((b) => b.phase === 'walk').length ?? 0), { timeout: 20_000 }).toBeGreaterThan(0);
  await page.screenshot({ path: 'test-results/siege-release.png' });
  // pause, zap a walking bug with a hotfix, resume
  await page.getByTestId('siege-pause').click();
  await page.getByTestId('card-hotfix').click();
  const target = await page.evaluate(() => {
    const w = window as unknown as { __gitadelApp: GameHandle; __gitadel: { worldToScreen: (x: number, y: number, z: number) => { x: number; y: number } } };
    const bug = w.__gitadelApp.siege.currentBattle()!.bugs.find((b) => b.phase === 'walk')!;
    return w.__gitadel.worldToScreen(bug.x, 1, bug.z);
  });
  await page.mouse.click(target.x, target.y);
  await expect(page.getByTestId('game-oncall')).toContainText('2');
  expect(await game(page, (a) => a.siege.currentBattle()!.result().hotfixes)).toBe(1);
  await page.getByTestId('siege-pause').click();
  await page.getByTestId('siege-skip').click();
  const debrief = page.getByTestId('siege-debrief');
  await expect(debrief).toContainText('Release 1 of 5');
  await expect(debrief).toContainText('hatched');
  await page.screenshot({ path: 'test-results/siege-debrief.png' });
  await page.getByTestId('siege-continue').click();
  await expect(page.getByTestId('game-banner')).toContainText('Sprint 2');
  await expect(page.getByTestId('card-branches')).toBeEnabled();
  // leave: the city tools come back
  await page.getByTestId('game-exit').click();
  await expect(page.getByTestId('hud')).toBeVisible();
  await expect(page.getByTestId('game')).toBeHidden();
  expect(errors).toEqual([]);
});

test('siege: a whole season ends with stars and a real test plan', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?preset=small&seed=7&siege=11');
  await expect(page.getByTestId('siege-intro')).toBeVisible({ timeout: 90_000 });
  await page.getByTestId('siege-start').click();
  for (let k = 0; k < 5; k++) {
    await game(page, (a) => a.siege.autoPlanSprint());
    await page.getByTestId('siege-release').click();
    await page.getByTestId('siege-skip').click();
    await page.getByTestId('siege-continue').click();
  }
  const end = page.getByTestId('siege-end');
  await expect(end).toBeVisible();
  await expect(end.locator('.g-star--on')).not.toHaveCount(0);
  await expect(end).toContainText('5/5');
  await page.getByTestId('siege-show-plan').click();
  await expect(page.getByTestId('siege-plan')).toContainText('# Test plan');
  await expect(page.getByTestId('siege-plan')).toContainText('unit tests');
  await page.screenshot({ path: 'test-results/siege-end.png' });
  // the best result is remembered for this city
  await page.getByTestId('siege-again').click();
  await expect(page.getByTestId('siege-intro')).toContainText('Best here');
  expect(errors).toEqual([]);
});

test('raid: deploy troops where the tests are thin and break production', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?preset=small&seed=7&raid=3');
  await expect(page.getByTestId('raid-intro')).toBeVisible({ timeout: 90_000 });
  await page.getByTestId('raid-start').click();
  await expect(page.getByTestId('raid-troops')).toBeVisible();
  await expect(page.getByTestId('raid-army')).toContainText('15');
  const open = await game(page, (a) => {
    const g = a.siege.useGame.getState();
    const guarded = new Set([...g.raid!.defense.towers.map((t) => t.host), ...g.raid!.defense.walls]);
    return g.board!.inFront.filter((b) => !guarded.has(b));
  });
  await page.getByTestId('troop-golem').click();
  await clickBuilding(page, open);
  await expect(page.getByTestId('raid-army')).toContainText('11');
  await page.getByTestId('troop-imp').click();
  await clickBuilding(page, open);
  await expect(page.getByTestId('raid-army')).toContainText('10');
  await expect.poll(() => game(page, (a) => a.siege.currentBattle()?.bugs.length ?? 0), { timeout: 10_000 }).toBeGreaterThan(1);
  await page.getByTestId('raid-skip').click();
  const end = page.getByTestId('raid-end');
  await expect(end).toBeVisible();
  await expect(end).toContainText('Weak spots');
  await expect(page.getByTestId('raid-damage')).toContainText('% production down');
  await page.screenshot({ path: 'test-results/raid-end.png' });
  // switch sides
  await page.getByTestId('raid-to-siege').click();
  await expect(page.getByTestId('siege-intro')).toBeVisible();
  expect(errors).toEqual([]);
});

test('games: sound can be muted and stays muted', async ({ page }) => {
  await boot(page);
  await page.getByTestId('open-raid').click();
  await expect(page.getByTestId('raid-intro')).toBeVisible();
  const before = await page.getByTestId('game-sound').textContent();
  await page.getByTestId('game-sound').click();
  await expect(page.getByTestId('game-sound')).not.toHaveText(before ?? '');
  const stored = await page.evaluate(() => localStorage.getItem('gitadel.sound.v1'));
  expect(stored).toBe(before === '🔊' ? 'off' : 'on');
  await page.getByTestId('game-help').click();
  await expect(page.getByTestId('game-guide')).toContainText('Ripple Golem');
});

test('siege: hotkeys pick cards, the sentinel goes straight to the Town Hall, Space releases', async ({ page }) => {
  await boot(page);
  await page.getByTestId('open-siege').click();
  await page.getByRole('button', { name: /Veteran/ }).click();
  await page.getByTestId('siege-start').click();
  await expect(page.getByTestId('game-days')).toContainText('7');
  await page.keyboard.press('1');
  await expect(page.getByTestId('card-unit')).toHaveClass(/g-cardbtn--armed/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('card-unit')).not.toHaveClass(/g-cardbtn--armed/);
  await page.getByTestId('card-e2e').click();
  await expect(page.getByTestId('game-days')).toContainText('4');
  expect(await game(page, (a) => (a.siege.useGame.getState().season!.towers as { kind: string }[]).map((t) => t.kind))).toEqual(['e2e']);
  await page.keyboard.press(' ');
  await expect(page.getByTestId('siege-live')).toBeVisible();
});

test('games: loading another city ends the game cleanly', async ({ page }) => {
  const errors = await boot(page);
  await page.getByTestId('open-siege').click();
  await page.getByTestId('siege-start').click();
  await expect(page.getByTestId('siege-intel')).toBeVisible();
  await page.evaluate(() => (window as unknown as { __gitadelApp: { actions: { loadCity: (s: unknown) => void } } }).__gitadelApp.actions.loadCity({ kind: 'mock', preset: 'small', seed: 3 }));
  await expect(page.getByTestId('hud')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('game')).toBeHidden();
  expect(await game(page, (a) => {
    const g = a.siege.useGame.getState();
    return g.mode === null && g.board === null && g.season === null && a.siege.currentBattle() === null;
  })).toBe(true);
  expect(errors).toEqual([]);
});
