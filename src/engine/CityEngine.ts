import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HalfFloatType,
  HemisphereLight,
  PCFShadowMap,
  SRGBColorSpace,
  Scene,
  Vector2,
  WebGLRenderTarget,
  WebGLRenderer,
  type IUniform,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { hash2 } from '../shared/random';
import { DecorKind, EdgeKindCode, FLAG_GENERATED, FLAG_SYNTHETIC, FLAG_VENDORED, Tile, WallKind, type CityData } from './data/types';
import { AGE_RAMP, CHURN_RAMP, COVERAGE_RAMP, DEBT_RAMP, EXPOSURE_RAMP, NO_DATA_COLOR, hexToRgb, sampleRamp, type LensId } from './mapping/lenses';
import { LEVEL_BANDS, ROLE_INDEX, SYMPTOM_GUARDED, bandFor, languageColor } from './mapping/visual';
import { BuilderActors, type BuilderTask } from './render/actors';
import { BattleLayer } from './render/battle/BattleLayer';
import { FLOOR_H, disposeArchetypeGeometries } from './render/buildings/archetypes';
import { BuildingLayer } from './render/buildings/layer';
import { IsoCamera } from './render/camera';
import { PARTICLE, ParticleSystem, type Emitter } from './render/effects/particles';
import { Ground } from './render/ground';
import { ChunkGrid, PropGroup, PropLayer, pushProp } from './render/instancing';
import { LabelLayer } from './render/labels';
import { LinkOverlay, type Arc } from './render/links';
import { buildFacade, facadeIndexOf, writeFacadeState, type FacadeData } from './render/facade';
import { createBuildingMaterials, createPropMaterials, type BuildingUniforms } from './render/materials';
import { pickGrid } from './render/picking';
import { propGeometries } from './render/propGeometries';
import { MARKER_COLORS, PuzzleMarkers, type MarkerTone } from './render/puzzleMarkers';
import { StateTextures } from './render/stateTextures';
import { STATUS_BUILT, STATUS_NONE, STATUS_RUINED, applyHead, applyTimeline, createViewState, type ViewState } from './state';

export type Quality = 'low' | 'medium' | 'high';

export interface Filter {
  roles?: number[] | null;
  languages?: number[] | null;
  minTier?: number;
  pathPrefix?: string;
  /** Buildings to keep lit (e.g. search results); null = no restriction. */
  only?: number[] | null;
}

export interface HoverEvent {
  building: number;
  district: number;
  x: number;
  y: number;
}
export interface SelectEvent {
  building: number;
  district: number;
}
export interface CameraEvent {
  x: number;
  z: number;
  viewSize: number;
  azimuth: number;
  polygon: [number, number][];
}
export interface TimeEvent {
  commit: number | null;
  time: number;
  playing: boolean;
}
export interface StatsEvent {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  buildings: number;
  particles: number;
  lod: number;
  pixelsPerTile: number;
}

interface EventMap {
  ready: CityData;
  hover: HoverEvent;
  select: SelectEvent;
  camera: CameraEvent;
  time: TimeEvent;
  stats: StatsEvent;
  /** The user asked to enter a building (double-click on the selected building / Enter key); the app opens it. */
  enter: { building: number };
  /** A click in tap mode (games): the app decides what it means. Canvas pixels. */
  tap: { building: number; district: number; x: number; y: number };
}

/** Ground ribbons, arcs and rings drawn for a game (threat routes, tower coverage). */
export interface GameLinks {
  routes?: { points: [number, number][]; color: string; width?: number }[];
  arcs?: Arc[];
  rings?: { x: number; z: number; radius: number; color: string }[];
}

const QUALITY: Record<Quality, { pixelRatio: number; shadows: number; particles: number; bloom: boolean }> = {
  low: { pixelRatio: 1, shadows: 0, particles: 2500, bloom: false },
  medium: { pixelRatio: 1.5, shadows: 1024, particles: 9000, bloom: false },
  high: { pixelRatio: 2, shadows: 2048, particles: 20000, bloom: true },
};

const LOD = { buildings: 7, walls: 3.5, decor: 4.5, props: 15, particles: 9, actors: 11, shadows: 5, facades: 18 };

/**
 * The Gitadel rendering engine. Framework-agnostic: React (or anything else) drives it through this API and
 * listens to its events. All per-building visuals live in GPU state textures, so lens / filter / timeline changes
 * are texture uploads, not scene rebuilds.
 */
export class CityEngine {
  readonly container: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly iso = new IsoCamera();
  data: CityData | null = null;
  view: ViewState = createViewState(0);
  lens: LensId = 'none';
  quality: Quality;
  pixelArt = false;
  /** facades = function floors + coverage windows on every building when zoomed in close (always on the selected one). */
  overlays = { labels: true, props: true, particles: true, actors: true, links: true, facades: true };

  private readonly time: IUniform<number> = { value: 0 };
  private readonly hemi = new HemisphereLight('#e8f4ff', '#5d7a3c', 1.35);
  private readonly sun = new DirectionalLight('#fff1d6', 2.6);
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private listeners = new Map<keyof EventMap, Set<(e: never) => void>>();
  private resizeObserver: ResizeObserver;
  private labels: LabelLayer;

  // per-city resources
  private grid: ChunkGrid | null = null;
  private ground: Ground | null = null;
  private stateTex: StateTextures | null = null;
  private facade: FacadeData | null = null;
  private buildingUniforms: BuildingUniforms | null = null;
  /** Facade band highlighted from the UI: [building, facade index]. */
  private facadeHighlight: [number, number] = [-1, -1];
  private buildings: BuildingLayer | null = null;
  private props: PropGroup | null = null;
  private adorn: PropGroup | null = null;
  private particles: ParticleSystem | null = null;
  private links: LinkOverlay | null = null;
  private actors: BuilderActors | null = null;
  private disposables: { dispose(): void }[] = [];
  private progress = new Float32Array(0);
  private animating = new Map<number, number>();
  private activity = new Float32Array(0);
  private activeFlash = new Set<number>();
  private filter: Filter = {};
  private dim = new Uint8Array(0);
  private selected = -1;
  private selectedDistrict = -1;
  private hovered = -1;
  private related: number[] = [];
  private selectStamp = 0;
  /** Off while a full-screen view (building interior, Defend) covers the city. */
  private keyboard = true;

  // training puzzles
  private fog = false;
  private puzzleMarkers: PuzzleMarkers | null = null;
  private puzzleLinks: LinkOverlay | null = null;
  private markerSpecs: { building: number; tone: MarkerTone }[] = [];

  // games (Siege / Raid)
  private battleLayer: BattleLayer | null = null;
  private gameLinks: LinkOverlay | null = null;
  private frameHook: ((dt: number) => void) | null = null;
  private tapMode = false;
  private nightGoal = 0;
  private nightK = 0;
  private shakeAmt = 0;
  private tierOverrides = new Map<number, number>();

  // timeline playback
  private playingState = false;
  private speed = 25;
  private playhead = 0;

  // frame state
  private last = performance.now();
  private frames = 0;
  private frameAccum = 0;
  private statsTimer = 0;
  private cameraTimer = 0;
  private needsRefill = true;
  private needsAdorn = true;
  private needsEmitters = true;
  private lastLodKey = '';
  private disposed = false;

  // input
  private pointers = new Map<number, { x: number; y: number }>();
  private dragStart: { x: number; y: number } | null = null;
  private dragged = false;
  private pinchDist = 0;
  private keys = new Set<string>();
  private hoverPos = { x: -1, y: -1, dirty: false };

