import { beforeAll, describe, expect, it } from 'vitest';
import { validateCityModel } from '../src/contract';
import { prepareCity } from '../src/engine/data/prepare';
import type { CityData } from '../src/engine/data/types';
import { generateMockCity } from '../src/mock/generator';
import { autoSeason } from '../src/siege/ai';
import { Battle, simulate, type BattleSetup, type TowerSpec } from '../src/siege/battle';
import { buildBoard, frontOptions, pointAt, type Board } from '../src/siege/board';
import { BUGS, CURRICULUM, towerDamage, type BugKind } from '../src/siege/content';
import { whyEscaped } from '../src/siege/explain';
import { testPlan } from '../src/siege/plan';
import { raidDamage, raidSetup, raidStars, weakSpots } from '../src/siege/raid';
import { applyRelease, canPlay, newSeason, nextSprint, playCard, releaseSetup, seasonStars, ship, type SeasonState } from '../src/siege/season';

let data: CityData;
let board: Board;

beforeAll(() => {
  const v = validateCityModel(generateMockCity({ preset: 'small', seed: 7 }));
  data = prepareCity(v.model!, v.warnings);
  board = buildBoard(data);
});

const setup = (patch: Partial<BattleSetup>): BattleSetup => ({ mode: 'siege', towers: [], suites: [], walls: [], refactors: {}, spawns: [], budget: 0, timeLimit: 150, ...patch });
const unit = (host: number, perks: TowerSpec['perks'] = []): TowerSpec => ({ kind: 'unit', host, perks });
const fate = (b: Battle, id = 0) => b.bugs[id].phase;

describe('siege board', () => {
  it('picks a front and ranks its riskiest files', () => {
    const fronts = frontOptions(data);
    expect(fronts.length).toBeGreaterThan(0);
    expect(board.front).toBe(fronts[0].district);
    expect(board.candidates.length).toBeGreaterThan(5);
    const risks = board.candidates.map((b) => board.risk.get(b)!);
    expect(risks).toEqual(risks.slice().sort((a, b) => b - a));
    for (const b of board.candidates) expect(board.placeable.has(b)).toBe(true);
  });

  it('routes every bug from its file through importers to the Town Hall', () => {
    for (const b of board.candidates) {
      const r = board.route(b);
      expect(r.hops[0]).toBe(b);
      expect(r.hops[r.hops.length - 1]).toBe(board.townHall);
      expect(r.hops.length).toBeLessThanOrEqual(4);
      for (let i = 1; i < r.hops.length - 1; i++) expect(board.imports(r.hops[i])).toContain(r.hops[i - 1]);
      for (let i = 1; i < r.hopAt.length; i++) expect(r.hopAt[i]).toBeGreaterThanOrEqual(r.hopAt[i - 1]);
      expect(r.length).toBeGreaterThan(0);
      const start = pointAt(r, 0);
      const end = pointAt(r, r.length);
      expect(board.distanceTo(b, start.x, start.z)).toBeLessThanOrEqual(2);
      expect(board.distanceTo(board.townHall, end.x, end.z)).toBeLessThanOrEqual(2);
      for (let i = 0; i < r.xs.length; i++) expect(data.layout.tileBuilding[Math.floor(r.zs[i]) * data.layout.width + Math.floor(r.xs[i])]).toBe(0);
    }
  });
});

