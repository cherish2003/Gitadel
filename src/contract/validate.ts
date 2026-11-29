import { CityModelSchema, FileDetailSchema, type CityModel, type FileDetail, type SymbolSummary } from './schema';

export interface ValidationResult {
  ok: boolean;
  model?: CityModel;
  /** Fatal problems: the model cannot be rendered. */
  errors: string[];
  /** Recoverable problems: the offending records were dropped. */
  warnings: string[];
}

export interface DetailValidationResult {
  ok: boolean;
  detail?: FileDetail;
  errors: string[];
  warnings: string[];
}

const MAX_MESSAGES = 50;

function push(list: string[], msg: string) {
  if (list.length < MAX_MESSAGES) list.push(msg);
  else if (list.length === MAX_MESSAGES) list.push('…more messages truncated');
}

function zodErrors(issues: { path: PropertyKey[]; message: string }[], errors: string[]) {
  for (const issue of issues) push(errors, `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`);
}

/**
 * Normalises a file's symbol list in place: unique ids, line ranges inside the file, valid parents, sorted by
 * start line. Returns the number of symbols that had to be fixed or dropped.
 */
function sanitizeSymbols<T extends Pick<SymbolSummary, 'id' | 'lines' | 'parentId'>>(symbols: T[], lineCount: number): { kept: T[]; fixed: number } {
  const maxLine = Math.max(1, lineCount);
  const seen = new Set<string>();
  let fixed = 0;
  const kept = symbols.filter((s) => {
    if (seen.has(s.id)) {
      fixed++;
      return false;
    }
    seen.add(s.id);
    let [a, b] = s.lines;
    if (a > b) [a, b] = [b, a];
    const ca = Math.min(maxLine, Math.max(1, a));
    const cb = Math.min(maxLine, Math.max(ca, b));
    if (ca !== s.lines[0] || cb !== s.lines[1]) fixed++;
    s.lines = [ca, cb];
    return true;
  });
  for (const s of kept) {
    if (s.parentId !== undefined && (!seen.has(s.parentId) || s.parentId === s.id)) {
      s.parentId = undefined;
      fixed++;
    }
  }
  kept.sort((x, y) => x.lines[0] - y.lines[0] || y.lines[1] - x.lines[1]);
  return { kept, fixed };
}

/**
 * Validates a CityModel: schema validation (zod) plus referential integrity.
 * Dangling references are dropped with a warning so a slightly inconsistent backend payload still renders.
 */
export function validateCityModel(input: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = CityModelSchema.safeParse(input);
  if (!parsed.success) {
    zodErrors(parsed.error.issues, errors);
    return { ok: false, errors, warnings };
  }
  const model = parsed.data;

  const nodeById = new Map<string, (typeof model.nodes)[number]>();
  for (const n of model.nodes) {
    if (nodeById.has(n.id)) push(errors, `nodes: duplicate id "${n.id}"`);
    nodeById.set(n.id, n);
  }
  for (const n of model.nodes) {
    if (n.parentId !== null && !nodeById.has(n.parentId)) {
      push(warnings, `nodes: "${n.id}" references missing parent "${n.parentId}"`);
    }
  }

  const fileIds = new Set<string>();
  const keptFiles = model.files.filter((f) => {
    const node = nodeById.get(f.id);
    if (!node || node.kind !== 'file') {
      push(warnings, `files: "${f.id}" has no matching file node; dropped`);
      return false;
    }
    if (fileIds.has(f.id)) {
      push(errors, `files: duplicate metrics for "${f.id}"`);
      return false;
    }
    fileIds.add(f.id);
    return true;
  });
  if (keptFiles.length === 0) push(errors, 'files: the model contains no renderable files');

  const contributorIds = new Set(model.contributors.map((c) => c.id));
  for (const f of keptFiles) {
    const before = f.authors.length;
    f.authors = f.authors.filter((a) => contributorIds.has(a.contributorId));
    if (f.authors.length !== before) push(warnings, `files: "${f.id}" references unknown contributors; dropped`);
    if (f.symbols) {
      const { kept, fixed } = sanitizeSymbols(f.symbols, f.lineCount ?? f.loc);
      f.symbols = kept;
      if (fixed) push(warnings, `files: "${f.id}" has ${fixed} symbols with duplicate ids, bad line ranges or unknown parents; fixed`);
    }
  }

  const edgesBefore = model.edges.length;
  model.edges = model.edges.filter((e) => fileIds.has(e.from) && fileIds.has(e.to) && e.from !== e.to);
  if (model.edges.length !== edgesBefore) {
    push(warnings, `edges: ${edgesBefore - model.edges.length} edges reference unknown files or self-loops; dropped`);
  }

  if (model.history) {
    const n = model.history.commits.length;
    for (let i = 1; i < n; i++) {
      if (Date.parse(model.history.commits[i].time) < Date.parse(model.history.commits[i - 1].time)) {
        push(warnings, 'history.commits: not in chronological order; sorted by the engine');
        break;
      }
    }
    const badKeyframes = model.history.keyframes.filter((k) => k.commitIndex >= n).length;
    const badDeltas = model.history.deltas.filter((d) => d.commitIndex >= n).length;
    if (badKeyframes || badDeltas) {
      push(warnings, `history: ${badKeyframes + badDeltas} keyframes/deltas point past the last commit; dropped`);
      model.history.keyframes = model.history.keyframes.filter((k) => k.commitIndex < n);
      model.history.deltas = model.history.deltas.filter((d) => d.commitIndex < n);
    }
  }

  if (model.activity) {
    for (const pr of model.activity.pullRequests) pr.fileIds = pr.fileIds.filter((id) => fileIds.has(id));
  }

  model.files = keptFiles;
  return { ok: errors.length === 0, model: errors.length === 0 ? model : undefined, errors, warnings };
}

