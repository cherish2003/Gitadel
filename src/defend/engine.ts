import type { Check, Level, Mutant, RunResult, Train, Value } from './types';

/** Executions of instrumented lines before a run counts as an endless loop. */
const HIT_BUDGET = 100_000;

class OutOfFuel extends Error {}

export function splitSource(source: string): string[] {
  return source.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
}

/** Applies a one-line edit (a goblin or the shipped bug): the first `from` on that line becomes `to`. */
export function applyEdit(source: string, edit: { line: number; from: string; to: string }): string {
  const lines = splitSource(source);
  const text = lines[edit.line - 1];
  const at = text === undefined ? -1 : text.indexOf(edit.from);
  if (at < 0) throw new Error(`"${edit.from}" is not on line ${edit.line}`);
  lines[edit.line - 1] = text.slice(0, at) + edit.to + text.slice(at + edit.from.length);
  return lines.join('\n');
}

/**
 * Line instrumentation: `__hit(L);` in front of every line where a statement starts; `} else if (` lines count
 * inside their condition. Levels keep one statement per line and braces on every block, so this is exact.
 */
export function instrument(source: string, statementLines: readonly number[]): string {
  const lines = splitSource(source);
  for (const L of statementLines) {
    const text = lines[L - 1];
    if (text === undefined) continue;
    const indent = text.match(/^\s*/)![0];
    const body = text.slice(indent.length);
    if (/^(\}\s*)?else\s+if\s*\(/.test(body)) lines[L - 1] = text.replace(/if\s*\(/, `if (__hit(${L}), `);
    else if (/^(\}|case\b|default\b|else\b)/.test(body)) continue;
    else lines[L - 1] = `${indent}__hit(${L}); ${body}`;
  }
  return lines.join('\n');
}

const clone = (v: Value): Value => (v === null || typeof v !== 'object' ? v : (JSON.parse(JSON.stringify(v)) as Value));

/**
 * Runs the instrumented function once. Level code is ours and inputs come from cards, so it runs in-process;
 * a hit budget stops goblins that loop forever.
 */
export function runCase(code: string, fn: string, args: readonly Value[], span: { first: number; last: number; lines: number }): RunResult {
  const hits: (number | null)[] = new Array(span.lines).fill(null);
  let fuel = HIT_BUDGET;
  const hit = (l: number) => {
    hits[l - 1] = (hits[l - 1] ?? 0) + 1;
    if (--fuel < 0) throw new OutOfFuel();
  };
  let f: (...a: Value[]) => unknown;
  try {
    f = new Function('__hit', `"use strict";\n${code}\nreturn ${fn};`)(hit) as (...a: Value[]) => unknown;
  } catch (err) {
    return { error: `does not compile: ${(err as Error).message}`, hits };
  }
  hits[span.first - 1] = 1;
  try {
    const value = f(...args.map(clone));
    hits[span.last - 1] = 1;
    return { value: value === undefined ? null : (value as Value), hits };
  } catch (err) {
    if (err instanceof OutOfFuel) return { error: 'never finished (an endless loop)', timeout: true, hits };
    return { error: err instanceof Error ? err.message : String(err), hits };
  }
}

