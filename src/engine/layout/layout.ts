import { hash2, valueNoise2 } from '../../shared/random';
import { DecorKind, Tile, WallKind, type FlowInfo, type LayoutData } from '../data/types';
import { skylinePack, type PackItem } from './pack';

// ------------------------------------------------------------------------------------------------ districts

interface DirNode {
  name: string;
  path: string;
  files: number[];
  children: Map<string, DirNode>;
  total: number;
}

export interface DistrictSeed {
  name: string;
  path: string;
  node: DirNode;
}

export interface DistrictAssignment {
  districts: DistrictSeed[];
  /** District index per building, -1 for town-square (repo root) files and the Town Hall. */
  districtOf: Int32Array;
  /** Buildings placed around the Town Hall (files directly in the repo root). */
  squareFiles: number[];
}

function buildTree(paths: string[], skip: (i: number) => boolean): DirNode {
  const root: DirNode = { name: '', path: '', files: [], children: new Map(), total: 0 };
  for (let i = 0; i < paths.length; i++) {
    if (skip(i)) continue;
    const parts = paths[i].split('/');
    let node = root;
    node.total++;
    for (let p = 0; p < parts.length - 1; p++) {
      let child = node.children.get(parts[p]);
      if (!child) {
        child = { name: parts[p], path: node.path ? `${node.path}/${parts[p]}` : parts[p], files: [], children: new Map(), total: 0 };
        node.children.set(parts[p], child);
      }
      child.total++;
      node = child;
    }
    node.files.push(i);
  }
  return root;
}

/**
 * Districts are the top-level folders. A folder that holds a large share of the repository (e.g. `packages/`
 * in a monorepo) is promoted: its sub-folders become districts instead, so the village stays readable.
 */
export function assignDistricts(paths: string[], skip: (i: number) => boolean, maxDistricts = 400): DistrictAssignment {
  const root = buildTree(paths, skip);
  let seeds: DistrictSeed[] = [...root.children.values()].map((n) => ({ name: n.path, path: n.path, node: n }));
  const threshold = Math.max(0.22 * root.total, 60);
  for (let guard = 0; guard < 1000; guard++) {
    let best = -1;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      if (s.node.total > threshold && s.node.children.size >= 2 && (best < 0 || s.node.total > seeds[best].node.total)) best = i;
    }
    if (best < 0) break;
    const s = seeds[best];
    if (seeds.length - 1 + s.node.children.size + (s.node.files.length ? 1 : 0) > maxDistricts) break;
    const replacement: DistrictSeed[] = [...s.node.children.values()].map((n) => ({ name: n.path, path: n.path, node: n }));
    if (s.node.files.length) {
      replacement.push({
        name: `${s.path}/*`,
        path: s.path,
        node: { name: s.node.name, path: s.path, files: s.node.files, children: new Map(), total: s.node.files.length },
      });
    }
    seeds = [...seeds.slice(0, best), ...replacement, ...seeds.slice(best + 1)];
  }
  seeds.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const districtOf = new Int32Array(paths.length).fill(-1);
  const stack: DirNode[] = [];
  seeds.forEach((s, di) => {
    stack.push(s.node);
    while (stack.length) {
      const n = stack.pop()!;
      for (const f of n.files) districtOf[f] = di;
      for (const c of n.children.values()) stack.push(c);
    }
  });
  return { districts: seeds, districtOf, squareFiles: [...root.files] };
}

// ------------------------------------------------------------------------------------------------ compound packing

interface Compound {
  w: number;
  h: number;
  ring: number;
  /** Triples: building, x, y (relative). */
  buildings: number[];
  /** Quintuples: x, y, w, h, depth (relative). */
  plots: number[];
}

const MAX_HEDGE_DEPTH = 3;

