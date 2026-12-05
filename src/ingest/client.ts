import type { AnalysisStats } from '../analyzer';
import type { CityModelInput, FileDetailInput } from '../contract';
import type { BrowserLimits } from './github';
import type { IngestRequest, IngestResponse } from './ingest.worker';

// ------------------------------------------------------------------------------------------------ analysis server

export interface ServerStatus {
  ok: boolean;
  /** The server has a GitHub token (private repositories, pull requests). */
  token: boolean;
  limits?: { historyDepth: number; maxFiles: number; maxRepoMb: number };
}

export interface RecentCity {
  owner: string;
  name: string;
  sha: string;
  ref: string;
  files: number;
  analyzedAt: string;
  modelUrl: string;
}

let status: { at: number; value: Promise<ServerStatus> } | null = null;

/** Is the analysis server (npm run server) reachable on this origin? Cached for 10 s. */
export function serverStatus(force = false): Promise<ServerStatus> {
  if (!force && status && Date.now() - status.at < 10_000) return status.value;
  const value = fetch('/api/health', { signal: AbortSignal.timeout(2000), headers: { accept: 'application/json' } })
    .then(async (res) => {
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return { ok: false, token: false };
      const body = (await res.json()) as { ok?: boolean; github?: { token?: boolean }; limits?: ServerStatus['limits'] };
      return { ok: body.ok === true, token: body.github?.token === true, ...(body.limits ? { limits: body.limits } : {}) };
    })
    .catch(() => ({ ok: false, token: false }));
  status = { at: Date.now(), value };
  return value;
}

export async function recentCities(): Promise<RecentCity[]> {
  try {
    const res = await fetch('/api/cities', { signal: AbortSignal.timeout(3000) });
    return res.ok ? ((await res.json()) as RecentCity[]) : [];
  } catch {
    return [];
  }
}

interface JobView {
  id: string | null;
  status: 'queued' | 'running' | 'done' | 'failed';
  stage: string;
  fraction: number;
  error: string | null;
  modelUrl?: string;
  cached?: boolean;
}

/**
 * Queues an analysis on the server and follows it (server-sent events, falling back to polling) until the city
 * model is ready. Resolves with the model URL.
 */
export async function analyzeOnServer(repo: string, ref: string | undefined, onProgress: (stage: string, fraction: number) => void, signal: AbortSignal): Promise<string> {
  onProgress('Sending the repository to the analysis server', 0.01);
  const res = await fetch('/api/analyses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo, ...(ref ? { ref } : {}) }), signal });
  const job = (await res.json().catch(() => ({ error: `The server answered ${res.status}` }))) as JobView & { error?: string };
  if (!res.ok && res.status !== 202) throw new Error(job.error ?? `The server answered ${res.status}`);
  if (job.status === 'done' && job.modelUrl) {
    onProgress('Already analyzed: loading the saved city', 1);
    return job.modelUrl;
  }
  const id = job.id!;
  const label = (j: JobView) => (j.status === 'queued' ? 'Waiting for a free worker' : j.stage);
  onProgress(label(job), job.fraction);

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let poller: ReturnType<typeof setInterval> | null = null;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      source?.close();
      if (poller) clearInterval(poller);
      fn();
    };
    const handle = (j: JobView) => {
      if (j.status === 'done' && j.modelUrl) finish(() => resolve(j.modelUrl!));
      else if (j.status === 'failed') finish(() => reject(new Error(j.error ?? 'The analysis failed')));
      else onProgress(label(j), j.fraction);
    };
    const poll = () => {
      poller ??= setInterval(() => {
        fetch(`/api/analyses/${id}`, { signal })
          .then((r) => r.json() as Promise<JobView>)
          .then(handle)
          .catch(() => {});
      }, 1000);
    };
    let source: EventSource | null = typeof EventSource === 'function' ? new EventSource(`/api/analyses/${id}/events`) : null;
    if (source) {
      for (const ev of ['progress', 'done', 'failed']) source.addEventListener(ev, (e) => handle(JSON.parse((e as MessageEvent<string>).data) as JobView));
      source.onerror = () => {
        source?.close();
        source = null;
        if (!settled) poll();
      };
    } else poll();
    signal.addEventListener('abort', () => finish(() => reject(new DOMException('Cancelled', 'AbortError'))));
  });
}

// ------------------------------------------------------------------------------------------------ in-browser analysis

let ingest: Worker | null = null;
let nextReq = 1;
const pending = new Map<number, { resolve: (d: FileDetailInput) => void; reject: (e: Error) => void }>();

/** Stops the browser analysis worker of the previous city (its sources are no longer needed). */
export function releaseBrowserCity() {
  ingest?.terminate();
  ingest = null;
  for (const p of pending.values()) p.reject(new Error('The city was closed'));
  pending.clear();
}

/** Analyzes a repository inside the browser (GitHub API + raw files); the worker stays alive to serve FileDetail. */
export function analyzeInBrowser(
  owner: string,
  name: string,
  opts: { ref?: string; token?: string; limits?: Partial<BrowserLimits>; onProgress: (stage: string, fraction: number) => void; signal: AbortSignal },
): Promise<{ model: CityModelInput; world: import('../contract/world').WorldSnapshot; warnings: string[]; stats: AnalysisStats }> {
  releaseBrowserCity();
  const worker = new Worker(new URL('./ingest.worker.ts', import.meta.url), { type: 'module' });
  ingest = worker;
  return new Promise((resolve, reject) => {
    const fail = (err: Error) => {
      if (ingest === worker) releaseBrowserCity();
      reject(err);
    };
    opts.signal.addEventListener('abort', () => fail(new DOMException('Cancelled', 'AbortError')));
    worker.onerror = (ev) => fail(new Error(ev.message || 'The analysis worker crashed'));
    worker.onmessage = (ev: MessageEvent<IngestResponse>) => {
      const msg = ev.data;
      if (msg.type === 'progress') opts.onProgress(msg.stage, msg.fraction);
      else if (msg.type === 'model') resolve({ model: msg.model, world: msg.world, warnings: msg.warnings, stats: msg.stats });
      else if (msg.type === 'error') fail(new Error(msg.message));
      else if (msg.type === 'detail') {
        const p = pending.get(msg.reqId);
        pending.delete(msg.reqId);
        if (msg.detail) p?.resolve(msg.detail);
        else p?.reject(new Error(msg.error ?? 'No detail'));
      }
    };
    const req: IngestRequest = { type: 'ingest', owner, name, ...(opts.ref ? { ref: opts.ref } : {}), ...(opts.token ? { token: opts.token } : {}), ...(opts.limits ? { limits: opts.limits } : {}) };
    worker.postMessage(req);
  });
}

/** FileDetail of a browser-analyzed city (built on demand from the downloaded source). */
export function browserDetail(fileId: string): Promise<FileDetailInput> {
  const worker = ingest;
  if (!worker) return Promise.reject(new Error('No browser-analyzed city is open'));
  return new Promise((resolve, reject) => {
    const reqId = nextReq++;
    pending.set(reqId, { resolve, reject });
    const req: IngestRequest = { type: 'detail', reqId, fileId };
    worker.postMessage(req);
  });
}

// ------------------------------------------------------------------------------------------------ token

const TOKEN_KEY = 'gitadel.github-token';

/** The optional GitHub token for in-browser analysis lives in this tab only (sessionStorage) and goes only to GitHub. */
export function githubToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setGithubToken(token: string) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token.trim());
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
}
