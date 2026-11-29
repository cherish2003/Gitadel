import { Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { GeoBuilder, PART, SHADE, lin } from './buildings/geo';

/** Marker tones used by training puzzles. */
export type MarkerTone = 'mark' | 'probe' | 'hit' | 'miss' | 'wrong' | 'epicenter' | 'answer' | 'hint';

export const MARKER_COLORS: Record<MarkerTone, string> = {
  mark: '#ffb020',
  probe: '#4fd1ff',
  hit: '#5be37d',
  miss: '#ff4a3a',
  wrong: '#8a93a6',
  epicenter: '#ff3d9a',
  answer: '#ff3b3b',
  hint: '#4fd1ff',
};

export interface Marker {
  x: number;
  /** Top of the building the marker floats over. */
  y: number;
  z: number;
  tone: MarkerTone;
}

const C = PART.Custom;
const MAX = 512;

function flagGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  b.box(0, 0, 0, 0.07, 1.25, 0.07, SHADE(0.35), C);
  b.box(0.27, 0.86, 0, 0.46, 0.34, 0.04, SHADE(1), C);
  b.pyramid(0, 1.25, 0, 0.22, 0.22, 0.2, SHADE(1), C, 'none');
  b.pyramid(0, 1.25, 0, 0.22, 0.22, -0.2, SHADE(1), C, 'none');
  return b.build();
}

function crossGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  b.box(0, 0, 0, 0.07, 0.6, 0.07, SHADE(0.35), C);
  const g = lin('#ffffff');
  for (const a of [-1, 1]) {
    for (let i = -3; i <= 3; i++) b.box(i * 0.08, 0.9 + i * 0.08 * a, 0, 0.1, 0.1, 0.06, g, C);
  }
  return b.build();
}

/** Floating flags (and crosses for wrong guesses) over buildings, sized to stay readable at any zoom. */
export class PuzzleMarkers {
  readonly group = new Group();
  private readonly flags: InstancedMesh;
  private readonly crosses: InstancedMesh;
  private readonly material = new MeshBasicMaterial({ vertexColors: true });
  private markers: Marker[] = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly c = new Color();

  constructor() {
    this.flags = new InstancedMesh(flagGeometry(), this.material, MAX);
    this.crosses = new InstancedMesh(crossGeometry(), this.material, MAX);
    for (const im of [this.flags, this.crosses]) {
      im.count = 0;
      im.frustumCulled = false;
      im.renderOrder = 7;
      im.instanceMatrix.setUsage(DynamicDrawUsage);
      im.setColorAt(0, this.c.set('#ffffff'));
      this.group.add(im);
    }
    this.group.name = 'puzzle-markers';
  }

  set(markers: Marker[]) {
    this.markers = markers.slice(0, MAX * 2);
    let nf = 0;
    let nc = 0;
    for (const mk of this.markers) {
      const im = mk.tone === 'wrong' ? this.crosses : this.flags;
      const i = mk.tone === 'wrong' ? nc++ : nf++;
      if (i >= MAX) continue;
      im.setColorAt(i, this.c.set(MARKER_COLORS[mk.tone]).multiplyScalar(mk.tone === 'epicenter' || mk.tone === 'answer' ? 1.6 : 1.15));
    }
    this.flags.count = Math.min(MAX, nf);
    this.crosses.count = Math.min(MAX, nc);
    for (const im of [this.flags, this.crosses]) if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  /** Bobs the flags and scales them with the zoom (viewSize = visible world height). */
  update(time: number, viewSize: number) {
    if (!this.markers.length) return;
    const k = Math.min(7, Math.max(1, viewSize / 26));
    let nf = 0;
    let nc = 0;
    this.markers.forEach((mk, j) => {
      const wrong = mk.tone === 'wrong';
      const im = wrong ? this.crosses : this.flags;
      const i = wrong ? nc++ : nf++;
      if (i >= MAX) return;
      const big = mk.tone === 'epicenter' || mk.tone === 'answer' ? 1.5 : mk.tone === 'probe' ? 0.7 : 1;
      this.p.set(mk.x, mk.y + 0.25 + Math.sin(time * 2.2 + j * 1.7) * 0.12 * k, mk.z);
      this.q.setFromAxisAngle(this.s.set(0, 1, 0), wrong ? Math.PI / 4 : Math.sin(time * 0.8 + j) * 0.3);
      this.s.setScalar(k * big);
      im.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    });
    this.flags.instanceMatrix.needsUpdate = true;
    this.crosses.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.flags.geometry.dispose();
    this.crosses.geometry.dispose();
    this.flags.dispose();
    this.crosses.dispose();
    this.material.dispose();
  }
}
