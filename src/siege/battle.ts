import { pointAt, type Board, type Route, type Suite } from './board';
import { BUGS, DWELL_TIME, HATCH_TIME, REVIVE_TIME, TICK, TOWERS, pinsZombie, towerDamage, type BugKind, type Perk, type TowerKind } from './content';

export interface TowerSpec {
  kind: 'unit' | 'integration' | 'e2e';
  host: number;
  perks: Perk[];
  /** Id of the placed tower in the season (for reports). */
  ref?: number;
}

export interface Spawn {
  at: number;
  building: number;
  kind: BugKind;
  /** Threat id in the season. */
  ref?: number;
}

export interface BattleSetup {
  mode: 'siege' | 'raid';
  towers: TowerSpec[];
  suites: Suite[];
  walls: number[];
  refactors: Record<number, number>;
  spawns: Spawn[];
  /** Siege: on-call points for live moves. Raid: army points for troops. */
  budget: number;
  timeLimit: number;
}

export interface BattleTower {
  id: number;
  kind: TowerKind;
  host: number;
  perks: Perk[];
  ref?: number;
  /** Origins whose bugs it can shoot; null = any (the end-to-end sentinel). */
  covers: Set<number> | null;
  x: number;
  z: number;
  cooldown: number;
  shots: number;
  readyAt: number;
  kills: number;
}

export type BugPhase = 'hatch' | 'walk' | 'dwell' | 'dead' | 'out';

export interface BugState {
  id: number;
  kind: BugKind;
  origin: number;
  route: Route;
  hp: number;
  maxHp: number;
  dist: number;
  seg: number;
  /** Index (into route.hops) of the next building to reach. */
  hop: number;
  phase: BugPhase;
  timer: number;
  /** Total hatch time (for the hatching animation). */
  hatch: number;
  x: number;
  z: number;
  /** Position at the previous tick (for render interpolation). */
  px: number;
  pz: number;
  heading: number;
  revived: boolean;
  reviveAt: number;
  splits: number;
  incoming: number;
  bornAt: number;
  ref?: number;
  /** Split off a Ripple Golem at an importer. */
  ripple: boolean;
  killedBy?: TowerKind | 'hotfix' | 'types';
}

export interface Shot {
  id: number;
  tower: number;
  bug: number;
  t0: number;
  t1: number;
  damage: number;
  miss: boolean;
  projectile: 'arrow' | 'ball' | 'bolt';
  /** Where the shot lands when it misses. */
  tx: number;
  tz: number;
  done: boolean;
}

export type BattleEvent =
  | { type: 'spawn'; t: number; bug: number; kind: BugKind; building: number }
  | { type: 'fire'; t: number; tower: number; bug: number; shot: number; projectile: Shot['projectile']; miss: boolean }
  | { type: 'hit'; t: number; bug: number; damage: number; x: number; z: number; strong: boolean }
  | { type: 'miss'; t: number; tower: number; x: number; z: number }
  | { type: 'kill'; t: number; bug: number; kind: BugKind; by: NonNullable<BugState['killedBy']>; x: number; z: number; willRevive: boolean }
  | { type: 'revive'; t: number; bug: number; x: number; z: number }
  | { type: 'split'; t: number; bug: number; parent: number; building: number }
  | { type: 'blocked'; t: number; bug: number; building: number; x: number; z: number }
  | { type: 'enter'; t: number; bug: number; building: number }
  | { type: 'breach'; t: number; bug: number; kind: BugKind; damage: number; origin: number }
  | { type: 'build'; t: number; tower: number }
  | { type: 'hotfix'; t: number; bug: number; x: number; z: number }
  | { type: 'deploy'; t: number; bug: number; kind: BugKind; building: number }
  | { type: 'end'; t: number };

export interface EscapedBug {
  bug: number;
  kind: BugKind;
  origin: number;
  hops: number[];
  ref?: number;
  ripple: boolean;
}

