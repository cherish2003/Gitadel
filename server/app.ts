import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { buildFileDetail, fileId as fileIdOf } from '../src/analyzer';
import type { Config } from './config';
import { resultKey, type Job, type Store } from './db';
import { GitError, lsRemote, type RemoteHead } from './git';
import { cloneUrl, parseRepoInput } from './github';
import { parsers } from './grammars';
import { cityPath } from './pipeline';

export interface AppDeps {
  config: Config;
  store: Store;
  /** Resolves a branch/tag (default branch when omitted) to a commit; null = repository or ref not found. */
  resolveHead?: (owner: string, name: string, ref?: string) => Promise<RemoteHead | null>;
}

const NOT_FOUND = /not found|could not read Username|Authentication failed|terminal prompts disabled|access denied/i;

export function defaultResolveHead(token?: string) {
  return async (owner: string, name: string, ref?: string): Promise<RemoteHead | null> => {
    try {
      return await lsRemote(cloneUrl(owner, name, token), ref);
    } catch (err) {
      if (err instanceof GitError && NOT_FOUND.test(err.stderr + err.message)) return null;
      throw err;
    }
  };
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * The Gitadel HTTP API. Jobs and results live in the Store, and analysis runs in worker processes.
 */
export function createApp(deps: AppDeps): Hono {
  const { config, store } = deps;
  const resolveHead = deps.resolveHead ?? defaultResolveHead(config.githubToken);
  const app = new Hono();

  app.use('/api/*', cors({ origin: config.corsOrigin, allowMethods: ['GET', 'POST', 'OPTIONS'], allowHeaders: ['content-type'] }));
  app.onError((err, c) => {
    console.error('[api]', err);
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  });

  const modelUrl = (owner: string, name: string, sha: string) => `${config.publicUrl}${cityPath(owner, name, sha)}/model`;
  const jobView = (job: Job) => {
    const sha = job.resultKey ? job.resultKey.slice(job.resultKey.lastIndexOf('@') + 1) : job.sha;
    return {
      id: job.id,
      status: job.status,
      stage: job.stage,
      fraction: job.fraction,
      error: job.error,
      repo: { owner: job.owner, name: job.name, ref: job.ref, sha },
      ...(job.status === 'done' ? { modelUrl: modelUrl(job.owner, job.name, sha) } : {}),
      createdAt: new Date(job.createdAt).toISOString(),
      updatedAt: new Date(job.updatedAt).toISOString(),
    };
  };

  /** Pre-compressed JSON, inflated only for clients that do not accept gzip. */
  const sendGz = (c: Context, gz: Uint8Array) => {
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable', vary: 'accept-encoding' };
    if (/\bgzip\b/.test(c.req.header('accept-encoding') ?? '')) return c.body(gz as Uint8Array<ArrayBuffer>, 200, { ...headers, 'content-encoding': 'gzip' });
    return c.body(gunzipSync(gz) as Uint8Array<ArrayBuffer>, 200, headers);
  };

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      service: 'gitadel',
      queue: store.queueCounts(),
      github: { token: Boolean(config.githubToken) },
      limits: { historyDepth: config.historyDepth, maxFiles: config.maxFiles, maxRepoMb: config.maxRepoMb },
    }),
  );

  app.post('/api/analyses', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { repo?: unknown; ref?: unknown; force?: unknown } | null;
    const input = parseRepoInput(typeof body?.repo === 'string' ? body.repo : '');
    if (!input) return c.json({ error: 'Expected a GitHub repository: owner/name or https://github.com/owner/name' }, 400);
    const ref = (typeof body?.ref === 'string' && body.ref.trim()) || input.ref;
    let head: RemoteHead | null;
    try {
      head = await resolveHead(input.owner, input.name, ref);
    } catch (err) {
      return c.json({ error: `Could not reach GitHub: ${err instanceof Error ? err.message : String(err)}` }, 502);
    }
    if (!head) {
      return c.json(
        { error: ref ? `No branch or tag "${ref}" in ${input.owner}/${input.name}.` : `${input.owner}/${input.name} was not found (private repositories need GITHUB_TOKEN on the server).` },
        404,
      );
    }
    const done = store.resultMeta(input.owner, input.name, head.sha);
    if (done && body?.force !== true) {
      return c.json({
        id: null,
        status: 'done',
        stage: 'Done',
        fraction: 1,
        error: null,
        cached: true,
        repo: { owner: done.owner, name: done.name, ref: head.ref, sha: head.sha },
        modelUrl: modelUrl(done.owner, done.name, head.sha),
      });
    }
    const job = store.activeJob(input.owner, input.name, head.sha) ?? store.createJob({ owner: input.owner, name: input.name, ref: head.ref, sha: head.sha });
    return c.json(jobView(job), 202);
  });

  app.get('/api/analyses/:id', (c) => {
    const job = store.getJob(c.req.param('id'));
    return job ? c.json(jobView(job)) : c.json({ error: 'Unknown analysis' }, 404);
  });

  // Server-sent events: `progress` while queued/running, then `done` or `failed`, then the stream closes.
  app.get('/api/analyses/:id/events', (c) => {
    const id = c.req.param('id');
    if (!store.getJob(id)) return c.json({ error: 'Unknown analysis' }, 404);
    return streamSSE(c, async (stream) => {
      let aborted = false;
      stream.onAbort(() => {
        aborted = true;
      });
      let last = '';
      let beat = Date.now();
      while (!aborted) {
        const job = store.getJob(id);
        if (!job) break;
        const data = JSON.stringify(jobView(job));
        const event = job.status === 'done' ? 'done' : job.status === 'failed' ? 'failed' : 'progress';
        if (data !== last) {
          last = data;
          beat = Date.now();
          await stream.writeSSE({ event, data });
        }
        if (event !== 'progress') break;
        if (Date.now() - beat > 15_000) {
          beat = Date.now();
          await stream.writeSSE({ event: 'ping', data: '{}' });
        }
        await stream.sleep(300);
      }
    });
  });

  app.get('/api/cities', (c) =>
    c.json(
      store.listResults(30).map((r) => ({
        owner: r.owner,
        name: r.name,
        sha: r.sha,
        ref: r.ref,
        files: r.files,
        analyzedAt: new Date(r.createdAt).toISOString(),
        modelUrl: modelUrl(r.owner, r.name, r.sha),
      })),
    ),
  );

  app.get('/api/cities/:owner/:name/:sha/model', (c) => {
    const { owner, name, sha } = c.req.param();
    const gz = store.model(resultKey(owner, name, sha));
    return gz ? sendGz(c, gz) : c.json({ error: 'No city for this commit; POST /api/analyses first' }, 404);
  });

  app.get('/api/cities/:owner/:name/:sha/world', (c) => {
    const { owner, name, sha } = c.req.param();
    const gz = store.world(resultKey(owner, name, sha));
    return gz ? sendGz(c, gz) : c.json({ error: 'Semantic snapshot unavailable for this revision' }, 404);
  });

  // FileDetail, built on first request from the stored source and cached
  app.get('/api/cities/:owner/:name/:sha/files/:fileId{.+}', async (c) => {
    const { owner, name, sha } = c.req.param();
    let id = c.req.param('fileId');
    if (id.includes('%')) id = decodeURIComponent(id);
    const key = resultKey(owner, name, sha);
    let gz = store.detail(key, id);
    if (!gz) {
      const src = store.source(key, id);
      if (!src) return c.json({ error: `Unknown file ${id}` }, 404);
      const detail = buildFileDetail({ fileId: id, path: src.path, text: gunzipSync(src.text).toString('utf8'), parsers: await parsers(), imports: src.imports, idOfPath: fileIdOf });
      gz = gzipSync(JSON.stringify(detail));
      store.putDetail(key, id, gz);
    }
    return sendGz(c, gz);
  });

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  // the built frontend (single origin for app + API), with SPA fallback
  if (config.staticDir) {
    const root = normalize(config.staticDir + sep);
    app.get('*', async (c) => {
      const rel = decodeURIComponent(new URL(c.req.url).pathname).replace(/^\/+/, '');
      let file = normalize(join(root, rel || 'index.html'));
      if (!file.startsWith(root)) return c.text('Forbidden', 403);
      const isFile = await stat(file)
        .then((s) => s.isFile())
        .catch(() => false);
      if (!isFile) file = join(root, 'index.html');
      const body = await readFile(file);
      const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
      const cache = file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
      return c.body(body as Uint8Array<ArrayBuffer>, 200, { 'content-type': type, 'cache-control': cache });
    });
  }
  return app;
}
