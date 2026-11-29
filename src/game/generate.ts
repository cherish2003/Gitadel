import { SYMBOL_KINDS, type BlastRadiusPuzzle, type BugHuntPuzzle, type CfgEdge, type CfgNode, type FileDetail, type Puzzle, type PuzzleDifficulty, type StackFrame } from '../contract';
import { EdgeKindCode, FLAG_DELETED, FLAG_GENERATED, FLAG_SYNTHETIC, FLAG_VENDORED, SYM_EXPORTED, SYM_LEAF, type CityData } from '../engine/data/types';
import { ROLE_INDEX } from '../engine/mapping/visual';
import { styleFor } from '../mock/symbols';
import { Rng, hashString } from '../shared/random';
import { BUG_PATTERN_INFO, mutationsFor, reportFor } from './mutate';

const DIFFICULTIES: PuzzleDifficulty[] = ['easy', 'medium', 'hard'];
const TEST_KIND = SYMBOL_KINDS.indexOf('test');
const FUNCTION_KIND = SYMBOL_KINDS.indexOf('function');
const METHOD_KIND = SYMBOL_KINDS.indexOf('method');

/** A test name in the house style of the language, for files without a test tower. */
function testNameFor(style: string, fn: string): string {
  if (style === 'py' || style === 'rs') return `test_${fn}`;
  if (style === 'go') return `Test${fn.charAt(0).toUpperCase()}${fn.slice(1)}`;
  return `${fn} handles the reported case`;
}

export const repoKey = (data: CityData) => `${data.repo.owner}/${data.repo.name}@${data.repo.headSha ?? data.repo.generatedAt}`;
const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1) || p;
const alive = (data: CityData, b: number) => (data.files.flags[b] & (FLAG_DELETED | FLAG_SYNTHETIC)) === 0;
const isCode = (data: CityData, b: number) =>
  alive(data, b) &&
  !(data.files.flags[b] & (FLAG_VENDORED | FLAG_GENERATED)) &&
  (data.files.role[b] === ROLE_INDEX.source || data.files.role[b] === ROLE_INDEX.entry);
const isTest = (data: CityData, b: number) => data.files.role[b] === ROLE_INDEX.test;

// ------------------------------------------------------------------------------------------------ graph

/** Files that depend on b directly (imports, runtime calls and tests). */
export function dependentsOf(data: CityData, b: number): number[] {
  const e = data.edges;
  const out = new Set<number>();
  for (let k = e.inOffset[b]; k < e.inOffset[b + 1]; k++) {
    const from = e.from[e.inEdges[k]];
    if (from !== b && alive(data, from)) out.add(from);
  }
  return [...out];
}

/**
 * Tests that exercise b, directly or through up to `maxDepth - 1` intermediate modules (reverse dependency BFS;
 * tests are leaves). `via` holds the intermediate modules that actually lead to one of those tests.
 */
export function testsReaching(data: CityData, b: number, maxDepth = 3): { tests: number[]; via: number[]; depth: Map<number, number> } {
  const depth = new Map<number, number>([[b, 0]]);
  const parent = new Map<number, number>();
  const queue = [b];
  const tests: number[] = [];
  for (let q = 0; q < queue.length; q++) {
    const n = queue[q];
    const d = depth.get(n)!;
    if (d >= maxDepth) continue;
    for (const m of dependentsOf(data, n)) {
      if (depth.has(m)) continue;
      depth.set(m, d + 1);
      parent.set(m, n);
      if (isTest(data, m)) tests.push(m);
      else queue.push(m);
    }
  }
  const via = new Set<number>();
  for (const t of tests) for (let p = parent.get(t)!; p !== b; p = parent.get(p)!) via.add(p);
  return { tests, via: [...via], depth };
}

function exportedFunction(data: CityData, b: number, rng: Rng): string | null {
  const s = data.symbols;
  const leaves: number[] = [];
  const exported: number[] = [];
  for (let k = s.offset[b]; k < s.offset[b + 1]; k++) {
    if (!(s.flags[k] & SYM_LEAF) || (s.kind[k] !== FUNCTION_KIND && s.kind[k] !== METHOD_KIND)) continue;
    leaves.push(k);
    if (s.flags[k] & SYM_EXPORTED) exported.push(k);
  }
  const pool = exported.length ? exported : leaves;
  return pool.length ? s.names[rng.pick(pool)] : null;
}

