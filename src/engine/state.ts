import { DEBT_KINDS } from '../contract';
import { DEBT_KIND_COUNT, FLAG_DELETED, FLAG_GENERATED, FLAG_VENDORED, type CityData } from './data/types';
import { createTimelineState, timelineStateAt, type TimelineState } from './data/timeline';
import { ROLE_INDEX, SYMPTOMS, SYMPTOM_GUARDED, floorsFor, levelFor, tierFor } from './mapping/visual';

const DAY = 86_400_000;

export const STATUS_NONE = 0;
export const STATUS_BUILT = 1;
export const STATUS_RUINED = 2;

/** The per-building values currently on screen: HEAD, or the reconstructed state at a timeline commit. */
export interface ViewState {
  /** null = HEAD. */
  commit: number | null;
  time: number;
  status: Uint8Array;
  loc: Float32Array;
  complexity: Float32Array;
  debt: Float32Array;
  coverage: Float32Array;
  exposure: Float32Array;
  level: Uint8Array;
  floors: Uint8Array;
  tier: Uint8Array;
  symptoms: Uint16Array;
  /** Time of the last change (ms epoch), for activity effects. */
  touched: Float64Array;
  /** Contributor index of the last change, -1 if unknown. */
  toucher: Int32Array;
}

export function createViewState(count: number): ViewState {
  return {
    commit: null,
    time: 0,
    status: new Uint8Array(count),
    loc: new Float32Array(count),
    complexity: new Float32Array(count),
    debt: new Float32Array(count),
    coverage: new Float32Array(count),
    exposure: new Float32Array(count),
    level: new Uint8Array(count),
    floors: new Uint8Array(count),
    tier: new Uint8Array(count),
    symptoms: new Uint16Array(count),
    touched: new Float64Array(count),
    toucher: new Int32Array(count),
  };
}

/** Copies HEAD values from CityData into the view state. */
export function applyHead(data: CityData, v: ViewState): void {
  const f = data.files;
  v.commit = null;
  v.time = Date.parse(data.repo.generatedAt);
  for (let i = 0; i < f.count; i++) {
    v.status[i] = f.flags[i] & FLAG_DELETED ? STATUS_RUINED : STATUS_BUILT;
    v.loc[i] = f.loc[i];
    v.complexity[i] = f.complexity[i];
    v.debt[i] = f.debt[i];
    v.coverage[i] = f.coverage[i];
    v.exposure[i] = f.exposure[i];
    v.level[i] = f.level[i];
    v.floors[i] = f.floors[i];
    v.tier[i] = f.tier[i];
    v.symptoms[i] = f.symptoms[i];
    v.touched[i] = f.modifiedAt[i];
    v.toucher[i] = -1;
  }
  const tl = data.timeline;
  if (tl) {
    for (let i = 0; i < f.count; i++) {
      const hi = tl.evOffset[i + 1];
      if (hi > tl.evOffset[i]) v.toucher[i] = tl.commitAuthor[tl.evCommit[hi - 1]];
    }
  } else {
    for (let i = 0; i < f.count; i++) v.toucher[i] = f.owner[i];
  }
}

let scratch: TimelineState | null = null;

