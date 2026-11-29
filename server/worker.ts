import { hostname } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, type Config } from './config';
import { Store } from './db';
import { GitError } from './git';
import { AnalysisError, runAnalysis, type PipelineDeps } from './pipeline';

/** A running job that has not reported progress for this long is handed to another worker. */
const STALE_MS = 120_000;
const HEARTBEAT_MS = 10_000;
const IDLE_MS = 1000;

export const dbPath = (config: Config) => join(config.dataDir, 'gitadel.db');

function describe(err: unknown): string {
  if (err instanceof AnalysisError || err instanceof GitError) return err.message;
  if (err instanceof Error && err.name === 'AbortError') return 'The analysis took too long and was stopped (JOB_TIMEOUT_S).';
  return `The analysis crashed: ${err instanceof Error ? err.message : String(err)}`;
}

export interface WorkLoopOptions {
  config: Config;
  store: Store;
  pipeline?: Partial<Omit<PipelineDeps, 'config' | 'store'>>;
  /** Process at most one job, then return (tests). */
  once?: boolean;
  signal?: AbortSignal;
  log?: (msg: string) => void;
}

/** Claims queued jobs one at a time and runs them. */
export async function workLoop(opts: WorkLoopOptions): Promise<void> {
  const { config, store } = opts;
  const id = `${hostname()}:${process.pid}`;
  const log = opts.log ?? (() => {});
  while (!opts.signal?.aborted) {
    store.requeueStale(STALE_MS);
    const job = store.claimJob(id);
    if (!job) {
      if (opts.once) return;
      await new Promise((r) => setTimeout(r, IDLE_MS));
      continue;
    }
    log(`job ${job.id}: ${job.owner}/${job.name}@${job.ref} (${job.sha.slice(0, 8)})`);
    const ctrl = new AbortController();
    const stop = () => ctrl.abort();
    opts.signal?.addEventListener('abort', stop);
    const timer = setTimeout(stop, config.jobTimeoutS * 1000);
    let stage = 'Starting';
    let fraction = 0;
    let written = 0;
    const report = (s: string, f: number) => {
      stage = s;
      fraction = f;
      if (Date.now() - written > 200) {
        written = Date.now();
        store.progress(job.id, s, f);
      }
    };
    const beat = setInterval(() => store.progress(job.id, stage, fraction), HEARTBEAT_MS);
    const t0 = Date.now();
    try {
      const key = await runAnalysis(job, { config, store, ...opts.pipeline }, report, ctrl.signal);
      store.finishJob(job.id, key);
      log(`job ${job.id}: done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    } catch (err) {
      store.failJob(job.id, describe(err));
      log(`job ${job.id}: failed: ${describe(err)}`);
    } finally {
      clearTimeout(timer);
      clearInterval(beat);
      opts.signal?.removeEventListener('abort', stop);
    }
    if (opts.once) return;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const store = new Store(dbPath(config));
  const ctrl = new AbortController();
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => ctrl.abort());
  console.log(`[worker ${process.pid}] waiting for jobs (data: ${config.dataDir})`);
  workLoop({ config, store, signal: ctrl.signal, log: (m) => console.log(`[worker ${process.pid}] ${m}`) })
    .catch((err) => {
      console.error(`[worker ${process.pid}]`, err);
      process.exitCode = 1;
    })
    .finally(() => store.close());
}
