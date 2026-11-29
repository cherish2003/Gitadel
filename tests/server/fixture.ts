import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { git } from '../../server/git';

const commitEnv = (iso: string, name: string, email: string) => ({
  GIT_AUTHOR_DATE: iso,
  GIT_COMMITTER_DATE: iso,
  GIT_AUTHOR_NAME: name,
  GIT_AUTHOR_EMAIL: email,
  GIT_COMMITTER_NAME: name,
  GIT_COMMITTER_EMAIL: email,
});

async function write(root: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

/**
 * A small TypeScript repository with three commits (add, modify + add test, delete), for clone/history tests.
 * Returns its directory and file:// URL (shallow clones of local repositories need a URL).
 */
export async function makeRepo(root: string): Promise<{ dir: string; url: string }> {
  const dir = join(root, 'origin');
  await mkdir(dir, { recursive: true });
  await git(['init', '-q', '-b', 'main'], { cwd: dir });
  await write(dir, {
    'package.json': '{ "name": "tiny" }\n',
    'src/money.ts': 'export const cents = (n: number) => Math.round(n * 100) / 100;\n',
    'src/cart.ts': "import { cents } from './money';\n\nexport function total(prices: number[]) {\n  let sum = 0;\n  for (const p of prices) sum += p;\n  return cents(sum);\n}\n",
    'src/old.ts': 'export const legacy = 1;\n',
  });
  await git(['add', '-A'], { cwd: dir });
  await git(['commit', '-q', '-m', 'first city'], { cwd: dir, env: commitEnv('2024-11-01T10:00:00Z', 'Ada', '1+ada@users.noreply.github.com') });
  await write(dir, {
    'src/cart.ts':
      "import { cents } from './money';\n\nexport function total(prices: number[], coupon?: string) {\n  let sum = 0;\n  for (const p of prices) {\n    if (p < 0) throw new Error('negative');\n    sum += p;\n  }\n  // TODO: more coupons\n  return cents(coupon === 'HALF' ? sum / 2 : sum);\n}\n",
    'src/cart.test.ts': "import { total } from './cart';\n\nit('adds', () => {\n  if (total([1, 2]) !== 3) throw new Error('bad');\n});\n",
  });
  await git(['add', '-A'], { cwd: dir });
  await git(['commit', '-q', '-m', 'coupons and a test'], { cwd: dir, env: commitEnv('2024-12-01T10:00:00Z', 'Bob', 'bob@example.com') });
  await git(['rm', '-q', 'src/old.ts'], { cwd: dir });
  await git(['commit', '-q', '-m', 'remove legacy'], { cwd: dir, env: commitEnv('2024-12-15T10:00:00Z', 'Ada', '1+ada@users.noreply.github.com') });
  return { dir, url: pathToFileURL(dir).href };
}
