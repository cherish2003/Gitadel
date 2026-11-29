import {
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type Material,
} from 'three';

export const CHUNK = 32;

/** Spatial chunk grid shared by every streamed layer. */
export class ChunkGrid {
  readonly cx: number;
  readonly cz: number;
  readonly mask: Uint8Array;
  private key = '';

  constructor(width: number, height: number) {
    this.cx = Math.ceil(width / CHUNK);
    this.cz = Math.ceil(height / CHUNK);
    this.mask = new Uint8Array(this.cx * this.cz);
  }

  chunkOf(x: number, z: number): number {
    const i = Math.min(this.cx - 1, Math.max(0, Math.floor(x / CHUNK)));
    const j = Math.min(this.cz - 1, Math.max(0, Math.floor(z / CHUNK)));
    return j * this.cx + i;
  }

  /** Updates the visible mask from a world rect. Returns true when the visible set changed. */
  update(rect: { x0: number; z0: number; x1: number; z1: number }): boolean {
    const i0 = Math.max(0, Math.floor(rect.x0 / CHUNK));
    const i1 = Math.min(this.cx - 1, Math.floor(rect.x1 / CHUNK));
    const j0 = Math.max(0, Math.floor(rect.z0 / CHUNK));
    const j1 = Math.min(this.cz - 1, Math.floor(rect.z1 / CHUNK));
    const key = `${i0},${i1},${j0},${j1}`;
    if (key === this.key) return false;
    this.key = key;
    this.mask.fill(0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.mask[j * this.cx + i] = 1;
    return true;
  }

  forceDirty() {
    this.key = '';
  }
}

/** Builds a CSR index of items per chunk. */
export function chunkIndex(chunks: Int32Array, chunkCount: number): { offset: Int32Array; items: Int32Array } {
  const offset = new Int32Array(chunkCount + 1);
  for (let i = 0; i < chunks.length; i++) offset[chunks[i] + 1]++;
  for (let c = 0; c < chunkCount; c++) offset[c + 1] += offset[c];
  const cursor = offset.slice(0, chunkCount);
  const items = new Int32Array(chunks.length);
  for (let i = 0; i < chunks.length; i++) items[cursor[chunks[i]]++] = i;
  return { offset, items };
}

interface Attr {
  name: string;
  size: number;
}

/**
 * One InstancedBufferGeometry + Mesh whose instance attributes are refilled from a CPU-side item table.
 * Only items in visible chunks are uploaded.
 */
export class StreamedMesh {
  readonly mesh: Mesh;
  readonly geometry: InstancedBufferGeometry;
  private attrs: { def: Attr; buf: InstancedBufferAttribute }[] = [];
  private capacity = 0;
  count = 0;

  constructor(
    base: BufferGeometry,
    material: Material,
    depth: Material | null,
    private readonly defs: Attr[],
    opts: { castShadow?: boolean; receiveShadow?: boolean; name?: string } = {},
  ) {
    this.geometry = new InstancedBufferGeometry();
    for (const [name, attr] of Object.entries(base.attributes)) this.geometry.setAttribute(name, attr);
    if (base.index) this.geometry.setIndex(base.index);
    this.geometry.instanceCount = 0;
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = opts.castShadow ?? true;
    this.mesh.receiveShadow = opts.receiveShadow ?? true;
    if (depth) this.mesh.customDepthMaterial = depth;
    this.mesh.visible = false;
    this.mesh.name = opts.name ?? 'streamed';
    this.ensure(64);
  }

  private ensure(n: number) {
    if (n <= this.capacity) return;
    const cap = Math.max(n, Math.ceil(this.capacity * 1.6), 64);
    this.attrs = this.defs.map((def) => {
      const buf = new InstancedBufferAttribute(new Float32Array(cap * def.size), def.size);
      buf.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(def.name, buf);
      return { def, buf };
    });
    this.capacity = cap;
  }

  /** Starts a refill. Call push() for each visible instance, then end(). */
  begin(expected: number) {
    this.ensure(expected);
    this.count = 0;
  }

  /** Arrays to write instance `count` into (one per attribute definition, in order). */
  arrays(): Float32Array[] {
    return this.attrs.map((a) => a.buf.array as Float32Array);
  }

