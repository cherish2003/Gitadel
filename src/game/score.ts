import type { BlastRadiusPuzzle, BugHuntPuzzle, PuzzleKind } from '../contract';

/** How close a Bug Hunt accusation came. */
export type Verdict = 'exact' | 'function' | 'file' | 'wrong';

export const MAX_GUESSES = 3;

/** Hint prices in points. `reveal` can be bought repeatedly. */
export const HINT_COSTS = {
  building: 20,
  function: 15,
  lens: 15,
  districts: 10,
  reveal: 15,
} as const;
export type HintId = keyof typeof HINT_COSTS;

export const HINT_LABELS: Record<HintId, string> = {
  building: 'Show the building',
  function: 'Narrow to the function',
  lens: 'Suspicion lens',
  districts: 'Show the districts',
  reveal: 'Reveal a missed building',
};

export const HINTS_FOR: Record<PuzzleKind, HintId[]> = {
  'bug-hunt': ['building', 'function', 'lens'],
  'blast-radius': ['districts', 'reveal'],
};

export interface ScoreLine {
  label: string;
  points: number;
}

export interface PuzzleScore {
  /** 0..100 */
  score: number;
  stars: 0 | 1 | 2 | 3;
  solved: boolean;
  lines: ScoreLine[];
  headline: string;
}

export interface BlastScore extends PuzzleScore {
  hits: string[];
  missed: string[];
  wrong: string[];
  precision: number;
  recall: number;
}

export function stars(score: number): 0 | 1 | 2 | 3 {
  return score >= 90 ? 3 : score >= 70 ? 2 : score >= 40 ? 1 : 0;
}

/** Grades one accusation: the exact station the fix changed, its function, its building, or nothing. */
export function judgeBugGuess(p: BugHuntPuzzle, g: { fileId: string; symbolId?: string; nodeId?: string; lines?: [number, number] }): Verdict {
  const bh = p.bugHunt;
  if (g.fileId !== bh.fileId) return 'wrong';
  if (g.symbolId !== bh.symbolId) return 'file';
  if (bh.nodeId !== undefined) return g.nodeId === bh.nodeId ? 'exact' : 'function';
  return g.lines && g.lines[0] <= bh.line && bh.line <= g.lines[1] ? 'exact' : 'function';
}

function hintLines(hints: HintId[]): ScoreLine[] {
  return hints.map((h) => ({ label: `hint · ${HINT_LABELS[h].toLowerCase()}`, points: -HINT_COSTS[h] }));
}

const sum = (lines: ScoreLine[]) => lines.reduce((s, l) => s + l.points, 0);

/** 100 / 80 / 60 for finding the station on guess 1 / 2 / 3; partial credit for the right function or building. */
export function scoreBugHunt(verdicts: Verdict[], hints: HintId[]): PuzzleScore {
  const at = verdicts.indexOf('exact');
  const lines: ScoreLine[] = [];
  if (at >= 0) lines.push({ label: at === 0 ? 'found the station on the first guess' : `found the station on guess ${at + 1}`, points: [100, 80, 60][at] ?? 60 });
  else if (verdicts.includes('function')) lines.push({ label: 'right function, wrong station', points: 30 });
  else if (verdicts.includes('file')) lines.push({ label: 'right building, wrong function', points: 15 });
  else lines.push({ label: 'the bug got away', points: 0 });
  lines.push(...hintLines(hints));
  const solved = at >= 0;
  const score = Math.max(solved ? 10 : 0, Math.min(100, sum(lines)));
  return { score, stars: stars(score), solved, lines, headline: solved ? 'Bug found' : 'Bug escaped' };
}

/**
 * F1 of the marked buildings against the true blast radius (up to 90 points), up to 10 points for probes left
 * unused (only for a mostly right prediction), minus hints.
 */
export function scoreBlastRadius(p: BlastRadiusPuzzle, marked: Iterable<string>, hints: HintId[], probesLeft: number): BlastScore {
  const answer = new Set(p.blastRadius.answer);
  const mk = new Set(marked);
  const hits = [...mk].filter((id) => answer.has(id));
  const wrong = [...mk].filter((id) => !answer.has(id));
  const missed = [...answer].filter((id) => !mk.has(id));
  const precision = mk.size ? hits.length / mk.size : 0;
  const recall = answer.size ? hits.length / answer.size : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  const lines: ScoreLine[] = [{ label: `${hits.length} of ${answer.size} found · ${wrong.length} wrong`, points: Math.round(f1 * 90) }];
  const bonus = f1 >= 0.6 ? Math.round((10 * probesLeft) / Math.max(1, p.blastRadius.probes)) : 0;
  if (bonus) lines.push({ label: `${probesLeft} probe${probesLeft === 1 ? '' : 's'} left`, points: bonus });
  lines.push(...hintLines(hints));
  const solved = missed.length === 0 && wrong.length === 0;
  const score = Math.max(0, Math.min(100, sum(lines)));
  const headline = solved ? 'Perfect prediction' : score >= 70 ? 'Good prediction' : recall >= 0.5 ? 'Partly right' : 'The ripple surprised you';
  return { score, stars: stars(score), solved, lines, headline, hits, missed, wrong, precision, recall };
}
