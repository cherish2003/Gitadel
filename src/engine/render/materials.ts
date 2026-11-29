import { Color, DoubleSide, FrontSide, MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking, Vector2, type DataTexture, type IUniform } from 'three';
import { LEVEL_BANDS } from '../mapping/visual';

export const GLSL_NOISE = /* glsl */ `
float ccHash3(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float ccNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ccHash3(i + vec3(0, 0, 0)), ccHash3(i + vec3(1, 0, 0)), f.x),
                 mix(ccHash3(i + vec3(0, 1, 0)), ccHash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(ccHash3(i + vec3(0, 0, 1)), ccHash3(i + vec3(1, 0, 1)), f.x),
                 mix(ccHash3(i + vec3(0, 1, 1)), ccHash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float ccBit(float v, float b) { return mod(floor(v / exp2(b)), 2.0); }
`;

// ------------------------------------------------------------------------------------------------ buildings

export interface BuildingUniforms {
  uState0: IUniform<DataTexture>;
  uState1: IUniform<DataTexture>;
  uState2: IUniform<DataTexture>;
  uState3: IUniform<DataTexture>;
  uState4: IUniform<DataTexture>;
  uStateW: IUniform<number>;
  uTime: IUniform<number>;
  uFloorH: IUniform<number>;
  uFacadeTex: IUniform<DataTexture>;
  uFacadeW: IUniform<number>;
  /** 1 = draw data facades on every building (near zoom); the selected building always gets one. */
  uFacadeOn: IUniform<number>;
  /** (selected building id, highlighted facade function index); -1 = none. */
  uSelSym: IUniform<Vector2>;
  /** 0 = day, 1 = night (release): lit windows. */
  uNight: IUniform<number>;
  [key: string]: IUniform;
}

const BUILDING_VERTEX_HEADER = /* glsl */ `
attribute vec4 aInst;
attribute float aPart;
attribute float aStretch;
attribute vec4 aFacade;
uniform sampler2D uState0;
uniform sampler2D uState1;
uniform sampler2D uState2;
uniform sampler2D uState3;
uniform sampler2D uState4;
uniform float uStateW;
uniform float uTime;
uniform float uFloorH;
uniform float uFacadeOn;
uniform vec2 uSelSym;
varying float vPart;
varying vec3 vLocal;
varying vec4 vS0;
varying vec4 vS1;
varying vec4 vS2;
varying vec4 vS3;
varying vec4 vS4;
varying vec4 vFacade;
varying float vBid;
${GLSL_NOISE}
vec4 bldFetch(sampler2D t, float id) {
  int w = int(uStateW);
  int i = int(id + 0.5);
  return texelFetch(t, ivec2(i % w, i / w), 0);
}
void bldTransform(out vec3 pos, out vec3 nrm) {
  vec4 s0 = bldFetch(uState0, aInst.w);
  vec4 s2 = bldFetch(uState2, aInst.w);
  vec4 s3 = bldFetch(uState3, aInst.w);
  vec4 s4 = bldFetch(uState4, aInst.w);
  vS0 = s0;
  vS1 = bldFetch(uState1, aInst.w);
  vS2 = s2;
  vS3 = s3;
  vS4 = s4;
  vBid = aInst.w;
  vPart = aPart;
  float floors = floor(s0.a * 10.0 + 0.5);
  float level = floor(s0.b * 10.0 + 0.5);
  float tier = floor(s3.b * 4.0 + 0.5);
  float sym = floor(s3.r * 255.0 + 0.5) + floor(s3.g * 255.0 + 0.5) * 256.0;
  float facCount = floor(s4.a * 255.0 + 0.5);
  bool facOn = facCount > 0.5 && (uFacadeOn > 0.5 || abs(aInst.w - uSelSym.x) < 0.5);
  vFacade = vec4(aFacade.xyz, abs(aFacade.w) + (aFacade.w < 0.0 ? max(0.0, floors - 1.0) * uFloorH : 0.0));
  vec3 p = position;
  vec3 n = normal;
  if (abs(aPart - 3.0) < 0.5 && level < 7.0) p = vec3(0.0, -2.0, 0.0);
  // decorative windows give way to the data-driven facade windows
  if (abs(aPart - 4.0) < 0.5 && facOn) p = vec3(0.0, -2.0, 0.0);
  p.y += aStretch * max(0.0, floors - 1.0) * uFloorH;
  vLocal = p;
  if (tier > 3.5 && abs(aPart - 1.0) < 0.5) {
    float k = ccHash3(vec3(floor(position.xz * 3.0), aInst.w));
    p.y -= step(0.45, k) * 0.38;
  }
  if (ccBit(sym, 1.0) > 0.5) p.x += p.y * 0.09 * (s3.a > 0.5 ? 1.0 : -1.0);
  float prog = s2.r;
  p.y *= prog;
  if (prog < 0.002) p = vec3(0.0, -2.0, 0.0);
  float a = aInst.z * 1.5707963;
  float c = cos(a);
  float s = sin(a);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  n.xz = vec2(c * n.x - s * n.z, s * n.x + c * n.z);
  pos = vec3(p.x + aInst.x, p.y, p.z + aInst.y);
  nrm = n;
}
`;