export interface BattleResult {
  spawned: number;
  /** Stopped by tests or type walls. */
  caught: number;
  blocked: number;
  hotfixes: number;
  escaped: EscapedBug[];
  uptimeLost: number;
  byKind: Record<BugKind, { spawned: number; caught: number; escaped: number }>;
  kills: { tower: number; ref?: number; kind: TowerKind; host: number; count: number }[];
  duration: number;
  budgetLeft: number;
}

const ALIVE: ReadonlySet<BugPhase> = new Set(['hatch', 'walk', 'dwell']);
const MAX_SPLITS = 2;
/** Tiles around a building where bugs slow down to their own pace. */
const SLOW_ZONE = 4;
/** Seconds a bug needs for the open road between two buildings, however long it is. */
const EXPRESS_TIME = 3.5;

/**
 * The release, as a deterministic fixed-step simulation. Bugs hatch in their file, walk through the files that
 * import it to the Town Hall, and towers shoot them when their tests run the bug's code and the bug is close.
 */
export class Battle {
  readonly board: Board;
  readonly setup: BattleSetup;
  t = 0;
  tick = 0;
  budget: number;
  bugs: BugState[] = [];
  towers: BattleTower[] = [];
  shots: Shot[] = [];
  /** Appended as things happen; consumers drain it. */
  events: BattleEvent[] = [];
  uptimeLost = 0;
  done = false;
  private pending: Spawn[];
  private walls: Set<number>;
  private nextTower = 1;
  private nextShot = 1;

  constructor(board: Board, setup: BattleSetup) {
    this.board = board;
    this.setup = setup;
    this.budget = setup.budget;
    this.walls = new Set(setup.walls);
    this.pending = setup.spawns.slice().sort((a, b) => a.at - b.at || (a.ref ?? 0) - (b.ref ?? 0));
    for (const s of setup.suites) this.addTower('suite', s.host, [], new Set(s.covers), undefined, 0);
    for (const t of setup.towers) this.addTower(t.kind, t.host, t.perks.slice(), this.coversOf(t.kind, t.host), t.ref, 0);
  }

  // ---------------------------------------------------------------------------------------------- setup helpers

  private coversOf(kind: TowerKind, host: number): Set<number> | null {
    if (kind === 'e2e') return null;
    if (kind === 'integration') return new Set([host, ...this.board.imports(host)]);
    return new Set([host]);
  }

  private addTower(kind: TowerKind, host: number, perks: Perk[], covers: Set<number> | null, ref: number | undefined, readyAt: number): BattleTower {
    const [cx, cz] = this.board.center(host);
    const s = this.board.data.files.size[host];
    const off = kind === 'integration' ? -0.28 : kind === 'unit' ? 0.28 : 0;
    const tower: BattleTower = { id: this.nextTower++, kind, host, perks, ref, covers, x: cx + off * s, z: cz - off * s, cooldown: 0, shots: 0, readyAt, kills: 0 };
    this.towers.push(tower);
    return tower;
  }

  private spawn(kind: BugKind, building: number, opts: { ref?: number; ripple?: boolean; hatch?: number } = {}): BugState {
    const route = this.board.route(building);
    const r = this.setup.refactors[building] ?? 0;
    const maxHp = Math.round(BUGS[kind].hp * Math.pow(0.7, r));
    const p = pointAt(route, 0);
    const bug: BugState = {
      id: this.bugs.length,
      kind,
      origin: building,
      route,
      hp: maxHp,
      maxHp,
      dist: 0,
      seg: 0,
      hop: 1,
      phase: 'hatch',
      timer: opts.hatch ?? HATCH_TIME,
      hatch: opts.hatch ?? HATCH_TIME,
      x: p.x,
      z: p.z,
      px: p.x,
      pz: p.z,
      heading: p.heading,
      revived: false,
      reviveAt: 0,
      splits: 0,
      incoming: 0,
      bornAt: this.t,
      ref: opts.ref,
      ripple: opts.ripple ?? false,
    };
    this.bugs.push(bug);
    this.events.push({ type: 'spawn', t: this.t, bug: bug.id, kind, building });
    return bug;
  }

  // ---------------------------------------------------------------------------------------------- live moves

