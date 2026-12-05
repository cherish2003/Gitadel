import { parseWorld } from '../../src/contract/world';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateCityModel, validateFileDetail } from '../../src/contract';
import { createApp } from '../../server/app';
import { loadConfig, type Config } from '../../server/config';
import { Store } from '../../server/db';
import { listFiles, lsRemote, parseGitLog, readHistory, shallowClone } from '../../server/git';
import { parseRepoInput } from '../../server/github';
import { workLoop } from '../../server/worker';
import { makeRepo } from './fixture';

let root: string;
let origin: { dir: string; url: string };

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'cc-server-'));
  origin = await makeRepo(root);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

describe('github input', () => {
  it('accepts the usual ways to name a repository', () => {
    expect(parseRepoInput('vitejs/vite')).toEqual({ owner: 'vitejs', name: 'vite' });
    expect(parseRepoInput(' https://github.com/vitejs/vite.git ')).toEqual({ owner: 'vitejs', name: 'vite' });
    expect(parseRepoInput('github.com/pallets/flask/tree/stable')).toEqual({ owner: 'pallets', name: 'flask', ref: 'stable' });
    expect(parseRepoInput('git@github.com:gin-gonic/gin.git')).toEqual({ owner: 'gin-gonic', name: 'gin' });
    for (const bad of ['', 'vite', 'https://gitlab.com/a/b', 'a/..', 'a b/c']) expect(parseRepoInput(bad)).toBeNull();
  });
});

describe('git', () => {
  it('parses numstat + summary logs', () => {
    const log = '\x1eabc\x1f2024-01-02T03:04:05+00:00\x1fAda\x1fada@example.com\x1fAdd things\n\n3\t1\tsrc/a.ts\n-\t-\timg.png\n create mode 100644 img.png\n';
    expect(parseGitLog(log)).toEqual([
      {
        sha: 'abc',
        time: '2024-01-02T03:04:05+00:00',
        author: { name: 'Ada', email: 'ada@example.com' },
        message: 'Add things',
        files: [
          { path: 'src/a.ts', added: 3, deleted: 1 },
          { path: 'img.png', status: 'A' },
        ],
      },
    ]);
  });

  it('resolves, shallow-clones and reads a repository', async () => {
    const head = await lsRemote(origin.url);
    expect(head?.ref).toBe('main');
    expect(head?.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await lsRemote(origin.url, 'nope')).toBeNull();
    const dir = join(root, 'clone');
    const steps: number[] = [];
    await shallowClone(origin.url, dir, { ref: 'main', depth: 2, timeoutMs: 60_000, onProgress: (f) => steps.push(f) });
    const history = await readHistory(dir, 10);
    expect(history.truncated).toBe(true); // depth 2 of 3 commits
    expect(history.commits.map((c) => c.message)).toEqual(['coupons and a test', 'remove legacy']);
    expect(history.commits[1].files).toEqual([{ path: 'src/old.ts', added: 0, deleted: 1, status: 'D' }]);
    const { files } = await listFiles(dir, 1_000_000, 100);
    expect(files.map((f) => f.path).sort()).toEqual(['package.json', 'src/cart.test.ts', 'src/cart.ts', 'src/money.ts']);
    expect(files.find((f) => f.path === 'src/money.ts')?.text).toContain('cents');
  });
});