  constructor(container: HTMLElement, opts: { quality?: Quality } = {}) {
    this.container = container;
    this.quality = opts.quality ?? 'high';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'cc-canvas';
    this.canvas.tabIndex = 0;
    container.appendChild(this.canvas);
    this.labels = new LabelLayer(container);
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.scene.background = new Color('#2a64a6');
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
    this.applyQuality();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.bindInput();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ------------------------------------------------------------------------------------------ events

  on<K extends keyof EventMap>(event: K, cb: (e: EventMap[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb as (e: never) => void);
    return () => set!.delete(cb as (e: never) => void);
  }

  private emit<K extends keyof EventMap>(event: K, payload: EventMap[K]) {
    const set = this.listeners.get(event);
    if (set) for (const cb of set) (cb as (e: EventMap[K]) => void)(payload);
  }

  // ------------------------------------------------------------------------------------------ loading

  load(data: CityData) {
    this.unload();
    this.data = data;
    const n = data.files.count;
    const L = data.layout;
    this.grid = new ChunkGrid(L.width, L.height);
    this.view = createViewState(n);
    applyHead(data, this.view);
    this.progress = new Float32Array(n).fill(1);
    this.activity = new Float32Array(n);
    this.dim = new Uint8Array(n);
    this.selected = -1;
    this.selectedDistrict = -1;
    this.hovered = -1;
    this.related = [];
    this.fog = false;
    this.playhead = data.timeline ? data.timeline.commitCount - 1 : 0;
    this.playingState = false;

    this.ground = new Ground(data, this.time);
    this.scene.add(this.ground.mesh);
    this.stateTex = new StateTextures(n);
    this.facade = buildFacade(data);
    writeFacadeState(this.facade, this.stateTex.d4);
    this.stateTex.touch(4);
    this.facadeHighlight = [-1, -1];
    const bm = createBuildingMaterials(this.stateTex, this.facade, this.time, FLOOR_H);
    this.buildingUniforms = bm.uniforms;
    this.disposables.push(bm.material, bm.depth, this.facade.texture);
    this.buildings = new BuildingLayer(data, this.grid, bm.material, bm.depth);
    this.scene.add(this.buildings.group);

    const geos = propGeometries();
    this.disposables.push(...Object.values(geos));
    const pm = createPropMaterials(this.time, 'std');
    const pm2 = createPropMaterials(this.time, 'double', { doubleSide: true });
    this.disposables.push(pm.material, pm.depth, pm2.material, pm2.depth);
    const layer = (name: keyof typeof geos, double = false, shadows = true) =>
      new PropLayer(geos[name], double ? pm2.material : pm.material, double ? pm2.depth : pm.depth, this.grid!, { castShadow: shadows, name });

    this.props = new PropGroup();
    for (const k of ['wallStraight', 'wallCorner', 'wallPost', 'wallBroken'] as const) this.props.add(k, layer(k));
    for (const k of ['tree', 'pine', 'bush', 'rock'] as const) this.props.add(k, layer(k));
    this.props.add('palm', layer('palm', true));
    this.props.add('boat', layer('boat', true, false));
    this.scene.add(this.props.group);
    this.buildStaticProps();

    this.adorn = new PropGroup();
    for (const k of ['scaffold', 'tarp', 'rubble', 'sign', 'weeds', 'shack', 'shield', 'banner', 'craneMast', 'craneJib'] as const) this.adorn.add(k, layer(k));
    this.adorn.add('pennant', layer('pennant', true));
    this.adorn.add('prMarker', layer('prMarker', true, false));
    this.scene.add(this.adorn.group);

    this.particles = new ParticleSystem(this.time);
    this.particles.cap = QUALITY[this.quality].particles;
    this.scene.add(this.particles.group);
    this.links = new LinkOverlay(this.time);
    this.scene.add(this.links.group);
    this.puzzleLinks = new LinkOverlay(this.time);
    this.scene.add(this.puzzleLinks.group);
    this.puzzleMarkers = new PuzzleMarkers();
    this.scene.add(this.puzzleMarkers.group);
    this.markerSpecs = [];
    this.actors = new BuilderActors(geos.builder, pm.material, pm.depth);
    this.scene.add(this.actors.mesh);
    this.gameLinks = new LinkOverlay(this.time);
    this.scene.add(this.gameLinks.group);
    this.battleLayer = new BattleLayer(
      {
        center: (b) => this.buildings!.center(b),
        height: (b) => this.buildings!.heightOf(b, this.view),
        size: (b) => data.files.size[b],
        project: (x, y, z) => this.worldToScreen(x, y, z),
        pixelsPerUnit: () => this.iso.pixelsPerUnit,
      },
      pm.material,
      pm.depth,
      this.container,
    );
    this.scene.add(this.battleLayer.group);
    this.tierOverrides.clear();
    this.labels.setData(data);

    this.writeBase();
    this.writeLens();
    this.writeDyn();
    this.updateBuilders();

    this.iso.bounds = { minX: 0, minZ: 0, maxX: L.width, maxZ: L.height };
    this.iso.maxView = Math.max(L.width, L.height) * 1.25;
    this.resetView(true);
    this.needsRefill = this.needsAdorn = this.needsEmitters = true;
    this.grid.forceDirty();
    this.emit('ready', data);
    this.emitTime();
  }

  private unload() {
    if (!this.data) return;
    for (const obj of [this.ground?.mesh, this.buildings?.group, this.props?.group, this.adorn?.group, this.particles?.group, this.links?.group, this.actors?.mesh, this.puzzleLinks?.group, this.puzzleMarkers?.group, this.gameLinks?.group, this.battleLayer?.group]) {
      if (obj) this.scene.remove(obj);
    }
    this.gameLinks?.dispose();
    this.gameLinks = null;
    this.battleLayer?.dispose();
    this.battleLayer = null;
    this.frameHook = null;
    this.ground?.dispose();
    this.buildings?.dispose();
    this.props?.dispose();
    this.adorn?.dispose();
    this.particles?.dispose();
    this.links?.dispose();
    this.actors?.dispose();
    this.puzzleLinks?.dispose();
    this.puzzleMarkers?.dispose();
    this.puzzleLinks = null;
    this.puzzleMarkers = null;
    this.stateTex?.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    disposeArchetypeGeometries();
    this.facade = null;
    this.buildingUniforms = null;
    this.data = null;
  }

  // ------------------------------------------------------------------------------------------ static props

  private buildStaticProps() {
    const data = this.data!;
    const L = data.layout;
    const bandColor = (level: number) => hexToRgb(LEVEL_BANDS[bandFor(level)].wall).map((v) => Math.pow(v, 2.2) * 1.1) as [number, number, number];
    const walls: Record<string, number[]> = { wallStraight: [], wallCorner: [], wallPost: [], wallBroken: [] };
    for (let i = 0; i < L.walls.length; i += 5) {
      const x = L.walls[i] + 0.5;
      const z = L.walls[i + 1] + 0.5;
      const kind = L.walls[i + 2];
      const rot = L.walls[i + 3] ? Math.PI / 2 : 0;
      const [r, g, b] = bandColor(data.districts[L.walls[i + 4]].level);
      const list =
        kind === WallKind.Corner ? walls.wallCorner : kind === WallKind.GatePost ? walls.wallPost : kind === WallKind.Broken ? walls.wallBroken : walls.wallStraight;
      pushProp(list, x, 0, z, kind === WallKind.Broken ? hash2(x, z, 3) * 6 : rot, 1, 1, 1, r, g, b);
    }
    for (const [k, v] of Object.entries(walls)) this.props!.layers.get(k)!.setItems(v);

    const decor: Record<string, number[]> = { tree: [], pine: [], bush: [], rock: [], palm: [], boat: [] };
    const names = ['tree', 'pine', 'bush', 'rock', 'palm', 'boat'];
    for (let i = 0; i < L.decor.length; i += 3) {
      const x = L.decor[i];
      const z = L.decor[i + 1];
      const kind = L.decor[i + 2];
      const h = hash2(x, z, 5);
      const s = 0.75 + h * 0.6;
      const tint = 0.85 + hash2(x, z, 6) * 0.3;
      const jx = (hash2(x, z, 7) - 0.5) * 0.5;
      const jz = (hash2(x, z, 8) - 0.5) * 0.5;
      const anim = kind === DecorKind.Boat ? 3 : kind === DecorKind.Tree || kind === DecorKind.Pine || kind === DecorKind.Palm ? 1 : 0;
      const amt = kind === DecorKind.Boat ? 0.05 : anim === 1 ? 0.04 : 0;
      pushProp(decor[names[kind]], x + 0.5 + jx, kind === DecorKind.Boat ? 0.02 : 0, z + 0.5 + jz, h * Math.PI * 2, s, s, s, tint, tint, tint, 0, anim, amt);
    }
    for (const [k, v] of Object.entries(decor)) this.props!.layers.get(k)!.setItems(v);
  }

  /** Debt symptoms, banners, cranes and PR markers for the current view. */
  private buildAdornments() {
    const data = this.data!;
    const v = this.view;
    const f = data.files;
    const out: Record<string, number[]> = {
      scaffold: [],
      tarp: [],
      rubble: [],
      sign: [],
      weeds: [],
      shack: [],
      shield: [],
      banner: [],
      pennant: [],
      craneMast: [],
      craneJib: [],
      prMarker: [],
    };
    const head = v.commit === null;
    const craneWindow = head ? 21 : 10;
    const cranes: { b: number; score: number }[] = [];
    for (let b = 0; b < f.count; b++) {
      if (v.status[b] !== STATUS_BUILT) continue;
      const [cx, cz] = this.buildings!.center(b);
      const s = f.size[b];
      const half = (s - 0.42) / 2;
      const h = this.buildings!.heightOf(b, v);
      const seed = hash2(f.x[b], f.y[b], 21);
      const tier = v.tier[b];
      const sym = v.symptoms[b];
      const excluded = f.flags[b] & (FLAG_VENDORED | FLAG_GENERATED | FLAG_SYNTHETIC);
      if (tier >= 3) {
        pushProp(out.scaffold, cx, 0, cz, 0, s - 0.3, h * 0.92, s - 0.3, 1, 1, 1);
        pushProp(out.tarp, cx + (seed - 0.5) * 0.3, h * 0.8, cz, seed * 3, half * 1.1, 1, half * 0.9, 1, 1, 1);
      }
      if (tier >= 4) {
        pushProp(out.rubble, cx - half - 0.1, 0, cz + half * 0.4, seed * 6, 1.2, 1.2, 1.2, 1, 1, 1);
        pushProp(out.rubble, cx + half * 0.5, 0, cz + half + 0.1, seed * 9, 1, 1, 1, 1, 1, 1);
      }
      if (sym & (1 << 3)) pushProp(out.sign, cx + half + 0.12, 0, cz - half * 0.5, -Math.PI / 2 + (seed - 0.5) * 0.5, 1.3, 1.3, 1.3, 1, 1, 1);
      if (sym & (1 << 5)) {
        pushProp(out.weeds, cx - half - 0.05, 0, cz - half * 0.3, seed * 6, 1.3, 1.3, 1.3, 1, 1, 1);
        pushProp(out.weeds, cx + half * 0.2, 0, cz + half + 0.08, seed * 4, 1.1, 1.1, 1.1, 1, 1, 1);
      }
      if (sym & (1 << 2)) pushProp(out.shack, cx - half * 0.55, 0, cz + half + 0.18, 0, 1, 1, 1, 1, 1, 1);
      if (sym & SYMPTOM_GUARDED) pushProp(out.shield, cx + half + 0.1, 0, cz + half * 0.55, -Math.PI / 2, 1.4, 1.4, 1.4, 1, 1, 1);
      if (!excluded && f.owner[b] >= 0 && s >= 2) {
        const [r, g, bl] = hexToRgb(data.contributors[f.owner[b]].color).map((c) => Math.pow(c, 2.2)) as [number, number, number];
        const role = f.role[b];
        const silo = f.busFactor[b] === 1 && (role === ROLE_INDEX.source || role === ROLE_INDEX.entry) && v.loc[b] >= 80;
        pushProp(out.banner, cx - half + 0.05, 0, cz - half + 0.05, -Math.PI / 4, 1, 1, 1, r * 1.2, g * 1.2, bl * 1.2, 0.05, 4, 0.05);
        if (silo) pushProp(out.pennant, cx + half - 0.05, h * 0.6, cz - half + 0.05, Math.PI / 4, 1, 1, 1, 1, 1, 1, 0.15, 4, 0.04);
      }
      if (head && f.prCount[b] > 0) {
        const draft = data.pullRequests.every((p) => p.state === 'draft' || !p.files.includes(b));
        const c = draft ? [0.7, 0.72, 0.75] : [0.25, 0.95, 0.45];
        pushProp(out.prMarker, cx, h + 0.7, cz, seed * 6, 1.5, 1.5, 1.5, c[0], c[1], c[2], 0.6, 3, 0.12);
      }
      const recent = head ? f.churn30[b] > Math.max(60, f.loc[b] * 0.35) : v.touched[b] >= v.time - craneWindow * 86_400_000;
      if (recent && !excluded) cranes.push({ b, score: head ? f.churn30[b] : f.loc[b] });
    }
    cranes.sort((a, c) => c.score - a.score);
    for (const { b } of cranes.slice(0, head ? 160 : 90)) {
      const [cx, cz] = this.buildings!.center(b);
      const s = f.size[b];
      const half = (s - 0.42) / 2;
      const hScale = Math.max(1, (this.buildings!.heightOf(b, v) + 0.6) / 2.4);
      const x = cx + half + 0.25;
      const z = cz - half - 0.25;
      pushProp(out.craneMast, x, 0, z, 0, 1, hScale, 1, 1, 1, 1);
      pushProp(out.craneJib, x, 0, z, hash2(x, z, 1) * 6, 1, hScale, 1, 1, 1, 1, 0, 2, 0.25 + hash2(x, z, 2) * 0.2);
    }
    for (const [k, list] of Object.entries(out)) this.adorn!.layers.get(k)!.setItems(list);
  }

  // ------------------------------------------------------------------------------------------ state textures

  private writeBase() {
    const t = this.stateTex!;
    const v = this.view;
    const f = this.data!.files;
    for (let i = 0; i < f.count; i++) {
      const o = i * 4;
      t.d0[o] = Math.round(Math.min(100, v.debt[i]) * 2.55);
      t.d0[o + 1] = Math.round(Math.min(100, v.exposure[i]) * 2.55);
      t.d0[o + 2] = Math.round(v.level[i] * 25.5);
      t.d0[o + 3] = Math.round(Math.min(10, v.floors[i]) * 25.5);
      t.d3[o] = v.symptoms[i] & 255;
      t.d3[o + 1] = v.symptoms[i] >> 8;
      t.d3[o + 2] = Math.round(v.tier[i] * 63.75);
      t.d3[o + 3] = Math.floor(hash2(f.x[i], f.y[i], 99) * 255);
    }
    t.touch(0);
    t.touch(3);
  }

  private writeLens() {
    const t = this.stateTex!;
    const v = this.view;
    const data = this.data!;
    const f = data.files;
    const c: [number, number, number] = [0, 0, 0];
    const lens = this.lens;
    const span = Math.max(1, data.stats.newest - data.stats.oldest);
    const maxChurn = Math.log1p(data.stats.maxChurn90);
    const contributorRgb = data.contributors.map((x) => hexToRgb(x.color));
    const langRgb = data.languages.map((l) => hexToRgb(languageColor(l)));
    for (let i = 0; i < f.count; i++) {
      const o = i * 4;
      let a = 0;
      if (lens !== 'none' && !(f.flags[i] & FLAG_SYNTHETIC)) {
        a = 255;
        let rgb: [number, number, number] | null = c;
        switch (lens) {
          case 'complexity': {
            let peak = 0;
            for (let j = data.symbols.offset[i]; j < data.symbols.offset[i+1]; j++) peak = Math.max(peak, data.symbols.complexity[j]);
            if (!peak || v.commit !== null) rgb = hexToRgb(NO_DATA_COLOR);
            else sampleRamp(DEBT_RAMP, Math.min(1,(peak-1)/19), c);
            break;
          }
          case 'debt':
            sampleRamp(DEBT_RAMP, v.debt[i] / 100, c);
            break;
          case 'exposure':
            sampleRamp(EXPOSURE_RAMP, Math.min(1, v.exposure[i] / 70), c);
            break;
          case 'churn':
            sampleRamp(CHURN_RAMP, v.commit === null ? Math.log1p(f.churn90[i]) / maxChurn : Math.max(0, 1 - (v.time - v.touched[i]) / (90 * 86_400_000)), c);
            break;
          case 'coverage':
            if (Number.isNaN(v.coverage[i])) rgb = hexToRgb(NO_DATA_COLOR);
            else sampleRamp(COVERAGE_RAMP, v.coverage[i], c);
            break;
          case 'ownership':
            rgb = f.owner[i] >= 0 ? contributorRgb[f.owner[i]] : hexToRgb(NO_DATA_COLOR);
            break;
          case 'busFactor':
            rgb = hexToRgb(f.busFactor[i] === 0 ? NO_DATA_COLOR : f.busFactor[i] === 1 ? '#e53935' : f.busFactor[i] === 2 ? '#fb8c00' : '#43a047');
            break;
          case 'age':
            sampleRamp(AGE_RAMP, 1 - (f.createdAt[i] - data.stats.oldest) / span, c);
            break;
          case 'language':
            rgb = langRgb[f.lang[i]];
            break;
        }
        t.d1[o] = Math.round(rgb![0] * 255);
        t.d1[o + 1] = Math.round(rgb![1] * 255);
        t.d1[o + 2] = Math.round(rgb![2] * 255);
      }
      t.d1[o + 3] = a;
    }
    t.touch(1);
    if (this.ground) this.ground.uniforms.uDesat.value = lens === 'none' ? 0 : 1;
  }

  private writeDyn() {
    const t = this.stateTex!;
    const v = this.view;
    const n = this.data!.files.count;
    const relatedSet = new Set(this.related);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      t.d2[o] = v.status[i] === STATUS_NONE ? 0 : Math.round(Math.max(0.004, this.progress[i]) * 255);
      t.d2[o + 1] = i === this.selected ? 255 : i === this.hovered ? 105 : relatedSet.has(i) ? 90 : 0;
      t.d2[o + 2] = this.dim[i] ? 255 : 0;
      t.d2[o + 3] = Math.round(this.activity[i] * 255);
    }
    t.touch(2);
  }

  private writeDynOne(i: number) {
    if (i < 0 || !this.stateTex) return;
    const t = this.stateTex;
    const o = i * 4;
    t.d2[o] = this.view.status[i] === STATUS_NONE ? 0 : Math.round(Math.max(0.004, this.progress[i]) * 255);
    t.d2[o + 1] = i === this.selected ? 255 : i === this.hovered ? 105 : this.related.includes(i) ? 90 : 0;
    t.d2[o + 3] = Math.round(this.activity[i] * 255);
    t.touch(2);
  }

  // ------------------------------------------------------------------------------------------ public API

  setLens(lens: LensId) {
    this.lens = lens;
    if (this.data) this.writeLens();
  }

  setFilter(filter: Filter) {
    this.filter = filter;
    if (!this.data) return;
    const f = this.data.files;
    const roles = filter.roles?.length ? new Set(filter.roles) : null;
    const langs = filter.languages?.length ? new Set(filter.languages) : null;
    const only = filter.only ? new Set(filter.only) : null;
    const prefix = filter.pathPrefix ?? '';
    const minTier = filter.minTier ?? 0;
    for (let i = 0; i < f.count; i++) {
      const ok =
        (!roles || roles.has(f.role[i])) &&
        (!langs || langs.has(f.lang[i])) &&
        this.view.tier[i] >= minTier &&
        (!prefix || f.paths[i].startsWith(prefix)) &&
        (!only || only.has(i));
      this.dim[i] = ok || f.flags[i] & FLAG_SYNTHETIC ? 0 : 1;
    }
    this.writeDyn();
  }

  select(building: number | null, opts: { fly?: boolean } = {}) {
    const b = building ?? -1;
    const prev = this.selected;
    this.selected = b;
    this.selectedDistrict = -1;
    this.related = [];
    this.links?.clear();
    if (b >= 0 && this.data) {
      this.buildSelectionLinks(b);
      if (opts.fly) this.focus(b);
    }
    this.updateGroundSelection();
    if (this.data) this.writeDyn();
    if (prev !== b) {
      this.selectStamp = performance.now();
      this.emit('select', { building: b, district: b >= 0 ? this.data!.files.district[b] : -1 });
    }
  }

  selectDistrict(d: number | null, opts: { fly?: boolean } = {}) {
    this.selected = -1;
    this.related = [];
    this.links?.clear();
    this.selectedDistrict = d ?? -1;
    if (this.data && this.selectedDistrict >= 0) {
      this.buildDistrictRoutes(this.selectedDistrict);
      if (opts.fly) this.focusDistrict(this.selectedDistrict);
    }
    this.updateGroundSelection();
    if (this.data) this.writeDyn();
    this.emit('select', { building: -1, district: this.selectedDistrict });
  }

  focus(b: number) {
    if (!this.data || !this.buildings) return;
    const [x, z] = this.buildings.center(b);
    this.iso.flyTo(x, z, Math.min(this.iso.goal.viewSize, 26));
  }

  focusDistrict(d: number) {
    const r = this.data?.districts[d];
    if (!r) return;
    this.iso.flyTo(r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 1.1 + 8);
  }

  resetView(instant = false) {
    if (!this.data) return;
    const L = this.data.layout;
    const size = Math.max(L.width, L.height);
    const view = Math.min(size * 0.9, Math.max(34, Math.min(110, Math.sqrt(this.data.files.count) * 0.45)));
    const x = L.townHall.x + 2;
    const z = L.townHall.y + 2;
    if (instant) this.iso.jumpTo(x, z, view);
    else this.iso.flyTo(x, z, view);
  }

  rotate(dir: 1 | -1) {
    this.iso.rotate(dir);
  }

  zoom(factor: number) {
    this.iso.zoomBy(factor);
  }

  jumpTo(x: number, z: number) {
    this.iso.flyTo(x, z);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.applyQuality();
    if (this.particles) {
      this.particles.cap = QUALITY[q].particles;
      this.needsEmitters = true;
    }
  }

  setPixelArt(on: boolean) {
    this.pixelArt = on;
    this.canvas.classList.toggle('cc-canvas--pixel', on);
    this.applyQuality();
  }

  setOverlays(o: Partial<CityEngine['overlays']>) {
    Object.assign(this.overlays, o);
    this.needsRefill = this.needsEmitters = true;
    if (!this.overlays.links) this.links?.clear();
  }

  /** Highlights one function's floor band on a building facade (`symbol` = global symbol index); null clears. */
  highlightSymbol(building: number, symbol: number | null) {
    if (!this.facade || building < 0 || symbol === null) this.facadeHighlight = [-1, -1];
    else this.facadeHighlight = [building, facadeIndexOf(this.facade, building, symbol)];
  }

  /** Keyboard control of the city; off while a full-screen view (building interior, Defend) covers it. */
  setKeyboard(on: boolean) {
    this.keyboard = on;
    this.keys.clear();
  }

  // ------------------------------------------------------------------------------------------ training puzzles

  /** Fog of war: hides the selection's dependency arcs and related-building highlights (Blast Radius puzzles). */
  setFog(on: boolean) {
    if (this.fog === on) return;
    this.fog = on;
    this.links?.clear();
    this.related = [];
    if (this.data && this.selected >= 0) this.buildSelectionLinks(this.selected);
    if (this.data) this.writeDyn();
  }

  /** Flags floating over buildings (player marks, probes, and the reveal: hits, misses, wrong guesses). */
  setPuzzleMarkers(markers: { building: number; tone: MarkerTone }[]) {
    this.markerSpecs = markers;
    this.refreshMarkers();
  }

  private refreshMarkers() {
    const data = this.data;
    if (!data || !this.buildings || !this.puzzleMarkers) return;
    this.puzzleMarkers.set(
      this.markerSpecs
        .filter((m) => m.building >= 0 && m.building < data.files.count)
        .map(({ building, tone }) => {
          const [x, z] = this.buildings!.center(building);
          return { x, y: this.buildings!.heightOf(building, this.view), z, tone };
        }),
    );
    this.puzzleMarkers.update(this.time.value, this.iso.state.viewSize);
  }

  /** The revealed ripple: arcs from the epicenter to every building in the radius, coloured by outcome. */
  setPuzzleArcs(epicenter: number, targets: { building: number; tone: MarkerTone }[]) {
    const pl = this.puzzleLinks;
    if (!pl || !this.buildings || !this.data) return;
    pl.clear();
    if (epicenter < 0) return;
    const top = (b: number): [number, number, number] => {
      const [x, z] = this.buildings!.center(b);
      return [x, this.buildings!.heightOf(b, this.view) + 0.2, z];
    };
    if (targets.length) pl.setArcs(targets.map((t) => ({ from: top(epicenter), to: top(t.building), color: MARKER_COLORS[t.tone], width: 0.16, speed: 1.3 })));
    const [x, z] = this.buildings.center(epicenter);
    pl.addRing(x, z, this.data.files.size[epicenter] * 0.75 + 0.8, MARKER_COLORS.epicenter);
  }

  /** Sparkle bursts over buildings (a solved puzzle). */
  celebrate(buildings: number[]) {
    if (!this.particles || !this.buildings) return;
    this.particles.burst(buildings.slice(0, 80).map((b) => this.emitterAt(b, PARTICLE.Sparkle, 1)));
  }

  /** Flies the camera so that all the given buildings are in view. */
  fitBuildings(buildings: number[], pad = 6) {
    const f = this.data?.files;
    if (!f || !buildings.length) return;
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const b of buildings) {
      x0 = Math.min(x0, f.x[b]);
      z0 = Math.min(z0, f.y[b]);
      x1 = Math.max(x1, f.x[b] + f.size[b]);
      z1 = Math.max(z1, f.y[b] + f.size[b]);
    }
    const aspect = this.iso.width / Math.max(1, this.iso.height);
    this.iso.flyTo((x0 + x1) / 2, (z0 + z1) / 2, Math.max(18, Math.max(z1 - z0, (x1 - x0) / aspect) * 1.25 + pad));
  }

