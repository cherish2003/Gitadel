import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CityModelSchema, validateCityModel, type CityModel } from '../src/contract';
import { generateMockCity } from '../src/mock/generator';

const base = () => generateMockCity({ preset: 'small', seed: 3, files: 120 });

describe('CityModel contract', () => {
  it('accepts a generated model', () => {
    const r = validateCityModel(base());
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.model!.files.length).toBeGreaterThan(50);
  });

  it('rejects unsupported schema versions and malformed metrics', () => {
    const m = base() as unknown as Record<string, unknown>;
    m.schemaVersion = '2.0';
    (m.files as { loc: number }[])[0].loc = -5;
    const r = validateCityModel(m);
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.startsWith('schemaVersion'))).toBe(true);
    expect(r.errors.some((e) => e.includes('loc'))).toBe(true);
  });

  it('drops dangling references with warnings instead of failing', () => {
    const m: CityModel = base();
    m.edges.push({ from: m.files[0].id, to: 'does-not-exist', kind: 'import', weight: 1 });
    m.files[0].authors.push({ contributorId: 'ghost', share: 0.1 });
    const r = validateCityModel(m);
    expect(r.ok).toBe(true);
    expect(r.warnings.join('\n')).toMatch(/edges/);
    expect(r.warnings.join('\n')).toMatch(/unknown contributors/);
    expect(r.model!.edges.every((e) => e.to !== 'does-not-exist')).toBe(true);
  });

  it('applies defaults for optional backend fields', () => {
    const m = base() as unknown as { edges?: unknown; files: Record<string, unknown>[] };
    delete m.edges;
    delete m.files[0].churn30;
    const r = validateCityModel(m);
    expect(r.ok).toBe(true);
    expect(r.model!.edges).toEqual([]);
    expect(r.model!.files[0].churn30).toBe(0);
  });

  it('exports a JSON Schema for the backend', () => {
    const schema = z.toJSONSchema(CityModelSchema, { io: 'input', unrepresentable: 'any' }) as { required: string[]; properties: Record<string, unknown> };
    expect(schema.required).toEqual(expect.arrayContaining(['schemaVersion', 'repo', 'contributors', 'nodes', 'files']));
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['edges', 'history', 'activity']));
  });
});