const BUILDING_FRAGMENT_HEADER = /* glsl */ `
uniform float uTime;
uniform vec3 uBandWall[5];
uniform vec3 uBandRoof[5];
uniform vec3 uBandTrim[5];
uniform vec3 uBandBase[5];
uniform vec3 uMoss;
uniform vec3 uSoot;
uniform vec3 uRust;
uniform vec3 uGold;
uniform vec3 uWindow;
uniform sampler2D uFacadeTex;
uniform float uFacadeW;
uniform float uFacadeOn;
uniform vec2 uSelSym;
uniform float uNight;
varying float vPart;
varying vec3 vLocal;
varying vec4 vS0;
varying vec4 vS1;
varying vec4 vS2;
varying vec4 vS3;
varying vec4 vS4;
varying vec4 vFacade;
varying float vBid;
${GLSL_NOISE}
float ccFacLit = 0.0;
float ccFacSel = 0.0;
float ccFacWin = 0.0;
float ccFacOn = 0.0;
vec4 facTexel(float idx) {
  int w = int(uFacadeW);
  int i = int(idx + 0.5);
  return texelFetch(uFacadeTex, ivec2(i % w, i / w), 0);
}
// Index (within the building) of the function covering line fraction f, -1 for top-level code.
float facFind(float base, float count, float f, out vec4 tex) {
  float b = f * 255.0;
  tex = vec4(0.0);
  for (int k = 0; k < 64; k++) {
    if (float(k) >= count) break;
    vec4 t = facTexel(base + float(k));
    if (b < t.r * 255.0) break;
    if (b < t.g * 255.0 + 1.0) {
      tex = t;
      return float(k);
    }
  }
  return -1.0;
}
`;

/**
 * Data facade: the wall reads like a book from the ground floor up (line 1 at the bottom). Each function is a band
 * of floors; every window is a slice of its lines. Lit = covered by tests, dark = not covered, blue = unknown,
 * planks = lint, yellow sticker = TODO, crack = complex, white frame = changed recently, boarded grey = unused.
 */
