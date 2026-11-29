import { beforeAll, describe, expect, it } from 'vitest';
import { validateCityModel } from '../src/contract';
import { prepareCity } from '../src/engine/data/prepare';
import { FLAG_DELETED, Tile, type CityData } from '../src/engine/data/types';
import { generateMockCity } from '../src/mock/generator';
import { skylinePack, type PackItem } from '../src/engine/layout/pack';

function prepare(preset: 'small' | 'medium', seed: number): CityData {
  const v = validateCityModel(generateMockCity({ preset, seed }));
  return prepareCity(v.model!, v.warnings);
}

describe('skyline packer', () => {
  it('places items without overlap inside the bin width', () => {
    const items: PackItem[] = Array.from({ length: 200 }, (_, i) => ({ w: 1 + (i % 5), h: 1 + ((i * 7) % 4) }));
    items.sort((a, b) => b.h - a.h);
    const r = skylinePack(items, 20);
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      expect(a.x! + a.w).toBeLessThanOrEqual(20);
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j];
        const overlap = a.x! < b.x! + b.w && a.x! + a.w > b.x! && a.y! < b.y! + b.h && a.y! + a.h > b.y!;
        expect(overlap).toBe(false);
      }
    }
    expect(r.height).toBeGreaterThan(0);
  });
});

describe.each([
  ['small', 3],
  ['medium', 7],
] as const)('village layout (%s)', (preset, seed) => {
  let data: CityData;
  beforeAll(() => {
    data = prepare(preset, seed);
  });

  it('places every building (including demolished ones) on its own footprint', () => {
    const { files, layout } = data;
    const W = layout.width;
    for (let b = 0; b < files.count; b++) {
      expect(files.x[b], files.paths[b]).toBeGreaterThanOrEqual(0);
      expect(files.x[b] + files.size[b]).toBeLessThanOrEqual(W);
      expect(files.y[b] + files.size[b]).toBeLessThanOrEqual(layout.height);
      for (let y = files.y[b]; y < files.y[b] + files.size[b]; y++) {
        for (let x = files.x[b]; x < files.x[b] + files.size[b]; x++) {
          expect(layout.tileBuilding[y * W + x]).toBe(b + 1);
        }
      }
    }
    expect([...files.flags].some((f) => f & FLAG_DELETED)).toBe(true);
  });

  it('keeps buildings inside their walled district and districts apart', () => {
    const { files, districts } = data;
    for (let b = 0; b < files.count; b++) {
      const d = files.district[b];
      if (d < 0) continue;
      const r = districts[d];
      expect(files.x[b]).toBeGreaterThan(r.x);
      expect(files.y[b]).toBeGreaterThan(r.y);
      expect(files.x[b] + files.size[b]).toBeLessThan(r.x + r.w);
      expect(files.y[b] + files.size[b]).toBeLessThan(r.y + r.h);
    }
    for (let i = 0; i < districts.length; i++) {
      for (let j = i + 1; j < districts.length; j++) {
        const a = districts[i];
        const b = districts[j];
        const gap = 3;
        const overlap = a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
        expect(overlap, `${a.name} vs ${b.name}`).toBe(false);
      }
    }
  });

  it('connects every district to the Town Hall plaza by road', () => {
    const L = data.layout;
    const W = L.width;
    const seen = new Uint8Array(W * L.height);
    const queue: number[] = [];
    for (let y = L.plaza.y; y < L.plaza.y + L.plaza.h; y++) for (let x = L.plaza.x; x < L.plaza.x + L.plaza.w; x++) queue.push(y * W + x);
    for (const t of queue) seen[t] = 1;
    const road = (t: number) => L.tiles[t] === Tile.Road || L.tiles[t] === Tile.Plaza;
    while (queue.length) {
      const t = queue.pop()!;
      for (const u of [t - 1, t + 1, t - W, t + W]) {
        if (u >= 0 && u < seen.length && !seen[u] && road(u)) {
          seen[u] = 1;
          queue.push(u);
        }
      }
    }
    for (const d of data.districts) {
      let reached = false;
      for (let x = d.x - 1; x <= d.x + d.w && !reached; x++) {
        if (seen[(d.y - 1) * W + x] || seen[(d.y + d.h) * W + x]) reached = true;
      }
      for (let y = d.y; y < d.y + d.h && !reached; y++) {
        if (seen[y * W + d.x - 1] || seen[y * W + d.x + d.w]) reached = true;
      }
      expect(reached, d.name).toBe(true);
    }
  });

  it('routes dependency flows along roads', () => {
    const L = data.layout;
    expect(L.flows.length).toBeGreaterThan(0);
    const routed = L.flowPaths.filter((p) => p.length > 0);
    expect(routed.length).toBeGreaterThan(0);
    for (const p of routed) for (const t of p) expect([Tile.Road, Tile.Plaza]).toContain(L.tiles[t]);
  });

  it('is deterministic', () => {
    const again = prepare(preset, seed);
    expect(Array.from(again.files.x)).toEqual(Array.from(data.files.x));
    expect(Array.from(again.files.y)).toEqual(Array.from(data.files.y));
    expect(again.layout.width).toBe(data.layout.width);
  });
});

describe('district promotion', () => {
  it('splits a folder that dominates a monorepo into one district per package', () => {
    const data = prepare('medium', 7);
    const names = data.districts.map((d) => d.name);
    expect(names.some((n) => n.startsWith('packages/'))).toBe(true);
    expect(names).not.toContain('packages');
  });
});
