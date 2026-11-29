import { DEBT_KINDS, SYMBOL_KINDS, type CityModel, type FileRole } from '../../contract';
import { assignDistricts, buildLayout, routeFlows } from '../layout/layout';
import {
  ARCHETYPE_INDEX,
  ROLE_INDEX,
  SYMPTOMS,
  SYMPTOM_GUARDED,
  archetypeFor,
  contributorColor,
  floorsFor,
  footprintFor,
  languageColor,
  levelFor,
  tierFor,
} from '../mapping/visual';
import { classifyRole } from '../../shared/file-role';
import { buildTimeline } from './timeline';
import {
  DEBT_KIND_COUNT,
  FLAG_DELETED,
  FLAG_GENERATED,
  FLAG_SYNTHETIC,
  FLAG_TOWNHALL,
  FLAG_VENDORED,
  SYM_COMPLEX,
  SYM_EXPORTED,
  SYM_LEAF,
  SYM_RECENT,
  SYM_UNUSED,
  type CityData,
  type CityStats,
  type DistrictInfo,
  type EdgeTable,
  type FileTable,
  type PullRequestInfo,
  type SymbolTable,
} from './types';

const DAY = 86_400_000;

const EXT_LANG: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  go: 'Go', py: 'Python', java: 'Java', kt: 'Kotlin', rs: 'Rust', cs: 'C#', cpp: 'C++', cc: 'C++', c: 'C', h: 'C',
  rb: 'Ruby', php: 'PHP', swift: 'Swift', dart: 'Dart', scala: 'Scala', ex: 'Elixir', vue: 'Vue', svelte: 'Svelte',
  css: 'CSS', scss: 'SCSS', html: 'HTML', md: 'Markdown', yml: 'YAML', yaml: 'YAML', json: 'JSON', toml: 'TOML',
  xml: 'XML', tf: 'HCL', sh: 'Shell', svg: 'SVG', proto: 'Protocol Buffer',
};

export function guessLanguage(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (/^dockerfile/i.test(name)) return 'Dockerfile';
  if (/^makefile$/i.test(name)) return 'Makefile';
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  return EXT_LANG[ext] ?? 'Other';
}

export type ProgressFn = (stage: string, fraction: number) => void;

