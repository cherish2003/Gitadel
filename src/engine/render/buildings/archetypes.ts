import type { BufferGeometry } from 'three';
import { ARCHETYPE_ACCENT, type Archetype } from '../../mapping/visual';
import { GeoBuilder, PART, SHADE, lin } from './geo';

/** Height of one extra storey in tiles. */
export const FLOOR_H = 0.42;

const W1 = SHADE(1);
const W2 = SHADE(0.86);
const DARK = SHADE(1);
const WOOD = lin('#7a5534');
const WOOD_DARK = lin('#4e3524');
const METAL = lin('#6f7780');
const STONE = lin('#9d968b');
const CLOTH_A = lin('#e8e0cc');

type Gen = (b: GeoBuilder, s: number, accent: [number, number, number]) => void;

/** Footprint inner width for a plot of s tiles. */
const inner = (s: number) => s - 0.42;

function windowsRow(b: GeoBuilder, cx: number, cz: number, w: number, d: number, y: number, n: number, stretch: 'none' | 'all' = 'none') {
  for (let i = 0; i < n; i++) {
    const x = cx - w / 2 + ((i + 0.5) * w) / n;
    b.box(x, y, cz + d / 2 + 0.006, 0.12, 0.16, 0.02, DARK, PART.Window, stretch);
  }
  for (let i = 0; i < Math.max(1, n - 1); i++) {
    const z = cz - d / 2 + ((i + 0.5) * d) / Math.max(1, n - 1);
    b.box(cx + w / 2 + 0.006, y, z, 0.02, 0.16, 0.12, DARK, PART.Window, stretch);
  }
}