/** Exact equality (numbers too: rounding is behaviour); -0 equals 0. */
export function sameValue(a: Value | undefined, b: Value | undefined): boolean {
  if (typeof a === 'number' && typeof b === 'number') return a === b || (Number.isNaN(a) && Number.isNaN(b));
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function passes(check: Check, r: RunResult): boolean {
  if (check.kind === 'throws') return r.error !== undefined && !r.timeout;
  return r.error === undefined && sameValue(r.value, check.value);
}

export interface Compiled {
  level: Level;
  statementLines: number[];
  first: number;
  last: number;
  lines: number;
  /** The correct code (the spec), the code the player sees, and every goblin, instrumented. */
  reference: string;
  shipped: string;
  shippedSource: string;
  mutants: { mutant: Mutant; code: string }[];
}

/** Instruments a level once: the correct code, the shipped code (with its real bug, if any) and every goblin. */
export function compileLevel(level: Level, statementLines: number[], span: { first: number; last: number }): Compiled {
  const shippedSource = level.bug ? applyEdit(level.source, level.bug) : level.source;
  return {
    level,
    statementLines,
    first: span.first,
    last: span.last,
    lines: splitSource(level.source).length,
    reference: instrument(level.source, statementLines),
    shipped: instrument(shippedSource, statementLines),
    shippedSource,
    mutants: level.mutants.map((m) => ({ mutant: m, code: instrument(applyEdit(level.source, m), statementLines) })),
  };
}

export interface TrainReport {
  /** Passes on the correct code: the expectation matches the spec. False = a false alarm. */
  trusted: boolean;
  /** The run on the code the player sees. */
  shipped: RunResult;
  passesShipped: boolean;
  /** Trusted, yet fails on the shipped code: it caught the real bug. */
  caughtBug: boolean;
  /** Goblins this train caught. */
  caught: string[];
}

export interface GoblinReport {
  mutant: Mutant;
  /** Indices of the trains that caught it. */
  caughtBy: number[];
  /** Some train ran the goblin's line. */
  reached: boolean;
}

export interface Evaluation {
  trains: TrainReport[];
  goblins: GoblinReport[];
  /** Hits per line over all trains, on the shipped code. */
  hits: (number | null)[];
  falseAlarms: number;
  bugFound: boolean;
}

/** Runs every train on the correct code, the shipped code and every goblin. */
export function evaluate(c: Compiled, trains: readonly Train[]): Evaluation {
  const span = { first: c.first, last: c.last, lines: c.lines };
  const fn = c.level.fn;
  const hits: (number | null)[] = new Array(c.lines).fill(null);
  const reports: TrainReport[] = trains.map((t) => {
    const ref = runCase(c.reference, fn, t.args, span);
    const shipped = runCase(c.shipped, fn, t.args, span);
    shipped.hits.forEach((h, i) => {
      if (h !== null) hits[i] = (hits[i] ?? 0) + h;
    });
    const trusted = passes(t.check, ref);
    const passesShipped = passes(t.check, shipped);
    return { trusted, shipped, passesShipped, caughtBug: !!c.level.bug && trusted && !passesShipped, caught: [] };
  });
  const goblins: GoblinReport[] = c.mutants.map(({ mutant, code }) => {
    const caughtBy: number[] = [];
    trains.forEach((t, i) => {
      if (!reports[i].trusted) return;
      if (!passes(t.check, runCase(code, fn, t.args, span))) {
        caughtBy.push(i);
        reports[i].caught.push(mutant.id);
      }
    });
    return { mutant, caughtBy, reached: (hits[mutant.line - 1] ?? 0) > 0 };
  });
  return { trains: reports, goblins, hits, falseAlarms: reports.filter((r) => !r.trusted).length, bugFound: reports.some((r) => r.caughtBug) };
}

/** What the code the player sees returns for these inputs (the "copy the current output" shortcut). */
export function currentOutput(c: Compiled, args: readonly Value[]): Check {
  const r = runCase(c.shipped, c.level.fn, args, { first: c.first, last: c.last, lines: c.lines });
  return r.error !== undefined ? { kind: 'throws' } : { kind: 'returns', value: r.value ?? null };
}

/** Every combination of one card per parameter. */
export function combinations(level: Level): number[][] {
  let out: number[][] = [[]];
  for (const p of level.params) out = out.flatMap((prefix) => p.cards.map((_, i) => [...prefix, i]));
  return out;
}

export const argsOf = (level: Level, cards: readonly number[]): Value[] => cards.map((k, i) => level.params[i].cards[k].value);

/**
 * The fewest trains (greedy set cover over all card combinations, each with the correct expectation) that catch
 * every catchable goblin, light every given line and, for real-bug levels, catch the bug. Used to check levels and
 * to tell the player how many trains are enough.
 */
export function solve(c: Compiled, mustRun: readonly number[] = []): { trains: Train[]; uncatchable: string[] } {
  const span = { first: c.first, last: c.last, lines: c.lines };
  const options = combinations(c.level).map((cards) => {
    const args = argsOf(c.level, cards);
    const ref = runCase(c.reference, c.level.fn, args, span);
    const check: Check = ref.error !== undefined ? { kind: 'throws' } : { kind: 'returns', value: ref.value ?? null };
    const covers = new Set<string>();
    for (const { mutant, code } of c.mutants) if (!passes(check, runCase(code, c.level.fn, args, span))) covers.add(`g:${mutant.id}`);
    const shipped = runCase(c.shipped, c.level.fn, args, span);
    for (const l of mustRun) if ((shipped.hits[l - 1] ?? 0) > 0) covers.add(`l:${l}`);
    if (c.level.bug && !passes(check, shipped)) covers.add('bug');
    return { train: { args, cards, check } as Train, covers };
  });
  const universe = new Set(options.flatMap((o) => [...o.covers]));
  const uncatchable = c.level.mutants.map((m) => m.id).filter((id) => !universe.has(`g:${id}`));
  const left = new Set(universe);
  const chosen: Train[] = [];
  while (left.size) {
    let best = options[0];
    let gain = -1;
    for (const o of options) {
      let g = 0;
      for (const k of o.covers) if (left.has(k)) g++;
      if (g > gain) {
        gain = g;
        best = o;
      }
    }
    if (gain <= 0) break;
    chosen.push(best.train);
    for (const k of best.covers) left.delete(k);
  }
  return { trains: chosen, uncatchable };
}

const lit = (v: Value): string => JSON.stringify(v);

/** The trains as a real test file (Vitest / Jest syntax). */
export function testFile(level: Level, trains: readonly Train[]): string {
  const lines = [`import { describe, expect, it } from 'vitest';`, `import { ${level.fn} } from './${level.fn}';`, '', `describe('${level.fn}', () => {`];
  for (const t of trains) {
    const name = t.cards.map((k, i) => level.params[i].cards[k].label).join(', ');
    const call = `${level.fn}(${t.args.map(lit).join(', ')})`;
    lines.push(`  it('${name.replace(/'/g, "\\'")}', () => {`);
    if (t.check.kind === 'throws') lines.push(`    expect(() => ${call}).toThrow();`);
    else lines.push(`    expect(${call}).${t.check.value !== null && typeof t.check.value === 'object' ? 'toEqual' : 'toBe'}(${lit(t.check.value)});${t.snapshot ? ' // copied from the output' : ''}`);
    lines.push('  });');
  }
  lines.push('});');
  return lines.join('\n');
}
