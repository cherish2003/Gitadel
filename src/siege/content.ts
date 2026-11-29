/**
 * Siege content as data: the bugs that attack the city, the defenses that stop them and the rules that decide
 * who beats whom. Every number here is a game rule; every rule mirrors a real engineering fact (see docs/siege.md).
 */

export type BugKind = 'imp' | 'flipper' | 'wraith' | 'golem' | 'zombie';
export const BUG_KINDS: readonly BugKind[] = ['imp', 'flipper', 'wraith', 'golem', 'zombie'];
/** Campaign order: each sprint of a first season introduces the next kind. */
export const CURRICULUM: readonly BugKind[] = BUG_KINDS;

export interface BugInfo {
  kind: BugKind;
  name: string;
  short: string;
  glyph: string;
  color: string;
  hp: number;
  /** Tiles per second. */
  speed: number;
  /** Uptime percentage lost when it reaches the Town Hall. */
  damage: number;
  /** Render scale. */
  scale: number;
  /** Raid troop cost. */
  armyCost: number;
  /** The real bug class it stands for. */
  bug: string;
  example: string;
  habitat: string;
  counter: string;
  lesson: string;
}

export const BUGS: Record<BugKind, BugInfo> = {
  imp: {
    kind: 'imp',
    name: 'Off-by-one Imp',
    short: 'Imp',
    glyph: '🐜',
    color: '#ff9f1c',
    hp: 30,
    speed: 2.3,
    damage: 3,
    scale: 0.85,
    armyCost: 1,
    bug: 'Off-by-one and boundary errors',
    example: 'for (let i = 0; i <= items.length; i++)',
    habitat: 'Big files full of loops, indexes and range checks',
    counter: 'Unit test with the Boundary perk (double damage)',
    lesson: 'Test the edges: 0, 1, the last item, one past the end. That is where off-by-one bugs live.',
  },
  flipper: {
    kind: 'flipper',
    name: 'Logic Flipper',
    short: 'Flipper',
    glyph: '🦂',
    color: '#b45cff',
    hp: 50,
    speed: 1.7,
    damage: 4,
    scale: 0.95,
    armyCost: 2,
    bug: 'Wrong or inverted conditions',
    example: 'if (total > 50) where it should be total >= 50',
    habitat: 'Complex code with many branches',
    counter: 'Unit test with the Branches perk (double damage)',
    lesson: 'One test per branch. A condition nobody tested both ways can be flipped without anyone noticing.',
  },
  wraith: {
    kind: 'wraith',
    name: 'Null Wraith',
    short: 'Wraith',
    glyph: '👻',
    color: '#7fe7ff',
    hp: 45,
    speed: 2.0,
    damage: 4,
    scale: 0.95,
    armyCost: 2,
    bug: 'Null and undefined values nobody expected',
    example: 'user.address.city → TypeError: cannot read properties of undefined',
    habitat: 'Dynamically typed code (JavaScript, Python, Ruby…)',
    counter: 'Type wall: types and input validation stop it at the door',
    lesson: 'Types and validation at the boundary stop a whole class of bugs before any test has to.',
  },
  golem: {
    kind: 'golem',
    name: 'Ripple Golem',
    short: 'Golem',
    glyph: '🗿',
    color: '#9aa4b2',
    hp: 160,
    speed: 0.95,
    damage: 9,
    scale: 1.55,
    armyCost: 4,
    bug: 'Breaking change in a module many others import',
    example: 'formatPrice(cents) quietly becomes formatPrice(euros)',
    habitat: 'Modules with many importers (high fan-in)',
    counter: 'Integration test (double damage). Unit tests barely scratch it.',
    lesson: "A module's own unit tests still pass after it breaks its callers. Only tests that run the callers with it catch that.",
  },
  zombie: {
    kind: 'zombie',
    name: 'Regression Zombie',
    short: 'Zombie',
    glyph: '🧟',
    color: '#7ccf4f',
    hp: 60,
    speed: 1.3,
    damage: 5,
    scale: 1.05,
    armyCost: 3,
    bug: 'An old bug that comes back',
    example: 'The date bug fixed in March is back in May',
    habitat: 'Hot spots that change all the time (high churn)',
    counter: 'Unit test with the Regression perk: it stays dead',
    lesson: 'When you fix a bug, pin it with a test. Without one, the next change can bring it back.',
  },
};