const gens: Record<Archetype, Gen> = {
  house(b, s, accent) {
    const f = inner(s);
    const bw = f * 0.78;
    const bd = f * 0.66;
    b.box(0, 0, 0, f, 0.1, f, W1, PART.Base);
    b.facade = true;
    b.box(0, 0.1, 0, bw, 0.62, bd, W1, PART.Wall, 'top');
    b.facade = false;
    b.box(0, 0.1, 0, bw + 0.04, 0.08, bd + 0.04, W2, PART.Trim);
    b.gable(0, 0.72, 0, bw + 0.16, bd + 0.2, 0.5, accent, PART.Roof);
    b.box(bw * 0.25, 0.72, -bd * 0.18, 0.13, 0.5, 0.13, W2, PART.Trim, 'all');
    b.box(-bw * 0.18, 0.1, bd / 2 + 0.006, 0.2, 0.34, 0.02, DARK, PART.Door);
    windowsRow(b, 0.1, 0, bw * 0.7, bd, 0.42, 2);
    windowsRow(b, 0.1, 0, bw * 0.7, bd, 0.5, 2, 'all');
    b.box(f * 0.36, 0.1, f * 0.36, 0.18, 0.18, 0.18, WOOD, PART.Custom);
    b.flag(-bw * 0.42, 1.0, 0, 0.55, lin('#f2c230'), PART.Ornament);
  },
  workshop(b, s, accent) {
    const f = inner(s);
    const bw = f * 0.62;
    const bd = f * 0.58;
    b.box(0, 0, 0, f, 0.1, f, W1, PART.Base);
    b.facade = true;
    b.box(-f * 0.12, 0.1, -f * 0.08, bw, 0.72, bd, W1, PART.Wall, 'top');
    b.facade = false;
    b.gable(-f * 0.12, 0.82, -f * 0.08, bw + 0.16, bd + 0.18, 0.58, accent, PART.Roof);
    // annex
    b.facade = true;
    b.box(f * 0.26, 0.1, f * 0.16, f * 0.36, 0.48, f * 0.5, W2, PART.Wall);
    b.facade = false;
    b.gable(f * 0.26, 0.58, f * 0.16, f * 0.4, f * 0.56, 0.3, accent, PART.Roof, true, 'none');
    b.box(-f * 0.3, 0.82, -f * 0.2, 0.18, 0.7, 0.18, STONE, PART.Trim, 'all');
    // cog sign
    b.cylinder(-f * 0.12, 0.45, -f * 0.08 + bd / 2 + 0.03, 0.17, 0.04, 8, METAL, PART.Trim, 'none');
    windowsRow(b, -f * 0.12, -f * 0.08, bw * 0.8, bd, 0.5, 3);
    windowsRow(b, -f * 0.12, -f * 0.08, bw * 0.8, bd, 0.6, 3, 'all');
    b.box(f * 0.36, 0.1, -f * 0.36, 0.22, 0.2, 0.22, WOOD, PART.Custom);
    b.box(f * 0.4, 0.1, -f * 0.12, 0.18, 0.16, 0.18, WOOD_DARK, PART.Custom);
    b.cylinder(-f * 0.12, 1.4, -f * 0.08, 0.05, 0.45, 6, W1, PART.Ornament, 'all', 0);
  },
  hall(b, s, accent) {
    const f = inner(s);
    b.box(0, 0, 0, f, 0.12, f, W1, PART.Base);
    b.facade = true;
    b.box(-f * 0.14, 0.12, 0, f * 0.58, 0.85, f * 0.76, W1, PART.Wall, 'top');
    b.gable(-f * 0.14, 0.97, 0, f * 0.66, f * 0.84, 0.6, accent, PART.Roof, true);
    b.box(f * 0.28, 0.12, f * 0.12, f * 0.34, 0.6, f * 0.5, W2, PART.Wall, 'top');
    b.gable(f * 0.28, 0.72, f * 0.12, f * 0.4, f * 0.56, 0.38, accent, PART.Roof, false);
    // tower
    b.box(f * 0.3, 0.12, -f * 0.28, f * 0.26, 1.25, f * 0.26, W2, PART.Wall, 'top');
    b.facade = false;
    b.pyramid(f * 0.3, 1.37, -f * 0.28, f * 0.32, f * 0.32, 0.55, accent, PART.Roof);
    b.box(f * 0.3, 1.25, -f * 0.28, f * 0.3, 0.06, f * 0.3, W1, PART.Trim, 'all');
    windowsRow(b, -f * 0.14, 0, f * 0.5, f * 0.76, 0.55, 4);
    windowsRow(b, -f * 0.14, 0, f * 0.5, f * 0.76, 0.75, 4, 'all');
    b.box(-f * 0.14, 0.12, f * 0.38 + 0.006, 0.3, 0.45, 0.02, DARK, PART.Door);
    b.cylinder(f * 0.3, 1.92, -f * 0.28, 0.07, 0.5, 6, W1, PART.Ornament, 'all', 0);
    b.cylinder(-f * 0.14, 1.57, f * 0.3, 0.05, 0.35, 6, W1, PART.Ornament, 'all', 0);
  },
  keep(b, s, accent) {
    const f = inner(s);
    b.box(0, 0, 0, f, 0.14, f, W1, PART.Base);
    b.facade = true;
    b.box(0, 0.14, 0, f * 0.72, 1.0, f * 0.72, W1, PART.Wall, 'top');
    b.facade = false;
    b.box(0, 1.14, 0, f * 0.78, 0.08, f * 0.78, W2, PART.Trim, 'all');
    b.crenellations(0, 1.22, 0, f * 0.78, f * 0.78, 0.14, W2, PART.Wall);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      b.cylinder(x * f * 0.38, 0.14, z * f * 0.38, f * 0.11, 1.2, 8, W2, PART.Wall, 'top');
      b.cylinder(x * f * 0.38, 1.34, z * f * 0.38, f * 0.14, 0.4, 8, accent, PART.Roof, 'all', 0);
    }
    b.box(0, 0.14, f * 0.36 + 0.006, 0.28, 0.42, 0.02, DARK, PART.Door);
    windowsRow(b, 0, 0, f * 0.5, f * 0.72, 0.75, 3, 'all');
    b.flag(0, 1.22, 0, 0.7, accent, PART.Custom);
    b.cylinder(0, 1.22, 0, 0.16, 0.18, 8, W1, PART.Ornament, 'all', 0.04);
  },
  townhall(b, s, accent) {
    const f = inner(s);
    b.box(0, 0, 0, f, 0.18, f, STONE, PART.Base);
    b.facade = true;
    b.box(0, 0.18, 0, f * 0.8, 0.9, f * 0.8, W1, PART.Wall, 'top');
    b.facade = false;
    b.box(0, 1.08, 0, f * 0.86, 0.1, f * 0.86, W2, PART.Trim, 'all');
    b.box(0, 1.18, 0, f * 0.56, 0.6, f * 0.56, W1, PART.Wall, 'all');
    b.pyramid(0, 1.78, 0, f * 0.66, f * 0.66, 0.85, accent, PART.Roof);
    b.crenellations(0, 1.18, 0, f * 0.86, f * 0.86, 0.16, W2, PART.Wall);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      b.cylinder(x * f * 0.42, 0.18, z * f * 0.42, 0.24, 1.35, 8, W2, PART.Wall, 'top');
      b.cylinder(x * f * 0.42, 1.53, z * f * 0.42, 0.3, 0.55, 8, accent, PART.Roof, 'all', 0);
    }
    b.box(0, 0.18, f * 0.4 + 0.006, 0.5, 0.62, 0.02, DARK, PART.Door);
    b.box(0, 0.8, f * 0.4 + 0.012, 0.66, 0.08, 0.04, W2, PART.Trim);
    windowsRow(b, 0, 0, f * 0.62, f * 0.8, 0.55, 5);
    windowsRow(b, 0, 0, f * 0.44, f * 0.56, 1.35, 3, 'all');
    b.flag(0, 2.6, 0, 0.9, lin('#c0392b'), PART.Custom);
    b.cylinder(0, 2.55, 0, 0.22, 0.25, 10, W1, PART.Ornament, 'all', 0.05);
    for (const [x, z] of [[-1, 1], [1, 1]] as const) b.box(x * f * 0.18, 0.18, z * f * 0.47, 0.12, 0.4, 0.12, lin('#f2a23a'), PART.Custom);
  },
  tower(b, s, accent) {
    const f = inner(s);
    const r = f * 0.3;
    b.box(0, 0, 0, f * 0.82, 0.1, f * 0.82, W1, PART.Base);
    b.facade = true;
    b.cylinder(0, 0.1, 0, r, 1.15, 8, W1, PART.Wall, 'top', r * 0.88);
    b.facade = false;
    b.cylinder(0, 1.25, 0, r * 1.25, 0.12, 8, W2, PART.Trim, 'all');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.box(Math.cos(a) * r * 1.12, 1.37, Math.sin(a) * r * 1.12, 0.12, 0.14, 0.12, W2, PART.Wall, 'all');
    }
    // ballista / cannon on top
    b.cylinder(0, 1.37, 0, r * 0.45, 0.16, 6, WOOD, PART.Custom, 'all');
    b.box(0.12, 1.5, 0, 0.42, 0.09, 0.09, METAL, PART.Custom, 'all');
    b.box(0, 0.1, r * 0.88 + 0.01, 0.16, 0.3, 0.02, DARK, PART.Door);
    b.box(0, 0.75, r * 0.86 + 0.01, 0.08, 0.2, 0.02, DARK, PART.Window, 'all');
    // shield emblem
    b.box(r * 0.9, 0.55, 0, 0.02, 0.24, 0.2, accent, PART.Custom, 'top');
    b.flag(-r * 0.5, 1.37, -r * 0.5, 0.5, lin('#f2c230'), PART.Ornament);
  },
  utility(b, s, accent) {
    const f = inner(s);
    b.box(0, 0, 0, f, 0.1, f, W1, PART.Base);
    b.facade = true;
    b.box(-f * 0.1, 0.1, 0, f * 0.6, 0.45, f * 0.7, W1, PART.Wall, 'top');
    b.facade = false;
    b.cylinder(-f * 0.1, 0.55, 0, f * 0.25, 0.42, 10, accent, PART.Custom, 'all');
    b.cylinder(-f * 0.1, 0.97, 0, f * 0.25, 0.18, 10, accent, PART.Roof, 'all', f * 0.1);
    b.cylinder(-f * 0.1, 0.55, 0, f * 0.27, 0.05, 10, METAL, PART.Trim, 'all');
    b.cylinder(-f * 0.1, 0.85, 0, f * 0.27, 0.05, 10, METAL, PART.Trim, 'all');
    // pipes
    b.box(f * 0.3, 0.1, f * 0.2, 0.09, 0.6, 0.09, METAL, PART.Trim);
    b.box(f * 0.3, 0.1, -f * 0.2, 0.09, 0.45, 0.09, METAL, PART.Trim);
    b.box(f * 0.12, 0.62, f * 0.2, 0.36, 0.08, 0.08, METAL, PART.Trim);
    b.cylinder(f * 0.34, 0.1, -f * 0.36, 0.1, 0.22, 6, METAL, PART.Custom);
    b.box(-f * 0.1, 0.1, f * 0.35 + 0.006, 0.16, 0.26, 0.02, DARK, PART.Door);
    b.cylinder(-f * 0.1, 1.15, 0, 0.05, 0.3, 6, W1, PART.Ornament, 'all', 0);
  },
  library(b, s, accent) {
    const f = inner(s);
    const r = f * 0.32;
    b.box(0, 0, 0, f * 0.85, 0.1, f * 0.85, W1, PART.Base);
    b.facade = true;
    b.cylinder(0, 0.1, 0, r, 1.0, 10, W1, PART.Wall, 'top');
    b.facade = false;
    b.cylinder(0, 1.1, 0, r * 1.2, 0.08, 10, W2, PART.Trim, 'all');
    b.cylinder(0, 1.18, 0, r * 1.18, 0.95, 10, accent, PART.Roof, 'all', 0);
    b.box(0, 0.1, r + 0.004, 0.2, 0.36, 0.02, DARK, PART.Door);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      b.box(Math.cos(a) * (r + 0.005), 0.62, Math.sin(a) * (r + 0.005), 0.1, 0.2, 0.1, DARK, PART.Window, 'top');
    }
    // stacked books
    b.box(f * 0.34, 0.1, f * 0.32, 0.22, 0.07, 0.16, lin('#b03a2e'), PART.Custom);
    b.box(f * 0.34, 0.17, f * 0.32, 0.2, 0.07, 0.15, lin('#2e6fb0'), PART.Custom);
    b.box(f * 0.34, 0.24, f * 0.32, 0.18, 0.06, 0.14, lin('#e0b33a'), PART.Custom);
    b.cylinder(0, 2.1, 0, 0.08, 0.14, 6, W1, PART.Ornament, 'all');
  },
  storage(b, s, accent) {
    const f = inner(s);
    b.box(0, 0, 0, f, 0.1, f, W1, PART.Base);
    b.box(0, 0.1, 0, f * 0.8, 0.42, f * 0.62, WOOD, PART.Custom, 'top');
    // rounded top: half cylinder along x
    const segs = 6;
    const r = f * 0.31;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI;
      const a1 = ((i + 1) / segs) * Math.PI;
      const z0 = Math.cos(a0) * r;
      const z1 = Math.cos(a1) * r;
      const y0 = 0.52 + Math.sin(a0) * r * 0.8;
      const y1 = 0.52 + Math.sin(a1) * r * 0.8;
      const x = f * 0.4;
      b.quad([x, y0, z0], [x, y1, z1], [-x, y1, z1], [-x, y0, z0], accent, PART.Roof, [1, 1, 1, 1]);
      b.tri([x, y1, z1], [x, y0, z0], [x, 0.52, 0], accent, PART.Roof, [1, 1, 1]);
      b.tri([-x, y0, z0], [-x, y1, z1], [-x, 0.52, 0], accent, PART.Roof, [1, 1, 1]);
    }
    for (const x of [-0.28, 0, 0.28]) b.box(x * f, 0.1, 0, 0.06, 0.48, f * 0.66, W1, PART.Trim, 'top');
    b.box(0, 0.1, f * 0.31 + 0.006, 0.2, 0.3, 0.02, DARK, PART.Window);
    b.box(-f * 0.36, 0.1, f * 0.4, 0.16, 0.16, 0.16, WOOD_DARK, PART.Custom);
    b.cylinder(0, 0.52 + r * 0.8, 0, 0.07, 0.25, 6, W1, PART.Ornament, 'all', 0);
  },
  barracks(b, s, accent) {
    const f = inner(s);
    b.box(0, 0, 0, f, 0.1, f, W1, PART.Base);
    b.facade = true;
    b.box(0, 0.1, -f * 0.06, f * 0.82, 0.55, f * 0.6, W1, PART.Wall, 'top');
    b.facade = false;
    b.box(0, 0.65, -f * 0.06, f * 0.86, 0.07, f * 0.64, W2, PART.Trim, 'all');
    b.crenellations(0, 0.72, -f * 0.06, f * 0.86, f * 0.64, 0.12, W2, PART.Wall);
    b.box(0, 0.72, -f * 0.06, f * 0.7, 0.04, f * 0.5, accent, PART.Roof, 'all');
    b.box(0, 0.1, f * 0.24 + 0.006, 0.26, 0.36, 0.02, DARK, PART.Door);
    // banners
    b.box(-f * 0.26, 0.3, f * 0.24 + 0.01, 0.14, 0.3, 0.01, accent, PART.Custom);
    b.box(f * 0.26, 0.3, f * 0.24 + 0.01, 0.14, 0.3, 0.01, accent, PART.Custom);
    // training dummy
    b.box(f * 0.34, 0.1, f * 0.38, 0.05, 0.3, 0.05, WOOD, PART.Custom);
    b.box(f * 0.34, 0.3, f * 0.38, 0.2, 0.04, 0.04, WOOD, PART.Custom);
    b.flag(-f * 0.36, 0.76, -f * 0.3, 0.55, accent, PART.Custom);
    b.cylinder(f * 0.3, 0.76, -f * 0.3, 0.06, 0.3, 6, W1, PART.Ornament, 'all', 0);
  },
  tradingpost(b, s, accent) {
    const f = inner(s);
    b.box(0, 0, 0, f, 0.08, f, W1, PART.Base);
    b.box(0, 0.08, -f * 0.12, f * 0.7, 0.4, f * 0.4, W1, PART.Wall, 'top');
    for (const [x, z] of [[-1, 1], [1, 1]] as const) b.box(x * f * 0.36, 0.08, z * f * 0.32, 0.06, 0.6, 0.06, WOOD, PART.Trim, 'top');
    // striped awning
    const n = 5;
    for (let i = 0; i < n; i++) {
      const x0 = -f * 0.42 + (i * f * 0.84) / n;
      const c = i % 2 === 0 ? accent : CLOTH_A;
      b.quad([x0, 0.62, f * 0.42], [x0 + (f * 0.84) / n, 0.62, f * 0.42], [x0 + (f * 0.84) / n, 0.86, -f * 0.1], [x0, 0.86, -f * 0.1], c, PART.Custom, [1, 1, 1, 1]);
    }
    b.gable(0, 0.48, -f * 0.12, f * 0.76, f * 0.46, 0.3, accent, PART.Roof);
    // crates & barrels
    b.box(-f * 0.22, 0.08, f * 0.22, 0.2, 0.18, 0.2, WOOD, PART.Custom);
    b.box(f * 0.05, 0.08, f * 0.26, 0.16, 0.14, 0.16, WOOD_DARK, PART.Custom);
    b.cylinder(f * 0.28, 0.08, f * 0.22, 0.09, 0.22, 8, lin('#8a5a2b'), PART.Custom);
    b.cylinder(0, 0.78, -f * 0.12, 0.05, 0.3, 6, W1, PART.Ornament, 'all', 0);
  },
  warehouse(b, s) {
    const f = inner(s);
    const grey = lin('#8c9196');
    b.box(0, 0, 0, f, 0.08, f, SHADE(0.8), PART.Custom);
    b.box(0, 0.08, 0, f * 0.86, 0.62, f * 0.78, grey, PART.Custom, 'top');
    for (let i = 0; i < 6; i++) b.box(-f * 0.43 + (i + 0.5) * ((f * 0.86) / 6), 0.08, f * 0.39 + 0.004, 0.03, 0.62, 0.01, lin('#70757a'), PART.Custom, 'top');
    b.box(0, 0.7, 0, f * 0.9, 0.06, f * 0.82, lin('#5f6469'), PART.Custom, 'all');
    b.box(0, 0.08, f * 0.39 + 0.008, f * 0.3, 0.42, 0.02, lin('#4b4f53'), PART.Custom);
    b.box(f * 0.3, 0.76, -f * 0.2, 0.16, 0.18, 0.16, lin('#6b7075'), PART.Custom, 'all');
  },
  tombstone(b, s) {
    const f = inner(s);
    b.box(0, 0, 0, f * 0.6, 0.06, f * 0.5, lin('#7a6a55'), PART.Custom);
    b.box(0, 0.06, -f * 0.05, 0.36, 0.42, 0.1, lin('#9aa0a6'), PART.Custom);
    b.cylinder(0, 0.48, -f * 0.05, 0.18, 0.1, 8, lin('#9aa0a6'), PART.Custom, 'none', 0.1);
    b.box(0, 0.25, -f * 0.05 + 0.052, 0.18, 0.04, 0.01, lin('#5f646a'), PART.Custom);
    b.box(0, 0.18, -f * 0.05 + 0.052, 0.04, 0.16, 0.01, lin('#5f646a'), PART.Custom);
    b.box(f * 0.25, 0.06, f * 0.15, 0.14, 0.08, 0.12, lin('#6f6457'), PART.Custom);
  },
};