  end() {
    for (const a of this.attrs) {
      a.buf.clearUpdateRanges();
      a.buf.addUpdateRange(0, this.count * a.def.size);
      a.buf.needsUpdate = true;
    }
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose() {
    this.geometry.dispose();
  }
}

export const PROP_STRIDE = 13;
const PROP_ATTRS: Attr[] = [
  { name: 'aOffset', size: 4 },
  { name: 'aScale', size: 3 },
  { name: 'aColor', size: 4 },
  { name: 'aAnim', size: 2 },
];

/** Writes one prop instance into a growable number[] item list. */
export function pushProp(
  out: number[],
  x: number,
  y: number,
  z: number,
  rot: number,
  sx: number,
  sy: number,
  sz: number,
  r: number,
  g: number,
  b: number,
  emissive = 0,
  animKind = 0,
  animAmount = 0,
) {
  out.push(x, y, z, rot, sx, sy, sz, r, g, b, emissive, animKind, animAmount);
}

/** A streamed layer of one prop geometry (walls, trees, scaffolding…). */
export class PropLayer {
  readonly streamed: StreamedMesh;
  private items: Float32Array<ArrayBufferLike> = new Float32Array(0);
  private index: { offset: Int32Array; items: Int32Array } = { offset: new Int32Array(1), items: new Int32Array(0) };
  enabled = true;

  constructor(
    geometry: BufferGeometry,
    material: Material,
    depth: Material | null,
    private readonly grid: ChunkGrid,
    opts: { castShadow?: boolean; receiveShadow?: boolean; name?: string } = {},
  ) {
    this.streamed = new StreamedMesh(geometry, material, depth, PROP_ATTRS, opts);
  }

  get mesh() {
    return this.streamed.mesh;
  }

  get total() {
    return this.items.length / PROP_STRIDE;
  }

  setItems(items: number[] | Float32Array) {
    this.items = items instanceof Float32Array ? items : Float32Array.from(items);
    const n = this.items.length / PROP_STRIDE;
    const chunks = new Int32Array(n);
    for (let i = 0; i < n; i++) chunks[i] = this.grid.chunkOf(this.items[i * PROP_STRIDE], this.items[i * PROP_STRIDE + 2]);
    this.index = chunkIndex(chunks, this.grid.cx * this.grid.cz);
  }

  refill() {
    const s = this.streamed;
    if (!this.enabled) {
      s.begin(0);
      s.end();
      return;
    }
    const mask = this.grid.mask;
    let expected = 0;
    for (let c = 0; c < mask.length; c++) if (mask[c]) expected += this.index.offset[c + 1] - this.index.offset[c];
    s.begin(expected);
    const [off, scl, col, anim] = s.arrays();
    const it = this.items;
    let k = 0;
    for (let c = 0; c < mask.length; c++) {
      if (!mask[c]) continue;
      for (let q = this.index.offset[c]; q < this.index.offset[c + 1]; q++) {
        const o = this.index.items[q] * PROP_STRIDE;
        off[k * 4] = it[o];
        off[k * 4 + 1] = it[o + 1];
        off[k * 4 + 2] = it[o + 2];
        off[k * 4 + 3] = it[o + 3];
        scl[k * 3] = it[o + 4];
        scl[k * 3 + 1] = it[o + 5];
        scl[k * 3 + 2] = it[o + 6];
        col[k * 4] = it[o + 7];
        col[k * 4 + 1] = it[o + 8];
        col[k * 4 + 2] = it[o + 9];
        col[k * 4 + 3] = it[o + 10];
        anim[k * 2] = it[o + 11];
        anim[k * 2 + 1] = it[o + 12];
        k++;
      }
    }
    s.count = k;
    s.end();
  }

  dispose() {
    this.streamed.dispose();
  }
}

/** A group of prop layers that refill together. */
export class PropGroup {
  readonly group = new Group();
  readonly layers = new Map<string, PropLayer>();

  add(name: string, layer: PropLayer) {
    this.layers.set(name, layer);
    this.group.add(layer.mesh);
    return layer;
  }

  refill() {
    for (const l of this.layers.values()) l.refill();
  }

  dispose() {
    for (const l of this.layers.values()) l.dispose();
  }
}
