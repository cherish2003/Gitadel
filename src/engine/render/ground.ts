import {
  Color,
  DataTexture,
  Mesh,
  MeshLambertMaterial,
  NearestFilter,
  PlaneGeometry,
  RGBAFormat,
  UnsignedByteType,
  Vector4,
  type IUniform,
} from 'three';
import { Tile, type CityData } from '../data/types';
import { GLSL_NOISE } from './materials';

const GROUND_HEADER = /* glsl */ `
uniform sampler2D uTiles;
uniform sampler2D uTint;
uniform vec2 uGrid;
uniform float uTime;
uniform vec4 uSel;
uniform vec4 uHov;
uniform vec4 uDist;
uniform float uDesat;
uniform float uPx;
uniform vec3 uGrassA;
uniform vec3 uGrassB;
uniform vec3 uFloorA;
uniform vec3 uFloorB;
uniform vec3 uHedge;
uniform vec3 uRoad;
uniform vec3 uCurb;
uniform vec3 uWorn;
uniform vec3 uPlaza;
uniform vec3 uDirt;
uniform vec3 uPad;
uniform vec3 uYard;
uniform vec3 uSand;
uniform vec3 uShallow;
uniform vec3 uDeep;
varying vec3 vGWorld;
${GLSL_NOISE}
vec4 gTile(ivec2 c) {
  if (c.x < 0 || c.y < 0 || c.x >= int(uGrid.x) || c.y >= int(uGrid.y)) return vec4(11.0 / 255.0, 1.0, 0.0, 0.0);
  return texelFetch(uTiles, c, 0);
}
int gType(vec4 t) { return int(t.r * 255.0 + 0.5); }
bool gRoad(int t) { return t == 1 || t == 5; }
float rectOutline(vec2 p, vec4 r, float width) {
  vec2 lo = r.xy;
  vec2 hi = r.xy + r.zw;
  vec2 d = max(lo - p, p - hi);
  float outside = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  return 1.0 - smoothstep(width * 0.5, width * 0.5 + 0.06, abs(outside));
}
vec3 groundColor(vec2 p) {
  ivec2 c = ivec2(floor(p));
  vec4 tile = gTile(c);
  int type = gType(tile);
  vec2 f = fract(p);
  float n = ccNoise(vec3(p * 0.33, 0.0));
  float n2 = ccNoise(vec3(p * 2.7, 3.0));
  float checker = mod(float(c.x + c.y), 2.0);
  float detail = smoothstep(3.0, 10.0, uPx);
  vec3 col;
  if (type == 0 || type == 9) {
    col = mix(uGrassA, uGrassB, checker * 0.55 + (n - 0.5) * 0.5);
    col *= 0.94 + n2 * 0.1;
  } else if (type == 3 || type == 6 || type == 7) {
    vec4 tint = texelFetch(uTint, c, 0);
    col = mix(uFloorA, uFloorB, checker);
    col *= 0.97 + n2 * 0.06 - tile.b * 0.12;
    col = mix(col, pow(tint.rgb, vec3(2.2)), tint.a);
    float grid = (1.0 - smoothstep(0.0, 0.045, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)))) * detail;
    col *= 1.0 - grid * 0.08;
    if (type == 6) {
      float edge = smoothstep(0.0, 0.08, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
      col = mix(uPad * 0.9, uPad * (0.95 + n2 * 0.1), edge);
    }
    if (type == 7) {
      float leaf = ccNoise(vec3(p * 6.0, 7.0));
      col = uHedge * (0.75 + leaf * 0.45);
    }
  } else if (gRoad(type)) {
    bool l = gRoad(gType(gTile(c + ivec2(-1, 0))));
    bool r = gRoad(gType(gTile(c + ivec2(1, 0))));
    bool u = gRoad(gType(gTile(c + ivec2(0, -1))));
    bool d = gRoad(gType(gTile(c + ivec2(0, 1))));
    col = uRoad * (0.93 + n2 * 0.09);
    float wear = tile.g;
    if (wear > 0.01) {
      float crack = 1.0 - smoothstep(0.0, 0.035, abs(ccNoise(vec3(p * 2.2, 5.0)) - 0.5));
      float pot = smoothstep(0.72, 0.76, ccNoise(vec3(p * 1.7, 9.0)));
      col = mix(col, uWorn, wear * 0.75);
      col *= 1.0 - (crack * 0.55 + pot * 0.5) * smoothstep(0.15, 0.6, wear);
    }
    float curb = 0.0;
    if (!l) curb = max(curb, 1.0 - smoothstep(0.06, 0.1, f.x));
    if (!r) curb = max(curb, smoothstep(0.9, 0.94, f.x));
    if (!u) curb = max(curb, 1.0 - smoothstep(0.06, 0.1, f.y));
    if (!d) curb = max(curb, smoothstep(0.9, 0.94, f.y));
    col = mix(col, uCurb, curb);
    float dash = 0.0;
    if (l && r && !(u && d)) dash = (1.0 - smoothstep(0.03, 0.05, abs(f.y - 0.5))) * step(0.5, fract(p.x * 0.5 + 0.25));
    else if (u && d && !(l && r)) dash = (1.0 - smoothstep(0.03, 0.05, abs(f.x - 0.5))) * step(0.5, fract(p.y * 0.5 + 0.25));
    col = mix(col, vec3(0.92), dash * detail * (1.0 - wear * 0.6));
    if (type == 5) col = mix(col, uDirt, 0.35);
  } else if (type == 2) {
    vec2 g = fract(p * 1.0);
    float joint = 1.0 - smoothstep(0.0, 0.05, min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y)));
    col = uPlaza * (0.94 + n2 * 0.08) * (1.0 - joint * 0.15 * detail);
    float inner = mod(floor(p.x * 2.0) + floor(p.y * 2.0), 2.0);
    col *= 0.97 + inner * 0.04;
  } else if (type == 4) {
    col = uDirt * (0.9 + n2 * 0.15);
  } else if (type == 8) {
    float speck = step(0.62, ccNoise(vec3(p * 9.0, 2.0)));
    col = uYard * (0.9 + n2 * 0.12) * (1.0 - speck * 0.12);
  } else if (type == 10) {
    col = uSand * (0.93 + n2 * 0.09 + n * 0.05);
  } else {
    float depth = clamp(tile.g * 255.0 / 120.0, 0.0, 1.0);
    col = mix(uShallow, uDeep, smoothstep(0.0, 0.8, depth));
    float wave = ccNoise(vec3(p * 0.9 + vec2(uTime * 0.12, uTime * 0.07), uTime * 0.15));
    col *= 0.93 + wave * 0.12;
    float foam = (1.0 - smoothstep(0.0, 0.035, depth)) * (0.5 + 0.5 * sin(uTime * 1.6 + p.x * 0.8 + p.y * 0.6));
    col = mix(col, vec3(0.9, 0.95, 1.0), foam * 0.55);
    float sparkle = step(0.985, ccNoise(vec3(p * 3.0, uTime * 0.6)));
    col += sparkle * 0.25 * detail;
  }
  if (uDesat > 0.0) {
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(lum), uDesat * 0.65) * (1.0 - 0.12 * uDesat);
  }
  if (uDist.z > 0.0) {
    float o = rectOutline(p, uDist, 0.18);
    float dashOn = step(0.5, fract((p.x + p.y) * 0.5 - uTime * 0.6));
    col = mix(col, vec3(1.0, 0.72, 0.18), o * dashOn * 0.95);
  }
  if (uHov.w > 0.0) col = mix(col, vec3(1.0), rectOutline(p, vec4(uHov.xy - 0.15, uHov.zz + 0.3), 0.1) * 0.75);
  if (uSel.w > 0.0) {
    float pulse = 0.65 + 0.35 * sin(uTime * 5.0);
    col = mix(col, vec3(1.0, 0.78, 0.2), rectOutline(p, vec4(uSel.xy - 0.25, uSel.zz + 0.5), 0.14) * pulse);
  }
  return col;
}
`;

