import { create } from 'zustand';
import type { CityEngine } from '../engine/CityEngine';
import type { Badge, ShotView, TurretView, UnitView } from '../engine/render/battle/BattleLayer';
import { hashString } from '../shared/random';
import { autoPlan } from '../siege/ai';
import { Battle, simulate, type BattleEvent, type BattleResult, type BattleTower } from '../siege/battle';
import { buildBoard, fileName, frontOptions, type Board, type FrontOption } from '../siege/board';
import { BUGS, BUG_KINDS, CARDS, DWELL_TIME, PLAN_CARDS, TICK, TOWERS, type BugKind, type CardId, type ShipMode } from '../siege/content';
import { testPlan } from '../siege/plan';
import { ARMY_POINTS, RAID_SCALE, RAID_TIME, raidDamage, raidSetup, raidStars, weakSpots, type RaidDefense, type WeakSpot } from '../siege/raid';
import {
  applyRelease,
  canPlay,
  cardTargets,
  introducedKind,
  newSeason,
  nextSprint,
  playCard,
  releaseSetup,
  seasonScore,
  seasonStars,
  ship,
  type SeasonState,
  type SprintReport,
  type Stars,
} from '../siege/season';
import { applyFilter } from './actions';
import { sfx } from './sfx';
import { getEngine, useApp } from './store';

export type GameMode = 'siege' | 'raid';
/** Siege: intro → plan ⇄ release → debrief → … → over. Raid: intro → scout → battle → raid-over. */
export type GamePhase = 'intro' | 'plan' | 'release' | 'debrief' | 'over' | 'scout' | 'battle' | 'raid-over';

export interface Forecast {
  spawned: number;
  caught: number;
  escaped: number;
  uptimeLost: number;
  hidden: number;
  /** Threat ids the defenses would stop. */
  caught_ids: number[];
}

export interface LiveStats {
  t: number;
  budget: number;
  uptimeLost: number;
  caught: number;
  escaped: number;
  /** Bugs still to hatch or on the move. */
  left: number;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'bad';
}

export interface Banner {
  id: number;
  glyph: string;
  title: string;
  text: string;
  tone: 'new' | 'info' | 'good' | 'bad';
}

export interface RaidInfo {
  seed: number;
  defense: RaidDefense;
  damage: number;
  stars: Stars;
  result: BattleResult | null;
  spots: WeakSpot[];
  deployed: Partial<Record<BugKind, number>>;
}

export interface GameRecord {
  siege?: { stars: number; score: number; seasons: number };
  raid?: { stars: number; damage: number; raids: number };
}

interface GameStore {
  mode: GameMode | null;
  phase: GamePhase;
  board: Board | null;
  fronts: FrontOption[];
  veteran: boolean;
  season: SeasonState | null;
  /** Planning moves of this sprint, newest last (undo). */
  undo: SeasonState[];
  armed: CardId | null;
  troop: BugKind | null;
  /** Building shown in the info card. */
  focus: number;
  forecast: Forecast | null;
  live: LiveStats | null;
  report: SprintReport | null;
  speed: 1 | 2 | 4;
  paused: boolean;
  raid: RaidInfo | null;
  toast: Toast | null;
  banner: Banner | null;
  /** Breaches so far in this battle (drives the HUD flash). */
  hits: number;
  sound: boolean;
  records: Record<string, GameRecord>;
  set: (patch: Partial<GameStore>) => void;
}

const RECORDS_KEY = 'gitadel.games.v1';
const UNIT_SCALE = 3.3;

function loadRecords(): Record<string, GameRecord> {
  try {
    return JSON.parse(localStorage.getItem(RECORDS_KEY) ?? '{}') as Record<string, GameRecord>;
  } catch {
    return {};
  }
}

export const useGame = create<GameStore>((set) => ({
  mode: null,
  phase: 'intro',
  board: null,
  fronts: [],
  veteran: false,
  season: null,
  undo: [],
  armed: null,
  troop: null,
  focus: -1,
  forecast: null,
  live: null,
  report: null,
  speed: 1,
  paused: false,
  raid: null,
  toast: null,
  banner: null,
  hits: 0,
  sound: sfx.enabled,
  records: loadRecords(),
  set: (patch) => set(patch),
}));

// ------------------------------------------------------------------------------------------------ runtime state

let battle: Battle | null = null;
let acc = 0;
let pointer = { x: -1, y: -1 };
let hotBug = -1;
const lastHit = new Map<number, number>();
const lastFire = new Map<string, number>();
const builtAt = new Map<string, number>();
let turretViews: TurretView[] = [];
let liveTimer = 0;
let lastBreachToast = -9;
let follow = { on: false, timer: 0, goal: '' };
let prevOverlays: ReturnType<typeof useApp.getState>['overlays'] | null = null;
let offTap: (() => void) | null = null;
let offPointer: (() => void) | null = null;
let toastId = 0;

/** The battle being played, if any (read-only use: tests and debugging). */
export const currentBattle = (): Battle | null => battle;

const st = () => useGame.getState();
const now = () => performance.now() / 1000;

export function repoKey(): string {
  const d = useApp.getState().data;
  return d ? `${d.repo.owner}/${d.repo.name}` : '';
}

export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = ++toastId;
  st().set({ toast: { id, text, tone } });
  setTimeout(() => {
    if (st().toast?.id === id) st().set({ toast: null });
  }, 2600);
}

function banner(b: Omit<Banner, 'id'>) {
  st().set({ banner: { ...b, id: ++toastId } });
}

