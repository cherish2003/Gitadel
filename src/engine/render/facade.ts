import { DataTexture, NearestFilter, RGBAFormat, UnsignedByteType } from 'three';
import { SYM_COMPLEX, SYM_EXPORTED, SYM_LEAF, SYM_RECENT, SYM_UNUSED, type CityData } from '../data/types';

/** Max functions drawn on one facade (the largest ones win; the shader loops over at most this many). */
export const FACADE_MAX = 64;

/** Facade texel flag bits (alpha channel), mirrored in materials.ts. */
export const FAC_LINT = 1;
export const FAC_TODO = 2;
export const FAC_RECENT = 4;
export const FAC_EXPORTED = 8;
export const FAC_COMPLEX = 16;
export const FAC_UNUSED = 32;

export interface FacadeData {
  texture: DataTexture;
  width: number;
  /** Per building: first texel and number of facade functions (also packed into state texture s4). */
  first: Int32Array;
  count: Uint8Array;
  /** Texel → global symbol index. */
  symbolOf: Int32Array;
}

/**
 * One texel per drawn function (leaf symbol), grouped per building in line order:
 * R = start line / loc, G = end line / loc (both 0..255), B = coverage 0..250 (255 = unknown), A = flags.
 */
export function buildFacade(data: CityData): FacadeData {
  const { symbols: s, files } = data;
  const n = files.count;
  const first = new Int32Array(n);
  const count = new Uint8Array(n);
  const picked: number[] = [];
  for (let b = 0; b < n; b++) {
    first[b] = picked.length;
    const leaves: number[] = [];
    for (let k = s.offset[b]; k < s.offset[b + 1]; k++) if (s.flags[k] & SYM_LEAF) leaves.push(k);
    let chosen = leaves;
    if (leaves.length > FACADE_MAX) {
      chosen = leaves
        .slice()
        .sort((x, y) => s.end[y] - s.start[y] - (s.end[x] - s.start[x]))
        .slice(0, FACADE_MAX)
        .sort((x, y) => s.start[x] - s.start[y]);
    }
    count[b] = chosen.length;
    picked.push(...chosen);
  }
  const width = Math.max(1, Math.ceil(Math.sqrt(picked.length)));
  const px = new Uint8Array(width * width * 4);
  const symbolOf = Int32Array.from(picked);
  for (let b = 0; b < n; b++) {
    const loc = Math.max(1, files.loc[b], ...(count[b] ? [s.end[picked[first[b] + count[b] - 1]]] : []));
    for (let i = 0; i < count[b]; i++) {
      const t = first[b] + i;
      const k = picked[t];
      const o = t * 4;
      px[o] = Math.min(255, Math.floor(((s.start[k] - 1) / loc) * 255));
      px[o + 1] = Math.min(255, Math.floor((s.end[k] / loc) * 255));
      px[o + 2] = Number.isNaN(s.coverage[k]) ? 255 : Math.round(Math.min(1, Math.max(0, s.coverage[k])) * 250);
      let f = 0;
      if (s.lint[k] > 0) f |= FAC_LINT;
      if (s.todos[k] > 0) f |= FAC_TODO;
      if (s.flags[k] & SYM_RECENT) f |= FAC_RECENT;
      if (s.flags[k] & SYM_EXPORTED) f |= FAC_EXPORTED;
      if (s.flags[k] & SYM_COMPLEX) f |= FAC_COMPLEX;
      if (s.flags[k] & SYM_UNUSED) f |= FAC_UNUSED;
      px[o + 3] = f;
    }
  }
  const texture = new DataTexture(px, width, width, RGBAFormat, UnsignedByteType);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, width, first, count, symbolOf };
}

/** Writes facade (first texel, count) into the s4 state texture: RGB = 24-bit first texel, A = count. */
export function writeFacadeState(facade: FacadeData, d4: Uint8Array) {
  for (let b = 0; b < facade.first.length; b++) {
    const f = facade.first[b];
    const o = b * 4;
    d4[o] = f & 255;
    d4[o + 1] = (f >> 8) & 255;
    d4[o + 2] = (f >> 16) & 255;
    d4[o + 3] = facade.count[b];
  }
}

/** Position of a global symbol on its building's facade, or -1 when it is not drawn. */
export function facadeIndexOf(facade: FacadeData, building: number, symbol: number): number {
  for (let i = 0; i < facade.count[building]; i++) if (facade.symbolOf[facade.first[building] + i] === symbol) return i;
  return -1;
}