function fanInPercentile(data: CityData, b: number): number {
  const e = data.edges;
  const mine = e.inOffset[b + 1] - e.inOffset[b];
  let below = 0;
  let total = 0;
  for (let i = 0; i < data.files.count; i++) {
    if (!isCode(data, i)) continue;
    total++;
    if (e.inOffset[i + 1] - e.inOffset[i] < mine) below++;
  }
  return total ? Math.round((below / total) * 100) : 0;
}

const EDIT_CHANGES = ['gets a new required parameter', 'is renamed', 'now returns a different type'];
const BEHAVIOUR_CHANGES = ['changes how it rounds totals', 'now rejects empty input', 'changes its default timeout'];

function blastPuzzle(data: CityData, b: number, difficulty: PuzzleDifficulty, rng: Rng, id: string): BlastRadiusPuzzle | null {
  const f = data.files;
  const file = basename(f.paths[b]);
  const fn = exportedFunction(data, b, rng);
  if (difficulty === 'hard') {
    const { tests, via, depth } = testsReaching(data, b);
    if (tests.length < 3 || tests.length > 8 || !tests.some((t) => depth.get(t)! >= 2)) return null;
    const direct = tests.filter((t) => depth.get(t) === 1).length;
    const what = fn ? `\`${fn}\` in \`${file}\`` : `\`${file}\``;
    return {
      id,
      kind: 'blast-radius',
      title: `Which tests guard ${file}?`,
      difficulty,
      lesson:
        `${tests.length} tests exercise ${file}; ${tests.length - direct} of them only indirectly, through ${via.length} other module${via.length === 1 ? '' : 's'}. ` +
        `Running just the tests that import it directly would have missed ${tests.length - direct}. Impact travels along dependencies, so pick tests from the dependency graph, not from folder names.`,
      origin: { kind: 'graph' },
      blastRadius: { fileId: f.ids[b], question: 'tests', change: `${what} ${rng.pick(BEHAVIOUR_CHANGES)}.`, answer: tests.map((t) => f.ids[t]), probes: tests.length + via.length + 4 },
    };
  }
  const deps = dependentsOf(data, b);
  const districts = new Set(deps.map((d) => f.district[d]));
  districts.add(f.district[b]);
  if (difficulty === 'easy') {
    const local = deps.filter((d) => f.district[d] === f.district[b]).length;
    if (deps.length < 2 || deps.length > 4 || local * 2 < deps.length) return null;
  } else if (deps.length < 5 || deps.length > 9 || districts.size < 2) return null;
  const what = fn ? `The exported function \`${fn}\` in \`${file}\`` : `The public API of \`${file}\``;
  return {
    id,
    kind: 'blast-radius',
    title: `Ripple from ${file}`,
    difficulty,
    lesson:
      `${file} is imported by ${deps.length} files in ${districts.size} district${districts.size === 1 ? '' : 's'}: more than ${fanInPercentile(data, b)}% of the code in this city. ` +
      'Every change to its public API ripples to all of them. Keep the interfaces of busy modules small and stable, or put a facade in front so changes stay local.',
    origin: { kind: 'graph' },
    blastRadius: { fileId: f.ids[b], question: 'edit', change: `${what} ${rng.pick(EDIT_CHANGES)}.`, answer: deps.map((d) => f.ids[d]), probes: deps.length + (difficulty === 'easy' ? 5 : 4) },
  };
}

