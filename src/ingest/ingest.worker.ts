import { analyzeRepository, buildFileDetail, fileId, ParserPool, type AnalysisStats, type FileIndexEntry } from '../analyzer';
import { browserGrammarLoader } from '../analyzer/browser';
import type { CityModelInput, FileDetailInput } from '../contract';
import { fetchSnapshot, GitHubError, type BrowserLimits } from './github';

export type IngestRequest =
  | { type: 'ingest'; owner: string; name: string; ref?: string; token?: string; limits?: Partial<BrowserLimits> }
  | { type: 'detail'; reqId: number; fileId: string };

export type IngestResponse =
  | { type: 'progress'; stage: string; fraction: number }
  | { type: 'model'; model: CityModelInput; world: import('../contract/world').WorldSnapshot; warnings: string[]; stats: AnalysisStats }
  | { type: 'error'; message: string }
  | { type: 'detail'; reqId: number; detail?: FileDetailInput; error?: string };

interface WorkerScope {
  postMessage(message: IngestResponse): void;
  onmessage: ((ev: MessageEvent<IngestRequest>) => void) | null;
}
const ctx = self as unknown as WorkerScope;

let pool: Promise<ParserPool> | null = null;
let texts = new Map<string, string>();
let index = new Map<string, FileIndexEntry>();

const parsers = () => (pool ??= ParserPool.create(browserGrammarLoader));

ctx.onmessage = async (ev) => {
  const req = ev.data;
  if (req.type === 'detail') {
    const entry = index.get(req.fileId);
    const text = entry ? texts.get(entry.path) : undefined;
    if (!entry || text === undefined) {
      ctx.postMessage({ type: 'detail', reqId: req.reqId, error: 'This file was not downloaded (over the browser budget, binary or vendored): start the analysis server to see inside it.' });
      return;
    }
    try {
      const detail = buildFileDetail({ fileId: entry.id, path: entry.path, text, parsers: await parsers(), imports: entry.imports, idOfPath: fileId });
      ctx.postMessage({ type: 'detail', reqId: req.reqId, detail });
    } catch (err) {
      ctx.postMessage({ type: 'detail', reqId: req.reqId, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  try {
    const progress = (stage: string, fraction: number) => ctx.postMessage({ type: 'progress', stage, fraction });
    const ready = parsers();
    const fetched = await fetchSnapshot(req.owner, req.name, { ref: req.ref, token: req.token, limits: req.limits, onProgress: progress });
    const res = await analyzeRepository(fetched.snapshot, { parsers: await ready, onProgress: (stage, f) => progress(stage, 0.6 + f * 0.4) });
    texts = fetched.texts;
    index = res.index;
    ctx.postMessage({ type: 'model', model: res.model, world: res.world, warnings: fetched.warnings, stats: res.stats });
  } catch (err) {
    ctx.postMessage({ type: 'error', message: err instanceof GitHubError || err instanceof Error ? err.message : String(err) });
  }
};
