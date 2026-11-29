import { Group, type Material } from 'three';
import type { CityData } from '../../data/types';
import { ARCHETYPES, ARCHETYPE_INDEX } from '../../mapping/visual';
import { STATUS_BUILT, STATUS_NONE, STATUS_RUINED, type ViewState } from '../../state';
import { hash2 } from '../../../shared/random';
import { ChunkGrid, StreamedMesh, chunkIndex } from '../instancing';
import { FLOOR_H, archetypeGeometry } from './archetypes';

const SIZES = 8;
const keyOf = (archetype: number, size: number) => archetype * SIZES + size;

/** All buildings, streamed into one instanced mesh per (archetype, footprint size, LOD). */
export class BuildingLayer {
  readonly group = new Group();
  private readonly meshes: Map<number, StreamedMesh>[] = [new Map(), new Map()];
  private readonly index: { offset: Int32Array; items: Int32Array };
  private readonly cx: Float32Array;
  private readonly cz: Float32Array;
  private readonly rot: Uint8Array;
  private readonly heights = new Float32Array(ARCHETYPES.length * SIZES);
  lod: 0 | 1 = 0;
  visibleCount = 0;

  constructor(
    private readonly data: CityData,
    private readonly grid: ChunkGrid,
    private readonly material: Material,
    private readonly depth: Material,
  ) {
    const f = data.files;
    this.cx = new Float32Array(f.count);
    this.cz = new Float32Array(f.count);
    this.rot = new Uint8Array(f.count);
    const chunks = new Int32Array(f.count);
    for (let i = 0; i < f.count; i++) {
      const s = f.size[i];
      this.cx[i] = f.x[i] + s / 2;
      this.cz[i] = f.y[i] + s / 2;
      this.rot[i] = i === data.layout.townHall.building ? 0 : Math.floor(hash2(f.x[i], f.y[i], 11) * 4);
      chunks[i] = grid.chunkOf(this.cx[i], this.cz[i]);
    }
    this.index = chunkIndex(chunks, grid.cx * grid.cz);
  }

  center(b: number): [number, number] {
    return [this.cx[b], this.cz[b]];
  }

  archetypeOf(b: number, view: ViewState): number {
    return view.status[b] === STATUS_RUINED ? ARCHETYPE_INDEX.tombstone : this.data.files.archetype[b];
  }

  /** World height of a building's roof at the current view (for picking and effects). */
  heightOf(b: number, view: ViewState): number {
    if (view.status[b] === STATUS_NONE) return 0;
    const a = this.archetypeOf(b, view);
    const k = keyOf(a, this.data.files.size[b]);
    let base = this.heights[k];
    if (!base) base = this.heights[k] = archetypeGeometry(ARCHETYPES[a], this.data.files.size[b], 0).height;
    return a === ARCHETYPE_INDEX.tombstone ? base : base + Math.max(0, view.floors[b] - 1) * FLOOR_H;
  }

  private meshFor(key: number, lod: 0 | 1): StreamedMesh {
    let m = this.meshes[lod].get(key);
    if (!m) {
      const archetype = ARCHETYPES[Math.floor(key / SIZES)];
      const size = key % SIZES;
      const g = archetypeGeometry(archetype, size, lod);
      m = new StreamedMesh(g.geometry, this.material, this.depth, [{ name: 'aInst', size: 4 }], { name: `bld-${archetype}-${size}-${lod}` });
      this.meshes[lod].set(key, m);
      this.group.add(m.mesh);
    }
    return m;
  }

  /** Re-uploads instances for every building in the visible chunks. */
  refill(view: ViewState) {
    const f = this.data.files;
    const lod = this.lod;
    const counts = new Map<number, number>();
    const mask = this.grid.mask;
    for (let c = 0; c < mask.length; c++) {
      if (!mask[c]) continue;
      for (let q = this.index.offset[c]; q < this.index.offset[c + 1]; q++) {
        const b = this.index.items[q];
        if (view.status[b] === STATUS_NONE) continue;
        const k = keyOf(this.archetypeOf(b, view), f.size[b]);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    }
    for (const [l, map] of this.meshes.entries()) {
      for (const [k, m] of map) {
        if (l !== lod || !counts.has(k)) {
          m.begin(0);
          m.end();
        }
      }
    }
    const writers = new Map<number, { m: StreamedMesh; arr: Float32Array }>();
    for (const [k, n] of counts) {
      const m = this.meshFor(k, lod);
      m.begin(n);
      writers.set(k, { m, arr: m.arrays()[0] });
    }
    let total = 0;
    for (let c = 0; c < mask.length; c++) {
      if (!mask[c]) continue;
      for (let q = this.index.offset[c]; q < this.index.offset[c + 1]; q++) {
        const b = this.index.items[q];
        const st = view.status[b];
        if (st === STATUS_NONE) continue;
        const w = writers.get(keyOf(this.archetypeOf(b, view), f.size[b]))!;
        const o = w.m.count * 4;
        w.arr[o] = this.cx[b];
        w.arr[o + 1] = this.cz[b];
        w.arr[o + 2] = st === STATUS_BUILT ? this.rot[b] : 0;
        w.arr[o + 3] = b;
        w.m.count++;
        total++;
      }
    }
    for (const { m } of writers.values()) m.end();
    this.visibleCount = total;
  }

  dispose() {
    for (const map of this.meshes) for (const m of map.values()) m.dispose();
  }
}
