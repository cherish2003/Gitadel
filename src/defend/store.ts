import { create } from 'zustand';
import { getEngine } from '../app/store';
import type { ParserPool } from '../analyzer';
import { argsOf, currentOutput, evaluate, type Evaluation } from './engine';
import { LEVELS, levelById } from './levels';
import { stationTargets, type LevelShape } from './shape';
import type { Check, Level, Train, Value } from './types';

export type Stars = [boolean, boolean, boolean];

export interface Draft {
  /** Chosen card per parameter (null = none yet). */
  cards: (number | null)[];
  check: 'returns' | 'throws';
  text: string;
  snapshot: boolean;
}

interface DefendState {
  open: boolean;
  /** null = the campaign map. */
  levelId: string | null;
  trains: Train[];
  draft: Draft;
  result: Evaluation | null;
  /** Number of trains when `result` was computed (later edits make it stale). */
  ran: number;
  selected: number | null;
  showFile: boolean;
  progress: Record<string, Stars>;
  set: (patch: Partial<DefendState>) => void;
}

const KEY = 'gitadel.defend.v1';

function loadProgress(): Record<string, Stars> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Stars>;
  } catch {
    return {};
  }
}

const emptyDraft = (level: Level | undefined): Draft => ({ cards: (level?.params ?? []).map(() => null), check: 'returns', text: '', snapshot: false });

export const useDefend = create<DefendState>((set) => ({
  open: false,
  levelId: null,
  trains: [],
  draft: emptyDraft(undefined),
  result: null,
  ran: 0,
  selected: null,
  showFile: false,
  progress: loadProgress(),
  set: (patch) => set(patch),
}));

// ------------------------------------------------------------------------------------------------ level shapes

let pool: Promise<ParserPool> | null = null;
const shapes = new Map<string, LevelShape>();

/** Parses a level with the browser analyzer (JavaScript grammar only), once. The analyzer loads on first use. */
export async function levelShape(level: Level): Promise<LevelShape> {
  const hit = shapes.get(level.id);
  if (hit) return hit;
  pool ??= Promise.all([import('../analyzer'), import('../analyzer/browser')]).then(([{ ParserPool }, { browserGrammarLoader }]) => ParserPool.create(browserGrammarLoader, ['javascript']));
  const [{ shapeLevel }, ready] = await Promise.all([import('./analyze'), pool]);
  const s = shapeLevel(level, ready);
  shapes.set(level.id, s);
  return s;
}

export const cachedShape = (id: string) => shapes.get(id);

// ------------------------------------------------------------------------------------------------ actions

/** Opens Defend: the campaign map, or straight into a level. Covers the city, so the city's keys are off. */
export function openDefend(levelId?: string) {
  getEngine()?.setKeyboard(false);
  useDefend.getState().set({ open: true });
  if (levelId && levelById(levelId)) startLevel(levelId);
  else useDefend.getState().set({ levelId: null });
}

export function closeDefend() {
  getEngine()?.setKeyboard(true);
  useDefend.getState().set({ open: false });
}

export function startLevel(id: string) {
  const level = levelById(id);
  if (!level) return;
  useDefend.getState().set({ levelId: id, trains: [], draft: emptyDraft(level), result: null, ran: 0, selected: null, showFile: false });
  void levelShape(level);
}

export function toCampaign() {
  useDefend.getState().set({ levelId: null, result: null });
}

/** A level is open once the one before it has at least one star. */
export function unlocked(index: number, progress: Record<string, Stars>): boolean {
  return index === 0 || (progress[LEVELS[index - 1].id] ?? []).some(Boolean);
}

export function pickCard(param: number, card: number) {
  const st = useDefend.getState();
  const cards = st.draft.cards.slice();
  cards[param] = cards[param] === card ? null : card;
  st.set({ draft: { ...st.draft, cards, snapshot: false } });
}

export function setCheck(check: Draft['check']) {
  const st = useDefend.getState();
  st.set({ draft: { ...st.draft, check, snapshot: false } });
}

