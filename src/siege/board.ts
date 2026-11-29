import { EdgeKindCode, FLAG_DELETED, FLAG_GENERATED, FLAG_SYNTHETIC, FLAG_VENDORED, SYM_EXPORTED, SYM_RECENT, Tile, type CityData } from '../engine/data/types';
import { ROLE_INDEX } from '../engine/mapping/visual';
import { BUG_KINDS, type BugKind } from './content';

/** Languages without static types: Null Wraiths breed there. */
const DYNAMIC = new Set(['JavaScript', 'Python', 'Ruby', 'PHP', 'Lua', 'Perl', 'Shell', 'Elixir', 'Clojure', 'Groovy', 'R']);
const MAX_CANDIDATES = 14;
/** Origin, up to two importers, Town Hall. */
const MAX_HOPS = 4;

export interface Traits {
  lang: string;
  dynamic: boolean;
  complexity: number;
  churn: number;
  loc: number;
  debt: number;
  /** Files that import this one (tests excluded). */
  fanIn: number;
  /** Covered by at least one existing test file. */
  tested: boolean;
  /** How well each bug kind fits this file (0..1). */
  affinity: Record<BugKind, number>;
}

/** A test file that already exists: it fights for the files it tests. */
export interface Suite {
  host: number;
  covers: number[];
}

/** The way a bug walks from its file through importers to the Town Hall. */
export interface Route {
  /** Buildings visited: [origin, importer…, Town Hall]. */
  hops: number[];
  xs: Float32Array;
  zs: Float32Array;
  /** Cumulative distance at each point. */
  cum: Float32Array;
  length: number;
  /** Distance along the route at which each hop is reached. */
  hopAt: number[];
}

export interface FrontOption {
  district: number;
  name: string;
  files: number;
  /** Mean risk of its riskiest files (0..1). */
  risk: number;
}

export interface FunctionRef {
  name: string;
  start: number;
  end: number;
  complexity: number;
  id: string;
}

export interface Board {
  data: CityData;
  front: number;
  frontName: string;
  townHall: number;
  /** Playable files of the front. */
  inFront: number[];
  /** Files bugs hatch in, riskiest first. */
  candidates: number[];
  risk: Map<number, number>;
  traits: Map<number, Traits>;
  suites: Suite[];
  /** Everything that matters for this game: the front, routes, the Town Hall and test files that defend it. */
  focus: number[];
  /** Files a tower can be built on. */
  placeable: Set<number>;
  center(b: number): [number, number];
  route(b: number): Route;
  /** Files `b` imports (tests excluded). */
  imports(b: number): number[];
  importers(b: number): number[];
  /** Distance from a point to a building's footprint, in tiles. */
  distanceTo(b: number, x: number, z: number): number;
}

const isTestEdge = (k: number) => k === EdgeKindCode.Test;

export function isPlayable(data: CityData, b: number): boolean {
  const f = data.files;
  if (b === data.layout.townHall.building) return false;
  if (f.flags[b] & (FLAG_VENDORED | FLAG_GENERATED | FLAG_SYNTHETIC | FLAG_DELETED)) return false;
  return f.role[b] === ROLE_INDEX.source || f.role[b] === ROLE_INDEX.entry;
}

function percentiles(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  const n = Math.max(1, values.length - 1);
  let k = 0;
  while (k < order.length) {
    let j = k;
    while (j + 1 < order.length && order[j + 1][0] === order[k][0]) j++;
    const p = (k + j) / 2 / n;
    for (let q = k; q <= j; q++) out[order[q][1]] = values.length === 1 ? 0.5 : p;
    k = j + 1;
  }
  return out;
}

