import type { CommitFileChange, CommitInput, RepoSnapshot, SnapshotFile } from '../analyzer';
import { languageOf } from '../analyzer/languages';
import { classifyRole } from '../shared/file-role';

/** A failure to explain to the user as-is. */
export class GitHubError extends Error {}

export interface BrowserLimits {
  /** Files whose text is downloaded (the rest become buildings sized from their byte count). */
  maxFiles: number;
  maxBytes: number;
  maxFileBytes: number;
  /** Recent commits whose changed files are fetched (one request each; only with a token). */
  historyDetails: number;
}

export const BROWSER_LIMITS: BrowserLimits = { maxFiles: 900, maxBytes: 15_000_000, maxFileBytes: 250_000, historyDetails: 60 };

export interface FetchOptions {
  ref?: string;
  token?: string;
  limits?: Partial<BrowserLimits>;
  onProgress?: (stage: string, fraction: number) => void;
  signal?: AbortSignal;
}

interface GhCommit {
  sha: string;
  commit: { author: { name: string; email: string; date: string }; committer: { date: string }; message: string };
  author: { login: string; avatar_url?: string } | null;
  files?: { filename: string; status: string; additions: number; deletions: number; previous_filename?: string }[];
}

const RESOLUTION = /(^|\/)(package\.json|tsconfig(\.base)?\.json|jsconfig\.json|go\.mod)$/;
const CONCURRENCY = 12;

async function gh<T>(path: string, token: string | undefined, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, { headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, signal });
  if (res.ok) return (await res.json()) as T;
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    const at = reset ? ` It resets at ${new Date(reset).toLocaleTimeString()}.` : '';
    throw new GitHubError(
      token
        ? `GitHub's API limit for this token is used up.${at}`
        : `GitHub allows 60 API requests per hour without a token, and they are used up.${at} Add a token, or start the analysis server (npm run server), which clones with git instead.`,
    );
  }
  if (res.status === 404 || res.status === 401) throw new GitHubError(`Not found on GitHub${token ? '' : ' (private repositories need a token)'}: ${path.split('?')[0].replace(/^\/repos\//, '')}`);
  throw new GitHubError(`GitHub answered ${res.status} for ${path.split('?')[0]}`);
}