function fitLength<T>(arr: T[] | undefined, n: number, fill: T, name: string, warnings: string[]): T[] | undefined {
  if (!arr) return arr;
  if (arr.length === n) return arr;
  push(warnings, `${name}: has ${arr.length} entries for ${n} lines; ${arr.length > n ? 'truncated' : 'padded'}`);
  return arr.length > n ? arr.slice(0, n) : arr.concat(new Array<T>(n - arr.length).fill(fill));
}

/**
 * Validates a FileDetail document (building interior). Per-line arrays are fitted to `lineCount`, dangling CFG
 * edges, calls and issues are dropped with warnings. `expect` cross-checks it against the CityModel file.
 */
export function validateFileDetail(input: unknown, expect: { fileId?: string; symbolIds?: Iterable<string> } = {}): DetailValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = FileDetailSchema.safeParse(input);
  if (!parsed.success) {
    zodErrors(parsed.error.issues, errors);
    return { ok: false, errors, warnings };
  }
  const d = parsed.data;
  if (expect.fileId !== undefined && d.fileId !== expect.fileId) {
    push(errors, `fileId: expected "${expect.fileId}", got "${d.fileId}"`);
    return { ok: false, errors, warnings };
  }
  const n = d.lineCount;
  d.source = fitLength(d.source, n, '', 'source', warnings);
  d.coverage = fitLength(d.coverage, n, null, 'coverage', warnings);
  d.blameAgeDays = fitLength(d.blameAgeDays, n, null, 'blameAgeDays', warnings);
  d.blameAuthor = fitLength(d.blameAuthor, n, null, 'blameAuthor', warnings);

  const issuesBefore = d.issues.length;
  d.issues = d.issues.filter((i) => i.line <= n);
  if (d.issues.length !== issuesBefore) push(warnings, `issues: ${issuesBefore - d.issues.length} point past the last line; dropped`);

  const { kept, fixed } = sanitizeSymbols(d.symbols, n);
  d.symbols = kept;
  if (fixed) push(warnings, `symbols: ${fixed} with duplicate ids, bad line ranges or unknown parents; fixed`);
  const symbolIds = new Set(d.symbols.map((s) => s.id));
  if (expect.symbolIds) {
    const known = new Set(expect.symbolIds);
    const unknown = d.symbols.filter((s) => !known.has(s.id)).length;
    if (unknown) push(warnings, `symbols: ${unknown} are not in the CityModel file's symbols`);
  }

  const maxLine = Math.max(1, n);
  for (const s of d.symbols) {
    if (s.cfg) {
      const ids = new Set<string>();
      const nodesBefore = s.cfg.nodes.length;
      s.cfg.nodes = s.cfg.nodes.filter((node) => {
        if (ids.has(node.id)) return false;
        ids.add(node.id);
        const a = Math.min(maxLine, Math.max(1, Math.min(node.lines[0], node.lines[1])));
        node.lines = [a, Math.min(maxLine, Math.max(a, node.lines[1]))];
        return true;
      });
      if (s.cfg.nodes.length !== nodesBefore) push(warnings, `symbols.${s.id}.cfg: ${nodesBefore - s.cfg.nodes.length} duplicate node ids; dropped`);
      const edgesBefore = s.cfg.edges.length;
      s.cfg.edges = s.cfg.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
      if (s.cfg.edges.length !== edgesBefore) push(warnings, `symbols.${s.id}.cfg: ${edgesBefore - s.cfg.edges.length} edges reference unknown nodes; dropped`);
      if (s.cfg.nodes.length && !s.cfg.nodes.some((x) => x.kind === 'entry')) push(warnings, `symbols.${s.id}.cfg: no entry node; the first node is used`);
    }
    const callsBefore = s.calls.length;
    s.calls = s.calls.filter((c) => c.line <= n && (c.external !== undefined || (c.symbolId !== undefined && symbolIds.has(c.symbolId))));
    if (s.calls.length !== callsBefore) push(warnings, `symbols.${s.id}.calls: ${callsBefore - s.calls.length} reference unknown callees or lines; dropped`);
  }
  return { ok: true, detail: d, errors, warnings };
}
