import { Rng, hashString } from '../shared/random';
import type { BattleResult, BattleSetup, Spawn, TowerSpec } from './battle';
import { fileName, type Board, type Traits } from './board';
import { BUGS, BUG_KINDS, CARDS, CURRICULUM, SHIP_MODES, type BugKind, type CardId, type Perk, type ShipMode } from './content';

export interface PlacedTower {
  id: number;
  kind: 'unit' | 'integration' | 'e2e';
  host: number;
  perks: Perk[];
  sprint: number;
  /** Came with a cleanly shipped ticket. */
  free?: boolean;
}

export interface Threat {
  id: number;
  building: number;
  kind: BugKind;
  /** Shown as "?" until the file is reviewed. */
  hidden: boolean;
  /** Fresh code from a ticket shipped without tests. */
  fresh: boolean;
}

export interface Ticket {
  id: number;
  title: string;
  buildings: number[];
  users: number;
  sprint: number;
  shipped: ShipMode | null;
}

export interface SprintReport {
  sprint: number;
  result: BattleResult;
  uptimeBefore: number;
  uptimeAfter: number;
}

export interface SeasonState {
  seed: number;
  /** Veterans face every bug kind from the first sprint and have every card. */
  veteran: boolean;
  sprint: number;
  sprints: number;
  phase: 'plan' | 'release' | 'debrief' | 'over';
  daysPerSprint: number;
  days: number;
  uptime: number;
  users: number;
  towers: PlacedTower[];
  walls: number[];
  refactors: Record<number, number>;
  /** Files that let bugs through heat up: more bugs hatch there next sprint. */
  heat: Record<number, number>;
  threats: Threat[];
  tickets: Ticket[];
  reports: SprintReport[];
  nextId: number;
}

export interface SeasonOptions {
  veteran?: boolean;
  sprints?: number;
  daysPerSprint?: number;
}

export type Stars = [boolean, boolean, boolean];

export function newSeason(board: Board, seed: number, opts: SeasonOptions = {}): SeasonState {
  const sprints = opts.sprints ?? 5;
  const veteran = opts.veteran ?? false;
  const daysPerSprint = opts.daysPerSprint ?? (veteran ? 7 : 6);
  const s: SeasonState = {
    seed,
    veteran,
    sprint: 1,
    sprints,
    phase: 'plan',
    daysPerSprint,
    days: daysPerSprint,
    uptime: 100,
    users: 0,
    towers: [],
    walls: [],
    refactors: {},
    heat: {},
    threats: [],
    tickets: [],
    reports: [],
    nextId: 1,
  };
  s.tickets = makeTickets(board, s, sprints);
  s.threats = rollThreats(board, s);
  return s;
}

export const allowedKinds = (s: Pick<SeasonState, 'veteran' | 'sprint'>): readonly BugKind[] =>
  s.veteran ? BUG_KINDS : CURRICULUM.slice(0, Math.min(CURRICULUM.length, s.sprint));

/** The bug kind a campaign sprint introduces (null for veterans). */
export const introducedKind = (s: Pick<SeasonState, 'veteran' | 'sprint'>): BugKind | null =>
  s.veteran || s.sprint > CURRICULUM.length ? null : CURRICULUM[s.sprint - 1];

export const cardUnlocked = (s: Pick<SeasonState, 'veteran' | 'sprint'>, card: CardId) => s.veteran || CARDS[card].unlock <= s.sprint;

function pickKind(t: Traits, allowed: readonly BugKind[], rng: Rng): BugKind {
  return rng.weighted(allowed, allowed.map((k) => t.affinity[k] * t.affinity[k] + 0.02));
}