/** Turns a validated CityModel into the engine's column-oriented CityData (runs inside the worker). */
export function prepareCity(model: CityModel, warnings: string[] = [], progress: ProgressFn = () => {}): CityData {
  const timings: Record<string, number> = {};
  let t0 = performance.now();
  const lap = (name: string) => {
    const t = performance.now();
    timings[name] = Math.round(t - t0);
    t0 = t;
  };
  const now = Date.parse(model.repo.generatedAt);
  const pathById = new Map<string, string>();
  for (const n of model.nodes) if (n.kind === 'file') pathById.set(n.id, n.path);

  // ---------------------------------------------------------------- building rows: live files + deleted files from history
  const ids: string[] = [];
  const paths: string[] = [];
  const idToIndex = new Map<string, number>();
  for (const f of model.files) {
    idToIndex.set(f.id, ids.length);
    ids.push(f.id);
    paths.push(pathById.get(f.id)!);
  }
  const liveCount = ids.length;
  const ghostPaths = new Map<string, string>();
  if (model.history) {
    for (const kf of model.history.keyframes) for (const s of kf.files) if (!idToIndex.has(s.id) && s.path) ghostPaths.set(s.id, s.path);
    for (const d of model.history.deltas) for (const ch of d.changes) if (!idToIndex.has(ch.id) && ch.path) ghostPaths.set(ch.id, ch.path);
  }
  const livePaths = new Set(paths);
  for (const [id, path] of ghostPaths) {
    if (livePaths.has(path)) continue; // same path re-created under another id: reuse the live plot
    idToIndex.set(id, ids.length);
    ids.push(id);
    paths.push(path);
    livePaths.add(path);
  }
  // Town Hall: the shallowest entry point (≤ 2 directories deep) or a synthetic building for the repo.
  const roleOf: FileRole[] = new Array(ids.length);
  for (let i = 0; i < ids.length; i++) {
    const f = i < liveCount ? model.files[i] : undefined;
    let role: FileRole = f?.role ?? classifyRole(paths[i], f?.language ?? guessLanguage(paths[i]));
    if (f?.vendored) role = 'vendored';
    else if (f?.generated) role = 'generated';
    roleOf[i] = role;
  }
  const inDegree = new Float32Array(ids.length);
  for (const e of model.edges) {
    const b = idToIndex.get(e.to);
    if (b !== undefined) inDegree[b] += e.weight;
  }
  let townHall = -1;
  let thDepth = Infinity;
  for (let i = 0; i < liveCount; i++) {
    if (roleOf[i] !== 'entry') continue;
    const depth = paths[i].split('/').length - 1;
    if (depth > 2) continue;
    if (depth < thDepth || (depth === thDepth && inDegree[i] > inDegree[townHall])) {
      townHall = i;
      thDepth = depth;
    }
  }
  const synthetic = townHall < 0;
  if (synthetic) {
    townHall = ids.length;
    ids.push('__townhall__');
    paths.push('');
    roleOf.push('entry');
  }
  const count = ids.length;
  lap('rows');
  progress('Deriving metrics', 0.1);

  // ---------------------------------------------------------------- contributors, languages
  const contributors = model.contributors.map((c, i) => ({
    id: c.id,
    login: c.login,
    name: c.name,
    avatarUrl: c.avatarUrl,
    color: c.color ?? contributorColor(i),
  }));
  const contributorIndex = new Map(model.contributors.map((c, i) => [c.id, i]));
  const languages: string[] = [];
  const langIndex = new Map<string, number>();
  const langOf = (l: string) => {
    let k = langIndex.get(l);
    if (k === undefined) {
      k = languages.length;
      languages.push(l);
      langIndex.set(l, k);
    }
    return k;
  };

  // ---------------------------------------------------------------- file table
  const files: FileTable = {
    count,
    ids,
    paths,
    role: new Uint8Array(count),
    archetype: new Uint8Array(count),
    lang: new Uint16Array(count),
    flags: new Uint8Array(count),
    loc: new Float32Array(count),
    complexity: new Float32Array(count),
    debt: new Float32Array(count),
    coverage: new Float32Array(count).fill(NaN),
    churn30: new Float32Array(count),
    churn90: new Float32Array(count),
    commits: new Float32Array(count),
    createdAt: new Float64Array(count),
    modifiedAt: new Float64Array(count),
    breakdown: new Float32Array(count * DEBT_KIND_COUNT),
    exposure: new Float32Array(count),
    level: new Uint8Array(count),
    floors: new Uint8Array(count),
    tier: new Uint8Array(count),
    size: new Uint8Array(count),
    symptoms: new Uint16Array(count),
    owner: new Int32Array(count).fill(-1),
    busFactor: new Uint8Array(count),
    authorOffset: new Int32Array(count + 1),
    authorIdx: new Int32Array(0),
    authorShare: new Float32Array(0),
    district: new Int32Array(count).fill(-1),
    x: new Int32Array(count),
    y: new Int32Array(count),
    prCount: new Uint8Array(count),
  };
  const authorIdx: number[] = [];
  const authorShare: number[] = [];
  let hasCoverage = false;
  for (let i = 0; i < count; i++) {
    files.role[i] = ROLE_INDEX[roleOf[i]];
    files.authorOffset[i] = authorIdx.length;
    if (i < liveCount) {
      const f = model.files[i];
      files.lang[i] = langOf(f.language);
      files.loc[i] = f.loc;
      files.complexity[i] = f.complexity;
      files.debt[i] = f.debt.score;
      if (f.coverage !== null && f.coverage !== undefined) {
        files.coverage[i] = f.coverage;
        hasCoverage = true;
      }
      files.churn30[i] = f.churn30;
      files.churn90[i] = f.churn90;
      files.commits[i] = f.commitCount;
      files.createdAt[i] = Date.parse(f.createdAt);
      files.modifiedAt[i] = Date.parse(f.lastModifiedAt);
      DEBT_KINDS.forEach((k, j) => (files.breakdown[i * DEBT_KIND_COUNT + j] = f.debt.breakdown[k]));
      if (f.vendored || roleOf[i] === 'vendored') files.flags[i] |= FLAG_VENDORED;
      if (f.generated || roleOf[i] === 'generated') files.flags[i] |= FLAG_GENERATED;
      const sorted = [...f.authors].sort((a, b) => b.share - a.share);
      let acc = 0;
      let bus = 0;
      for (const a of sorted) {
        const ci = contributorIndex.get(a.contributorId);
        if (ci === undefined) continue;
        authorIdx.push(ci);
        authorShare.push(a.share);
        if (acc <= 0.5) {
          acc += a.share;
          bus++;
        }
      }
      if (sorted.length) files.owner[i] = contributorIndex.get(sorted[0].contributorId) ?? -1;
      files.busFactor[i] = Math.max(sorted.length ? 1 : 0, bus);
    } else if (i === townHall && synthetic) {
      files.flags[i] |= FLAG_SYNTHETIC;
      files.lang[i] = langOf('Other');
    } else {
      files.flags[i] |= FLAG_DELETED;
      files.lang[i] = langOf(guessLanguage(paths[i]));
      if (roleOf[i] === 'vendored') files.flags[i] |= FLAG_VENDORED;
      if (roleOf[i] === 'generated') files.flags[i] |= FLAG_GENERATED;
    }
  }
  files.authorOffset[count] = authorIdx.length;
  files.authorIdx = Int32Array.from(authorIdx);
  files.authorShare = Float32Array.from(authorShare);
  files.flags[townHall] |= FLAG_TOWNHALL;

  // ---------------------------------------------------------------- edges (CSR)
  const E = model.edges.length;
  const edges: EdgeTable = {
    count: E,
    from: new Int32Array(E),
    to: new Int32Array(E),
    kind: new Uint8Array(E),
    weight: new Float32Array(E),
    outOffset: new Int32Array(count + 1),
    outEdges: new Int32Array(E),
    inOffset: new Int32Array(count + 1),
    inEdges: new Int32Array(E),
  };
  model.edges.forEach((e, k) => {
    edges.from[k] = idToIndex.get(e.from)!;
    edges.to[k] = idToIndex.get(e.to)!;
    edges.kind[k] = e.kind === 'import' ? 0 : e.kind === 'test' ? 1 : 2;
    edges.weight[k] = e.weight;
  });
  for (let k = 0; k < E; k++) {
    edges.outOffset[edges.from[k] + 1]++;
    edges.inOffset[edges.to[k] + 1]++;
  }
  for (let i = 0; i < count; i++) {
    edges.outOffset[i + 1] += edges.outOffset[i];
    edges.inOffset[i + 1] += edges.inOffset[i];
  }
  {
    const oc = edges.outOffset.slice(0, count);
    const ic = edges.inOffset.slice(0, count);
    for (let k = 0; k < E; k++) {
      edges.outEdges[oc[edges.from[k]]++] = k;
      edges.inEdges[ic[edges.to[k]]++] = k;
    }
  }
  lap('table');
  const symbols = buildSymbolTable(model, count, now);
  lap('symbols');

  // ---------------------------------------------------------------- timeline
  progress('Indexing history', 0.25);
  const timeline = model.history
    ? buildTimeline(
        model.history,
        idToIndex,
        count,
        (b) => b < liveCount,
        (b) => ({ loc: files.loc[b], complexity: files.complexity[b], debt: files.debt[b], coverage: files.coverage[b] }),
        contributorIndex,
      )
    : null;
  let maxLoc = files.loc;
  if (timeline) {
    maxLoc = files.loc.slice();
    for (let b = 0; b < count; b++) {
      const lo = timeline.evOffset[b];
      const hi = timeline.evOffset[b + 1];
      for (let k = lo; k < hi; k++) if (timeline.evLoc[k] > maxLoc[b]) maxLoc[b] = timeline.evLoc[k];
      if (b >= liveCount && hi > lo) {
        // deleted file: metrics at the moment before deletion
        let last = hi - 1;
        while (last > lo && timeline.evOp[last] === 2) last--;
        files.loc[b] = timeline.evLoc[last];
        files.complexity[b] = timeline.evComplexity[last];
        files.debt[b] = timeline.evDebt[last];
        files.coverage[b] = timeline.evCoverage[last];
        files.createdAt[b] = timeline.commitTime[timeline.evCommit[lo]];
        files.modifiedAt[b] = timeline.commitTime[timeline.evCommit[hi - 1]];
        let n = 0;
        for (let k = lo; k < hi; k++) if (timeline.evOp[k] !== 2) n++;
        files.commits[b] = n;
      }
    }
  }
  lap('timeline');

  // ---------------------------------------------------------------- derived visuals
  progress('Deriving metrics', 0.35);
  for (let i = 0; i < count; i++) {
    const role = roleOf[i];
    const size = i === townHall ? (count > 3000 ? 6 : count > 800 ? 5 : 4) : footprintFor(role, maxLoc[i]);
    files.size[i] = size;
    files.archetype[i] = i === townHall ? ARCHETYPE_INDEX.townhall : ARCHETYPE_INDEX[archetypeFor(role, size)];
    files.floors[i] = floorsFor(files.loc[i], files.complexity[i]);
    const ageDays = Math.max(0, (now - files.createdAt[i]) / DAY);
    const stability = 1 - Math.min(1, files.churn90[i] / (files.loc[i] + 30) / 1.2);
    files.level[i] = levelFor(files.commits[i], ageDays, stability);
  }
  // exposure: debt inherited from dependencies, 1-2 hops
  const e1 = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    let w = 0;
    let s = 0;
    for (let k = edges.outOffset[i]; k < edges.outOffset[i + 1]; k++) {
      const e = edges.outEdges[k];
      if (edges.kind[e] === 1) continue;
      w += edges.weight[e];
      s += edges.weight[e] * files.debt[edges.to[e]];
    }
    e1[i] = w > 0 ? s / w : 0;
  }
  for (let i = 0; i < count; i++) {
    let w = 0;
    let s = 0;
    for (let k = edges.outOffset[i]; k < edges.outOffset[i + 1]; k++) {
      const e = edges.outEdges[k];
      if (edges.kind[e] === 1) continue;
      w += edges.weight[e];
      s += edges.weight[e] * e1[edges.to[e]];
    }
    files.exposure[i] = w > 0 ? 0.7 * e1[i] + 0.3 * (s / w) : 0;
  }
  computeConditions(files);
  lap('derive');

  // ---------------------------------------------------------------- districts
  progress('Planning districts', 0.45);
  const assignment = assignDistricts(paths, (i) => i === townHall);
  const D = assignment.districts.length;
  files.district = assignment.districtOf;
  const dLoc = new Float64Array(D);
  const dDebt = new Float64Array(D);
  const dDebtW = new Float64Array(D);
  const dCov = new Float64Array(D);
  const dCovW = new Float64Array(D);
  const dSrcW = new Float64Array(D);
  const dLevel = new Float64Array(D);
  const dCount = new Float64Array(D);
  const dVend = new Float64Array(D);
  const dLang: Map<number, number>[] = Array.from({ length: D }, () => new Map());
  for (let i = 0; i < count; i++) {
    const d = assignment.districtOf[i];
    if (d < 0 || files.flags[i] & FLAG_DELETED) continue;
    const w = Math.max(1, files.loc[i]);
    dCount[d]++;
    dLoc[d] += files.loc[i];
    dLevel[d] += files.level[i];
    if (files.flags[i] & (FLAG_VENDORED | FLAG_GENERATED)) dVend[d]++;
    else {
      dDebt[d] += files.debt[i] * w;
      dDebtW[d] += w;
    }
    const role = roleOf[i];
    if (role === 'source' || role === 'entry') {
      dSrcW[d] += w;
      if (!Number.isNaN(files.coverage[i])) {
        dCov[d] += files.coverage[i] * w;
        dCovW[d] += w;
      }
    }
    const lm = dLang[d];
    lm.set(files.lang[i], (lm.get(files.lang[i]) ?? 0) + files.loc[i] + 1);
  }
  const centrality = new Float64Array(D);
  for (let k = 0; k < E; k++) {
    if (edges.kind[k] === 1) continue;
    const a = assignment.districtOf[edges.from[k]];
    const b = assignment.districtOf[edges.to[k]];
    if (b >= 0 && a !== b) centrality[b] += edges.weight[k];
  }
  const districtInfo = assignment.districts.map((d, i) => {
    let lang = 0;
    let best = -1;
    for (const [l, v] of dLang[i]) if (v > best) [lang, best] = [l, v];
    const language = languages[lang] ?? 'Other';
    const coverage = !hasCoverage ? NaN : dSrcW[i] > 0 ? dCov[i] / dSrcW[i] : NaN;
    return {
      index: i,
      name: d.name,
      path: d.path,
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      fileCount: dCount[i],
      loc: dLoc[i],
      avgDebt: dDebtW[i] > 0 ? dDebt[i] / dDebtW[i] : 0,
      coverage,
      level: dCount[i] ? Math.round(dLevel[i] / dCount[i]) : 1,
      language,
      color: languageColor(language),
      vendoredShare: dCount[i] ? dVend[i] / dCount[i] : 0,
      centrality: centrality[i] + Math.log1p(dCount[i]) * 0.5,
    } satisfies DistrictInfo;
  });
  lap('districts');

  // ---------------------------------------------------------------- layout + flows
  progress('Laying out the village', 0.55);
  const { layout, bx, by, districtRects } = buildLayout({
    paths,
    size: files.size,
    townHall,
    assignment,
    districtInfo,
  });
  files.x = bx;
  files.y = by;
  districtRects.forEach((r, i) => Object.assign(districtInfo[i], r));
  lap('layout');
  progress('Routing dependency roads', 0.8);
  routeFlows({
    layout,
    districtRects,
    districtOf: assignment.districtOf,
    edgeFrom: edges.from,
    edgeTo: edges.to,
    edgeKind: edges.kind,
    edgeWeight: edges.weight,
    debt: files.debt,
  });
  lap('flows');

  // ---------------------------------------------------------------- pull requests
  const pullRequests: PullRequestInfo[] = (model.activity?.pullRequests ?? []).map((pr) => {
    const fl = pr.fileIds.map((id) => idToIndex.get(id)).filter((v): v is number => v !== undefined);
    for (const b of fl) files.prCount[b] = Math.min(255, files.prCount[b] + 1);
    return { number: pr.number, title: pr.title, author: contributorIndex.get(pr.authorId) ?? -1, url: pr.url, state: pr.state, files: fl };
  });

  // ---------------------------------------------------------------- stats
  const stats = computeStats(files, liveCount, contributors.length, timeline, now, townHall);
  if (synthetic) {
    files.debt[townHall] = stats.avgDebt;
    files.level[townHall] = stats.townHallLevel;
    files.floors[townHall] = 3;
    files.loc[townHall] = stats.loc;
    files.createdAt[townHall] = stats.oldest;
    files.modifiedAt[townHall] = stats.newest;
    files.tier[townHall] = tierFor(stats.avgDebt);
  }
  lap('stats');
  progress('Building the village', 0.9);

  return {
    repo: model.repo,
    contributors,
    languages,
    files,
    edges,
    symbols,
    districts: districtInfo,
    layout,
    timeline,
    pullRequests,
    stats,
    hasCoverage,
    warnings,
    timings,
  };
}

