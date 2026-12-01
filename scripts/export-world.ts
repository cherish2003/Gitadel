/** Export the committed HEAD of a local Git repository as a Genesis world. */
import { execFileSync } from 'node:child_process';
import { basename, resolve } from 'node:path';
import { analyzeRepository, type SnapshotFile } from '../src/analyzer';
import { parseWorld } from '../src/contract/world';
import { nodeGrammarLoader } from '../server/grammars';
import { ParserPool } from '../src/analyzer/parser';

const cwd = resolve(process.argv[2] ?? '.');
const git = (...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { maxBuffer: 32 * 1024 * 1024 });
const root = git('rev-parse', '--show-toplevel').toString().trimEnd();
const revision = git('rev-parse', '--verify', 'HEAD^{commit}').toString().trim();
const generatedAt = new Date().toISOString();
const files: SnapshotFile[] = [];
let budget = 16 * 1024 * 1024;
// Read raw committed objects, never follow worktree symlinks or execute checkout filters.
for (const entry of git('ls-tree', '--full-tree', '-r', '-l', '-z', revision).toString().split('\0')) {
  if (!entry) continue;
  const tab = entry.indexOf('\t');
  const [mode, type, oid, length] = entry.slice(0, tab).trim().split(/\s+/);
  if (type !== 'blob') continue;
  const file: SnapshotFile = { path: entry.slice(tab + 1), size: Number(length) };
  if ((mode === '100644' || mode === '100755') && file.size <= 512_000 && file.size <= budget) {
    const bytes = git('cat-file', 'blob', oid);
    budget -= bytes.length;
    if (!bytes.includes(0)) file.text = bytes.toString('utf8');
  }
  files.push(file);
}
const parsers = await ParserPool.create(nodeGrammarLoader);
try {
  const { world } = await analyzeRepository({ owner: 'local', name: basename(root), defaultBranch: 'HEAD', headSha: revision, generatedAt, files }, { parsers });
  process.stdout.write(JSON.stringify(parseWorld(world)) + '\n');
} finally {
  parsers.dispose();
}
