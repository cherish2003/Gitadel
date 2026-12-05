import { getEngine, useApp, type IngestInfo, type Source } from './store';
import { loadFileDetail, setDetailProvider, type DetailResult } from './detail';
import { puzzleDetail } from './puzzles';
import { CityLoadError, loadCityInWorker } from '../engine/worker/client';
import type { WorkerRequest } from '../engine/worker/city.worker';
import type { Filter } from '../engine/CityEngine';
import type { LensId } from '../engine/mapping/lenses';
import { analyzeInBrowser, analyzeOnServer, browserDetail, githubToken, releaseBrowserCity, serverStatus } from '../ingest/client';
import { floorsOf, riskiestFloor } from '../interior/floors';
import { parseRepoInput } from '../shared/repo';

let loadToken = 0;
let loadAbort: AbortController | null = null;

/** Share of the progress bar used by the repository analysis (the rest is layout). */
const ANALYSIS_SHARE = 0.85;

/**
 * Turns a GitHub source into a city-worker request: the analysis server when it runs (or when asked for), the
 * in-browser analyzer otherwise.
 */
async function analyzeGithub(source: Extract<Source, { kind: 'github' }>, signal: AbortSignal, progress: (stage: string, fraction: number) => void): Promise<{ req: WorkerRequest; ingest: IngestInfo }> {
  const repo = parseRepoInput(source.repo);
  if (!repo) throw new CityLoadError(`"${source.repo}" is not a GitHub repository`, ['Use owner/name or https://github.com/owner/name']);
  const ref = source.ref || repo.ref;
  const label = `${repo.owner}/${repo.name}`;
  const via = source.via ?? 'auto';
  const server = via === 'browser' ? { ok: false } : await serverStatus(true);
  if (via === 'server' && !server.ok) throw new CityLoadError('The analysis server is not running', ['Start it with "npm run server" (or docker compose up), or analyze in the browser instead.']);
  if (server.ok) {
    setDetailProvider(null);
    releaseBrowserCity();
    const modelUrl = await analyzeOnServer(label, ref, (stage, f) => progress(stage, f * ANALYSIS_SHARE), signal);
    return { req: { type: 'load-url', url: new URL(modelUrl, window.location.href).href }, ingest: { via: 'server', worldUrl: new URL('world', new URL(modelUrl, window.location.href)).href, repo: label, warnings: [] } };
  }
  const res = await analyzeInBrowser(repo.owner, repo.name, { ref, token: githubToken() || undefined, signal, onProgress: (stage, f) => progress(stage, f * ANALYSIS_SHARE) });
  setDetailProvider(browserDetail);
  return { req: { type: 'load-object', model: res.model }, ingest: { via: 'browser', world: res.world, repo: label, warnings: res.warnings, stats: res.stats } };
}

/** Loads a city from a source (mock preset, URL, local JSON or a GitHub repository) and hands it to the engine. */
export async function loadCity(source: Source) {
  const token = ++loadToken;
  loadAbort?.abort();
  const abort = new AbortController();
  loadAbort = abort;
  const st = useApp.getState();
  st.set({
    status: 'loading',
    source,
    error: null,
    progress: { stage: 'Starting', fraction: 0 },
    selection: { building: -1, district: -1 },
    highlight: null,
    interior: null,
    session: null,
    trainingOpen: false,
    training: { status: 'idle', puzzles: [], warnings: [] },
    repoOpen: false,
  });
  getEngine()?.setKeyboard(true);
  const progress = (stage: string, fraction: number) => {
    if (token === loadToken) useApp.getState().set({ progress: { stage, fraction } });
  };
  try {
    let req: WorkerRequest;
    let ingest: IngestInfo | null = null;
    let base = 0;
    if (source.kind === 'github') {
      ({ req, ingest } = await analyzeGithub(source, abort.signal, progress));
      base = ANALYSIS_SHARE;
    } else {
      setDetailProvider(null);
      releaseBrowserCity();
      req =
        source.kind === 'mock'
          ? { type: 'generate', preset: source.preset, seed: source.seed }
          : source.kind === 'url'
            ? { type: 'load-url', url: new URL(source.url, window.location.href).href }
            : { type: 'load-json', text: source.text };
    }
    if (token !== loadToken) return;
    const data = await loadCityInWorker(req, (stage, fraction) => progress(stage, base + fraction * (1 - base)));
    if (token !== loadToken) return;
    const engine = getEngine();
    engine?.load(data);
    const s = useApp.getState();
    engine?.setLens(s.lens);
    applyFilter();
    useApp.getState().set({ status: 'ready', data, ingest, progress: { stage: 'Ready', fraction: 1 } });
  } catch (err) {
    if (token !== loadToken) return;
    const e = err instanceof CityLoadError ? { message: err.message, details: err.details } : { message: err instanceof Error ? err.message : String(err), details: [] };
    useApp.getState().set({ status: 'error', error: e });
  }
}