export function toggleSound() {
  const on = !st().sound;
  sfx.setEnabled(on);
  st().set({ sound: on });
  if (on) sfx.play('click');
}

// ------------------------------------------------------------------------------------------------ open / close

function enterGame(mode: GameMode): CityEngine | null {
  const engine = getEngine();
  const app = useApp.getState();
  if (!engine || !app.data || app.status !== 'ready') return null;
  if (st().mode) exitGame();
  // games are played on the city as it is now
  engine.pause();
  if (app.time.commit !== null) engine.setTime(null);
  engine.setFog(false);
  engine.setPuzzleMarkers([]);
  engine.setPuzzleArcs(-1, []);
  app.set({ session: null, trainingOpen: false, interior: null, paletteOpen: false });
  prevOverlays = { ...app.overlays };
  engine.setOverlays({ links: false, actors: false });
  engine.setTapMode(true);
  engine.setKeyboard(true);
  engine.setFrameHook(loop);
  offTap = engine.on('tap', (e) => onTap(e.building, e.x, e.y));
  // a new city replaces the board under the game: end it rather than play on stale data
  const offReady = engine.on('ready', () => exitGame());
  const onMove = (e: PointerEvent) => {
    const r = engine.canvas.getBoundingClientRect();
    pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  engine.canvas.addEventListener('pointermove', onMove);
  offPointer = () => {
    engine.canvas.removeEventListener('pointermove', onMove);
    offReady();
  };
  battle = null;
  turretViews = [];
  lastFire.clear();
  builtAt.clear();
  st().set({ mode, phase: 'intro', fronts: frontOptions(app.data), armed: null, troop: null, focus: -1, forecast: null, live: null, report: null, raid: null, season: null, undo: [], banner: null, paused: false, speed: 1 });
  return engine;
}

export function exitGame() {
  const engine = getEngine();
  battle = null;
  follow.on = false;
  offTap?.();
  offPointer?.();
  offTap = offPointer = null;
  if (engine) {
    engine.setFrameHook(null);
    engine.setTapMode(false);
    engine.setNight(false);
    engine.setTierOverrides(null);
    engine.setGameLinks(null);
    engine.battle?.clear();
    if (prevOverlays) engine.setOverlays(prevOverlays);
    applyFilter();
  }
  prevOverlays = null;
  st().set({ mode: null, phase: 'intro', board: null, season: null, raid: null, armed: null, troop: null, focus: -1, forecast: null, live: null, report: null, banner: null, undo: [] });
}

function setBoard(engine: CityEngine, front?: number): Board {
  const data = useApp.getState().data!;
  const board = buildBoard(data, front);
  engine.setFilter({ only: board.focus });
  engine.fitBuildings([...board.inFront.slice(0, 80), board.townHall], 4);
  st().set({ board });
  return board;
}

function seedFor(kind: string, explicit?: number): number {
  if (explicit !== undefined && Number.isFinite(explicit)) return explicit >>> 0;
  return hashString(`${repoKey()}:${kind}:${Date.now()}:${Math.random()}`);
}

/** Opens Siege on the city: the intro lets the player pick the front and the difficulty. */
export function openSiege(opts: { front?: number; seed?: number; veteran?: boolean; start?: boolean } = {}) {
  const engine = enterGame('siege');
  if (!engine) return;
  const board = setBoard(engine, opts.front);
  st().set({ veteran: opts.veteran ?? false, season: newSeason(board, seedFor('siege', opts.seed), { veteran: opts.veteran ?? false }) });
  refresh();
  if (opts.start) startSeason();
}

export function chooseFront(front: number) {
  const engine = getEngine();
  const g = st();
  if (!engine || !g.mode) return;
  const board = setBoard(engine, front);
  if (g.mode === 'siege') st().set({ season: newSeason(board, seedFor('siege'), { veteran: g.veteran }) });
  else setupRaid(board, seedFor('raid'));
  sfx.play('click');
  refresh();
}

export function setVeteran(on: boolean) {
  const g = st();
  if (!g.board || g.mode !== 'siege') return;
  st().set({ veteran: on, season: newSeason(g.board, seedFor('siege'), { veteran: on }) });
  refresh();
}

export function startSeason() {
  const g = st();
  if (!g.season || !g.board) return;
  st().set({ phase: 'plan', undo: [] });
  const engine = getEngine();
  if (engine) frameThreats(engine, g.board, g.season);
  announceSprint(g.season);
  refresh();
  sfx.play('coin');
}

function announceSprint(s: SeasonState) {
  const intro = introducedKind(s);
  const unlocked = s.veteran ? [] : PLAN_CARDS.filter((c) => CARDS[c].unlock === s.sprint && s.sprint > 1);
  const cards = unlocked.length ? ` New card${unlocked.length > 1 ? 's' : ''}: ${unlocked.map((c) => `${CARDS[c].glyph} ${CARDS[c].name}`).join(', ')}.` : '';
  if (intro) {
    const b = BUGS[intro];
    banner({ glyph: b.glyph, title: `Sprint ${s.sprint}: ${b.name}`, text: `${b.bug}. Hatches in: ${b.habitat.toLowerCase()}. Counter: ${b.counter}.${cards}`, tone: 'new' });
  } else banner({ glyph: '📅', title: `Sprint ${s.sprint} of ${s.sprints}`, text: `${s.days} dev-days. ${s.threats.length} bugs will hatch at the next release.${cards}`, tone: 'info' });
}

// ------------------------------------------------------------------------------------------------ planning

export function armCard(card: CardId | null) {
  const g = st();
  // the end-to-end sentinel has one possible place: the Town Hall
  if (card === 'e2e' && g.board) {
    st().set({ armed: 'e2e', troop: null });
    if (g.phase === 'plan') playArmed(g.board.townHall);
    else if (g.phase === 'release') playLive(g.board.townHall);
    st().set({ armed: null });
    refresh();
    return;
  }
  const next = g.armed === card ? null : card;
  st().set({ armed: next, troop: null });
  if (next) sfx.play('click', { pitch: 1.2 });
  refresh();
}

export function armTroop(kind: BugKind | null) {
  const g = st();
  st().set({ troop: g.troop === kind ? null : kind, armed: null });
  sfx.play('click', { pitch: 1.2 });
  refresh();
}

export function focusBuilding(b: number, fly = false) {
  st().set({ focus: b });
  if (fly && b >= 0) getEngine()?.focus(b);
  refresh();
}

/** A tap on a building, as if the player clicked it in the city (also used by tests). */
export function tapBuilding(b: number) {
  const engine = getEngine();
  const p = b >= 0 ? engine?.buildingScreenPos(b) : null;
  onTap(b, p?.x ?? -1, p?.y ?? -1);
}

function onTap(b: number, x: number, y: number) {
  const g = st();
  if (g.mode === 'siege') {
    if (g.phase === 'plan') {
      if (g.armed && b >= 0) playArmed(b);
      else focusBuilding(b);
    } else if (g.phase === 'release') {
      if (g.armed === 'hotfix') hotfixAt(x, y);
      else if (g.armed && b >= 0) playLive(b);
      else focusBuilding(b);
    } else focusBuilding(b);
  } else if (g.mode === 'raid') {
    if ((g.phase === 'scout' || g.phase === 'battle') && g.troop && b >= 0) deploy(g.troop, b);
    else focusBuilding(b);
  }
}

function playArmed(b: number) {
  const g = st();
  if (!g.board || !g.season || !g.armed) return;
  const card = g.armed;
  const r = playCard(g.board, g.season, card, b);
  if (typeof r === 'string') {
    toast(r, 'bad');
    sfx.play('error');
    return;
  }
  st().set({ season: r, undo: [...g.undo, g.season], focus: b });
  markBuilt(b, card);
  celebrateMove(b, card);
  if (r.days < CARDS[card].cost) st().set({ armed: null });
  refresh();
}

function markBuilt(b: number, card: CardId) {
  if (card === 'types' || card === 'unit' || card === 'integration' || card === 'e2e') builtAt.set(`${card}:${b}`, now());
}

function celebrateMove(b: number, card: CardId) {
  const engine = getEngine();
  const top = engine?.buildingTop(b);
  if (!engine || !top) return;
  const info = CARDS[card];
  engine.battle?.float(top[0], top[1] + 1.2, top[2], `${info.glyph} ${info.name}`, '#ffffff');
  engine.burstAt(top[0], card === 'refactor' ? top[1] * 0.6 : 0.05, top[2], card === 'refactor' || card === 'scout' ? 'sparkle' : 'dust');
  sfx.play(card === 'refactor' || card === 'scout' ? 'star' : 'build');
}

/** Applies the reference planner's moves to this sprint (scripted play: demos and end-to-end tests). Undoable. */
export function autoPlanSprint() {
  const g = st();
  if (!g.board || !g.season || g.phase !== 'plan') return;
  st().set({ season: autoPlan(g.board, g.season), undo: [...g.undo, g.season] });
  refresh();
}

export function undoMove() {
  const g = st();
  const prev = g.undo[g.undo.length - 1];
  if (!prev || g.phase !== 'plan') return;
  st().set({ season: prev, undo: g.undo.slice(0, -1) });
  sfx.play('click', { pitch: 0.8 });
  refresh();
}

export function shipTicket(ticketId: number, mode: ShipMode) {
  const g = st();
  if (!g.board || !g.season) return;
  const r = ship(g.board, g.season, ticketId, mode);
  if (typeof r === 'string') {
    toast(r, 'bad');
    sfx.play('error');
    return;
  }
  st().set({ season: r, undo: [...g.undo, g.season] });
  const t = r.tickets.find((x) => x.id === ticketId)!;
  const engine = getEngine();
  const top = engine?.buildingTop(t.buildings[0]);
  if (engine && top) engine.battle?.float(top[0], top[1] + 1.2, top[2], `+${t.users.toLocaleString()} users`, '#ffd23f', true);
  if (mode === 'clean') builtAt.set(`unit:${t.buildings[0]}`, now());
  sfx.play('coin');
  toast(mode === 'clean' ? 'Shipped with tests: a free unit tower guards it.' : mode === 'quick' ? 'Shipped without tests: fresh bugs will hatch at this release.' : 'Hacked in: more fresh bugs, and the code there is heating up.', mode === 'clean' ? 'good' : 'bad');
  refresh();
}

/** What the next release would do with the current defenses (known threats only). */
function computeForecast(board: Board, s: SeasonState): Forecast {
  const visible = s.threats.filter((t) => !t.hidden);
  const r = simulate(board, releaseSetup(board, s, { visibleOnly: true }));
  const escaped = new Set(r.escaped.map((e) => e.ref));
  const caught = visible.filter((t) => !escaped.has(t.id)).map((t) => t.id);
  return { spawned: visible.length, caught: caught.length, escaped: visible.length - caught.length, uptimeLost: r.uptimeLost, hidden: s.threats.length - visible.length, caught_ids: caught };
}

// ------------------------------------------------------------------------------------------------ release

export function startRelease() {
  const g = st();
  const engine = getEngine();
  if (!engine || !g.board || !g.season || g.phase !== 'plan') return;
  battle = new Battle(g.board, releaseSetup(g.board, g.season));
  acc = 0;
  lastHit.clear();
  st().set({ phase: 'release', armed: null, banner: null, paused: false, hits: 0, live: { t: 0, budget: battle.budget, uptimeLost: 0, caught: 0, escaped: 0, left: g.season.threats.length } });
  engine.setNight(true);
  engine.setGameLinks(null);
  engine.battle?.setBadges([]);
  frameThreats(engine, g.board, g.season);
  follow = { on: true, timer: 0, goal: goalKey(engine) };
  sfx.play('night');
  refresh();
}

/** Closes in on where the bugs hatch and the first file each walks into (the long road to the Town Hall can wait). */
function frameThreats(engine: CityEngine, board: Board, s: SeasonState) {
  const near = new Set<number>();
  for (const t of s.threats) {
    near.add(t.building);
    const hop = board.route(t.building).hops[1];
    if (hop !== undefined && hop !== board.townHall && board.inFront.includes(hop)) near.add(hop);
  }
  if (near.size) engine.fitBuildings([...near], 1);
}

export function setSpeed(speed: 1 | 2 | 4) {
  st().set({ speed });
  sfx.play('click');
}

export function togglePause() {
  st().set({ paused: !st().paused });
}

/** Plays the rest of the battle instantly. */
export function skipBattle() {
  if (!battle) return;
  battle.run();
  battle.events = [];
}

function finishRelease() {
  const g = st();
  const engine = getEngine();
  if (!battle || !g.season || !g.board) return;
  follow.on = false;
  const result = battle.result();
  battle = null;
  const s = applyRelease(g.season, result);
  const report = s.reports[s.reports.length - 1];
  st().set({ season: s, phase: s.phase === 'over' ? 'over' : 'debrief', report, live: null, armed: null, undo: [] });
  engine?.setNight(false);
  engine?.battle?.update(now(), [], []);
  if (s.phase === 'over') finishSeason(s);
  else sfx.play(result.escaped.length === 0 ? 'win' : 'coin');
  refresh();
}

export function continueSeason() {
  const g = st();
  if (!g.season || !g.board) return;
  const s = nextSprint(g.board, g.season);
  if (s.phase === 'over') {
    st().set({ season: s, phase: 'over' });
    finishSeason(s);
  } else {
    st().set({ season: s, phase: 'plan', report: null, undo: [] });
    const engine = getEngine();
    if (engine) frameThreats(engine, g.board, s);
    announceSprint(s);
    sfx.play('coin');
  }
  refresh();
}

function finishSeason(s: SeasonState) {
  const stars = seasonStars(s).filter(Boolean).length;
  const score = seasonScore(s);
  const key = repoKey();
  const records = { ...st().records };
  const prev = records[key]?.siege;
  records[key] = { ...records[key], siege: { stars: Math.max(prev?.stars ?? 0, stars), score: Math.max(prev?.score ?? 0, score), seasons: (prev?.seasons ?? 0) + 1 } };
  saveRecords(records);
  sfx.play(stars > 0 ? 'win' : 'lose');
  for (let i = 0; i < stars; i++) setTimeout(() => sfx.play('star', { pitch: 1 + i * 0.12 }), 500 + i * 380);
}

function saveRecords(records: Record<string, GameRecord>) {
  st().set({ records });
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch {
    /* storage unavailable */
  }
}

export function newSeasonSameCity(veteran = st().veteran) {
  const g = st();
  if (!g.board) return;
  st().set({ veteran, season: newSeason(g.board, seedFor('siege'), { veteran }), phase: 'intro', report: null, undo: [] });
  getEngine()?.setTierOverrides(null);
  refresh();
}

export function seasonPlan(): string {
  const g = st();
  return g.board && g.season ? testPlan(g.board, g.season) : '';
}

function playLive(b: number) {
  const g = st();
  if (!battle || !g.board || !g.season || !g.armed) return;
  const card = g.armed;
  const err = canPlay(g.board, g.season, card, b, battle.budget, true);
  if (err) {
    toast(err, 'bad');
    sfx.play('error');
    return;
  }
  const next = playCard(g.board, g.season, card, b, { live: true }) as SeasonState;
  const cost = CARDS[card].cost;
  let res: string | null = null;
  if (card === 'unit' || card === 'integration' || card === 'e2e') res = battle.build({ kind: card, host: b, perks: [], ref: next.nextId - 1 }, cost);
  else if (card === 'boundary' || card === 'branches' || card === 'regression') res = battle.addPerk(b, card, cost);
  else if (card === 'types') res = battle.addWall(b, cost);
  if (res) {
    toast(res, 'bad');
    sfx.play('error');
    return;
  }
  st().set({ season: next });
  markBuilt(b, card);
  celebrateMove(b, card);
  if (battle.budget < cost) st().set({ armed: null });
  refresh();
}

function hotfixAt(x: number, y: number) {
  const engine = getEngine();
  if (!battle || !engine) return;
  const id = nearestBug(engine, x, y);
  if (id < 0) {
    toast('Tap right on a bug to hotfix it', 'info');
    return;
  }
  const err = battle.hotfix(id);
  if (err) {
    toast(err, 'bad');
    sfx.play('error');
    return;
  }
  if (battle.budget < 1) st().set({ armed: null });
}

function nearestBug(engine: CityEngine, x: number, y: number): number {
  if (!battle || x < 0) return -1;
  let best = -1;
  let bestD = 34 * 34;
  for (const bug of battle.bugs) {
    if (bug.phase !== 'walk' && bug.phase !== 'hatch' && bug.phase !== 'dwell') continue;
    const p = engine.worldToScreen(bug.x, 0.4 * BUGS[bug.kind].scale * UNIT_SCALE, bug.z);
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = bug.id;
    }
  }
  return best;
}