/** Flattens per-file `symbols` into a CSR symbol table aligned with the building rows (live files come first). */
export function buildSymbolTable(model: CityModel, buildingCount: number, now: number): SymbolTable {
  let total = 0;
  for (const f of model.files) total += f.symbols?.length ?? 0;
  const t: SymbolTable = {
    count: total,
    offset: new Int32Array(buildingCount + 1),
    ids: new Array(total),
    names: new Array(total),
    kind: new Uint8Array(total),
    parent: new Int32Array(total).fill(-1),
    start: new Int32Array(total),
    end: new Int32Array(total),
    complexity: new Float32Array(total),
    nesting: new Uint8Array(total),
    coverage: new Float32Array(total).fill(NaN),
    lint: new Uint16Array(total),
    todos: new Uint16Array(total),
    flags: new Uint8Array(total),
    modifiedAt: new Float64Array(total),
  };
  const recent = now - 30 * DAY;
  let k = 0;
  for (let b = 0; b < buildingCount; b++) {
    t.offset[b] = k;
    const syms = b < model.files.length ? model.files[b].symbols : undefined;
    if (!syms?.length) continue;
    // validation already sorted by start line; keep a defensive sort for unvalidated callers
    const sorted = syms.slice().sort((x, y) => x.lines[0] - y.lines[0] || y.lines[1] - x.lines[1]);
    const local = new Map<string, number>();
    const hasChild = new Set<string>();
    sorted.forEach((s, i) => local.set(s.id, k + i));
    for (const s of sorted) if (s.parentId) hasChild.add(s.parentId);
    for (const s of sorted) {
      t.ids[k] = s.id;
      t.names[k] = s.name;
      t.kind[k] = Math.max(0, SYMBOL_KINDS.indexOf(s.kind));
      t.parent[k] = s.parentId !== undefined ? (local.get(s.parentId) ?? -1) : -1;
      t.start[k] = s.lines[0];
      t.end[k] = s.lines[1];
      t.complexity[k] = s.complexity;
      t.nesting[k] = Math.min(255, s.maxNesting);
      if (s.coverage !== null && s.coverage !== undefined) t.coverage[k] = s.coverage;
      t.lint[k] = Math.min(65535, s.lintIssues);
      t.todos[k] = Math.min(65535, s.todos);
      const mod = s.lastModifiedAt ? Date.parse(s.lastModifiedAt) : 0;
      t.modifiedAt[k] = mod;
      let flags = 0;
      if (s.exported) flags |= SYM_EXPORTED;
      if (s.unused) flags |= SYM_UNUSED;
      if (mod && mod >= recent) flags |= SYM_RECENT;
      if (s.complexity >= 10 || s.maxNesting >= 4) flags |= SYM_COMPLEX;
      if (!hasChild.has(s.id)) flags |= SYM_LEAF;
      t.flags[k] = flags;
      k++;
    }
  }
  t.offset[buildingCount] = k;
  return t;
}