/** Reconstructs the city right after commit `commit`. */
export function applyTimeline(data: CityData, commit: number, v: ViewState): void {
  const tl = data.timeline!;
  const f = data.files;
  if (!scratch || scratch.status.length !== f.count) scratch = createTimelineState(f.count);
  const s = timelineStateAt(tl, commit, scratch);
  const now = tl.commitTime[commit];
  v.commit = commit;
  v.time = now;
  const townHall = data.layout.townHall.building;
  for (let i = 0; i < f.count; i++) {
    if (i === townHall && s.status[i] === 0) {
      // The Town Hall always stands: it is the repository itself.
      v.status[i] = STATUS_BUILT;
      v.floors[i] = f.floors[i];
      v.level[i] = Math.max(1, Math.round(f.level[i] * (commit + 1) / tl.commitCount));
      v.debt[i] = f.debt[i];
      v.tier[i] = f.tier[i];
      v.symptoms[i] = 0;
      continue;
    }
    v.status[i] = s.status[i];
    v.loc[i] = s.loc[i];
    v.complexity[i] = s.complexity[i];
    v.debt[i] = s.debt[i];
    v.coverage[i] = s.coverage[i];
    v.floors[i] = floorsFor(s.loc[i], s.complexity[i]);
    const ageDays = s.born[i] >= 0 ? (now - tl.commitTime[s.born[i]]) / DAY : 0;
    const lastAgeDays = s.last[i] >= 0 ? (now - tl.commitTime[s.last[i]]) / DAY : 999;
    const stability = Math.min(1, lastAgeDays / 90);
    v.level[i] = levelFor(s.commits[i], ageDays, stability);
    v.touched[i] = s.last[i] >= 0 ? tl.commitTime[s.last[i]] : 0;
    v.toucher[i] = s.last[i] >= 0 ? tl.commitAuthor[s.last[i]] : -1;
  }
  recomputeExposure(data, v);
  recomputeConditions(data, v);
}

/** Exposure (1-2 hop inherited debt) for the current view, using HEAD edges among standing buildings. */
export function recomputeExposure(data: CityData, v: ViewState): void {
  const e = data.edges;
  const n = data.files.count;
  const e1 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (v.status[i] !== STATUS_BUILT) continue;
    let w = 0;
    let s = 0;
    for (let k = e.outOffset[i]; k < e.outOffset[i + 1]; k++) {
      const ei = e.outEdges[k];
      const to = e.to[ei];
      if (e.kind[ei] === 1 || v.status[to] !== STATUS_BUILT) continue;
      w += e.weight[ei];
      s += e.weight[ei] * v.debt[to];
    }
    e1[i] = w > 0 ? s / w : 0;
  }
  for (let i = 0; i < n; i++) {
    if (v.status[i] !== STATUS_BUILT) {
      v.exposure[i] = 0;
      continue;
    }
    let w = 0;
    let s = 0;
    for (let k = e.outOffset[i]; k < e.outOffset[i + 1]; k++) {
      const ei = e.outEdges[k];
      const to = e.to[ei];
      if (e.kind[ei] === 1 || v.status[to] !== STATUS_BUILT) continue;
      w += e.weight[ei];
      s += e.weight[ei] * e1[to];
    }
    v.exposure[i] = w > 0 ? 0.7 * e1[i] + 0.3 * (s / w) : 0;
  }
}

/** Tier + symptoms for the current view. Breakdown is scaled from HEAD proportionally to the debt at the commit. */
export function recomputeConditions(data: CityData, v: ViewState): void {
  const f = data.files;
  const kindIdx = SYMPTOMS.map((s) => DEBT_KINDS.indexOf(s.kind));
  for (let i = 0; i < f.count; i++) {
    if (f.flags[i] & (FLAG_VENDORED | FLAG_GENERATED) || v.status[i] !== STATUS_BUILT) {
      v.tier[i] = 0;
      v.symptoms[i] = 0;
      continue;
    }
    if (i === data.layout.townHall.building) continue;
    const tier = tierFor(v.debt[i]);
    v.tier[i] = tier;
    const scale = f.debt[i] > 0 ? Math.min(2, v.debt[i] / f.debt[i]) : 1;
    const isSource = f.role[i] === ROLE_INDEX.source || f.role[i] === ROLE_INDEX.entry;
    let bits = 0;
    SYMPTOMS.forEach((s, k) => {
      if (s.kind === 'missingTests' && !isSource) return;
      const value = f.breakdown[i * DEBT_KIND_COUNT + kindIdx[k]] * scale;
      if (value >= s.min && tier >= s.minTier) bits |= 1 << s.bit;
    });
    if (isSource && v.coverage[i] >= 0.6) bits |= SYMPTOM_GUARDED;
    v.symptoms[i] = bits;
  }
}