// ------------------------------------------------------------------------------------------------ raid

function setupRaid(board: Board, seed: number) {
  const { setup, defense } = raidSetup(board, seed);
  battle = new Battle(board, setup);
  acc = 0;
  lastHit.clear();
  st().set({ raid: { seed, defense, damage: 0, stars: [false, false, false], result: null, spots: [], deployed: {} }, hits: 0, live: { t: 0, budget: battle.budget, uptimeLost: 0, caught: 0, escaped: 0, left: 0 } });
}

export function openRaid(opts: { front?: number; seed?: number; start?: boolean } = {}) {
  const engine = enterGame('raid');
  if (!engine) return;
  const board = setBoard(engine, opts.front);
  setupRaid(board, seedFor('raid', opts.seed));
  refresh();
  if (opts.start) startRaidScout();
}

export function startRaidScout() {
  st().set({ phase: 'scout', troop: 'imp' });
  banner({ glyph: '🗡️', title: 'Raid', text: `Pick a troop, then tap a file in the district to send it in. Find where the tests are thin. ${ARMY_POINTS} army points, ${RAID_TIME} seconds.`, tone: 'info' });
  sfx.play('coin');
  refresh();
}

function deploy(kind: BugKind, b: number) {
  const g = st();
  if (!battle || !g.board || !g.raid) return;
  if (!g.board.inFront.includes(b)) {
    toast('Send troops into the files of this district', 'bad');
    sfx.play('error');
    return;
  }
  const err = battle.deploy(kind, b);
  if (err) {
    toast(err, 'bad');
    sfx.play('error');
    return;
  }
  const deployed = { ...g.raid.deployed, [kind]: (g.raid.deployed[kind] ?? 0) + 1 };
  st().set({ raid: { ...g.raid, deployed }, focus: b, ...(g.phase === 'scout' ? { phase: 'battle' as const, banner: null } : {}) });
  if (g.phase === 'scout') getEngine()?.setNight(true);
  const cheapest = Math.min(...BUG_KINDS.map((k) => BUGS[k].armyCost));
  if (battle.budget < BUGS[kind].armyCost) st().set({ troop: battle.budget >= cheapest ? 'imp' : null });
  refresh();
}

