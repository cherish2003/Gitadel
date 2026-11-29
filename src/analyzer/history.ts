import type { AuthorShare, Contributor, Delta, FileChange, HistoryCommit } from '../contract';

export interface CommitAuthor {
  name: string;
  email?: string;
  /** GitHub login when known (API data or a users.noreply.github.com address). */
  login?: string;
  avatarUrl?: string;
}

export interface CommitFileChange {
  path: string;
  /** Lines added / deleted (absent for binary files). */
  added?: number;
  deleted?: number;
  /** A = added, D = deleted, M = modified (default). */
  status?: 'A' | 'M' | 'D';
}

export interface CommitInput {
  sha: string;
  /** ISO-8601 author date. */
  time: string;
  author: CommitAuthor;
  message?: string;
  /** Files the commit touched; absent when unknown (e.g. GitHub's commit list without details). */
  files?: CommitFileChange[];
}

export interface HistoryInput {
  /** Oldest first. With a shallow clone the first commit adds every file that existed at that point. */
  commits: CommitInput[];
  /** History was cut (shallow clone / API page limit): ages are lower bounds. */
  truncated?: boolean;
}

export interface FileHistory {
  createdAt: number;
  lastModifiedAt: number;
  commitCount: number;
  churn30: number;
  churn90: number;
  authors: AuthorShare[];
}

const DAY = 86_400_000;
const MAX_AUTHORS_PER_FILE = 6;
const MAX_CONTRIBUTORS = 500;
const MAX_CHANGES_PER_COMMIT = 3000;

const NOREPLY = /^(?:(\d+)\+)?([^@]+)@users\.noreply\.github\.com$/i;

/** Stable identity: GitHub login when known, otherwise the e-mail address, otherwise the name. */
export function authorKey(a: CommitAuthor): string {
  const login = a.login ?? a.email?.match(NOREPLY)?.[2];
  return `u:${(login ?? a.email ?? a.name).toLowerCase()}`;
}

export interface HistorySummary {
  contributors: Contributor[];
  perFile: Map<string, FileHistory>;
  /** Contributor id per commit (same order as the input). */
  authorIds: string[];
}

/** Per-file ages, churn and authorship plus the contributor list (busiest first). */
export function summarizeHistory(history: HistoryInput, now: number): HistorySummary {
  const people = new Map<string, { c: Contributor; commits: number }>();
  const authorIds: string[] = [];
  for (const commit of history.commits) {
    const a = commit.author;
    const id = authorKey(a);
    authorIds.push(id);
    let p = people.get(id);
    if (!p) {
      const login = a.login ?? a.email?.match(NOREPLY)?.[2] ?? a.name;
      const avatar = a.avatarUrl ?? (a.login || NOREPLY.test(a.email ?? '') ? `https://github.com/${encodeURIComponent(login)}.png?size=80` : undefined);
      p = { c: { id, login, ...(a.name && a.name !== login ? { name: a.name } : {}), ...(avatar ? { avatarUrl: avatar } : {}) }, commits: 0 };
      people.set(id, p);
    }
    p.commits++;
  }

  const perFile = new Map<string, FileHistory & { byAuthor: Map<string, number>; born: boolean }>();
  const windowStart = history.commits.length ? Date.parse(history.commits[0].time) : now;
  history.commits.forEach((commit, i) => {
    const t = Date.parse(commit.time);
    if (!commit.files) return;
    for (const ch of commit.files.slice(0, MAX_CHANGES_PER_COMMIT)) {
      if (ch.status === 'D') {
        perFile.delete(ch.path);
        continue;
      }
      let f = perFile.get(ch.path);
      if (!f) {
        f = { createdAt: t, lastModifiedAt: t, commitCount: 0, churn30: 0, churn90: 0, authors: [], byAuthor: new Map(), born: false };
        perFile.set(ch.path, f);
      }
      if (ch.status === 'A') f.born = true;
      f.createdAt = Math.min(f.createdAt, t);
      f.lastModifiedAt = Math.max(f.lastModifiedAt, t);
      f.commitCount++;
      const lines = (ch.added ?? 0) + (ch.deleted ?? 0);
      // the root of a shallow history "adds" every file: that is not churn
      if (i > 0 || !history.truncated) {
        if (now - t <= 30 * DAY) f.churn30 += lines;
        if (now - t <= 90 * DAY) f.churn90 += lines;
      }
      f.byAuthor.set(authorIds[i], (f.byAuthor.get(authorIds[i]) ?? 0) + 1);
    }
  });

  const out = new Map<string, FileHistory>();
  for (const [path, f] of perFile) {
    const total = [...f.byAuthor.values()].reduce((s, n) => s + n, 0) || 1;
    const authors = [...f.byAuthor.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_AUTHORS_PER_FILE)
      .map(([contributorId, n]) => ({ contributorId, share: Math.round((n / total) * 1000) / 1000 }));
    // a file the window did not create is at least as old as the window
    const createdAt = !f.born && history.truncated ? Math.min(f.createdAt, windowStart) : f.createdAt;
    out.set(path, { createdAt, lastModifiedAt: f.lastModifiedAt, commitCount: f.commitCount, churn30: f.churn30, churn90: f.churn90, authors });
  }
  const contributors = [...people.values()]
    .sort((a, b) => b.commits - a.commits)
    .slice(0, MAX_CONTRIBUTORS)
    .map((p) => p.c);
  return { contributors, perFile: out, authorIds };
}

