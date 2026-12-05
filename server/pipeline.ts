import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { analyzeRepository, type PullRequestInput } from '../src/analyzer';
import type { Config } from './config';
import { resultKey, type Job, type Store } from './db';
import { git, listFiles, readHistory, shallowClone } from './git';
import { cloneUrl, fetchPullRequests, fetchRepoMeta, type RepoMeta } from './github';
import { parsers } from './grammars';

/** A failure worth showing to the user as-is (as opposed to a crash). */
export class AnalysisError extends Error {}

export interface PipelineDeps {
  config: Config;
  store: Store;
  /** Where to clone from; tests point this at a local repository. */
  repoUrl?: (owner: string, name: string) => string;
  fetchMeta?: (owner: string, name: string, token?: string) => Promise<RepoMeta | null>;
  fetchPrs?: (owner: string, name: string, token?: string) => Promise<PullRequestInput[]>;
}

export const cityPath = (owner: string, name: string, sha: string) => `/api/cities/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${sha}`;

/**
 * One analysis job: shallow clone → history → files → analyze → store. Progress goes to `report` (stage label and
 * overall fraction); the work directory is always removed.
 */
export async function runAnalysis(job: Job, deps: PipelineDeps, report: (stage: string, fraction: number) => void, signal?: AbortSignal): Promise<string> {
  const { config, store } = deps;
  const token = config.githubToken;
  report('Asking GitHub about the repository', 0.01);
  const meta = await (deps.fetchMeta ?? fetchRepoMeta)(job.owner, job.name, token);
  if (meta && meta.sizeKb > config.maxRepoMb * 1024) {
    throw new AnalysisError(`${job.owner}/${job.name} is ${Math.round(meta.sizeKb / 1024)} MB; this server accepts up to ${config.maxRepoMb} MB (MAX_REPO_MB).`);
  }

  const work = join(config.dataDir, 'work', job.id);
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const dir = join(work, 'repo');
  try {
    const url = deps.repoUrl ? deps.repoUrl(job.owner, job.name) : cloneUrl(job.owner, job.name, token);
    report('Cloning', 0.03);
    await shallowClone(url, dir, {
      ref: job.ref,
      depth: config.historyDepth,
      timeoutMs: config.cloneTimeoutS * 1000,
      signal,
      onProgress: (f, label) => report(`Cloning · ${label.toLowerCase()}`, 0.03 + f * 0.32),
    });
    const sha = (await git(['rev-parse', 'HEAD'], { cwd: dir })).trim();

    report('Reading history', 0.36);
    const history = await readHistory(dir, config.historyDepth);
    report('Listing files', 0.4);
    const { files, skipped } = await listFiles(dir, config.maxFileBytes, config.maxFiles);
    const pullRequests = await (deps.fetchPrs ?? fetchPullRequests)(job.owner, job.name, token).catch(() => []);
    signal?.throwIfAborted();

    const pool = await parsers();
    const base = `${config.publicUrl}${cityPath(job.owner, job.name, sha)}`;
    const { model, world, index, stats } = await analyzeRepository(
      {
        owner: job.owner,
        name: job.name,
        url: `https://github.com/${job.owner}/${job.name}`,
        defaultBranch: meta?.defaultBranch ?? job.ref,
        headSha: sha,
        generatedAt: history.commits.at(-1)?.time ?? new Date().toISOString(),
        files,
        history,
        pullRequests,
        ...(meta?.createdAt ? { createdAt: meta.createdAt } : {}),
        ...(meta?.pushedAt ? { pushedAt: meta.pushedAt } : {}),
        detailUrl: `${base}/files/{id}`,
      },
      {
        parsers: pool,
        maxParseBytes: config.maxParseBytes,
        onProgress: (stage, f) => {
          signal?.throwIfAborted();
          report(stage, 0.42 + f * 0.5);
        },
      },
    );

    report('Saving the city', 0.94);
    const texts = new Map(files.map((f) => [f.path, f.text]));
    const sources = [...index.values()].flatMap((e) => {
      const text = texts.get(e.path);
      return text === undefined ? [] : [{ fileId: e.id, path: e.path, language: e.language, imports: e.imports, text: gzipSync(text) }];
    });
    const key = store.saveResult({
      owner: job.owner,
      name: job.name,
      sha,
      ref: job.ref,
      files: stats.files,
      stats: { ...stats, commits: history.commits.length, historyTruncated: history.truncated ?? false, skippedFiles: skipped, pullRequests: pullRequests.length },
      world: gzipSync(JSON.stringify(world)),
      model: gzipSync(JSON.stringify(model)),
      sources,
    });
    return key;
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

export { resultKey };
