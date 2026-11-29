export interface RepoRef {
  owner: string;
  name: string;
  /** Branch or tag from a /tree/<ref> URL. */
  ref?: string;
}

const NAME = /^[A-Za-z0-9_.-]+$/;

/**
 * Accepts `owner/name`, `github.com/owner/name`, `https://github.com/owner/name(.git)(/tree/<ref>)` and
 * `git@github.com:owner/name.git`. Returns null for anything else. Shared by the app and the server.
 */
export function parseRepoInput(input: string): RepoRef | null {
  let s = input.trim();
  if (!s) return null;
  s = s.replace(/^git@github\.com:/i, 'https://github.com/');
  if (!/^https?:\/\//i.test(s) && /^(www\.)?github\.com\//i.test(s)) s = `https://${s}`;
  let path: string;
  if (/^https?:\/\//i.test(s)) {
    let url: URL;
    try {
      url = new URL(s);
    } catch {
      return null;
    }
    if (!/^(www\.)?github\.com$/i.test(url.hostname)) return null;
    path = url.pathname;
  } else path = s;
  const parts = path.replace(/^\/+|\/+$/g, '').split('/');
  if (parts.length < 2) return null;
  const owner = parts[0];
  const name = parts[1].replace(/\.git$/i, '');
  if (!NAME.test(owner) || !NAME.test(name) || name === '.' || name === '..') return null;
  const ref = parts[2] === 'tree' && parts.length > 3 ? decodeURIComponent(parts.slice(3).join('/')) : undefined;
  return { owner, name, ...(ref ? { ref } : {}) };
}