/** Order of downloads: resolution configs, parsed code, other code, then text; round-robin across directories. */
export function downloadOrder(blobs: { path: string; size: number }[], limits: BrowserLimits): string[] {
  const tiers: { path: string; size: number }[][] = [[], [], [], []];
  for (const b of blobs) {
    if (b.size > limits.maxFileBytes) continue;
    const spec = languageOf(b.path);
    const role = classifyRole(b.path, spec.name);
    if (RESOLUTION.test(b.path) && !/(^|\/)node_modules\//.test(b.path)) tiers[0].push(b);
    else if (role === 'vendored' || role === 'generated' || role === 'asset') continue;
    else if (spec.grammar) tiers[1].push(b);
    else if (spec.code) tiers[2].push(b);
    else if (spec.name !== 'Other' && spec.name !== 'JSON') tiers[3].push(b);
  }
  const out: string[] = [];
  let bytes = 0;
  for (const tier of tiers) {
    const groups = new Map<string, { path: string; size: number }[]>();
    for (const b of tier) {
      const key = b.path.split('/').slice(0, 2).join('/');
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(b);
    }
    const queues = [...groups.values()];
    for (let round = 0; queues.some((q) => round < q.length); round++) {
      for (const q of queues) {
        const b = q[round];
        if (!b) continue;
        if (out.length >= limits.maxFiles || bytes + b.size > limits.maxBytes) return out;
        out.push(b.path);
        bytes += b.size;
      }
    }
  }
  return out;
}

/**
 * Everything the analyzer needs, straight from GitHub (no server): repository metadata, the file tree, recent
 * history and the text of up to `maxFiles` files. Unauthenticated this costs 4 API requests; file text comes from
 * raw.githubusercontent.com, which has no API limit.
 */
export async function fetchSnapshot(owner: string, name: string, opts: FetchOptions = {}): Promise<{ snapshot: RepoSnapshot; texts: Map<string, string>; warnings: string[] }> {
  const limits = { ...BROWSER_LIMITS, ...opts.limits };
  const { token, signal } = opts;
  const progress = opts.onProgress ?? (() => {});
  const warnings: string[] = [];

  progress('Asking GitHub about the repository', 0.01);
  const meta = await gh<{ default_branch: string; private: boolean; created_at?: string; pushed_at?: string; html_url: string }>(`/repos/${owner}/${name}`, token, signal);
  const ref = opts.ref || meta.default_branch;
  const head = await gh<GhCommit>(`/repos/${owner}/${name}/commits/${encodeURIComponent(ref)}`, token, signal);
  progress('Reading the file tree', 0.04);
  const tree = await gh<{ truncated: boolean; tree: { path: string; type: string; size?: number }[] }>(`/repos/${owner}/${name}/git/trees/${head.sha}?recursive=1`, token, signal);
  if (tree.truncated) warnings.push('GitHub truncated the file tree (more than 100,000 entries): some files are missing. The analysis server has no such limit.');
  const blobs = tree.tree.filter((t) => t.type === 'blob').map((t) => ({ path: t.path, size: t.size ?? 0 }));

  progress('Reading history', 0.07);
  const list = await gh<GhCommit[]>(`/repos/${owner}/${name}/commits?sha=${head.sha}&per_page=100`, token, signal);
  const detailed = new Map<string, GhCommit>();
  if (token) {
    const want = list.slice(0, limits.historyDetails);
    let k = 0;
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (k < want.length) {
          const c = want[k++];
          detailed.set(c.sha, await gh<GhCommit>(`/repos/${owner}/${name}/commits/${c.sha}`, token, signal));
          progress(`Reading history ${detailed.size}/${want.length}`, 0.07 + 0.08 * (detailed.size / want.length));
        }
      }),
    );
  } else {
    warnings.push('Without a GitHub token only the commit list is read, not the files each commit changed: building ages, churn and the timeline are approximate.');
  }
  const commits: CommitInput[] = list
    .slice()
    .reverse()
    .map((c) => {
      const d = detailed.get(c.sha);
      const files: CommitFileChange[] | undefined = d?.files?.flatMap((f): CommitFileChange[] => {
        if (f.status === 'removed') return [{ path: f.filename, added: 0, deleted: f.deletions, status: 'D' }];
        if (f.status === 'renamed' && f.previous_filename) return [{ path: f.previous_filename, status: 'D' }, { path: f.filename, added: f.additions, deleted: 0, status: 'A' }];
        return [{ path: f.filename, added: f.additions, deleted: f.deletions, ...(f.status === 'added' ? { status: 'A' as const } : {}) }];
      });
      return {
        sha: c.sha,
        time: c.commit.committer.date,
        author: { name: c.commit.author.name, email: c.commit.author.email, ...(c.author ? { login: c.author.login, ...(c.author.avatar_url ? { avatarUrl: c.author.avatar_url } : {}) } : {}) },
        message: c.commit.message.split('\n', 1)[0],
        ...(files ? { files } : {}),
      };
    });

  // file contents: raw.githubusercontent.com for public repositories (no API limit), the contents API for private ones
  const order = downloadOrder(blobs, limits);
  const texts = new Map<string, string>();
  const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
  let next = 0;
  let done = 0;
  let failed = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < order.length) {
        const path = order[next++];
        try {
          const res = meta.private
            ? await fetch(`https://api.github.com/repos/${owner}/${name}/contents/${enc(path)}?ref=${head.sha}`, { headers: { accept: 'application/vnd.github.raw', authorization: `Bearer ${token}` }, signal })
            : await fetch(`https://raw.githubusercontent.com/${owner}/${name}/${head.sha}/${enc(path)}`, { signal });
          if (res.ok) texts.set(path, await res.text());
          else failed++;
        } catch (err) {
          if (signal?.aborted) throw err;
          failed++;
        }
        done++;
        if (done % 10 === 0 || done === order.length) progress(`Downloading code ${done}/${order.length}`, 0.15 + 0.45 * (done / Math.max(1, order.length)));
      }
    }),
  );
  if (failed) warnings.push(`${failed} files could not be downloaded.`);
  const notRead = blobs.length - texts.size;
  if (notRead > 0) warnings.push(`${notRead.toLocaleString('en-US')} of ${blobs.length.toLocaleString('en-US')} files were not downloaded (assets, vendored code or over the browser budget of ${limits.maxFiles} files): they are sized from their byte count.`);

  const files: SnapshotFile[] = blobs.map((b) => (texts.has(b.path) ? { path: b.path, size: b.size, text: texts.get(b.path) } : { path: b.path, size: b.size }));
  return {
    snapshot: {
      owner,
      name,
      url: meta.html_url,
      defaultBranch: meta.default_branch,
      headSha: head.sha,
      generatedAt: head.commit.committer.date,
      files,
      history: { commits, truncated: true },
      ...(meta.created_at ? { createdAt: meta.created_at } : {}),
      ...(meta.pushed_at ? { pushedAt: meta.pushed_at } : {}),
    },
    texts,
    warnings,
  };
}
