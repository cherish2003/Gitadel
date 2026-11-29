import type { PullRequestInput } from '../src/analyzer';

export { parseRepoInput, type RepoRef } from '../src/shared/repo';

/** Clone URL; the token (when set) is embedded for private repositories and never logged (see git.redact). */
export function cloneUrl(owner: string, name: string, token?: string): string {
  return token ? `https://x-access-token:${encodeURIComponent(token)}@github.com/${owner}/${name}.git` : `https://github.com/${owner}/${name}.git`;
}

export interface RepoMeta {
  defaultBranch: string;
  sizeKb: number;
  private: boolean;
  createdAt?: string;
  pushedAt?: string;
  description?: string;
  stars?: number;
}

async function api<T>(path: string, token?: string): Promise<T | null> {
  try {
    const res = await fetch(`https://api.github.com${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'gitadel',
        'x-github-api-version': '2022-11-28',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Repository metadata from the REST API; null when unavailable (rate limit, offline). Never required. */
export async function fetchRepoMeta(owner: string, name: string, token?: string): Promise<RepoMeta | null> {
  const r = await api<{ default_branch: string; size: number; private: boolean; created_at?: string; pushed_at?: string; description?: string | null; stargazers_count?: number }>(
    `/repos/${owner}/${name}`,
    token,
  );
  if (!r) return null;
  return {
    defaultBranch: r.default_branch,
    sizeKb: r.size,
    private: r.private,
    ...(r.created_at ? { createdAt: r.created_at } : {}),
    ...(r.pushed_at ? { pushedAt: r.pushed_at } : {}),
    ...(r.description ? { description: r.description } : {}),
    ...(r.stargazers_count !== undefined ? { stars: r.stargazers_count } : {}),
  };
}

/** Open pull requests with their changed files (scaffolding in the city). Best effort; few without a token. */
export async function fetchPullRequests(owner: string, name: string, token?: string): Promise<PullRequestInput[]> {
  const limit = token ? 30 : 5;
  const prs = await api<{ number: number; title: string; draft?: boolean; html_url: string; user: { login: string; avatar_url?: string } | null }[]>(
    `/repos/${owner}/${name}/pulls?state=open&per_page=${limit}`,
    token,
  );
  if (!prs) return [];
  const out: PullRequestInput[] = [];
  for (const pr of prs.slice(0, limit)) {
    const files = await api<{ filename: string }[]>(`/repos/${owner}/${name}/pulls/${pr.number}/files?per_page=100`, token);
    if (!files) break;
    out.push({
      number: pr.number,
      title: pr.title,
      author: { login: pr.user?.login ?? 'ghost', ...(pr.user?.avatar_url ? { avatarUrl: pr.user.avatar_url } : {}) },
      url: pr.html_url,
      draft: pr.draft ?? false,
      paths: files.map((f) => f.filename),
    });
  }
  return out;
}
