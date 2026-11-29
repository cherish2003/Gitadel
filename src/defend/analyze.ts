import { buildCfg, extractFacts, statementLines, type ParserPool } from '../analyzer';
import { compileLevel, splitSource } from './engine';
import type { LevelShape } from './shape';
import type { Level } from './types';

export { stationTargets, type LevelShape } from './shape';

/**
 * Parses a level with the same analyzer that reads real repositories: statement lines for the instrumentation,
 * control flow for the tracks. The tracks show the code the player sees (with its real bug, if any).
 */
export function shapeLevel(level: Level, pool: ParserPool): LevelShape {
  const tree = pool.parse('javascript', level.source);
  if (!tree) throw new Error(`could not parse level ${level.id}`);
  try {
    const facts = extractFacts(tree, 'js', { isTest: false, keepNodes: true });
    const s = facts.symbols.find((x) => x.name === level.fn && x.node);
    if (!s?.node) throw new Error(`level ${level.id} has no function ${level.fn}`);
    const compiled = compileLevel(level, statementLines(s.node, 'js'), { first: s.lines[0], last: s.lines[1] });
    return {
      symbol: {
        id: s.id,
        name: s.name,
        kind: s.kind,
        lines: s.lines,
        complexity: s.complexity,
        maxNesting: s.maxNesting,
        exported: true,
        lintIssues: 0,
        todos: 0,
        cfg: buildCfg(s.node, 'js', s.name),
        calls: [],
      },
      source: splitSource(compiled.shippedSource),
      compiled,
    };
  } finally {
    tree.delete();
  }
}
