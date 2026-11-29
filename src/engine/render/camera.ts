import { OrthographicCamera, Raycaster, Vector2, Vector3 } from 'three';

const ELEVATION = Math.PI / 6; // 30° → classic 2:1 pixel-art isometric
const DISTANCE = 1500;

export interface CameraGoal {
  x: number;
  z: number;
  viewSize: number;
  azimuth: number;
}

/** Locked isometric orthographic camera with damped pan / zoom / 90° rotation. */
export class IsoCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 6000);
  readonly state: CameraGoal;
  readonly goal: CameraGoal;
  minView = 6;
  maxView = 400;
  bounds = { minX: 0, minZ: 0, maxX: 100, maxZ: 100 };
  width = 1;
  height = 1;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly tmp = new Vector3();

  constructor() {
    this.state = { x: 0, z: 0, viewSize: 60, azimuth: Math.PI / 4 };
    this.goal = { ...this.state };
    this.apply();
  }

  setViewport(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.apply();
  }

  /** Pixels per world unit at the current zoom. */
  get pixelsPerUnit(): number {
    return this.height / this.state.viewSize;
  }

  /** Approximate on-screen width of one tile in pixels. */
  get pixelsPerTile(): number {
    return this.pixelsPerUnit * Math.SQRT2;
  }

  get azimuthStep(): number {
    return Math.round((this.goal.azimuth - Math.PI / 4) / (Math.PI / 2));
  }

  rotate(dir: 1 | -1) {
    this.goal.azimuth += (dir * Math.PI) / 2;
  }

  zoomBy(factor: number, clientX?: number, clientY?: number, rect?: DOMRect) {
    const next = Math.min(this.maxView, Math.max(this.minView, this.goal.viewSize * factor));
    const k = next / this.goal.viewSize;
    if (clientX !== undefined && clientY !== undefined && rect) {
      const p = this.groundAt(clientX - rect.left, clientY - rect.top);
      if (p) {
        this.goal.x = p.x + (this.goal.x - p.x) * k;
        this.goal.z = p.z + (this.goal.z - p.z) * k;
      }
    }
    this.goal.viewSize = next;
    this.clampGoal();
  }

  panBy(dx: number, dz: number) {
    this.goal.x += dx;
    this.goal.z += dz;
    this.clampGoal();
  }

  /** Pans by a screen-space delta in pixels (keyboard). */
  panScreen(px: number, py: number) {
    const a = this.state.azimuth;
    const u = this.state.viewSize / this.height;
    // screen right / screen down projected onto the ground
    const rx = Math.cos(a);
    const rz = -Math.sin(a);
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const down = 1 / Math.sin(ELEVATION);
    this.panBy((rx * px + dx * py * down) * u, (rz * px + dz * py * down) * u);
  }

  flyTo(x: number, z: number, viewSize?: number) {
    this.goal.x = x;
    this.goal.z = z;
    if (viewSize !== undefined) this.goal.viewSize = Math.min(this.maxView, Math.max(this.minView, viewSize));
    this.clampGoal();
  }

  jumpTo(x: number, z: number, viewSize: number) {
    this.flyTo(x, z, viewSize);
    Object.assign(this.state, this.goal);
    this.apply();
  }

  private clampGoal() {
    const b = this.bounds;
    this.goal.x = Math.min(b.maxX, Math.max(b.minX, this.goal.x));
    this.goal.z = Math.min(b.maxZ, Math.max(b.minZ, this.goal.z));
  }

  /** Damped approach to the goal. Returns true while moving. */
  update(dt: number): boolean {
    const k = 1 - Math.exp(-dt * 11);
    const s = this.state;
    const g = this.goal;
    const before = s.x + s.z * 7 + s.viewSize * 13 + s.azimuth * 17;
    s.x += (g.x - s.x) * k;
    s.z += (g.z - s.z) * k;
    s.viewSize *= Math.pow(g.viewSize / s.viewSize, k);
    s.azimuth += (g.azimuth - s.azimuth) * (1 - Math.exp(-dt * 8));
    const moving = Math.abs(s.x + s.z * 7 + s.viewSize * 13 + s.azimuth * 17 - before) > 1e-5;
    if (moving) this.apply();
    return moving;
  }

  apply() {
    const s = this.state;
    const c = this.camera;
    const aspect = this.width / this.height;
    c.top = s.viewSize / 2;
    c.bottom = -s.viewSize / 2;
    c.left = (-s.viewSize * aspect) / 2;
    c.right = (s.viewSize * aspect) / 2;
    const h = Math.cos(ELEVATION) * DISTANCE;
    c.position.set(s.x + Math.sin(s.azimuth) * h, Math.sin(ELEVATION) * DISTANCE, s.z + Math.cos(s.azimuth) * h);
    c.lookAt(s.x, 0, s.z);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  /** Ray through a canvas pixel. */
  ray(px: number, py: number) {
    this.ndc.set((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.ray;
  }

  /** Ground (y = 0) point under a canvas pixel. */
  groundAt(px: number, py: number): Vector3 | null {
    const r = this.ray(px, py);
    if (Math.abs(r.direction.y) < 1e-6) return null;
    const t = -r.origin.y / r.direction.y;
    return this.tmp.copy(r.direction).multiplyScalar(t).add(r.origin).clone();
  }

  /** Ground-plane polygon of the viewport corners (clockwise from top-left). */
  groundPolygon(): [number, number][] {
    const pts: [number, number][] = [];
    for (const [x, y] of [
      [0, 0],
      [this.width, 0],
      [this.width, this.height],
      [0, this.height],
    ]) {
      const p = this.groundAt(x, y);
      if (p) pts.push([p.x, p.z]);
    }
    return pts;
  }

  /** Axis-aligned tile rect visible on screen, padded for tall buildings. */
  visibleRect(pad = 4): { x0: number; z0: number; x1: number; z1: number } {
    const poly = this.groundPolygon();
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const [x, z] of poly) {
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
  }

  /** Projects a world point to canvas pixels. */
  project(x: number, y: number, z: number, out: Vector2): Vector2 {
    this.tmp.set(x, y, z).project(this.camera);
    return out.set(((this.tmp.x + 1) / 2) * this.width, ((1 - this.tmp.y) / 2) * this.height);
  }
}