// ------------------------------------------------------------------------------------------------ defenses

export type TowerKind = 'unit' | 'integration' | 'e2e' | 'suite';
export type Perk = 'boundary' | 'branches' | 'regression';
export const PERKS: readonly Perk[] = ['boundary', 'branches', 'regression'];

export interface TowerStats {
  /** Seconds between shots. */
  every: number;
  damage: number;
  projectile: 'arrow' | 'ball' | 'bolt';
  /** Projectile speed in tiles per second. */
  speed: number;
  /** Engagement radius around the buildings it watches, in tiles. */
  zone: number;
}

export const TOWERS: Record<TowerKind, TowerStats> = {
  unit: { every: 0.6, damage: 12, projectile: 'arrow', speed: 16, zone: 3.4 },
  integration: { every: 1.4, damage: 30, projectile: 'ball', speed: 10, zone: 3.4 },
  e2e: { every: 1.0, damage: 40, projectile: 'bolt', speed: 30, zone: 5 },
  /** A test file that already exists in the repository. */
  suite: { every: 0.8, damage: 10, projectile: 'arrow', speed: 18, zone: 3.4 },
};

/** Damage one shot deals to one bug kind. */
export function towerDamage(kind: TowerKind, perks: readonly Perk[], bug: BugKind): number {
  const base = TOWERS[kind].damage + (kind === 'unit' ? 4 * perks.length : 0);
  return Math.round(base * matchup(kind, perks, bug) * 10) / 10;
}

export function matchup(kind: TowerKind, perks: readonly Perk[], bug: BugKind): number {
  if (kind === 'e2e') return 1;
  if (kind === 'integration') return bug === 'golem' ? 2 : 1;
  const has = (p: Perk) => kind === 'unit' && perks.includes(p);
  switch (bug) {
    case 'imp':
      return has('boundary') ? 2 : 1;
    case 'flipper':
      return has('branches') ? 2 : 0.6;
    case 'wraith':
      return 0.75;
    case 'golem':
      return 0.25;
    case 'zombie':
      return has('regression') ? 1.5 : 1;
  }
}

/** A zombie killed by a regression-pinned unit test stays dead. */
export const pinsZombie = (kind: TowerKind, perks: readonly Perk[]) => kind === 'unit' && perks.includes('regression');

export type CardId = 'unit' | 'integration' | 'e2e' | 'types' | 'refactor' | 'scout' | 'boundary' | 'branches' | 'regression' | 'hotfix';

export interface CardInfo {
  id: CardId;
  name: string;
  glyph: string;
  cost: number;
  color: string;
  /** What the card targets when played. */
  target: 'building' | 'townhall' | 'tower' | 'hidden' | 'bug';
  /** Campaign sprint in which it unlocks. */
  unlock: number;
  /** Usable during a release (paid with on-call points). */
  live: boolean;
  does: string;
  lesson: string;
}

