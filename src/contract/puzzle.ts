import { z } from 'zod';
import { FileDetailSchema } from './schema';
import { validateFileDetail } from './validate';

/**
 * Training puzzles (contract 1.2). A backend mines them from the repository's history — a bug fix becomes a Bug
 * Hunt, a pull request a Blast Radius — and serves them as a PuzzleSet at `repo.puzzlesUrl`. Every puzzle carries
 * its own answer, so the engine can grade the player without trusting anyone's opinion.
 */

export const PUZZLE_KINDS = ['bug-hunt', 'blast-radius'] as const;
export const PUZZLE_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
/** Bug patterns a Bug Hunt can teach (the kind of mistake the fix corrected). */
export const BUG_PATTERNS = ['flipped-condition', 'off-by-one', 'skipped-item', 'wrong-operator', 'missing-await', 'wrong-return'] as const;
/** edit = which buildings must be edited; tests = which test files must run. */
export const BLAST_QUESTIONS = ['edit', 'tests'] as const;

const line = z.number().int().min(1);

export const StackFrameSchema = z.object({
  /** File id when the frame points into the repository. */
  fileId: z.string().optional(),
  path: z.string(),
  symbol: z.string().optional(),
  line: line.optional(),
});

export const BugReportSchema = z.object({
  title: z.string().min(1),
  body: z.string().default(''),
  /** Error or assertion message of the failing run. */
  error: z.string().optional(),
  /** Innermost frame first. Empty for hard puzzles. */
  stack: z.array(StackFrameSchema).default([]),
  failingTest: z.object({ name: z.string().min(1), fileId: z.string().optional(), path: z.string().optional(), line: line.optional() }).optional(),
});

export const BugHuntSchema = z.object({
  /** The answer: file, function and (when known) control-flow node the fix changed. */
  fileId: z.string().min(1),
  symbolId: z.string().min(1),
  nodeId: z.string().optional(),
  /** First line the fix changed. */
  line,
  pattern: z.enum(BUG_PATTERNS).optional(),
  report: BugReportSchema,
  /** Lines of the answer file that the failing test executed. */
  failingTrace: z.array(line).default([]),
  /** The fix, revealed at the end: buggy text and its replacement per line. */
  fix: z.array(z.object({ line, before: z.string(), after: z.string() })).min(1),
  /** The answer file as it was before the fix. When absent, the app loads its detail and swaps in `fix[].before`. */
  detail: FileDetailSchema.optional(),
});

export const BlastRadiusSchema = z.object({
  /** The building that changes (the epicenter). */
  fileId: z.string().min(1),
  question: z.enum(BLAST_QUESTIONS),
  /** What changes, in plain words. */
  change: z.string().min(1),
  /** File ids inside the blast radius, excluding the epicenter. */
  answer: z.array(z.string()).min(1),
  /** How many dependency probes the player may spend. */
  probes: z.number().int().min(0),
});

const base = {
  id: z.string().min(1),
  title: z.string().min(1),
  difficulty: z.enum(PUZZLE_DIFFICULTIES),
  /** Puzzle strength on the Elo scale; derived from the difficulty when absent. */
  rating: z.number().optional(),
  /** Shown after the reveal: the pattern or principle the puzzle teaches. */
  lesson: z.string().default(''),
  /** history = mined from a real fix or pull request; graph = derived from the dependency graph; synthetic = mock. */
  origin: z
    .object({ kind: z.enum(['history', 'graph', 'synthetic']), sha: z.string().optional(), url: z.string().optional() })
    .default({ kind: 'synthetic' }),
};

export const BugHuntPuzzleSchema = z.object({ ...base, kind: z.literal('bug-hunt'), bugHunt: BugHuntSchema });
export const BlastRadiusPuzzleSchema = z.object({ ...base, kind: z.literal('blast-radius'), blastRadius: BlastRadiusSchema });
export const PuzzleSchema = z.discriminatedUnion('kind', [BugHuntPuzzleSchema, BlastRadiusPuzzleSchema]);

export const PuzzleSetSchema = z.object({
  schemaVersion: z.string().regex(/^1\.\d+$/, 'Unsupported schemaVersion (engine supports 1.x)'),
  puzzles: z.array(PuzzleSchema),
});

