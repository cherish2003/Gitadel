import type { DebtBreakdown, FileRole, SymbolKind, SymbolSummary } from '../contract';
import { Rng } from '../shared/random';
import { ADJECTIVES, NOUNS } from './words';

/** Languages the mock knows how to write functions (and source code) for. */
export type CodeStyle = 'ts' | 'go' | 'py' | 'java' | 'rs';

export function styleFor(language: string): CodeStyle | null {
  switch (language) {
    case 'TypeScript':
    case 'JavaScript':
      return 'ts';
    case 'Go':
      return 'go';
    case 'Python':
      return 'py';
    case 'Java':
    case 'Kotlin':
      return 'java';
    case 'Rust':
      return 'rs';
    default:
      return null;
  }
}

export const VERBS = [
  'get', 'set', 'create', 'update', 'delete', 'find', 'load', 'save', 'parse', 'validate', 'build', 'handle', 'render',
  'compute', 'fetch', 'sync', 'apply', 'resolve', 'format', 'normalize', 'merge', 'emit', 'dispatch', 'schedule', 'retry',
  'refresh', 'ensure', 'map', 'filter', 'check', 'init', 'register', 'process', 'send', 'read', 'write', 'open', 'close',
  'reset', 'toggle', 'select', 'sort', 'group', 'diff', 'encode', 'decode', 'sign', 'verify', 'notify', 'track', 'flush',
] as const;

export const pascal = (s: string) => s.replace(/(^|[-_ ])(\w)/g, (_, __, c: string) => c.toUpperCase());
export const camel = (s: string) => {
  const p = pascal(s);
  return p.charAt(0).toLowerCase() + p.slice(1);
};
export const snake = (s: string) => s.replace(/-/g, '_').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

export function fileStem(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.(test|spec)\./, '.').replace(/_test\./, '.').replace(/^test_/, '').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_') || 'module';
}

export interface SymbolInput {
  path: string;
  language: string;
  role: FileRole;
  loc: number;
  complexity: number;
  coverage: number | null;
  breakdown: DebtBreakdown;
  createdAt: number;
  modifiedAt: number;
  hot: boolean;
}

function poisson(rng: Rng, lambda: number): number {
  if (lambda <= 0) return 0;
  if (lambda > 25) return Math.max(0, Math.round(rng.normal(lambda, Math.sqrt(lambda))));
  const l = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng.next();
  } while (p > l && k < 60);
  return k - 1;
}

function functionName(rng: Rng, style: CodeStyle, exported: boolean, kind: SymbolKind): string {
  const verb = rng.pick(VERBS);
  const noun = rng.pick(NOUNS);
  const extra = rng.chance(0.3) ? rng.pick(['ById', 'Async', 'Batch', 'ForUser', 'IfNeeded', 'Safely', 'All']) : '';
  if (kind === 'test') {
    const phrase = `${verb}s the ${noun} when ${rng.pick(ADJECTIVES)} ${rng.pick(NOUNS)}`;
    switch (style) {
      case 'ts':
        return rng.chance(0.5) ? `should ${phrase}` : `${phrase}`;
      case 'go':
        return `Test${pascal(verb)}${pascal(noun)}${extra}`;
      case 'py':
        return `test_${verb}_${snake(noun)}`;
      case 'java':
        return `should${pascal(verb)}${pascal(noun)}`;
      case 'rs':
        return `test_${verb}_${snake(noun)}`;
    }
  }
  switch (style) {
    case 'ts':
    case 'java':
      return `${verb}${pascal(noun)}${extra}`;
    case 'go':
      return exported ? `${pascal(verb)}${pascal(noun)}${extra}` : `${verb}${pascal(noun)}${extra}`;
    case 'py':
    case 'rs':
      return `${exported || style === 'rs' ? '' : '_'}${verb}_${snake(noun)}${extra ? `_${snake(extra)}` : ''}`;
  }
}

/**
 * Generates a realistic, self-consistent list of functions / methods / classes / tests for one file.
 * Leaf symbols tile the file in order (imports at the top, gaps between functions), complexity sums to the file's
 * complexity, and coverage / lint / TODO counts follow the file's own metrics.
 */