const FACADE_COLOR = /* glsl */ `
  float facCount = floor(vS4.a * 255.0 + 0.5);
  if (facCount > 0.5 && (uFacadeOn > 0.5 || abs(vBid - uSelSym.x) < 0.5)) ccFacOn = 1.0;
  if (part == 0 && facCount > 0.5 && vFacade.z > 0.0 && (uFacadeOn > 0.5 || abs(vBid - uSelSym.x) < 0.5)) {
    float base = floor(vS4.r * 255.0 + 0.5) + floor(vS4.g * 255.0 + 0.5) * 256.0 + floor(vS4.b * 255.0 + 0.5) * 65536.0;
    float cols = max(1.0, floor(vFacade.z / 0.24));
    float rows = max(1.0, floor(vFacade.w / 0.21));
    vec2 g = vec2(clamp(vFacade.x, 0.0, 0.9999) * cols, clamp(vFacade.y, 0.0, 0.9999) * rows);
    vec2 cell = floor(g);
    vec2 lc = fract(g);
    vec4 st;
    float k = facFind(base, facCount, (cell.y + (cell.x + 0.5) / cols) / rows, st);
    col *= k < 0.0 ? 0.84 : (mod(k, 2.0) < 0.5 ? 1.0 : 0.88);
    if (lc.y < 0.13 && cell.y > 0.5) {
      vec4 st2;
      float kb = facFind(base, facCount, (cell.y - 1.0 + (cell.x + 0.5) / cols) / rows, st2);
      if (abs(kb - k) > 0.5) col = uBandTrim[band] * 0.55;
    }
    if (k >= 0.0 && abs(vBid - uSelSym.x) < 0.5 && abs(k - uSelSym.y) < 0.5) {
      col = mix(col, vec3(1.0, 0.62, 0.12), 0.65);
      ccFacSel = 1.0;
    }
    if (k >= 0.0 && lc.x > 0.18 && lc.x < 0.82 && lc.y > 0.24 && lc.y < 0.86) {
      ccFacWin = 1.0;
      float h = ccHash3(vec3(cell, vBid * 0.618 + k * 7.0));
      float flags = floor(st.a * 255.0 + 0.5);
      float cov = floor(st.b * 255.0 + 0.5);
      vec2 wc = (lc - vec2(0.5, 0.55)) / vec2(0.32, 0.31);
      vec3 glass;
      if (cov > 254.5) glass = vec3(0.2, 0.27, 0.38);
      else if (h < cov / 250.0) {
        glass = vec3(1.0, 0.66, 0.22);
        ccFacLit = 1.0;
      } else glass = vec3(0.045, 0.06, 0.1);
      if (ccBit(flags, 5.0) > 0.5) {
        glass = vec3(0.17, 0.15, 0.13) * (0.8 + 0.2 * step(0.5, fract(wc.y * 2.5 + 0.5)));
        if (wc.x + wc.y > 1.1) glass = vec3(0.72);
        ccFacLit = 0.0;
      } else if (ccBit(flags, 0.0) > 0.5 && fract(h * 7.13) < 0.4) {
        glass = vec3(0.5, 0.33, 0.18) * (0.75 + 0.25 * step(0.5, fract(wc.y * 2.0 + 0.5)));
        ccFacLit = 0.0;
      }
      if (ccBit(flags, 4.0) > 0.5 && abs(wc.x - wc.y * 0.7 - (h - 0.5)) < 0.07) glass *= 0.3;
      if (ccBit(flags, 1.0) > 0.5 && fract(h * 3.7) < 0.35 && abs(wc.x) + abs(wc.y) < 0.55) glass = vec3(1.0, 0.8, 0.06);
      if (ccBit(flags, 2.0) > 0.5 && max(abs(wc.x), abs(wc.y)) > 0.78) glass = vec3(0.96, 0.97, 1.0);
      col = glass;
    }
  }
`;