export function setExpected(text: string) {
  const st = useDefend.getState();
  st.set({ draft: { ...st.draft, text, check: 'returns', snapshot: false } });
}

/** Parses the typed expectation for the level's output type; undefined = not a valid value yet. */
export function parseExpected(level: Level, text: string): Value | undefined {
  const t = text.trim();
  if (!t) return undefined;
  if (level.output === 'number') {
    const n = Number(t.replace(/^€\s*/, '').replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  }
  if (level.output === 'boolean') return t === 'true' ? true : t === 'false' ? false : undefined;
  return t.replace(/^["']|["']$/g, '');
}

const showValue = (v: Value): string => (typeof v === 'string' ? v : JSON.stringify(v));

/** Fills the expectation with what the code returns now: quick, but it approves whatever the code does. */
export function copyOutput() {
  const st = useDefend.getState();
  const level = levelById(st.levelId ?? '');
  const shape = level ? shapes.get(level.id) : undefined;
  if (!level || !shape || st.draft.cards.some((c) => c === null)) return;
  const out = currentOutput(shape.compiled, argsOf(level, st.draft.cards as number[]));
  st.set({ draft: { ...st.draft, check: out.kind, text: out.kind === 'returns' ? showValue(out.value) : '', snapshot: true } });
}

export function draftTrain(level: Level, d: Draft): Train | null {
  if (d.cards.some((c) => c === null)) return null;
  let check: Check;
  if (d.check === 'throws') check = { kind: 'throws' };
  else {
    const v = parseExpected(level, d.text);
    if (v === undefined) return null;
    check = { kind: 'returns', value: v };
  }
  const cards = d.cards as number[];
  return { args: argsOf(level, cards), cards, check, ...(d.snapshot ? { snapshot: true } : {}) };
}

export function addTrain() {
  const st = useDefend.getState();
  const level = levelById(st.levelId ?? '');
  if (!level) return;
  const t = draftTrain(level, st.draft);
  if (!t) return;
  st.set({ trains: [...st.trains, t], draft: { ...st.draft, text: '', snapshot: false } });
}

export function removeTrain(i: number) {
  const st = useDefend.getState();
  st.set({ trains: st.trains.filter((_, k) => k !== i), selected: null });
}

export function selectTrain(i: number | null) {
  useDefend.getState().set({ selected: i });
}

/** The three stars: every goblin caught · every station lit · within budget with no false alarms (or the real bug found). */
export function starsOf(level: Level, shape: LevelShape, ev: Evaluation, trains: number): Stars {
  const defended = ev.goblins.every((g) => g.caughtBy.length > 0);
  const lit = stationTargets(shape).every((t) => (ev.hits[t.line - 1] ?? 0) > 0);
  const third = level.bug ? ev.bugFound : defended && trains <= level.budget && ev.falseAlarms === 0;
  return [defended, lit, third];
}

/** Sends every train down the tracks: on the code, on the correct version and against every goblin. */
export function runTrains() {
  const st = useDefend.getState();
  const level = levelById(st.levelId ?? '');
  const shape = level ? shapes.get(level.id) : undefined;
  if (!level || !shape || !st.trains.length) return;
  const result = evaluate(shape.compiled, st.trains);
  const stars = starsOf(level, shape, result, st.trains.length);
  const best = st.progress[level.id] ?? [false, false, false];
  const merged: Stars = [best[0] || stars[0], best[1] || stars[1], best[2] || stars[2]];
  const progress = { ...st.progress, [level.id]: merged };
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    /* storage unavailable */
  }
  st.set({ result, ran: st.trains.length, selected: null, progress });
}

export function nextLevel(): string | null {
  const id = useDefend.getState().levelId;
  const i = LEVELS.findIndex((l) => l.id === id);
  return i >= 0 && i + 1 < LEVELS.length ? LEVELS[i + 1].id : null;
}
