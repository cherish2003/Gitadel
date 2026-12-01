import { expect, test } from 'vitest';
import { generateSource, moves, newMatch, outcome, preview, resolve, unavailable, type Match, type Move } from '../src/game/tactics/rules';
import { verify } from '../src/game/tactics/verify';
const play = (s: Match, m: Move) => resolve(s, m, verify(preview(s, m), s.round));
test('two different strategies win with measured checks and budget accounting', () => {
  for (const strategy of [['cache', 'invalidate', 'isolate'], ['index', 'isolate', 'hold']] as Move[][]) {
    const s = strategy.reduce(play, newMatch());
    expect(outcome(s)).toBe('won'); expect(s.health).toBe(3); expect(s.budget).toBe(2);
    expect(s.history.every((t) => t.report.checks.every((c) => c.passed))).toBe(true);
    expect(s.history[0].report.operations).toBe(strategy[0] === 'cache' ? 20 : 40);
  }
});
test('actual generated behavior exposes scans, stale caches and tenant collisions', () => {
  const base = newMatch().design;
  expect(verify(base, 0).operations).toBe(400);
  const cache = { ...base, cache: true };
  expect(verify(cache, 1).checks.find((c) => c.name === 'Fresh prices after writes')?.passed).toBe(false);
  const index = { ...base, index: true };
  expect(verify(index, 2).checks.find((c) => c.name === 'Tenant isolation')?.passed).toBe(false);
  expect(verify({ ...cache, isolate: true, invalidate: true }, 2).passed).toBe(true);
});
test('preview is immutable and illegal moves cannot spend resources', () => {
  const s = newMatch(); const before = JSON.stringify(s);
  expect(() => preview(s, 'invalidate')).toThrow('Build a cache first');
  preview(s, 'cache'); expect(JSON.stringify(s)).toBe(before);
  const next = play(s, 'cache');
  expect(unavailable(next, 'cache')).toBe('Already installed');
  expect(() => play(next, 'index')).toThrow();
  expect(() => preview({ ...s, budget: 0 }, 'index')).toThrow('Not enough effort');
  expect(generateSource(next.design)).toContain('cache.set');
});
test('all legal sequences terminate, respect budgets and retain exact source snapshots', () => {
  let wins = 0; let losses = 0;
  function explore(s: Match) {
    if (outcome(s) !== 'playing') {
      if (outcome(s) === 'won') wins++; else losses++;
      expect(s.budget).toBeGreaterThanOrEqual(0);
      expect(unavailable(s, 'hold')).toBe('Match finished'); return;
    }
    for (const m of moves) if (!unavailable(s, m.id)) {
      const next = play(s, m.id);
      expect(next.history.at(-1)?.source).toBe(generateSource(next.design));
      expect(next.round).toBe(s.round + 1); explore(next);
    }
  }
  explore(newMatch()); expect(wins).toBeGreaterThan(1); expect(losses).toBeGreaterThan(0);
  expect(outcome(['hold', 'hold', 'hold'].reduce((s, m) => play(s, m as Move), newMatch()))).toBe('lost');
});
