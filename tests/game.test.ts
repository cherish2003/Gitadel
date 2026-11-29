import { beforeAll, describe, expect, it } from 'vitest';
import { loadFileDetail } from '../src/app/detail';
import { validateCityModel, validatePuzzleSet, type BlastRadiusPuzzle, type BugHuntPuzzle, type CfgNode, type Puzzle } from '../src/contract';
import { prepareCity } from '../src/engine/data/prepare';
import type { CityData } from '../src/engine/data/types';
import {
  dependentsOf,
  generatePuzzles,
  judgeBugGuess,
  mutationsFor,
  newProfile,
  nextRating,
  recordResult,
  scoreBlastRadius,
  scoreBugHunt,
  shareText,
  testsReaching,
} from '../src/game';
import { generateMockCity } from '../src/mock/generator';

const node = (kind: CfgNode['kind'], line: number, label?: string): CfgNode => ({ id: 'n1', kind, lines: [line, line], label });

describe('bug mutations', () => {
  it('injects realistic bugs into each language', () => {
    const cases: [CfgNode['kind'], string, Parameters<typeof mutationsFor>[2], string, string][] = [
      ['branch', '    if not cart:', 'py', '    if cart:', 'flipped-condition'],
      ['branch', '  if (items.length > 3) {', 'ts', '  if (items.length >= 3) {', 'off-by-one'],
      ['branch', '\tif err != nil {', 'go', '\tif err == nil {', 'flipped-condition'],
      ['branch', '        if (user == null) {', 'java', '        if (user != null) {', 'flipped-condition'],
      ['branch', '        if token.is_none() {', 'rs', '        if token.is_some() {', 'flipped-condition'],
      ['loop', '    for order in orders:', 'py', '    for order in orders[1:]:', 'skipped-item'],
      ['loop', '\tfor _, row := range rows {', 'go', '\tfor _, row := range rows[1:] {', 'skipped-item'],
      ['await', '  const user = await fetchUser(id);', 'ts', '  const user = fetchUser(id);', 'missing-await'],
      ['return', '    return total', 'py', '    return None', 'wrong-return'],
      ['block', '    total += len(items)', 'py', '    total -= len(items)', 'wrong-operator'],
    ];
    for (const [kind, line, style, buggy, pattern] of cases) {
      const [m] = mutationsFor(node(kind, 1), [line], style);
      expect(m, line).toBeDefined();
      expect(m.buggy).toBe(buggy);
      expect(m.fixed).toBe(line);
      expect(m.pattern).toBe(pattern);
    }
    expect(mutationsFor(node('return', 1), ['    return None'], 'py')).toEqual([]);
    expect(mutationsFor(node('branch', 1), ['  if (a && b) {'], 'ts')).toEqual([]);
  });

  it('keeps the room label in sync with the buggy line', () => {
    const [m] = mutationsFor(node('branch', 1, 'not cart'), ['    if not cart:'], 'py');
    expect(m.label).toBe('cart');
    expect(m.ident).toBe('cart');
  });
});

