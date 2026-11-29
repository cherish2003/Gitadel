import { SCHEMA_VERSION, type CityModelInput, type Edge, type FileMetricsSchema, type FileRole, type PullRequest, type SymbolSummary, type TreeNode } from '../contract';
import type { z } from 'zod';
import { classifyRole } from '../shared/file-role';
import { extractFacts, type FileFacts, type ImportFact } from './extract';
import { summarizeHistory, timelineOf, type HistoryInput } from './history';
import { familyOf, isLikelyBinary, isLikelyMinified, languageOf, type GrammarId, type LanguageSpec } from './languages';
import { debtOf, DuplicationIndex, estimateComplexity, lineFacts, splitLines, type LineIssueFact } from './metrics';
import type { ParserPool } from './parser';
import { ImportResolver, testSubjects } from './resolve';

export interface SnapshotFile {
  /** Repository-relative POSIX path. */
  path: string;
  /** Size in bytes. */
  size: number;
  /** Content; absent when it was not downloaded (too large, binary, over the browser budget). */
  text?: string;
}

export interface PullRequestInput {
  number: number;
  title: string;
  author: { login: string; avatarUrl?: string };
  url?: string;
  draft?: boolean;
  paths: string[];
}

/** Everything the analyzer needs about one commit of a repository. */
export interface RepoSnapshot {
  owner: string;
  name: string;
  url?: string;
  defaultBranch: string;
  headSha?: string;
  /** ISO time the analysis refers to ("now" for churn windows). */
  generatedAt: string;
  files: SnapshotFile[];
  history?: HistoryInput;
  pullRequests?: PullRequestInput[];
  /** Repository creation / last push (fallback ages when there is no per-file history). */
  createdAt?: string;
  pushedAt?: string;
  /** FileDetail URL template ({id}, {path}); see the contract. */
  detailUrl?: string;
  puzzlesUrl?: string;
}

export interface AnalyzeOptions {
  /** null = line metrics only (no grammar runtime available). */
  parsers: ParserPool | null;
  onProgress?: (stage: string, fraction: number) => void;
  /** Larger files are not parsed. Default 512 kB. */
  maxParseBytes?: number;
  /** Default 300. */
  maxSymbolsPerFile?: number;
}

/** What FileDetail needs later about a file: its language and where its imports point. */
export interface FileIndexEntry {
  id: string;
  path: string;
  language: string;
  grammar?: GrammarId;
  /** Import specifier → repository paths. */
  imports: Record<string, string[]>;
}

export interface AnalysisStats {
  files: number;
  parsed: number;
  parseErrors: number;
  symbols: number;
  edges: number;
  ms: number;
}

export interface AnalysisResult {
  model: CityModelInput;
  /** Keyed by file id. */
  index: Map<string, FileIndexEntry>;
  stats: AnalysisStats;
}

export const fileId = (path: string) => `f:${path}`;
export const dirId = (path: string) => (path ? `d:${path}` : 'root');

const CONFIG_FILES = /(^|\/)(package\.json|go\.mod|tsconfig(\.base)?\.json|jsconfig\.json)$/;
const YIELD_EVERY = 40;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

interface Work {
  path: string;
  id: string;
  spec: LanguageSpec;
  role: FileRole;
  size: number;
  lines: number;
  loc: number;
  complexity: number;
  facts: FileFacts | null;
  issues: LineIssueFact[];
  dupHandle: number;
  imports: ImportFact[];
}

/**
 * Turns a repository snapshot into a CityModel: one building per file with real metrics (LOC, cyclomatic complexity,
 * duplication, TODOs, heuristic lint, tests, history) and import edges. Pure and environment-agnostic: the server and
 * the browser both call it.
 */