const BUILDING_COLOR = /* glsl */ `
#include <color_fragment>
{
  float level = floor(vS0.b * 10.0 + 0.5);
  int band = int(clamp(floor((level - 1.0) / 2.0), 0.0, 4.0));
  float debt = vS0.r;
  float expo = vS0.g;
  float tier = floor(vS3.b * 4.0 + 0.5);
  float sym = floor(vS3.r * 255.0 + 0.5) + floor(vS3.g * 255.0 + 0.5) * 256.0;
  float seed = vS3.a * 37.0;
  vec3 vc = diffuseColor.rgb;
  vec3 col = vc;
  int part = int(vPart + 0.5);
  if (part == 0) col = uBandWall[band] * vc.r;
  else if (part == 1) col = mix(uBandRoof[band], vc, band == 0 ? 0.3 : 0.72);
  else if (part == 2) col = uBandTrim[band] * vc.r;
  else if (part == 3) col = uGold;
  else if (part == 4) col = uWindow;
  else if (part == 5) col = uBandBase[band] * vc.r;
  else if (part == 7) col = uWindow * 0.8;
${FACADE_COLOR}
  vec3 facWinCol = col;
  float n1 = ccNoise(vLocal * 6.0 + seed);
  float n2 = ccNoise(vLocal * 17.0 + seed * 1.7);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(lum), smoothstep(0.15, 0.85, debt) * 0.5);
  col *= 1.0 - 0.22 * smoothstep(0.2, 1.0, debt);
  if (tier >= 1.0 && part != 4) {
    float baseBand = 1.0 - smoothstep(0.0, 0.25 + 0.5 * debt, vLocal.y);
    col = mix(col, uMoss, baseBand * smoothstep(0.35, 0.75, n1) * 0.7);
  }
  if (ccBit(sym, 0.0) > 0.5 && (part == 0 || part == 5)) {
    float region = smoothstep(0.5, 0.7, ccNoise(vLocal * 1.4 + seed + 11.0));
    float cr = 1.0 - smoothstep(0.0, 0.04, abs(ccNoise(vLocal * vec3(3.0, 4.5, 3.0) + seed) - 0.5));
    col *= 1.0 - 0.85 * cr * region;
  }
  if (ccBit(sym, 7.0) > 0.5 && part == 1) col = mix(col, vec3(0.03, 0.025, 0.02), smoothstep(0.6, 0.66, n1));
  if (ccBit(sym, 4.0) > 0.5 && (part == 2 || part == 6)) col = mix(col, uRust, 0.8 * smoothstep(0.3, 0.6, n2));
  float soot = clamp((expo * 100.0 - 25.0) / 45.0, 0.0, 1.0);
  if (soot > 0.0 && part != 4) {
    float streak = ccNoise(vec3(vLocal.x * 7.0 + vLocal.z * 7.0, vLocal.y * 1.5, seed));
    col = mix(col, uSoot, soot * smoothstep(0.4, 0.8, streak) * 0.85);
  }
  // data windows keep their colours under weathering so coverage stays readable
  if (ccFacWin > 0.5) col = mix(col, facWinCol, 0.85);
  vec3 lens = pow(vS1.rgb, vec3(2.2));
  col = mix(col, lens * (0.78 + 0.22 * vc.r), vS1.a * (part == 4 ? 0.6 : ccFacWin > 0.5 ? 0.3 : 0.93));
  float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(l2) * 0.35, vS2.b * 0.85);
  diffuseColor.rgb = col;
}
`;

const BUILDING_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
{
  float tier = floor(vS3.b * 4.0 + 0.5);
  int part = int(vPart + 0.5);
  float pulse = 0.65 + 0.35 * sin(uTime * 5.0);
  totalEmissiveRadiance += vec3(1.0, 0.9, 0.5) * vS2.g * (ccFacOn > 0.5 ? 0.07 : 0.38) * pulse;
  if (part == 4) totalEmissiveRadiance += vec3(1.0, 0.7, 0.3) * (0.07 + 0.5 * uNight * step(0.5, fract(vBid * 0.618 + floor(vLocal.y * 3.0) * 0.37 + floor((vLocal.x + vLocal.z) * 2.0) * 0.21))) * (1.0 - vS2.b);
  if (tier > 3.5 && part != 4 && vS1.a < 0.5) {
    float f = ccNoise(vec3(vLocal.x * 5.0, vLocal.y * 4.0 - uTime * 2.5, vLocal.z * 5.0));
    totalEmissiveRadiance += vec3(1.0, 0.32, 0.05) * smoothstep(0.58, 0.85, f) * (1.0 - smoothstep(0.2, 1.4, vLocal.y)) * 1.8;
  }
  totalEmissiveRadiance += vec3(0.35, 0.75, 1.0) * vS2.a * 0.5 * (0.5 + 0.5 * sin(uTime * 6.0));
  totalEmissiveRadiance += vec3(1.0, 0.74, 0.3) * ccFacLit * 0.2 * (1.0 - vS2.b);
  totalEmissiveRadiance += vec3(1.0, 0.6, 0.15) * ccFacSel * 0.35 * pulse;
}
`;

const linColor = (hex: string) => new Color(hex);

export function createBuildingMaterials(
  state: { s0: DataTexture; s1: DataTexture; s2: DataTexture; s3: DataTexture; s4: DataTexture; width: number },
  facade: { texture: DataTexture; width: number },
  time: IUniform<number>,
  floorH: number,
) {
  const uniforms: BuildingUniforms = {
    uState0: { value: state.s0 },
    uState1: { value: state.s1 },
    uState2: { value: state.s2 },
    uState3: { value: state.s3 },
    uState4: { value: state.s4 },
    uStateW: { value: state.width },
    uTime: time,
    uFloorH: { value: floorH },
    uFacadeTex: { value: facade.texture },
    uFacadeW: { value: facade.width },
    uFacadeOn: { value: 0 },
    uSelSym: { value: new Vector2(-1, -1) },
    uNight: { value: 0 },
    uBandWall: { value: LEVEL_BANDS.map((b) => linColor(b.wall)) },
    uBandRoof: { value: LEVEL_BANDS.map((b) => linColor(b.roof)) },
    uBandTrim: { value: LEVEL_BANDS.map((b) => linColor(b.trim)) },
    uBandBase: { value: LEVEL_BANDS.map((b) => linColor(b.base)) },
    uMoss: { value: linColor('#5b6b2a') },
    uSoot: { value: linColor('#1d1b1a') },
    uRust: { value: linColor('#9a4a1c') },
    uGold: { value: linColor('#f5c542') },
    uWindow: { value: linColor('#2b2f3a') },
  };
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BUILDING_VERTEX_HEADER}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 bldPos; vec3 bldNrm; bldTransform(bldPos, bldNrm); objectNormal = bldNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = bldPos;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${BUILDING_FRAGMENT_HEADER}`)
      .replace('#include <color_fragment>', BUILDING_COLOR)
      .replace('#include <emissivemap_fragment>', BUILDING_EMISSIVE);
  };
  material.customProgramCacheKey = () => 'gitadel-building-2';

  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BUILDING_VERTEX_HEADER}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 bldPos; vec3 bldNrm; bldTransform(bldPos, bldNrm); transformed = bldPos;');
  };
  depth.customProgramCacheKey = () => 'gitadel-building-depth-2';
  return { material, depth, uniforms };
}

