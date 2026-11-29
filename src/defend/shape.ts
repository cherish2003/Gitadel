import type { FileDetailSymbol } from '../contract';
import type { Compiled } from './engine';

/** A level parsed by the analyzer: its function with control flow (drawn as tracks) and the instrumented code. */
export interface LevelShape {
  symbol: FileDetailSymbol;
  source: string[];
  compiled: Compiled;
}

/**
 * Stations a run can light, each with an instrumented line inside it (entry, exit and unreachable stations
 * excluded). The second star needs all of them to run.
 */
export function stationTargets(shape: LevelShape): { node: string; line: number }[] {
  const stmts = new Set(shape.compiled.statementLines);
  const out: { node: string; line: number }[] = [];
  for (const n of shape.symbol.cfg?.nodes ?? []) {
    if (n.kind === 'entry' || n.kind === 'exit' || n.dead) continue;
    for (let l = n.lines[0]; l <= n.lines[1]; l++) {
      if (stmts.has(l)) {
        out.push({ node: n.id, line: l });
        break;
      }
    }
  }
  return out;
}
