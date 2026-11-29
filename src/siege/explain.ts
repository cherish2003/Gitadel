import type { EscapedBug } from './battle';
import { fileName, type Board, type Suite } from './board';
import type { BugKind, Perk } from './content';

export interface Defenses {
  towers: { kind: 'unit' | 'integration' | 'e2e'; host: number; perks: Perk[] }[];
  walls: number[];
}

export interface Coverage {
  unit: { perks: Perk[] } | null;
  /** Integration towers on the file or on files that import it. */
  integration: number[];
  suites: Suite[];
  wall: boolean;
  e2e: boolean;
}

/** Every defense that can stop a bug born in file `b`. */
export function coverageOf(board: Board, d: Defenses, b: number): Coverage {
  const unit = d.towers.find((t) => t.kind === 'unit' && t.host === b);
  return {
    unit: unit ? { perks: unit.perks } : null,
    integration: d.towers.filter((t) => t.kind === 'integration' && (t.host === b || board.imports(t.host).includes(b))).map((t) => t.host),
    suites: board.suites.filter((s) => s.covers.includes(b)),
    wall: d.walls.includes(b),
    e2e: d.towers.some((t) => t.kind === 'e2e'),
  };
}

const PERK_FOR: Partial<Record<BugKind, Perk>> = { imp: 'boundary', flipper: 'branches', zombie: 'regression' };

/** Why a bug reached production, in one sentence that points at the fix. */
export function whyEscaped(board: Board, d: Defenses, e: EscapedBug): string {
  const data = board.data;
  const file = fileName(data, e.origin);
  if (e.ripple) return `It rippled out of ${file} when a Golem broke a module it imports: callers of a broken API break too.`;
  const c = coverageOf(board, d, e.origin);
  if (!c.unit && !c.integration.length && !c.suites.length && !(e.kind === 'wraith' && c.wall)) return `Nothing tests ${file}: no tower could even aim at it.`;
  const perk = PERK_FOR[e.kind];
  switch (e.kind) {
    case 'imp':
      if (!c.unit) return `Only tests from other files reach ${file}. A unit test on it, with the Boundary perk, hits much harder.`;
      if (perk && !c.unit.perks.includes(perk)) return `The unit tests in ${file} never try the edges. The Boundary perk doubles their damage on Imps.`;
      return `Too many bugs hatched in ${file} at once for its tests. Refactor it so fewer hatch.`;
    case 'flipper':
      if (!c.unit || !c.unit.perks.includes('branches')) return `No test in ${file} takes both sides of its conditions. A unit test with the Branches perk would.`;
      return `${file} is complex enough to out-run its tests. Refactoring it weakens what hatches there.`;
    case 'wraith':
      return `Nothing in ${file} checks for null or undefined. A type wall keeps Wraiths in.`;
    case 'golem':
      if (!c.integration.length) return `${file}'s own tests still pass after it breaks its callers. Only an integration test catches a Ripple Golem.`;
      return `The Golem was too tough for the integration tests around ${file}. Add another, or a sentinel at the Town Hall.`;
    case 'zombie':
      if (!c.unit || !c.unit.perks.includes('regression')) return `It came back after the first kill. Pin it with a unit test with the Regression perk.`;
      return `It slipped out of ${file} before its pinned test caught it twice.`;
  }
}