export const CARDS: Record<CardId, CardInfo> = {
  unit: {
    id: 'unit',
    name: 'Unit test',
    glyph: '🏹',
    cost: 1,
    color: '#3d8bfd',
    target: 'building',
    unlock: 1,
    live: true,
    does: 'Archer tower on a file. Shoots bugs born in that file while they are nearby. Weak against Golems.',
    lesson: 'Unit tests are cheap and fast, but they only see the code of one file.',
  },
  boundary: {
    id: 'boundary',
    name: 'Boundary perk',
    glyph: '📏',
    cost: 1,
    color: '#ff9f1c',
    target: 'tower',
    unlock: 1,
    live: true,
    does: 'Teach a unit tower the edge cases: double damage against Imps.',
    lesson: 'Boundary values (0, 1, last, one past the end) catch off-by-one bugs.',
  },
  branches: {
    id: 'branches',
    name: 'Branches perk',
    glyph: '🔀',
    cost: 1,
    color: '#b45cff',
    target: 'tower',
    unlock: 2,
    live: true,
    does: 'One test per branch: double damage against Flippers.',
    lesson: 'Branch coverage: every if tested both ways.',
  },
  types: {
    id: 'types',
    name: 'Type wall',
    glyph: '🛡️',
    cost: 2,
    color: '#2ec4b6',
    target: 'building',
    unlock: 3,
    live: true,
    does: 'Types and input validation around a file: Wraiths born there never get out.',
    lesson: 'Static types and validation at the boundary remove whole classes of bugs.',
  },
  integration: {
    id: 'integration',
    name: 'Integration test',
    glyph: '💣',
    cost: 2,
    color: '#ff5d5d',
    target: 'building',
    unlock: 4,
    live: true,
    does: 'Cannon on a file. Shoots bugs born in it or in any file it imports. Double damage against Golems.',
    lesson: 'Integration tests run modules together, so they catch the breaking changes between them.',
  },
  regression: {
    id: 'regression',
    name: 'Regression perk',
    glyph: '📌',
    cost: 1,
    color: '#7ccf4f',
    target: 'tower',
    unlock: 5,
    live: true,
    does: 'Pin fixed bugs with a test: Zombies it kills stay dead (and take 1.5× damage).',
    lesson: 'Every fixed bug deserves a test that fails if it ever comes back.',
  },
  e2e: {
    id: 'e2e',
    name: 'End-to-end test',
    glyph: '🔮',
    cost: 3,
    color: '#22d3ee',
    target: 'townhall',
    unlock: 2,
    live: true,
    does: 'Sentinel at the Town Hall: hits any bug that reaches it, hard, but every second shot misses (flaky).',
    lesson: 'End-to-end tests catch anything, late, slowly and flakily. A last line, not the first.',
  },
  refactor: {
    id: 'refactor',
    name: 'Refactor',
    glyph: '🔧',
    cost: 2,
    color: '#f4c430',
    target: 'building',
    unlock: 1,
    live: false,
    does: 'Pay down the debt of a file: fewer bugs hatch there from now on, and they hatch weaker.',
    lesson: 'Simpler code breeds fewer bugs. Refactoring is an investment that pays every sprint after.',
  },
  scout: {
    id: 'scout',
    name: 'Code review',
    glyph: '🔍',
    cost: 1,
    color: '#a3e635',
    target: 'hidden',
    unlock: 2,
    live: false,
    does: 'Review a file with hidden threats (?) to learn exactly what will hatch there.',
    lesson: 'Reading code before it ships turns unknown risk into known risk.',
  },
  hotfix: {
    id: 'hotfix',
    name: 'Hotfix',
    glyph: '⚡',
    cost: 1,
    color: '#ffd23f',
    target: 'bug',
    unlock: 1,
    live: true,
    does: 'During a release: zap one bug you can see. Costs on-call points.',
    lesson: 'Hotfixes work, but every one of them is a bug your tests should have caught.',
  },
};

export const PLAN_CARDS: readonly CardId[] = ['unit', 'boundary', 'branches', 'types', 'integration', 'regression', 'e2e', 'refactor', 'scout'];
export const LIVE_CARDS: readonly CardId[] = ['hotfix', 'unit', 'boundary', 'branches', 'types', 'integration', 'regression', 'e2e'];

export const SHIP_MODES = {
  clean: { name: 'Clean', cost: 3, glyph: '✨', does: 'Ship it with tests: a free unit tower on the file it touches.' },
  quick: { name: 'Quick', cost: 2, glyph: '🏃', does: 'Ship it without tests: +1 fresh bug per touched file in this release.' },
  hack: { name: 'Hack', cost: 1, glyph: '🩹', does: 'Ship a hack: +2 fresh bugs per touched file, and the debt there heats up.' },
} as const;
export type ShipMode = keyof typeof SHIP_MODES;

/** Seconds a bug needs to hatch at its file before it starts walking. */
export const HATCH_TIME = 1.4;
/** Seconds a bug lingers inside each importer on its way to the Town Hall. */
export const DWELL_TIME = 0.6;
/** Seconds before a killed (unpinned) zombie rises again. */
export const REVIVE_TIME = 1.5;
/** Fixed simulation step in seconds (20 Hz). */
export const TICK = 0.05;