export function makeSymbols(f: SymbolInput, rng: Rng): SymbolSummary[] {
  const style = styleFor(f.language);
  const L = f.loc;
  if (!style || L < 6 || !(f.role === 'source' || f.role === 'entry' || f.role === 'test')) return [];
  const isTest = f.role === 'test';
  const stem = fileStem(f.path);
  const brace = style !== 'py';
  const minLen = brace ? 3 : 2;
  const god = L > 900;
  const median = (style === 'py' ? 12 : style === 'go' ? 20 : style === 'java' ? 15 : 14) * (god ? 2.6 : 1) * (isTest ? 0.9 : 1);

  const out: (SymbolSummary & { leaf: boolean })[] = [];
  let k = 0;
  const newId = () => `s${k++}`;
  const header = Math.min(L - minLen - 1, 1 + Math.round(rng.range(1, Math.min(14, 2 + L * 0.08))));
  let line = header + 2;

  const addLeaf = (len: number, kind: SymbolKind, parentId?: string, exported = false, name?: string) => {
    const s: SymbolSummary & { leaf: boolean } = {
      id: newId(),
      name: name ?? functionName(rng, style, exported, kind),
      kind,
      lines: [line, line + len - 1],
      complexity: 1,
      maxNesting: 0,
      exported,
      lintIssues: 0,
      todos: 0,
      leaf: true,
    };
    if (parentId) s.parentId = parentId;
    out.push(s);
    line += len + (rng.chance(0.7) ? 1 : 2);
  };
  const fillLeaves = (endLine: number, kind: SymbolKind, parentId: string | undefined, exportChance: number, first?: { kind: SymbolKind; name: string }) => {
    if (first && endLine - line + 1 >= minLen) addLeaf(Math.min(endLine - line + 1, Math.max(minLen, Math.round(rng.range(3, 8)))), first.kind, parentId, true, first.name);
    while (endLine - line + 1 >= minLen) {
      let len = Math.max(minLen, Math.round(rng.logNormal(median, 0.75)));
      const left = endLine - line + 1;
      if (len > left || left - len < minLen + 1) len = left;
      addLeaf(len, kind, parentId, rng.chance(exportChance));
    }
  };
  const addContainer = (kind: SymbolKind, name: string, until: number, exported: boolean, fill: (end: number, id: string) => void) => {
    const s: SymbolSummary & { leaf: boolean } = {
      id: newId(),
      name,
      kind,
      lines: [line, until],
      complexity: 1,
      maxNesting: 0,
      exported,
      lintIssues: 0,
      todos: 0,
      leaf: false,
    };
    out.push(s);
    line += 1 + (rng.chance(0.4) ? 1 : 0);
    fill(until - (brace ? 1 : 0), s.id);
    line = until + 2;
  };

  if (isTest) {
    if (style === 'go') fillLeaves(L, 'test', undefined, 1);
    else {
      const suiteName = style === 'ts' ? stem : style === 'py' ? `Test${pascal(stem)}` : style === 'java' ? `${pascal(stem)}Test` : 'tests';
      addContainer('suite', suiteName, L, false, (end, id) => fillLeaves(end, 'test', id, 0));
    }
  } else {
    const classy =
      style === 'java' ||
      (style === 'ts' && /(Service|Manager|Store|Client|Repository|Factory|Parser|Mapper|Controller)$/i.test(stem)) ||
      (style === 'ts' && rng.chance(0.18)) ||
      (style === 'py' && rng.chance(0.3)) ||
      (style === 'rs' && rng.chance(0.4));
    if (classy) {
      const share = style === 'java' ? 1 : rng.range(0.55, 0.9);
      const until = Math.min(L, Math.max(line + minLen + 2, Math.round(line + (L - line) * share)));
      const cls = style === 'rs' ? `impl ${pascal(stem)}` : pascal(stem);
      const ctor = style === 'java' ? pascal(stem) : style === 'py' ? '__init__' : style === 'rs' ? 'new' : 'constructor';
      addContainer('class', cls, until, true, (end, id) => fillLeaves(end, 'method', id, 0.6, { kind: 'constructor', name: ctor }));
      fillLeaves(L, 'function', undefined, style === 'py' ? 0.75 : 0.45);
    } else {
      fillLeaves(L, style === 'go' && rng.chance(0.4) ? 'method' : 'function', undefined, style === 'py' ? 0.75 : 0.5);
    }
  }

  // complexity, nesting, coverage, issues and timestamps on leaves
  const leaves = out.filter((s) => s.leaf);
  if (!leaves.length) return [];
  const weights = leaves.map((s) => Math.pow(s.lines[1] - s.lines[0] + 1, 1.15) * rng.logNormal(1, 0.5));
  const wSum = weights.reduce((a, b) => a + b, 0);
  const span = Math.max(1, f.modifiedAt - f.createdAt);
  const recentLeaves = new Set(rng.shuffle(leaves.slice()).slice(0, Math.max(1, Math.round(leaves.length * (f.hot ? 0.3 : 0.12)))));
  leaves.forEach((s, i) => {
    const len = s.lines[1] - s.lines[0] + 1;
    const cx = Math.max(1, Math.round((weights[i] / wSum) * Math.max(leaves.length, f.complexity)));
    s.complexity = cx;
    s.maxNesting = Math.max(cx > 1 ? 1 : 0, Math.min(6, Math.round(Math.log2(1 + cx) * 0.95 + rng.normal(0, 0.4))));
    if (f.coverage === null || isTest) s.coverage = null;
    else if (rng.chance((1 - f.coverage) * 0.55)) s.coverage = 0;
    else s.coverage = Math.round(Math.min(1, Math.max(0.05, rng.around(f.coverage + (1 - f.coverage) * 0.3, 0.2))) * 1000) / 1000;
    s.lintIssues = poisson(rng, (len / 55) * (f.breakdown.lint / 45));
    s.todos = Math.min(Math.max(0, len - 2), poisson(rng, (len / 110) * (f.breakdown.todos / 35)));
    const t = recentLeaves.has(s) ? f.modifiedAt : f.createdAt + span * Math.sqrt(rng.next());
    s.lastModifiedAt = new Date(Math.round(t)).toISOString();
    if (!s.exported && !isTest && s.kind !== 'constructor' && (s.coverage === 0 || s.coverage === null) && rng.chance(0.12)) s.unused = true;
  });
  for (const c of out.filter((s) => !s.leaf)) {
    const kids = leaves.filter((s) => s.parentId === c.id);
    c.complexity = kids.reduce((a, s) => a + s.complexity, 0);
    c.maxNesting = kids.reduce((a, s) => Math.max(a, s.maxNesting), 0) + 1;
    c.lintIssues = 0;
    c.todos = 0;
    const covered = kids.filter((s) => s.coverage !== null && s.coverage !== undefined);
    c.coverage = covered.length ? Math.round((covered.reduce((a, s) => a + (s.coverage ?? 0) * (s.lines[1] - s.lines[0] + 1), 0) / covered.reduce((a, s) => a + s.lines[1] - s.lines[0] + 1, 0)) * 1000) / 1000 : null;
    c.lastModifiedAt = kids.map((s) => s.lastModifiedAt!).sort().pop();
  }
  return out.map(({ leaf: _leaf, ...s }) => s);
}