function packDir(node: DirNode, depth: number, size: Uint8Array, paths: string[]): Compound {
  type Item = PackItem & { file: number; comp: Compound | null; key: string };
  const items: Item[] = [];
  for (const f of node.files) items.push({ w: size[f] + 1, h: size[f] + 1, file: f, comp: null, key: paths[f] });
  for (const child of node.children.values()) {
    const c = packDir(child, depth + 1, size, paths);
    const extra = c.ring ? 1 : 0;
    items.push({ w: c.w + extra, h: c.h + extra, file: -1, comp: c, key: child.path });
  }
  items.sort((a, b) => b.h - a.h || b.w - a.w || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let area = 0;
  let maxW = 1;
  for (const it of items) {
    area += it.w * it.h;
    maxW = Math.max(maxW, it.w);
  }
  // Try several bin widths and keep the tightest, squarest result.
  let packed = { width: 0, height: 0 };
  if (items.length) {
    const base = Math.sqrt(area);
    const widths = new Set<number>([maxW]);
    for (const k of [0.85, 0.95, 1.05, 1.15, 1.3, 1.5]) widths.add(Math.max(maxW, Math.ceil(base * k)));
    let bestCost = Infinity;
    let bestW = maxW;
    for (const bw of widths) {
      const r = skylinePack(items, bw);
      const aspect = Math.max(r.width / r.height, r.height / r.width);
      const cost = r.width * r.height * (1 + 0.25 * Math.max(0, aspect - 1.2));
      if (cost < bestCost) {
        bestCost = cost;
        bestW = bw;
      }
    }
    packed = skylinePack(items, bestW);
  }

  const ring = depth === 0 || depth <= MAX_HEDGE_DEPTH ? 1 : 0;
  const pad = depth === 0 ? 1 : 0;
  const off = ring ? ring + pad + 1 : 0;
  let w = ring ? off + packed.width + pad + ring : packed.width;
  let h = ring ? off + packed.height + pad + ring : packed.height;
  if (depth === 0) {
    w = Math.max(w, 8);
    h = Math.max(h, 8);
  }
  const buildings: number[] = [];
  const plots: number[] = [];
  for (const it of items) {
    const ox = off + it.x!;
    const oy = off + it.y!;
    if (it.comp) {
      const b = it.comp.buildings;
      for (let i = 0; i < b.length; i += 3) buildings.push(b[i], b[i + 1] + ox, b[i + 2] + oy);
      const p = it.comp.plots;
      for (let i = 0; i < p.length; i += 5) plots.push(p[i] + ox, p[i + 1] + oy, p[i + 2], p[i + 3], p[i + 4]);
    } else {
      buildings.push(it.file, ox, oy);
    }
  }
  if (depth >= 1 && ring) plots.push(0, 0, w, h, depth);
  return { w, h, ring, buildings, plots };
}

// ------------------------------------------------------------------------------------------------ radial placement

interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
  gap: number;
}

class RectIndex {
  private cells = new Map<number, number[]>();
  readonly rects: Placed[] = [];
  private readonly cell = 24;

  private key(cx: number, cy: number) {
    return (cx + 4096) * 8192 + (cy + 4096);
  }

  add(r: Placed) {
    const id = this.rects.length;
    this.rects.push(r);
    const c = this.cell;
    for (let cx = Math.floor(r.x / c); cx <= Math.floor((r.x + r.w - 1) / c); cx++) {
      for (let cy = Math.floor(r.y / c); cy <= Math.floor((r.y + r.h - 1) / c); cy++) {
        const k = this.key(cx, cy);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(id);
      }
    }
  }

  /** True when rect (x,y,w,h) keeps at least max(gap, other.gap) tiles from every placed rect. */
  free(x: number, y: number, w: number, h: number, gap: number, maxGap: number): boolean {
    const c = this.cell;
    const x0 = Math.floor((x - maxGap) / c);
    const x1 = Math.floor((x + w + maxGap - 1) / c);
    const y0 = Math.floor((y - maxGap) / c);
    const y1 = Math.floor((y + h + maxGap - 1) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.cells.get(this.key(cx, cy));
        if (!list) continue;
        for (const id of list) {
          const r = this.rects[id];
          const g = Math.max(gap, r.gap);
          if (x < r.x + r.w + g && x + w + g > r.x && y < r.y + r.h + g && y + h + g > r.y) return false;
        }
      }
    }
    return true;
  }
}

