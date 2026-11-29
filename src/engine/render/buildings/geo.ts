import { BufferAttribute, BufferGeometry, Color } from 'three';

/** Semantic material slots. The building shader colours each slot from the level band palette. */
export const PART = {
  Wall: 0,
  Roof: 1,
  Trim: 2,
  /** Only visible from level 7 upward (gold spires, flags, domes). */
  Ornament: 3,
  Window: 4,
  Base: 5,
  /** Uses the vertex colour as-is (metal, water, cloth, wood details). */
  Custom: 6,
  /** Doors: dark like windows but never replaced by data-driven facade windows. */
  Door: 7,
} as const;

/** How a primitive reacts to extra storeys. */
export type Stretch = 'none' | 'top' | 'all';

type V3 = [number, number, number];

const tmp = new Color();
/** Converts a CSS colour to linear RGB (three's working colour space). */
export function lin(hex: string | number): V3 {
  tmp.set(hex);
  return [tmp.r, tmp.g, tmp.b];
}
export const SHADE = (k: number): V3 => [k, k, k];
const END_SHADE: V3 = [0.92, 0.92, 0.92];

/**
 * Tiny flat-shaded mesh builder for procedural low-poly buildings.
 * Per vertex: position, normal, colour, part (material slot), stretch (1 = moves up with extra storeys) and
 * facade coordinates (u across the wall face, t up the wall, face width, face height; negative height = the face
 * grows with extra storeys). Facade coordinates are only set on main walls built while `facade` is true; the
 * shader draws one window band per function there.
 */
export class GeoBuilder {
  /** While true, side faces of Wall boxes / cylinders are tagged as data facades. */
  facade = false;
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private part: number[] = [];
  private str: number[] = [];
  private fac: number[] = [];