  get playing() {
    return this.playingState;
  }

  // ------------------------------------------------------------------------------------------ games (Siege / Raid)

  /** The battle overlay (bugs, projectiles, defenses, 2D badges); null before a city is loaded. */
  get battle(): BattleLayer | null {
    return this.battleLayer;
  }

  /** Called every frame before rendering: games step their simulation and feed the battle layer here. */
  setFrameHook(fn: ((dt: number) => void) | null) {
    this.frameHook = fn;
  }

  /** In tap mode clicks emit `tap` instead of selecting or entering buildings. */
  setTapMode(on: boolean) {
    this.tapMode = on;
    if (on) {
      this.select(null);
      this.selectDistrict(null);
    }
  }

  /** Night falls for a release (eased); windows light up and the bugs glow. */
  setNight(on: boolean) {
    this.nightGoal = on ? 1 : 0;
  }

  /** Camera shake (a breach at the Town Hall). */
  shake(amount: number) {
    this.shakeAmt = Math.min(1.5, Math.max(this.shakeAmt, amount));
  }

  /** Overrides building condition tiers (0..4) during a game: damage burns, repairs heal. null restores them. */
  setTierOverrides(tiers: Map<number, number> | null) {
    const data = this.data;
    if (!data) return;
    const next = tiers ?? new Map<number, number>();
    if (next.size === this.tierOverrides.size && [...next].every(([b, t]) => this.tierOverrides.get(b) === t)) return;
    for (const b of this.tierOverrides.keys()) if (!next.has(b)) this.view.tier[b] = data.files.tier[b];
    this.tierOverrides = new Map(next);
    this.applyTierOverrides();
    this.writeBase();
    this.needsAdorn = true;
    this.needsEmitters = true;
  }