/** Risk (0..1) and traits of every playable file. */
export function assess(data: CityData): { playable: number[]; risk: Map<number, number>; traits: Map<number, Traits> } {
  const f = data.files;
  const e = data.edges;
  const playable: number[] = [];
  for (let b = 0; b < f.count; b++) if (isPlayable(data, b)) playable.push(b);
  const fanIn = playable.map((b) => {
    let n = 0;
    for (let k = e.inOffset[b]; k < e.inOffset[b + 1]; k++) if (!isTestEdge(e.kind[e.inEdges[k]])) n++;
    return n;
  });
  const pc = percentiles(playable.map((b) => f.complexity[b]));
  const pch = percentiles(playable.map((b) => f.churn90[b]));
  const pd = percentiles(playable.map((b) => f.debt[b]));
  const pl = percentiles(playable.map((b) => f.loc[b]));
  const pf = percentiles(fanIn);
  const risk = new Map<number, number>();
  const traits = new Map<number, Traits>();
  playable.forEach((b, i) => {
    let tested = false;
    for (let k = e.inOffset[b]; k < e.inOffset[b + 1] && !tested; k++) tested = isTestEdge(e.kind[e.inEdges[k]]);
    const cov = f.coverage[b];
    let r = 0.32 * pc[i] + 0.24 * pch[i] + 0.24 * pd[i] + 0.2 * pl[i];
    if (tested) r *= 0.65;
    if (!Number.isNaN(cov)) r *= 1 - 0.5 * cov;
    risk.set(b, Math.round(r * 1000) / 1000);
    const lang = data.languages[f.lang[b]] ?? 'Other';
    const dynamic = DYNAMIC.has(lang);
    traits.set(b, {
      lang,
      dynamic,
      complexity: f.complexity[b],
      churn: f.churn90[b],
      loc: f.loc[b],
      debt: f.debt[b],
      fanIn: fanIn[i],
      tested,
      affinity: {
        imp: 0.45 + 0.4 * pl[i],
        flipper: 0.15 + 0.8 * pc[i],
        wraith: dynamic ? 0.55 + 0.35 * pd[i] : 0.12,
        golem: fanIn[i] >= 2 ? 0.2 + 0.8 * pf[i] : 0,
        zombie: 0.1 + 0.8 * pch[i],
      },
    });
  });
  return { playable, risk, traits };
}

/** Districts worth defending, riskiest first. */
export function frontOptions(data: CityData, limit = 5): FrontOption[] {
  const { playable, risk } = assess(data);
  const by = new Map<number, number[]>();
  for (const b of playable) {
    const d = data.files.district[b];
    if (d < 0) continue;
    let list = by.get(d);
    if (!list) by.set(d, (list = []));
    list.push(b);
  }
  const out: FrontOption[] = [];
  for (const [d, list] of by) {
    if (list.length < 3) continue;
    const top = list.map((b) => risk.get(b)!).sort((a, b) => b - a).slice(0, 12);
    const mean = top.reduce((s, v) => s + v, 0) / top.length;
    out.push({ district: d, name: data.districts[d].name, files: list.length, risk: Math.round(mean * 100) / 100 });
  }
  out.sort((a, b) => b.risk * Math.min(1, b.files / 8) - a.risk * Math.min(1, a.files / 8) || a.district - b.district);
  return out.slice(0, limit);
}

// ------------------------------------------------------------------------------------------------ tile paths

const STEP_COST: Partial<Record<number, number>> = {
  [Tile.Road]: 1,
  [Tile.Plaza]: 1,
  [Tile.Gate]: 1,
  [Tile.Floor]: 2,
  [Tile.Yard]: 2,
  [Tile.Grass]: 3,
  [Tile.Sand]: 3,
  [Tile.Hedge]: 3,
};

/** Dijkstra over the tile grid; roads are cheaper, so bugs walk the streets and leave districts through gates. */
export class Pathfinder {
  private readonly W: number;
  private readonly H: number;
  private readonly cost: Uint8Array;
  private readonly dist: Float32Array;
  private readonly parent: Int32Array;
  private readonly stamp: Int32Array;
  private gen = 0;

  constructor(data: CityData) {
    const L = data.layout;
    this.W = L.width;
    this.H = L.height;
    const N = this.W * this.H;
    this.cost = new Uint8Array(N);
    for (let t = 0; t < N; t++) this.cost[t] = STEP_COST[L.tiles[t]] ?? 0;
    this.dist = new Float32Array(N);
    this.parent = new Int32Array(N);
    this.stamp = new Int32Array(N);
  }

  walkable(t: number): boolean {
    return t >= 0 && t < this.cost.length && this.cost[t] > 0;
  }

