import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  NormalBlending,
  Points,
  ShaderMaterial,
  type IUniform,
} from 'three';

export const PARTICLE = {
  Smoke: 0,
  Fire: 1,
  Ember: 2,
  Smog: 3,
  Dust: 4,
  Sparkle: 5,
  DarkSmoke: 6,
} as const;

/** Particles spawned per emitter, by type. */
const PER_EMITTER = [7, 6, 4, 2, 12, 9, 7];
const ADDITIVE = new Set<number>([PARTICLE.Fire, PARTICLE.Ember, PARTICLE.Sparkle]);

const VERT = /* glsl */ `
uniform float uTime;
uniform float uPx;
attribute vec4 aEmit;
attribute vec4 aSeed;
varying vec3 vCol;
varying float vAlpha;
void main() {
  float type = aEmit.w;
  float seed = aSeed.x;
  float phase = aSeed.y;
  float inten = aSeed.z;
  float start = aSeed.w;
  vec3 p = aEmit.xyz;
  float size = 0.3;
  float age;
  vAlpha = 0.0;
  vCol = vec3(1.0);
  if (type < 0.5 || (type > 5.5 && type < 6.5)) {
    float life = 3.4;
    age = fract(uTime / life + phase);
    p += vec3(sin(seed * 40.0 + age * 3.0) * 0.3 * age + age * 0.35, age * 2.4 * inten, cos(seed * 30.0 + age * 2.0) * 0.3 * age);
    size = mix(0.22, 0.95, age) * (0.8 + seed * 0.4);
    vAlpha = (1.0 - age) * smoothstep(0.0, 0.12, age) * 0.6;
    vCol = type > 5.5 ? mix(vec3(0.12), vec3(0.25), seed) : mix(vec3(0.62), vec3(0.82), seed);
  } else if (type < 1.5) {
    float life = 0.9;
    age = fract(uTime / life + phase);
    p += vec3(sin(seed * 50.0 + uTime * 6.0) * 0.12, age * 0.9, cos(seed * 37.0 + uTime * 5.0) * 0.12);
    p.xz += (vec2(fract(seed * 13.7), fract(seed * 7.3)) - 0.5) * 0.7;
    size = mix(0.45, 0.08, age) * (0.7 + seed * 0.6);
    vAlpha = (1.0 - age) * 0.95;
    vCol = mix(vec3(1.0, 0.85, 0.3), vec3(1.0, 0.25, 0.03), age);
  } else if (type < 2.5) {
    float life = 2.0;
    age = fract(uTime / life + phase);
    p += vec3(sin(seed * 20.0 + age * 6.0) * 0.4 * age, age * 2.0, cos(seed * 17.0 + age * 5.0) * 0.4 * age);
    size = 0.07;
    vAlpha = (1.0 - age) * step(0.5, fract(uTime * 7.0 + seed * 10.0) + 0.3);
    vCol = vec3(1.0, 0.6, 0.15);
  } else if (type < 3.5) {
    float life = 9.0;
    age = fract(uTime / life + phase);
    p += vec3(age * 2.0 * (seed - 0.5) * 2.0, 0.25 + age * 0.9, age * 1.6 * (fract(seed * 7.0) - 0.5) * 2.0);
    size = mix(0.9, 2.2, age);
    vAlpha = sin(age * 3.14159) * 0.28 * inten;
    vCol = mix(vec3(0.36, 0.31, 0.26), vec3(0.5, 0.45, 0.38), seed);
  } else if (type < 4.5) {
    age = (uTime - start) / 1.4;
    float a = seed * 6.2831;
    p += vec3(cos(a), 0.0, sin(a)) * (0.4 + age * 1.4) * inten + vec3(0.0, 0.1 + age * 0.5, 0.0);
    size = mix(0.4, 1.1, age);
    vAlpha = (age < 0.0 || age > 1.0) ? 0.0 : (1.0 - age) * 0.7;
    vCol = vec3(0.86, 0.78, 0.62);
  } else {
    age = (uTime - start) / 1.6;
    float a = seed * 6.2831 + age * 3.0;
    p += vec3(cos(a) * 0.5 * inten, 0.3 + age * 1.6, sin(a) * 0.5 * inten);
    size = 0.16 * (1.0 + 0.6 * sin(uTime * 20.0 + seed * 30.0));
    vAlpha = (age < 0.0 || age > 1.0) ? 0.0 : (1.0 - age);
    vCol = mix(vec3(1.0, 0.95, 0.6), vec3(0.6, 0.9, 1.0), seed);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, size * uPx);
  if (vAlpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  float a = smoothstep(0.5, 0.15, r) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vCol, a);
}
`;

export interface Emitter {
  x: number;
  y: number;
  z: number;
  type: number;
  intensity: number;
  /** Start time (seconds) for one-shot bursts, -1 for continuous emitters. */
  start: number;
}

