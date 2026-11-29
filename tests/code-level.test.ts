import { describe, expect, it } from 'vitest';
import { validateCityModel, validateFileDetail, type CfgEdge, type CfgNode, type CityModel, type FileDetail, type FileDetailSymbol } from '../src/contract';
import { floorsOf, riskiestFloor } from '../src/interior/floors';
import { MAX_LANES, layoutTracks, stationAtLine, type TrackLayout } from '../src/interior/tracks';
import { detailStats, generateFileDetail } from '../src/mock/detail';
import { generateMockCity } from '../src/mock/generator';

const model = generateMockCity({ preset: 'small', seed: 9, history: false });
const pathOf = new Map(model.nodes.map((n) => [n.id, n.path]));

function detailFor(f: CityModel['files'][number]): FileDetail {
  return generateFileDetail({
    fileId: f.id,
    path: pathOf.get(f.id)!,
    language: f.language,
    loc: f.loc,
    coverage: f.coverage ?? null,
    lintSeverity: f.debt.breakdown.lint,
    todoSeverity: f.debt.breakdown.todos,
    createdAt: Date.parse(f.createdAt),
    modifiedAt: Date.parse(f.lastModifiedAt),
    now: Date.parse(model.repo.generatedAt),
    authors: f.authors.map((a) => a.contributorId),
    symbols: f.symbols!,
    seed: 9,
  });
}

const withSymbols = model.files.filter((f) => (f.symbols?.length ?? 0) >= 3);

describe('function-level contract (symbols)', () => {
  it('mock symbols stay inside their file and siblings never overlap', () => {
    expect(withSymbols.length).toBeGreaterThan(50);
    for (const f of withSymbols) {
      const ids = new Set(f.symbols!.map((s) => s.id));
      expect(ids.size).toBe(f.symbols!.length);
      const byParent = new Map<string, [number, number][]>();
      for (const s of f.symbols!) {
        expect(s.lines[0]).toBeGreaterThanOrEqual(1);
        expect(s.lines[1]).toBeLessThanOrEqual(f.loc);
        expect(s.lines[0]).toBeLessThanOrEqual(s.lines[1]);
        const key = s.parentId ?? '';
        if (!byParent.has(key)) byParent.set(key, []);
        byParent.get(key)!.push(s.lines);
      }
      for (const ranges of byParent.values()) {
        ranges.sort((a, b) => a[0] - b[0]);
        for (let i = 1; i < ranges.length; i++) expect(ranges[i][0]).toBeGreaterThan(ranges[i - 1][1]);
      }
    }
  });

  it('repairs bad symbol records instead of rejecting the model', () => {
    const m = generateMockCity({ preset: 'small', seed: 3, files: 120, history: false });
    const f = m.files.find((x) => (x.symbols?.length ?? 0) >= 2)!;
    f.symbols!.push({ ...f.symbols![0] }, { ...f.symbols![1], id: 'flipped', lines: [f.loc + 50, 2], parentId: 'ghost' });
    const r = validateCityModel(m);
    expect(r.ok).toBe(true);
    expect(r.warnings.join('\n')).toMatch(/symbols/);
    const fixed = r.model!.files.find((x) => x.id === f.id)!.symbols!;
    expect(new Set(fixed.map((s) => s.id)).size).toBe(fixed.length);
    const flipped = fixed.find((s) => s.id === 'flipped')!;
    expect(flipped.lines[0]).toBeLessThanOrEqual(flipped.lines[1]);
    expect(flipped.lines[1]).toBeLessThanOrEqual(f.loc);
    expect(flipped.parentId).toBeUndefined();
  });
});