  find(from: number, to: number): number[] | null {
    if (from === to) return [from];
    const ax = from % this.W;
    const az = Math.floor(from / this.W);
    const bx = to % this.W;
    const bz = Math.floor(to / this.W);
    const margin = 24 + Math.round(Math.hypot(ax - bx, az - bz) * 0.5);
    return (
      this.search(from, to, Math.min(ax, bx) - margin, Math.min(az, bz) - margin, Math.max(ax, bx) + margin, Math.max(az, bz) + margin) ??
      this.search(from, to, 0, 0, this.W - 1, this.H - 1)
    );
  }

  private search(from: number, to: number, x0: number, z0: number, x1: number, z1: number): number[] | null {
    const W = this.W;
    x0 = Math.max(0, x0);
    z0 = Math.max(0, z0);
    x1 = Math.min(W - 1, x1);
    z1 = Math.min(this.H - 1, z1);
    const gen = ++this.gen;
    const heap = new MinHeap();
    this.stamp[from] = gen;
    this.dist[from] = 0;
    this.parent[from] = -1;
    heap.push(0, from);
    while (heap.size) {
      const [d, t] = heap.pop();
      if (d > this.dist[t]) continue;
      if (t === to) break;
      const x = t % W;
      const z = (t - x) / W;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const nz = z + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < x0 || nx > x1 || nz < z0 || nz > z1) continue;
        const u = nz * W + nx;
        const c = u === to ? 1 : this.cost[u];
        if (!c) continue;
        const nd = d + c;
        if (this.stamp[u] !== gen || nd < this.dist[u]) {
          this.stamp[u] = gen;
          this.dist[u] = nd;
          this.parent[u] = t;
          heap.push(nd, u);
        }
      }
    }
    if (this.stamp[to] !== gen) return null;
    const path: number[] = [];
    for (let t = to; t >= 0; t = t === from ? -1 : this.parent[t]) path.push(t);
    return path.reverse();
  }
}

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];

  get size() {
    return this.keys.length;
  }

  push(k: number, v: number) {
    const keys = this.keys;
    const vals = this.vals;
    let i = keys.length;
    keys.push(k);
    vals.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = k;
    vals[i] = v;
  }

  pop(): [number, number] {
    const keys = this.keys;
    const vals = this.vals;
    const k0 = keys[0];
    const v0 = vals[0];
    const k = keys.pop()!;
    const v = vals.pop()!;
    const n = keys.length;
    if (n) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= k) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = k;
      vals[i] = v;
    }
    return [k0, v0];
  }
}

// ------------------------------------------------------------------------------------------------ board