// ------------------------------------------------------------------------------------------------ props

const PROP_VERTEX_HEADER = /* glsl */ `
attribute vec4 aOffset;
attribute vec3 aScale;
attribute vec4 aColor;
attribute vec2 aAnim;
uniform float uTime;
varying vec4 vPropColor;
void propTransform(out vec3 pos, out vec3 nrm) {
  vec3 p = position * aScale;
  vec3 n = normal;
  float rot = aOffset.w;
  float kind = aAnim.x;
  float amt = aAnim.y;
  float ph = aOffset.x * 0.37 + aOffset.z * 0.53;
  if (kind > 0.5 && kind < 1.5) p.x += sin(uTime * 1.6 + ph) * amt * position.y;
  else if (kind > 1.5 && kind < 2.5) rot += uTime * amt;
  else if (kind > 2.5 && kind < 3.5) p.y += sin(uTime * 2.4 + ph) * amt;
  else if (kind > 3.5 && kind < 4.5) p.z += sin(uTime * 7.0 + position.x * 9.0 + ph) * amt * max(0.0, position.x);
  else if (kind > 4.5 && kind < 5.5) p.y += abs(sin(uTime * 7.0 + ph)) * amt;
  float c = cos(rot);
  float s = sin(rot);
  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);
  n.xz = vec2(c * n.x - s * n.z, s * n.x + c * n.z);
  pos = p + aOffset.xyz;
  nrm = n;
  vPropColor = aColor;
}
`;

export function createPropMaterials(time: IUniform<number>, key: string, opts: { transparent?: boolean; doubleSide?: boolean } = {}) {
  const material = new MeshLambertMaterial({ vertexColors: true, transparent: opts.transparent ?? false, side: opts.doubleSide ? DoubleSide : FrontSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PROP_VERTEX_HEADER}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 prPos; vec3 prNrm; propTransform(prPos, prNrm); objectNormal = prNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = prPos;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vPropColor;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPropColor.rgb;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vPropColor.a;');
  };
  material.customProgramCacheKey = () => `gitadel-prop-${key}`;
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PROP_VERTEX_HEADER}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 prPos; vec3 prNrm; propTransform(prPos, prNrm); transformed = prPos;');
  };
  depth.customProgramCacheKey = () => `gitadel-prop-depth-${key}`;
  return { material, depth };
}