function finishRaid() {
  const g = st();
  if (!battle || !g.raid || !g.board) return;
  const result = battle.result();
  const damage = raidDamage(result);
  const stars = raidStars(damage);
  const spots = weakSpots(g.board, g.raid.defense, result);
  battle = null;
  st().set({ phase: 'raid-over', raid: { ...g.raid, damage, stars, result, spots }, live: null, troop: null });
  const key = repoKey();
  const records = { ...st().records };
  const prev = records[key]?.raid;
  const n = stars.filter(Boolean).length;
  records[key] = { ...records[key], raid: { stars: Math.max(prev?.stars ?? 0, n), damage: Math.max(prev?.damage ?? 0, damage), raids: (prev?.raids ?? 0) + 1 } };
  saveRecords(records);
  getEngine()?.setNight(false);
  getEngine()?.battle?.update(now(), [], []);
  sfx.play(n > 0 ? 'win' : 'lose');
  for (let i = 0; i < n; i++) setTimeout(() => sfx.play('star', { pitch: 1 + i * 0.12 }), 500 + i * 380);
  refresh();
}

export function raidAgain() {
  const g = st();
  if (!g.board) return;
  setupRaid(g.board, seedFor('raid'));
  st().set({ phase: 'scout', troop: 'imp' });
  refresh();
}

