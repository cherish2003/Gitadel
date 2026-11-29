import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type BufferGeometry, type Material } from 'three';
import { bugGeometries, defenseGeometries, shotGeometries } from './geometries';

/** One instanced mesh whose instances are rewritten every frame (units, projectiles, turrets). */
class InstanceBatch {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private off!: InstancedBufferAttribute;
  private scl!: InstancedBufferAttribute;
  private col!: InstancedBufferAttribute;
  private anim!: InstancedBufferAttribute;
  private capacity = 0;
  count = 0;

  constructor(base: BufferGeometry, material: Material, depth: Material | null, shadows: boolean) {
    for (const [name, attr] of Object.entries(base.attributes)) this.geometry.setAttribute(name, attr);
    this.geometry.setIndex(base.index);
    this.grow(32);
    this.mesh = new Mesh(this.geometry, material);
    if (depth) this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = shadows;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  private grow(n: number) {
    const cap = Math.max(n, this.capacity * 2);
    const mk = (size: number, old?: InstancedBufferAttribute) => {
      const a = new InstancedBufferAttribute(new Float32Array(cap * size), size);
      if (old) (a.array as Float32Array).set(old.array as Float32Array);
      a.setUsage(DynamicDrawUsage);
      return a;
    };
    this.off = mk(4, this.off);
    this.scl = mk(3, this.scl);
    this.col = mk(4, this.col);
    this.anim = mk(2, this.anim);
    this.geometry.setAttribute('aOffset', this.off);
    this.geometry.setAttribute('aScale', this.scl);
    this.geometry.setAttribute('aColor', this.col);
    this.geometry.setAttribute('aAnim', this.anim);
    this.capacity = cap;
  }

  begin() {
    this.count = 0;
  }

  push(x: number, y: number, z: number, rot: number, sx: number, sy: number, sz: number, r = 1, g = 1, b = 1, emissive = 0, animKind = 0, animAmt = 0) {
    if (this.count >= this.capacity) this.grow(this.count + 1);
    const i = this.count++;
    const o = this.off.array as Float32Array;
    const s = this.scl.array as Float32Array;
    const c = this.col.array as Float32Array;
    const a = this.anim.array as Float32Array;
    o[i * 4] = x;
    o[i * 4 + 1] = y;
    o[i * 4 + 2] = z;
    o[i * 4 + 3] = rot;
    s[i * 3] = sx;
    s[i * 3 + 1] = sy;
    s[i * 3 + 2] = sz;
    c[i * 4] = r;
    c[i * 4 + 1] = g;
    c[i * 4 + 2] = b;
    c[i * 4 + 3] = emissive;
    a[i * 2] = animKind;
    a[i * 2 + 1] = animAmt;
  }

  end() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const attr of [this.off, this.scl, this.col, this.anim]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.count * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  dispose() {
    this.geometry.dispose();
  }
}

/** What the engine needs to know to draw the battle (provided by CityEngine). */
export interface BattleHost {
  center(b: number): [number, number];
  height(b: number): number;
  size(b: number): number;
  project(x: number, y: number, z: number): { x: number; y: number };
  pixelsPerUnit(): number;
}

export interface UnitView {
  id: number;
  /** Index into BUG_KINDS. */
  kind: number;
  x: number;
  z: number;
  heading: number;
  scale: number;
  /** 0..1 */
  hp: number;
  /** 0 = hatching, 1 = walking, 2 = inside a building. */
  phase: number;
  /** Progress of the current phase (hatching / dwelling), 0..1. */
  k: number;
  /** 0..1 white flash after a hit. */
  flash: number;
  /** Highlighted (hotfix target under the cursor). */
  hot?: boolean;
}

export interface ShotView {
  /** 0 arrow, 1 ball, 2 bolt. */
  kind: number;
  from: [number, number, number];
  to: [number, number, number];
  /** Flight progress 0..1. */
  k: number;
}

export interface TurretView {
  host: number;
  kind: 'unit' | 'integration' | 'e2e' | 'types';
  /** Perk colours (unit towers). */
  perks?: string[];
  /** 0..1 build-up animation. */
  build?: number;
  /** Recent shot recoil 0..1. */
  recoil?: number;
}

export interface Badge {
  building: number;
  /** Glyph + count pairs, e.g. [['🐜', 2], ['?', 1]]. */
  items: [string, number][];
  /** Defenses on the file, e.g. '🏹📏'. */
  guards?: string;
  tone: 'threat' | 'covered' | 'partial' | 'hidden' | 'muted' | 'defense';
}

interface Floater {
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  big: boolean;
  start: number;
}

const BUG_EMISSIVE = [0.25, 0.3, 0.9, 0.12, 0.25];
/** Ring colours by bug kind (BUG_KINDS order). */
const KIND_COLORS = ['#ff9f1c', '#c084fc', '#7fe7ff', '#cbd5e1', '#86efac'];

/**
 * The battle overlay of the city: bugs walking the streets, projectiles, defenses on the roofs, and a 2D layer
 * for health bars, threat badges and floating text. Pure presentation: the simulation lives in src/siege.
 */
export class BattleLayer {
  readonly group = new Group();
  private readonly units: InstanceBatch[];
  private readonly shots: InstanceBatch[];
  private readonly towers: Record<'unit' | 'integration' | 'e2e' | 'fence' | 'gem', InstanceBatch>;
  private readonly geos: BufferGeometry[] = [];
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private frameUnits: UnitView[] = [];
  private turrets: TurretView[] = [];
  private badges: Badge[] = [];
  private floaters: Floater[] = [];
  private dirty2d = false;
  private nightFactor = 0;

