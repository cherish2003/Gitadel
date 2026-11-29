import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type BufferGeometry, type Material } from 'three';

export interface BuilderTask {
  contributor: number;
  building: number;
  cx: number;
  cz: number;
  /** Half side of the walking loop around the building. */
  half: number;
  color: [number, number, number];
}

const MAX = 64;

/** Builders (one per active contributor) walking around the building they are working on, stopping to hammer. */
export class BuilderActors {
  readonly mesh: Mesh;
  private readonly geometry: InstancedBufferGeometry;
  private readonly off: InstancedBufferAttribute;
  private readonly scl: InstancedBufferAttribute;
  private readonly col: InstancedBufferAttribute;
  private readonly anim: InstancedBufferAttribute;
  private tasks: BuilderTask[] = [];
  enabled = true;

  constructor(base: BufferGeometry, material: Material, depth: Material) {
    this.geometry = new InstancedBufferGeometry();
    for (const [name, attr] of Object.entries(base.attributes)) this.geometry.setAttribute(name, attr);
    const mk = (size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(MAX * size), size);
      a.setUsage(DynamicDrawUsage);
      return a;
    };
    this.off = mk(4);
    this.scl = mk(3);
    this.col = mk(4);
    this.anim = mk(2);
    this.geometry.setAttribute('aOffset', this.off);
    this.geometry.setAttribute('aScale', this.scl);
    this.geometry.setAttribute('aColor', this.col);
    this.geometry.setAttribute('aAnim', this.anim);
    this.geometry.instanceCount = 0;
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  get count() {
    return this.tasks.length;
  }

  setTasks(tasks: BuilderTask[]) {
    this.tasks = tasks.slice(0, MAX);
    const s = this.scl.array as Float32Array;
    const c = this.col.array as Float32Array;
    this.tasks.forEach((t, i) => {
      s.set([1.6, 1.6, 1.6], i * 3);
      c.set([0.55 + t.color[0] * 0.45, 0.55 + t.color[1] * 0.45, 0.55 + t.color[2] * 0.45, 0], i * 4);
    });
    this.scl.needsUpdate = true;
    this.col.needsUpdate = true;
  }

  update(time: number) {
    const n = this.enabled ? this.tasks.length : 0;
    const o = this.off.array as Float32Array;
    const a = this.anim.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const t = this.tasks[i];
      const phase = (i * 0.618) % 1;
      // 4 s walk, 2 s hammering, repeating
      const cycle = (time / 6 + phase) % 1;
      const walking = cycle < 0.66;
      const u = ((Math.floor(time / 6 + phase) * 0.37 + (walking ? cycle / 0.66 : 1) * 0.5 + phase) % 1) * 4;
      const side = Math.floor(u);
      const f = u - side;
      const h = t.half;
      let x: number;
      let z: number;
      let rot: number;
      if (side === 0) {
        x = -h + 2 * h * f;
        z = -h;
        rot = 0;
      } else if (side === 1) {
        x = h;
        z = -h + 2 * h * f;
        rot = -Math.PI / 2;
      } else if (side === 2) {
        x = h - 2 * h * f;
        z = h;
        rot = Math.PI;
      } else {
        x = -h;
        z = h - 2 * h * f;
        rot = Math.PI / 2;
      }
      if (!walking) rot += Math.PI / 2; // face the building while hammering
      o[i * 4] = t.cx + x;
      o[i * 4 + 1] = walking ? Math.abs(Math.sin(time * 9 + i)) * 0.04 : 0;
      o[i * 4 + 2] = t.cz + z;
      o[i * 4 + 3] = rot;
      a[i * 2] = walking ? 0 : 5;
      a[i * 2 + 1] = walking ? 0 : 0.08;
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.off.clearUpdateRanges();
    this.off.addUpdateRange(0, n * 4);
    this.off.needsUpdate = true;
    this.anim.clearUpdateRanges();
    this.anim.addUpdateRange(0, n * 2);
    this.anim.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
  }
}