// ------------------------------------------------------------------------------------------------ the frame loop

function muzzle(engine: CityEngine, t: BattleTower): [number, number, number] {
  const top = engine.buildingTop(t.host) ?? [t.x, 0, t.z];
  const s = useApp.getState().data!.files.size[t.host];
  if (t.kind === 'unit') return [top[0] + 0.28 * s, top[1] + 0.85, top[2] - 0.28 * s];
  if (t.kind === 'integration') return [top[0] - 0.28 * s, top[1] + 0.35, top[2] + 0.28 * s];
  if (t.kind === 'e2e') return [top[0], top[1] + 1.2, top[2]];
  return [top[0], top[1] + 0.3, top[2]];
}

function loop(dt: number) {
  const engine = getEngine();
  const layer = engine?.battle;
  if (!engine || !layer) return;
  const g = st();
  const t = now();
  const running = battle && (g.phase === 'release' || g.phase === 'battle');
  // the battle waits while the player reads code inside a building
  const reading = useApp.getState().interior !== null;
  if (running && !g.paused && !reading) {
    acc += dt * g.speed;
    let steps = 0;
    while (acc >= TICK && steps < 80 && !battle!.done) {
      battle!.step();
      acc -= TICK;
      steps++;
    }
    if (battle!.done) acc = 0;
    drain(engine, t);
  }
  if (!running) {
    animateTurrets(t);
    layer.update(t, [], []);
    return;
  }
  const b = battle!;
  const alpha = g.paused || reading ? 1 : Math.min(1, acc / TICK);
  hotBug = g.armed === 'hotfix' ? nearestBug(engine, pointer.x, pointer.y) : -1;
  const units: UnitView[] = [];
  for (const bug of b.bugs) {
    if (bug.phase === 'dead' || bug.phase === 'out') continue;
    const phase = bug.phase === 'hatch' ? 0 : bug.phase === 'dwell' ? 2 : 1;
    units.push({
      id: bug.id,
      kind: BUG_KINDS.indexOf(bug.kind),
      x: bug.px + (bug.x - bug.px) * alpha,
      z: bug.pz + (bug.z - bug.pz) * alpha,
      heading: bug.heading,
      scale: BUGS[bug.kind].scale * UNIT_SCALE,
      hp: bug.hp / bug.maxHp,
      phase,
      k: bug.phase === 'hatch' ? 1 - bug.timer / bug.hatch : bug.phase === 'dwell' ? 1 - bug.timer / DWELL_TIME : 0,
      flash: Math.max(0, 1 - (t - (lastHit.get(bug.id) ?? -9)) / 0.18),
      hot: bug.id === hotBug,
    });
  }
  const towers = new Map(b.towers.map((x) => [x.id, x]));
  const shots: ShotView[] = [];
  const simT = b.t + alpha * TICK;
  for (const shot of b.shots) {
    if (shot.done) continue;
    const tower = towers.get(shot.tower);
    if (!tower) continue;
    const bug = b.bugs[shot.bug];
    const tx = shot.miss ? shot.tx : bug.x;
    const tz = shot.miss ? shot.tz : bug.z;
    const k = Math.max(0, Math.min(1, (simT - shot.t0) / Math.max(0.01, shot.t1 - shot.t0)));
    shots.push({ kind: shot.projectile === 'arrow' ? 0 : shot.projectile === 'ball' ? 1 : 2, from: muzzle(engine, tower), to: [tx, shot.miss ? 0.05 : 0.35 * UNIT_SCALE, tz], k });
  }
  animateTurrets(t);
  layer.update(t, units, shots);
  followAction(engine, units, dt);
  liveTimer += dt;
  if (liveTimer > 0.1 || b.done) {
    liveTimer = 0;
    const r = b.result();
    st().set({ live: { t: b.t, budget: b.budget, uptimeLost: b.uptimeLost, caught: r.caught + r.hotfixes, escaped: r.escaped.length, left: b.active + b.pendingSpawns } });
    if (g.mode === 'raid' && g.raid) {
      const damage = raidDamage(b);
      if (damage !== g.raid.damage) {
        const stars = raidStars(damage);
        stars.forEach((on, i) => {
          if (on && !g.raid!.stars[i]) sfx.play('star', { pitch: 1 + i * 0.12 });
        });
        st().set({ raid: { ...g.raid, damage, stars } });
      }
    }
  }
  if (b.done) {
    if (g.mode === 'siege') finishRelease();
    else finishRaid();
  }
}

