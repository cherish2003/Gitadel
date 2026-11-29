import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { CommitFileChange, CommitInput, HistoryInput, SnapshotFile } from '../src/analyzer';

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
    readonly code: number | null,
  ) {
    super(message);
    this.name = 'GitError';
  }
}

export interface GitOptions {
  cwd?: string;
  timeoutMs?: number;
  /** Receives stderr as it streams (clone progress). */
  onStderr?: (chunk: string) => void;
  signal?: AbortSignal;
  env?: Record<string, string>;
}

const BASE_ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_ASKPASS: 'echo',
  GCM_INTERACTIVE: 'never',
  LC_ALL: 'C',
};

/** Hides credentials embedded in URLs from logs and error messages. */
export const redact = (s: string) => s.replace(/(https?:\/\/)[^@/\s]+@/g, '$1***@');

/** Runs git and resolves with stdout. Never prompts for credentials; kills the process on timeout or abort. */
export function git(args: string[], opts: GitOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'core.quotepath=false', '-c', 'core.longpaths=true', ...args], {
      cwd: opts.cwd,
      env: { ...process.env, ...BASE_ENV, ...opts.env },
      windowsHide: true,
    });
    const out: Buffer[] = [];
    let err = '';
    let done = false;
    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => {
      child.kill('SIGKILL');
      finish(() => reject(new GitError(`git ${args[0]} was cancelled`, err, null)));
    };
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          child.kill('SIGKILL');
          finish(() => reject(new GitError(`git ${args[0]} timed out after ${Math.round(opts.timeoutMs! / 1000)} s`, err, null)));
        }, opts.timeoutMs)
      : undefined;
    opts.signal?.addEventListener('abort', onAbort);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => {
      const s = d.toString('utf8');
      err = (err + s).slice(-8000);
      opts.onStderr?.(s);
    });
    child.on('error', (e) => finish(() => reject(new GitError(`git could not start: ${e.message}`, err, null))));
    child.on('close', (code) =>
      finish(() => {
        if (code === 0) resolve(Buffer.concat(out).toString('utf8'));
        else reject(new GitError(redact(`git ${args[0]} failed: ${err.trim().split('\n').slice(-3).join(' ') || `exit code ${code}`}`), redact(err), code));
      }),
    );
  });
}

export interface RemoteHead {
  sha: string;
  /** Branch or tag name that was resolved (the default branch when no ref was given). */
  ref: string;
}

/**
 * Resolves a branch/tag (or the default branch) to a commit without cloning and without GitHub API rate limits.
 * Returns null when the ref does not exist.
 */
export async function lsRemote(url: string, ref?: string, timeoutMs = 30_000): Promise<RemoteHead | null> {
  if (!ref) {
    const out = await git(['ls-remote', '--symref', url, 'HEAD'], { timeoutMs });
    const branch = out.match(/^ref:\s+refs\/heads\/(\S+)\s+HEAD$/m)?.[1];
    const sha = out.match(/^([0-9a-f]{40})\s+HEAD$/m)?.[1];
    return sha ? { sha, ref: branch ?? 'HEAD' } : null;
  }
  const out = await git(['ls-remote', url, `refs/heads/${ref}`, `refs/tags/${ref}`, `refs/tags/${ref}^{}`], { timeoutMs });
  const lines = out
    .split('\n')
    .map((l) => l.split('\t'))
    .filter((p) => p.length === 2);
  const pick = lines.find((p) => p[1] === `refs/heads/${ref}`) ?? lines.find((p) => p[1] === `refs/tags/${ref}^{}`) ?? lines.find((p) => p[1] === `refs/tags/${ref}`);
  return pick ? { sha: pick[0], ref } : null;
}

/** `git clone --depth` of one branch, reporting the transfer progress (0..1). */
export async function shallowClone(
  url: string,
  dir: string,
  opts: { ref?: string; depth: number; timeoutMs: number; onProgress?: (fraction: number, label: string) => void; signal?: AbortSignal },
): Promise<void> {
  const args = ['clone', `--depth=${opts.depth}`, '--single-branch', '--no-tags', '--progress', ...(opts.ref && opts.ref !== 'HEAD' ? ['--branch', opts.ref] : []), url, dir];
  await git(args, {
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    onStderr: (chunk) => {
      // "Receiving objects:  45% (450/1000), 1.2 MiB | 2.4 MiB/s" — the last match in the chunk wins
      const all = [...chunk.matchAll(/(Receiving objects|Resolving deltas|Updating files):\s+(\d+)%/g)];
      const m = all.at(-1);
      if (!m) return;
      const pct = Number(m[2]) / 100;
      const fraction = m[1] === 'Receiving objects' ? pct * 0.8 : m[1] === 'Resolving deltas' ? 0.8 + pct * 0.1 : 0.9 + pct * 0.1;
      opts.onProgress?.(fraction, m[1]);
    },
  });
}

