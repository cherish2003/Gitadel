import type { DebtKind, FileRole } from '../../contract';

/**
 * The visual language of the city, as data. Tune the city's look here without touching rendering code.
 * docs/visual-language.md documents every rule in this file.
 */

// ------------------------------------------------------------------------------------------------ archetypes
export const ARCHETYPES = [
  'townhall',
  'keep',
  'house',
  'workshop',
  'hall',
  'tower',
  'utility',
  'library',
  'storage',
  'barracks',
  'tradingpost',
  'warehouse',
  'tombstone',
] as const;
export type Archetype = (typeof ARCHETYPES)[number];
export const ARCHETYPE_INDEX = Object.fromEntries(ARCHETYPES.map((a, i) => [a, i])) as Record<Archetype, number>;

export const ARCHETYPE_LABEL: Record<Archetype, string> = {
  townhall: 'Town Hall',
  keep: 'Keep',
  house: 'House',
  workshop: 'Workshop',
  hall: 'Great Hall',
  tower: 'Defense Tower',
  utility: 'Utility',
  library: 'Library',
  storage: 'Storage',
  barracks: 'Barracks',
  tradingpost: 'Trading Post',
  warehouse: 'Warehouse Yard',
  tombstone: 'Tombstone',
};

export const ROLE_LABEL: Record<FileRole, string> = {
  entry: 'Entry point',
  source: 'Source',
  test: 'Test',
  config: 'Config',
  docs: 'Docs',
  asset: 'Asset',
  build: 'Build / CI',
  manifest: 'Dependency manifest',
  vendored: 'Vendored',
  generated: 'Generated',
};

export const ROLES: readonly FileRole[] = ['entry', 'source', 'test', 'config', 'docs', 'asset', 'build', 'manifest', 'vendored', 'generated'];
export const ROLE_INDEX = Object.fromEntries(ROLES.map((r, i) => [r, i])) as Record<FileRole, number>;

/** Footprint (tiles per side) from lines of code. */
export function footprintFor(role: FileRole, loc: number): number {
  switch (role) {
    case 'config':
    case 'manifest':
    case 'asset':
      return 2;
    case 'docs':
    case 'build':
    case 'test':
      return loc < 400 ? 2 : 3;
    case 'entry':
      return loc < 600 ? 3 : 4;
    default:
      return loc < 150 ? 2 : loc < 600 ? 3 : 4;
  }
}

export function archetypeFor(role: FileRole, size: number): Archetype {
  switch (role) {
    case 'entry':
      return 'keep';
    case 'source':
      return size <= 2 ? 'house' : size === 3 ? 'workshop' : 'hall';
    case 'test':
      return 'tower';
    case 'config':
      return 'utility';
    case 'docs':
      return 'library';
    case 'asset':
      return 'storage';
    case 'build':
      return 'barracks';
    case 'manifest':
      return 'tradingpost';
    case 'vendored':
    case 'generated':
      return 'warehouse';
  }
}

/** Number of storeys from size and complexity. */
export function floorsFor(loc: number, complexity: number): number {
  const f = 1 + Math.round(1.5 * Math.log2(1 + loc / 80) + Math.min(2, complexity / 150));
  return Math.max(1, Math.min(9, f));
}

// ------------------------------------------------------------------------------------------------ maturity / level
export const MAX_LEVEL = 10;

/**
 * Maturity → level 1..10. A file matures with commits (it has been worked on), age (it has survived) and
 * stability (it is not being rewritten right now).
 */
export function levelFor(commits: number, ageDays: number, stability: number): number {
  const m = 0.45 * Math.min(1, Math.log(1 + commits) / Math.log(81)) + 0.35 * Math.min(1, ageDays / 730) + 0.2 * stability;
  return Math.max(1, Math.min(MAX_LEVEL, 1 + Math.round(9 * m)));
}

/** Material band per building level. */
export const LEVEL_BANDS = [
  { levels: [1, 2], name: 'Wood & thatch', wall: '#a8784a', roof: '#c9a45c', trim: '#6b4a2b', base: '#8a7a62' },
  { levels: [3, 4], name: 'Stone', wall: '#b9b2a6', roof: '#c0563f', trim: '#6f6a62', base: '#8d877d' },
  { levels: [5, 6], name: 'Brick & tile', wall: '#c4704f', roof: '#3f6fb3', trim: '#e4d6b5', base: '#9a8f80' },
  { levels: [7, 8], name: 'Reinforced stone', wall: '#8f97a3', roof: '#2f4f8f', trim: '#d9b24c', base: '#6c7280' },
  { levels: [9, 10], name: 'Royal', wall: '#efe9de', roof: '#6b3fa0', trim: '#f2c230', base: '#b8aea0' },
] as const;

export function bandFor(level: number): number {
  return Math.min(4, Math.max(0, Math.floor((level - 1) / 2)));
}

