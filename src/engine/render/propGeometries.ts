import type { BufferGeometry } from 'three';
import { GeoBuilder, PART, SHADE, lin } from './buildings/geo';

type V3 = [number, number, number];
const C = PART.Custom;

function build(fn: (b: GeoBuilder) => void): BufferGeometry {
  const b = new GeoBuilder();
  fn(b);
  return b.build();
}

/** Rough "blob" made of a short frustum stacked on an inverted one. */
function blob(b: GeoBuilder, x: number, y: number, z: number, r: number, h: number, color: V3, sides = 6) {
  b.cylinder(x, y, z, r * 0.7, h * 0.4, sides, color, C, 'none', r);
  b.cylinder(x, y + h * 0.4, z, r, h * 0.6, sides, color, C, 'none', r * 0.35);
}

export function propGeometries() {
  const white = SHADE(1);
  const trunk = lin('#7a5230');
  return {
    wallStraight: build((b) => {
      b.box(0, 0, 0, 1.0, 0.46, 0.34, white, C);
      b.box(-0.25, 0.46, 0, 0.3, 0.18, 0.34, SHADE(0.93), C);
      b.box(0.25, 0.46, 0, 0.3, 0.18, 0.34, SHADE(0.93), C);
    }),
    wallCorner: build((b) => {
      b.box(0, 0, 0, 0.56, 0.78, 0.56, white, C);
      b.box(0, 0.78, 0, 0.64, 0.08, 0.64, SHADE(0.85), C);
      b.pyramid(0, 0.86, 0, 0.6, 0.6, 0.38, lin('#b5473a'), C);
    }),
    wallPost: build((b) => {
      b.box(0, 0, 0, 0.44, 0.92, 0.44, white, C);
      b.box(0, 0.92, 0, 0.52, 0.08, 0.52, SHADE(0.82), C);
      b.box(0, 1.0, 0, 0.14, 0.14, 0.14, lin('#ffb347'), C);
    }),
    wallBroken: build((b) => {
      b.box(-0.3, 0, 0.02, 0.3, 0.2, 0.3, white, C);
      b.box(0.05, 0, -0.06, 0.24, 0.12, 0.26, SHADE(0.85), C);
      b.box(0.32, 0, 0.08, 0.2, 0.08, 0.2, SHADE(0.75), C);
      b.box(-0.05, 0.2 - 0.08, 0.1, 0.16, 0.1, 0.14, SHADE(0.9), C);
    }),
    tree: build((b) => {
      b.box(0, 0, 0, 0.12, 0.42, 0.12, trunk, C);
      blob(b, 0, 0.32, 0, 0.36, 0.62, lin('#4f9a34'));
      blob(b, 0.06, 0.7, 0.04, 0.24, 0.42, lin('#5fae3c'));
    }),
    pine: build((b) => {
      b.box(0, 0, 0, 0.1, 0.3, 0.1, trunk, C);
      b.cylinder(0, 0.22, 0, 0.36, 0.5, 7, lin('#2f7a3a'), C, 'none', 0);
      b.cylinder(0, 0.52, 0, 0.28, 0.45, 7, lin('#378a43'), C, 'none', 0);
      b.cylinder(0, 0.8, 0, 0.18, 0.38, 7, lin('#41984c'), C, 'none', 0);
    }),
    bush: build((b) => {
      blob(b, 0, 0, 0, 0.26, 0.3, lin('#4a9133'));
      blob(b, 0.16, 0, 0.08, 0.17, 0.22, lin('#58a33a'));
    }),
    rock: build((b) => {
      b.box(0, 0, 0, 0.34, 0.16, 0.28, lin('#8f9298'), C);
      b.pyramid(0.02, 0.16, 0, 0.3, 0.26, 0.12, lin('#a3a6ab'), C);
      b.box(0.2, 0, 0.12, 0.14, 0.09, 0.12, lin('#7f8288'), C);
    }),
    palm: build((b) => {
      const segs = 5;
      for (let i = 0; i < segs; i++) b.box(i * 0.035, i * 0.18, 0, 0.1 - i * 0.008, 0.19, 0.1 - i * 0.008, lin('#9b7448'), C);
      const top: V3 = [segs * 0.035, segs * 0.18, 0];
      const leaf = lin('#3f9a3a');
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        const tip: V3 = [top[0] + dx * 0.5, top[1] - 0.18, top[2] + dz * 0.5];
        const l: V3 = [top[0] - dz * 0.09, top[1] + 0.02, top[2] + dx * 0.09];
        const r: V3 = [top[0] + dz * 0.09, top[1] + 0.02, top[2] - dx * 0.09];
        b.tri(l, r, tip, leaf, C, [0, 0, 0]);
        b.tri(r, l, tip, lin('#357f31'), C, [0, 0, 0]);
      }
    }),
    boat: build((b) => {
      const hull = lin('#8a5a35');
      b.box(0, -0.05, 0, 0.9, 0.16, 0.34, hull, C);
      b.box(0, 0.11, 0, 0.7, 0.05, 0.28, lin('#c8a172'), C);
      b.box(0.05, 0.11, 0, 0.05, 0.75, 0.05, lin('#5b4030'), C);
      b.tri([0.1, 0.25, 0.0], [0.1, 0.85, 0.0], [0.45, 0.3, 0.0], lin('#f2efe6'), C, [0, 0, 0]);
      b.tri([0.1, 0.85, 0.0], [0.1, 0.25, 0.0], [0.45, 0.3, 0.0], lin('#e6e1d4'), C, [0, 0, 0]);
    }),
    /** Unit scaffold: scaled to footprint (x/z) and building height (y). */
    scaffold: build((b) => {
      const wood = lin('#b0834f');
      for (const [x, z] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [-0.5, 0.5],
        [0.5, 0.5],
      ] as const) b.box(x, 0, z, 0.035, 1.0, 0.035, wood, C);
      for (const y of [0.33, 0.66, 0.98]) {
        b.box(0, y, -0.5, 1.0, 0.03, 0.06, wood, C);
        b.box(0, y, 0.5, 1.0, 0.03, 0.06, wood, C);
        b.box(-0.5, y, 0, 0.06, 0.03, 1.0, wood, C);
        b.box(0.5, y, 0, 0.06, 0.03, 1.0, wood, C);
      }
      b.box(0.5, 0.0, -0.1, 0.02, 1.0, 0.5, lin('#3b78c4'), C);
    }),
    tarp: build((b) => {
      b.box(0, 0, 0, 1, 0.04, 1, lin('#3b78c4'), C);
      b.box(0.3, 0.04, 0.2, 0.2, 0.06, 0.3, lin('#2f63a6'), C);
    }),
    rubble: build((b) => {
      const s = lin('#8a7f72');
      b.box(-0.2, 0, -0.1, 0.22, 0.12, 0.18, s, C);
      b.box(0.1, 0, 0.15, 0.18, 0.1, 0.2, lin('#776c60'), C);
      b.box(0.25, 0, -0.18, 0.14, 0.07, 0.14, lin('#9a8f82'), C);
      b.box(-0.05, 0.1, 0.0, 0.14, 0.08, 0.12, lin('#6b6157'), C);
      b.box(0.02, 0, -0.3, 0.12, 0.05, 0.1, lin('#5d4a3a'), C);
    }),
    sign: build((b) => {
      b.box(0, 0, 0, 0.05, 0.45, 0.05, lin('#5b4030'), C);
      b.box(0, 0.34, 0.03, 0.34, 0.22, 0.03, lin('#f5c542'), C);
      b.box(0, 0.38, 0.05, 0.05, 0.11, 0.01, lin('#222222'), C);
      b.box(0, 0.35, 0.05, 0.05, 0.03, 0.01, lin('#222222'), C);
    }),
    weeds: build((b) => {
      const g1 = lin('#6c8f2a');
      const g2 = lin('#8aa233');
      b.cylinder(-0.12, 0, 0.05, 0.07, 0.2, 5, g1, C, 'none', 0);
      b.cylinder(0.05, 0, -0.08, 0.06, 0.16, 5, g2, C, 'none', 0);
      b.cylinder(0.14, 0, 0.1, 0.05, 0.22, 5, g1, C, 'none', 0);
      b.box(-0.02, 0, 0.16, 0.08, 0.03, 0.06, lin('#d9d4c4'), C);
    }),
    shack: build((b) => {
      b.box(0, 0, 0, 0.5, 0.34, 0.42, lin('#a07a4e'), C);
      b.gable(0, 0.34, 0, 0.58, 0.5, 0.22, lin('#7d5a36'), C);
      b.box(0, 0, 0.21 + 0.005, 0.12, 0.2, 0.01, lin('#3a2a1c'), C);
    }),
    shield: build((b) => {
      b.box(0, 0, 0, 0.04, 0.34, 0.04, lin('#5b4030'), C);
      const blue = lin('#2e6fd1');
      const gold = lin('#f2c230');
      b.quad([-0.13, 0.32, 0.03], [0.13, 0.32, 0.03], [0.13, 0.5, 0.03], [-0.13, 0.5, 0.03], blue, C, [0, 0, 0, 0]);
      b.tri([-0.13, 0.32, 0.03], [0.0, 0.2, 0.03], [0.13, 0.32, 0.03], blue, C, [0, 0, 0]);
      b.box(0, 0.26, 0.04, 0.04, 0.2, 0.01, gold, C);
      b.box(0, 0.4, 0.04, 0.16, 0.04, 0.01, gold, C);
    }),
    banner: build((b) => {
      b.box(0, 0, 0, 0.035, 0.9, 0.035, SHADE(0.25), C);
      b.box(0.15, 0.62, 0, 0.28, 0.2, 0.015, white, C);
    }),
    pennant: build((b) => {
      b.box(0, 0, 0, 0.03, 1.15, 0.03, lin('#3a3a3a'), C);
      b.tri([0.015, 1.12, 0], [0.015, 0.96, 0], [0.3, 1.04, 0], lin('#e53935'), C, [0, 0, 0]);
      b.tri([0.015, 0.96, 0], [0.015, 1.12, 0], [0.3, 1.04, 0], lin('#c62828'), C, [0, 0, 0]);
    }),
    craneMast: build((b) => {
      const y = lin('#f2b632');
      b.box(0, 0, 0, 0.36, 0.1, 0.36, lin('#6f7780'), C);
      b.box(0, 0.1, 0, 0.14, 2.3, 0.14, y, C);
      for (let i = 0; i < 6; i++) b.box(0, 0.3 + i * 0.36, 0, 0.18, 0.03, 0.18, lin('#d99a1e'), C);
      b.box(0, 2.4, 0, 0.26, 0.2, 0.26, lin('#3b3f45'), C);
    }),
    craneJib: build((b) => {
      const y = lin('#f2b632');
      b.box(0.7, 2.62, 0, 1.9, 0.1, 0.12, y, C);
      b.box(-0.45, 2.55, 0, 0.36, 0.22, 0.24, lin('#6f7780'), C);
      b.box(1.35, 1.9, 0, 0.015, 0.7, 0.015, lin('#333333'), C);
      b.box(1.35, 1.82, 0, 0.1, 0.1, 0.1, lin('#c0392b'), C);
    }),
    prMarker: build((b) => {
      const g = white;
      b.pyramid(0, 0, 0, 0.3, 0.3, -0.22, g, C, 'none');
      b.pyramid(0, 0, 0, 0.3, 0.3, 0.22, g, C, 'none');
      b.box(0, 0.26, 0, 0.06, 0.16, 0.06, g, C);
      b.pyramid(0, 0.42, 0, 0.18, 0.18, 0.14, g, C, 'none');
    }),
    builder: build((b) => {
      b.box(0, 0, 0, 0.12, 0.16, 0.1, lin('#3b5bbf'), C);
      b.box(0, 0.16, 0, 0.16, 0.16, 0.12, lin('#f28c28'), C);
      b.box(0, 0.32, 0, 0.11, 0.11, 0.11, lin('#f1c27d'), C);
      b.box(0, 0.42, 0, 0.15, 0.05, 0.15, lin('#f5d020'), C);
      b.box(0.12, 0.2, 0.06, 0.03, 0.18, 0.03, lin('#6b4a2b'), C);
      b.box(0.12, 0.36, 0.06, 0.08, 0.05, 0.05, lin('#8a9099'), C);
    }),
  };
}

export type PropGeometries = ReturnType<typeof propGeometries>;