  constructor(
    private readonly host: BattleHost,
    material: Material,
    depth: Material,
    container: HTMLElement,
  ) {
    const bugs = bugGeometries();
    const shots = shotGeometries();
    const d = defenseGeometries();
    this.geos.push(...bugs, ...shots, ...Object.values(d));
    this.units = bugs.map((g) => new InstanceBatch(g, material, depth, true));
    this.shots = shots.map((g) => new InstanceBatch(g, material, null, false));
    this.towers = {
      unit: new InstanceBatch(d.unit, material, depth, true),
      integration: new InstanceBatch(d.integration, material, depth, true),
      e2e: new InstanceBatch(d.e2e, material, depth, true),
      fence: new InstanceBatch(d.fence, material, depth, false),
      gem: new InstanceBatch(d.gem, material, null, false),
    };
    for (const b of [...this.units, ...this.shots, ...Object.values(this.towers)]) this.group.add(b.mesh);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'cc-battle2d';
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
  }

  set night(k: number) {
    this.nightFactor = k;
  }

  // ---------------------------------------------------------------------------------------------- defenses

  setTurrets(list: TurretView[]) {
    this.turrets = list;
    this.drawTurrets(0);
  }

  private drawTurrets(time: number) {
    const t = this.towers;
    for (const b of Object.values(t)) b.begin();
    const glow = 0.15 + this.nightFactor * 0.35;
    for (const v of this.turrets) {
      const [cx, cz] = this.host.center(v.host);
      const s = this.host.size(v.host);
      const h = this.host.height(v.host);
      const grow = v.build ?? 1;
      const pop = grow < 1 ? 1 - Math.pow(1 - grow, 3) * 0.6 + Math.sin(grow * 9) * 0.08 * (1 - grow) : 1;
      if (v.kind === 'types') {
        const span = s + 0.35;
        t.fence.push(cx, 0, cz, 0, span, pop, span, 1, 1, 1, glow * 0.6);
        continue;
      }
      const off = v.kind === 'integration' ? -0.28 : v.kind === 'unit' ? 0.28 : 0;
      const x = cx + off * s;
      const z = cz - off * s;
      const kick = (v.recoil ?? 0) * 0.08;
      const sc = (v.kind === 'e2e' ? 1.5 : 1.15) * pop;
      const rot = v.kind === 'integration' ? -Math.PI / 4 : v.kind === 'e2e' ? time * 0.8 : 0;
      t[v.kind].push(x, h - kick, z, rot, sc, sc, sc, 1, 1, 1, v.kind === 'e2e' ? 0.35 + glow : glow * 0.4, 0, 0);
      (v.perks ?? []).forEach((color, i) => {
        const a = time * 1.6 + (i / Math.max(1, v.perks!.length)) * Math.PI * 2;
        const [r, g, bl] = hexRgb(color);
        t.gem.push(x + Math.cos(a) * 0.32, h + 0.55 + i * 0.05, z + Math.sin(a) * 0.32, a, 1.2, 1.2, 1.2, r, g, bl, 0.6);
      });
    }
    for (const b of Object.values(t)) b.end();
  }

