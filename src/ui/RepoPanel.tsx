import { useEffect, useRef, useState } from 'react';
import { loadCity } from '../app/actions';
import { useApp } from '../app/store';
import { githubToken, recentCities, serverStatus, setGithubToken, type RecentCity, type ServerStatus } from '../ingest/client';
import { BROWSER_LIMITS } from '../ingest/github';
import { parseRepoInput } from '../shared/repo';
import { HudWindow } from './Hud';
import { fmtDate, fmtNum } from './format';

const EXAMPLES = ['expressjs/express', 'pallets/flask', 'gin-gonic/gin', 'sindresorhus/ky', 'square/javapoet'];

/** "Open a repository": any public GitHub repository (or a private one with a token), recent cities, demo cities. */
export function RepoPanel() {
  const open = useApp((s) => s.repoOpen);
  const set = useApp((s) => s.set);
  const [repo, setRepo] = useState('');
  const [ref, setRef] = useState('');
  const [token, setToken] = useState(githubToken);
  const [server, setServer] = useState<ServerStatus | null>(null);
  const [recent, setRecent] = useState<RecentCity[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    input.current?.focus();
    void serverStatus(true).then((s) => {
      if (!live) return;
      setServer(s);
      if (s.ok) void recentCities().then((r) => live && setRecent(r));
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set({ repoOpen: false });
    };
    window.addEventListener('keydown', onKey);
    return () => {
      live = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, set]);

  if (!open) return null;
  const parsed = parseRepoInput(repo);
  const go = (target = repo) => {
    if (!parseRepoInput(target)) return;
    setGithubToken(token);
    void loadCity({ kind: 'github', repo: target, ...(ref.trim() ? { ref: ref.trim() } : {}) });
  };

  return (
    <div className="overlay-screen overlay-screen--dim" data-testid="repo-panel" onMouseDown={(e) => e.target === e.currentTarget && set({ repoOpen: false })}>
      <HudWindow
        id="hud-repo"
        title="Open a repository"
        hint={server ? (server.ok ? 'server' : 'browser') : '…'}
        accent="#7fd4ff"
        className="repo-panel"
        actions={
          <button type="button" className="hud-icon-btn" aria-label="Close" title="Close (Esc)" onClick={() => set({ repoOpen: false })}>
            ✕
          </button>
        }
      >
        <form
          className="repo-form"
          onSubmit={(e) => {
            e.preventDefault();
            go();
          }}
        >
          <input
            ref={input}
            className="hud-input repo-form__repo"
            placeholder="owner/name or https://github.com/owner/name"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            aria-label="GitHub repository"
            data-testid="repo-input"
            spellCheck={false}
          />
          <input className="hud-input repo-form__ref" placeholder="branch (default)" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Branch or tag" spellCheck={false} />
          <button type="submit" className="hud-btn hud-btn--primary" disabled={!parsed} data-testid="repo-go">
            build city
          </button>
        </form>
        {repo && !parsed ? <div className="repo-note repo-note--bad">Not a GitHub repository: use owner/name or a github.com link.</div> : null}
        <div className="hud-wrap">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="hud-chip" onClick={() => go(ex)} title={`Build ${ex}`}>
              {ex}
            </button>
          ))}
        </div>

        <div className="repo-mode" data-ok={server?.ok ?? false} data-testid="repo-mode">
          {server === null ? (
            'Looking for the analysis server…'
          ) : server.ok ? (
            <>
              <b>Analysis server online.</b> It clones the repository with git and reads {server.limits ? `the last ${fmtNum(server.limits.historyDepth)} commits` : 'its history'}; any size up to{' '}
              {server.limits ? `${fmtNum(server.limits.maxRepoMb)} MB` : 'the server limit'}. {server.token ? 'Private repositories work too.' : 'Public repositories only (the server has no GITHUB_TOKEN).'}
            </>
          ) : (
            <>
              <b>No analysis server: analyzing in your browser.</b> Reads up to {fmtNum(BROWSER_LIMITS.maxFiles)} files straight from GitHub, with recent history only. For full history and big
              repositories run <code>npm run server</code> (or <code>docker compose up</code>).
            </>
          )}
        </div>
        {server && !server.ok ? (
          <label className="repo-token">
            <span className="hud-label">GitHub token (optional)</span>
            <input
              className="hud-input"
              type="password"
              autoComplete="off"
              placeholder="ghp_… · raises GitHub's limit from 60 to 5,000 requests/hour, adds per-file history, private repos"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              aria-label="GitHub token"
            />
            <span className="repo-note">Kept in this tab only and sent only to GitHub.</span>
          </label>
        ) : null}

        {recent.length ? (
          <div style={{ display: 'grid', gap: 3 }}>
            <span className="hud-label">cities on this server</span>
            <div className="insp-list">
              {recent.slice(0, 8).map((c) => (
                <button key={`${c.owner}/${c.name}@${c.sha}`} type="button" className="insp-link" onClick={() => void loadCity({ kind: 'url', url: c.modelUrl })} title={`${c.owner}/${c.name}@${c.sha}`}>
                  <i style={{ background: '#7fd4ff' }} />
                  <span>
                    {c.owner}/{c.name} <span style={{ opacity: 0.6 }}>· {c.ref} @ {c.sha.slice(0, 7)}</span>
                  </span>
                  <em>
                    {fmtNum(c.files)} · {fmtDate(Date.parse(c.analyzedAt))}
                  </em>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="hud-sep" />
        <div className="hud-row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <span className="hud-label" style={{ flex: 1 }}>
            or a generated demo city
          </span>
          {(['small', 'medium', 'large'] as const).map((preset) => (
            <button key={preset} type="button" className="hud-btn" onClick={() => void loadCity({ kind: 'mock', preset, seed: 7 })}>
              {preset}
            </button>
          ))}
        </div>
      </HudWindow>
    </div>
  );
}
