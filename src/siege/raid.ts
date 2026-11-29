import { Rng, hashString } from '../shared/random';
import type { BattleResult, BattleSetup, TowerSpec } from './battle';
import { likelyKind, type Board } from './board';
import { BUGS, type BugKind, type Perk } from './content';

export const ARMY_POINTS = 15;
export const RAID_TIME = 75;
export const TROOPS: readonly BugKind[] = ['imp', 'flipper', 'wraith', 'zombie', 'golem'];

export interface RaidDefense {
  towers: TowerSpec[];
  walls: number[];
  budget: number;
}

const PERK_FOR: Partial<Record<BugKind, Perk>> = { imp: 'boundary', flipper: 'branches', zombie: 'regression' };

/**
 * The AI defender: a careful team with a limited budget. It protects the riskiest files first with the right
 * counter, and, like real teams, overlooks a few. The gaps are what the raider has to find.
 */
export function defendCity(board: Board, budget: number, seed: number): RaidDefense {
  const rng = new Rng(hashString(`${seed}:raid-defense`));
  let left = budget;
  const towers: TowerSpec[] = [];
  const walls: number[] = [];
  if (left >= 3) {
    towers.push({ kind: 'e2e', host: board.townHall, perks: [] });
    left -= 3;
  }
  let rank = 0;
  for (const b of board.candidates) {
    if (left <= 0) break;
    const top = rank < 3;
    if (rank++ >= 3 && rng.chance(0.15)) continue;
    const t = board.traits.get(b)!;
    const kind = likelyKind(t);
    // the three riskiest files get defense in depth: a unit tower that knows the likely bug, plus its special counter
    if (top) {
      const perk = PERK_FOR[kind] ?? 'boundary';
      if (left >= 2) {
        towers.push({ kind: 'unit', host: b, perks: [perk] });
        left -= 2;
      }
      if (kind === 'wraith' && left >= 2) {
        walls.push(b);
        left -= 2;
      } else if ((kind === 'golem' || t.fanIn >= 3) && left >= 2) {
        towers.push({ kind: 'integration', host: b, perks: [] });
        left -= 2;
      }
      continue;
    }
    if (kind === 'wraith' && left >= 2) {
      walls.push(b);
      left -= 2;
      continue;
    }
    if (kind === 'golem' && left >= 2) {
      towers.push({ kind: 'integration', host: b, perks: [] });
      left -= 2;
      continue;
    }
    const perk = PERK_FOR[kind];
    if (perk && left >= 2) {
      towers.push({ kind: 'unit', host: b, perks: [perk] });
      left -= 2;
    } else {
      towers.push({ kind: 'unit', host: b, perks: [] });
      left -= 1;
    }
  }
  return { towers, walls, budget };
}

export function raidSetup(board: Board, seed: number): { setup: BattleSetup; defense: RaidDefense } {
  const defense = defendCity(board, 3 + Math.round(board.candidates.length * 1.3), seed);
  return {
    defense,
    setup: { mode: 'raid', towers: defense.towers, suites: board.suites, walls: defense.walls, refactors: {}, spawns: [], budget: ARMY_POINTS, timeLimit: RAID_TIME },
  };
}

/** Production damage in percent (100 = outage). Production can take a few hits more in a raid than in a season. */
export const RAID_SCALE = 2.5;
export const raidDamage = (r: Pick<BattleResult, 'uptimeLost'>) => Math.min(100, Math.round(r.uptimeLost * RAID_SCALE));

export const raidStars = (damage: number): [boolean, boolean, boolean] => [damage >= 30, damage >= 60, damage >= 100];

export interface WeakSpot {
  building: number;
  reason: string;
}

/** Where the defense is thin: files whose bugs got through first, then risky files nothing protects. */
export function weakSpots(board: Board, defense: RaidDefense, result: BattleResult | null): WeakSpot[] {
  const out: WeakSpot[] = [];
  const seen = new Set<number>();
  if (result) {
    const by = new Map<number, BugKind[]>();
    for (const e of result.escaped) {
      const list = by.get(e.origin) ?? [];
      list.push(e.kind);
      by.set(e.origin, list);
    }
    for (const [b, kinds] of [...by.entries()].sort((a, c) => c[1].length - a[1].length)) {
      seen.add(b);
      const names = [...new Set(kinds)].map((k) => BUGS[k].short).join(', ');
      out.push({ building: b, reason: `${kinds.length} bug${kinds.length === 1 ? '' : 's'} got through (${names})` });
    }
  }
  const guarded = new Set<number>([...defense.towers.map((t) => t.host), ...defense.walls]);
  for (const s of board.suites) for (const c of s.covers) guarded.add(c);
  for (const b of board.candidates) {
    if (out.length >= 6) break;
    if (seen.has(b) || guarded.has(b)) continue;
    out.push({ building: b, reason: `risky (${Math.round((board.risk.get(b) ?? 0) * 100)}) and no test covers it` });
  }
  return out;
}