describe('line-level FileDetail', () => {
  it('mock detail is valid: one entry per line, CFG nodes inside their function, exact complexity budget', () => {
    const before = detailStats.budgetMismatches;
    for (const f of withSymbols.slice(0, 60)) {
      const d = detailFor(f);
      const v = validateFileDetail(d, { fileId: f.id, symbolIds: f.symbols!.map((s) => s.id) });
      expect(v.errors).toEqual([]);
      expect(v.warnings).toEqual([]);
      expect(d.source!.length).toBe(d.lineCount);
      expect(d.coverage === undefined || d.coverage.length === d.lineCount).toBe(true);
      for (const s of d.symbols) {
        for (const n of s.cfg?.nodes ?? []) {
          expect(n.lines[0]).toBeGreaterThanOrEqual(s.lines[0]);
          expect(n.lines[1]).toBeLessThanOrEqual(s.lines[1]);
        }
      }
    }
    expect(detailStats.budgetMismatches).toBe(before);
  });

  it('validateFileDetail fits per-line arrays and drops dangling graph references', () => {
    const r = validateFileDetail({
      schemaVersion: '1.1',
      fileId: 'f1',
      lineCount: 4,
      source: ['a', 'b'],
      coverage: [1, 0, null, 2, 9, 9],
      issues: [{ line: 9, kind: 'lint', message: 'past the end' }],
      symbols: [
        {
          id: 's1',
          lines: [1, 4],
          complexity: 1,
          maxNesting: 0,
          exported: true,
          lintIssues: 0,
          todos: 0,
          cfg: {
            nodes: [
              { id: 'entry', kind: 'entry', lines: [1, 1] },
              { id: 'exit', kind: 'exit', lines: [4, 9] },
            ],
            edges: [
              { from: 'entry', to: 'exit' },
              { from: 'entry', to: 'nowhere' },
            ],
          },
          calls: [{ line: 2, symbolId: 'missing' }],
        },
      ],
    });
    expect(r.ok).toBe(true);
    const d = r.detail!;
    expect(d.source).toEqual(['a', 'b', '', '']);
    expect(d.coverage).toEqual([1, 0, null, 2]);
    expect(d.issues).toEqual([]);
    expect(d.symbols[0].cfg!.edges).toHaveLength(1);
    expect(d.symbols[0].cfg!.nodes[1].lines).toEqual([4, 4]);
    expect(d.symbols[0].calls).toEqual([]);
    expect(validateFileDetail({ ...d, fileId: 'other' }, { fileId: 'f1' }).ok).toBe(false);
  });
});

