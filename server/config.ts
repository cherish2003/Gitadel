import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export interface Config {
  port: number;
  host: string;
  /** SQLite database, work directories for clones. */
  dataDir: string;
  /** Optional: private repositories, pull requests and higher GitHub API limits. */
  githubToken?: string;
  /** Commits of history to clone and replay. */
  historyDepth: number;
  maxFiles: number;
  /** Files larger than this are not read (they become buildings sized from their byte count). */
  maxFileBytes: number;
  maxParseBytes: number;
  /** Repositories larger than this (GitHub's size, when known) are refused. */
  maxRepoMb: number;
  cloneTimeoutS: number;
  jobTimeoutS: number;
  /** Worker processes started by `server/main.ts`. */
  workers: number;
  /** Built frontend to serve (one origin for app + API); empty to disable. */
  staticDir: string;
  corsOrigin: string;
  /** Prefix for URLs written into city models; empty = same origin. */
  publicUrl: string;
}

const int = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : d;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const staticDir = env.STATIC_DIR ?? resolve('dist');
  return {
    port: int(env.PORT, 8787),
    host: env.HOST ?? '0.0.0.0',
    dataDir: resolve(env.DATA_DIR ?? '.data'),
    githubToken: env.GITHUB_TOKEN || undefined,
    historyDepth: int(env.HISTORY_DEPTH, 500),
    maxFiles: int(env.MAX_FILES, 30_000),
    maxFileBytes: int(env.MAX_FILE_BYTES, 1_000_000),
    maxParseBytes: int(env.MAX_PARSE_BYTES, 512_000),
    maxRepoMb: int(env.MAX_REPO_MB, 600),
    cloneTimeoutS: int(env.CLONE_TIMEOUT_S, 300),
    jobTimeoutS: int(env.JOB_TIMEOUT_S, 900),
    workers: int(env.WORKERS, 1),
    staticDir: staticDir && existsSync(resolve(staticDir, 'index.html')) ? resolve(staticDir) : '',
    corsOrigin: env.CORS_ORIGIN ?? '*',
    publicUrl: (env.PUBLIC_URL ?? '').replace(/\/+$/, ''),
  };
}
