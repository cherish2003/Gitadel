import type { Puzzle } from '../contract';
import type { BlastScore, PuzzleScore, Verdict } from './score';

const KIND_NAME = { 'bug-hunt': 'Bug Hunt', 'blast-radius': 'Blast Radius' } as const;
const VERDICT_SQUARE: Record<Verdict, string> = { exact: '🟩', function: '🟨', file: '🟧', wrong: '⬛' };

/** Spoiler-free result card for sharing, Wordle style. */
export function shareText(p: Puzzle, s: PuzzleScore, ctx: { repo: string; verdicts?: Verdict[]; hints: number; url?: string }): string {
  const lines = [`Gitadel · ${KIND_NAME[p.kind]} · ${p.difficulty}`, `${ctx.repo} · ${p.id}`];
  if (p.kind === 'bug-hunt') {
    const v = ctx.verdicts ?? [];
    const at = v.indexOf('exact');
    lines.push(`🐞 ${v.map((x) => VERDICT_SQUARE[x]).join('')} ${at >= 0 ? `found on guess ${at + 1}` : 'escaped'}`);
  } else {
    const b = s as BlastScore;
    const squares = '🟩'.repeat(b.hits.length) + '⬛'.repeat(b.missed.length) + '🟥'.repeat(b.wrong.length);
    lines.push(`🎯 ${[...squares].slice(0, 16).join('')} ${b.hits.length}/${b.hits.length + b.missed.length} found`);
  }
  lines.push(`Score ${s.score}/100 ${'★'.repeat(s.stars)}${'☆'.repeat(3 - s.stars)}${ctx.hints ? ` · ${ctx.hints} hint${ctx.hints === 1 ? '' : 's'}` : ''}`);
  if (ctx.url) lines.push(ctx.url);
  return lines.join('\n');
}
