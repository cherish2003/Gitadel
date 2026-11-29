import type { History } from '../../contract';
import type { TimelineData } from './types';

/**
 * Builds per-building event lists from history. Deltas are replayed in commit order; keyframes act as
 * authoritative snapshots: any difference between the replayed state and a keyframe becomes a correction event.
 * The result supports O(log events) state lookups for any commit.
 */
export function buildTimeline(
  history: History,
  idToIndex: Map<string, number>,
  count: number,
  isLiveAtHead: (b: number) => boolean,
  headValues: (b: number) => { loc: number; complexity: number; debt: number; coverage: number },
  contributorIndex: Map<string, number>,
): TimelineData {
  const order = history.commits.map((c, i) => ({ i, t: Date.parse(c.time) })).sort((a, b) => a.t - b.t || a.i - b.i);
  const remap = new Int32Array(history.commits.length);
  order.forEach((o, k) => (remap[o.i] = k));
  const C = order.length;
  const commitTime = new Float64Array(C);
  const commitAuthor = new Int32Array(C);
  const commitSha: string[] = new Array(C);
  const commitMessage: string[] = new Array(C);
  order.forEach((o, k) => {
    const c = history.commits[o.i];
    commitTime[k] = o.t;
    commitAuthor[k] = contributorIndex.get(c.authorId) ?? -1;
    commitSha[k] = c.sha;
    commitMessage[k] = c.message ?? '';
  });

  const deltasAt = new Map<number, History['deltas']>();
  for (const d of history.deltas) {
    const k = remap[d.commitIndex];
    let list = deltasAt.get(k);
    if (!list) deltasAt.set(k, (list = []));
    list.push(d);
  }
  const keyframesAt = new Map<number, History['keyframes'][number]>();
  for (const kf of history.keyframes) keyframesAt.set(remap[kf.commitIndex], kf);

  const exists = new Uint8Array(count);
  const loc = new Float32Array(count);
  const cx = new Float32Array(count);
  const debt = new Float32Array(count);
  const cov = new Float32Array(count).fill(NaN);
  const seen = new Uint8Array(count);

  const eB: number[] = [];
  const eC: number[] = [];
  const eOp: number[] = [];
  const eLoc: number[] = [];
  const eCx: number[] = [];
  const eDebt: number[] = [];
  const eCov: number[] = [];
  const push = (b: number, c: number, op: number) => {
    eB.push(b);
    eC.push(c);
    eOp.push(op);
    eLoc.push(loc[b]);
    eCx.push(cx[b]);
    eDebt.push(debt[b]);
    eCov.push(cov[b]);
  };
  const same = (a: number, b: number) => (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) < 1e-4;

  for (let c = 0; c < C; c++) {
    const deltas = deltasAt.get(c);
    if (deltas) {
      for (const d of deltas) {
        for (const ch of d.changes) {
          const b = idToIndex.get(ch.id);
          if (b === undefined) continue;
          if (ch.op === 'delete') {
            if (exists[b]) {
              exists[b] = 0;
              push(b, c, 2);
            }
            continue;
          }
          if (ch.loc !== undefined) loc[b] = ch.loc;
          if (ch.complexity !== undefined) cx[b] = ch.complexity;
          if (ch.debt !== undefined) debt[b] = ch.debt;
          if (ch.coverage !== undefined) cov[b] = ch.coverage === null ? NaN : ch.coverage;
          push(b, c, exists[b] ? 1 : 0);
          exists[b] = 1;
        }
      }
    }
    const kf = keyframesAt.get(c);
    if (kf) {
      seen.fill(0);
      for (const st of kf.files) {
        const b = idToIndex.get(st.id);
        if (b === undefined) continue;
        seen[b] = 1;
        const stCov = st.coverage === null || st.coverage === undefined ? NaN : st.coverage;
        if (!exists[b] || !same(loc[b], st.loc) || !same(cx[b], st.complexity) || !same(debt[b], st.debt) || !same(cov[b], stCov)) {
          loc[b] = st.loc;
          cx[b] = st.complexity;
          debt[b] = st.debt;
          cov[b] = stCov;
          push(b, c, exists[b] ? 1 : 0);
          exists[b] = 1;
        }
      }
      for (let b = 0; b < count; b++) {
        if (exists[b] && !seen[b]) {
          exists[b] = 0;
          push(b, c, 2);
        }
      }
    }
  }

  // Files alive at HEAD must exist at the last commit even if history is partial.
  const hasEvents = new Uint8Array(count);
  for (const b of eB) hasEvents[b] = 1;
  const prepend: number[] = [];
  for (let b = 0; b < count; b++) {
    if (!isLiveAtHead(b)) continue;
    const h = headValues(b);
    if (!hasEvents[b]) prepend.push(b);
    else if (!exists[b] && C > 0) {
      loc[b] = h.loc;
      cx[b] = h.complexity;
      debt[b] = h.debt;
      cov[b] = h.coverage;
      push(b, C - 1, 0);
    }
  }

  const total = eB.length + prepend.length;
  const evOffset = new Int32Array(count + 1);
  for (const b of eB) evOffset[b + 1]++;
  for (const b of prepend) evOffset[b + 1]++;
  for (let b = 0; b < count; b++) evOffset[b + 1] += evOffset[b];
  const cursor = evOffset.slice(0, count);
  const evCommit = new Int32Array(total);
  const evOp = new Uint8Array(total);
  const evLoc = new Float32Array(total);
  const evComplexity = new Float32Array(total);
  const evDebt = new Float32Array(total);
  const evCoverage = new Float32Array(total);
  for (const b of prepend) {
    const h = headValues(b);
    const k = cursor[b]++;
    evCommit[k] = 0;
    evOp[k] = 0;
    evLoc[k] = h.loc;
    evComplexity[k] = h.complexity;
    evDebt[k] = h.debt;
    evCoverage[k] = h.coverage;
  }
  for (let i = 0; i < eB.length; i++) {
    const k = cursor[eB[i]]++;
    evCommit[k] = eC[i];
    evOp[k] = eOp[i];
    evLoc[k] = eLoc[i];
    evComplexity[k] = eCx[i];
    evDebt[k] = eDebt[i];
    evCoverage[k] = eCov[i];
  }
  return { commitCount: C, commitTime, commitAuthor, commitSha, commitMessage, evOffset, evCommit, evOp, evLoc, evComplexity, evDebt, evCoverage };
}