  // ---------------------------------------------------------------------------------------------- per frame

  update(time: number, units: UnitView[], shots: ShotView[]) {
    this.frameUnits = units;
    for (const b of this.units) b.begin();
    for (const u of units) {
      const batch = this.units[u.kind];
      if (!batch) continue;
      let s = u.scale;
      let y = 0;
      if (u.phase === 0) {
        s *= Math.min(1, 0.15 + u.k * 0.95);
        y = (1 - u.k) * -0.15;
      } else if (u.phase === 2) s *= 0.55 + 0.45 * Math.abs(Math.cos(u.k * Math.PI));
      const f = u.flash;
      const c = 1 + f * 2.2 + (u.hot ? 0.8 : 0);
      const em = BUG_EMISSIVE[u.kind] * (0.6 + this.nightFactor) + f * 0.8 + (u.hot ? 0.6 : 0);
      batch.push(u.x, y, u.z, -u.heading, s, s, s, c, c, c, em, 5, u.phase === 1 ? 0.05 * s : 0.01);
    }
    for (const b of this.units) b.end();

    for (const b of this.shots) b.begin();
    for (const sh of shots) {
      const batch = this.shots[sh.kind];
      if (!batch) continue;
      const [x0, y0, z0] = sh.from;
      const [x1, y1, z1] = sh.to;
      const k = sh.k;
      const lift = sh.kind === 1 ? 2.2 : sh.kind === 0 ? 0.6 : 0.15;
      const x = x0 + (x1 - x0) * k;
      const z = z0 + (z1 - z0) * k;
      const y = y0 + (y1 - y0) * k + lift * 4 * k * (1 - k);
      const heading = Math.atan2(x1 - x0, z1 - z0);
      const sc = sh.kind === 2 ? 1.3 : 1.25;
      batch.push(x, y, z, -heading, sc, sc, sc, 1.2, 1.2, 1.2, sh.kind === 0 ? 0.7 : sh.kind === 2 ? 1.6 : 0.5, sh.kind === 2 ? 2 : 0, sh.kind === 2 ? 12 : 0);
    }
    for (const b of this.shots) b.end();
    if (this.turrets.length) this.drawTurrets(time);
  }

  setBadges(badges: Badge[]) {
    this.badges = badges;
    this.dirty2d = true;
  }

  float(x: number, y: number, z: number, text: string, color: string, big = false, now = performance.now() / 1000) {
    this.floaters.push({ x, y, z, text, color, big, start: now });
    if (this.floaters.length > 60) this.floaters.shift();
  }

  clear() {
    this.frameUnits = [];
    this.badges = [];
    this.floaters = [];
    this.turrets = [];
    for (const b of [...this.units, ...this.shots, ...Object.values(this.towers)]) {
      b.begin();
      b.end();
    }
    this.dirty2d = true;
  }

