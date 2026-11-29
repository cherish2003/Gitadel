import type { BlastRadiusPuzzle, BugHuntPuzzle, Puzzle } from '../contract';
import type { CityData } from '../engine/data/types';
import type { MarkerTone } from '../engine/render/puzzleMarkers';
import {
  HINTS_FOR,
  MAX_GUESSES,
  dailyIndex,
  judgeBugGuess,
  recordResult,
  repoKey,
  saveProfile,
  scoreBlastRadius,
  scoreBugHunt,
  shareText,
  type HintId,
} from '../game';
import { applyFilter, enterBuilding, exitBuilding, selectFloor, selectStation } from './actions';
import { loadPuzzles } from './puzzles';
import { getEngine, useApp, type PuzzleSession } from './store';

const indexes = new WeakMap<CityData, Map<string, number>>();

/** Building index of a file id in the loaded city (-1 when unknown). */
export function buildingOf(fileId: string): number {
  const data = useApp.getState().data;
  if (!data) return -1;
  let m = indexes.get(data);
  if (!m) indexes.set(data, (m = new Map(data.files.ids.map((id, i) => [id, i]))));
  return m.get(fileId) ?? -1;
}

const session = () => useApp.getState().session;
const update = (patch: Partial<PuzzleSession>) => {
  const s = session();
  if (s) useApp.getState().set({ session: { ...s, ...patch } });
};

export function probesLeft(s: PuzzleSession): number {
  return s.puzzle.kind === 'blast-radius' ? Math.max(0, s.puzzle.blastRadius.probes - s.probes.length) : 0;
}

/** Loads (once per city) the puzzles: the backend's PuzzleSet or generated ones. */
export async function ensurePuzzles(): Promise<Puzzle[]> {
  const st = useApp.getState();
  const data = st.data;
  if (!data) return [];
  if (st.training.status === 'ready') return st.training.puzzles;
  if (st.training.status !== 'loading') st.set({ training: { ...st.training, status: 'loading' } });
  try {
    const r = await loadPuzzles(data);
    if (useApp.getState().data !== data) return [];
    useApp.getState().set({ training: { status: 'ready', puzzles: r.puzzles, source: r.source, warnings: r.warnings } });
    return r.puzzles;
  } catch (err) {
    useApp.getState().set({ training: { status: 'error', puzzles: [], warnings: [], error: (err as Error).message } });
    return [];
  }
}

export async function openTraining() {
  useApp.getState().set({ trainingOpen: true, paletteOpen: false });
  await ensurePuzzles();
}

export function closeTraining() {
  useApp.getState().set({ trainingOpen: false });
}

/** Today's puzzle for this city (the same for everyone on the same day). */
export function dailyPuzzle(): Puzzle | null {
  const { data, training } = useApp.getState();
  if (!data || !training.puzzles.length) return null;
  return training.puzzles[dailyIndex(training.puzzles.length, repoKey(data))];
}

/** Starts a puzzle by id ('daily' for today's). The city is reset to HEAD with nothing selected. */
export async function startPuzzle(id: string) {
  const puzzles = await ensurePuzzles();
  const data = useApp.getState().data;
  const p = id === 'daily' ? dailyPuzzle() : puzzles.find((x) => x.id === id);
  if (!data || !p) return;
  const engine = getEngine();
  if (useApp.getState().interior) exitBuilding();
  engine?.pause();
  engine?.setTime(null);
  engine?.select(null);
  engine?.selectDistrict(null);
  useApp.getState().set({
    session: {
      puzzle: p,
      key: `${repoKey(data)}/${p.id}`,
      status: 'playing',
      startedAt: Date.now(),
      hints: [],
      marks: [],
      probes: [],
      revealed: [],
      verdicts: [],
      accused: [],
      guessKeys: [],
      showResult: false,
    },
    trainingOpen: false,
    highlight: null,
  });
  applyFilter();
  if (p.kind === 'blast-radius') {
    engine?.setFog(true);
    engine?.select(buildingOf(p.blastRadius.fileId), { fly: true });
  } else {
    engine?.setFog(false);
    engine?.resetView();
  }
  sync();
}

