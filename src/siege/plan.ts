import { functionFor, type Board } from './board';
import { BUGS, type BugKind } from './content';
import type { SeasonState } from './season';

const PERK_WORK = {
  boundary: 'boundary values (0, 1, the last item, one past the end)',
  branches: 'one test per branch, every condition both ways',
  regression: 'a regression test that pins the last bug fixed here',
} as const;

/**
 * The season as real work: every defense the player built, written as the test, type or refactoring task it stands
 * for, with the file and the function most likely to need it. Markdown, ready for an issue.
 */
export function testPlan(board: Board, s: SeasonState): string {
  const data = board.data;
  const path = (b: number) => `\`${data.files.paths[b]}\``;
  const fn = (b: number, kind: BugKind) => {
    const f = functionFor(data, b, kind);
    return f ? ` — start with \`${f.name}()\` (lines ${f.start}–${f.end})` : '';
  };
  const lines: string[] = [];
  lines.push(`# Test plan: ${data.repo.name} · ${board.frontName}`);
  lines.push('');
  lines.push('Built in Gitadel Siege. Each item is a defense from the game, written as the real work it stands for.');
  const tests: string[] = [];
  for (const t of s.towers) {
    if (t.kind === 'unit') {
      const focus = t.perks.map((p) => PERK_WORK[p]);
      const kind: BugKind = t.perks.includes('branches') ? 'flipper' : t.perks.includes('regression') ? 'zombie' : 'imp';
      tests.push(`- [ ] ${path(t.host)}: unit tests${focus.length ? `, covering ${focus.join('; ')}` : ''}${fn(t.host, kind)}`);
    } else if (t.kind === 'integration') {
      const deps = board.imports(t.host).slice(0, 4).map(path);
      tests.push(`- [ ] ${path(t.host)}: integration test with its real dependencies${deps.length ? ` (${deps.join(', ')})` : ''}`);
    } else tests.push(`- [ ] ${path(t.host)}: an end-to-end smoke test through the entry point`);
  }
  if (tests.length) lines.push('', '## Tests', ...tests);
  if (s.walls.length) lines.push('', '## Types and validation', ...s.walls.map((b) => `- [ ] ${path(b)}: add types or validate inputs at the boundary${fn(b, 'wraith')}`));
  const refactors = Object.entries(s.refactors).filter(([, n]) => n > 0);
  if (refactors.length) {
    lines.push('', '## Refactoring');
    for (const [b] of refactors) {
      const i = Number(b);
      lines.push(`- [ ] ${path(i)}: simplify (complexity ${Math.round(data.files.complexity[i])}, debt ${Math.round(data.files.debt[i])})${fn(i, 'flipper')}`);
    }
  }
  const escaped = new Map<number, BugKind[]>();
  for (const r of s.reports) for (const e of r.result.escaped) escaped.set(e.origin, [...(escaped.get(e.origin) ?? []), e.kind]);
  if (escaped.size) {
    lines.push('', '## Where bugs got through');
    for (const [b, kinds] of [...escaped.entries()].sort((a, c) => c[1].length - a[1].length).slice(0, 10)) {
      const names = [...new Set(kinds)].map((k) => BUGS[k].name).join(', ');
      lines.push(`- ${path(b)}: ${kinds.length} escaped (${names})`);
    }
  }
  return lines.join('\n') + '\n';
}