/**
 * Keeps the bugs in frame during a Siege release: every two seconds the camera eases toward the walking bugs. As soon
 * as the player pans or zooms, it stops for the rest of the battle.
 */
function followAction(engine: CityEngine, units: UnitView[], dt: number) {
  if (!follow.on) return;
  if (goalKey(engine) !== follow.goal) {
    follow.on = false;
    return;
  }
  follow.timer += dt;
  if (follow.timer < 2 || !units.length) return;
  follow.timer = 0;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const u of units) {
    if (u.phase === 2) continue;
    x0 = Math.min(x0, u.x);
    z0 = Math.min(z0, u.z);
    x1 = Math.max(x1, u.x);
    z1 = Math.max(z1, u.z);
  }
  if (!Number.isFinite(x0)) return;
  const aspect = engine.iso.width / Math.max(1, engine.iso.height);
  const view = Math.max(26, Math.max(z1 - z0, (x1 - x0) / aspect) * 1.5 + 10);
  engine.iso.flyTo((x0 + x1) / 2, (z0 + z1) / 2, Math.max(view, engine.iso.goal.viewSize * 0.85));
  follow.goal = goalKey(engine);
}

const goalKey = (engine: CityEngine) => {
  const g = engine.iso.goal;
  return `${g.x.toFixed(3)}|${g.z.toFixed(3)}|${g.viewSize.toFixed(3)}`;
};

function animateTurrets(t: number) {
  for (const v of turretViews) {
    const key = `${v.kind}:${v.host}`;
    const built = builtAt.get(key);
    v.build = built === undefined ? 1 : Math.min(1, (t - built) / 0.7);
    v.recoil = Math.max(0, 1 - (t - (lastFire.get(key) ?? -9)) / 0.16);
  }
}