const RS = '\x1e';
const US = '\x1f';

/** Parses `git log --numstat --summary` output produced by `readHistory`. Exported for tests. */
export function parseGitLog(out: string): CommitInput[] {
  const commits: CommitInput[] = [];
  for (const chunk of out.split(RS)) {
    if (!chunk.trim()) continue;
    const nl = chunk.indexOf('\n');
    const head = (nl < 0 ? chunk : chunk.slice(0, nl)).split(US);
    if (head.length < 5) continue;
    const [sha, time, name, email, ...subject] = head;
    const files = new Map<string, CommitFileChange>();
    for (const raw of (nl < 0 ? '' : chunk.slice(nl + 1)).split('\n')) {
      const line = raw.replace(/\r$/, '');
      if (!line) continue;
      const tab = line.split('\t');
      if (tab.length === 3) {
        const path = unquote(tab[2]);
        const added = tab[0] === '-' ? undefined : Number(tab[0]);
        const deleted = tab[1] === '-' ? undefined : Number(tab[1]);
        files.set(path, { path, ...(added !== undefined ? { added } : {}), ...(deleted !== undefined ? { deleted } : {}), ...(files.get(path)?.status ? { status: files.get(path)!.status } : {}) });
        continue;
      }
      const m = line.match(/^\s(create|delete) mode \d+ (.+)$/);
      if (m) {
        const path = unquote(m[2]);
        const f = files.get(path) ?? { path };
        f.status = m[1] === 'create' ? 'A' : 'D';
        files.set(path, f);
      }
    }
    commits.push({ sha, time, author: { name, ...(email ? { email } : {}) }, message: subject.join(US), files: [...files.values()] });
  }
  return commits;
}

function unquote(p: string): string {
  if (!p.startsWith('"')) return p;
  try {
    return JSON.parse(p) as string;
  } catch {
    return p.slice(1, -1);
  }
}

/** Commit history of HEAD with per-file line changes, oldest first. */
export async function readHistory(dir: string, maxCommits: number, timeoutMs = 120_000): Promise<HistoryInput> {
  // committer dates follow the history order (author dates jump around after rebases)
  const out = await git(['log', '--no-renames', '--numstat', '--summary', `--format=${RS}%H${US}%cI${US}%an${US}%ae${US}%s`, '-n', String(maxCommits), 'HEAD'], { cwd: dir, timeoutMs });
  const commits = parseGitLog(out).reverse();
  const shallow = (await git(['rev-parse', '--is-shallow-repository'], { cwd: dir }).catch(() => 'false')).trim() === 'true';
  return { commits, truncated: shallow || commits.length >= maxCommits };
}

/** Tracked files of the working tree; text is read for files up to `maxBytes`. */
export async function listFiles(dir: string, maxBytes: number, maxFiles: number): Promise<{ files: SnapshotFile[]; skipped: number }> {
  const out = await git(['ls-files', '-z'], { cwd: dir, timeoutMs: 60_000 });
  const paths = out.split('\0').filter(Boolean);
  const kept = paths.slice(0, maxFiles);
  const files: SnapshotFile[] = new Array(kept.length);
  let next = 0;
  const worker = async () => {
    while (next < kept.length) {
      const i = next++;
      const path = kept[i];
      const full = join(dir, path);
      try {
        const st = await stat(full);
        if (!st.isFile()) {
          files[i] = { path, size: 0 };
          continue;
        }
        files[i] = st.size <= maxBytes ? { path, size: st.size, text: await readFile(full, 'utf8') } : { path, size: st.size };
      } catch {
        files[i] = { path, size: 0 };
      }
    }
  };
  await Promise.all(Array.from({ length: 16 }, worker));
  return { files: files.filter(Boolean), skipped: paths.length - kept.length };
}