export interface TimelineState {
  /** 0 = not yet built, 1 = exists, 2 = demolished (tombstone). */
  status: Uint8Array;
  loc: Float32Array;
  complexity: Float32Array;
  debt: Float32Array;
  coverage: Float32Array;
  /** Number of add/modify events up to the commit. */
  commits: Float32Array;
  /** Commit index of the first event, -1 if none yet. */
  born: Int32Array;
  /** Commit index of the latest event ≤ t, -1 if none. */
  last: Int32Array;
}

export function createTimelineState(count: number): TimelineState {
  return {
    status: new Uint8Array(count),
    loc: new Float32Array(count),
    complexity: new Float32Array(count),
    debt: new Float32Array(count),
    coverage: new Float32Array(count),
    commits: new Float32Array(count),
    born: new Int32Array(count),
    last: new Int32Array(count),
  };
}

/** Reconstructs every building's state right after commit `t`. */
export function timelineStateAt(tl: TimelineData, t: number, out: TimelineState): TimelineState {
  const count = tl.evOffset.length - 1;
  for (let b = 0; b < count; b++) {
    const lo = tl.evOffset[b];
    const hi = tl.evOffset[b + 1];
    if (hi === lo || tl.evCommit[lo] > t) {
      out.status[b] = 0;
      out.born[b] = -1;
      out.last[b] = -1;
      out.commits[b] = 0;
      continue;
    }
    // last event with commit <= t
    let a = lo;
    let z = hi - 1;
    while (a < z) {
      const m = (a + z + 1) >> 1;
      if (tl.evCommit[m] <= t) a = m;
      else z = m - 1;
    }
    out.born[b] = tl.evCommit[lo];
    out.last[b] = tl.evCommit[a];
    if (tl.evOp[a] === 2) {
      out.status[b] = 2;
      const prev = a > lo ? a - 1 : a;
      out.loc[b] = tl.evLoc[prev];
      out.complexity[b] = tl.evComplexity[prev];
      out.debt[b] = tl.evDebt[prev];
      out.coverage[b] = tl.evCoverage[prev];
    } else {
      out.status[b] = 1;
      out.loc[b] = tl.evLoc[a];
      out.complexity[b] = tl.evComplexity[a];
      out.debt[b] = tl.evDebt[a];
      out.coverage[b] = tl.evCoverage[a];
    }
    let n = 0;
    for (let k = lo; k <= a; k++) if (tl.evOp[k] !== 2) n++;
    out.commits[b] = n;
  }
  return out;
}