  private applyTierOverrides() {
    for (const [b, t] of this.tierOverrides) this.view.tier[b] = t;
  }

  /** Ground routes, arcs and rings for a game (threat routes, tower coverage); null clears them. */
  setGameLinks(links: GameLinks | null) {
    const gl = this.gameLinks;
    if (!gl) return;
    gl.clear();
    if (!links) return;
    if (links.routes?.length) gl.addRoutes(links.routes);
    if (links.arcs?.length) gl.setArcs(links.arcs);
    for (const r of links.rings ?? []) gl.addRing(r.x, r.z, r.radius, r.color);
  }

  /** One-shot particles at a world point (game effects). */
  burstAt(x: number, y: number, z: number, kind: 'dust' | 'sparkle' | 'fire' | 'smoke', intensity = 1) {
    if (!this.particles || !this.overlays.particles) return;
    const type = kind === 'dust' ? PARTICLE.Dust : kind === 'sparkle' ? PARTICLE.Sparkle : kind === 'fire' ? PARTICLE.Fire : PARTICLE.DarkSmoke;
    this.particles.burst([{ x, y, z, type, intensity, start: this.time.value }]);
  }

  /** Centre of a building's roof in world space. */
  buildingTop(b: number): [number, number, number] | null {
    if (!this.buildings || !this.data || b < 0 || b >= this.data.files.count) return null;
    const [x, z] = this.buildings.center(b);
    return [x, this.buildings.heightOf(b, this.view), z];
  }