  /** Zaps a bug (siege). Returns an error message or null. */
  hotfix(bugId: number, cost = 1): string | null {
    const bug = this.bugs[bugId];
    if (!bug || !ALIVE.has(bug.phase)) return 'That bug is gone';
    if (this.budget < cost) return 'No on-call points left';
    this.budget -= cost;
    this.events.push({ type: 'hotfix', t: this.t, bug: bug.id, x: bug.x, z: bug.z });
    this.kill(bug, 'hotfix', true);
    return null;
  }

  /** Builds a tower mid-battle; it needs a moment before it fires. */
  build(spec: TowerSpec, cost: number): string | null {
    if (this.budget < cost) return 'Not enough on-call points';
    this.budget -= cost;
    const t = this.addTower(spec.kind, spec.host, spec.perks.slice(), this.coversOf(spec.kind, spec.host), spec.ref, this.t + 0.8);
    this.events.push({ type: 'build', t: this.t, tower: t.id });
    return null;
  }

  addPerk(host: number, perk: Perk, cost: number): string | null {
    const tower = this.towers.find((t) => t.kind === 'unit' && t.host === host);
    if (!tower) return 'No unit tower there';
    if (this.budget < cost) return 'Not enough on-call points';
    this.budget -= cost;
    if (!tower.perks.includes(perk)) tower.perks.push(perk);
    return null;
  }

  addWall(host: number, cost: number): string | null {
    if (this.budget < cost) return 'Not enough on-call points';
    this.budget -= cost;
    this.walls.add(host);
    return null;
  }

  /** Raid: sends a troop into a file. */
  deploy(kind: BugKind, building: number): string | null {
    const cost = BUGS[kind].armyCost;
    if (this.budget < cost) return 'Not enough army points';
    if (this.done) return 'The raid is over';
    this.budget -= cost;
    const bug = this.spawn(kind, building, { hatch: 0.8 });
    this.events.push({ type: 'deploy', t: this.t, bug: bug.id, kind, building });
    return null;
  }

  // ---------------------------------------------------------------------------------------------- simulation

  get active(): number {
    let n = 0;
    for (const b of this.bugs) if (ALIVE.has(b.phase) || b.reviveAt > 0) n++;
    return n;
  }

  get pendingSpawns(): number {
    return this.pending.length;
  }

  step(): void {
    if (this.done) return;
    this.t = Math.round((this.t + TICK) * 1000) / 1000;
    this.tick++;
    while (this.pending.length && this.pending[0].at <= this.t) {
      const s = this.pending.shift()!;
      this.spawn(s.kind, s.building, { ref: s.ref });
    }
    for (const bug of this.bugs) this.moveBug(bug);
    for (const tower of this.towers) this.aim(tower);
    for (const shot of this.shots) if (!shot.done && this.t >= shot.t1) this.land(shot);
    if (this.tick % 40 === 0) this.shots = this.shots.filter((s) => !s.done);
    this.checkEnd();
  }

  /** Runs to the end (forecasts, tests, skipping). */
  run(maxSeconds = 600): BattleResult {
    const limit = Math.ceil(maxSeconds / TICK);
    for (let i = 0; i < limit && !this.done; i++) this.step();
    return this.result();
  }

