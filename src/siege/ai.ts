import { simulate } from './battle';
import type { Board } from './board';
import { BUGS, type CardId, type Perk } from './content';
import { applyRelease, newSeason, nextSprint, playCard, releaseSetup, ship, type SeasonOptions, type SeasonState } from './season';

const PERK_FOR = { imp: 'boundary', flipper: 'branches', zombie: 'regression' } as const satisfies Record<string, Perk>;

/**
 * A sensible planner: ships the roadmap, reviews hidden threats and puts the right counter in front of each known
 * bug, most dangerous first. Used to balance the game (it should win) and as the "what would a good team do" hint.
 */
export function autoPlan(board: Board, s0: SeasonState): SeasonState {
  let s = s0;
  const tryPlay = (card: CardId, b: number) => {
    const r = playCard(board, s, card, b);
    if (typeof r === 'string') return false;
    s = r;
    return true;
  };
  for (const t of s.tickets) {
    if (t.shipped || t.sprint > s.sprint) continue;
    const open = new Set(s.threats.map((x) => x.building)).size;
    const r = ship(board, s, t.id, s.days - 3 >= open ? 'clean' : 'quick');
    if (typeof r !== 'string') s = r;
  }
  for (const t of s.threats) if (t.hidden) tryPlay('scout', t.building);
  const threats = s.threats.filter((t) => !t.hidden).sort((a, b) => BUGS[b.kind].damage - BUGS[a.kind].damage || a.id - b.id);
  // first put something in front of every known bug, then sharpen it
  for (const t of threats) {
    const b = t.building;
    if (t.kind === 'wraith') {
      if (!tryPlay('types', b)) tryPlay('unit', b);
    } else if (t.kind === 'golem') {
      if (!tryPlay('integration', b)) tryPlay('unit', b);
    } else tryPlay('unit', b);
  }
  for (const t of threats) if (t.kind in PERK_FOR) tryPlay(PERK_FOR[t.kind as keyof typeof PERK_FOR], t.building);
  if (s.days >= 3) tryPlay('e2e', board.townHall);
  const hot = Object.entries(s.heat).sort((a, b) => b[1] - a[1]);
  for (const [b] of hot) if (s.days >= 2) tryPlay('refactor', Number(b));
  return s;
}

/** Plays a whole season headlessly. `idle` never builds or ships anything. */
export function autoSeason(board: Board, seed: number, policy: 'smart' | 'idle', opts: SeasonOptions = {}): SeasonState {
  let s = newSeason(board, seed, opts);
  for (let guard = 0; guard < 50 && s.phase !== 'over'; guard++) {
    if (policy === 'smart') s = autoPlan(board, s);
    s = applyRelease(s, simulate(board, releaseSetup(board, s)));
    s = nextSprint(board, s);
  }
  return s;
}