export interface GroundUniforms {
  uTiles: IUniform<DataTexture>;
  uTint: IUniform<DataTexture>;
  uSel: IUniform<Vector4>;
  uHov: IUniform<Vector4>;
  uDist: IUniform<Vector4>;
  uDesat: IUniform<number>;
  uPx: IUniform<number>;
  [k: string]: IUniform;
}

/** One large plane whose colours come entirely from tile data textures: a single draw call for the whole map. */
export class Ground {
  readonly mesh: Mesh;
  readonly uniforms: GroundUniforms;
  private readonly tileData: Uint8Array;
  private readonly tileTex: DataTexture;
  private readonly tintTex: DataTexture;

  constructor(data: CityData, time: IUniform<number>) {
    const L = data.layout;
    const W = L.width;
    const H = L.height;
    const N = W * H;
    this.tileData = new Uint8Array(N * 4);
    const tint = new Uint8Array(N * 4);

    // distance from land for water depth shading (multi-source BFS)
    const dist = new Int32Array(N).fill(-1);
    const queue = new Int32Array(N);
    let qh = 0;
    let qt = 0;
    for (let t = 0; t < N; t++) if (L.tiles[t] !== Tile.Water) {
      dist[t] = 0;
      queue[qt++] = t;
    }
    const visit = (u: number, d: number) => {
      if (dist[u] >= 0) return;
      dist[u] = d;
      queue[qt++] = u;
    };
    while (qh < qt) {
      const t = queue[qh++];
      const x = t % W;
      const d = dist[t] + 1;
      if (d > 8) continue;
      if (x > 0) visit(t - 1, d);
      if (x < W - 1) visit(t + 1, d);
      if (t >= W) visit(t - W, d);
      if (t + W < N) visit(t + W, d);
    }

    const districtRgb = data.districts.map((d) => {
      const v = parseInt(d.color.slice(1), 16);
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    });
    for (let t = 0; t < N; t++) {
      const type = L.tiles[t];
      const o = t * 4;
      this.tileData[o] = type;
      if (type === Tile.Water) this.tileData[o + 1] = dist[t] < 0 ? 255 : Math.min(255, (dist[t] - 1) * 30);
      else if (type === Tile.Road && L.roadTraffic[t] > 0) {
        const wear = Math.max(0, Math.min(1, (L.roadDebt[t] - 28) / 40)) * Math.min(1, 0.35 + Math.log1p(L.roadTraffic[t]) / 6);
        this.tileData[o + 1] = Math.round(wear * 255);
      }
      this.tileData[o + 2] = Math.min(255, L.tileDepth[t] * 85);
      const d = L.tileDistrict[t];
      if (d >= 0) {
        const c = districtRgb[d];
        tint[o] = c[0];
        tint[o + 1] = c[1];
        tint[o + 2] = c[2];
        tint[o + 3] = data.districts[d].vendoredShare >= 0.6 ? 0 : 22;
      }
    }
    this.tileTex = new DataTexture(this.tileData, W, H, RGBAFormat, UnsignedByteType);
    this.tintTex = new DataTexture(tint, W, H, RGBAFormat, UnsignedByteType);
    for (const tex of [this.tileTex, this.tintTex]) {
      tex.magFilter = NearestFilter;
      tex.minFilter = NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
    }

    const c = (hex: string) => ({ value: new Color(hex) });
    this.uniforms = {
      uTiles: { value: this.tileTex },
      uTint: { value: this.tintTex },
      uGrid: { value: [W, H] },
      uTime: time,
      uSel: { value: new Vector4() },
      uHov: { value: new Vector4() },
      uDist: { value: new Vector4() },
      uDesat: { value: 0 },
      uPx: { value: 10 },
      uGrassA: c('#79c24b'),
      uGrassB: c('#6bb340'),
      uFloorA: c('#8fd35d'),
      uFloorB: c('#84ca52'),
      uHedge: c('#3d8a33'),
      uRoad: c('#9aa0a8'),
      uCurb: c('#c9ccd1'),
      uWorn: c('#5e5248'),
      uPlaza: c('#e4dccb'),
      uDirt: c('#a08a68'),
      uPad: c('#b5a88f'),
      uYard: c('#aaa698'),
      uSand: c('#ecd9a0'),
      uShallow: c('#4fb0dc'),
      uDeep: c('#2f6fb3'),
    };

    const ext = 600;
    const geometry = new PlaneGeometry(W + ext * 2, H + ext * 2, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(W / 2, 0, H / 2);
    const material = new MeshLambertMaterial();
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${GROUND_HEADER}`)
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = groundColor(vGWorld.xz);');
    };
    material.customProgramCacheKey = () => 'gitadel-ground-1';
    this.mesh = new Mesh(geometry, material);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshLambertMaterial).dispose();
    this.tileTex.dispose();
    this.tintTex.dispose();
  }
}