  private moveBug(bug: BugState) {
    bug.px = bug.x;
    bug.pz = bug.z;
    switch (bug.phase) {
      case 'hatch':
        bug.timer -= TICK;
        if (bug.timer <= 0) {
          if (bug.kind === 'wraith' && this.walls.has(bug.origin)) {
            bug.phase = 'dead';
            bug.killedBy = 'types';
            this.events.push({ type: 'blocked', t: this.t, bug: bug.id, building: bug.origin, x: bug.x, z: bug.z });
          } else bug.phase = 'walk';
        }
        return;
      case 'dwell':
        bug.timer -= TICK;
        if (bug.timer <= 0) bug.phase = 'walk';
        return;
      case 'dead':
        if (bug.reviveAt > 0 && this.t >= bug.reviveAt) {
          bug.reviveAt = 0;
          bug.revived = true;
          bug.hp = Math.round(bug.maxHp * 0.5);
          bug.incoming = 0;
          bug.killedBy = undefined;
          bug.phase = 'walk';
          this.events.push({ type: 'revive', t: this.t, bug: bug.id, x: bug.x, z: bug.z });
        }
        return;
      case 'out':
        return;
      case 'walk': {
        const r = bug.route;
        bug.dist += this.speedOf(bug) * TICK;
        const target = r.hopAt[bug.hop];
        let arrived = false;
        if (bug.dist >= target) {
          bug.dist = target;
          arrived = true;
        }
        const p = pointAt(r, bug.dist, bug.seg);
        bug.x = p.x;
        bug.z = p.z;
        bug.seg = p.seg;
        bug.heading = p.heading;
        if (!arrived) return;
        const building = r.hops[bug.hop];
        if (bug.hop === r.hops.length - 1) {
          bug.phase = 'out';
          const damage = BUGS[bug.kind].damage;
          this.uptimeLost += damage;
          this.events.push({ type: 'breach', t: this.t, bug: bug.id, kind: bug.kind, damage, origin: bug.origin });
          return;
        }
        bug.hop++;
        bug.phase = 'dwell';
        bug.timer = DWELL_TIME;
        this.events.push({ type: 'enter', t: this.t, bug: bug.id, building });
        if (bug.kind === 'golem' && bug.splits < MAX_SPLITS) {
          bug.splits++;
          const imp = this.spawn('imp', building, { hatch: 0.6, ripple: true });
          this.events.push({ type: 'split', t: this.t, bug: imp.id, parent: bug.id, building });
        }
      }
    }
  }

  /**
   * Bugs walk at their own pace near buildings (where the fighting happens) and rush along the roads in between,
   * so a leg between two buildings takes a few seconds whatever the size of the city.
   */
  private speedOf(bug: BugState): number {
    const r = bug.route;
    const base = BUGS[bug.kind].speed;
    const from = r.hops[bug.hop - 1];
    const to = r.hops[bug.hop];
    const near =
      this.board.distanceTo(from, bug.x, bug.z) <= SLOW_ZONE ||
      this.board.distanceTo(to, bug.x, bug.z) <= (to === this.board.townHall ? TOWERS.e2e.zone + 0.5 : SLOW_ZONE);
    if (near) return base;
    const leg = r.hopAt[bug.hop] - r.hopAt[bug.hop - 1];
    return Math.max(base * 3, leg / EXPRESS_TIME);
  }

  private inZone(tower: BattleTower, bug: BugState): boolean {
    const zone = TOWERS[tower.kind].zone;
    if (tower.kind === 'e2e') return this.board.distanceTo(this.board.townHall, bug.x, bug.z) <= zone;
    if (this.board.distanceTo(bug.origin, bug.x, bug.z) <= zone) return true;
    return tower.kind === 'integration' && this.board.distanceTo(tower.host, bug.x, bug.z) <= zone;
  }

  private aim(tower: BattleTower) {
    if (this.t < tower.readyAt) return;
    if (tower.cooldown > 0) tower.cooldown -= TICK;
    if (tower.cooldown > 1e-9) return;
    let target: BugState | null = null;
    let best = -Infinity;
    for (const bug of this.bugs) {
      if (!ALIVE.has(bug.phase) || bug.hp - bug.incoming <= 0) continue;
      if (tower.covers && !tower.covers.has(bug.origin)) continue;
      // a regression the old tests missed once slips past them again: only a pinned test, an integration or an e2e test sees it
      if (bug.revived && !(tower.kind === 'integration' || tower.kind === 'e2e' || pinsZombie(tower.kind, tower.perks))) continue;
      if (!this.inZone(tower, bug)) continue;
      const progress = bug.dist / Math.max(1, bug.route.length);
      if (progress > best) {
        best = progress;
        target = bug;
      }
    }
    if (!target) return;
    const stats = TOWERS[tower.kind];
    const miss = tower.kind === 'e2e' && tower.shots % 2 === 1;
    const damage = towerDamage(tower.kind, tower.perks, target.kind);
    const d = Math.hypot(target.x - tower.x, target.z - tower.z);
    const shot: Shot = {
      id: this.nextShot++,
      tower: tower.id,
      bug: target.id,
      t0: this.t,
      t1: this.t + Math.max(0.08, d / stats.speed),
      damage,
      miss,
      projectile: stats.projectile,
      tx: target.x + (miss ? 0.9 : 0),
      tz: target.z + (miss ? -0.6 : 0),
      done: false,
    };
    if (!miss) target.incoming += damage;
    tower.shots++;
    tower.cooldown = stats.every;
    this.shots.push(shot);
    this.events.push({ type: 'fire', t: this.t, tower: tower.id, bug: target.id, shot: shot.id, projectile: shot.projectile, miss });
  }