function placeRadially(index: RectIndex, w: number, h: number, gap: number, maxGap: number): Placed {
  const rects = index.rects;
  const halfDiag = Math.max(w, h) / 2;
  const order = rects
    .map((r, i) => {
      const G = Math.max(gap, r.gap) + halfDiag * 2;
      const dx = Math.max(r.x - G - 0, 0 - (r.x + r.w + G), 0);
      const dy = Math.max(r.y - G - 0, 0 - (r.y + r.h + G), 0);
      return { i, lb: Math.hypot(dx, dy) };
    })
    .sort((a, b) => a.lb - b.lb);
  let best: Placed | null = null;
  let bestScore = Infinity;
  for (const { i, lb } of order) {
    if (lb * 0.9 > bestScore) break;
    const r = rects[i];
    const G = Math.max(gap, r.gap);
    const xs = [r.x, r.x + r.w - w, r.x + Math.floor((r.w - w) / 2)];
    const ys = [r.y, r.y + r.h - h, r.y + Math.floor((r.h - h) / 2)];
    const cands: [number, number][] = [];
    for (const x of xs) {
      cands.push([x, r.y - G - h]);
      cands.push([x, r.y + r.h + G]);
    }
    for (const y of ys) {
      cands.push([r.x - G - w, y]);
      cands.push([r.x + r.w + G, y]);
    }
    for (const [x, y] of cands) {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const score = 0.7 * Math.hypot(cx, cy) + 0.3 * Math.max(Math.abs(cx), Math.abs(cy));
      if (score >= bestScore) continue;
      if (!index.free(x, y, w, h, gap, maxGap)) continue;
      bestScore = score;
      best = { x, y, w, h, gap };
    }
  }
  if (!best) {
    // Fallback: below everything.
    let maxY = 0;
    for (const r of rects) maxY = Math.max(maxY, r.y + r.h);
    best = { x: -Math.floor(w / 2), y: maxY + maxGap, w, h, gap };
  }
  index.add(best);
  return best;
}

// ------------------------------------------------------------------------------------------------ layout

export interface LayoutDistrictInput {
  centrality: number;
  /** 0..1 test coverage, NaN when unknown (walls stay intact). */
  coverage: number;
  vendoredShare: number;
}

export interface LayoutInput {
  paths: string[];
  size: Uint8Array;
  townHall: number;
  assignment: DistrictAssignment;
  districtInfo: LayoutDistrictInput[];
  seed?: number;
}

export interface LayoutOutput {
  layout: LayoutData;
  bx: Int32Array;
  by: Int32Array;
  districtRects: { x: number; y: number; w: number; h: number }[];
}

const DISTRICT_GAP = 3;
const SQUARE_GAP = 1;
const MARGIN = 18;