/** The bugs that will hatch at the next release: riskier, hotter files breed more; refactored ones fewer. */
export function rollThreats(board: Board, s: SeasonState): Threat[] {
  const rng = new Rng(hashString(`${s.seed}:${s.sprint}:threats`));
  const allowed = allowedKinds(s);
  const cands = board.candidates;
  if (!cands.length) return [];
  const n = Math.min(14, 2 + s.sprint + (s.veteran ? 3 : 0));
  // risk is cubed: the riskiest files breed most of the bugs, so defending hot spots pays off sprint after sprint
  const weights = cands.map((b) => Math.max(0.02, (board.risk.get(b) ?? 0.1) ** 3) * (1 + 0.6 * (s.heat[b] ?? 0)) * Math.pow(0.5, s.refactors[b] ?? 0));
  const per = new Map<number, number>();
  const out: Threat[] = [];
  for (let i = 0; i < n; i++) {
    let b = rng.weighted(cands, weights);
    for (let tries = 0; tries < 6 && (per.get(b) ?? 0) >= 3; tries++) b = rng.weighted(cands, weights);
    per.set(b, (per.get(b) ?? 0) + 1);
    out.push({ id: s.nextId++, building: b, kind: pickKind(board.traits.get(b)!, allowed, rng), hidden: false, fresh: false });
  }
  const intro = introducedKind(s);
  if (intro && !out.some((t) => t.kind === intro)) {
    const home = cands.reduce((best, b) => (board.traits.get(b)!.affinity[intro] > board.traits.get(best)!.affinity[intro] ? b : best), cands[0]);
    out[out.length - 1] = { ...out[out.length - 1], building: home, kind: intro };
  }
  if (s.sprint >= 2) {
    let shownIntro = false;
    for (const t of out) {
      if (t.kind === intro && !shownIntro) {
        shownIntro = true;
        continue;
      }
      t.hidden = rng.chance(0.3);
    }
  }
  return out;
}

const NOUNS = ['pagination', 'caching', 'retries', 'dark mode', 'CSV export', 'rate limits', 'search filters', 'audit logs', 'webhooks', 'translations', 'bulk edit', 'offline mode'];

/** Feature tickets, titled after real commits to the files they touch when the history has them. */
export function makeTickets(board: Board, s: SeasonState, sprints: number): Ticket[] {
  const rng = new Rng(hashString(`${s.seed}:tickets`));
  const data = board.data;
  const f = data.files;
  const pool = board.inFront.length ? board.inFront : board.candidates;
  const weights = pool.map((b) => 1 + Math.log1p(f.churn90[b]) + Math.log1p(f.commits[b]));
  const used = new Set<string>();
  const out: Ticket[] = [];
  for (let k = 1; k <= sprints && pool.length; k++) {
    const first = rng.weighted(pool, weights);
    const buildings = [first];
    if (pool.length > 1 && rng.chance(0.45)) {
      const second = rng.weighted(pool, weights);
      if (second !== first) buildings.push(second);
    }
    let title = commitTitle(board, first, rng, used);
    if (!title) {
      const stem = fileName(data, first).replace(/\.[^.]+$/, '');
      title = rng.pick([`Add ${rng.pick(NOUNS)} to ${stem}`, `Support ${rng.pick(NOUNS)} in ${stem}`, `Make ${stem} handle ${rng.pick(NOUNS)}`]);
    }
    used.add(title);
    out.push({ id: s.nextId++, title, buildings, users: 500 + 250 * k, sprint: k, shipped: null });
  }
  return out;
}

