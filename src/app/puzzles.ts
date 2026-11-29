import { validatePuzzleSet, type BugHuntPuzzle, type FileDetail, type Puzzle } from '../contract';
import type { CityData } from '../engine/data/types';
import { generatePuzzles } from '../game';
import { loadFileDetail } from './detail';

export interface PuzzleLoad {
  puzzles: Puzzle[];
  /** api = the backend's PuzzleSet (mined from history); generated = derived in the browser. */
  source: 'api' | 'generated';
  warnings: string[];
}

const cache = new WeakMap<CityData, Promise<PuzzleLoad>>();

/**
 * The city's training puzzles: the backend's PuzzleSet at `repo.puzzlesUrl` when there is one, otherwise puzzles
 * generated in the browser (Blast Radius from the dependency graph for any city, Bug Hunts for mock cities).
 */
export function loadPuzzles(data: CityData): Promise<PuzzleLoad> {
  let p = cache.get(data);
  if (!p) {
    p = load(data);
    cache.set(data, p);
  }
  return p;
}

async function load(data: CityData): Promise<PuzzleLoad> {
  const warnings: string[] = [];
  if (data.repo.puzzlesUrl) {
    try {
      const res = await fetch(new URL(data.repo.puzzlesUrl, window.location.href).href, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const v = validatePuzzleSet(await res.json(), { fileIds: new Set(data.files.ids) });
      warnings.push(...v.errors, ...v.warnings);
      if (v.ok && v.puzzles.length) return { puzzles: v.puzzles, source: 'api', warnings };
      warnings.push('The PuzzleSet had no usable puzzles; generating puzzles from the city instead.');
    } catch (err) {
      warnings.push(`Could not load puzzles from repo.puzzlesUrl (${(err as Error).message}); generating puzzles from the city instead.`);
    }
  }
  const getDetail = data.repo.synthetic
    ? async (b: number) => {
        const r = await loadFileDetail(data, b);
        return r.ok ? r.detail : null;
      }
    : undefined;
  return { puzzles: await generatePuzzles(data, { getDetail }), source: 'generated', warnings };
}

const details = new WeakMap<BugHuntPuzzle, Promise<FileDetail | null>>();

/** The answer file as it was before the fix: embedded in the puzzle, or the current detail with the buggy lines swapped in. */
export function puzzleDetail(data: CityData, p: BugHuntPuzzle): Promise<FileDetail | null> {
  let d = details.get(p);
  if (!d) {
    d = (async () => {
      if (p.bugHunt.detail) return p.bugHunt.detail;
      const b = data.files.ids.indexOf(p.bugHunt.fileId);
      const r = await loadFileDetail(data, b);
      if (!r.ok) return null;
      const copy = structuredClone(r.detail);
      if (copy.source) for (const f of p.bugHunt.fix) if (f.line <= copy.source.length) copy.source[f.line - 1] = f.before;
      return copy;
    })();
    details.set(p, d);
  }
  return d;
}