describe('puzzle generation', () => {
  let data: CityData;
  let puzzles: Puzzle[];
  const getDetail = async (b: number) => {
    const r = await loadFileDetail(data, b);
    return r.ok ? r.detail : null;
  };
  beforeAll(async () => {
    const v = validateCityModel(generateMockCity({ preset: 'small', seed: 7, history: false }));
    data = prepareCity(v.model!, v.warnings);
    puzzles = await generatePuzzles(data, { getDetail });
  });
  const index = () => new Map(data.files.ids.map((id, i) => [id, i]));

  it('produces a valid, deterministic set of both kinds and every difficulty', async () => {
    const again = await generatePuzzles(data, { getDetail });
    expect(JSON.stringify(again)).toBe(JSON.stringify(puzzles));
    const v = validatePuzzleSet({ schemaVersion: '1.2', puzzles }, { fileIds: new Set(data.files.ids) });
    expect(v.warnings).toEqual([]);
    expect(v.puzzles).toHaveLength(puzzles.length);
    for (const kind of ['bug-hunt', 'blast-radius'] as const)
      for (const d of ['easy', 'medium', 'hard'] as const) expect(puzzles.some((p) => p.kind === kind && p.difficulty === d), `${kind} ${d}`).toBe(true);
    expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length);
  });

  it('hides a real bug on a line the failing test runs and the passing tests never reach', async () => {
    for (const p of puzzles.filter((x): x is BugHuntPuzzle => x.kind === 'bug-hunt')) {
      const bh = p.bugHunt;
      const d = bh.detail!;
      const fix = bh.fix[0];
      expect(fix.before).not.toBe(fix.after);
      expect(d.source![fix.line - 1]).toBe(fix.before);
      // the normal (fixed) file is untouched
      const clean = await getDetail(index().get(bh.fileId)!);
      expect(clean!.source![fix.line - 1]).toBe(fix.after);
      expect(bh.failingTrace).toContain(bh.line);
      const sym = d.symbols.find((s) => s.id === bh.symbolId)!;
      const n = sym.cfg!.nodes.find((x) => x.id === bh.nodeId)!;
      expect(n.hits).toBe(0);
      expect(bh.line).toBeGreaterThanOrEqual(sym.lines[0]);
      expect(bh.line).toBeLessThanOrEqual(sym.lines[1]);
      // difficulty decides how much the stack trace gives away; it points where the failure surfaces, never at the cause
      const top = bh.report.stack[0];
      if (p.difficulty === 'easy' && top.line !== undefined) {
        expect(top.line).not.toBe(bh.line);
        expect(bh.failingTrace).toContain(top.line);
      }
      if (p.difficulty === 'medium') expect(top.line).toBeUndefined();
      if (p.difficulty === 'hard') {
        expect(bh.report.stack).toEqual([]);
        expect(bh.report.failingTest?.fileId).toBeDefined();
      }
      // reports describe the symptom by feature, not the function at fault
      const fileName = index().has(bh.fileId) ? bh.fileId.toLowerCase() : '';
      const fn = (sym.name ?? sym.id).split('.').pop()!;
      if (!fileName.includes(fn.toLowerCase())) expect(p.title).not.toContain(fn);
    }
  });

  it('derives blast radius answers from the dependency graph', () => {
    const idx = index();
    for (const p of puzzles.filter((x): x is BlastRadiusPuzzle => x.kind === 'blast-radius')) {
      const br = p.blastRadius;
      const b = idx.get(br.fileId)!;
      const expected = br.question === 'edit' ? dependentsOf(data, b) : testsReaching(data, b).tests;
      expect(new Set(br.answer)).toEqual(new Set(expected.map((i) => data.files.ids[i])));
      expect(br.probes).toBeGreaterThanOrEqual(br.answer.length);
      if (br.question === 'tests') {
        const { depth } = testsReaching(data, b);
        expect(br.answer.some((id) => depth.get(idx.get(id)!)! >= 2)).toBe(true);
      }
    }
  });
});