export function buildLayout(input: LayoutInput): LayoutOutput {
  const { paths, size, townHall, assignment, districtInfo } = input;
  const seed = input.seed ?? 1;
  const n = paths.length;
  const compounds = assignment.districts.map((d) => packDir(d.node, 0, size, paths));

  // ---- radial placement around the Town Hall
  const index = new RectIndex();
  const PLAZA_PAD = Math.max(3, Math.min(10, 3 + Math.round(Math.sqrt(n) / 30)));
  const thSize = size[townHall] || 4;
  const plazaSize = thSize + PLAZA_PAD * 2;
  index.add({ x: -Math.floor(plazaSize / 2), y: -Math.floor(plazaSize / 2), w: plazaSize, h: plazaSize, gap: SQUARE_GAP });
  const squarePlaced = new Map<number, Placed>();
  const square = [...assignment.squareFiles].sort((a, b) => size[b] - size[a] || (paths[a] < paths[b] ? -1 : 1));
  for (const f of square) squarePlaced.set(f, placeRadially(index, size[f], size[f], SQUARE_GAP, DISTRICT_GAP));
  const districtOrder = compounds
    .map((c, i) => ({ i, c }))
    .sort((a, b) => districtInfo[b.i].centrality - districtInfo[a.i].centrality || b.c.w * b.c.h - a.c.w * a.c.h || a.i - b.i);
  const districtPlaced: Placed[] = new Array(compounds.length);
  for (const { i, c } of districtOrder) districtPlaced[i] = placeRadially(index, c.w, c.h, DISTRICT_GAP, DISTRICT_GAP);

  // ---- bounds & translation
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of index.rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  const ox = MARGIN - minX;
  const oy = MARGIN - minY;
  const W = maxX - minX + MARGIN * 2;
  const H = maxY - minY + MARGIN * 2;
  const N = W * H;

  const tiles = new Uint8Array(N);
  const tileDistrict = new Int32Array(N).fill(-1);
  const tileBuilding = new Int32Array(N);
  const tileDepth = new Uint8Array(N);
  const bx = new Int32Array(n).fill(-1);
  const by = new Int32Array(n).fill(-1);

  const fillRect = (x: number, y: number, w: number, h: number, t: number) => {
    for (let yy = y; yy < y + h; yy++) tiles.fill(t, yy * W + x, yy * W + x + w);
  };
  const placeBuilding = (b: number, x: number, y: number) => {
    bx[b] = x;
    by[b] = y;
    const s = size[b];
    for (let yy = y; yy < y + s; yy++) {
      for (let xx = x; xx < x + s; xx++) {
        const t = yy * W + xx;
        tiles[t] = Tile.Pad;
        tileBuilding[t] = b + 1;
      }
    }
  };

  // plaza + town hall
  const plazaRect = index.rects[0];
  const plaza = { x: plazaRect.x + ox, y: plazaRect.y + oy, w: plazaRect.w, h: plazaRect.h };
  fillRect(plaza.x, plaza.y, plaza.w, plaza.h, Tile.Plaza);
  const thX = plaza.x + PLAZA_PAD;
  const thY = plaza.y + PLAZA_PAD;
  placeBuilding(townHall, thX, thY);
  for (const [f, r] of squarePlaced) placeBuilding(f, r.x + ox, r.y + oy);

  // districts
  const districtRects = compounds.map((_, i) => {
    const p = districtPlaced[i];
    return { x: p.x + ox, y: p.y + oy, w: p.w, h: p.h };
  });
  const plotsOut: number[] = [];
  const walls: number[] = [];
  compounds.forEach((c, di) => {
    const r = districtRects[di];
    const yard = districtInfo[di].vendoredShare >= 0.6;
    fillRect(r.x, r.y, r.w, r.h, yard ? Tile.Yard : Tile.Floor);
    for (let yy = r.y; yy < r.y + r.h; yy++) tileDistrict.fill(di, yy * W + r.x, yy * W + r.x + r.w);
    // sub-plots, shallow first so deeper plots override
    const plots: number[][] = [];
    for (let i = 0; i < c.plots.length; i += 5) plots.push(c.plots.slice(i, i + 5));
    plots.sort((a, b) => a[4] - b[4]);
    for (const [px, py, pw, ph, depth] of plots) {
      const x0 = r.x + px;
      const y0 = r.y + py;
      plotsOut.push(x0, y0, pw, ph, depth);
      for (let yy = y0; yy < y0 + ph; yy++) {
        for (let xx = x0; xx < x0 + pw; xx++) {
          const t = yy * W + xx;
          const edge = xx === x0 || yy === y0 || xx === x0 + pw - 1 || yy === y0 + ph - 1;
          if (edge) tiles[t] = Tile.Hedge;
          else tileDepth[t] = depth;
        }
      }
    }
    for (let i = 0; i < c.buildings.length; i += 3) placeBuilding(c.buildings[i], r.x + c.buildings[i + 1], r.y + c.buildings[i + 2]);

    // walls + gates
    const cov = districtInfo[di].coverage;
    const brokenFrac = Number.isNaN(cov) ? 0 : Math.min(1, Math.max(0, 1 - cov / 0.8)) * 0.7;
    const gateTiles = new Set<number>();
    const addGate = (len: number, at: (k: number) => [number, number]) => {
      if (len < 7) return;
      const gw = len >= 12 ? 2 : 1;
      const start = Math.floor((len - gw) / 2);
      for (let k = start; k < start + gw; k++) {
        const [x, y] = at(k);
        gateTiles.add(y * W + x);
      }
    };
    addGate(r.w, (k) => [r.x + k, r.y]);
    addGate(r.w, (k) => [r.x + k, r.y + r.h - 1]);
    addGate(r.h, (k) => [r.x, r.y + k]);
    addGate(r.h, (k) => [r.x + r.w - 1, r.y + k]);
    const pushWall = (x: number, y: number, orient: number) => {
      const t = y * W + x;
      if (gateTiles.has(t)) {
        tiles[t] = Tile.Gate;
        return;
      }
      tiles[t] = Tile.Wall;
      const corner = (x === r.x || x === r.x + r.w - 1) && (y === r.y || y === r.y + r.h - 1);
      const nearGate =
        gateTiles.has(t - 1) || gateTiles.has(t + 1) || gateTiles.has(t - W) || gateTiles.has(t + W);
      let kind: number = corner ? WallKind.Corner : nearGate ? WallKind.GatePost : WallKind.Straight;
      if (kind === WallKind.Straight && hash2(x, y, seed + 17) < brokenFrac) kind = WallKind.Broken;
      walls.push(x, y, kind, orient, di);
    };
    for (let x = r.x; x < r.x + r.w; x++) {
      pushWall(x, r.y, 0);
      pushWall(x, r.y + r.h - 1, 0);
    }
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) {
      pushWall(r.x, y, 1);
      pushWall(r.x + r.w - 1, y, 1);
    }
  });

  // ---- ring roads around every district
  const ringTiles: number[][] = districtRects.map((r) => {
    const list: number[] = [];
    for (let x = r.x - 1; x <= r.x + r.w; x++) {
      list.push((r.y - 1) * W + x, (r.y + r.h) * W + x);
    }
    for (let y = r.y; y < r.y + r.h; y++) list.push(y * W + r.x - 1, y * W + r.x + r.w);
    const out: number[] = [];
    for (const t of list) {
      if (t >= 0 && t < N && tiles[t] === Tile.Grass) {
        tiles[t] = Tile.Road;
        out.push(t);
      } else if (t >= 0 && t < N && tiles[t] === Tile.Road) out.push(t);
    }
    return out;
  });
  // plaza ring
  for (let x = plaza.x - 1; x <= plaza.x + plaza.w; x++) {
    for (const y of [plaza.y - 1, plaza.y + plaza.h]) if (tiles[y * W + x] === Tile.Grass) tiles[y * W + x] = Tile.Road;
  }
  for (let y = plaza.y; y < plaza.y + plaza.h; y++) {
    for (const x of [plaza.x - 1, plaza.x + plaza.w]) if (tiles[y * W + x] === Tile.Grass) tiles[y * W + x] = Tile.Road;
  }
  // merge parallel ring roads separated by one grass tile into a single avenue
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const t = y * W + x;
      if (tiles[t] !== Tile.Grass) continue;
      if ((tiles[t - 1] === Tile.Road && tiles[t + 1] === Tile.Road) || (tiles[t - W] === Tile.Road && tiles[t + W] === Tile.Road)) tiles[t] = Tile.Road;
    }
  }

  // ---- avenues: shortest paths from the plaza to every district ring
  const dist = new Int32Array(N).fill(-1);
  const parent = new Int32Array(N).fill(-1);
  const queue = new Int32Array(N);
  let qh = 0;
  let qt = 0;
  for (let y = plaza.y; y < plaza.y + plaza.h; y++) {
    for (let x = plaza.x; x < plaza.x + plaza.w; x++) {
      const t = y * W + x;
      if (tiles[t] === Tile.Plaza) {
        dist[t] = 0;
        queue[qt++] = t;
      }
    }
  }
  const passable = (t: number) => {
    const k = tiles[t];
    return k === Tile.Grass || k === Tile.Road || k === Tile.Plaza;
  };
  while (qh < qt) {
    const t = queue[qh++];
    const x = t % W;
    const y = (t - x) / W;
    const d = dist[t] + 1;
    // roads are cheaper: explore them first by pushing to the front is overkill; plain BFS is fine.
    if (x > 0 && dist[t - 1] < 0 && passable(t - 1)) {
      dist[t - 1] = d;
      parent[t - 1] = t;
      queue[qt++] = t - 1;
    }
    if (x < W - 1 && dist[t + 1] < 0 && passable(t + 1)) {
      dist[t + 1] = d;
      parent[t + 1] = t;
      queue[qt++] = t + 1;
    }
    if (y > 0 && dist[t - W] < 0 && passable(t - W)) {
      dist[t - W] = d;
      parent[t - W] = t;
      queue[qt++] = t - W;
    }
    if (y < H - 1 && dist[t + W] < 0 && passable(t + W)) {
      dist[t + W] = d;
      parent[t + W] = t;
      queue[qt++] = t + W;
    }
  }
  for (const ring of ringTiles) {
    let best = -1;
    for (const t of ring) if (dist[t] >= 0 && (best < 0 || dist[t] < dist[best])) best = t;
    for (let t = best; t >= 0 && tiles[t] !== Tile.Plaza; t = parent[t]) tiles[t] = Tile.Road;
  }
  // root files: connect each to the road network with a short path
  for (const [f] of squarePlaced) {
    const s = size[f];
    let best = -1;
    for (let yy = by[f] - 1; yy <= by[f] + s; yy++) {
      for (let xx = bx[f] - 1; xx <= bx[f] + s; xx++) {
        const t = yy * W + xx;
        if (t >= 0 && t < N && dist[t] >= 0 && (best < 0 || dist[t] < dist[best])) best = t;
      }
    }
    for (let t = best, k = 0; t >= 0 && tiles[t] !== Tile.Plaza && tiles[t] !== Tile.Road && k < 64; t = parent[t], k++) tiles[t] = Tile.Road;
  }

  // ---- island coastline (water → sand → grass) + decor
  const decor: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = y * W + x;
      if (tiles[t] !== Tile.Grass) continue;
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      const r = hash2(x, y, seed);
      if (edge < MARGIN) {
        const n = valueNoise2(x / 7, y / 7, seed + 3) * 0.7 + valueNoise2(x / 2.5, y / 2.5, seed + 9) * 0.3;
        const waterTo = 2 + n * 8;
        const sandTo = waterTo + 1.5 + n * 2;
        if (edge < waterTo) {
          tiles[t] = Tile.Water;
          if (r < 0.0015) decor.push(x, y, DecorKind.Boat);
          continue;
        }
        if (edge < sandTo) {
          tiles[t] = Tile.Sand;
          if (r < 0.025) decor.push(x, y, DecorKind.Palm);
          else if (r < 0.035) decor.push(x, y, DecorKind.Rock);
          continue;
        }
        if (r < 0.12) decor.push(x, y, r < 0.05 ? DecorKind.Pine : DecorKind.Tree);
        continue;
      }
      if (r < 0.03) decor.push(x, y, DecorKind.Tree);
      else if (r < 0.042) decor.push(x, y, DecorKind.Pine);
      else if (r < 0.06) decor.push(x, y, DecorKind.Bush);
      else if (r < 0.066) decor.push(x, y, DecorKind.Rock);
    }
  }

  const layout: LayoutData = {
    width: W,
    height: H,
    tiles,
    tileDistrict,
    tileBuilding,
    tileDepth,
    roadTraffic: new Float32Array(N),
    roadDebt: new Float32Array(N),
    townHall: { x: thX, y: thY, size: thSize, building: townHall },
    plaza,
    walls: Int32Array.from(walls),
    decor: Int32Array.from(decor),
    plots: Int32Array.from(plotsOut),
    flows: [],
    flowPaths: [],
  };
  return { layout, bx, by, districtRects };
}