function commitTitle(board: Board, b: number, rng: Rng, used: Set<string>): string | null {
  const tl = board.data.timeline;
  if (!tl) return null;
  const msgs: string[] = [];
  for (let k = tl.evOffset[b]; k < tl.evOffset[b + 1]; k++) {
    const raw = (tl.commitMessage[tl.evCommit[k]] ?? '').split('\n')[0].trim();
    const m = raw.replace(/^(feat|fix|chore|refactor|perf|docs|style|test|build|ci)(\([^)]*\))?!?:\s*/i, '').replace(/\s*\(#\d+\)$/, '');
    if (m.length < 6 || m.length > 64 || /^(merge|revert|bump|release|v?\d)/i.test(m) || /\b(tests?|docs?|typo|lint|format|readme|changelog)\b/i.test(m) || used.has(m)) continue;
    msgs.push(m.charAt(0).toUpperCase() + m.slice(1));
  }
  if (!msgs.length) return null;
  const feature = msgs.filter((m) => /^(add|support|implement|allow|introduce|new|enable|create|make)/i.test(m));
  return rng.pick(feature.length ? feature : msgs);
}

// ------------------------------------------------------------------------------------------------ planning moves

/** Buildings a card can be played on right now (for highlighting). */
export function cardTargets(board: Board, s: SeasonState, card: CardId): number[] {
  const out: number[] = [];
  const consider = card === 'e2e' ? [board.townHall] : [...board.placeable];
  for (const b of consider) if (typeof check(board, s, card, b) !== 'string') out.push(b);
  return out;
}

/** Validates a move; returns an error message or the cost. */
function check(board: Board, s: SeasonState, card: CardId, b: number, live = false): number | string {
  const info = CARDS[card];
  if (!cardUnlocked(s, card)) return `${info.name} unlocks in sprint ${info.unlock}`;
  if (live ? !info.live : s.phase !== 'plan') return live ? `${info.name} can't be played during a release` : 'Not now';
  const unit = s.towers.find((t) => t.kind === 'unit' && t.host === b);
  switch (card) {
    case 'unit':
      if (!board.placeable.has(b)) return 'Build towers on source files in play';
      if (unit) return 'This file already has a unit tower: upgrade it with a perk';
      break;
    case 'integration':
      if (!board.placeable.has(b)) return 'Build towers on source files in play';
      if (s.towers.some((t) => t.kind === 'integration' && t.host === b)) return 'This file already has an integration tower';
      break;
    case 'e2e':
      if (b !== board.townHall) return 'End-to-end tests stand at the Town Hall';
      if (s.towers.some((t) => t.kind === 'e2e')) return 'The Town Hall already has a sentinel';
      break;
    case 'boundary':
    case 'branches':
    case 'regression':
      if (!unit) return 'Perks upgrade a unit tower: build one here first';
      if (unit.perks.includes(card)) return 'This tower already has that perk';
      break;
    case 'types':
      if (!board.placeable.has(b)) return 'Walls go around source files in play';
      if (s.walls.includes(b)) return 'This file already has a type wall';
      break;
    case 'refactor':
      if (!board.placeable.has(b)) return 'Refactor source files in play';
      if ((s.refactors[b] ?? 0) >= 2) return 'Already refactored twice this season';
      break;
    case 'scout':
      if (!s.threats.some((t) => t.building === b && t.hidden)) return 'Nothing hidden here';
      break;
    case 'hotfix':
      return 'Hotfix targets a bug during a release';
  }
  return info.cost;
}

export function canPlay(board: Board, s: SeasonState, card: CardId, b: number, budget = s.days, live = false): string | null {
  const c = check(board, s, card, b, live);
  if (typeof c === 'string') return c;
  if (c > budget) return live ? `Needs ${c} on-call points` : `Needs ${c} dev-day${c === 1 ? '' : 's'}`;
  return null;
}

/** Applies a card. Returns the new state, or an error message. `live` moves are paid by the battle, not dev-days. */
export function playCard(board: Board, s0: SeasonState, card: CardId, b: number, opts: { live?: boolean } = {}): SeasonState | string {
  const err = canPlay(board, s0, card, b, opts.live ? Infinity : s0.days, opts.live);
  if (err) return err;
  const s = clone(s0);
  const cost = CARDS[card].cost;
  if (!opts.live) s.days -= cost;
  switch (card) {
    case 'unit':
    case 'integration':
    case 'e2e':
      s.towers.push({ id: s.nextId++, kind: card, host: b, perks: [], sprint: s.sprint });
      break;
    case 'boundary':
    case 'branches':
    case 'regression':
      s.towers.find((t) => t.kind === 'unit' && t.host === b)!.perks.push(card);
      break;
    case 'types':
      s.walls.push(b);
      break;
    case 'refactor': {
      s.refactors[b] = (s.refactors[b] ?? 0) + 1;
      if (s.heat[b]) s.heat[b] = Math.max(0, s.heat[b] - 1);
      const i = s.threats.findIndex((t) => t.building === b && !t.fresh);
      if (i >= 0) s.threats.splice(i, 1);
      break;
    }
    case 'scout':
      for (const t of s.threats) if (t.building === b) t.hidden = false;
      break;
  }
  return s;
}

export function canShip(s: SeasonState, ticketId: number, mode: ShipMode): string | null {
  const t = s.tickets.find((x) => x.id === ticketId);
  if (!t || t.shipped) return 'Already shipped';
  if (t.sprint > s.sprint) return 'Not on the board yet';
  if (s.phase !== 'plan') return 'Ship during planning';
  if (SHIP_MODES[mode].cost > s.days) return `Needs ${SHIP_MODES[mode].cost} dev-days`;
  return null;
}

/** Ships a ticket: users now; tests, fresh bugs or heat depending on how. */
export function ship(board: Board, s0: SeasonState, ticketId: number, mode: ShipMode): SeasonState | string {
  const err = canShip(s0, ticketId, mode);
  if (err) return err;
  const s = clone(s0);
  const t = s.tickets.find((x) => x.id === ticketId)!;
  t.shipped = mode;
  s.days -= SHIP_MODES[mode].cost;
  s.users += t.users;
  const allowed = allowedKinds(s);
  const fresh: BugKind[] = allowed.filter((k) => k === 'imp' || k === 'flipper');
  if (mode === 'clean') {
    const host = t.buildings.find((b) => board.placeable.has(b) && !s.towers.some((x) => x.kind === 'unit' && x.host === b));
    if (host !== undefined) s.towers.push({ id: s.nextId++, kind: 'unit', host, perks: [], sprint: s.sprint, free: true });
  } else {
    const per = mode === 'quick' ? 1 : 2;
    t.buildings.forEach((b, i) => {
      for (let k = 0; k < per; k++) s.threats.push({ id: s.nextId++, building: b, kind: fresh[(i + k) % fresh.length] ?? 'imp', hidden: false, fresh: true });
      if (mode === 'hack') s.heat[b] = Math.min(3, (s.heat[b] ?? 0) + 1);
    });
  }
  return s;
}

// ------------------------------------------------------------------------------------------------ release

export function towerSpecs(s: SeasonState): TowerSpec[] {
  return s.towers.map((t) => ({ kind: t.kind, host: t.host, perks: t.perks.slice(), ref: t.id }));
}

/** Spawn schedule for a release: bugs hatch one after another; hidden ones hatch as what they really are. */
export function spawnsOf(threats: Threat[]): Spawn[] {
  return threats
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((t, i) => ({ at: 0.6 + i * 0.85, building: t.building, kind: t.kind, ref: t.id }));
}

export function releaseSetup(board: Board, s: SeasonState, opts: { visibleOnly?: boolean } = {}): BattleSetup {
  return {
    mode: 'siege',
    towers: towerSpecs(s),
    suites: board.suites,
    walls: s.walls.slice(),
    refactors: { ...s.refactors },
    spawns: spawnsOf(opts.visibleOnly ? s.threats.filter((t) => !t.hidden) : s.threats),
    budget: 1 + s.days,
    timeLimit: 150,
  };
}

/** Folds a finished release into the season. */
export function applyRelease(s0: SeasonState, result: BattleResult): SeasonState {
  const s = clone(s0);
  const before = s.uptime;
  s.uptime = Math.max(0, Math.round((s.uptime - result.uptimeLost) * 10) / 10);
  const escapedAt = new Set(result.escaped.map((x) => x.origin));
  for (const b of Object.keys(s.heat).map(Number)) if (!escapedAt.has(b)) s.heat[b] = Math.max(0, s.heat[b] - 1);
  for (const b of escapedAt) s.heat[b] = Math.min(3, (s.heat[b] ?? 0) + 1);
  s.reports.push({ sprint: s.sprint, result, uptimeBefore: before, uptimeAfter: s.uptime });
  s.days = 0;
  s.threats = [];
  s.phase = s.uptime <= 0 ? 'over' : 'debrief';
  return s;
}

export function nextSprint(board: Board, s0: SeasonState): SeasonState {
  const s = clone(s0);
  if (s.phase === 'over') return s;
  if (s.sprint >= s.sprints || s.uptime <= 0) {
    s.phase = 'over';
    return s;
  }
  s.sprint++;
  s.days = s.daysPerSprint;
  s.phase = 'plan';
  s.threats = rollThreats(board, s);
  return s;
}

export function seasonStars(s: SeasonState): Stars {
  const finished = s.phase === 'over' && s.reports.length >= s.sprints;
  return [finished && s.uptime > 0, finished && s.tickets.every((t) => t.shipped), finished && s.uptime >= 75];
}

export function caughtTotal(s: SeasonState): number {
  return s.reports.reduce((n, r) => n + r.result.caught, 0);
}

export function seasonScore(s: SeasonState): number {
  return Math.round(s.users * (s.uptime / 100)) + 20 * caughtTotal(s);
}

export function threatSummary(threats: Threat[]): { kind: BugKind | '?'; count: number }[] {
  const counts = new Map<BugKind | '?', number>();
  for (const t of threats) {
    const k = t.hidden ? '?' : t.kind;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => (a.kind === '?' ? 1 : b.kind === '?' ? -1 : BUGS[b.kind].damage - BUGS[a.kind].damage));
}

const clone = (s: SeasonState): SeasonState => structuredClone(s);