export function setLens(lens: LensId) {
  useApp.getState().set({ lens });
  getEngine()?.setLens(lens);
}

export function applyFilter() {
  const { filter, highlight } = useApp.getState();
  const f: Filter = {
    roles: filter.roles.length ? filter.roles : null,
    languages: filter.languages.length ? filter.languages : null,
    minTier: filter.minTier,
    pathPrefix: filter.pathPrefix,
    only: highlight,
  };
  getEngine()?.setFilter(f);
}

export function updateFilter(patch: Partial<ReturnType<typeof useApp.getState>['filter']>) {
  const s = useApp.getState();
  s.set({ filter: { ...s.filter, ...patch } });
  applyFilter();
}

export function selectBuilding(b: number, fly = true) {
  getEngine()?.select(b, { fly });
}

export function selectDistrict(d: number, fly = true) {
  getEngine()?.selectDistrict(d, { fly });
}

export function clearSelection() {
  const e = getEngine();
  e?.select(null);
  e?.selectDistrict(null);
}

// ------------------------------------------------------------------------------------------ building interior

let enterToken = 0;
let enterAbort: AbortController | null = null;

/** Goes inside a building: loads its line-level detail and opens the cutaway at a function (the riskiest by default). */
export async function enterBuilding(b: number, opts: { symbolId?: string; line?: number } = {}) {
  const st = useApp.getState();
  const data = st.data;
  if (!data || b < 0) return;
  const token = ++enterToken;
  enterAbort?.abort();
  enterAbort = new AbortController();
  const engine = getEngine();
  engine?.setKeyboard(false);
  engine?.select(b, { fly: true });
  st.set({ interior: { building: b, status: 'loading', warnings: [], symbol: null, node: null, line: 0 }, hover: null });
  // during a Bug Hunt the answer building shows the code as it was before the fix
  const p = st.session?.puzzle;
  const buggy = p?.kind === 'bug-hunt' && data.files.ids[b] === p.bugHunt.fileId ? await puzzleDetail(data, p) : null;
  const res: DetailResult = buggy ? { ok: true, detail: buggy, source: 'puzzle', warnings: [] } : await loadFileDetail(data, b, enterAbort.signal);
  if (token !== enterToken || useApp.getState().interior?.building !== b) return;
  if (!res.ok) {
    useApp.getState().set({ interior: { building: b, status: 'error', error: { message: res.error, details: res.details }, warnings: [], symbol: null, node: null, line: 0 } });
    return;
  }
  const { floors } = floorsOf(res.detail);
  const atLine = opts.line ? floors.filter((f) => f.lines[0] <= opts.line! && opts.line! <= f.lines[1]).sort((x, y) => x.lines[1] - x.lines[0] - (y.lines[1] - y.lines[0]))[0] : undefined;
  const symbol = (opts.symbolId && floors.some((f) => f.symbolId === opts.symbolId) ? opts.symbolId : undefined) ?? atLine?.symbolId ?? (opts.line ? null : floors[riskiestFloor(floors)]?.symbolId) ?? null;
  useApp.getState().set({ interior: { building: b, status: 'ready', detail: res.detail, source: res.source, warnings: res.warnings, symbol, node: null, line: opts.line ?? 0 } });
}

/** Back to the city. */
export function exitBuilding() {
  enterToken++;
  enterAbort?.abort();
  enterAbort = null;
  getEngine()?.setKeyboard(true);
  useApp.getState().set({ interior: null });
}

/** Shows one floor (function) of the building; null = the whole file. */
export function selectFloor(symbol: string | null) {
  const it = useApp.getState().interior;
  if (it) useApp.getState().set({ interior: { ...it, symbol, node: null, line: 0 } });
}

/** Selects a station (control-flow node) of the shown function and/or a line. */
export function selectStation(node: string | null, line = 0) {
  const it = useApp.getState().interior;
  if (it) useApp.getState().set({ interior: { ...it, node, line } });
}