  /** Draws the 2D layer (call after the 3D render, every frame). */
  draw2d() {
    const now = performance.now() / 1000;
    this.floaters = this.floaters.filter((f) => now - f.start < 1.3);
    const busy = this.frameUnits.length || this.badges.length || this.floaters.length;
    if (!busy && !this.dirty2d) return;
    this.dirty2d = busy > 0;
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const ppu = this.host.pixelsPerUnit();
    const zoom = Math.max(0.85, Math.min(1.4, ppu / 14));

    // threat badges over buildings
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const bd of this.badges) {
      const [cx, cz] = this.host.center(bd.building);
      const p = this.host.project(cx, this.host.height(bd.building) + 0.9, cz);
      if (p.x < -60 || p.y < -40 || p.x > w + 60 || p.y > h + 40) continue;
      const threats = bd.items.map(([glyph, n]) => (n > 1 ? `${glyph}×${n}` : glyph)).join(' ');
      const label = bd.guards ? (threats ? `${bd.guards} │ ${threats}` : bd.guards) : threats;
      g.font = `700 ${Math.round(13 * zoom)}px Nunito, system-ui, sans-serif`;
      const tw = g.measureText(label).width + 14 * zoom;
      const th = 22 * zoom;
      const fill =
        bd.tone === 'covered'
          ? 'rgba(22,101,52,0.92)'
          : bd.tone === 'partial'
            ? 'rgba(146,98,12,0.92)'
            : bd.tone === 'hidden'
              ? 'rgba(55,65,81,0.92)'
              : bd.tone === 'defense'
                ? 'rgba(30,64,175,0.9)'
                : bd.tone === 'muted'
                  ? 'rgba(30,30,40,0.6)'
                  : 'rgba(153,27,27,0.92)';
      const stroke =
        bd.tone === 'covered' ? '#4ade80' : bd.tone === 'partial' ? '#fbbf24' : bd.tone === 'hidden' ? '#9ca3af' : bd.tone === 'defense' ? '#93c5fd' : bd.tone === 'muted' ? '#6b7280' : '#f87171';
      g.fillStyle = 'rgba(0,0,0,0.35)';
      roundRect(g, p.x - tw / 2 + 2, p.y - th / 2 + 3, tw, th, th / 2);
      g.fill();
      g.fillStyle = fill;
      g.strokeStyle = stroke;
      g.lineWidth = 2;
      roundRect(g, p.x - tw / 2, p.y - th / 2, tw, th, th / 2);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(p.x - 5 * zoom, p.y + th / 2 - 1);
      g.lineTo(p.x + 5 * zoom, p.y + th / 2 - 1);
      g.lineTo(p.x, p.y + th / 2 + 6 * zoom);
      g.closePath();
      g.fillStyle = stroke;
      g.fill();
      g.fillStyle = '#fff';
      g.fillText(label, p.x, p.y + 1);
    }

    // health bars, with a ring on the ground in the bug's colour so small units stay easy to spot
    for (const u of this.frameUnits) {
      if (u.phase === 2) continue;
      const foot = this.host.project(u.x, 0.02, u.z);
      if (foot.x < -30 || foot.y < -30 || foot.x > w + 30 || foot.y > h + 30) continue;
      const rr = Math.max(7, ppu * 0.32 * u.scale);
      g.strokeStyle = KIND_COLORS[u.kind] ?? '#fff';
      g.globalAlpha = 0.85;
      g.lineWidth = 2.5;
      g.beginPath();
      g.ellipse(foot.x, foot.y, rr, rr * 0.5, 0, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      const p = this.host.project(u.x, 0.5 * u.scale + 0.2, u.z);
      const bw = Math.round((u.scale > 3 ? 36 : 24) * zoom);
      const bh = Math.max(3, Math.round(4 * zoom));
      g.fillStyle = 'rgba(0,0,0,0.65)';
      g.fillRect(p.x - bw / 2 - 1, p.y - 1, bw + 2, bh + 2);
      g.fillStyle = u.hp > 0.6 ? '#4ade80' : u.hp > 0.3 ? '#facc15' : '#f87171';
      g.fillRect(p.x - bw / 2, p.y, bw * Math.max(0, u.hp), bh);
      if (u.hot) {
        g.strokeStyle = '#ffd23f';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(p.x, p.y + 14 * zoom, 16 * zoom, 0, Math.PI * 2);
        g.stroke();
      }
    }

    // floating text
    for (const f of this.floaters) {
      const age = (now - f.start) / 1.3;
      const p = this.host.project(f.x, f.y + age * 1.6, f.z);
      g.globalAlpha = Math.min(1, (1 - age) * 2.2);
      g.font = `${f.big ? 900 : 800} ${Math.round((f.big ? 22 : 14) * zoom * (age < 0.12 ? 0.6 + age * 3.4 : 1))}px 'Lilita One', Nunito, system-ui, sans-serif`;
      g.lineWidth = f.big ? 5 : 3.5;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(f.text, p.x, p.y);
      g.fillStyle = f.color;
      g.fillText(f.text, p.x, p.y);
      g.globalAlpha = 1;
    }
  }

  dispose() {
    for (const b of [...this.units, ...this.shots, ...Object.values(this.towers)]) b.dispose();
    for (const g of this.geos) g.dispose();
    this.canvas.remove();
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const hexCache = new Map<string, [number, number, number]>();
function hexRgb(hex: string): [number, number, number] {
  let v = hexCache.get(hex);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    hexCache.set(hex, v);
  }
  return v;
}