/** Debt tier + symptom bits, recomputed whenever debt values change (e.g. timeline scrubbing). */
export function computeConditions(files: FileTable, indices?: Iterable<number>): void {
  const run = (i: number) => {
    const excluded = files.flags[i] & (FLAG_VENDORED | FLAG_GENERATED);
    if (excluded) {
      files.tier[i] = 0;
      files.symptoms[i] = 0;
      return;
    }
    const tier = tierFor(files.debt[i]);
    files.tier[i] = tier;
    let bits = 0;
    const role = files.role[i];
    const isSource = role === ROLE_INDEX.source || role === ROLE_INDEX.entry;
    for (const s of SYMPTOMS) {
      if (s.kind === 'missingTests' && !isSource) continue;
      const v = files.breakdown[i * DEBT_KIND_COUNT + DEBT_KINDS.indexOf(s.kind)];
      if (v >= s.min && tier >= s.minTier) bits |= 1 << s.bit;
    }
    if (isSource && files.coverage[i] >= 0.6) bits |= SYMPTOM_GUARDED;
    files.symptoms[i] = bits;
  };
  if (indices) for (const i of indices) run(i);
  else for (let i = 0; i < files.count; i++) run(i);
}

function computeStats(
  files: FileTable,
  liveCount: number,
  contributorCount: number,
  timeline: CityData['timeline'],
  now: number,
  townHall: number,
): CityStats {
  let loc = 0;
  let debtW = 0;
  let debtSum = 0;
  let debtPoints = 0;
  let cov = 0;
  let covW = 0;
  let oldest = Infinity;
  let newest = -Infinity;
  const tierCounts = [0, 0, 0, 0, 0];
  const churns: number[] = [];
  let live = 0;
  for (let i = 0; i < files.count; i++) {
    if (files.flags[i] & (FLAG_DELETED | FLAG_SYNTHETIC)) continue;
    live++;
    loc += files.loc[i];
    if (files.createdAt[i]) oldest = Math.min(oldest, files.createdAt[i]);
    newest = Math.max(newest, files.modifiedAt[i]);
    churns.push(files.churn90[i]);
    if (!Number.isNaN(files.coverage[i])) {
      cov += files.coverage[i] * Math.max(1, files.loc[i]);
      covW += Math.max(1, files.loc[i]);
    }
    if (files.flags[i] & (FLAG_VENDORED | FLAG_GENERATED)) continue;
    const w = Math.max(1, files.loc[i]);
    debtW += w;
    debtSum += files.debt[i] * w;
    debtPoints += (files.debt[i] / 100) * files.loc[i];
    tierCounts[files.tier[i]]++;
  }
  churns.sort((a, b) => a - b);
  const avgDebt = debtW ? debtSum / debtW : 0;
  const nonVendored = tierCounts.reduce((a, b) => a + b, 0) || 1;
  const healthScore = Math.round(Math.max(0, Math.min(100, 100 - avgDebt * 1.1 - (tierCounts[4] / nonVendored) * 100 * 0.6)));
  const ageDays = Number.isFinite(oldest) ? (now - oldest) / DAY : 0;
  const maturity = 0.5 * Math.min(1, ageDays / 1460) + 0.5 * Math.min(1, Math.log10(Math.max(1, live)) / 4.5);
  const townHallLevel = Math.max(1, Math.min(10, Math.round(1 + 9 * (0.45 * maturity + 0.55 * (healthScore / 100)))));
  let active: number;
  if (timeline) {
    const seen = new Set<number>();
    for (let c = timeline.commitCount - 1; c >= 0 && timeline.commitTime[c] >= now - 30 * DAY; c--) seen.add(timeline.commitAuthor[c]);
    seen.delete(-1);
    active = seen.size;
  } else {
    const seen = new Set<number>();
    for (let i = 0; i < files.count; i++) if (files.modifiedAt[i] >= now - 30 * DAY && files.owner[i] >= 0) seen.add(files.owner[i]);
    active = seen.size;
  }
  void townHall;
  return {
    files: live,
    liveFiles: liveCount,
    loc,
    avgDebt,
    debtPoints: Math.round(debtPoints),
    coverage: covW ? cov / covW : NaN,
    healthScore,
    townHallLevel,
    activeContributors: active,
    contributors: contributorCount,
    tierCounts,
    maxChurn90: churns.length ? Math.max(1, churns[Math.floor(churns.length * 0.99)]) : 1,
    oldest: Number.isFinite(oldest) ? oldest : now,
    newest: Number.isFinite(newest) ? newest : now,
  };
}
