import { Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { pickGrid } from '../src/engine/render/picking';
import { classifyRole } from '../src/shared/file-role';
import { archetypeFor, bandFor, floorsFor, footprintFor, levelFor, tierFor } from '../src/engine/mapping/visual';
import { sampleRamp, DEBT_RAMP } from '../src/engine/mapping/lenses';
import { fuzzyScore } from '../src/ui/fuzzy';

describe('visual language', () => {
  it('maps debt scores onto five condition tiers', () => {
    expect([0, 19.9, 20, 39, 40, 59, 60, 79, 80, 100].map(tierFor)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('levels grow with maturity and map to material bands', () => {
    const young = levelFor(1, 2, 0.2);
    const mature = levelFor(60, 900, 0.9);
    expect(young).toBeLessThan(mature);
    expect(young).toBeGreaterThanOrEqual(1);
    expect(mature).toBeLessThanOrEqual(10);
    expect([1, 2, 3, 6, 9, 10].map(bandFor)).toEqual([0, 0, 1, 2, 4, 4]);
  });

  it('sizes buildings by lines of code and picks archetypes by role', () => {
    expect(footprintFor('source', 80)).toBe(2);
    expect(footprintFor('source', 300)).toBe(3);
    expect(footprintFor('source', 5000)).toBe(4);
    expect(archetypeFor('source', 4)).toBe('hall');
    expect(archetypeFor('test', 2)).toBe('tower');
    expect(archetypeFor('docs', 2)).toBe('library');
    expect(floorsFor(10, 0)).toBe(1);
    expect(floorsFor(4000, 900)).toBeGreaterThan(floorsFor(200, 10));
  });

  it('classifies file roles from paths', () => {
    expect(classifyRole('src/components/Button.test.tsx')).toBe('test');
    expect(classifyRole('services/api/internal/user_test.go')).toBe('test');
    expect(classifyRole('package.json')).toBe('manifest');
    expect(classifyRole('.github/workflows/ci.yml')).toBe('build');
    expect(classifyRole('docs/adr/001-cache.md')).toBe('docs');
    expect(classifyRole('public/logo.svg')).toBe('asset');
    expect(classifyRole('vendor/lodash/lodash.js')).toBe('vendored');
    expect(classifyRole('gen/go/user/user.pb.go')).toBe('generated');
    expect(classifyRole('tsconfig.json')).toBe('config');
    expect(classifyRole('src/main.tsx')).toBe('entry');
    expect(classifyRole('src/utils/formatDate.ts')).toBe('source');
  });

  it('samples colour ramps', () => {
    const [r0, g0] = sampleRamp(DEBT_RAMP, 0);
    const [r1, g1] = sampleRamp(DEBT_RAMP, 0.8);
    expect(g0).toBeGreaterThan(r0);
    expect(r1).toBeGreaterThan(g1);
  });
});

describe('grid picking', () => {
  // 20×20 grid with a tall building (id 0) on tiles (8..9, 8..9) and a short one (id 1) right in front of it.
  const W = 20;
  const tileBuilding = new Int32Array(W * W);
  const tileDistrict = new Int32Array(W * W).fill(3);
  for (const [x, y] of [
    [8, 8],
    [9, 8],
    [8, 9],
    [9, 9],
  ]) tileBuilding[y * W + x] = 1;
  tileBuilding[11 * W + 11] = 2;
  const heights = [6, 0.5];
  const rayTo = (x: number, z: number) => {
    const dir = new Vector3(-1, -1.15, -1).normalize();
    const origin = new Vector3(x, 0, z).addScaledVector(dir, -100);
    return new Ray(origin, dir);
  };

  it('hits the building whose footprint the ray reaches first', () => {
    expect(pickGrid(rayTo(9, 9), W, W, tileBuilding, tileDistrict, (b) => heights[b]).building).toBe(0);
    // aimed at the ground just behind the tall building: its roof is in the way
    expect(pickGrid(rayTo(7.5, 7.5), W, W, tileBuilding, tileDistrict, (b) => heights[b]).building).toBe(0);
    expect(pickGrid(rayTo(11.5, 11.5), W, W, tileBuilding, tileDistrict, (b) => heights[b]).building).toBe(1);
  });

  it('falls back to the ground tile and its district', () => {
    const hit = pickGrid(rayTo(2.5, 15.5), W, W, tileBuilding, tileDistrict, (b) => heights[b]);
    expect(hit.building).toBe(-1);
    expect(hit.district).toBe(3);
    expect([hit.x, hit.z]).toEqual([2, 15]);
  });
});

describe('fuzzy search', () => {
  it('matches subsequences and ranks file-name matches higher', () => {
    expect(fuzzyScore('bill', 'services/billing/main.go')).toBeGreaterThan(0);
    expect(fuzzyScore('xyz', 'services/billing/main.go')).toBe(-1);
    expect(fuzzyScore('invoice', 'src/billing/invoice.ts')).toBeGreaterThan(fuzzyScore('invoice', 'src/invoice/billing.ts'));
  });
});