describe('siege rules', () => {
  it('scores matchups like the real techniques', () => {
    expect(towerDamage('unit', ['boundary'], 'imp')).toBe(2 * towerDamage('unit', ['branches'], 'imp'));
    expect(towerDamage('unit', [], 'golem')).toBeLessThan(towerDamage('unit', [], 'imp') / 3);
    expect(towerDamage('integration', [], 'golem')).toBe(2 * towerDamage('integration', [], 'imp'));
    expect(towerDamage('unit', ['branches'], 'flipper')).toBeGreaterThan(2 * towerDamage('unit', [], 'flipper'));
  });

  it('a unit test only shoots bugs born in its own file', () => {
    const [a, other] = board.candidates;
    const guarded = new Battle(board, setup({ towers: [unit(a)], spawns: [{ at: 0, building: a, kind: 'imp' }] }));
    guarded.run();
    expect(fate(guarded)).toBe('dead');
    const elsewhere = new Battle(board, setup({ towers: [unit(other)], spawns: [{ at: 0, building: a, kind: 'imp' }] }));
    const r = elsewhere.run();
    expect(fate(elsewhere)).toBe('out');
    expect(r.uptimeLost).toBe(BUGS.imp.damage);
  });

  it('an integration test also covers the files its host imports', () => {
    const host = board.candidates.find((b) => board.imports(b).some((d) => board.placeable.has(d)))!;
    const dep = board.imports(host).find((d) => board.placeable.has(d))!;
    const b = new Battle(board, setup({ towers: [{ kind: 'integration', host, perks: [] }], spawns: [{ at: 0, building: dep, kind: 'imp' }] }));
    b.run();
    expect(b.bugs[0].killedBy).toBe('integration');
  });

  it('type walls keep Null Wraiths in', () => {
    const a = board.candidates[0];
    const b = new Battle(board, setup({ walls: [a], spawns: [{ at: 0, building: a, kind: 'wraith' }] }));
    const r = b.run();
    expect(b.bugs[0].killedBy).toBe('types');
    expect(r.blocked).toBe(1);
    expect(r.uptimeLost).toBe(0);
  });

  it('a Ripple Golem leaves imps behind in the files that import it', () => {
    const origin = board.candidates.find((b) => board.route(b).hops.length >= 3)!;
    const b = new Battle(board, setup({ spawns: [{ at: 0, building: origin, kind: 'golem' }] }));
    const r = b.run();
    const ripples = b.bugs.filter((x) => x.ripple);
    expect(ripples.length).toBe(Math.min(2, board.route(origin).hops.length - 2));
    expect(ripples[0].origin).toBe(board.route(origin).hops[1]);
    expect(r.spawned).toBe(1 + ripples.length);
  });

  it('a Regression Zombie rises again unless a pinned test kills it', () => {
    const a = board.candidates[0];
    const plain = new Battle(board, setup({ towers: [unit(a)], spawns: [{ at: 0, building: a, kind: 'zombie' }] }));
    plain.run();
    expect(plain.events.some((e) => e.type === 'revive')).toBe(true);
    expect(fate(plain)).toBe('out');
    const pinned = new Battle(board, setup({ towers: [unit(a, ['regression'])], spawns: [{ at: 0, building: a, kind: 'zombie' }] }));
    pinned.run();
    expect(pinned.events.some((e) => e.type === 'revive')).toBe(false);
    expect(fate(pinned)).toBe('dead');
  });

  it('end-to-end sentinels miss every second shot', () => {
    const a = board.candidates[0];
    const b = new Battle(board, setup({ towers: [{ kind: 'e2e', host: board.townHall, perks: [] }], spawns: [0, 1, 2, 3].map((i) => ({ at: i * 0.3, building: a, kind: 'golem' as BugKind })) }));
    b.run();
    const fires = b.events.filter((e) => e.type === 'fire');
    expect(fires.length).toBeGreaterThan(3);
    fires.forEach((e, i) => expect(e.type === 'fire' && e.miss).toBe(i % 2 === 1));
  });

  it('hotfixes and live towers are paid with on-call points', () => {
    const a = board.candidates[0];
    const b = new Battle(board, setup({ budget: 2, spawns: [{ at: 0, building: a, kind: 'imp' }] }));
    b.step();
    expect(b.hotfix(0)).toBeNull();
    expect(b.budget).toBe(1);
    expect(b.bugs[0].killedBy).toBe('hotfix');
    expect(b.build(unit(a), 2)).toMatch(/not enough/i);
    expect(b.run().hotfixes).toBe(1);
  });

  it('is deterministic', () => {
    const s = newSeason(board, 42);
    const r1 = simulate(board, releaseSetup(board, s));
    const r2 = simulate(board, releaseSetup(board, newSeason(board, 42)));
    expect(r2).toEqual(r1);
    expect(newSeason(board, 43).threats.map((t) => [t.building, t.kind])).not.toEqual(s.threats.map((t) => [t.building, t.kind]));
  });
});

