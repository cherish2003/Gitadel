import type { RepoInfo } from '../../contract';

/** Flags stored per building in FileTable.flags. */
export const FLAG_VENDORED = 1;
export const FLAG_GENERATED = 2;
/** File no longer exists at HEAD (only known from history): rendered as a tombstone. */
export const FLAG_DELETED = 4;
/** Synthetic Town Hall that represents the repository itself. */
export const FLAG_SYNTHETIC = 8;
/** Building is the Town Hall (either a real entry file or synthetic). */
export const FLAG_TOWNHALL = 16;

export const DEBT_KIND_COUNT = 7;

export const EdgeKindCode = { Import: 0, Test: 1, Runtime: 2 } as const;

/** Column-oriented building table. Index i is the building id used everywhere in the engine. */
export interface FileTable {
  count: number;
  ids: string[];
  paths: string[];
  role: Uint8Array;
  archetype: Uint8Array;
  lang: Uint16Array;
  flags: Uint8Array;
  loc: Float32Array;
  complexity: Float32Array;
  debt: Float32Array;
  /** NaN when unknown. */
  coverage: Float32Array;
  churn30: Float32Array;
  churn90: Float32Array;
  commits: Float32Array;
  createdAt: Float64Array;
  modifiedAt: Float64Array;
  /** count × DEBT_KIND_COUNT, in DEBT_KINDS order. */
  breakdown: Float32Array;
  exposure: Float32Array;
  level: Uint8Array;
  floors: Uint8Array;
  tier: Uint8Array;
  /** Footprint tiles per side. */
  size: Uint8Array;
  symptoms: Uint16Array;
  /** Contributor index of the top author, -1 if unknown. */
  owner: Int32Array;
  busFactor: Uint8Array;
  authorOffset: Int32Array;
  authorIdx: Int32Array;
  authorShare: Float32Array;
  district: Int32Array;
  /** Footprint min corner in tiles. */
  x: Int32Array;
  y: Int32Array;
  prCount: Uint8Array;
}

export interface EdgeTable {
  count: number;
  from: Int32Array;
  to: Int32Array;
  kind: Uint8Array;
  weight: Float32Array;
  /** CSR of edges by `from` (what a file depends on). */
  outOffset: Int32Array;
  outEdges: Int32Array;
  /** CSR of edges by `to` (who depends on a file). */
  inOffset: Int32Array;
  inEdges: Int32Array;
}

export interface DistrictInfo {
  index: number;
  name: string;
  path: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fileCount: number;
  loc: number;
  avgDebt: number;
  /** LOC-weighted coverage of source files, NaN if unknown. */
  coverage: number;
  level: number;
  language: string;
  color: string;
  /** Fraction of vendored/generated files. */
  vendoredShare: number;
  /** Weighted number of imports from other districts into this one. */
  centrality: number;
}

export const Tile = { Grass: 0, Road: 1, Plaza: 2, Floor: 3, Wall: 4, Gate: 5, Pad: 6, Hedge: 7, Yard: 8, Forest: 9, Sand: 10, Water: 11 } as const;

export const WallKind = { Straight: 0, Corner: 1, Broken: 2, GatePost: 3 } as const;

export const DecorKind = { Tree: 0, Pine: 1, Bush: 2, Rock: 3, Palm: 4, Boat: 5 } as const;

export interface FlowInfo {
  /** Dependent district. */
  from: number;
  /** Dependency district. */
  to: number;
  weight: number;
  /** Weighted mean debt of the imported files. */
  debt: number;
}

