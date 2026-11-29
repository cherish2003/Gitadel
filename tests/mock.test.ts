import { describe, expect, it } from 'vitest';
import { generateMockCity } from '../src/mock/generator';

describe('mock generator', () => {
  it('is deterministic for a seed and varies across seeds', () => {
    const a = JSON.stringify(generateMockCity({ preset: 'small', seed: 11 }));
    const b = JSON.stringify(generateMockCity({ preset: 'small', seed: 11 }));
    const c = JSON.stringify(generateMockCity({ preset: 'small', seed: 12 }));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('keeps HEAD metrics, history and keyframes consistent', () => {
    const m = generateMockCity({ preset: 'small', seed: 5 });
    const h = m.history!;
    const commitTimes = h.commits.map((c) => Date.parse(c.time));
    for (let i = 1; i < commitTimes.length; i++) expect(commitTimes[i]).toBeGreaterThanOrEqual(commitTimes[i - 1]);
    const last = h.keyframes[h.keyframes.length - 1];
    expect(last.commitIndex).toBe(h.commits.length - 1);
    const byId = new Map(last.files.map((s) => [s.id, s]));
    for (const f of m.files) {
      const s = byId.get(f.id)!;
      expect(s, f.id).toBeDefined();
      expect(s.loc).toBe(f.loc);
      expect(s.debt).toBe(f.debt.score);
      expect(s.commitCount).toBe(f.commitCount);
      expect(Date.parse(f.createdAt)).toBeLessThanOrEqual(Date.parse(f.lastModifiedAt));
    }
    // deleted files are only known from history and carry their path
    const ghosts = h.deltas.flatMap((d) => d.changes).filter((c) => c.op === 'add' && c.id.startsWith('g'));
    expect(ghosts.length).toBeGreaterThan(0);
    expect(ghosts.every((g) => typeof g.path === 'string')).toBe(true);
  });

  it('produces a realistic debt distribution for the medium preset', () => {
    const m = generateMockCity({ preset: 'medium', seed: 7, history: false });
    const debts = m.files.map((f) => f.debt.score).sort((a, b) => a - b);
    const median = debts[Math.floor(debts.length / 2)];
    const critical = debts.filter((d) => d >= 80).length / debts.length;
    expect(m.files.length).toBeGreaterThan(8000);
    expect(median).toBeGreaterThan(15);
    expect(median).toBeLessThan(45);
    expect(critical).toBeGreaterThan(0.005);
    expect(critical).toBeLessThan(0.08);
  });
});