export type PuzzleKind = (typeof PUZZLE_KINDS)[number];
export type PuzzleDifficulty = (typeof PUZZLE_DIFFICULTIES)[number];
export type BugPattern = (typeof BUG_PATTERNS)[number];
export type BlastQuestion = (typeof BLAST_QUESTIONS)[number];
export type StackFrame = z.infer<typeof StackFrameSchema>;
export type BugReport = z.infer<typeof BugReportSchema>;
export type BugHuntPuzzle = z.infer<typeof BugHuntPuzzleSchema>;
export type BlastRadiusPuzzle = z.infer<typeof BlastRadiusPuzzleSchema>;
export type Puzzle = z.infer<typeof PuzzleSchema>;
export type PuzzleSet = z.infer<typeof PuzzleSetSchema>;
export type PuzzleSetInput = z.input<typeof PuzzleSetSchema>;

export interface PuzzleValidationResult {
  ok: boolean;
  puzzles: Puzzle[];
  errors: string[];
  warnings: string[];
}

/**
 * Validates a PuzzleSet against the loaded city. A broken puzzle is dropped with a warning rather than failing the
 * whole set; references to unknown files are removed (or drop the puzzle when they are its answer).
 */
export function validatePuzzleSet(input: unknown, ctx: { fileIds: Set<string> }): PuzzleValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const envelope = z.object({ schemaVersion: PuzzleSetSchema.shape.schemaVersion, puzzles: z.array(z.unknown()) }).safeParse(input);
  if (!envelope.success) {
    for (const i of envelope.error.issues) errors.push(`${i.path.map(String).join('.') || '(root)'}: ${i.message}`);
    return { ok: false, puzzles: [], errors, warnings };
  }
  const puzzles: Puzzle[] = [];
  const ids = new Set<string>();
  envelope.data.puzzles.forEach((raw, i) => {
    const parsed = PuzzleSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      warnings.push(`puzzles.${i}: ${first.path.map(String).join('.')}: ${first.message}; dropped`);
      return;
    }
    const p = parsed.data;
    if (ids.has(p.id)) {
      warnings.push(`puzzles.${i}: duplicate id "${p.id}"; dropped`);
      return;
    }
    if (p.kind === 'bug-hunt') {
      const bh = p.bugHunt;
      if (!ctx.fileIds.has(bh.fileId)) {
        warnings.push(`${p.id}: answer file "${bh.fileId}" is not in the city; dropped`);
        return;
      }
      for (const f of bh.report.stack) if (f.fileId && !ctx.fileIds.has(f.fileId)) f.fileId = undefined;
      if (bh.report.failingTest?.fileId && !ctx.fileIds.has(bh.report.failingTest.fileId)) bh.report.failingTest.fileId = undefined;
      if (bh.detail) {
        const v = validateFileDetail(bh.detail, { fileId: bh.fileId });
        if (!v.ok || !v.detail) {
          warnings.push(`${p.id}: embedded detail is invalid (${v.errors[0] ?? 'unknown error'}); dropped`);
          return;
        }
        bh.detail = v.detail;
        const n = v.detail.lineCount;
        if (bh.line > n || bh.fix.some((f) => f.line > n)) {
          warnings.push(`${p.id}: the fix points past the end of the file; dropped`);
          return;
        }
        bh.failingTrace = bh.failingTrace.filter((l) => l <= n);
      }
    } else {
      const br = p.blastRadius;
      if (!ctx.fileIds.has(br.fileId)) {
        warnings.push(`${p.id}: epicenter "${br.fileId}" is not in the city; dropped`);
        return;
      }
      const before = br.answer.length;
      br.answer = [...new Set(br.answer)].filter((id) => id !== br.fileId && ctx.fileIds.has(id));
      if (br.answer.length !== before) warnings.push(`${p.id}: ${before - br.answer.length} answer entries are unknown or duplicates; removed`);
      if (!br.answer.length) {
        warnings.push(`${p.id}: empty blast radius; dropped`);
        return;
      }
    }
    ids.add(p.id);
    puzzles.push(p);
  });
  return { ok: true, puzzles, errors, warnings };
}