class PointBatch {
  readonly points: Points;
  private capacity = 0;
  readonly geometry = new BufferGeometry();

  constructor(material: ShaderMaterial) {
    this.points = new Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  set(emit: Float32Array, seed: Float32Array, count: number) {
    if (count > this.capacity || this.capacity === 0) {
      this.capacity = Math.max(count, Math.ceil(this.capacity * 1.5), 256);
      this.geometry.setAttribute('aEmit', new BufferAttribute(new Float32Array(this.capacity * 4), 4));
      this.geometry.setAttribute('aSeed', new BufferAttribute(new Float32Array(this.capacity * 4), 4));
      this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.capacity * 3), 3));
    }
    const e = this.geometry.getAttribute('aEmit') as BufferAttribute;
    const s = this.geometry.getAttribute('aSeed') as BufferAttribute;
    (e.array as Float32Array).set(emit.subarray(0, count * 4));
    (s.array as Float32Array).set(seed.subarray(0, count * 4));
    e.needsUpdate = true;
    s.needsUpdate = true;
    this.geometry.setDrawRange(0, count);
    this.points.visible = count > 0;
  }

  dispose() {
    this.geometry.dispose();
  }
}

/**
 * Stateless GPU particles: every particle's position is a pure function of (emitter, seed, time),
 * so the CPU only rebuilds buffers when the set of emitters changes.
 */
export class ParticleSystem {
  readonly group = new Group();
  readonly uniforms: { uTime: IUniform<number>; uPx: IUniform<number> };
  private readonly normal: PointBatch;
  private readonly additive: PointBatch;
  private continuous: Emitter[] = [];
  private bursts: Emitter[] = [];
  cap = 20000;

  constructor(time: IUniform<number>) {
    this.uniforms = { uTime: time, uPx: { value: 10 } };
    const make = (blending: typeof NormalBlending | typeof AdditiveBlending) =>
      new ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending });
    this.normal = new PointBatch(make(NormalBlending));
    this.additive = new PointBatch(make(AdditiveBlending));
    this.group.add(this.normal.points, this.additive.points);
  }

  setContinuous(emitters: Emitter[]) {
    this.continuous = emitters;
    this.rebuild();
  }

  burst(emitters: Emitter[]) {
    const now = this.uniforms.uTime.value;
    this.bursts = this.bursts.filter((b) => now - b.start < 2.0).concat(emitters);
    if (this.bursts.length > 600) this.bursts = this.bursts.slice(-600);
    this.rebuild();
  }

  /** Drops finished bursts; call occasionally. */
  prune() {
    const now = this.uniforms.uTime.value;
    const before = this.bursts.length;
    this.bursts = this.bursts.filter((b) => now - b.start < 2.0);
    if (this.bursts.length !== before) this.rebuild();
  }

  private rebuild() {
    const all = this.continuous.concat(this.bursts);
    let nN = 0;
    let nA = 0;
    for (const e of all) {
      if (ADDITIVE.has(e.type)) nA += PER_EMITTER[e.type];
      else nN += PER_EMITTER[e.type];
    }
    const scale = Math.min(1, this.cap / Math.max(1, nN + nA));
    const eN = new Float32Array(nN * 4);
    const sN = new Float32Array(nN * 4);
    const eA = new Float32Array(nA * 4);
    const sA = new Float32Array(nA * 4);
    let iN = 0;
    let iA = 0;
    let k = 0;
    for (const e of all) {
      const add = ADDITIVE.has(e.type);
      const n = Math.max(1, Math.round(PER_EMITTER[e.type] * scale));
      for (let j = 0; j < n; j++) {
        k++;
        const seed = (Math.sin(k * 12.9898 + e.x * 78.233 + e.z * 37.719) * 43758.5453) % 1;
        const s = Math.abs(seed);
        const em = add ? eA : eN;
        const sd = add ? sA : sN;
        const i = add ? iA++ : iN++;
        em[i * 4] = e.x;
        em[i * 4 + 1] = e.y;
        em[i * 4 + 2] = e.z;
        em[i * 4 + 3] = e.type;
        sd[i * 4] = s;
        sd[i * 4 + 1] = j / n + s * 0.1;
        sd[i * 4 + 2] = e.intensity;
        sd[i * 4 + 3] = e.start;
      }
    }
    this.normal.set(eN, sN, iN);
    this.additive.set(eA, sA, iA);
  }

  get count() {
    return this.continuous.length + this.bursts.length;
  }

  dispose() {
    this.normal.dispose();
    this.additive.dispose();
    (this.normal.points.material as ShaderMaterial).dispose();
    (this.additive.points.material as ShaderMaterial).dispose();
  }
}