function drain(engine: CityEngine, t: number) {
  if (!battle) return;
  const events = battle.events;
  battle.events = [];
  const layer = engine.battle!;
  const towerKey = new Map(battle.towers.map((x) => [x.id, `${x.kind}:${x.host}`]));
  const g = st();
  for (const e of events as BattleEvent[]) {
    switch (e.type) {
      case 'spawn': {
        const top = engine.buildingTop(e.building);
        if (top) engine.burstAt(top[0], 0.05, top[2], 'dust', 0.6);
        sfx.play('spawn', { pitch: 0.8 + (BUG_KINDS.indexOf(e.kind) % 3) * 0.15 });
        break;
      }
      case 'fire': {
        const key = towerKey.get(e.tower);
        if (key) lastFire.set(key, t);
        sfx.play(e.projectile === 'ball' ? 'cannon' : e.projectile === 'bolt' ? 'zap' : 'shoot', { gain: 0.8 });
        break;
      }
      case 'hit':
        lastHit.set(e.bug, t);
        if (e.strong) layer.float(e.x, 1.2, e.z, `-${Math.round(e.damage)}`, '#ffd23f');
        sfx.play('hit');
        break;
      case 'miss':
        layer.float(e.x, 0.8, e.z, 'flaky miss', '#9ca3af');
        break;
      case 'kill': {
        engine.burstAt(e.x, 0.4, e.z, 'sparkle', 1);
        const text = e.by === 'hotfix' ? '⚡ hotfixed' : e.willRevive ? '💀 …it twitches' : e.kind === 'zombie' && e.by === 'unit' ? '📌 pinned' : '✓ caught';
        layer.float(e.x, 1.0, e.z, text, e.by === 'hotfix' ? '#ffd23f' : e.willRevive ? '#a3e635' : '#4ade80');
        sfx.play('kill', { pitch: 0.9 + Math.random() * 0.2 });
        break;
      }
      case 'revive':
        engine.burstAt(e.x, 0.1, e.z, 'dust', 1.2);
        layer.float(e.x, 1.2, e.z, 'REGRESSION! It is back', '#a3e635', true);
        sfx.play('revive');
        break;
      case 'split': {
        const top = engine.buildingTop(e.building);
        if (top) {
          layer.float(top[0], top[1] + 1.4, top[2], 'RIPPLE! The break spreads', '#cbd5e1', true);
          engine.burstAt(top[0], 0.05, top[2], 'dust', 1.4);
        }
        sfx.play('ripple');
        break;
      }
      case 'blocked':
        engine.burstAt(e.x, 0.4, e.z, 'sparkle', 1.2);
        layer.float(e.x, 1.1, e.z, '🛡️ blocked by types', '#5eead4');
        sfx.play('block');
        break;
      case 'breach': {
        const th = engine.buildingTop(battle.board.townHall);
        if (th) {
          const lost = g.mode === 'raid' ? `-${Math.round(e.damage * RAID_SCALE)}% production` : `-${e.damage}% uptime`;
          layer.float(th[0], th[1] + 1.6, th[2], `${BUGS[e.kind].glyph} ${lost}`, '#f87171', true);
          engine.burstAt(th[0], th[1] * 0.7, th[2], 'fire', 1.2);
          engine.burstAt(th[0], th[1] * 0.9, th[2], 'smoke', 1);
        }
        engine.shake(Math.min(1.2, 0.35 + e.damage / 12));
        sfx.play('breach', { gain: Math.min(1, 0.5 + e.damage / 16) });
        st().set({ hits: st().hits + 1 });
        if (t - lastBreachToast > 1.4) {
          lastBreachToast = t;
          const where = fileName(battle.board.data, e.origin);
          toast(g.mode === 'raid' ? `💥 ${BUGS[e.kind].name} from ${where} hit production!` : `${BUGS[e.kind].glyph} ${BUGS[e.kind].name} from ${where} reached production: −${e.damage}% uptime`, g.mode === 'raid' ? 'good' : 'bad');
        }
        break;
      }
      case 'build':
        sfx.play('build');
        break;
      case 'hotfix':
        engine.burstAt(e.x, 2.5, e.z, 'sparkle', 1.6);
        sfx.play('hotfix');
        break;
      case 'deploy':
        sfx.play('deploy');
        break;
      default:
        break;
    }
  }
}

// ------------------------------------------------------------------------------------------------ visuals