describe('interior: floors and tracks', () => {
  const f = withSymbols.slice().sort((a, b) => b.symbols!.length - a.symbols!.length)[0];
  const d = detailFor(f);

  /** Invariants every railway must keep, whatever the control flow. */
  function checkLayout(L: TrackLayout, s: Pick<FileDetailSymbol, 'lines' | 'cfg'>) {
    const nodes = s.cfg!.nodes;
    expect(L.stations.map((x) => x.node).sort()).toEqual(nodes.map((n) => n.id).sort());
    for (const st of L.stations) {
      expect(st.from).toBeGreaterThanOrEqual(L.first);
      expect(st.to).toBeLessThanOrEqual(L.last);
      expect(st.lane).toBeLessThan(MAX_LANES);
    }
    const byLane = new Map<number, typeof L.stations>();
    for (const st of L.stations) (byLane.get(st.lane) ?? byLane.set(st.lane, []).get(st.lane)!).push(st);
    for (const list of byLane.values()) {
      const sorted = list.filter((x) => x.kind !== 'exit').sort((a, b) => a.top - b.top);
      for (let i = 1; i < sorted.length; i++) expect(sorted[i].top, `stations overlap in lane ${sorted[i].lane}`).toBeGreaterThanOrEqual(sorted[i - 1].bottom - 1);
    }
    const at = new Map(L.stations.map((x) => [x.node, x]));
    for (const t of L.tracks) {
      expect(t.points[0][0]).toBe(at.get(t.from)!.lane);
      expect(t.points[t.points.length - 1][0]).toBe(at.get(t.to)!.lane);
      for (let i = 1; i < t.points.length; i++) expect(t.points[i][1]).toBeGreaterThanOrEqual(t.points[i - 1][1]);
    }
    for (const lp of L.loops) expect(lp.y1).toBeLessThan(lp.y0);
    // every edge is drawn exactly once: as a track, a jump, a loop arc or a terminal
    const edges = new Set((s.cfg!.edges as CfgEdge[]).map((e) => `${e.from}>${e.to}:${e.kind ?? 'next'}`));
    const drawn = L.tracks.length + L.jumps.length + L.loops.length + L.terminals.length;
    expect(drawn).toBe(edges.size);
  }

  it('turns every function into a floor with at most three badges and opens on the riskiest', () => {
    const { floors, wings } = floorsOf(d);
    const callable = d.symbols.filter((s) => ['function', 'method', 'constructor', 'test'].includes(s.kind ?? 'function'));
    expect(floors.map((x) => x.symbolId).sort()).toEqual(callable.map((s) => s.id).sort());
    for (let i = 1; i < floors.length; i++) expect(floors[i].lines[0]).toBeGreaterThanOrEqual(floors[i - 1].lines[0]);
    for (const fl of floors) expect(fl.badges.length).toBeLessThanOrEqual(3);
    const r = riskiestFloor(floors);
    expect(floors.every((x) => x.risk <= floors[r].risk)).toBe(true);
    for (const w of wings) for (let i = w.first; i <= w.last; i++) expect(floors[i].wing).toBe(w.symbolId);
  });

  it('lays out every mock function as a consistent railway', () => {
    let checked = 0;
    for (const file of withSymbols.slice(0, 25)) {
      const detail = detailFor(file);
      for (const s of detail.symbols) {
        if (!s.cfg) continue;
        checkLayout(layoutTracks(s, detail.coverage), s);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  const n = (id: string, kind: CfgNode['kind'], line: number): CfgNode => ({ id, kind, lines: [line, line] });
  const e = (from: string, to: string, kind: CfgEdge['kind']): CfgEdge => ({ from, to, kind });

  it('puts code inside an if or a loop on a siding, loops back with an arc and ends returns in buffer stops', () => {
    // function f(xs) { let s = 0; for (const x of xs) { if (x < 0) continue; s += x; } if (s > 10) { return 10; } return s; }
    const sym = {
      lines: [1, 11] as [number, number],
      cfg: {
        nodes: [n('n0', 'entry', 1), n('n1', 'block', 2), n('n2', 'loop', 3), n('n3', 'branch', 4), n('n4', 'block', 4), n('n5', 'block', 5), n('n6', 'branch', 7), n('n7', 'return', 8), n('n8', 'return', 10), n('exit', 'exit', 11)],
        edges: [
          e('n0', 'n1', 'next'),
          e('n1', 'n2', 'next'),
          e('n2', 'n3', 'loop'),
          e('n3', 'n4', 'true'),
          e('n4', 'n2', 'back'),
          e('n3', 'n5', 'false'),
          e('n5', 'n2', 'back'),
          e('n2', 'n6', 'false'),
          e('n6', 'n7', 'true'),
          e('n7', 'exit', 'return'),
          e('n6', 'n8', 'false'),
          e('n8', 'exit', 'return'),
        ],
      },
    };
    const L = layoutTracks(sym);
    checkLayout(L, sym);
    const lane = Object.fromEntries(L.stations.map((s) => [s.node, s.lane]));
    expect(lane).toEqual({ n0: 0, n1: 0, n2: 0, n3: 1, n4: 2, n5: 1, n6: 0, n7: 1, n8: 0, exit: 0 });
    expect(L.loops.map((l) => l.from).sort()).toEqual(['n4', 'n5']);
    expect(L.terminals.map((t) => `${t.node}:${t.kind}`).sort()).toEqual(['n7:return', 'n8:return']);
    expect(L.lanes).toBe(3);
    expect(stationAtLine(L, 4)?.node).toBe('n3');
    expect(L.stations.every((s) => s.state === 'unknown')).toBe(true);
    // with per-line coverage the rails know what ran (stations sharing a line share its count)
    const cov = [1, 1, 1, 3, 0, 3, 2, 1, 0, 1, null];
    const L2 = layoutTracks(sym, cov);
    expect(L2.stations.find((s) => s.node === 'n5')!.state).toBe('never');
    expect(L2.tracks.find((t) => t.to === 'n5')!.state).toBe('never');
    expect(L2.tracks.find((t) => t.to === 'n7')!.state).toBe('ran');
  });

  it('turns tracks beyond the lane limit into jump markers', () => {
    const cases = Array.from({ length: 8 }, (_, i) => n(`c${i}`, 'block', 3 + i));
    const sym = {
      lines: [1, 11] as [number, number],
      cfg: {
        nodes: [n('n0', 'entry', 1), n('n1', 'switch', 2), ...cases, n('exit', 'exit', 11)],
        edges: [e('n0', 'n1', 'next'), ...cases.map((c) => e('n1', c.id, 'case')), ...cases.map((c) => e(c.id, 'exit', 'next'))],
      },
    };
    const L = layoutTracks(sym, undefined, 3);
    expect(L.stations).toHaveLength(11);
    expect(L.jumps).toHaveLength(5);
    expect(Math.max(...L.stations.map((s) => s.lane))).toBeLessThan(3);
  });
});