export function buildBoard(data: CityData, front?: number): Board {
  const f = data.files;
  const e = data.edges;
  const L = data.layout;
  const townHall = L.townHall.building;
  const { playable, risk, traits } = assess(data);
  const options = frontOptions(data);
  const chosen = front ?? options[0]?.district ?? -1;
  const inFront = chosen >= 0 ? playable.filter((b) => f.district[b] === chosen) : playable.slice();
  const pool = inFront.length ? inFront : playable;
  const candidates = pool
    .slice()
    .sort((a, b) => risk.get(b)! - risk.get(a)! || a - b)
    .slice(0, MAX_CANDIDATES);

  const imports = (b: number) => {
    const out: number[] = [];
    for (let k = e.outOffset[b]; k < e.outOffset[b + 1]; k++) {
      const ei = e.outEdges[k];
      if (!isTestEdge(e.kind[ei]) && e.to[ei] !== b) out.push(e.to[ei]);
    }
    return out;
  };
  const importers = (b: number) => {
    const out: number[] = [];
    for (let k = e.inOffset[b]; k < e.inOffset[b + 1]; k++) {
      const ei = e.inEdges[k];
      if (!isTestEdge(e.kind[ei]) && e.from[ei] !== b) out.push(e.from[ei]);
    }
    return out;
  };

  // depth of every file below the Town Hall in the import graph
  const depth = new Int32Array(f.count).fill(-1);
  depth[townHall] = 0;
  const queue = [townHall];
  for (let q = 0; q < queue.length; q++) {
    const b = queue[q];
    for (const to of imports(b)) {
      if (depth[to] >= 0) continue;
      depth[to] = depth[b] + 1;
      queue.push(to);
    }
  }
  const alive = (b: number) => !(f.flags[b] & FLAG_DELETED) && f.role[b] !== ROLE_INDEX.test;
  const hopsFor = (origin: number): number[] => {
    const hops = [origin];
    const seen = new Set(hops);
    let cur = origin;
    while (cur !== townHall && hops.length < MAX_HOPS - 1) {
      const next = importers(cur).filter((b) => alive(b) && !seen.has(b));
      if (!next.length) break;
      next.sort((a, b) => {
        const da = depth[a] < 0 ? 1e9 : depth[a];
        const db = depth[b] < 0 ? 1e9 : depth[b];
        return da - db || importers(b).length - importers(a).length || a - b;
      });
      cur = next[0];
      hops.push(cur);
      seen.add(cur);
    }
    if (hops[hops.length - 1] !== townHall) hops.push(townHall);
    return hops;
  };

  const center = (b: number): [number, number] => [f.x[b] + f.size[b] / 2, f.y[b] + f.size[b] / 2];
  const pf = new Pathfinder(data);
  const doorToward = (b: number, tx: number, tz: number): number => {
    const s = f.size[b];
    for (let ring = 1; ring <= 4; ring++) {
      let best = -1;
      let bestD = Infinity;
      for (let z = f.y[b] - ring; z < f.y[b] + s + ring; z++) {
        for (let x = f.x[b] - ring; x < f.x[b] + s + ring; x++) {
          if (x < 0 || z < 0 || x >= L.width || z >= L.height) continue;
          const onRing = x === f.x[b] - ring || z === f.y[b] - ring || x === f.x[b] + s + ring - 1 || z === f.y[b] + s + ring - 1;
          if (!onRing) continue;
          const t = z * L.width + x;
          if (!pf.walkable(t)) continue;
          const d = (x + 0.5 - tx) ** 2 + (z + 0.5 - tz) ** 2;
          if (d < bestD) {
            bestD = d;
            best = t;
          }
        }
      }
      if (best >= 0) return best;
    }
    const [cx, cz] = center(b);
    return Math.floor(cz) * L.width + Math.floor(cx);
  };

  const routes = new Map<number, Route>();
  // Bugs never walk inside a footprint: they burst out of their file's door, wait at each importer's door and
  // breach at the Town Hall's door, so they stay visible on the streets the whole time.
  const route = (origin: number): Route => {
    const hit = routes.get(origin);
    if (hit) return hit;
    const hops = hopsFor(origin);
    const pts: number[] = [];
    const hopPoint: number[] = [0];
    const push = (x: number, z: number) => {
      const n = pts.length;
      if (n >= 2 && Math.abs(pts[n - 2] - x) < 1e-6 && Math.abs(pts[n - 1] - z) < 1e-6) return;
      pts.push(x, z);
    };
    const tileXZ = (t: number): [number, number] => [(t % L.width) + 0.5, Math.floor(t / L.width) + 0.5];
    const first = hops[1] ?? townHall;
    let cur = doorToward(origin, ...center(first));
    push(...tileXZ(cur));
    for (let i = 1; i < hops.length; i++) {
      const b = hops[i];
      const [cx, cz] = tileXZ(cur);
      const db = doorToward(b, cx, cz);
      const tiles = pf.find(cur, db) ?? [cur, db];
      let prevDir = 0;
      for (let k = 0; k < tiles.length; k++) {
        const t = tiles[k];
        const dir = k + 1 < tiles.length ? tiles[k + 1] - t : 0;
        if (k === 0 || k === tiles.length - 1 || dir !== prevDir) push(...tileXZ(t));
        prevDir = dir;
      }
      hopPoint.push(pts.length / 2 - 1);
      cur = db;
    }
    const n = pts.length / 2;
    const xs = new Float32Array(n);
    const zs = new Float32Array(n);
    const cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = pts[i * 2];
      zs[i] = pts[i * 2 + 1];
      cum[i] = i ? cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]) : 0;
    }
    const r: Route = { hops, xs, zs, cum, length: cum[n - 1], hopAt: hopPoint.map((p) => cum[p]) };
    routes.set(origin, r);
    return r;
  };

  // existing test files that cover anything in play
  const relevant = new Set<number>(inFront);
  for (const b of candidates) for (const h of hopsFor(b)) relevant.add(h);
  const suites: Suite[] = [];
  for (let t = 0; t < f.count; t++) {
    if (f.role[t] !== ROLE_INDEX.test || f.flags[t] & FLAG_DELETED) continue;
    const covers: number[] = [];
    for (let k = e.outOffset[t]; k < e.outOffset[t + 1]; k++) {
      const ei = e.outEdges[k];
      if (isTestEdge(e.kind[ei]) && relevant.has(e.to[ei]) && !covers.includes(e.to[ei])) covers.push(e.to[ei]);
    }
    if (covers.length) suites.push({ host: t, covers });
  }

  const focus = new Set<number>(relevant);
  focus.add(townHall);
  for (const s of suites) focus.add(s.host);
  const placeable = new Set([...relevant].filter((b) => b !== townHall && isPlayable(data, b)));

  return {
    data,
    front: chosen,
    frontName: chosen >= 0 ? data.districts[chosen].name : data.repo.name,
    townHall,
    inFront: pool,
    candidates,
    risk,
    traits,
    suites,
    focus: [...focus],
    placeable,
    center,
    route,
    imports,
    importers,
    distanceTo(b, x, z) {
      const x0 = f.x[b];
      const z0 = f.y[b];
      const s = f.size[b];
      const dx = Math.max(x0 - x, 0, x - (x0 + s));
      const dz = Math.max(z0 - z, 0, z - (z0 + s));
      return Math.hypot(dx, dz);
    },
  };
}