  tri(a: V3, b: V3, c: V3, color: V3, part: number, stretch: [number, number, number], fuv?: [number, number][], fwh?: [number, number]) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const vs = [a, b, c];
    for (let i = 0; i < 3; i++) {
      this.pos.push(vs[i][0], vs[i][1], vs[i][2]);
      this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]);
      this.part.push(part);
      this.str.push(stretch[i]);
      if (fuv && fwh) this.fac.push(fuv[i][0], fuv[i][1], fwh[0], fwh[1]);
      else this.fac.push(0, 0, 0, 0);
    }
  }

  /** Quad a-b-c-d counter-clockwise when seen from outside. `facade` = [face width, signed face height]. */
  quad(a: V3, b: V3, c: V3, d: V3, color: V3, part: number, s: [number, number, number, number], facade?: [number, number]) {
    if (facade) {
      this.tri(a, b, c, color, part, [s[0], s[1], s[2]], [[0, 0], [1, 0], [1, 1]], facade);
      this.tri(a, c, d, color, part, [s[0], s[2], s[3]], [[0, 0], [1, 1], [0, 1]], facade);
      return;
    }
    this.tri(a, b, c, color, part, [s[0], s[1], s[2]]);
    this.tri(a, c, d, color, part, [s[0], s[2], s[3]]);
  }

  /** Axis-aligned box from (cx, y0, cz) with size w × h × d. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, color: V3, part: number, stretch: Stretch = 'none', faces = 0b111111) {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const y1 = y0 + h;
    const lo = stretch === 'all' ? 1 : 0;
    const hi = stretch === 'none' ? 0 : 1;
    const L: [number, number, number, number] = [lo, lo, hi, hi];
    const fac = this.facade && part === PART.Wall;
    const fh = stretch === 'top' ? -h : h;
    const fw = fac ? ([w, fh] as [number, number]) : undefined;
    const fd = fac ? ([d, fh] as [number, number]) : undefined;
    if (faces & 1) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, part, [hi, hi, hi, hi]); // top
    if (faces & 2) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, part, L, fw); // front +z
    if (faces & 4) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, part, L, fw); // back -z
    if (faces & 8) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, part, L, fd); // right +x
    if (faces & 16) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, part, L, fd); // left -x
    if (faces & 32) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, part, [lo, lo, lo, lo]); // bottom
  }

  /** Gable roof over a w × d rectangle at height y0, ridge along x (or z when alongZ). */
  gable(cx: number, y0: number, cz: number, w: number, d: number, h: number, color: V3, part: number, alongZ = false, stretch: Stretch = 'all') {
    const s = stretch === 'none' ? 0 : 1;
    const S: [number, number, number, number] = [s, s, s, s];
    const S3: [number, number, number] = [s, s, s];
    if (!alongZ) {
      const x0 = cx - w / 2;
      const x1 = cx + w / 2;
      const z0 = cz - d / 2;
      const z1 = cz + d / 2;
      const yr = y0 + h;
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, yr, cz], [x0, yr, cz], color, part, S);
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, yr, cz], [x1, yr, cz], color, part, S);
      this.tri([x0, y0, z0], [x0, y0, z1], [x0, yr, cz], END_SHADE, PART.Wall, S3);
      this.tri([x1, y0, z1], [x1, y0, z0], [x1, yr, cz], END_SHADE, PART.Wall, S3);
    } else {
      const x0 = cx - w / 2;
      const x1 = cx + w / 2;
      const z0 = cz - d / 2;
      const z1 = cz + d / 2;
      const yr = y0 + h;
      this.quad([x1, y0, z1], [x1, y0, z0], [cx, yr, z0], [cx, yr, z1], color, part, S);
      this.quad([x0, y0, z0], [x0, y0, z1], [cx, yr, z1], [cx, yr, z0], color, part, S);
      this.tri([x0, y0, z1], [x1, y0, z1], [cx, yr, z1], END_SHADE, PART.Wall, S3);
      this.tri([x1, y0, z0], [x0, y0, z0], [cx, yr, z0], END_SHADE, PART.Wall, S3);
    }
  }

  pyramid(cx: number, y0: number, cz: number, w: number, d: number, h: number, color: V3, part: number, stretch: Stretch = 'all') {
    const s = stretch === 'none' ? 0 : 1;
    const S3: [number, number, number] = [s, s, s];
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const apex: V3 = [cx, y0 + h, cz];
    this.tri([x0, y0, z1], [x1, y0, z1], apex, color, part, S3);
    this.tri([x1, y0, z1], [x1, y0, z0], apex, color, part, S3);
    this.tri([x1, y0, z0], [x0, y0, z0], apex, color, part, S3);
    this.tri([x0, y0, z0], [x0, y0, z1], apex, color, part, S3);
  }

  /** Prism / cylinder with `sides` faces. rTop = 0 makes a cone. */
  cylinder(cx: number, y0: number, cz: number, r: number, h: number, sides: number, color: V3, part: number, stretch: Stretch = 'none', rTop = r, caps = true) {
    const lo = stretch === 'all' ? 1 : 0;
    const hi = stretch === 'none' ? 0 : 1;
    const y1 = y0 + h;
    const fac: [number, number] | undefined =
      this.facade && part === PART.Wall && rTop > 0 ? [2 * r * Math.sin(Math.PI / sides), stretch === 'top' ? -h : h] : undefined;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2 + Math.PI / sides;
      const a1 = ((i + 1) / sides) * Math.PI * 2 + Math.PI / sides;
      const p0: V3 = [cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r];
      const p1: V3 = [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r];
      const q0: V3 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
      const q1: V3 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
      if (rTop > 0) this.quad(p1, p0, q0, q1, color, part, [lo, lo, hi, hi], fac);
      else this.tri(p1, p0, [cx, y1, cz], color, part, [lo, lo, hi]);
      if (caps && rTop > 0) this.tri([cx, y1, cz], q1, q0, color, part, [hi, hi, hi]);
    }
  }

  /** Square crenellated parapet ring of merlons around a w × d top at height y0. */
  crenellations(cx: number, y0: number, cz: number, w: number, d: number, size: number, color: V3, part: number, stretch: Stretch = 'all') {
    const nx = Math.max(2, Math.round(w / (size * 2)));
    const nz = Math.max(2, Math.round(d / (size * 2)));
    for (let i = 0; i < nx; i++) {
      const x = cx - w / 2 + size / 2 + (i * (w - size)) / (nx - 1);
      this.box(x, y0, cz - d / 2 + size / 2, size, size, size, color, part, stretch);
      this.box(x, y0, cz + d / 2 - size / 2, size, size, size, color, part, stretch);
    }
    for (let i = 1; i < nz - 1; i++) {
      const z = cz - d / 2 + size / 2 + (i * (d - size)) / (nz - 1);
      this.box(cx - w / 2 + size / 2, y0, z, size, size, size, color, part, stretch);
      this.box(cx + w / 2 - size / 2, y0, z, size, size, size, color, part, stretch);
    }
  }

  /** Flag on a pole. */
  flag(x: number, y0: number, z: number, poleH: number, flagColor: V3, flagPart: number = PART.Custom, stretch: Stretch = 'all') {
    this.box(x, y0, z, 0.04, poleH, 0.04, lin('#5b4030'), PART.Custom, stretch);
    this.box(x + 0.14, y0 + poleH - 0.2, z, 0.26, 0.16, 0.015, flagColor, flagPart, stretch);
  }

  get vertexCount() {
    return this.pos.length / 3;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aPart', new BufferAttribute(new Float32Array(this.part), 1));
    g.setAttribute('aStretch', new BufferAttribute(new Float32Array(this.str), 1));
    g.setAttribute('aFacade', new BufferAttribute(new Float32Array(this.fac), 4));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}