export interface LayoutData {
  width: number;
  height: number;
  /** Tile type per tile (row-major, y * width + x). */
  tiles: Uint8Array;
  /** District index per tile, -1 outside districts. */
  tileDistrict: Int32Array;
  /** Building index + 1 per tile, 0 when empty. */
  tileBuilding: Int32Array;
  /** Hedge/sub-plot depth per tile (0..3) for subtle ground shading. */
  tileDepth: Uint8Array;
  /** Road traffic per tile (summed dependency weight routed over it). */
  roadTraffic: Float32Array;
  /** Mean debt carried over each road tile (0..100). */
  roadDebt: Float32Array;
  townHall: { x: number; y: number; size: number; building: number };
  plaza: { x: number; y: number; w: number; h: number };
  /** Stride 5: x, y, kind (WallKind), orientation (0 = along x, 1 = along z), district. */
  walls: Int32Array;
  /** Stride 3: x, y, kind (DecorKind). */
  decor: Int32Array;
  /** Stride 5: x, y, w, h, depth (sub-plots inside districts). */
  plots: Int32Array;
  flows: FlowInfo[];
  /** Top flow routes as tile index lists, aligned with `flows` (empty when not routed). */
  flowPaths: Int32Array[];
}

export interface TimelineData {
  commitCount: number;
  commitTime: Float64Array;
  commitAuthor: Int32Array;
  commitSha: string[];
  commitMessage: string[];
  /** CSR of per-building events, sorted by commit. */
  evOffset: Int32Array;
  evCommit: Int32Array;
  /** 0 add, 1 modify, 2 delete. */
  evOp: Uint8Array;
  evLoc: Float32Array;
  evComplexity: Float32Array;
  evDebt: Float32Array;
  evCoverage: Float32Array;
}

export interface ContributorInfo {
  id: string;
  login: string;
  name?: string;
  avatarUrl?: string;
  color: string;
}

export interface PullRequestInfo {
  number: number;
  title: string;
  author: number;
  url?: string;
  state: 'open' | 'draft';
  files: number[];
}

export interface CityStats {
  files: number;
  liveFiles: number;
  loc: number;
  avgDebt: number;
  debtPoints: number;
  coverage: number;
  healthScore: number;
  townHallLevel: number;
  activeContributors: number;
  contributors: number;
  tierCounts: number[];
  maxChurn90: number;
  oldest: number;
  newest: number;
}

export interface CityData {
  repo: RepoInfo;
  contributors: ContributorInfo[];
  languages: string[];
  files: FileTable;
  edges: EdgeTable;
  symbols: SymbolTable;
  districts: DistrictInfo[];
  layout: LayoutData;
  timeline: TimelineData | null;
  pullRequests: PullRequestInfo[];
  stats: CityStats;
  hasCoverage: boolean;
  warnings: string[];
  timings: Record<string, number>;
}

export const SYM_EXPORTED = 1;
export const SYM_UNUSED = 2;
/** Changed in the 30 days before the snapshot. */
export const SYM_RECENT = 4;
/** Complexity ≥ 10 or nesting ≥ 4. */
export const SYM_COMPLEX = 8;
/** Contains no other symbol: drawn as a floor of the building facade. */
export const SYM_LEAF = 16;

/** Functions / methods / classes of every file (contract 1.1 `symbols`), CSR by building, sorted by start line. */
export interface SymbolTable {
  count: number;
  /** Symbols of building b are offset[b] .. offset[b + 1] - 1. */
  offset: Int32Array;
  ids: string[];
  names: string[];
  /** Index into SYMBOL_KINDS. */
  kind: Uint8Array;
  /** Global index of the enclosing symbol, -1 when top level. */
  parent: Int32Array;
  start: Int32Array;
  end: Int32Array;
  complexity: Float32Array;
  nesting: Uint8Array;
  /** NaN when unknown. */
  coverage: Float32Array;
  lint: Uint16Array;
  todos: Uint16Array;
  flags: Uint8Array;
  /** 0 when unknown. */
  modifiedAt: Float64Array;
}

/** Collects every typed-array buffer so the worker can transfer (not copy) them. */
export function collectTransferables(data: CityData): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const visit = (v: unknown) => {
    if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
    else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v).forEach(visit);
  };
  visit(data.files);
  visit(data.edges);
  visit(data.symbols);
  visit(data.layout);
  visit(data.timeline);
  return [...out];
}