describe('siege season', () => {
  it('charges dev-days and refuses impossible moves', () => {
    const s = newSeason(board, 1);
    const a = board.candidates[0];
    expect(canPlay(board, s, 'boundary', a)).toMatch(/unit tower/);
    expect(canPlay(board, s, 'integration', a)).toMatch(/sprint 4/);
    const s1 = playCard(board, s, 'unit', a) as SeasonState;
    expect(s1.days).toBe(s.days - 1);
    expect(canPlay(board, s1, 'unit', a)).toMatch(/already/);
    const s2 = playCard(board, s1, 'boundary', a) as SeasonState;
    expect(s2.towers[0].perks).toEqual(['boundary']);
    let poor = s2;
    while (poor.days > 0) poor = playCard(board, poor, 'unit', board.candidates.find((b) => !poor.towers.some((t) => t.host === b))!) as SeasonState;
    expect(canPlay(board, poor, 'unit', board.candidates.find((b) => !poor.towers.some((t) => t.host === b))!)).toMatch(/dev-day/);
  });

  it('shipping clean brings tests, quick brings fresh bugs, hacks heat the code up', () => {
    const s = newSeason(board, 1);
    const ticket = s.tickets[0];
    const clean = ship(board, s, ticket.id, 'clean') as SeasonState;
    expect(clean.users).toBe(ticket.users);
    expect(clean.towers.some((t) => t.free)).toBe(true);
    const quick = ship(board, s, ticket.id, 'quick') as SeasonState;
    expect(quick.threats.filter((t) => t.fresh).length).toBe(ticket.buildings.length);
    const hack = ship(board, s, ticket.id, 'hack') as SeasonState;
    expect(hack.threats.filter((t) => t.fresh).length).toBe(2 * ticket.buildings.length);
    expect(hack.heat[ticket.buildings[0]]).toBe(1);
    expect(hack.days).toBe(s.days - 1);
  });

  it('refactoring removes a bug now and weakens the rest', () => {
    const s = newSeason(board, 3);
    const b = s.threats[0].building;
    const r = playCard(board, s, 'refactor', b) as SeasonState;
    expect(r.threats.length).toBe(s.threats.length - 1);
    const battle = new Battle(board, releaseSetup(board, { ...r, threats: [{ id: 99, building: b, kind: 'imp', hidden: false, fresh: false }] }));
    battle.run();
    expect(battle.bugs[0].maxHp).toBeLessThan(BUGS.imp.hp);
  });

  it('introduces one bug kind per sprint and hides some threats until reviewed', () => {
    let s = newSeason(board, 5);
    for (let k = 1; k <= 5; k++) {
      expect(s.threats.some((t) => t.kind === CURRICULUM[k - 1])).toBe(true);
      expect(s.threats.every((t) => CURRICULUM.slice(0, k).includes(t.kind))).toBe(true);
      if (k >= 2) {
        const hidden = s.threats.find((t) => t.hidden);
        if (hidden) {
          const seen = playCard(board, { ...s, days: 6 }, 'scout', hidden.building) as SeasonState;
          expect(seen.threats.filter((t) => t.building === hidden.building).every((t) => !t.hidden)).toBe(true);
        }
      }
      s = nextSprint(board, applyRelease(s, simulate(board, releaseSetup(board, s))));
      if (s.phase === 'over') break;
    }
  });

  it('is winnable with sensible play and lost by doing nothing', () => {
    for (const seed of [1, 2, 3]) {
      const idle = autoSeason(board, seed, 'idle');
      const smart = autoSeason(board, seed, 'smart');
      expect(idle.uptime).toBe(0);
      expect(seasonStars(idle)).toEqual([false, false, false]);
      expect(smart.uptime).toBeGreaterThan(10);
      expect(seasonStars(smart).slice(0, 2)).toEqual([true, true]);
    }
  });
});

describe('siege debrief', () => {
  it('explains each escape with the defense that was missing', () => {
    const a = board.candidates[0];
    const esc = (kind: BugKind) => ({ bug: 0, kind, origin: a, hops: board.route(a).hops, ripple: false });
    const none = { towers: [], walls: [] };
    expect(whyEscaped(board, none, esc('imp'))).toMatch(/Nothing tests/);
    const unit = { towers: [{ kind: 'unit' as const, host: a, perks: [] }], walls: [] };
    expect(whyEscaped(board, unit, esc('imp'))).toMatch(/Boundary/);
    expect(whyEscaped(board, unit, esc('wraith'))).toMatch(/type wall/);
    expect(whyEscaped(board, unit, esc('golem'))).toMatch(/integration test/);
    expect(whyEscaped(board, unit, esc('zombie'))).toMatch(/Regression/);
    expect(whyEscaped(board, unit, { ...esc('imp'), ripple: true })).toMatch(/rippled/);
  });

  it('turns a season into a real test plan', () => {
    const a = board.candidates[0];
    let s = playCard(board, newSeason(board, 1), 'unit', a) as SeasonState;
    s = playCard(board, s, 'boundary', a) as SeasonState;
    s = playCard(board, s, 'refactor', board.candidates[1]) as SeasonState;
    const plan = testPlan(board, s);
    expect(plan).toContain(`\`${data.files.paths[a]}\`: unit tests, covering boundary values`);
    expect(plan).toContain('## Refactoring');
    expect(plan).toContain(data.files.paths[board.candidates[1]]);
  });
});

describe('raid', () => {
  it('defends the city, charges troops and rates the damage', () => {
    const { setup: s, defense } = raidSetup(board, 1);
    expect(defense.towers.some((t) => t.kind === 'e2e')).toBe(true);
    const b = new Battle(board, s);
    expect(b.deploy('golem', board.candidates[0])).toBeNull();
    expect(b.budget).toBe(s.budget - BUGS.golem.armyCost);
    while (b.budget > 0) b.deploy('imp', board.candidates[board.candidates.length - 1]);
    expect(b.deploy('imp', board.candidates[0])).toMatch(/army/);
    const r = b.run();
    expect(raidDamage(r)).toBeGreaterThanOrEqual(0);
    expect(raidStars(30)).toEqual([true, false, false]);
    expect(raidStars(100)).toEqual([true, true, true]);
    const spots = weakSpots(board, defense, r);
    for (const e of r.escaped) expect(spots.map((x) => x.building)).toContain(e.origin);
  });
});
