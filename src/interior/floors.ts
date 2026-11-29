import type { FileDetail, FileDetailSymbol, SymbolKind } from '../contract';

/** At most three badges per floor, in this order of importance. */
export const BADGES = ['untested', 'complex', 'deep', 'long', 'todo', 'lint', 'unused'] as const;
export type Badge = (typeof BADGES)[number];

export const BADGE_INFO: Record<Badge, { icon: string; label: string; color: string }> = {
  untested: { icon: '◌', label: 'never ran in the tests', color: '#ff6a4f' },
  complex: { icon: '🔥', label: 'complex (10+ paths)', color: '#ff9f43' },
  deep: { icon: '⤓', label: 'deeply nested', color: '#ffd24f' },
  long: { icon: '↕', label: 'long (60+ lines)', color: '#c9b28a' },
  todo: { icon: '✎', label: 'TODO / FIXME', color: '#ffe14d' },
  lint: { icon: '⚠', label: 'lint issues', color: '#d9822b' },
  unused: { icon: '🕸', label: 'nobody calls it', color: '#9aa5b8' },
};

const CALLABLE: ReadonlySet<SymbolKind> = new Set(['function', 'method', 'constructor', 'test']);

/** One floor of the cutaway: a function, method or test. */
export interface Floor {
  symbolId: string;
  name: string;
  /** Name without the class prefix. */
  short: string;
  kind: SymbolKind;
  lines: [number, number];
  /** Enclosing class / suite, if any. */
  wing?: string;
  complexity: number;
  maxNesting: number;
  /** Share of executable lines that ran in the tests; null = unknown. */
  coverage: number | null;
  lint: number;
  todos: number;
  unused: boolean;
  badges: Badge[];
  risk: number;
}

/** A class or test suite: a wing spanning consecutive floors. */
export interface Wing {
  symbolId: string;
  name: string;
  kind: SymbolKind;
  first: number;
  last: number;
}

/** Share of executable lines that ran: from per-line hits when known (what the tracks show), else the symbol's own figure. */
function coverageOf(s: FileDetailSymbol, lineHits: FileDetail['coverage']): number | null {
  if (lineHits) {
    let exec = 0;
    let hit = 0;
    for (let l = s.lines[0]; l <= s.lines[1]; l++) {
      const h = lineHits[l - 1];
      if (h === null || h === undefined) continue;
      exec++;
      if (h > 0) hit++;
    }
    if (exec) return hit / exec;
  }
  return s.coverage ?? null;
}

/**
 * The building's floors: callable symbols in file order (classes and suites become wings), each with up to three
 * badges and a risk score used to pick the floor shown first.
 */
export function floorsOf(detail: FileDetail): { floors: Floor[]; wings: Wing[] } {
  const byId = new Map(detail.symbols.map((s) => [s.id, s]));
  const callable = detail.symbols.filter((s) => CALLABLE.has(s.kind ?? 'function')).sort((a, b) => a.lines[0] - b.lines[0] || b.lines[1] - a.lines[1]);
  const floors: Floor[] = callable.map((s) => {
    let wing: FileDetailSymbol | undefined;
    for (let p = s.parentId ? byId.get(s.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) {
      if (p.kind === 'class' || p.kind === 'suite') {
        wing = p;
        break;
      }
    }
    const name = s.name ?? s.id;
    const short = wing && name.startsWith(`${wing.name}.`) ? name.slice((wing.name ?? '').length + 1) : name;
    const coverage = coverageOf(s, detail.coverage);
    const length = s.lines[1] - s.lines[0] + 1;
    const complexity = s.complexity ?? 1;
    const maxNesting = s.maxNesting ?? 0;
    const lint = s.lintIssues ?? 0;
    const todos = s.todos ?? 0;
    const unused = s.unused === true;
    const flags: Record<Badge, boolean> = {
      untested: coverage !== null && coverage < 0.2 && s.kind !== 'test',
      complex: complexity >= 10,
      deep: maxNesting >= 4,
      long: length > 60,
      todo: todos > 0,
      lint: lint > 0,
      unused,
    };
    const risk = complexity * (coverage === null ? 0.6 : 1.2 - coverage) + maxNesting * 2 + lint * 2 + todos * 1.5 + length / 30 + (unused ? 2 : 0);
    return {
      symbolId: s.id,
      name,
      short,
      kind: s.kind ?? 'function',
      lines: s.lines,
      ...(wing ? { wing: wing.id } : {}),
      complexity,
      maxNesting,
      coverage,
      lint,
      todos,
      unused,
      badges: BADGES.filter((b) => flags[b]).slice(0, 3),
      risk: Math.round(risk * 10) / 10,
    };
  });
  const wings: Wing[] = [];
  floors.forEach((f, i) => {
    if (!f.wing) return;
    const w = wings.at(-1);
    if (w && w.symbolId === f.wing && w.last === i - 1) w.last = i;
    else {
      const s = byId.get(f.wing)!;
      wings.push({ symbolId: s.id, name: s.name ?? s.id, kind: s.kind ?? 'class', first: i, last: i });
    }
  });
  return { floors, wings };
}

/** Index of the floor to show first: the riskiest one. */
export function riskiestFloor(floors: readonly Floor[]): number {
  let best = -1;
  for (let i = 0; i < floors.length; i++) if (best < 0 || floors[i].risk > floors[best].risk) best = i;
  return best;
}
