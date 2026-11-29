import type { Ray } from 'three';

export interface PickResult {
  building: number;
  district: number;
  x: number;
  z: number;
}

/**
 * Grid DDA picking: march the ray's ground projection tile by tile from where it enters the tallest building
 * height down to the ground; the first tile whose building is taller than the ray at that point is the hit.
 * O(tiles crossed) instead of raycasting tens of thousands of instances.
 */
export function pickGrid(
  ray: Ray,
  width: number,
  height: number,
  tileBuilding: Int32Array,
  tileDistrict: Int32Array,
  heightOf: (b: number) => number,
  maxHeight = 8,
): PickResult {
  const o = ray.origin;
  const d = ray.direction;
  const none = { building: -1, district: -1, x: -1, z: -1 };
  if (d.y >= -1e-6) return none;
  const tTop = (maxHeight - o.y) / d.y;
  const tGround = -o.y / d.y;
  let x = o.x + d.x * tTop;
  let z = o.z + d.z * tTop;
  const ex = o.x + d.x * tGround;
  const ez = o.z + d.z * tGround;
  const dx = ex - x;
  const dz = ez - z;
  const len = Math.hypot(dx, dz);
  let tx = Math.floor(x);
  let tz = Math.floor(z);
  const endX = Math.floor(ex);
  const endZ = Math.floor(ez);
  const stepX = dx > 0 ? 1 : -1;
  const stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? tx + 1 - x : x - tx) * tDeltaX : Infinity;
  let tMaxZ = dz !== 0 ? (dz > 0 ? tz + 1 - z : z - tz) * tDeltaZ : Infinity;
  const yAt = (s: number) => maxHeight * (1 - s);
  const steps = Math.ceil(len) * 2 + 4;
  for (let i = 0; i < steps; i++) {
    const exitS = Math.min(tMaxX, tMaxZ, 1);
    if (tx >= 0 && tz >= 0 && tx < width && tz < height) {
      const b = tileBuilding[tz * width + tx] - 1;
      if (b >= 0 && yAt(exitS) <= heightOf(b)) {
        return { building: b, district: tileDistrict[tz * width + tx], x: tx, z: tz };
      }
    }
    if (tx === endX && tz === endZ) break;
    if (tMaxX < tMaxZ) {
      tMaxX += tDeltaX;
      tx += stepX;
    } else {
      tMaxZ += tDeltaZ;
      tz += stepZ;
    }
  }
  x = Math.floor(ex);
  z = Math.floor(ez);
  if (x >= 0 && z >= 0 && x < width && z < height) {
    const t = z * width + x;
    return { building: -1, district: tileDistrict[t], x, z };
  }
  return none;
}