/** Recomputes everything drawn on the city for the current game state. */
export function refresh() {
  const engine = getEngine();
  const g = st();
  const board = g.board;
  if (!engine || !board || !g.mode) return;
  const data = board.data;
  const layer = engine.battle;

  // forecast (planning only)
  let forecast: Forecast | null = null;
  if (g.mode === 'siege' && g.season && g.phase === 'plan') forecast = computeForecast(board, g.season);
  if (forecast !== g.forecast) st().set({ forecast });

  // defenses on the roofs
  const views: TurretView[] = [];
  const perkColor = (p: string) => CARDS[p as CardId]?.color ?? '#ffffff';
  if (g.mode === 'siege' && g.season) {
    for (const t of g.season.towers) views.push({ host: t.host, kind: t.kind, perks: t.perks.map(perkColor) });
    for (const w of g.season.walls) views.push({ host: w, kind: 'types' });
  } else if (g.mode === 'raid' && g.raid) {
    for (const t of g.raid.defense.towers) views.push({ host: t.host, kind: t.kind, perks: t.perks.map(perkColor) });
    for (const w of g.raid.defense.walls) views.push({ host: w, kind: 'types' });
  }
  turretViews = views;
  animateTurrets(now());
  layer?.setTurrets(turretViews);

  // threat badges: red = nothing stops them yet, amber = some, green = all (per the forecast); blue = defenses only
  const badges: Badge[] = [];
  const guardText = new Map<number, string>();
  const addGuard = (b: number, glyph: string) => guardText.set(b, (guardText.get(b) ?? '') + glyph);
  const defense = g.mode === 'siege' ? (g.season ? { towers: g.season.towers, walls: g.season.walls } : null) : g.raid?.defense ?? null;
  for (const t of defense?.towers ?? []) {
    if (t.kind === 'e2e') continue;
    addGuard(t.host, (t.kind === 'unit' ? '🏹' : '💣') + t.perks.map((p) => CARDS[p].glyph).join(''));
  }
  for (const w of defense?.walls ?? []) addGuard(w, '🛡️');
  const planning = (g.mode === 'siege' && g.phase === 'plan') || (g.mode === 'raid' && (g.phase === 'scout' || g.phase === 'intro'));
  if (g.mode === 'siege' && g.season && g.phase === 'plan') {
    const by = new Map<number, typeof g.season.threats>();
    for (const t of g.season.threats) by.set(t.building, [...(by.get(t.building) ?? []), t]);
    const caught = new Set(forecast?.caught_ids ?? []);
    for (const [b, list] of by) {
      const counts = new Map<string, number>();
      for (const t of list) {
        const glyph = t.hidden ? '?' : BUGS[t.kind].glyph;
        counts.set(glyph, (counts.get(glyph) ?? 0) + 1);
      }
      const visible = list.filter((t) => !t.hidden);
      const stopped = visible.filter((t) => caught.has(t.id)).length;
      const tone: Badge['tone'] = !visible.length ? 'hidden' : stopped === visible.length ? 'covered' : stopped > 0 ? 'partial' : 'threat';
      badges.push({ building: b, items: [...counts.entries()], tone, guards: guardText.get(b) });
      guardText.delete(b);
    }
  }
  if (planning) for (const [b, guards] of guardText) badges.push({ building: b, items: [], guards, tone: 'defense' });
  layer?.setBadges(badges);

  // routes, coverage rings and arcs
  const routes: { points: [number, number][]; color: string; width?: number }[] = [];
  const rings: { x: number; z: number; radius: number; color: string }[] = [];
  const arcs: { from: [number, number, number]; to: [number, number, number]; color: string; width?: number }[] = [];
  const routeOf = (b: number) => {
    const r = board.route(b);
    const pts: [number, number][] = [];
    for (let i = 0; i < r.xs.length; i++) pts.push([r.xs[i], r.zs[i]]);
    return pts;
  };
  if (g.mode === 'siege' && g.season && g.phase === 'plan') {
    for (const b of new Set(g.season.threats.map((t) => t.building))) routes.push({ points: routeOf(b), color: b === g.focus ? '#ffe14d' : '#ff2a2a', width: b === g.focus ? 0.3 : 0.2 });
  }
  if (g.mode === 'raid' && g.focus >= 0 && board.inFront.includes(g.focus) && (g.phase === 'scout' || g.phase === 'battle')) routes.push({ points: routeOf(g.focus), color: '#ffe14d', width: 0.26 });
  if (g.focus >= 0) {
    const towers = g.mode === 'siege' ? (g.season?.towers ?? []) : (g.raid?.defense.towers ?? []);
    const [cx, cz] = board.center(g.focus);
    const s = data.files.size[g.focus];
    for (const t of towers.filter((x) => x.host === g.focus)) {
      rings.push({ x: cx, z: cz, radius: s / 2 + TOWERS[t.kind].zone, color: t.kind === 'integration' ? '#ff5d5d' : '#4fd1ff' });
      if (t.kind === 'integration') {
        const top = engine.buildingTop(g.focus)!;
        for (const d of board.imports(g.focus).slice(0, 12)) {
          const dt = engine.buildingTop(d);
          if (dt) arcs.push({ from: [top[0], top[1] + 0.3, top[2]], to: [dt[0], dt[1] + 0.2, dt[2]], color: '#ff8a8a', width: 0.06 });
        }
      }
    }
    for (const suite of board.suites.filter((x) => x.host === g.focus || x.covers.includes(g.focus))) {
      const from = engine.buildingTop(suite.host);
      for (const c of suite.host === g.focus ? suite.covers : [g.focus]) {
        const to = engine.buildingTop(c);
        if (from && to) arcs.push({ from: [from[0], from[1] + 0.3, from[2]], to: [to[0], to[1] + 0.2, to[2]], color: '#4fd1ff', width: 0.05 });
      }
    }
  }
  engine.setGameLinks(g.phase === 'release' || g.phase === 'battle' ? { rings } : { routes, rings, arcs });

  // condition: bugs that got through set their files on fire; refactors heal; production burns as uptime drops
  const tiers = new Map<number, number>();
  if (g.mode === 'siege' && g.season) {
    for (const [b, h] of Object.entries(g.season.heat)) if (h > 0) tiers.set(Number(b), Math.max(data.files.tier[Number(b)], h >= 2 ? 4 : 3));
    for (const [b, n] of Object.entries(g.season.refactors)) {
      const i = Number(b);
      if (!tiers.has(i)) tiers.set(i, Math.max(0, data.files.tier[i] - 2 * n));
    }
    const up = g.season.uptime;
    if (up < 75) tiers.set(board.townHall, up < 40 ? 4 : 3);
  }
  engine.setTierOverrides(tiers);
}

/** Files a card can be played on now (to hint valid targets in the HUD). */
export function targetsOf(card: CardId): number[] {
  const g = st();
  return g.board && g.season ? cardTargets(g.board, g.season, card) : [];
}

export const fileLabel = (b: number) => {
  const d = useApp.getState().data;
  return d && b >= 0 ? fileName(d, b) : '';
};
