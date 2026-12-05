import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface Job {
  id: string;
  owner: string;
  name: string;
  ref: string;
  sha: string;
  status: JobStatus;
  stage: string;
  fraction: number;
  error: string | null;
  attempts: number;
  worker: string | null;
  resultKey: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ResultMeta {
  key: string;
  owner: string;
  name: string;
  sha: string;
  ref: string;
  createdAt: number;
  files: number;
  stats: Record<string, unknown>;
}

export interface StoredSource {
  path: string;
  language: string;
  imports: Record<string, string[]>;
  text: Uint8Array;
}

export interface NewResult {
  owner: string;
  name: string;
  sha: string;
  ref: string;
  files: number;
  stats: Record<string, unknown>;
  /** gzip-compressed CityModel JSON. */
  model: Uint8Array;
  world?: Uint8Array;
  /** gzip-compressed source text per file (for on-demand FileDetail). */
  sources: { fileId: string; path: string; language: string; imports: Record<string, string[]>; text: Uint8Array }[];
}

export const resultKey = (owner: string, name: string, sha: string) => `${owner.toLowerCase()}/${name.toLowerCase()}@${sha}`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, ref TEXT NOT NULL, sha TEXT NOT NULL,
  status TEXT NOT NULL, stage TEXT NOT NULL DEFAULT '', fraction REAL NOT NULL DEFAULT 0, error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, worker TEXT, result_key TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_queue ON jobs(status, created_at);
CREATE INDEX IF NOT EXISTS jobs_repo ON jobs(owner, name, sha, status);
CREATE TABLE IF NOT EXISTS results (
  key TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, sha TEXT NOT NULL, ref TEXT NOT NULL,
  created_at INTEGER NOT NULL, files INTEGER NOT NULL, stats TEXT NOT NULL, model BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS worlds (key TEXT PRIMARY KEY, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS sources (
  result_key TEXT NOT NULL, file_id TEXT NOT NULL, path TEXT NOT NULL, language TEXT NOT NULL,
  imports TEXT NOT NULL, text BLOB NOT NULL, PRIMARY KEY (result_key, file_id)
);
CREATE TABLE IF NOT EXISTS details (
  result_key TEXT NOT NULL, file_id TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY (result_key, file_id)
);
`;

type Row = Record<string, SQLInputValue>;

function toJob(r: Row | undefined): Job | null {
  if (!r) return null;
  return {
    id: String(r.id),
    owner: String(r.owner),
    name: String(r.name),
    ref: String(r.ref),
    sha: String(r.sha),
    status: r.status as JobStatus,
    stage: String(r.stage ?? ''),
    fraction: Number(r.fraction ?? 0),
    error: r.error === null || r.error === undefined ? null : String(r.error),
    attempts: Number(r.attempts ?? 0),
    worker: r.worker === null || r.worker === undefined ? null : String(r.worker),
    resultKey: r.result_key === null || r.result_key === undefined ? null : String(r.result_key),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

function toMeta(r: Row): ResultMeta {
  return {
    key: String(r.key),
    owner: String(r.owner),
    name: String(r.name),
    sha: String(r.sha),
    ref: String(r.ref),
    createdAt: Number(r.created_at),
    files: Number(r.files),
    stats: JSON.parse(String(r.stats)) as Record<string, unknown>,
  };
}

/**
 * Job queue and result store in one SQLite file (WAL mode, so the API and worker processes can share it).
 * Workers claim jobs atomically; a job whose worker stops reporting progress is handed to another worker.
 */
export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
    this.db.exec(SCHEMA);
  }

  close() {
    this.db.close();
  }

  // ---------------------------------------------------------------- jobs

  createJob(input: { owner: string; name: string; ref: string; sha: string }): Job {
    const now = Date.now();
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO jobs (id, owner, name, ref, sha, status, stage, fraction, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)')
      .run(id, input.owner, input.name, input.ref, input.sha, 'queued', 'Waiting for a worker', now, now);
    return this.getJob(id)!;
  }

  getJob(id: string): Job | null {
    return toJob(this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Row | undefined);
  }

  /** A queued or running job for the same commit (so two clicks do not clone twice). */
  activeJob(owner: string, name: string, sha: string): Job | null {
    return toJob(
      this.db
        .prepare("SELECT * FROM jobs WHERE lower(owner) = lower(?) AND lower(name) = lower(?) AND sha = ? AND status IN ('queued', 'running') ORDER BY created_at DESC LIMIT 1")
        .get(owner, name, sha) as Row | undefined,
    );
  }

  /** Atomically takes the oldest queued job. */
  claimJob(worker: string): Job | null {
    const now = Date.now();
    return toJob(
      this.db
        .prepare(
          "UPDATE jobs SET status = 'running', worker = ?, attempts = attempts + 1, stage = 'Starting', updated_at = ? WHERE id = (SELECT id FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 1) RETURNING *",
        )
        .get(worker, now) as Row | undefined,
    );
  }

  /** Progress doubles as the worker's heartbeat. */
  progress(id: string, stage: string, fraction: number) {
    this.db.prepare("UPDATE jobs SET stage = ?, fraction = ?, updated_at = ? WHERE id = ? AND status = 'running'").run(stage, Math.max(0, Math.min(1, fraction)), Date.now(), id);
  }

  finishJob(id: string, key: string) {
    this.db.prepare("UPDATE jobs SET status = 'done', stage = 'Done', fraction = 1, result_key = ?, error = NULL, updated_at = ? WHERE id = ?").run(key, Date.now(), id);
  }

  failJob(id: string, error: string) {
    this.db.prepare("UPDATE jobs SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(error.slice(0, 2000), Date.now(), id);
  }

  /** Running jobs without a heartbeat for `staleMs` go back to the queue (or fail after 2 attempts). */
  requeueStale(staleMs: number): number {
    const cutoff = Date.now() - staleMs;
    const failed = this.db
      .prepare("UPDATE jobs SET status = 'failed', error = 'The worker stopped responding twice.', updated_at = ? WHERE status = 'running' AND updated_at < ? AND attempts >= 2")
      .run(Date.now(), cutoff);
    const requeued = this.db.prepare("UPDATE jobs SET status = 'queued', worker = NULL, stage = 'Waiting for a worker', updated_at = ? WHERE status = 'running' AND updated_at < ?").run(Date.now(), cutoff);
    return Number(failed.changes) + Number(requeued.changes);
  }

  queueCounts(): { queued: number; running: number } {
    const rows = this.db.prepare("SELECT status, count(*) AS n FROM jobs WHERE status IN ('queued', 'running') GROUP BY status").all() as Row[];
    const out = { queued: 0, running: 0 };
    for (const r of rows) out[r.status as 'queued' | 'running'] = Number(r.n);
    return out;
  }

  // ---------------------------------------------------------------- results

  saveResult(r: NewResult): string {
    const key = resultKey(r.owner, r.name, r.sha);
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM sources WHERE result_key = ?').run(key);
      db.prepare('DELETE FROM details WHERE result_key = ?').run(key);
      db.prepare('INSERT OR REPLACE INTO results (key, owner, name, sha, ref, created_at, files, stats, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
        key,
        r.owner,
        r.name,
        r.sha,
        r.ref,
        Date.now(),
        r.files,
        JSON.stringify(r.stats),
        r.model,
      );
      db.prepare('DELETE FROM worlds WHERE key = ?').run(key);
      if (r.world) db.prepare('INSERT INTO worlds VALUES (?, ?)').run(key, r.world);
      const insert = db.prepare('INSERT INTO sources (result_key, file_id, path, language, imports, text) VALUES (?, ?, ?, ?, ?, ?)');
      for (const s of r.sources) insert.run(key, s.fileId, s.path, s.language, JSON.stringify(s.imports), s.text);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return key;
  }

  resultMeta(owner: string, name: string, sha: string): ResultMeta | null {
    const r = this.db.prepare('SELECT key, owner, name, sha, ref, created_at, files, stats FROM results WHERE key = ?').get(resultKey(owner, name, sha)) as Row | undefined;
    return r ? toMeta(r) : null;
  }

  /** gzip-compressed CityModel JSON. */
  model(key: string): Uint8Array | null {
    const r = this.db.prepare('SELECT model FROM results WHERE key = ?').get(key) as Row | undefined;
    return r ? (r.model as Uint8Array) : null;
  }

  world(key: string): Uint8Array | null {
    return this.db.prepare('SELECT data FROM worlds WHERE key = ?').get(key)?.data as Uint8Array ?? null;
  }

  listResults(limit = 30): ResultMeta[] {
    return (this.db.prepare('SELECT key, owner, name, sha, ref, created_at, files, stats FROM results ORDER BY created_at DESC LIMIT ?').all(limit) as Row[]).map(toMeta);
  }

  source(key: string, fileId: string): StoredSource | null {
    const r = this.db.prepare('SELECT path, language, imports, text FROM sources WHERE result_key = ? AND file_id = ?').get(key, fileId) as Row | undefined;
    if (!r) return null;
    return { path: String(r.path), language: String(r.language), imports: JSON.parse(String(r.imports)) as Record<string, string[]>, text: r.text as Uint8Array };
  }

  detail(key: string, fileId: string): Uint8Array | null {
    const r = this.db.prepare('SELECT data FROM details WHERE result_key = ? AND file_id = ?').get(key, fileId) as Row | undefined;
    return r ? (r.data as Uint8Array) : null;
  }

  putDetail(key: string, fileId: string, gz: Uint8Array) {
    this.db.prepare('INSERT OR REPLACE INTO details (result_key, file_id, data) VALUES (?, ?, ?)').run(key, fileId, gz);
  }
}