  /** Timeline position. null = HEAD (latest state with full metrics). */
  setTime(commit: number | null, opts: { animate?: boolean } = {}) {
    const data = this.data;
    if (!data) return;
    const tl = data.timeline;
    if (!tl || commit === null || commit >= tl.commitCount - 1) {
      this.applyView(() => applyHead(data, this.view), opts.animate ?? false);
      this.playhead = tl ? tl.commitCount - 1 : 0;
    } else {
      const c = Math.max(0, Math.floor(commit));
      this.applyView(() => applyTimeline(data, c, this.view), opts.animate ?? false);
      this.playhead = c;
    }
    this.emitTime();
  }

  play(speed?: number) {
    if (!this.data?.timeline) return;
    if (speed) this.speed = speed;
    if (this.view.commit === null) this.setTime(0);
    this.playingState = true;
    this.emitTime();
  }

  pause() {
    this.playingState = false;
    this.emitTime();
  }

  setSpeed(commitsPerSecond: number) {
    this.speed = commitsPerSecond;
  }

  /** Minimap raster: one pixel per `scale` tiles, coloured by tile type and building (lens) colour. */
  minimap(maxSize = 220): { width: number; height: number; scale: number; pixels: Uint8ClampedArray } | null {
    const data = this.data;
    if (!data || !this.stateTex) return null;
    const L = data.layout;
    const scale = Math.max(1, Math.ceil(Math.max(L.width, L.height) / maxSize));
    const w = Math.ceil(L.width / scale);
    const h = Math.ceil(L.height / scale);
    const px = new Uint8ClampedArray(w * h * 4);
    const tileColor: Record<number, [number, number, number]> = {
      [Tile.Grass]: [104, 178, 66],
      [Tile.Road]: [150, 156, 164],
      [Tile.Plaza]: [226, 218, 200],
      [Tile.Floor]: [132, 200, 86],
      [Tile.Wall]: [120, 104, 84],
      [Tile.Gate]: [170, 160, 140],
      [Tile.Pad]: [180, 168, 144],
      [Tile.Hedge]: [62, 130, 52],
      [Tile.Yard]: [168, 164, 150],
      [Tile.Forest]: [50, 110, 50],
      [Tile.Sand]: [236, 217, 160],
      [Tile.Water]: [52, 120, 190],
    };
    const tierRgb = [
      [92, 190, 92],
      [192, 202, 51],
      [255, 179, 0],
      [244, 81, 30],
      [183, 28, 28],
    ];
    const t = this.stateTex;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tile = Math.min(L.height - 1, y * scale) * L.width + Math.min(L.width - 1, x * scale);
        let c = tileColor[L.tiles[tile]] ?? [255, 0, 255];
        // prefer a building colour if any tile in the block holds one
        let b = -1;
        for (let yy = 0; yy < scale && b < 0; yy++) for (let xx = 0; xx < scale && b < 0; xx++) {
          const tx = x * scale + xx;
          const ty = y * scale + yy;
          if (tx < L.width && ty < L.height) b = L.tileBuilding[ty * L.width + tx] - 1;
        }
        if (b >= 0 && this.view.status[b] !== STATUS_NONE) {
          if (this.lens !== 'none' && t.d1[b * 4 + 3]) c = [t.d1[b * 4], t.d1[b * 4 + 1], t.d1[b * 4 + 2]];
          else c = this.view.status[b] === STATUS_RUINED ? [140, 140, 140] : (tierRgb[this.view.tier[b]] as [number, number, number]);
          if (this.dim[b]) c = [c[0] * 0.4, c[1] * 0.4, c[2] * 0.4];
        }
        const o = (y * w + x) * 4;
        px[o] = c[0];
        px[o + 1] = c[1];
        px[o + 2] = c[2];
        px[o + 3] = 255;
      }
    }
    return { width: w, height: h, scale, pixels: px };
  }

  cameraPolygon(): [number, number][] {
    return this.iso.groundPolygon();
  }

  /** World position → canvas pixels (for UI overlays). */
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
    const v = this.iso.project(x, y, z, new Vector2());
    return { x: v.x, y: v.y };
  }

  buildingScreenPos(b: number): { x: number; y: number } | null {
    if (!this.buildings) return null;
    const [x, z] = this.buildings.center(b);
    return this.worldToScreen(x, this.buildings.heightOf(b, this.view) + 0.3, z);
  }

  /**
   * Renders a frame and samples a grid of pixels from the drawing buffer. Used by end-to-end tests to prove the
   * scene is not blank. Returns the number of distinct (quantised) colours.
   */
  sampleScene(grid = 24): number {
    this.renderer.info.reset();
    if (this.composer) this.composer.render(0);
    else this.renderer.render(this.scene, this.iso.camera);
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    const px = new Uint8Array(4);
    const seen = new Set<number>();
    for (let j = 0; j < grid; j++) {
      for (let i = 0; i < grid; i++) {
        gl.readPixels(Math.floor(((i + 0.5) / grid) * w), Math.floor(((j + 0.5) / grid) * h), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        seen.add(((px[0] >> 4) << 8) | ((px[1] >> 4) << 4) | (px[2] >> 4));
      }
    }
    return seen.size;
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.unbindInput();
    this.resizeObserver.disconnect();
    this.unload();
    this.labels.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
    this.listeners.clear();
  }

  // ------------------------------------------------------------------------------------------ internals

  private applyView(update: () => void, animate: boolean) {
    const data = this.data!;
    const n = data.files.count;
    const prevStatus = this.view.status.slice();
    const prevTouched = this.view.touched.slice();
    const prevLevel = this.view.level.slice();
    update();
    this.applyTierOverrides();
    const now = this.time.value;
    const v = this.view;
    const bursts: Emitter[] = [];
    let changed = false;
    for (let i = 0; i < n; i++) {
      const was = prevStatus[i];
      const is = v.status[i];
      if (was !== is) changed = true;
      if (!animate) {
        this.progress[i] = 1;
        continue;
      }
      if ((was === STATUS_NONE && is !== STATUS_NONE) || (was !== is && is === STATUS_RUINED) || (was === STATUS_RUINED && is === STATUS_BUILT)) {
        this.progress[i] = 0;
        this.animating.set(i, now);
        if (bursts.length < 120 && this.isNear(i)) bursts.push(this.emitterAt(i, PARTICLE.Dust, 1));
      } else if (is === STATUS_BUILT && v.touched[i] > prevTouched[i]) {
        this.activity[i] = 1;
        this.activeFlash.add(i);
        if (v.level[i] > prevLevel[i] && bursts.length < 120 && this.isNear(i)) bursts.push(this.emitterAt(i, PARTICLE.Sparkle, 1));
      }
    }
    if (bursts.length && this.overlays.particles) this.particles?.burst(bursts);
    this.writeBase();
    this.writeDyn();
    if (this.lens !== 'none') this.writeLens();
    if (this.filter.minTier) this.setFilter(this.filter);
    if (changed) this.needsRefill = true;
    this.needsAdorn = true;
    this.needsEmitters = true;
    this.updateBuilders();
    if (this.selected >= 0) {
      this.links?.clear();
      this.buildSelectionLinks(this.selected);
    }
  }

  private isNear(b: number) {
    if (this.iso.pixelsPerTile < LOD.particles) return false;
    const [x, z] = this.buildings!.center(b);
    return this.grid!.mask[this.grid!.chunkOf(x, z)] === 1;
  }

  private emitterAt(b: number, type: number, intensity: number): Emitter {
    const [x, z] = this.buildings!.center(b);
    const y = type === PARTICLE.Dust ? 0.05 : this.buildings!.heightOf(b, this.view) * (type === PARTICLE.Sparkle ? 0.6 : 0.85);
    return { x, y, z, type, intensity, start: type === PARTICLE.Dust || type === PARTICLE.Sparkle ? this.time.value : -1 };
  }

  private emitTime() {
    this.emit('time', { commit: this.view.commit, time: this.view.time, playing: this.playingState });
  }

  private updateBuilders() {
    const data = this.data;
    if (!data || !this.actors || !this.buildings) return;
    const v = this.view;
    const windowMs = (v.commit === null ? 14 : 30) * 86_400_000;
    const best = new Map<number, number>();
    for (let b = 0; b < data.files.count; b++) {
      const c = v.toucher[b];
      if (c < 0 || v.status[b] !== STATUS_BUILT || v.touched[b] < v.time - windowMs) continue;
      if (data.files.flags[b] & (FLAG_VENDORED | FLAG_GENERATED)) continue;
      const cur = best.get(c);
      if (cur === undefined || v.touched[b] > v.touched[cur]) best.set(c, b);
    }
    const tasks: BuilderTask[] = [...best.entries()]
      .sort((a, b) => v.touched[b[1]] - v.touched[a[1]])
      .slice(0, 48)
      .map(([c, b]) => {
        const [cx, cz] = this.buildings!.center(b);
        return { contributor: c, building: b, cx, cz, half: data.files.size[b] / 2 - 0.05, color: hexToRgb(data.contributors[c]?.color ?? '#ffffff') };
      });
    this.actors.setTasks(tasks);
  }

  /** Number of contributors currently building (for the HUD). */
  get builderCount() {
    return this.actors?.count ?? 0;
  }

  private buildSelectionLinks(b: number) {
    if (!this.overlays.links || this.fog) return;
    const data = this.data!;
    const e = data.edges;
    const v = this.view;
    const top = (b2: number): [number, number, number] => {
      const [x, z] = this.buildings!.center(b2);
      return [x, this.buildings!.heightOf(b2, v) + 0.15, z];
    };
    const arcs: Arc[] = [];
    const related: number[] = [];
    const c: [number, number, number] = [0, 0, 0];
    const toHex = (rgb: [number, number, number]) =>
      `#${rgb.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
    const out: number[] = [];
    for (let k = e.outOffset[b]; k < e.outOffset[b + 1]; k++) out.push(e.outEdges[k]);
    const inn: number[] = [];
    for (let k = e.inOffset[b]; k < e.inOffset[b + 1]; k++) inn.push(e.inEdges[k]);
    out.sort((p, q) => e.weight[q] - e.weight[p]);
    inn.sort((p, q) => e.weight[q] - e.weight[p]);
    const isTest = data.files.role[b] === ROLE_INDEX.test;
    let ring = 0;
    for (const ei of out.slice(0, 80)) {
      const to = e.to[ei];
      if (v.status[to] !== STATUS_BUILT) continue;
      related.push(to);
      if (e.kind[ei] === EdgeKindCode.Test) {
        arcs.push({ from: top(b), to: top(to), color: '#4fd1ff', width: 0.06, speed: 1.6 });
        const [x0, z0] = this.buildings!.center(b);
        const [x1, z1] = this.buildings!.center(to);
        ring = Math.max(ring, Math.hypot(x1 - x0, z1 - z0) + 1);
      } else {
        // supplies flow from the dependency into the selected building, coloured by the debt they carry
        arcs.push({ from: top(to), to: top(b), color: toHex(sampleRamp(DEBT_RAMP, v.debt[to] / 100, c)), width: 0.05 + Math.min(0.08, e.weight[ei] * 0.02) });
      }
    }
    for (const ei of inn.slice(0, 80)) {
      const from = e.from[ei];
      if (v.status[from] !== STATUS_BUILT) continue;
      related.push(from);
      arcs.push(
        e.kind[ei] === EdgeKindCode.Test
          ? { from: top(from), to: top(b), color: '#4fd1ff', width: 0.06, speed: 1.6 }
          : { from: top(b), to: top(from), color: '#6aa8ff', width: 0.045, speed: 0.9 },
      );
    }
    this.links!.setArcs(arcs);
    if (isTest && ring > 0) {
      const [x, z] = this.buildings!.center(b);
      this.links!.addRing(x, z, Math.min(ring, 60));
    }
    this.related = related;
  }

  private buildDistrictRoutes(d: number) {
    if (!this.overlays.links) return;
    const L = this.data!.layout;
    const c: [number, number, number] = [0, 0, 0];
    const routes: { points: [number, number][]; color: string; width: number }[] = [];
    const maxW = Math.max(1, ...L.flows.filter((f) => f.from === d || f.to === d).map((f) => f.weight));
    L.flows.forEach((f, i) => {
      if (f.from !== d && f.to !== d) return;
      const path = L.flowPaths[i];
      if (!path || path.length < 2) return;
      // path runs dependent → dependency; debt travels the other way
      const pts: [number, number][] = [];
      let prevDir = -1;
      for (let k = path.length - 1; k >= 0; k--) {
        const t = path[k];
        const x = (t % L.width) + 0.5;
        const z = Math.floor(t / L.width) + 0.5;
        const next = k > 0 ? path[k - 1] : -1;
        const dir = next < 0 ? -2 : next - t;
        if (k === path.length - 1 || k === 0 || dir !== prevDir) pts.push([x, z]);
        prevDir = dir;
      }
      const rgb = sampleRamp(DEBT_RAMP, f.debt / 100, c);
      routes.push({
        points: pts,
        color: `#${rgb.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`,
        width: 0.1 + 0.22 * (f.weight / maxW),
      });
    });
    this.links!.addRoutes(routes.slice(0, 120));
  }

  private updateGroundSelection() {
    if (!this.ground || !this.data) return;
    const f = this.data.files;
    const u = this.ground.uniforms;
    if (this.selected >= 0) u.uSel.value.set(f.x[this.selected], f.y[this.selected], f.size[this.selected], 1);
    else u.uSel.value.set(0, 0, 0, 0);
    if (this.hovered >= 0 && this.hovered !== this.selected) u.uHov.value.set(f.x[this.hovered], f.y[this.hovered], f.size[this.hovered], 1);
    else u.uHov.value.set(0, 0, 0, 0);
    const d = this.selectedDistrict >= 0 ? this.data.districts[this.selectedDistrict] : null;
    if (d) u.uDist.value.set(d.x, d.y, d.w, d.h);
    else u.uDist.value.set(0, 0, 0, 0);
  }

  private continuousEmitters(): Emitter[] {
    const data = this.data!;
    const v = this.view;
    const list: Emitter[] = [];
    if (!this.overlays.particles || this.iso.pixelsPerTile < LOD.particles) return list;
    const f = data.files;
    const mask = this.grid!.mask;
    for (let b = 0; b < f.count; b++) {
      if (v.status[b] !== STATUS_BUILT || v.tier[b] < 3) continue;
      const [x, z] = this.buildings!.center(b);
      if (!mask[this.grid!.chunkOf(x, z)]) continue;
      if (v.tier[b] >= 4) {
        list.push(this.emitterAt(b, PARTICLE.Fire, 1), this.emitterAt(b, PARTICLE.Ember, 1), this.emitterAt(b, PARTICLE.DarkSmoke, 1.1));
      } else list.push(this.emitterAt(b, PARTICLE.Smoke, 0.8));
    }
    // smog along roads that carry debt
    const L = data.layout;
    const vr = this.iso.visibleRect(2);
    const x0 = Math.max(0, Math.floor(vr.x0));
    const x1 = Math.min(L.width - 1, Math.ceil(vr.x1));
    const z0 = Math.max(0, Math.floor(vr.z0));
    const z1 = Math.min(L.height - 1, Math.ceil(vr.z1));
    let smog = 0;
    for (let z = z0; z <= z1 && smog < 1500; z++) {
      for (let x = x0; x <= x1; x++) {
        const t = z * L.width + x;
        if (L.tiles[t] !== Tile.Road || L.roadTraffic[t] <= 0) continue;
        const k = (L.roadDebt[t] - 38) / 30;
        if (k <= 0 || hash2(x, z, 31) > 0.35 * Math.min(1, k)) continue;
        list.push({ x: x + 0.5, y: 0.1, z: z + 0.5, type: PARTICLE.Smog, intensity: Math.min(1.2, 0.5 + k), start: -1 });
        smog++;
      }
    }
    return list;
  }

  private applyQuality() {
    const q = QUALITY[this.quality];
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
    this.renderer.setPixelRatio(this.pixelArt ? 0.5 : Math.min(dpr, q.pixelRatio));
    this.renderer.shadowMap.enabled = q.shadows > 0;
    if (q.shadows > 0) {
      this.sun.shadow.mapSize.set(q.shadows, q.shadows);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    if (q.bloom && !this.pixelArt) {
      if (!this.composer) {
        const size = this.renderer.getDrawingBufferSize(new Vector2());
        const rt = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: 4 });
        this.composer = new EffectComposer(this.renderer, rt);
        this.composer.addPass(new RenderPass(this.scene, this.iso.camera));
        this.bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.45, 0.35, 0.92);
        this.composer.addPass(this.bloom);
        this.composer.addPass(new OutputPass());
      }
    } else if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloom = null;
    }
    this.resize();
  }

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.iso.setViewport(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.grid?.forceDirty();
  }

  private frame() {
    if (this.disposed) return;
    const nowMs = performance.now();
    const dt = Math.min(0.1, (nowMs - this.last) / 1000);
    this.last = nowMs;
    this.time.value += dt;
    this.frames++;
    this.frameAccum += dt;

    this.handleKeys(dt);
    const moved = this.iso.update(dt);
    if (!this.data) {
      this.renderer.render(this.scene, this.iso.camera);
      return;
    }
    this.frameHook?.(dt);
    if (this.nightK !== this.nightGoal) {
      const step = dt / 1.4;
      this.nightK = this.nightGoal > this.nightK ? Math.min(this.nightGoal, this.nightK + step) : Math.max(this.nightGoal, this.nightK - step);
      this.applyNight();
    }
    this.advancePlayback(dt);
    this.animate(dt);
    if (this.hoverPos.dirty) this.updateHover();

    const ppt = this.iso.pixelsPerTile;
    if (this.ground) this.ground.uniforms.uPx.value = ppt;
    if (this.particles) this.particles.uniforms.uPx.value = this.iso.pixelsPerUnit;
    const lod = ppt >= LOD.buildings ? 0 : 1;
    const lodKey = `${lod}|${ppt >= LOD.walls}|${ppt >= LOD.decor}|${ppt >= LOD.props && this.overlays.props}|${ppt >= LOD.particles}`;
    if (lodKey !== this.lastLodKey) {
      this.lastLodKey = lodKey;
      this.buildings!.lod = lod;
      this.needsRefill = true;
      this.needsEmitters = true;
    }
    const chunksChanged = this.grid!.update(this.iso.visibleRect(ppt < LOD.buildings ? 2 : 8));
    if (chunksChanged) {
      this.needsRefill = true;
      this.needsEmitters = true;
    }
    if (this.needsAdorn) {
      this.buildAdornments();
      this.needsAdorn = false;
      this.needsRefill = true;
    }
    if (this.needsRefill) {
      this.buildings!.refill(this.view);
      for (const [name, l] of this.props!.layers) {
        l.enabled = name.startsWith('wall') ? ppt >= LOD.walls : name === 'boat' || name === 'palm' ? ppt >= LOD.walls : ppt >= LOD.decor;
      }
      for (const l of this.adorn!.layers.values()) l.enabled = this.overlays.props && ppt >= LOD.props;
      this.props!.refill();
      this.adorn!.refill();
      this.needsRefill = false;
    }
    if (this.needsEmitters && this.particles) {
      this.particles.setContinuous(this.continuousEmitters());
      this.needsEmitters = false;
    }
    if (this.particles && Math.floor(this.time.value * 2) !== Math.floor((this.time.value - dt) * 2)) this.particles.prune();
    if (this.actors) {
      this.actors.enabled = this.overlays.actors && ppt >= LOD.actors;
      this.actors.update(this.time.value);
    }
    if (this.markerSpecs.length) this.puzzleMarkers?.update(this.time.value, this.iso.state.viewSize);

    // sun follows the view so shadows stay crisp where the camera looks
    const s = this.iso.state;
    const useShadows = this.renderer.shadowMap.enabled && ppt >= LOD.shadows;
    this.sun.castShadow = useShadows;
    this.sun.position.set(s.x + 60, 110, s.z + 35);
    this.sun.target.position.set(s.x, 0, s.z);
    const ext = Math.max(s.viewSize * (this.iso.width / this.iso.height), s.viewSize * 2) * 0.62;
    const cam = this.sun.shadow.camera;
    if (cam.right !== ext) {
      cam.left = -ext;
      cam.right = ext;
      cam.top = ext;
      cam.bottom = -ext;
      cam.near = 1;
      cam.far = 400;
      cam.updateProjectionMatrix();
    }

    this.stateTex!.flush();
    const bu = this.buildingUniforms!;
    const head = this.view.commit === null && this.overlays.facades;
    bu.uFacadeOn.value = head && ppt >= LOD.facades ? 1 : 0;
    const selB = head ? this.selected : -1;
    bu.uSelSym.value.set(selB, selB >= 0 && this.facadeHighlight[0] === selB ? this.facadeHighlight[1] : -1);
    this.renderer.info.reset();
    const shake = this.shakeAmt > 0.002;
    const camPos = this.iso.camera.position;
    const sx = shake ? (Math.random() - 0.5) * this.shakeAmt * s.viewSize * 0.012 : 0;
    const sz = shake ? (Math.random() - 0.5) * this.shakeAmt * s.viewSize * 0.012 : 0;
    if (shake) {
      camPos.x += sx;
      camPos.z += sz;
      this.iso.camera.updateMatrixWorld();
      this.shakeAmt *= Math.exp(-dt * 7);
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.iso.camera);
    if (shake) {
      camPos.x -= sx;
      camPos.z -= sz;
      this.iso.camera.updateMatrixWorld();
    }
    this.battleLayer?.draw2d();

    if (moved || chunksChanged) {
      this.labels.enabled = this.overlays.labels;
      this.labels.update(this.iso);
    }
    this.cameraTimer += dt;
    if (moved && this.cameraTimer > 0.066) {
      this.cameraTimer = 0;
      this.emit('camera', { x: s.x, z: s.z, viewSize: s.viewSize, azimuth: s.azimuth, polygon: this.iso.groundPolygon() });
    }
    this.tickStats(dt, lod, this.buildings!.visibleCount);
  }

  private applyNight() {
    const k = this.nightK;
    const lerpColor = (a: string, b: string) => new Color(a).lerp(new Color(b), k);
    // moonlight, not darkness: the city has to stay readable while the bugs move
    this.hemi.intensity = 1.35 + (0.78 - 1.35) * k;
    this.hemi.color.copy(lerpColor('#e8f4ff', '#9fb6ff'));
    this.sun.intensity = 2.6 + (1.05 - 2.6) * k;
    this.sun.color.copy(lerpColor('#fff1d6', '#b8c8ff'));
    (this.scene.background as Color).copy(lerpColor('#2a64a6', '#132550'));
    if (this.buildingUniforms) this.buildingUniforms.uNight.value = k;
    if (this.battleLayer) this.battleLayer.night = k;
  }

  private tickStats(dt: number, lod: number, buildings: number) {
    this.statsTimer += dt;
    if (this.statsTimer > 0.5) {
      const info = this.renderer.info.render;
      this.emit('stats', {
        fps: Math.round(this.frames / this.frameAccum),
        frameMs: Math.round((this.frameAccum / this.frames) * 10000) / 10,
        drawCalls: info.calls,
        triangles: info.triangles,
        buildings,
        particles: this.particles?.count ?? 0,
        lod,
        pixelsPerTile: Math.round(this.iso.pixelsPerTile * 10) / 10,
      });
      this.statsTimer = 0;
      this.frames = 0;
      this.frameAccum = 0;
    }
  }

  private advancePlayback(dt: number) {
    const tl = this.data?.timeline;
    if (!this.playingState || !tl) return;
    const next = this.playhead + this.speed * dt;
    const commit = Math.floor(next);
    if (commit >= tl.commitCount - 1) {
      this.playingState = false;
      this.setTime(null, { animate: true });
      return;
    }
    const prev = this.view.commit ?? -1;
    if (commit !== prev) {
      this.setTime(commit, { animate: commit - prev < 80 });
    }
    this.playhead = next;
  }

  private animate(dt: number) {
    if (!this.animating.size && !this.activeFlash.size) return;
    const now = this.time.value;
    for (const [b, start] of this.animating) {
      const t = Math.min(1, (now - start) / 0.7);
      this.progress[b] = 1 - Math.pow(1 - t, 3) * (1 - 0.15 * Math.sin(t * 9)) || 0.004;
      if (t >= 1) {
        this.progress[b] = 1;
        this.animating.delete(b);
      }
      this.writeDynOne(b);
    }
    for (const b of this.activeFlash) {
      this.activity[b] *= Math.exp(-dt * 1.6);
      if (this.activity[b] < 0.02) {
        this.activity[b] = 0;
        this.activeFlash.delete(b);
      }
      this.writeDynOne(b);
    }
  }

  // ------------------------------------------------------------------------------------------ input

  private pick(px: number, py: number) {
    const data = this.data!;
    const L = data.layout;
    return pickGrid(this.iso.ray(px, py), L.width, L.height, L.tileBuilding, L.tileDistrict, (b) =>
      this.view.status[b] === STATUS_NONE ? -1 : this.buildings!.heightOf(b, this.view),
    10);
  }

  private updateHover() {
    this.hoverPos.dirty = false;
    if (!this.data || this.dragged) return;
    const { x, y } = this.hoverPos;
    const hit = x < 0 ? { building: -1, district: -1 } : this.pick(x, y);
    if (hit.building !== this.hovered) {
      const prev = this.hovered;
      this.hovered = hit.building;
      this.writeDynOne(prev);
      this.writeDynOne(this.hovered);
      this.updateGroundSelection();
      this.canvas.style.cursor = hit.building >= 0 ? 'pointer' : '';
    }
    this.emit('hover', { building: hit.building, district: hit.district, x, y });
  }

  private onPointerDown = (e: PointerEvent) => {
    this.canvas.focus({ preventScroll: true });
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) {
      this.dragStart = { x: e.clientX, y: e.clientY };
      this.dragged = false;
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.dragged = true;
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const prev = this.pointers.get(e.pointerId);
    if (prev) {
      if (this.pointers.size === 2) {
        const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)![1];
        const dist = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        if (this.pinchDist > 0) this.iso.zoomBy(this.pinchDist / dist, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2, rect);
        this.pinchDist = dist;
      } else if (this.dragStart) {
        if (!this.dragged && Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y) > 4) this.dragged = true;
        if (this.dragged) {
          const a = this.iso.groundAt(prev.x - rect.left, prev.y - rect.top);
          const b = this.iso.groundAt(e.clientX - rect.left, e.clientY - rect.top);
          if (a && b) {
            this.iso.panBy(a.x - b.x, a.z - b.z);
            Object.assign(this.iso.state, { x: this.iso.goal.x, z: this.iso.goal.z });
            this.iso.apply();
          }
        }
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    this.hoverPos = { x: e.clientX - rect.left, y: e.clientY - rect.top, dirty: true };
  };

  private onPointerUp = (e: PointerEvent) => {
    const wasDrag = this.dragged;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) {
      if (!wasDrag && this.data && e.button === 0) {
        const rect = this.canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const hit = this.pick(px, py);
        if (this.tapMode) this.emit('tap', { building: hit.building, district: hit.district, x: px, y: py });
        else if (hit.building >= 0) this.select(hit.building);
        else if (hit.district >= 0) this.selectDistrict(hit.district);
        else {
          this.select(null);
          this.selectDistrict(null);
        }
      }
      this.dragStart = null;
      this.dragged = false;
      this.pinchDist = 0;
    }
  };

  private onPointerLeave = () => {
    this.hoverPos = { x: -1, y: -1, dirty: true };
  };

  private onDblClick = (e: MouseEvent) => {
    if (!this.data || this.tapMode) return;
    const rect = this.canvas.getBoundingClientRect();
    const hit = this.pick(e.clientX - rect.left, e.clientY - rect.top);
    // double-clicking a building that was already selected before this click sequence = go inside
    const enterable = hit.building >= 0 && !(this.data.files.flags[hit.building] & FLAG_SYNTHETIC);
    if (enterable && hit.building === this.selected && performance.now() - this.selectStamp > 650) this.emit('enter', { building: hit.building });
    else if (hit.building >= 0) this.select(hit.building, { fly: true });
    else if (hit.district >= 0) this.selectDistrict(hit.district, { fly: true });
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const delta = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    this.iso.zoomBy(Math.exp(delta * 0.0013), e.clientX, e.clientY, rect);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.keyboard) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'q') this.rotate(-1);
    else if (k === 'e') this.rotate(1);
    else if (k === '+' || k === '=') this.zoom(0.8);
    else if (k === '-' || k === '_') this.zoom(1.25);
    else if (k === 'f' && this.selected >= 0) this.focus(this.selected);
    else if (k === 'home' || k === 'h') this.resetView();
    else if (k === 'enter' && !this.tapMode && this.selected >= 0 && !(this.data && this.data.files.flags[this.selected] & FLAG_SYNTHETIC)) this.emit('enter', { building: this.selected });
    else if (k === 'escape') {
      if (this.tapMode) return;
      this.select(null);
      this.selectDistrict(null);
    } else this.keys.add(k);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private onBlur = () => this.keys.clear();

  private handleKeys(dt: number) {
    if (!this.keys.size) return;
    const speed = 900 * dt;
    let px = 0;
    let py = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) px -= speed;
    if (this.keys.has('d') || this.keys.has('arrowright')) px += speed;
    if (this.keys.has('w') || this.keys.has('arrowup')) py -= speed;
    if (this.keys.has('s') || this.keys.has('arrowdown')) py += speed;
    if (px || py) this.iso.panScreen(px, py);
  }

  private bindInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', this.onPointerDown);
    c.addEventListener('pointermove', this.onPointerMove);
    c.addEventListener('pointerup', this.onPointerUp);
    c.addEventListener('pointercancel', this.onPointerUp);
    c.addEventListener('pointerleave', this.onPointerLeave);
    c.addEventListener('dblclick', this.onDblClick);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private unbindInput() {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerUp);
    c.removeEventListener('pointerleave', this.onPointerLeave);
    c.removeEventListener('dblclick', this.onDblClick);
    c.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