/** Low-detail stand-in (body + roof cap) used at far zoom. */
function farGen(b: GeoBuilder, s: number, accent: [number, number, number], archetype: Archetype) {
  const f = inner(s);
  if (archetype === 'tombstone') {
    b.box(0, 0, 0, 0.36, 0.42, 0.12, lin('#9aa0a6'), PART.Custom);
    return;
  }
  const custom = archetype === 'warehouse';
  const h = archetype === 'tower' || archetype === 'library' ? 1.2 : archetype === 'townhall' ? 1.6 : 0.8;
  const w = archetype === 'tower' || archetype === 'library' ? f * 0.62 : f * 0.82;
  b.box(0, 0, 0, w, h, w, custom ? lin('#8c9196') : W1, custom ? PART.Custom : PART.Wall, 'top', 0b111110);
  b.box(0, h, 0, w, 0.06, w, custom ? lin('#5f6469') : accent, custom ? PART.Custom : PART.Roof, 'all', 0b000001);
  if (archetype !== 'warehouse') b.pyramid(0, h, 0, w, w, archetype === 'library' ? 0.8 : 0.35, accent, PART.Roof);
}

export interface ArchetypeGeometry {
  geometry: BufferGeometry;
  /** Max height at one storey (tiles). */
  height: number;
}

const cache = new Map<string, ArchetypeGeometry>();

export function archetypeGeometry(archetype: Archetype, size: number, lod: 0 | 1): ArchetypeGeometry {
  const key = `${archetype}:${size}:${lod}`;
  let g = cache.get(key);
  if (!g) {
    const b = new GeoBuilder();
    const accent = lin(ARCHETYPE_ACCENT[archetype]);
    if (lod === 0) gens[archetype](b, size, accent);
    else farGen(b, size, accent, archetype);
    const geometry = b.build();
    g = { geometry, height: geometry.boundingBox!.max.y };
    cache.set(key, g);
  }
  return g;
}

export function disposeArchetypeGeometries() {
  for (const g of cache.values()) g.geometry.dispose();
  cache.clear();
}
