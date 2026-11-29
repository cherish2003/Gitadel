import { DEBT_KINDS, SYMBOL_KINDS, validateFileDetail, type FileDetail, type FileDetailInput, type SymbolSummary } from '../contract';
import { DEBT_KIND_COUNT, SYM_EXPORTED, SYM_UNUSED, type CityData } from '../engine/data/types';
import { hashString } from '../shared/random';

export type DetailSource = 'api' | 'browser' | 'mock' | 'model' | 'puzzle';

export type DetailResult =
  | { ok: true; detail: FileDetail; source: DetailSource; warnings: string[] }
  | { ok: false; error: string; details: string[] };

const cache = new Map<string, DetailResult & { ok: true }>();
const MAX_CACHE = 40;

let provider: ((fileId: string) => Promise<FileDetailInput>) | null = null;

/** Detail for cities analyzed in the browser: the analysis worker builds it from the downloaded source. */
export function setDetailProvider(p: ((fileId: string) => Promise<FileDetailInput>) | null) {
  provider = p;
  cache.clear();
}

/** CityModel symbols of building b, back in contract form. */
export function symbolsOf(data: CityData, b: number): SymbolSummary[] {
  const s = data.symbols;
  const out: SymbolSummary[] = [];
  for (let k = s.offset[b]; k < s.offset[b + 1]; k++) {
    out.push({
      id: s.ids[k],
      name: s.names[k],
      kind: SYMBOL_KINDS[s.kind[k]],
      lines: [s.start[k], s.end[k]],
      ...(s.parent[k] >= 0 ? { parentId: s.ids[s.parent[k]] } : {}),
      complexity: s.complexity[k],
      maxNesting: s.nesting[k],
      exported: (s.flags[k] & SYM_EXPORTED) !== 0,
      ...(Number.isNaN(s.coverage[k]) ? {} : { coverage: s.coverage[k] }),
      lintIssues: s.lint[k],
      todos: s.todos[k],
      ...(s.modifiedAt[k] ? { lastModifiedAt: new Date(s.modifiedAt[k]).toISOString() } : {}),
      ...(s.flags[k] & SYM_UNUSED ? { unused: true } : {}),
    });
  }
  return out;
}

/** Expands a detailUrl template: {id} / {path} are URL-encoded, relative URLs resolve against the page. */
export function detailUrlFor(template: string, id: string, path: string): string {
  const url = template.replaceAll('{id}', encodeURIComponent(id)).replaceAll('{path}', encodeURIComponent(path));
  return new URL(url, window.location.href).href;
}

function remember(key: string, r: DetailResult & { ok: true }) {
  cache.set(key, r);
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
  return r;
}

/**
 * Line-level detail for one building. Sources, in order:
 *  1. `repo.detailUrl` — GET {template} → FileDetail JSON (the analysis server);
 *  2. a registered provider — cities analyzed in the browser;
 *  3. mock cities (`repo.synthetic`) — synthesized source, coverage and control flow;
 *  4. otherwise the CityModel's own symbols (functions without control flow, no source).
 */
export async function loadFileDetail(data: CityData, b: number, signal?: AbortSignal): Promise<DetailResult> {
  const f = data.files;
  const id = f.ids[b];
  const path = f.paths[b];
  const key = `${data.repo.owner}/${data.repo.name}@${data.repo.headSha ?? data.repo.generatedAt}:${id}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const symbols = symbolsOf(data, b);
  const symbolIds = symbols.map((s) => s.id);

  if (data.repo.detailUrl) {
    let json: unknown;
    try {
      const res = await fetch(detailUrlFor(data.repo.detailUrl, id, path), { signal, headers: { accept: 'application/json' } });
      if (!res.ok) return { ok: false, error: `Detail request failed: HTTP ${res.status}`, details: [path] };
      json = await res.json();
    } catch (err) {
      return { ok: false, error: `Detail request failed: ${(err as Error).message}`, details: [path] };
    }
    const v = validateFileDetail(json, { fileId: id, symbolIds });
    if (!v.ok || !v.detail) return { ok: false, error: 'The FileDetail document is invalid', details: v.errors };
    if (!v.detail.symbols.length && symbols.length) v.detail.symbols = symbols.map((s) => ({ ...s, calls: [] }));
    return remember(key, { ok: true, detail: v.detail, source: 'api', warnings: v.warnings });
  }

  if (provider) {
    let json: unknown;
    try {
      json = await provider(id);
    } catch (err) {
      return { ok: false, error: (err as Error).message, details: [path] };
    }
    const v = validateFileDetail(json, { fileId: id, symbolIds });
    if (!v.ok || !v.detail) return { ok: false, error: 'The FileDetail document is invalid', details: v.errors };
    return remember(key, { ok: true, detail: v.detail, source: 'browser', warnings: v.warnings });
  }

  if (data.repo.synthetic) {
    const { generateFileDetail } = await import('../mock/detail');
    const breakdown = (k: string) => f.breakdown[b * DEBT_KIND_COUNT + DEBT_KINDS.indexOf(k as (typeof DEBT_KINDS)[number])];
    const authors: string[] = [];
    for (let k = f.authorOffset[b]; k < f.authorOffset[b + 1]; k++) authors.push(data.contributors[f.authorIdx[k]].id);
    const detail = generateFileDetail({
      fileId: id,
      path,
      language: data.languages[f.lang[b]],
      loc: Math.max(1, Math.round(f.loc[b])),
      coverage: Number.isNaN(f.coverage[b]) ? null : f.coverage[b],
      lintSeverity: breakdown('lint'),
      todoSeverity: breakdown('todos'),
      createdAt: f.createdAt[b],
      modifiedAt: f.modifiedAt[b],
      now: Date.parse(data.repo.generatedAt),
      authors: authors.length ? authors : data.contributors.slice(0, 1).map((c) => c.id),
      symbols,
      seed: hashString(data.repo.headSha ?? data.repo.name),
    });
    const v = validateFileDetail(detail, { fileId: id, symbolIds });
    if (!v.ok || !v.detail) return { ok: false, error: 'Synthesized detail is invalid', details: v.errors };
    return remember(key, { ok: true, detail: v.detail, source: 'mock', warnings: v.warnings });
  }

  const lineCount = Math.max(1, Math.round(f.loc[b]), ...symbols.map((s) => s.lines[1]));
  // no function list either (contract 1.0 models): the whole file is one hall
  const halls = symbols.length
    ? symbols
    : [{ id: `${id}#file`, name: path.slice(path.lastIndexOf('/') + 1), kind: 'function' as const, lines: [1, lineCount] as [number, number], complexity: Math.max(1, f.complexity[b]), maxNesting: 0, exported: true, lintIssues: 0, todos: 0 }];
  const v = validateFileDetail({ schemaVersion: '1.1', fileId: id, path, lineCount, symbols: halls.map((s) => ({ ...s, calls: [] })) }, { fileId: id });
  if (!v.ok || !v.detail) return { ok: false, error: 'No line-level detail available', details: v.errors };
  return remember(key, {
    ok: true,
    detail: v.detail,
    source: 'model',
    warnings: ['This data source has no repo.detailUrl: functions are shown without control flow, source or line coverage.', ...v.warnings],
  });
}