/** Pushes the session's state into the engine: markers, ripple arcs and fog. The interior reads the session itself. */
export function sync() {
  const { session: s, data } = useApp.getState();
  const engine = getEngine();
  if (!engine || !data) return;
  if (!s) {
    engine.setPuzzleMarkers([]);
    engine.setPuzzleArcs(-1, []);
    engine.setFog(false);
    return;
  }
  const markers: { building: number; tone: MarkerTone }[] = [];
  const p = s.puzzle;
  if (p.kind === 'blast-radius') {
    const epi = buildingOf(p.blastRadius.fileId);
    markers.push({ building: epi, tone: 'epicenter' });
    if (s.status === 'playing') {
      for (const b of s.marks) markers.push({ building: b, tone: s.revealed.includes(b) ? 'hint' : 'mark' });
      for (const b of s.probes) if (!s.marks.includes(b) && b !== epi) markers.push({ building: b, tone: 'probe' });
      engine.setPuzzleArcs(-1, []);
    } else {
      const answer = p.blastRadius.answer.map(buildingOf).filter((b) => b >= 0);
      const targets = answer.map((b) => ({ building: b, tone: (s.marks.includes(b) ? 'hit' : 'miss') as MarkerTone }));
      for (const b of s.marks) if (!answer.includes(b)) markers.push({ building: b, tone: 'wrong' });
      markers.push(...targets);
      engine.setPuzzleArcs(epi, targets);
    }
  } else {
    const bh = p.bugHunt;
    const b = buildingOf(bh.fileId);
    if (s.status === 'done') markers.push({ building: b, tone: 'answer' });
    else if (s.hints.includes('building')) markers.push({ building: b, tone: 'hint' });
    engine.setPuzzleArcs(-1, []);
  }
  engine.setPuzzleMarkers(markers);
}

function playing<K extends Puzzle['kind']>(kind: K): (PuzzleSession & { puzzle: Extract<Puzzle, { kind: K }> }) | null {
  const s = session();
  return s && s.status === 'playing' && s.puzzle.kind === kind ? (s as PuzzleSession & { puzzle: Extract<Puzzle, { kind: K }> }) : null;
}

// ------------------------------------------------------------------------------------------------ blast radius

export function isEpicenter(b: number): boolean {
  const p = session()?.puzzle;
  return p?.kind === 'blast-radius' && buildingOf(p.blastRadius.fileId) === b;
}

/** Marks / unmarks a building as inside the blast radius. */
export function toggleMark(b: number) {
  const s = playing('blast-radius');
  if (!s || b < 0 || isEpicenter(b)) return;
  update({ marks: s.marks.includes(b) ? s.marks.filter((x) => x !== b) : [...s.marks, b], revealed: s.revealed.filter((x) => x !== b) });
  sync();
}

/** Spends a probe to reveal what a building depends on. */
export function probe(b: number) {
  const s = playing('blast-radius');
  if (!s || b < 0 || s.probes.includes(b) || probesLeft(s) <= 0) return;
  update({ probes: [...s.probes, b] });
  sync();
}

export function submitBlast() {
  if (playing('blast-radius')) finish();
}

/**
 * What the player has proven so far: the epicenter plus every probed building whose dependencies reach it, directly
 * or through other probed buildings. Uses only information the probes revealed.
 */
export function knownReach(s: PuzzleSession, data: CityData): Set<number> {
  if (s.puzzle.kind !== 'blast-radius') return new Set();
  const reach = new Set([buildingOf(s.puzzle.blastRadius.fileId)]);
  const e = data.edges;
  for (let changed = true; changed; ) {
    changed = false;
    for (const p of s.probes) {
      if (reach.has(p)) continue;
      for (let k = e.outOffset[p]; k < e.outOffset[p + 1]; k++) {
        if (reach.has(e.to[e.outEdges[k]])) {
          reach.add(p);
          changed = true;
          break;
        }
      }
    }
  }
  return reach;
}

// ------------------------------------------------------------------------------------------------ bug hunt

/** The station selected inside a building, as an accusation target. */
function selectedTarget(): { fileId: string; symbolId: string; nodeId: string; lines: [number, number]; key: string } | null {
  const { interior: it, data } = useApp.getState();
  if (!data || !it?.detail || !it.symbol || !it.node) return null;
  const sym = it.detail.symbols.find((x) => x.id === it.symbol);
  const node = sym?.cfg?.nodes.find((n) => n.id === it.node);
  if (!sym || !node || node.kind === 'entry' || node.kind === 'exit') return null;
  const fileId = data.files.ids[it.building];
  return { fileId, symbolId: sym.id, nodeId: node.id, lines: node.lines, key: `${fileId}|${sym.id}|${node.id}` };
}

/** Accuses the station selected inside a building of holding the bug. */
export function accuse() {
  const s = playing('bug-hunt');
  const t = selectedTarget();
  if (!s || !t || s.guessKeys.includes(t.key)) return;
  const verdict = judgeBugGuess(s.puzzle, t);
  const inAnswerFile = t.fileId === s.puzzle.bugHunt.fileId;
  update({
    verdicts: [...s.verdicts, verdict],
    guessKeys: [...s.guessKeys, t.key],
    accused: verdict !== 'exact' && inAnswerFile ? [...s.accused, { symbolId: t.symbolId, nodeId: t.nodeId }] : s.accused,
  });
  if (verdict === 'exact' || s.verdicts.length + 1 >= MAX_GUESSES) finish();
  else sync();
}

/** Whether the station selected inside a building can be accused right now. */
export function canAccuse(): boolean {
  const s = playing('bug-hunt');
  const t = selectedTarget();
  return !!s && !!t && !s.guessKeys.includes(t.key);
}