export interface HeadState {
  id: string;
  /** Lines of code at HEAD and the file's total line count (to convert raw line counts into LOC). */
  loc: number;
  lines: number;
  complexity: number;
  debt: number;
}

/**
 * Timeline for the engine's time travel: one delta per commit. Line counts are reconstructed backwards from HEAD
 * (exact, and independent of whether the oldest visible commit shows its diff); files that already existed when
 * the history window starts appear at the first commit. Complexity scales with size; debt is the HEAD value.
 * Commit times are clamped to be non-decreasing so the replay order is the history order.
 */
export function timelineOf(
  history: HistoryInput,
  authorIds: readonly string[],
  head: (path: string) => HeadState | undefined,
  idOf: (path: string) => string,
): { commits: HistoryCommit[]; deltas: Delta[] } {
  let prevTime = -Infinity;
  const commits: HistoryCommit[] = history.commits.map((c, i) => {
    const t = Math.max(prevTime, Date.parse(c.time));
    prevTime = t;
    return { sha: c.sha, time: new Date(t).toISOString(), authorId: authorIds[i], ...(c.message ? { message: c.message.split('\n', 1)[0].slice(0, 160) } : {}) };
  });

  // walk backwards: `state` holds each file's line count right after the commit being visited (null = absent)
  const state = new Map<string, number | null>();
  const current = (path: string) => (state.has(path) ? state.get(path)! : (head(path)?.lines ?? null));
  type Ev = { i: number; path: string; op: 'add' | 'modify' | 'delete'; lines: number };
  const events: Ev[] = [];
  for (let i = history.commits.length - 1; i >= 0; i--) {
    for (const ch of (history.commits[i].files ?? []).slice(0, MAX_CHANGES_PER_COMMIT)) {
      const after = current(ch.path);
      if (ch.status === 'D') {
        events.push({ i, path: ch.path, op: 'delete', lines: 0 });
        state.set(ch.path, ch.deleted ?? 0);
      } else if (ch.status === 'A') {
        events.push({ i, path: ch.path, op: 'add', lines: after ?? ch.added ?? 0 });
        state.set(ch.path, null);
      } else {
        const now = after ?? 0;
        events.push({ i, path: ch.path, op: 'modify', lines: now });
        state.set(ch.path, Math.max(0, now - (ch.added ?? 0) + (ch.deleted ?? 0)));
      }
    }
  }
  // files that existed before the window and changed inside it
  const before: Ev[] = [];
  for (const [path, lines] of state) if (lines !== null) before.push({ i: 0, path, op: 'add', lines });
  events.reverse();

  const byCommit = new Map<number, FileChange[]>();
  const alive = new Set<string>();
  for (const ev of [...before, ...events]) {
    const h = head(ev.path);
    let list = byCommit.get(ev.i);
    if (!list) byCommit.set(ev.i, (list = []));
    if (ev.op === 'delete') {
      if (alive.delete(ev.path)) list.push({ id: idOf(ev.path), op: 'delete', ...(h ? {} : { path: ev.path }) });
      continue;
    }
    const ratio = h && h.lines > 0 ? h.loc / h.lines : 0.8;
    const loc = Math.round(ev.lines * ratio);
    const complexity = h ? (h.loc > 0 ? Math.round(h.complexity * Math.min(3, loc / h.loc) * 10) / 10 : h.complexity) : Math.round(loc * 0.08 * 10) / 10;
    list.push({ id: idOf(ev.path), op: alive.has(ev.path) ? 'modify' : 'add', ...(h ? {} : { path: ev.path }), loc, complexity, debt: h ? h.debt : 20 });
    alive.add(ev.path);
  }
  const deltas: Delta[] = [...byCommit.entries()]
    .filter(([, changes]) => changes.length)
    .sort((a, b) => a[0] - b[0])
    .map(([commitIndex, changes]) => ({ commitIndex, changes }));
  return { commits, deltas };
}
