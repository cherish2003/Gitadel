import { describe, expect, it } from 'vitest';
import { validateCityModel, type CityModel } from '../src/contract';
import { buildTimeline, createTimelineState, timelineStateAt } from '../src/engine/data/timeline';
import { prepareCity } from '../src/engine/data/prepare';
import { STATUS_BUILT, STATUS_RUINED, applyHead, applyTimeline, createViewState } from '../src/engine/state';
import { generateMockCity } from '../src/mock/generator';

function indexFor(model: CityModel) {
  const ids = new Map<string, number>();
  for (const f of model.files) ids.set(f.id, ids.size);
  for (const d of model.history!.deltas) for (const c of d.changes) if (!ids.has(c.id)) ids.set(c.id, ids.size);
  return ids;
}

describe('timeline reconstruction', () => {
  const model = validateCityModel(generateMockCity({ preset: 'small', seed: 9 })).model!;
  const ids = indexFor(model);
  const count = ids.size;
  const contributors = new Map(model.contributors.map((c, i) => [c.id, i]));
  const head = (b: number) => {
    const f = model.files[b];
    return { loc: f.loc, complexity: f.complexity, debt: f.debt.score, coverage: f.coverage ?? NaN };
  };

  it('replaying deltas alone reproduces every keyframe', () => {
    const deltasOnly = { ...model.history!, keyframes: [] };
    const tl = buildTimeline(deltasOnly, ids, count, (b) => b < model.files.length, head, contributors);
    const state = createTimelineState(count);
    for (const kf of model.history!.keyframes) {
      timelineStateAt(tl, kf.commitIndex, state);
      const alive = new Set<number>();
      for (const s of kf.files) {
        const b = ids.get(s.id)!;
        alive.add(b);
        expect(state.status[b], s.id).toBe(1);
        expect(state.loc[b]).toBe(s.loc);
        expect(state.debt[b]).toBe(s.debt);
        expect(state.commits[b]).toBe(s.commitCount);
      }
      for (let b = 0; b < count; b++) if (!alive.has(b)) expect(state.status[b] === 1, `${b} @${kf.commitIndex}`).toBe(false);
    }
  });

  it('keyframes alone are enough to rebuild the city at those commits', () => {
    const kfOnly = { ...model.history!, deltas: [] };
    const tl = buildTimeline(kfOnly, ids, count, (b) => b < model.files.length, head, contributors);
    const kf = model.history!.keyframes[2];
    const state = timelineStateAt(tl, kf.commitIndex, createTimelineState(count));
    for (const s of kf.files) expect(state.loc[ids.get(s.id)!]).toBe(s.loc);
  });

  it('the last commit matches HEAD and demolished files become ruins', () => {
    const data = prepareCity(model);
    const v = createViewState(data.files.count);
    applyTimeline(data, data.timeline!.commitCount - 1, v);
    const h = createViewState(data.files.count);
    applyHead(data, h);
    let ruins = 0;
    for (let b = 0; b < data.files.count; b++) {
      expect(v.status[b], data.files.paths[b]).toBe(h.status[b]);
      if (h.status[b] === STATUS_BUILT && b !== data.layout.townHall.building) {
        expect(v.loc[b]).toBe(h.loc[b]);
        expect(v.debt[b]).toBe(h.debt[b]);
      }
      if (h.status[b] === STATUS_RUINED) ruins++;
    }
    expect(ruins).toBeGreaterThan(0);
  });

  it('the city grows over time', () => {
    const data = prepareCity(model);
    const v = createViewState(data.files.count);
    const built = (c: number) => {
      applyTimeline(data, c, v);
      return [...v.status].filter((s) => s === STATUS_BUILT).length;
    };
    const n = data.timeline!.commitCount;
    expect(built(Math.floor(n * 0.1))).toBeLessThan(built(Math.floor(n * 0.6)));
    expect(built(Math.floor(n * 0.6))).toBeLessThan(built(n - 1) + 1);
  });
});
