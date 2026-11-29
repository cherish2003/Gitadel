import { beforeAll, describe, expect, it } from 'vitest';
import { ParserPool } from '../src/analyzer';
import { shapeLevel, stationTargets, type LevelShape } from '../src/defend/analyze';
import { argsOf, combinations, currentOutput, evaluate, instrument, passes, runCase, solve, testFile } from '../src/defend/engine';
import { LEVELS, levelById } from '../src/defend/levels';
import type { Train } from '../src/defend/types';

let pool: ParserPool;
const shapes = new Map<string, LevelShape>();
beforeAll(async () => {
  pool = await ParserPool.create({ grammar: (id) => `node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter-${id}.wasm` }, ['javascript']);
  for (const l of LEVELS) shapes.set(l.id, shapeLevel(l, pool));
});

const shape = (id: string) => shapes.get(id)!;

describe('defend levels', () => {
  it('are well-formed: instrumentation changes no behaviour, every goblin compiles and differs from the code', () => {
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(LEVELS.length);
    for (const level of LEVELS) {
      const c = shape(level.id).compiled;
      const raw = instrument(level.source, []);
      const span = { first: c.first, last: c.last, lines: c.lines };
      for (const cards of combinations(level)) {
        const args = argsOf(level, cards);
        const a = runCase(raw, level.fn, args, span);
        const b = runCase(c.reference, level.fn, args, span);
        expect(b.error === undefined ? b.value : 'throws', `${level.id} ${JSON.stringify(args)}`).toEqual(a.error === undefined ? a.value : 'throws');
      }
      for (const m of c.mutants) expect(m.code, `${level.id}/${m.mutant.id}`).not.toBe(c.reference);
      expect(shape(level.id).symbol.cfg!.nodes.length).toBeGreaterThan(3);
    }
  });

  it('can be won with three stars: every goblin is catchable with the cards on offer, within the train budget', () => {
    for (const level of LEVELS) {
      const s = shape(level.id);
      const { trains, uncatchable } = solve(s.compiled, stationTargets(s).map((t) => t.line));
      expect(uncatchable, `${level.id}: goblins no card combination can catch`).toEqual([]);
      expect(trains.length, `${level.id}: trains needed`).toBeLessThanOrEqual(level.budget);
      const ev = evaluate(s.compiled, trains);
      expect(ev.goblins.every((g) => g.caughtBy.length > 0), level.id).toBe(true);
      expect(ev.falseAlarms).toBe(0);
      for (const t of stationTargets(s)) expect(ev.hits[t.line - 1], `${level.id}: station ${t.node} never lit`).toBeGreaterThan(0);
      if (level.bug) expect(ev.bugFound, `${level.id}: the real bug can be caught`).toBe(true);
    }
  });
});

describe('defend engine', () => {
  const t = (cards: number[], check: Train['check']): Train => ({ args: argsOf(levelById('shipping')!, cards), cards, check });

  it('grades trains: goblins caught, false alarms, the stars inputs', () => {
    const c = shape('shipping').compiled;
    // €50 to NL → 0, €12.50 to NL → 4.95, €12.50 to the US → 9.95
    const good = [t([2, 0], { kind: 'returns', value: 0 }), t([0, 0], { kind: 'returns', value: 4.95 }), t([0, 2], { kind: 'returns', value: 9.95 })];
    const ev = evaluate(c, good);
    expect(ev.falseAlarms).toBe(0);
    expect(ev.goblins.filter((g) => !g.caughtBy.length).map((g) => g.mutant.id)).toEqual([]);
    expect(ev.trains[0].caught.sort()).toEqual(['g1', 'g2', 'g3']);
    // a wrong expectation is a false alarm and catches nothing
    const bad = evaluate(c, [t([2, 0], { kind: 'returns', value: 4.95 })]);
    expect(bad.falseAlarms).toBe(1);
    expect(bad.trains[0].caught).toEqual([]);
    // without a train on the limit the boundary goblin escapes, though its line ran
    const loose = evaluate(c, [t([3, 0], { kind: 'returns', value: 0 })]);
    const g1 = loose.goblins.find((g) => g.mutant.id === 'g1')!;
    expect(g1.caughtBy).toEqual([]);
    expect(g1.reached).toBe(true);
  });

  it('tells a spec-based test (catches the real bug) from a snapshot (approves it)', () => {
    const s = shape('refund');
    const level = s.compiled.level;
    const day14 = [0, 2, 0];
    const args = argsOf(level, day14);
    const snapshot = currentOutput(s.compiled, args);
    expect(snapshot).toEqual({ kind: 'returns', value: 10 });
    const fromSpec = evaluate(s.compiled, [{ args, cards: day14, check: { kind: 'returns', value: 20 } }]);
    expect(fromSpec.bugFound).toBe(true);
    expect(fromSpec.trains[0].passesShipped).toBe(false);
    const copied = evaluate(s.compiled, [{ args, cards: day14, check: snapshot, snapshot: true }]);
    expect(copied.bugFound).toBe(false);
    expect(copied.falseAlarms).toBe(1);
  });

  it('stops endless loops and writes a real test file', () => {
    const code = instrument('function spin(n) {\n  while (n > 0) {\n    n += 1;\n  }\n  return n;\n}', [2, 3, 5]);
    const r = runCase(code, 'spin', [1], { first: 1, last: 6, lines: 6 });
    expect(r.timeout).toBe(true);
    expect(passes({ kind: 'throws' }, r)).toBe(false);
    const file = testFile(levelById('shipping')!, [t([2, 0], { kind: 'returns', value: 0 }), t([0, 1], { kind: 'throws' })]);
    expect(file).toContain("it('€50.00 cart, to the Netherlands', () => {");
    expect(file).toContain('expect(shippingFee(50, "NL")).toBe(0);');
    expect(file).toContain('expect(() => shippingFee(12.5, "BE")).toThrow();');
  });
});