// ------------------------------------------------------------------------------------------------ shared

/** Buys a hint (its price is taken off the final score). */
export function buyHint(h: HintId) {
  const s = session();
  const { data, interior } = useApp.getState();
  if (!s || s.status !== 'playing' || !data || !HINTS_FOR[s.puzzle.kind].includes(h)) return;
  if (h !== 'reveal' && s.hints.includes(h)) return;
  const engine = getEngine();
  const p = s.puzzle;
  if (p.kind === 'blast-radius') {
    if (h === 'reveal') {
      const missing = p.blastRadius.answer.map(buildingOf).filter((b) => b >= 0 && !s.marks.includes(b));
      if (!missing.length) return;
      const b = missing[0];
      update({ hints: [...s.hints, h], marks: [...s.marks, b], revealed: [...s.revealed, b] });
      engine?.select(b, { fly: true });
    } else update({ hints: [...s.hints, h] });
  } else {
    update({ hints: [...s.hints, h] });
    const bh = p.bugHunt;
    const b = buildingOf(bh.fileId);
    if (h === 'building' && !interior) engine?.select(b, { fly: true });
    if (h === 'function' && interior?.building === b) selectFloor(bh.symbolId);
  }
  sync();
}

/** Gives up and reveals the answer (scored with what was found so far). */
export function giveUp() {
  const s = session();
  if (s?.status === 'playing') finish();
}

function finish() {
  const st = useApp.getState();
  const s = st.session;
  const data = st.data;
  if (!s || !data) return;
  const p = s.puzzle;
  const score = p.kind === 'bug-hunt' ? scoreBugHunt(s.verdicts, s.hints) : scoreBlastRadius(p, s.marks.map((b) => data.files.ids[b]), s.hints, probesLeft(s));
  const rec = recordResult(st.profile, s.key, p, score.score);
  saveProfile(rec.profile);
  st.set({
    profile: rec.profile,
    session: { ...s, status: 'done', endedAt: Date.now(), result: { score, delta: rec.delta, first: rec.first, rating: rec.profile.ratings[p.kind] }, showResult: true },
  });
  sync();
  if (p.kind === 'blast-radius') reveal(p, s);
  else void revealBug(p);
}

function reveal(p: BlastRadiusPuzzle, s: PuzzleSession) {
  const engine = getEngine();
  if (!engine) return;
  engine.setFog(false);
  const epi = buildingOf(p.blastRadius.fileId);
  const answer = p.blastRadius.answer.map(buildingOf).filter((b) => b >= 0);
  engine.select(null);
  engine.fitBuildings([epi, ...answer, ...s.marks]);
  const hits = answer.filter((b) => s.marks.includes(b));
  if (hits.length) engine.celebrate(hits);
}

async function revealBug(p: BugHuntPuzzle) {
  const bh = p.bugHunt;
  const b = buildingOf(bh.fileId);
  if (b < 0) return;
  const it = useApp.getState().interior;
  if (it?.building !== b) await enterBuilding(b, { symbolId: bh.symbolId, line: bh.line });
  else selectFloor(bh.symbolId);
  selectStation(bh.nodeId ?? null, bh.line);
}

export function closeResult() {
  update({ showResult: false });
}

/** Leaves the puzzle and clears its markers. */
export function endSession() {
  useApp.getState().set({ session: null });
  sync();
}

/** Follows a stack frame or the failing test: with a line it walks inside to that line, otherwise flies to the building. */
export function openFrame(fileId: string | undefined, line?: number) {
  const b = fileId ? buildingOf(fileId) : -1;
  if (b < 0) return;
  if (line) {
    void enterBuilding(b, { line });
    return;
  }
  if (useApp.getState().interior) exitBuilding();
  getEngine()?.select(b, { fly: true });
}

/** The next puzzle: the first one after the current that has not been played yet (or simply the next one). */
export function nextPuzzle(): Puzzle | null {
  const { training, profile, data, session: s } = useApp.getState();
  if (!data || !training.puzzles.length) return null;
  const list = training.puzzles;
  const at = s ? list.findIndex((x) => x.id === s.puzzle.id) : -1;
  for (let i = 1; i <= list.length; i++) {
    const p = list[(at + i) % list.length];
    if (!profile.played[`${repoKey(data)}/${p.id}`]) return p;
  }
  return list[(at + 1) % list.length];
}

/** Share text (spoiler-free) with a link that reopens this puzzle in this city. */
export function resultText(): string {
  const { session: s, data } = useApp.getState();
  if (!s?.result || !data) return '';
  const url = new URL(window.location.href);
  url.searchParams.set('puzzle', s.puzzle.id);
  url.searchParams.delete('train');
  return shareText(s.puzzle, s.result.score, { repo: `${data.repo.owner}/${data.repo.name}`, verdicts: s.verdicts, hints: s.hints.length, url: url.href });
}