// ------------------------------------------------------------------------------------------------ dependency flow

export interface FlowInput {
  layout: LayoutData;
  districtRects: { x: number; y: number; w: number; h: number }[];
  districtOf: Int32Array;
  edgeFrom: Int32Array;
  edgeTo: Int32Array;
  edgeKind: Uint8Array;
  edgeWeight: Float32Array;
  debt: Float32Array;
  maxPairs?: number;
}

/**
 * Aggregates file-level import edges into district-to-district flows and routes each flow over the road grid.
 * Road tiles accumulate traffic and the debt it carries; that drives road wear and smog.
 */
export function routeFlows(input: FlowInput): void {
  const { layout, districtRects, districtOf, edgeFrom, edgeTo, edgeKind, edgeWeight, debt } = input;
  const D = districtRects.length;
  const W = layout.width;
  const N = layout.width * layout.height;
  const agg = new Map<number, { w: number; d: number }>();
  for (let e = 0; e < edgeFrom.length; e++) {
    if (edgeKind[e] === 1) continue; // test edges don't carry debt
    const a = districtOf[edgeFrom[e]];
    const b = districtOf[edgeTo[e]];
    if (a < 0 || b < 0 || a === b) continue;
    const key = a * D + b;
    let v = agg.get(key);
    if (!v) agg.set(key, (v = { w: 0, d: 0 }));
    v.w += edgeWeight[e];
    v.d += edgeWeight[e] * debt[edgeTo[e]];
  }
  const flows: FlowInfo[] = [...agg.entries()]
    .map(([k, v]) => ({ from: Math.floor(k / D), to: k % D, weight: v.w, debt: v.d / v.w }))
    .sort((p, q) => q.weight - p.weight)
    .slice(0, input.maxPairs ?? 600);

  const tiles = layout.tiles;
  const isRoad = (t: number) => tiles[t] === Tile.Road || tiles[t] === Tile.Plaza;
  const ring = (r: { x: number; y: number; w: number; h: number }) => {
    const out: number[] = [];
    for (let x = r.x - 1; x <= r.x + r.w; x++) out.push((r.y - 1) * W + x, (r.y + r.h) * W + x);
    for (let y = r.y; y < r.y + r.h; y++) out.push(y * W + r.x - 1, y * W + r.x + r.w);
    return out.filter((t) => t >= 0 && t < N && isRoad(t));
  };
  const rings = districtRects.map(ring);

  const stamp = new Int32Array(N);
  const parent = new Int32Array(N);
  const fdist = new Int32Array(N);
  const queue = new Int32Array(N);
  let gen = 0;
  const bySource = new Map<number, FlowInfo[]>();
  for (const f of flows) {
    let list = bySource.get(f.to);
    if (!list) bySource.set(f.to, (list = []));
    list.push(f);
  }
  const paths: Int32Array[] = new Array(flows.length);
  const flowIndex = new Map(flows.map((f, i) => [f, i]));
  for (const [src, list] of bySource) {
    gen++;
    let qh = 0;
    let qt = 0;
    for (const t of rings[src]) {
      stamp[t] = gen;
      parent[t] = -1;
      fdist[t] = 0;
      queue[qt++] = t;
    }
    const visit = (u: number, t: number) => {
      if (stamp[u] === gen || !isRoad(u)) return;
      stamp[u] = gen;
      parent[u] = t;
      fdist[u] = fdist[t] + 1;
      queue[qt++] = u;
    };
    while (qh < qt) {
      const t = queue[qh++];
      const x = t % W;
      if (x > 0) visit(t - 1, t);
      if (x < W - 1) visit(t + 1, t);
      if (t >= W) visit(t - W, t);
      if (t + W < N) visit(t + W, t);
    }
    for (const f of list) {
      let start = -1;
      for (const t of rings[f.from]) if (stamp[t] === gen && (start < 0 || fdist[t] < fdist[start])) start = t;
      const path: number[] = [];
      for (let t = start, k = 0; t >= 0 && k < N; t = parent[t], k++) {
        path.push(t);
        layout.roadTraffic[t] += f.weight;
        layout.roadDebt[t] += f.weight * f.debt;
      }
      paths[flowIndex.get(f)!] = Int32Array.from(path);
    }
  }
  for (let t = 0; t < N; t++) if (layout.roadTraffic[t] > 0) layout.roadDebt[t] /= layout.roadTraffic[t];
  layout.flows = flows;
  layout.flowPaths = paths.map((p) => p ?? new Int32Array(0));
}