describe('API + worker', () => {
  let config: Config;
  let store: Store;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    config = { ...loadConfig({}), dataDir: join(root, 'data'), staticDir: '', historyDepth: 50 };
    store = new Store(join(config.dataDir, 'gitadel.db'));
    app = createApp({
      config,
      store,
      resolveHead: async (owner, name, ref) => (owner === 'acme' && name === 'tiny' ? lsRemote(origin.url, ref) : null),
    });
  });

  afterAll(() => store.close());

  const pipeline = { repoUrl: () => origin.url, fetchMeta: async () => null, fetchPrs: async () => [] };
  const post = (body: unknown) => app.request('/api/analyses', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('rejects bad input and unknown repositories', async () => {
    expect((await post({ repo: 'not a repo' })).status).toBe(400);
    const missing = await post({ repo: 'acme/missing' });
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { error: string }).error).toContain('not found');
    expect((await post({ repo: 'acme/tiny', ref: 'nope' })).status).toBe(404);
  });

  it('queues, analyzes, streams progress and serves the city', async () => {
    const res = await post({ repo: 'https://github.com/acme/tiny' });
    expect(res.status).toBe(202);
    const job = (await res.json()) as { id: string; status: string; repo: { sha: string } };
    expect(job.status).toBe('queued');
    // a second click joins the same job
    expect(((await (await post({ repo: 'acme/tiny' })).json()) as { id: string }).id).toBe(job.id);

    await workLoop({ config, store, pipeline, once: true });

    const done = (await (await app.request(`/api/analyses/${job.id}`)).json()) as { status: string; error: string | null; modelUrl: string };
    expect(done.error).toBeNull();
    expect(done.status).toBe('done');
    expect(done.modelUrl).toBe(`/api/cities/acme/tiny/${job.repo.sha}/model`);

    // SSE: a finished job sends `done` and closes
    const sse = await (await app.request(`/api/analyses/${job.id}/events`)).text();
    expect(sse).toContain('event: done');

    // gzip for clients that accept it, plain JSON otherwise
    const gz = await app.request(done.modelUrl, { headers: { 'accept-encoding': 'gzip' } });
    expect(gz.headers.get('content-encoding')).toBe('gzip');
    const model = JSON.parse(gunzipSync(Buffer.from(await gz.arrayBuffer())).toString('utf8'));
    const plain = await (await app.request(done.modelUrl)).json();
    expect(plain).toEqual(model);
    const snapshot = parseWorld(await (await app.request(done.modelUrl.replace(/model$/, 'world'))).json());
    expect(snapshot.revision).toBe(job.repo.sha);
    expect(snapshot.entities).toContainEqual(expect.objectContaining({kind: 'function', name: 'total'}));
    const v = validateCityModel(model);
    expect(v.errors).toEqual([]);
    expect(v.model!.repo.detailUrl).toBe(`/api/cities/acme/tiny/${job.repo.sha}/files/{id}`);
    expect(v.model!.files.map((f) => f.id).sort()).toEqual(['f:package.json', 'f:src/cart.test.ts', 'f:src/cart.ts', 'f:src/money.ts']);
    expect(v.model!.edges.map((e) => `${e.from}>${e.to}:${e.kind}`).sort()).toEqual(['f:src/cart.test.ts>f:src/cart.ts:test', 'f:src/cart.ts>f:src/money.ts:import']);
    expect(v.model!.history!.commits).toHaveLength(3);
    expect(v.model!.contributors.map((c) => c.login).sort()).toEqual(['Bob', 'ada']);

    // FileDetail on demand (the id contains a slash)
    const detailRes = await app.request(v.model!.repo.detailUrl!.replace('{id}', encodeURIComponent('f:src/cart.ts')));
    expect(detailRes.status).toBe(200);
    const d = validateFileDetail(await detailRes.json(), { fileId: 'f:src/cart.ts' });
    expect(d.errors).toEqual([]);
    expect(d.detail!.symbols[0]).toMatchObject({ id: 'total', complexity: 4 });
    expect(d.detail!.issues.some((i) => i.kind === 'todo')).toBe(true);

    // the same commit again is served from the cache
    const again = (await (await post({ repo: 'acme/tiny' })).json()) as { status: string; cached: boolean };
    expect(again).toMatchObject({ status: 'done', cached: true });
    const list = (await (await app.request('/api/cities')).json()) as { name: string }[];
    expect(list.map((c) => c.name)).toEqual(['tiny']);
    const health = (await (await app.request('/api/health')).json()) as { ok: boolean; queue: { queued: number } };
    expect(health).toMatchObject({ ok: true, queue: { queued: 0, running: 0 } });
  });

  it('reports failures on the job', async () => {
    const job = store.createJob({ owner: 'acme', name: 'tiny', ref: 'main', sha: 'f'.repeat(40) });
    await workLoop({ config, store, pipeline: { ...pipeline, repoUrl: () => `${origin.url}-missing` }, once: true });
    const failed = store.getJob(job.id)!;
    expect(failed.status).toBe('failed');
    expect(failed.error).toMatch(/git clone failed/);
  });

  it('requeues jobs whose worker went silent', () => {
    const job = store.createJob({ owner: 'acme', name: 'stale', ref: 'main', sha: 'e'.repeat(40) });
    expect(store.claimJob('w1')?.id).toBe(job.id);
    store.db.prepare('UPDATE jobs SET updated_at = 0 WHERE id = ?').run(job.id);
    expect(store.requeueStale(1000)).toBe(1);
    expect(store.getJob(job.id)?.status).toBe('queued');
    store.failJob(job.id, 'cleanup');
  });
});