/** Blast Radius puzzles straight from the dependency graph: works for any city, real or mock. */
export function generateBlastRadius(data: CityData, rng: Rng, perDifficulty = 3): BlastRadiusPuzzle[] {
  const order = rng.shuffle(Array.from({ length: data.files.count }, (_, i) => i).filter((i) => isCode(data, i)));
  const out: BlastRadiusPuzzle[] = [];
  const used = new Set<number>();
  for (const difficulty of DIFFICULTIES) {
    let n = 0;
    for (const b of order) {
      if (n >= perDifficulty) break;
      if (used.has(b)) continue;
      const p = blastPuzzle(data, b, difficulty, rng, '');
      if (!p) continue;
      used.add(b);
      out.push(p);
      n++;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ bug hunt

function bfsPath(nodes: CfgNode[], edges: CfgEdge[], from: string, to: string): string[] | null {
  const next = new Map<string, string[]>();
  for (const e of edges) {
    const list = next.get(e.from);
    if (list) list.push(e.to);
    else next.set(e.from, [e.to]);
  }
  const prev = new Map<string, string>([[from, from]]);
  const queue = [from];
  for (let q = 0; q < queue.length && !prev.has(to); q++) {
    for (const n of next.get(queue[q]) ?? []) {
      if (prev.has(n)) continue;
      prev.set(n, queue[q]);
      queue.push(n);
    }
  }
  if (!prev.has(to) || !nodes.some((n) => n.id === to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0])!);
  return path;
}

/**
 * One Bug Hunt from a file's line-level detail: inject a realistic bug into a room the passing tests never reach,
 * then describe the failure the way a bug report and a failing test would. The failing test's path through the
 * function becomes the trace the player follows.
 */
export function bugHuntFrom(data: CityData, b: number, detail: FileDetail, difficulty: PuzzleDifficulty, rng: Rng, id: string): BugHuntPuzzle | null {
  const f = data.files;
  const style = styleFor(data.languages[f.lang[b]]);
  const src = detail.source;
  const cov = detail.coverage;
  if (!style || !src || !cov) return null;
  const parents = new Set(detail.symbols.map((s) => s.parentId).filter(Boolean));
  const fns = rng.shuffle(detail.symbols.filter((s) => !parents.has(s.id) && s.cfg && s.kind !== 'test' && s.kind !== 'suite' && (s.complexity ?? 1) >= 2));

  // the failing test: a test tower that defends this building
  const e = data.edges;
  const testFiles: number[] = [];
  for (let k = e.inOffset[b]; k < e.inOffset[b + 1]; k++) {
    const ei = e.inEdges[k];
    if (e.kind[ei] === EdgeKindCode.Test && alive(data, e.from[ei])) testFiles.push(e.from[ei]);
  }
  if (difficulty === 'hard' && !testFiles.length) return null;

  for (const s of fns) {
    const { nodes, edges } = s.cfg!;
    const entry = nodes.find((n) => n.kind === 'entry');
    const exit = nodes.find((n) => n.kind === 'exit');
    if (!entry || !exit) continue;
    const candidates = rng.shuffle(nodes.filter((n) => !n.dead && n.hits === 0 && n.kind !== 'entry' && n.kind !== 'exit'));
    for (const node of candidates) {
      const muts = mutationsFor(node, src, style).filter((m) => cov[m.line - 1] !== null && cov[m.line - 1] !== undefined);
      if (!muts.length) continue;
      const to = bfsPath(nodes, edges, entry.id, node.id);
      const back = bfsPath(nodes, edges, node.id, exit.id);
      if (!to || !back) continue;
      const path = [...to, ...back.slice(1)];
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const trace = new Set<number>();
      for (const nid of path) {
        const n = byId.get(nid)!;
        for (let l = n.lines[0]; l <= n.lines[1]; l++) if (cov[l - 1] !== null && cov[l - 1] !== undefined) trace.add(l);
      }
      const suspects = path.filter((nid) => {
        const n = byId.get(nid)!;
        return n.hits === 0 && n.kind !== 'entry' && n.kind !== 'exit';
      }).length;
      if (difficulty !== 'easy' && suspects < 2) continue;
      const m = rng.pick(muts);
      if (!trace.has(m.line)) continue;

      const parent = s.parentId ? detail.symbols.find((x) => x.id === s.parentId) : undefined;
      const name = s.name ?? s.id;
      const fn = parent?.name ? `${parent.name}.${name}` : name;
      const file = f.paths[b];
      const feature = file.slice(file.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
      const rep = reportFor(m.pattern, feature, m.ident, difficulty === 'easy');
      // where the failure surfaces: the last station of the failing route after the bug (a stack trace points at
      // the symptom, not at the cause)
      const symptom = path
        .slice(path.indexOf(node.id) + 1)
        .map((nid) => byId.get(nid)!)
        .filter((n) => n.kind !== 'exit' && n.lines[0] !== m.line && cov[n.lines[0] - 1] !== null && cov[n.lines[0] - 1] !== undefined)
        .at(-1);

      // the pre-fix file: same detail with the buggy line and room label
      const buggy = structuredClone(detail);
      buggy.source![m.line - 1] = m.buggy;
      const bs = buggy.symbols.find((x) => x.id === s.id)!;
      const bn = bs.cfg!.nodes.find((n) => n.id === node.id)!;
      if (m.label !== undefined) bn.label = m.label;

      const stack: StackFrame[] = [];
      const t = testFiles.length ? rng.pick(testFiles) : -1;
      let failingTest: BugHuntPuzzle['bugHunt']['report']['failingTest'];
      if (t >= 0) {
        const ts = data.symbols;
        const tests: number[] = [];
        for (let k = ts.offset[t]; k < ts.offset[t + 1]; k++) if (ts.kind[k] === TEST_KIND) tests.push(k);
        const tk = tests.length ? rng.pick(tests) : -1;
        failingTest = {
          name: tk >= 0 ? ts.names[tk] : testNameFor(style, name),
          fileId: f.ids[t],
          path: f.paths[t],
          ...(tk >= 0 ? { line: ts.start[tk] + 1 } : {}),
        };
      } else failingTest = { name: testNameFor(style, name) };
      if (difficulty !== 'hard') {
        stack.push({ fileId: f.ids[b], path: f.paths[b], symbol: fn, ...(difficulty === 'easy' && symptom ? { line: symptom.lines[0] } : {}) });
        if (failingTest.path) stack.push({ fileId: failingTest.fileId, path: failingTest.path, symbol: failingTest.name, ...(failingTest.line ? { line: failingTest.line } : {}) });
      }
      const rooms = path.filter((nid) => byId.get(nid)!.kind !== 'entry' && byId.get(nid)!.kind !== 'exit').length;
      return {
        id,
        kind: 'bug-hunt',
        title: rep.title,
        difficulty,
        lesson:
          `${BUG_PATTERN_INFO[m.pattern].lesson} The failing test went through ${rooms} station${rooms === 1 ? '' : 's'} of \`${fn}\`; ` +
          `${suspects} of them never ran in the passing tests, so they were the first suspects. That is spectrum-based fault localization: code that only failing runs reach is where bugs hide.`,
        origin: { kind: 'synthetic' },
        bugHunt: {
          fileId: f.ids[b],
          symbolId: s.id,
          nodeId: node.id,
          line: m.line,
          pattern: m.pattern,
          report: { title: rep.title, body: rep.body, error: rep.error, stack, failingTest },
          failingTrace: [...trace].sort((x, y) => x - y),
          fix: [{ line: m.line, before: m.buggy, after: m.fixed }],
          detail: buggy,
        },
      };
    }
  }
  return null;
}

/** Bug Hunts for a mock city: needs synthesized line-level detail (source, coverage, control flow). */
export async function generateBugHunts(
  data: CityData,
  rng: Rng,
  getDetail: (b: number) => Promise<FileDetail | null>,
  perDifficulty = 3,
  maxLoads = 60,
): Promise<BugHuntPuzzle[]> {
  const f = data.files;
  const s = data.symbols;
  const leafCount = (b: number) => {
    let n = 0;
    for (let k = s.offset[b]; k < s.offset[b + 1]; k++) if (s.flags[k] & SYM_LEAF) n++;
    return n;
  };
  const order = rng.shuffle(
    Array.from({ length: f.count }, (_, i) => i).filter(
      (i) => isCode(data, i) && !Number.isNaN(f.coverage[i]) && f.loc[i] >= 60 && f.loc[i] <= 1200 && leafCount(i) >= 3 && styleFor(data.languages[f.lang[i]]) !== null,
    ),
  );
  const need: Record<PuzzleDifficulty, number> = { easy: perDifficulty, medium: perDifficulty, hard: perDifficulty };
  const out: BugHuntPuzzle[] = [];
  let loads = 0;
  for (const b of order) {
    if (loads >= maxLoads || (need.easy === 0 && need.medium === 0 && need.hard === 0)) break;
    loads++;
    const detail = await getDetail(b);
    if (!detail) continue;
    for (const d of ['hard', 'medium', 'easy'] as const) {
      if (!need[d]) continue;
      const p = bugHuntFrom(data, b, detail, d, rng, '');
      if (!p) continue;
      need[d]--;
      out.push(p);
      break;
    }
  }
  const rank = { easy: 0, medium: 1, hard: 2 };
  return out.sort((a, b) => rank[a.difficulty] - rank[b.difficulty]);
}

export interface GenerateOptions {
  perDifficulty?: number;
  /** Line-level detail provider; Bug Hunts are only generated when it is given. */
  getDetail?: (b: number) => Promise<FileDetail | null>;
}

/** The training puzzles of a city, deterministic for a given repository snapshot. */
export async function generatePuzzles(data: CityData, opts: GenerateOptions = {}): Promise<Puzzle[]> {
  const seed = hashString(repoKey(data));
  const per = opts.perDifficulty ?? 3;
  const bugs = opts.getDetail ? await generateBugHunts(data, new Rng(seed ^ 0x0b06), opts.getDetail, per) : [];
  const blast = generateBlastRadius(data, new Rng(seed ^ 0x0b1a), per);
  const pad = (n: number) => String(n + 1).padStart(2, '0');
  return [...bugs.map((p, i) => ({ ...p, id: `bug-hunt-${pad(i)}` })), ...blast.map((p, i) => ({ ...p, id: `blast-radius-${pad(i)}` }))];
}