export async function analyzeRepository(snap: RepoSnapshot, opts: AnalyzeOptions): Promise<AnalysisResult> {
  const t0 = Date.now();
  const progress = opts.onProgress ?? (() => {});
  const maxParse = opts.maxParseBytes ?? 512_000;
  const maxSymbols = opts.maxSymbolsPerFile ?? 300;
  const now = Date.parse(snap.generatedAt);

  const seen = new Set<string>();
  const files = snap.files
    .map((f) => ({ ...f, path: f.path.replace(/\\/g, '/').replace(/^\/+/, '') }))
    .filter((f) => f.path && !seen.has(f.path) && seen.add(f.path))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  const texts = new Map(files.filter((f) => f.text !== undefined && CONFIG_FILES.test(f.path)).map((f) => [f.path, f.text!]));

  // ---------------------------------------------------------------- read + parse
  const dup = new DuplicationIndex();
  const work: Work[] = [];
  let parsed = 0;
  let parseErrors = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (i % YIELD_EVERY === 0) {
      progress(`Reading code ${i.toLocaleString('en-US')}/${files.length.toLocaleString('en-US')}`, 0.05 + 0.65 * (i / Math.max(1, files.length)));
      await tick();
    }
    const spec = languageOf(f.path);
    let role = classifyRole(f.path, spec.name);
    const w: Work = { path: f.path, id: fileId(f.path), spec, role, size: f.size, lines: 0, loc: 0, complexity: 0, facts: null, issues: [], dupHandle: -1, imports: [] };
    work.push(w);
    const text = f.text;
    if (text === undefined || isLikelyBinary(text)) {
      // not downloaded: estimate from the size
      w.loc = Math.round(f.size / (spec.code ? 32 : 40));
      w.lines = w.loc;
      w.complexity = spec.code ? Math.max(1, Math.round(w.loc * 0.08)) : 0;
      continue;
    }
    if (isLikelyMinified(text) && role !== 'vendored') role = w.role = 'generated';
    const lines = splitLines(text);
    const lf = lineFacts(lines, spec, role === 'test');
    w.lines = lf.lines;
    w.loc = spec.code ? lf.code : lf.lines - lf.blank;
    w.issues = lf.issues;
    const machineMade = role === 'vendored' || role === 'generated';
    if (spec.grammar && opts.parsers?.has(spec.grammar) && !machineMade && text.length <= maxParse) {
      const tree = opts.parsers.parse(spec.grammar, text);
      if (tree) {
        try {
          w.facts = extractFacts(tree, familyOf(spec.grammar), { isTest: role === 'test' });
          w.imports = w.facts.imports;
          w.complexity = w.facts.complexity;
          parsed++;
          if (w.facts.parseErrors) parseErrors++;
        } catch {
          w.complexity = estimateComplexity(lines, lf.kinds);
        } finally {
          tree.delete();
        }
      }
    } else if (spec.code) {
      w.complexity = estimateComplexity(lines, lf.kinds);
    }
    if (spec.code && !machineMade && (role === 'source' || role === 'entry' || role === 'test') && lines.length < 20_000) w.dupHandle = dup.add(lines, lf.kinds);
  }

  // ---------------------------------------------------------------- dependency graph
  progress('Linking imports', 0.72);
  await tick();
  const resolver = new ImportResolver(
    files.map((f) => f.path),
    (p) => texts.get(p),
  );
  for (const w of work) if (w.spec.grammar === 'java') resolver.addJavaFile(w.path, w.facts?.pkg);
  const index = new Map<string, FileIndexEntry>();
  const edgeWeight = new Map<string, { from: string; to: string; kind: Edge['kind']; weight: number }>();
  const addEdge = (from: string, to: string, kind: Edge['kind']) => {
    const key = `${from}>${to}`;
    const e = edgeWeight.get(key);
    if (e) {
      e.weight++;
      if (kind === 'test') e.kind = 'test';
    } else edgeWeight.set(key, { from, to, kind, weight: 1 });
  };
  for (const w of work) {
    const imports: Record<string, string[]> = {};
    if (w.spec.grammar) {
      const fam = familyOf(w.spec.grammar);
      for (const imp of w.imports) {
        const targets = resolver.resolve(w.path, fam, imp);
        if (!targets.length) continue;
        imports[imp.spec] = targets;
        for (const t of targets) addEdge(w.id, fileId(t), w.role === 'test' ? 'test' : 'import');
      }
      if (w.role === 'test') for (const t of testSubjects(w.path, resolver, w.facts?.pkg)) addEdge(w.id, fileId(t), 'test');
    }
    index.set(w.id, { id: w.id, path: w.path, language: w.spec.name, ...(w.spec.grammar ? { grammar: w.spec.grammar } : {}), imports });
  }
  const edges = [...edgeWeight.values()].map((e) => ({ from: e.from, to: e.to, kind: e.kind, weight: e.weight }));
  // how close each file is to a test: 1 = imported by a test, 2-3 = through other imports
  const testDepth = new Map<string, number>();
  const importsOf = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind === 'test') testDepth.set(e.to, 1);
    else {
      let list = importsOf.get(e.from);
      if (!list) importsOf.set(e.from, (list = []));
      list.push(e.to);
    }
  }
  let frontier = [...testDepth.keys()];
  for (let depth = 2; depth <= 3 && frontier.length; depth++) {
    const next: string[] = [];
    for (const f of frontier) {
      for (const t of importsOf.get(f) ?? []) {
        if (testDepth.has(t)) continue;
        testDepth.set(t, depth);
        next.push(t);
      }
    }
    frontier = next;
  }
  const repoHasTests = work.some((w) => w.role === 'test');

  // ---------------------------------------------------------------- history
  progress('Reading history', 0.8);
  await tick();
  const hist = snap.history?.commits.length ? summarizeHistory(snap.history, now) : null;
  const windowStart = snap.history?.commits.length ? Date.parse(snap.history.commits[0].time) : now;
  // files the history never touched: as old as the repository (or at least as old as the window)
  const fallbackCreated = snap.createdAt ? Date.parse(snap.createdAt) : windowStart;
  const fallbackModified = hist ? windowStart : snap.pushedAt ? Date.parse(snap.pushedAt) : now;

  // ---------------------------------------------------------------- metrics
  progress('Measuring debt', 0.86);
  await tick();
  const iso = (t: number) => new Date(t).toISOString();
  let symbolCount = 0;
  const metrics: z.input<typeof FileMetricsSchema>[] = work.map((w) => {
    const todos = w.issues.filter((x) => x.kind === 'todo');
    const lint = w.issues.filter((x) => x.kind === 'lint');
    const debt = debtOf({
      role: w.role,
      code: w.spec.code,
      loc: w.loc,
      complexity: w.complexity,
      maxFunctionComplexity: w.facts?.maxFunctionComplexity ?? 0,
      duplicatedLines: w.dupHandle >= 0 ? dup.duplicatedLines(w.dupHandle) : 0,
      todos: todos.length,
      lintIssues: lint.length,
      testDepth: testDepth.get(w.id) ?? 0,
      repoHasTests,
      longFunctions: w.facts?.longFunctions ?? 0,
      deepNesting: w.facts?.deepNesting ?? 0,
      manyParams: w.facts?.manyParams ?? 0,
      maxClassMethods: w.facts?.maxClassMethods ?? 0,
    });
    const h = hist?.perFile.get(w.path);
    const symbols: SymbolSummary[] | undefined = w.facts?.symbols.length
      ? w.facts.symbols.slice(0, maxSymbols).map((s) => {
          const inRange = (x: LineIssueFact) => x.line >= s.lines[0] && x.line <= s.lines[1];
          return {
            id: s.id,
            name: s.name,
            kind: s.kind,
            lines: s.lines,
            ...(s.parentId ? { parentId: s.parentId } : {}),
            complexity: s.complexity,
            maxNesting: s.maxNesting,
            exported: s.exported,
            lintIssues: lint.filter(inRange).length,
            todos: todos.filter(inRange).length,
          };
        })
      : undefined;
    // parents beyond the cut would dangle
    if (symbols) {
      const kept = new Set(symbols.map((s) => s.id));
      for (const s of symbols) if (s.parentId && !kept.has(s.parentId)) delete s.parentId;
      symbolCount += symbols.length;
    }
    return {
      id: w.id,
      loc: w.loc,
      ...(w.lines !== w.loc ? { lineCount: w.lines } : {}),
      complexity: Math.round(w.complexity * 10) / 10,
      language: w.spec.name,
      role: w.role,
      ...(w.role === 'vendored' ? { vendored: true } : {}),
      ...(w.role === 'generated' ? { generated: true } : {}),
      createdAt: iso(h?.createdAt ?? fallbackCreated),
      lastModifiedAt: iso(h?.lastModifiedAt ?? fallbackModified),
      commitCount: h?.commitCount ?? 0,
      churn30: h?.churn30 ?? 0,
      churn90: h?.churn90 ?? 0,
      authors: h?.authors ?? [],
      coverage: null,
      debt,
      ...(symbols ? { symbols } : {}),
    };
  });

  // ---------------------------------------------------------------- tree
  const nodes: TreeNode[] = [{ id: 'root', parentId: null, path: '', name: snap.name, kind: 'dir' }];
  const dirs = new Set<string>();
  const ensureDir = (dir: string): string => {
    if (!dir) return 'root';
    if (!dirs.has(dir)) {
      dirs.add(dir);
      const slash = dir.lastIndexOf('/');
      const parent = ensureDir(slash < 0 ? '' : dir.slice(0, slash));
      nodes.push({ id: dirId(dir), parentId: parent, path: dir, name: dir.slice(slash + 1), kind: 'dir' });
    }
    return dirId(dir);
  };
  for (const w of work) {
    const slash = w.path.lastIndexOf('/');
    const parent = ensureDir(slash < 0 ? '' : w.path.slice(0, slash));
    nodes.push({ id: w.id, parentId: parent, path: w.path, name: w.path.slice(slash + 1), kind: 'file' });
  }

  // ---------------------------------------------------------------- languages, people, timeline, pull requests
  const languages: Record<string, number> = {};
  for (const w of work) if (w.role !== 'vendored' && w.role !== 'generated' && w.spec.name !== 'Other') languages[w.spec.name] = (languages[w.spec.name] ?? 0) + w.size;

  progress('Replaying history', 0.92);
  await tick();
  const contributors = hist ? [...hist.contributors] : [];
  const byPath = new Map(work.map((w, i) => [w.path, { w, m: metrics[i] }]));
  const history = hist
    ? timelineOf(
        snap.history!,
        hist.authorIds,
        (p) => {
          const e = byPath.get(p);
          return e ? { id: e.w.id, loc: e.w.loc, lines: e.w.lines, complexity: e.w.complexity, debt: (e.m.debt as { score: number }).score } : undefined;
        },
        fileId,
      )
    : undefined;
  // contributors referenced by the timeline must exist even past the contributor cap
  if (history) {
    const known = new Set(contributors.map((c) => c.id));
    for (const c of history.commits) if (!known.has(c.authorId)) {
      known.add(c.authorId);
      contributors.push({ id: c.authorId, login: c.authorId.slice(2) });
    }
  }

  let pullRequests: PullRequest[] | undefined;
  if (snap.pullRequests?.length) {
    const known = new Map(contributors.map((c) => [c.login.toLowerCase(), c.id]));
    pullRequests = snap.pullRequests.map((pr) => {
      let authorId = known.get(pr.author.login.toLowerCase());
      if (!authorId) {
        authorId = `u:${pr.author.login.toLowerCase()}`;
        known.set(pr.author.login.toLowerCase(), authorId);
        contributors.push({ id: authorId, login: pr.author.login, ...(pr.author.avatarUrl ? { avatarUrl: pr.author.avatarUrl } : {}) });
      }
      return {
        number: pr.number,
        title: pr.title,
        authorId,
        ...(pr.url ? { url: pr.url } : {}),
        state: pr.draft ? ('draft' as const) : ('open' as const),
        fileIds: pr.paths.filter((p) => byPath.has(p)).map(fileId),
      };
    });
  }

  const model: CityModelInput = {
    schemaVersion: SCHEMA_VERSION,
    repo: {
      owner: snap.owner,
      name: snap.name,
      ...(snap.url ? { url: snap.url } : {}),
      defaultBranch: snap.defaultBranch,
      ...(snap.headSha ? { headSha: snap.headSha } : {}),
      generatedAt: iso(now),
      languages,
      ...(snap.detailUrl ? { detailUrl: snap.detailUrl } : {}),
      ...(snap.puzzlesUrl ? { puzzlesUrl: snap.puzzlesUrl } : {}),
    },
    contributors,
    nodes,
    files: metrics,
    edges,
    ...(history ? { history: { commits: history.commits, keyframes: [], deltas: history.deltas } } : {}),
    ...(pullRequests ? { activity: { pullRequests } } : {}),
  };
  progress('City model ready', 1);
  return { model, index, stats: { files: work.length, parsed, parseErrors, symbols: symbolCount, edges: edges.length, ms: Date.now() - t0 } };
}