describe('scoring and rating', () => {
  const bug = {
    id: 'b',
    kind: 'bug-hunt',
    title: 't',
    difficulty: 'medium',
    lesson: '',
    origin: { kind: 'synthetic' },
    bugHunt: { fileId: 'f1', symbolId: 's1', nodeId: 'n4', line: 12, report: { title: 't', body: '', stack: [] }, failingTrace: [], fix: [{ line: 12, before: 'a', after: 'b' }] },
  } as BugHuntPuzzle;

  it('grades accusations by how close they came', () => {
    expect(judgeBugGuess(bug, { fileId: 'f1', symbolId: 's1', nodeId: 'n4' })).toBe('exact');
    expect(judgeBugGuess(bug, { fileId: 'f1', symbolId: 's1', nodeId: 'n2' })).toBe('function');
    expect(judgeBugGuess(bug, { fileId: 'f1', symbolId: 's9' })).toBe('file');
    expect(judgeBugGuess(bug, { fileId: 'f2', symbolId: 's1', nodeId: 'n4' })).toBe('wrong');
    expect(scoreBugHunt(['exact'], []).score).toBe(100);
    expect(scoreBugHunt(['function', 'exact'], ['lens']).score).toBe(65);
    expect(scoreBugHunt(['wrong', 'file', 'function'], []).score).toBe(30);
    expect(scoreBugHunt(['wrong', 'wrong', 'wrong'], ['building']).score).toBe(0);
  });

  it('scores a blast radius prediction by precision and recall', () => {
    const br = { blastRadius: { fileId: 'x', question: 'edit', change: 'c', answer: ['a', 'b', 'c', 'd'], probes: 8 } } as BlastRadiusPuzzle;
    const perfect = scoreBlastRadius(br, ['a', 'b', 'c', 'd'], [], 4);
    expect(perfect.solved).toBe(true);
    expect(perfect.score).toBe(95);
    const partial = scoreBlastRadius(br, ['a', 'b', 'z'], ['reveal'], 0);
    expect(partial.missed).toEqual(['c', 'd']);
    expect(partial.wrong).toEqual(['z']);
    expect(partial.score).toBe(Math.round(((2 * (2 / 3) * 0.5) / (2 / 3 + 0.5)) * 90) - 15);
    expect(shareText({ ...br, id: 'br', kind: 'blast-radius', title: 't', difficulty: 'easy', lesson: '', origin: { kind: 'graph' } }, partial, { repo: 'acme/x', hints: 1 })).toContain('2/4 found');
  });

  it('moves the rating only on the first attempt, and more for harder puzzles', () => {
    const hard = { ...bug, difficulty: 'hard' } as BugHuntPuzzle;
    const easy = { ...bug, difficulty: 'easy' } as BugHuntPuzzle;
    const first = recordResult(newProfile(), 'k', hard, 100);
    expect(first.first).toBe(true);
    expect(first.delta).toBeGreaterThan(recordResult(newProfile(), 'k', easy, 100).delta);
    const replay = recordResult(first.profile, 'k', hard, 100);
    expect(replay.delta).toBe(0);
    expect(replay.profile.played.k.attempts).toBe(2);
    expect(nextRating(1000, 1000, 50)).toBe(1000);
  });

  it('drops puzzles that point at files the city does not have', () => {
    const v = validatePuzzleSet(
      {
        schemaVersion: '1.2',
        puzzles: [
          { id: 'a', kind: 'blast-radius', title: 't', difficulty: 'easy', blastRadius: { fileId: 'f1', question: 'edit', change: 'c', answer: ['f1', 'f2', 'ghost'], probes: 3 } },
          { id: 'a', kind: 'blast-radius', title: 't', difficulty: 'easy', blastRadius: { fileId: 'f1', question: 'edit', change: 'c', answer: ['f2'], probes: 3 } },
          { id: 'b', kind: 'blast-radius', title: 't', difficulty: 'easy', blastRadius: { fileId: 'ghost', question: 'edit', change: 'c', answer: ['f2'], probes: 3 } },
          { id: 'c', kind: 'bug-hunt', title: 't', difficulty: 'easy' },
        ],
      },
      { fileIds: new Set(['f1', 'f2']) },
    );
    expect(v.ok).toBe(true);
    expect(v.puzzles.map((p) => p.id)).toEqual(['a']);
    expect((v.puzzles[0] as BlastRadiusPuzzle).blastRadius.answer).toEqual(['f2']);
    expect(v.warnings).toHaveLength(4);
    expect(validatePuzzleSet({ schemaVersion: '2.0', puzzles: [] }, { fileIds: new Set() }).ok).toBe(false);
  });
});