/** Position along a route at distance d (clamped). `hint` is the segment to start searching from. */
export function pointAt(r: Route, d: number, hint = 0): { x: number; z: number; seg: number; heading: number } {
  const n = r.cum.length;
  if (n === 1 || d <= 0) return { x: r.xs[0], z: r.zs[0], seg: 0, heading: n > 1 ? Math.atan2(r.xs[1] - r.xs[0], r.zs[1] - r.zs[0]) : 0 };
  let s = Math.min(Math.max(0, hint), n - 2);
  while (s > 0 && r.cum[s] > d) s--;
  while (s < n - 2 && r.cum[s + 1] < d) s++;
  const seg = r.cum[s + 1] - r.cum[s];
  const k = seg > 0 ? Math.min(1, Math.max(0, (d - r.cum[s]) / seg)) : 1;
  const dx = r.xs[s + 1] - r.xs[s];
  const dz = r.zs[s + 1] - r.zs[s];
  return { x: r.xs[s] + dx * k, z: r.zs[s] + dz * k, seg: s, heading: Math.atan2(dx, dz) };
}

/** The function a bug of this kind most likely lives in (glass box: every bug points at real code). */
export function functionFor(data: CityData, b: number, kind: BugKind): FunctionRef | null {
  const s = data.symbols;
  let best = -1;
  let bestScore = -Infinity;
  for (let i = s.offset[b]; i < s.offset[b + 1]; i++) {
    if (s.kind[i] > 2) continue;
    const cx = s.complexity[i];
    const len = s.end[i] - s.start[i];
    const fl = s.flags[i];
    const score =
      kind === 'flipper'
        ? cx * 2 + s.nesting[i]
        : kind === 'imp'
          ? cx + len * 0.05 + s.nesting[i] * 2
          : kind === 'wraith'
            ? (fl & SYM_EXPORTED ? 20 : 0) + cx
            : kind === 'golem'
              ? (fl & SYM_EXPORTED ? 40 : 0) + len * 0.02
              : (fl & SYM_RECENT ? 30 : 0) + s.modifiedAt[i] / 1e12 + cx * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best < 0) return null;
  return { name: s.names[best], start: s.start[best], end: s.end[best], complexity: s.complexity[best], id: s.ids[best] };
}

/** The bug kind a file breeds most, among the allowed kinds. */
export function likelyKind(t: Traits, allowed: readonly BugKind[] = BUG_KINDS): BugKind {
  let best = allowed[0];
  for (const k of allowed) if (t.affinity[k] > t.affinity[best]) best = k;
  return best;
}

export function fileName(data: CityData, b: number): string {
  const p = data.files.paths[b];
  return p.slice(p.lastIndexOf('/') + 1);
}
