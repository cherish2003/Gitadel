import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  DoubleSide,
  Group,
  Mesh,
  QuadraticBezierCurve3,
  RingGeometry,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
  CatmullRomCurve3,
  type BufferGeometry,
  type IUniform,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Arc {
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  /** Lift of the arc apex above the higher endpoint. */
  lift?: number;
  width?: number;
  speed?: number;
}

const VERT = /* glsl */ `
attribute float aT;
attribute float aLen;
attribute vec3 aCol;
attribute float aSpeed;
varying float vT;
varying float vLen;
varying vec3 vCol;
varying float vSpeed;
void main() {
  vT = aT;
  vLen = aLen;
  vCol = aCol;
  vSpeed = aSpeed;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FRAG = /* glsl */ `
uniform float uTime;
varying float vT;
varying float vLen;
varying vec3 vCol;
varying float vSpeed;
void main() {
  float dash = fract(vT * vLen * 0.7 - uTime * vSpeed);
  float on = smoothstep(0.0, 0.1, dash) * (1.0 - smoothstep(0.45, 0.55, dash));
  float a = 0.35 + 0.65 * on;
  float ends = smoothstep(0.0, 0.04, vT) * (1.0 - smoothstep(0.96, 1.0, vT));
  gl_FragColor = vec4(vCol * (0.8 + on * 0.6), a * ends);
}
`;

function tagged(geo: BufferGeometry, len: number, color: Color, speed: number): BufferGeometry {
  const n = geo.getAttribute('position').count;
  const uv = geo.getAttribute('uv');
  const t = new Float32Array(n);
  const l = new Float32Array(n).fill(len);
  const c = new Float32Array(n * 3);
  const s = new Float32Array(n).fill(speed);
  for (let i = 0; i < n; i++) {
    t[i] = uv.getX(i);
    c[i * 3] = color.r;
    c[i * 3 + 1] = color.g;
    c[i * 3 + 2] = color.b;
  }
  geo.setAttribute('aT', new BufferAttribute(t, 1));
  geo.setAttribute('aLen', new BufferAttribute(l, 1));
  geo.setAttribute('aCol', new BufferAttribute(c, 3));
  geo.setAttribute('aSpeed', new BufferAttribute(s, 1));
  geo.deleteAttribute('normal');
  return geo;
}

/** Animated dependency arcs, supply routes along roads and defense range rings for the current selection. */
export class LinkOverlay {
  readonly group = new Group();
  private readonly material: ShaderMaterial;
  private readonly ringMaterial: ShaderMaterial;
  private meshes: Mesh[] = [];

  constructor(time: IUniform<number>) {
    this.material = new ShaderMaterial({
      uniforms: { uTime: time },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.ringMaterial = new ShaderMaterial({
      uniforms: { uTime: time, uColor: { value: new Color('#4fd1ff') } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          float seg = step(0.5, fract(vUv.x * 48.0 - uTime * 0.8));
          float pulse = 0.55 + 0.45 * sin(uTime * 3.0);
          gl_FragColor = vec4(uColor, (0.35 + 0.65 * seg) * pulse);
        }`,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
  }

  clear() {
    for (const m of this.meshes) {
      this.group.remove(m);
      m.geometry.dispose();
      if (m.material !== this.material) (m.material as ShaderMaterial).dispose();
    }
    this.meshes = [];
  }

  setArcs(arcs: Arc[]) {
    const geos: BufferGeometry[] = [];
    const a = new Vector3();
    const b = new Vector3();
    const mid = new Vector3();
    for (const arc of arcs) {
      a.set(...arc.from);
      b.set(...arc.to);
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      mid.addVectors(a, b).multiplyScalar(0.5);
      mid.y = Math.max(a.y, b.y) + (arc.lift ?? 1.2 + dist * 0.22);
      const curve = new QuadraticBezierCurve3(a.clone(), mid.clone(), b.clone());
      const segs = Math.min(48, Math.max(10, Math.round(dist * 1.2)));
      geos.push(tagged(new TubeGeometry(curve, segs, arc.width ?? 0.07, 4, false), curve.getLength(), new Color(arc.color), arc.speed ?? 1.2));
    }
    this.add(geos);
  }

  /** Routes as ribbons hugging the ground (points are tile centres). */
  addRoutes(routes: { points: [number, number][]; color: string; width?: number }[]) {
    const geos: BufferGeometry[] = [];
    for (const r of routes) {
      if (r.points.length < 2) continue;
      const pts = r.points.map(([x, z]) => new Vector3(x, 0.12, z));
      const curve = new CatmullRomCurve3(pts, false, 'centripetal', 0.1);
      const len = curve.getLength();
      geos.push(tagged(new TubeGeometry(curve, Math.min(400, Math.max(8, Math.round(len * 1.5))), r.width ?? 0.16, 3, false), len, new Color(r.color), 1.6));
    }
    this.add(geos);
  }

  addRing(x: number, z: number, radius: number, color = '#4fd1ff') {
    const geo = new RingGeometry(Math.max(0.5, radius - 0.12), radius + 0.12, 96, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(x, 0.08, z);
    // RingGeometry uv is planar; rebuild u as angle for the dashed pattern
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setX(i, (Math.atan2(pos.getZ(i) - z, pos.getX(i) - x) / (Math.PI * 2) + 1) % 1);
    const mat = this.ringMaterial.clone();
    mat.uniforms.uTime = this.ringMaterial.uniforms.uTime;
    mat.uniforms.uColor = { value: new Color(color) };
    const m = new Mesh(geo, mat);
    m.renderOrder = 5;
    this.meshes.push(m);
    this.group.add(m);
  }

  private add(geos: BufferGeometry[]) {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) return;
    const m = new Mesh(merged, this.material);
    m.frustumCulled = false;
    m.renderOrder = 6;
    this.meshes.push(m);
    this.group.add(m);
  }

  dispose() {
    this.clear();
    this.material.dispose();
    this.ringMaterial.dispose();
  }
}