// ------------------------------------------------------------------------------------------------ debt
export const DEBT_TIERS = [
  { name: 'Pristine', min: 0, color: '#4caf50', look: 'Bright paint, tidy garden' },
  { name: 'Worn', min: 20, color: '#c0ca33', look: 'Faded paint, grime and moss at the base' },
  { name: 'Cracked', min: 40, color: '#ffb300', look: 'Cracked walls, missing roof tiles' },
  { name: 'Failing', min: 60, color: '#f4511e', look: 'Scaffolding, tarp on the roof, smoke' },
  { name: 'Critical', min: 80, color: '#b71c1c', look: 'On fire, partially collapsed, rubble' },
] as const;

export function tierFor(score: number): number {
  return score >= 80 ? 4 : score >= 60 ? 3 : score >= 40 ? 2 : score >= 20 ? 1 : 0;
}

export const DEBT_KIND_LABEL: Record<DebtKind, string> = {
  complexity: 'Complexity',
  duplication: 'Duplication',
  todos: 'TODO / FIXME',
  lint: 'Lint issues',
  outdatedDeps: 'Outdated dependencies',
  missingTests: 'Missing tests',
  smells: 'Code smells',
};

/** Symptom bits: each debt kind has a readable visual symptom. */
export const SYMPTOMS = [
  { bit: 0, kind: 'complexity', min: 50, minTier: 2, label: 'Structural cracks', visual: 'crack decals on the walls' },
  { bit: 1, kind: 'complexity', min: 65, minTier: 3, label: 'Leaning', visual: 'the building tilts' },
  { bit: 2, kind: 'duplication', min: 50, minTier: 1, label: 'Clone shacks', visual: 'identical shacks bolted on' },
  { bit: 3, kind: 'todos', min: 40, minTier: 1, label: 'Warning boards', visual: 'hanging TODO signs' },
  { bit: 4, kind: 'outdatedDeps', min: 55, minTier: 1, label: 'Rusted fittings', visual: 'rusted trim and pipes' },
  { bit: 5, kind: 'lint', min: 50, minTier: 1, label: 'Weeds & litter', visual: 'weeds around the base' },
  { bit: 6, kind: 'missingTests', min: 60, minTier: 0, label: 'Unguarded', visual: 'no shield emblem' },
  { bit: 7, kind: 'smells', min: 60, minTier: 2, label: 'Patched roof', visual: 'holes and patches in the roof' },
] as const satisfies readonly { bit: number; kind: DebtKind; min: number; minTier: number; label: string; visual: string }[];

export const SYMPTOM_GUARDED = 1 << 8;

export function exposureLevel(exposure: number): number {
  return Math.max(0, Math.min(1, (exposure - 25) / 45));
}

// ------------------------------------------------------------------------------------------------ colours
export const ARCHETYPE_ACCENT: Record<Archetype, string> = {
  townhall: '#d4a017',
  keep: '#c0392b',
  house: '#c0563f',
  workshop: '#8e5a2b',
  hall: '#a0362b',
  tower: '#2e6fd1',
  utility: '#2f9e6e',
  library: '#7a3fb0',
  storage: '#d9a441',
  barracks: '#9b2c2c',
  tradingpost: '#1f9aa0',
  warehouse: '#7d8288',
  tombstone: '#9aa0a6',
};

export const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Go: '#00add8',
  'Go Module': '#00add8',
  Python: '#3572a5',
  Java: '#b07219',
  Kotlin: '#a97bff',
  Rust: '#dea584',
  'C#': '#178600',
  'C++': '#f34b7d',
  C: '#8a8a8a',
  Ruby: '#701516',
  PHP: '#4f5d95',
  Swift: '#f05138',
  Dart: '#00b4ab',
  Scala: '#c22d40',
  Elixir: '#6e4a7e',
  Vue: '#41b883',
  Svelte: '#ff3e00',
  CSS: '#563d7c',
  SCSS: '#c6538c',
  HTML: '#e34c26',
  Markdown: '#4a78c2',
  YAML: '#cb171e',
  JSON: '#8a8f98',
  TOML: '#9c4221',
  XML: '#0060ac',
  HCL: '#844fba',
  Shell: '#89e051',
  Dockerfile: '#384d54',
  Makefile: '#427819',
  'Protocol Buffer': '#6a8caf',
  SVG: '#ff9900',
  Text: '#b0b0b0',
  Binary: '#7f7f7f',
};

export function languageColor(language: string): string {
  return LANGUAGE_COLORS[language] ?? '#9e9e9e';
}

/** Deterministic, well-separated banner colour for a contributor index. */
export function contributorColor(index: number): string {
  const hue = (index * 137.508) % 360;
  const sat = 62 + (index % 3) * 10;
  const light = 48 + ((index >> 2) % 3) * 7;
  return hslToHex(hue, sat, light);
}

export function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}