  private land(shot: Shot) {
    shot.done = true;
    const bug = this.bugs[shot.bug];
    if (shot.miss) {
      this.events.push({ type: 'miss', t: this.t, tower: shot.tower, x: shot.tx, z: shot.tz });
      return;
    }
    bug.incoming = Math.max(0, bug.incoming - shot.damage);
    if (!ALIVE.has(bug.phase)) return;
    bug.hp -= shot.damage;
    const tower = this.towers.find((t) => t.id === shot.tower)!;
    this.events.push({ type: 'hit', t: this.t, bug: bug.id, damage: shot.damage, x: bug.x, z: bug.z, strong: shot.damage > TOWERS[tower.kind].damage * 1.2 });
    if (bug.hp <= 0) {
      tower.kills++;
      this.kill(bug, tower.kind, pinsZombie(tower.kind, tower.perks));
    }
  }

  private kill(bug: BugState, by: NonNullable<BugState['killedBy']>, pinned: boolean) {
    bug.hp = 0;
    bug.phase = 'dead';
    bug.killedBy = by;
    const willRevive = bug.kind === 'zombie' && !bug.revived && !pinned;
    bug.reviveAt = willRevive ? this.t + REVIVE_TIME : 0;
    this.events.push({ type: 'kill', t: this.t, bug: bug.id, kind: bug.kind, by, x: bug.x, z: bug.z, willRevive });
  }

  private checkEnd() {
    const busy = this.active > 0 || this.shots.some((s) => !s.done);
    let over: boolean;
    if (this.setup.mode === 'raid') {
      const cheapest = 1;
      over = this.t >= this.setup.timeLimit || (!busy && this.budget < cheapest && this.pending.length === 0 && this.bugs.length > 0);
    } else over = this.t >= this.setup.timeLimit || (!busy && this.pending.length === 0);
    if (over) {
      this.done = true;
      this.events.push({ type: 'end', t: this.t });
    }
  }

  result(): BattleResult {
    const byKind = {} as BattleResult['byKind'];
    for (const k of Object.keys(BUGS) as BugKind[]) byKind[k] = { spawned: 0, caught: 0, escaped: 0 };
    let caught = 0;
    let blocked = 0;
    let hotfixes = 0;
    const escaped: EscapedBug[] = [];
    for (const bug of this.bugs) {
      const k = byKind[bug.kind];
      k.spawned++;
      if (bug.phase === 'out') {
        k.escaped++;
        escaped.push({ bug: bug.id, kind: bug.kind, origin: bug.origin, hops: bug.route.hops, ref: bug.ref, ripple: bug.ripple });
      } else if (bug.phase === 'dead' && bug.reviveAt === 0) {
        if (bug.killedBy === 'hotfix') hotfixes++;
        else {
          caught++;
          k.caught++;
          if (bug.killedBy === 'types') blocked++;
        }
      }
    }
    return {
      spawned: this.bugs.length,
      caught,
      blocked,
      hotfixes,
      escaped,
      uptimeLost: this.uptimeLost,
      byKind,
      kills: this.towers.filter((t) => t.kills > 0).map((t) => ({ tower: t.id, ref: t.ref, kind: t.kind, host: t.host, count: t.kills })),
      duration: this.t,
      budgetLeft: this.budget,
    };
  }
}

/** Plays a setup to the end without anyone intervening. */
export function simulate(board: Board, setup: BattleSetup): BattleResult {
  return new Battle(board, setup).run();
}
