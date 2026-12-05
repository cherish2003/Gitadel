import { create } from 'zustand';
import type { CameraEvent, CityEngine, HoverEvent, Quality, StatsEvent } from '../engine/CityEngine';
import type { CityData } from '../engine/data/types';
import type { LensId } from '../engine/mapping/lenses';
import type { MockPreset } from '../mock/generator';
import type { FileDetail, Puzzle } from '../contract';
import type { AnalysisStats } from '../analyzer';
import type { HintId, Profile, PuzzleScore, Verdict } from '../game';
import { loadProfile } from '../game/rating';
import type { DetailSource } from './detail';

export type Source =
  | { kind: 'mock'; preset: MockPreset; seed: number }
  | { kind: 'url'; url: string }
  | { kind: 'file'; name: string; text: string }
  /** A GitHub repository, analyzed by the server when it runs, otherwise in the browser. */
  | { kind: 'github'; repo: string; ref?: string; via?: 'auto' | 'server' | 'browser' };

/** How the current city was analyzed (shown in the HUD with any caveats). */
export interface IngestInfo {
  world?: import('../contract/world').WorldSnapshot;
  worldUrl?: string;
  via: 'server' | 'browser';
  repo: string;
  warnings: string[];
  stats?: AnalysisStats;
}

export type PanelId = 'scan' | 'console' | 'lens' | 'inspector' | 'timeline' | 'minimap' | 'settings';

export interface FilterState {
  roles: number[];
  languages: number[];
  minTier: number;
  pathPrefix: string;
}

/** Inside a building: its functions as floors of a cutaway, the selected one as tracks beside its code. */
export interface InteriorState {
  building: number;
  status: 'loading' | 'ready' | 'error';
  error?: { message: string; details: string[] };
  detail?: FileDetail;
  source?: DetailSource;
  warnings: string[];
  /** Selected floor (a function's symbol id); null = the whole file. */
  symbol: string | null;
  /** Selected station (control-flow node id) of that function. */
  node: string | null;
  /** Line to scroll to and highlight (0 = none). */
  line: number;
}

/** One training puzzle being played (or just finished). */
export interface PuzzleSession {
  puzzle: Puzzle;
  /** Profile key: repository + puzzle id. */
  key: string;
  status: 'playing' | 'done';
  startedAt: number;
  endedAt?: number;
  hints: HintId[];
  /** Blast Radius: buildings the player marked / probed / got revealed by a hint. */
  marks: number[];
  probes: number[];
  revealed: number[];
  /** Bug Hunt: every accusation's verdict, the rooms accused in the answer file, and keys of all accused rooms. */
  verdicts: Verdict[];
  accused: { symbolId: string; nodeId?: string }[];
  guessKeys: string[];
  result?: { score: PuzzleScore; delta: number; first: boolean; rating: number };
  showResult: boolean;
}

export interface TrainingState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  puzzles: Puzzle[];
  source?: 'api' | 'generated';
  warnings: string[];
  error?: string;
}

export interface AppState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  progress: { stage: string; fraction: number };
  error: { message: string; details: string[] } | null;
  data: CityData | null;
  source: Source;
  lens: LensId;
  filter: FilterState;
  selection: { building: number; district: number };
  hover: HoverEvent | null;
  time: { commit: number | null; time: number; playing: boolean };
  speed: number;
  camera: CameraEvent | null;
  stats: StatsEvent | null;
  quality: Quality;
  pixelArt: boolean;
  overlays: { labels: boolean; props: boolean; particles: boolean; actors: boolean; links: boolean; facades: boolean };
  hud: Record<PanelId, boolean>;
  paletteOpen: boolean;
  showPerf: boolean;
  /** Search results highlighted in the city (null = no active search). */
  highlight: number[] | null;
  interior: InteriorState | null;
  training: TrainingState;
  trainingOpen: boolean;
  session: PuzzleSession | null;
  /** Private ratings, stored only in this browser. */
  profile: Profile;
  ingest: IngestInfo | null;
  /** The "open a repository" window. */
  repoOpen: boolean;
  set: (patch: Partial<AppState>) => void;
  toggleHud: (id: PanelId) => void;
}

const HUD_KEY = 'gitadel.hud.v1';
const defaultHud: Record<PanelId, boolean> = { scan: true, console: true, lens: true, inspector: true, timeline: true, minimap: true, settings: false };

function loadHud(): Record<PanelId, boolean> {
  try {
    const raw = localStorage.getItem(HUD_KEY);
    return raw ? { ...defaultHud, ...JSON.parse(raw) } : defaultHud;
  } catch {
    return defaultHud;
  }
}

export const useApp = create<AppState>((set, get) => ({
  status: 'idle',
  progress: { stage: '', fraction: 0 },
  error: null,
  data: null,
  source: { kind: 'mock', preset: 'medium', seed: 7 },
  lens: 'none',
  filter: { roles: [], languages: [], minTier: 0, pathPrefix: '' },
  selection: { building: -1, district: -1 },
  hover: null,
  time: { commit: null, time: 0, playing: false },
  speed: 25,
  camera: null,
  stats: null,
  quality: 'high',
  pixelArt: false,
  overlays: { labels: true, props: true, particles: true, actors: true, links: true, facades: true },
  hud: loadHud(),
  paletteOpen: false,
  showPerf: false,
  highlight: null,
  interior: null,
  training: { status: 'idle', puzzles: [], warnings: [] },
  trainingOpen: false,
  session: null,
  profile: loadProfile(),
  ingest: null,
  repoOpen: false,
  set: (patch) => set(patch),
  toggleHud: (id) => {
    const hud = { ...get().hud, [id]: !get().hud[id] };
    try {
      localStorage.setItem(HUD_KEY, JSON.stringify(hud));
    } catch {
      /* storage unavailable */
    }
    set({ hud });
  },
}));

let engine: CityEngine | null = null;

/** The single engine instance (created by <CityView/>). */
export function getEngine(): CityEngine | null {
  return engine;
}

export function setEngine(e: CityEngine | null) {
  engine = e;
}
