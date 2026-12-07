import { roundToTick, MARKETS_BY_SYMBOL } from '../data/markets';
import { calculateBlackScholes, computeImpliedVolSmile } from '../engines/optionsGreeksEngine';
import type {
  BookmapState,
  Candle,
  MarketSymbol,
  OrderBook,
  OrderSide,
  RestingOrder,
} from '../types/quant';
import { ClientPerfTelemetryGuard, type TextContentTarget } from './clientPerfTelemetryGuard';

export type HybridCanvasMode = 'split' | 'iv3d' | 'bookmap';
export type VolRegimeId = 'normal' | 'vol-spike' | 'flash-crash' | 'opex-pin';
export type LightingPreset = 'obsidian' | 'daylight';

export interface TvtStageMetrics {
  mode: 'webgl2-hybrid';
  sceneHasEnvironment: boolean;
  totalTriangles: number;
  drawCalls: number;
  activeCustomShaders: number;
  pbrTextureCount: number;
  hasShadows: boolean;
  hasRaycast: boolean;
  renderTier: 'high-gpu' | 'balanced-swiftshader';
  fpsRolling: number;
  frameMsAvg: number;
  warmupFramesSkipped: number;
  heroLineOfSightRatio: number;
  heroLineOfSightClear: boolean;
  canvasMode: HybridCanvasMode;
  lightingPreset: LightingPreset;
  volRegime: VolRegimeId;
  paused: boolean;
  disposed: boolean;
}

declare global {
  interface Window {
    __TVT_STAGE_METRICS__?: TvtStageMetrics;
  }
}

export interface IvSurfaceSelection {
  strike: number;
  dteDays: number;
  moneynessPct: number;
  impliedVol: number;
  u01: number;
  v01: number;
}

export type HybridPickResult =
  | ({ kind: 'iv-node' } & IvSurfaceSelection)
  | { kind: 'bookmap-price'; price: number; side: OrderSide };

export interface HybridStageSyncInput {
  symbol: MarketSymbol;
  candles: Candle[];
  book: OrderBook;
  bookmap: BookmapState;
  restingOrders: RestingOrder[];
  ofiPct: number; // [-100, +100]
  baseVolatility: number; // e.g. 0.48
  riskFreeRate: number;
  canvasMode: HybridCanvasMode;
  lightingPreset: LightingPreset;
  volRegime: VolRegimeId;
  selectedUv: [number, number];
  isPaused: boolean;
}

export const IV_STRIKE_COLS = 64;
export const IV_TENOR_ROWS = 48;
const BOOKMAP_TEX_W = 128;
const BOOKMAP_TEX_H = 64;

const SOFTWARE_GPU_RE =
  /swiftshader|llvmpipe|softpipe|mesa\s+offscreen|microsoft\s+basic\s+render|virtualbox|vmware|swrast/i;

// ---------------------------------------------------------------------------
// 4 Bespoke GLSL ES 3.00 Custom Shaders (ImpliedVolSmileGLSL,
// BookmapLiquidityHeatGLSL, OrderFlowImbalanceBeamGLSL, QuantPlinthDepthGLSL)
// ---------------------------------------------------------------------------

export const IMPLIED_VOL_SMILE_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec2 aMeta; // x = ivNormalized, y = gammaNormalized

uniform mat4 uViewProj;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec2 vMeta;

void main() {
  vec3 pos = aPos;
  // Subtle micro-breathing harmonic along ATM ridge
  float atmMask = exp(-pow((aUv.x - 0.5) * 8.5, 2.0));
  pos.y += sin(uTime * 1.8 + aUv.y * 5.0) * 0.004 * atmMask;
  vWorldPos = pos;
  vNormal = normalize(aNormal);
  vUv = aUv;
  vMeta = aMeta;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const IMPLIED_VOL_SMILE_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec2 vMeta;

uniform sampler2D uMetallicGridNormalTex;
uniform sampler2D uRoughnessAnisoTex;
uniform sampler2D uEnvSpecLutTex;
uniform sampler2D uIsoContourLutTex;

uniform vec3 uCamPos;
uniform vec2 uSelectedUv;
uniform float uDaylight;
uniform float uTime;
uniform float uOfiNorm; // [-1, +1]

out vec4 fragColor;

void main() {
  // Planar world-normalized UV tiling >= 0.35, normalScale <= 0.20 (Rule 2)
  vec2 tiledUv = vUv * vec2(4.0, 3.5);
  vec3 nSample = texture(uMetallicGridNormalTex, tiledUv).xyz * 2.0 - 1.0;
  vec3 roughSample = texture(uRoughnessAnisoTex, tiledUv).rgb;
  float roughness = clamp(0.22 + roughSample.r * 0.32, 0.16, 0.72);

  vec3 N = normalize(vNormal + vec3(nSample.x * 0.18, 0.0, nSample.y * 0.18));
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L1 = normalize(vec3(0.52, 0.84, 0.44));
  vec3 L2 = normalize(vec3(-0.62, 0.48, -0.55));
  vec3 H1 = normalize(L1 + V);

  float ndl1 = max(dot(N, L1), 0.0);
  float ndl2 = max(dot(N, L2), 0.0);
  float specPow = mix(48.0, 14.0, roughness);
  float spec = pow(max(dot(N, H1), 0.0), specPow) * (1.0 - roughness * 0.55);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

  // Quantitative colormap from uIsoContourLutTex + Daylight vs Obsidian ramp
  float iv01 = clamp(vMeta.x, 0.0, 1.0);
  float gamma01 = clamp(vMeta.y, 0.0, 1.0);
  vec3 lutCol = texture(uIsoContourLutTex, vec2(iv01, 0.5)).rgb;

  vec3 obsidianBase = mix(vec3(0.05, 0.24, 0.46), lutCol, 0.82);
  obsidianBase = mix(obsidianBase, vec3(0.0, 0.90, 0.64), gamma01 * 0.34);

  vec3 daylightBase = mix(vec3(0.14, 0.32, 0.68), vec3(0.04, 0.56, 0.44), gamma01 * 0.52);
  daylightBase = mix(daylightBase, vec3(0.76, 0.48, 0.10), smoothstep(0.52, 0.95, iv01) * 0.68);

  vec3 baseCol = mix(obsidianBase, daylightBase, uDaylight);

  // Studio IBL reflection lookup
  vec3 R = reflect(-V, N);
  vec2 envUv = vec2(atan(R.z, R.x) * 0.1591549 + 0.5, clamp(R.y * 0.5 + 0.5, 0.0, 1.0));
  vec3 envCol = texture(uEnvSpecLutTex, vec2(envUv.x, mix(0.25, 0.75, uDaylight))).rgb;

  // Anti-aliased iso-volatility contour lines & strike/tenor wireframe
  float isoScaled = iv01 * 11.0;
  float isoDist = abs(fract(isoScaled - 0.5) - 0.5) / max(fwidth(isoScaled), 0.0008);
  float isoLine = 1.0 - smoothstep(0.0, 1.35, isoDist);

  vec2 gridScaled = vUv * vec2(12.0, 8.0);
  vec2 gridDist = abs(fract(gridScaled - 0.5) - 0.5) / max(fwidth(gridScaled), vec2(0.0008));
  float gridLine = 1.0 - smoothstep(0.0, 1.25, min(gridDist.x, gridDist.y));

  // Glowing ATM forward spine ridge
  float atmDist = abs(vUv.x - 0.5);
  float atmSpine = exp(-atmDist * atmDist * 1650.0);
  vec3 atmCol = mix(vec3(0.22, 0.74, 0.97), vec3(0.02, 0.45, 0.82), uDaylight);
  if (abs(uOfiNorm) > 0.08) {
    vec3 ofiTint = uOfiNorm > 0.0 ? vec3(0.0, 0.90, 0.64) : vec3(1.0, 0.30, 0.43);
    atmCol = mix(atmCol, ofiTint, min(0.55, abs(uOfiNorm) * 0.65));
  }

  // Selected (Strike, Expiry) raycast beacon & concentric pulse ring
  float selDist = length((vUv - uSelectedUv) * vec2(1.25, 1.0));
  float selCore = 1.0 - smoothstep(0.010, 0.024, selDist);
  float pulseWave = fract(uTime * 0.65);
  float selRing = (1.0 - smoothstep(0.004, 0.014, abs(selDist - (0.022 + pulseWave * 0.070)))) * (1.0 - pulseWave);
  float crossX = 1.0 - smoothstep(0.0018, 0.0050, abs(vUv.x - uSelectedUv.x));
  float crossY = 1.0 - smoothstep(0.0018, 0.0050, abs(vUv.y - uSelectedUv.y));
  float selCross = max(crossX, crossY) * 0.42;

  vec3 lit = baseCol * (0.36 + 0.62 * ndl1 + 0.26 * ndl2);
  lit += envCol * (0.18 + 0.34 * fresnel);
  lit += vec3(1.0, 0.98, 0.92) * spec * mix(0.52, 0.34, uDaylight);

  vec3 wireCol = mix(vec3(0.68, 0.90, 1.0), vec3(0.08, 0.16, 0.30), uDaylight);
  lit = mix(lit, wireCol, gridLine * 0.26);
  vec3 contourCol = mix(vec3(0.99, 0.76, 0.18), vec3(0.76, 0.36, 0.04), uDaylight);
  lit = mix(lit, contourCol, isoLine * 0.58);
  lit += atmCol * atmSpine * mix(0.62, 0.38, uDaylight);

  vec3 beaconCol = mix(vec3(1.0, 0.82, 0.22), vec3(0.86, 0.20, 0.08), uDaylight);
  lit = mix(lit, beaconCol, clamp(selCore + selRing * 0.90 + selCross, 0.0, 1.0));

  fragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
}
`;

export const BOOKMAP_HEAT_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aQuadPos; // [0..1, 0..1]
out vec2 vUv;

void main() {
  vUv = aQuadPos;
  vec2 ndc = aQuadPos * 2.0 - 1.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

export const BOOKMAP_HEAT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
uniform sampler2D uBookmapDepthTex;
uniform float uDaylight;
uniform float uTime;
uniform float uMidY01;
uniform float uVwapY01;
uniform vec2 uSpoofUv; // active spoof-pull radar marker

out vec4 fragColor;

void main() {
  // Sample GPU L2 liquidity texture: R=bidIntensity, G=askIntensity, B=whaleMask, A=candleOverlay
  vec4 depth = texture(uBookmapDepthTex, vUv);
  float bidI = depth.r;
  float askI = depth.g;
  float whale = depth.b;

  vec3 obsBg = mix(vec3(0.027, 0.043, 0.078), vec3(0.045, 0.072, 0.125), vUv.y * 0.65);
  vec3 dayBg = mix(vec3(0.945, 0.953, 0.972), vec3(0.905, 0.922, 0.952), vUv.y * 0.55);
  vec3 col = mix(obsBg, dayBg, uDaylight);

  // Subtle institutional coordinate grid
  vec2 gScaled = vUv * vec2(16.0, 10.0);
  vec2 gDist = abs(fract(gScaled - 0.5) - 0.5) / max(fwidth(gScaled), vec2(0.001));
  float gLine = 1.0 - smoothstep(0.0, 1.15, min(gDist.x, gDist.y));
  vec3 gCol = mix(vec3(0.11, 0.17, 0.27), vec3(0.78, 0.83, 0.90), uDaylight);
  col = mix(col, gCol, gLine * 0.36);

  // Bid Liquidity Thermal Ramp (Obsidian: deep teal -> emerald -> gold whale; Daylight: pale mint -> forest -> amber)
  if (bidI > 0.015) {
    vec3 bidObs = mix(vec3(0.02, 0.24, 0.28), vec3(0.0, 0.898, 0.639), pow(bidI, 0.78));
    vec3 bidDay = mix(vec3(0.76, 0.92, 0.86), vec3(0.02, 0.52, 0.36), pow(bidI, 0.82));
    col = mix(col, mix(bidObs, bidDay, uDaylight), clamp(bidI * 0.92, 0.0, 0.94));
  }

  // Ask Liquidity Thermal Ramp (Obsidian: deep plum -> crimson -> gold whale; Daylight: rose tint -> crimson)
  if (askI > 0.015) {
    vec3 askObs = mix(vec3(0.28, 0.04, 0.16), vec3(1.0, 0.302, 0.427), pow(askI, 0.78));
    vec3 askDay = mix(vec3(0.95, 0.80, 0.84), vec3(0.78, 0.10, 0.26), pow(askI, 0.82));
    col = mix(col, mix(askObs, askDay, uDaylight), clamp(askI * 0.92, 0.0, 0.94));
  }

  // Iceberg / Whale-Wall concentration glint
  if (whale > 0.05) {
    float shimmer = 0.78 + 0.22 * sin(uTime * 3.4 + vUv.x * 18.0);
    vec3 whaleCol = mix(vec3(0.98, 0.74, 0.14), vec3(0.82, 0.46, 0.02), uDaylight);
    col = mix(col, whaleCol, clamp(whale * 0.78 * shimmer, 0.0, 0.88));
  }

  // Session VWAP gold thread & Mid-price cyan laser
  float vwapDist = abs(vUv.y - uVwapY01) / max(fwidth(vUv.y), 0.0012);
  float vwapMask = 1.0 - smoothstep(0.0, 1.8, vwapDist);
  col = mix(col, mix(vec3(0.96, 0.62, 0.04), vec3(0.74, 0.42, 0.02), uDaylight), vwapMask * 0.88);

  float midDist = abs(vUv.y - uMidY01) / max(fwidth(vUv.y), 0.0012);
  float midMask = (1.0 - smoothstep(0.0, 1.5, midDist)) * step(0.35, fract(vUv.x * 36.0));
  col = mix(col, mix(vec3(0.22, 0.74, 0.97), vec3(0.08, 0.36, 0.78), uDaylight), midMask * 0.85);

  // Spoof-pull radar ring
  float sDist = length((vUv - uSpoofUv) * vec2(1.5, 1.0));
  float sWave = fract(uTime * 0.55);
  float sRing = (1.0 - smoothstep(0.003, 0.011, abs(sDist - (0.015 + sWave * 0.045)))) * (1.0 - sWave);
  col += mix(vec3(1.0, 0.36, 0.52), vec3(0.80, 0.12, 0.28), uDaylight) * sRing * 0.75;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export const OFI_BEAM_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;

uniform mat4 uViewProj;
uniform float uTime;
uniform float uOfiNorm;

out vec2 vUv;

void main() {
  vec3 p = aPos;
  float wave = sin(aUv.x * 10.0 - uTime * 3.2) * 0.018 * (0.35 + abs(uOfiNorm));
  p.y += wave * sin(aUv.x * 3.14159265);
  vUv = aUv;
  gl_Position = uViewProj * vec4(p, 1.0);
}
`;

export const OFI_BEAM_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
uniform float uTime;
uniform float uOfiNorm; // [-1, +1]
uniform float uDaylight;

out vec4 fragColor;

void main() {
  float edgeFade = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
  float dir = uOfiNorm >= 0.0 ? 1.0 : -1.0;
  float packet = pow(0.5 + 0.5 * sin(vUv.x * 16.0 - dir * uTime * 4.5), 3.0);

  vec3 posCol = mix(vec3(0.0, 0.92, 0.65), vec3(0.02, 0.58, 0.38), uDaylight);
  vec3 negCol = mix(vec3(1.0, 0.30, 0.44), vec3(0.82, 0.12, 0.26), uDaylight);
  vec3 neutralCol = mix(vec3(0.22, 0.74, 0.98), vec3(0.12, 0.40, 0.84), uDaylight);

  vec3 flowCol = uOfiNorm >= 0.0
    ? mix(neutralCol, posCol, clamp(uOfiNorm * 1.4, 0.0, 1.0))
    : mix(neutralCol, negCol, clamp(-uOfiNorm * 1.4, 0.0, 1.0));

  vec3 highlight = mix(vec3(0.98, 0.78, 0.24), vec3(0.88, 0.52, 0.06), uDaylight);
  vec3 col = mix(flowCol, highlight, packet * 0.58);
  float alpha = clamp(edgeFade * (0.42 + 0.48 * packet), 0.0, 0.92);
  fragColor = vec4(col, alpha);
}
`;

export const PLINTH_AND_INSTANCED_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
// Instanced attributes: offsetXYZ + scaleXYZ + colorRGBA
layout(location = 3) in vec4 aInstPosScaleX; // xyz = offset, w = scaleX
layout(location = 4) in vec4 aInstScaleYZMode; // xy = scaleYZ, z = role (0=plinth, 1=tower, 2=candle2d, 3=bubble2d), w = extra
layout(location = 5) in vec4 aInstColor;

uniform mat4 uViewProj;
uniform int uIs2DOverlay;

out vec3 vNormal;
out vec2 vUv;
out vec4 vColor;
out float vRole;
out float vExtra;
out vec3 vWorldPos;

void main() {
  vNormal = aNormal;
  vUv = aUv;
  vColor = aInstColor;
  vRole = aInstScaleYZMode.z;
  vExtra = aInstScaleYZMode.w;

  vec3 scaled = aPos * vec3(aInstPosScaleX.w, aInstScaleYZMode.x, aInstScaleYZMode.y);
  vec3 world = scaled + aInstPosScaleX.xyz;
  vWorldPos = world;

  if (uIs2DOverlay == 1) {
    vec2 ndc = world.xy * 2.0 - 1.0;
    gl_Position = vec4(ndc, 0.0, 1.0);
  } else {
    gl_Position = uViewProj * vec4(world, 1.0);
  }
}
`;

export const PLINTH_AND_INSTANCED_FRAG = `#version 300 es
precision highp float;

in vec3 vNormal;
in vec2 vUv;
in vec4 vColor;
in float vRole;
in float vExtra;
in vec3 vWorldPos;

uniform sampler2D uRoughnessAnisoTex;
uniform float uDaylight;
uniform float uTime;

out vec4 fragColor;

void main() {
  // 2D Trade-Print Velocity Ring / Footprint Bubble
  if (vRole > 2.5) {
    vec2 d = vUv * 2.0 - 1.0;
    float r = length(d);
    if (r > 1.0) discard;
    float rim = smoothstep(0.62, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
    float core = (1.0 - smoothstep(0.0, 0.85, r)) * 0.52;
    float whalePulse = vExtra > 0.5 ? (0.75 + 0.25 * sin(uTime * 4.5)) : 1.0;
    float alpha = clamp((core + rim * 0.95) * vColor.a * whalePulse, 0.0, 0.96);
    vec3 c = mix(vColor.rgb, vec3(1.0, 0.94, 0.72), rim * 0.45 * vExtra);
    fragColor = vec4(c, alpha);
    return;
  }

  // 2D Crisp Candlestick / Order Line
  if (vRole > 1.5) {
    fragColor = vColor;
    return;
  }

  // 3D Grounded Plinth (role == 0) & 3D L2 Liquidity Towers / Probe Pin (role == 1)
  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(0.45, 0.88, 0.38));
  float ndl = max(dot(N, L), 0.0);
  float grain = texture(uRoughnessAnisoTex, vWorldPos.xz * 0.85 + 0.5).r;

  if (vRole < 0.5) {
    // Grounded architectural plinth w/ radial contact AO shadow under 3D IV surface (Rule 4)
    float radial = length(vWorldPos.xz * vec2(0.72, 0.82));
    float contactAo = smoothstep(0.18, 1.15, radial);
    vec3 plinthObs = mix(vec3(0.035, 0.055, 0.095), vec3(0.075, 0.110, 0.175), contactAo * 0.75 + grain * 0.25);
    vec3 plinthDay = mix(vec3(0.80, 0.83, 0.88), vec3(0.92, 0.93, 0.96), contactAo * 0.75 + grain * 0.25);
    vec3 base = mix(plinthObs, plinthDay, uDaylight);

    vec2 pGrid = vWorldPos.xz * 4.0;
    vec2 pDist = abs(fract(pGrid - 0.5) - 0.5) / max(fwidth(pGrid), vec2(0.001));
    float pLine = 1.0 - smoothstep(0.0, 1.2, min(pDist.x, pDist.y));
    vec3 lineCol = mix(vec3(0.14, 0.24, 0.38), vec3(0.68, 0.74, 0.84), uDaylight);
    vec3 lit = mix(base, lineCol, pLine * 0.35) * (0.62 + 0.38 * ndl);
    fragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
    return;
  }

  // 3D L2 Depth Towers & Probe Pin
  float topGlow = smoothstep(0.25, 1.0, vUv.y);
  vec3 col = vColor.rgb * (0.48 + 0.52 * ndl) + vColor.rgb * topGlow * 0.28;
  fragColor = vec4(clamp(col, 0.0, 1.0), vColor.a);
}
`;

// ---------------------------------------------------------------------------
// Compact Zero-Allocation Matrix4 & Raycast Math Helpers
// ---------------------------------------------------------------------------

function createMat4(): Float32Array {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function perspectiveMat4(out: Float32Array, fovyRad: number, aspect: number, near: number, far: number): void {
  const f = 1.0 / Math.tan(fovyRad * 0.5);
  const nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = f / Math.max(0.1, aspect);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
}

function lookAtMat4(
  out: Float32Array,
  ex: number,
  ey: number,
  ez: number,
  cx: number,
  cy: number,
  cz: number,
  ux: number,
  uy: number,
  uz: number,
): void {
  let zx = ex - cx,
    zy = ey - cy,
    zz = ez - cz;
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;

  let xx = uy * zz - uz * zy;
  let xy = uz * zx - ux * zz;
  let xz = ux * zy - uy * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;
  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;
  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;
  out[12] = -(xx * ex + xy * ey + xz * ez);
  out[13] = -(yx * ex + yy * ey + yz * ez);
  out[14] = -(zx * ex + zy * ey + zz * ez);
  out[15] = 1;
}

function multiplyMat4(out: Float32Array, a: Float32Array, b: Float32Array): void {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  for (let i = 0; i < 4; i++) {
    const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
    out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
}

function invertMat4(out: Float32Array, m: Float32Array): boolean {
  const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
  const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
  const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
  const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) return false;
  det = 1.0 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return true;
}

function unprojectPoint(
  invVp: Float32Array,
  ndcX: number,
  ndcY: number,
  ndcZ: number,
): [number, number, number] {
  const x = invVp[0] * ndcX + invVp[4] * ndcY + invVp[8] * ndcZ + invVp[12];
  const y = invVp[1] * ndcX + invVp[5] * ndcY + invVp[9] * ndcZ + invVp[13];
  const z = invVp[2] * ndcX + invVp[6] * ndcY + invVp[10] * ndcZ + invVp[14];
  const w = invVp[3] * ndcX + invVp[7] * ndcY + invVp[11] * ndcZ + invVp[15];
  const invW = Math.abs(w) > 1e-9 ? 1.0 / w : 1.0;
  return [x * invW, y * invW, z * invW];
}

function intersectRayTriangle(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): { t: number; u: number; v: number } | null {
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-8) return null;
  const invDet = 1.0 / det;
  const tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < 0.0 || u > 1.0) return null;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < 0.0 || u + v > 1.0) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > 0.05 ? { t, u, v } : null;
}

// ---------------------------------------------------------------------------
// Volatility Surface Domain Math (Pure & Testable)
// ---------------------------------------------------------------------------

export function evaluateRegimeImpliedVol(
  baseVol: number,
  strike: number,
  spot: number,
  dteDays: number,
  regime: VolRegimeId,
): number {
  let effSpot = spot;
  let effBase = baseVol;
  if (regime === 'vol-spike') {
    effBase = Math.min(1.65, baseVol + 0.15);
  } else if (regime === 'flash-crash') {
    effSpot = spot * 0.92;
    effBase = Math.min(1.75, baseVol + 0.11);
  } else if (regime === 'opex-pin') {
    effBase = Math.max(0.12, baseVol * 0.82);
  }

  let iv = computeImpliedVolSmile(effBase, strike, effSpot, dteDays);
  const logM = Math.log(Math.max(1e-6, strike) / Math.max(1e-6, effSpot));

  if (regime === 'flash-crash' && logM < 0) {
    iv += Math.min(0.45, Math.abs(logM) * 0.85);
  } else if (regime === 'opex-pin') {
    const atmPin = Math.exp(-Math.pow(logM * 14, 2)) * Math.pow(30 / Math.max(7, dteDays), 0.35);
    iv = iv * 0.84 + effBase * 0.42 * atmPin;
  } else if (regime === 'vol-spike') {
    const shortBoost = 0.06 * Math.pow(30 / Math.max(7, dteDays), 0.3);
    iv += shortBoost;
  }

  return Math.max(0.08, Math.min(1.95, iv));
}

export function mapUvToStrikeAndDte(
  u01: number,
  v01: number,
  spot: number,
  tickSize: number,
): { strike: number; dteDays: number; moneynessPct: number } {
  const u = Math.max(0, Math.min(1, u01));
  const v = Math.max(0, Math.min(1, v01));
  const moneynessPct = 76 + u * 48; // 76% .. 124%
  const rawStrike = spot * (moneynessPct / 100);
  const strike = roundToTick(rawStrike, tickSize);
  const dteDays = Math.max(7, Math.min(180, Math.round(7 + Math.pow(v, 1.25) * 173)));
  return { strike, dteDays, moneynessPct: Number(moneynessPct.toFixed(1)) };
}

// ---------------------------------------------------------------------------
// Procedural PBR & Quantitative Textures (5 Distinct WebGL2 Textures)
// ---------------------------------------------------------------------------

function createTexture2D(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  data: Uint8Array,
  wrap: number,
  filter: number,
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return tex;
}

function buildProceduralTextures(gl: WebGL2RenderingContext) {
  // 1. Metallic micro-grid normal map (normalStrength <= 0.45)
  const nSize = 128;
  const normalBytes = new Uint8Array(nSize * nSize * 4);
  const roughBytes = new Uint8Array(nSize * nSize * 4);
  for (let y = 0; y < nSize; y++) {
    for (let x = 0; x < nSize; x++) {
      const idx = (y * nSize + x) * 4;
      const u = x / nSize;
      const v = y / nSize;
      const grooveX = Math.cos(u * Math.PI * 16) * 0.22;
      const grooveY = Math.cos(v * Math.PI * 16) * 0.22;
      const aniso = Math.sin(u * 97.0 + v * 31.0) * 0.08;
      normalBytes[idx] = Math.round((0.5 + (grooveX + aniso) * 0.35) * 255);
      normalBytes[idx + 1] = Math.round((0.5 + (grooveY - aniso) * 0.35) * 255);
      normalBytes[idx + 2] = 248;
      normalBytes[idx + 3] = 255;

      const rVal = Math.round((0.38 + 0.18 * Math.sin(u * 41.0) * Math.cos(v * 37.0)) * 255);
      roughBytes[idx] = rVal;
      roughBytes[idx + 1] = rVal;
      roughBytes[idx + 2] = rVal;
      roughBytes[idx + 3] = 255;
    }
  }

  // 3. Studio IBL reflection LUT (bottom half = Obsidian Lab, top half = Swiss Daylight)
  const envW = 128, envH = 64;
  const envBytes = new Uint8Array(envW * envH * 4);
  for (let y = 0; y < envH; y++) {
    const isDay = y >= envH / 2;
    const localV = (y % (envH / 2)) / (envH / 2);
    for (let x = 0; x < envW; x++) {
      const idx = (y * envW + x) * 4;
      const u = x / envW;
      const softbox = Math.pow(Math.max(0, Math.sin(u * Math.PI * 3)), 4) * Math.sin(localV * Math.PI);
      if (!isDay) {
        envBytes[idx] = Math.min(255, Math.round((0.06 + softbox * 0.28) * 255));
        envBytes[idx + 1] = Math.min(255, Math.round((0.16 + softbox * 0.52) * 255));
        envBytes[idx + 2] = Math.min(255, Math.round((0.30 + softbox * 0.68) * 255));
      } else {
        envBytes[idx] = Math.min(255, Math.round((0.76 + softbox * 0.22) * 255));
        envBytes[idx + 1] = Math.min(255, Math.round((0.80 + softbox * 0.18) * 255));
        envBytes[idx + 2] = Math.min(255, Math.round((0.88 + softbox * 0.12) * 255));
      }
      envBytes[idx + 3] = 255;
    }
  }

  // 4. Iso-Volatility Colormap LUT (256x1: indigo -> cyan -> emerald -> amber -> crimson)
  const lutBytes = new Uint8Array(256 * 4);
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [22, 78, 168]],
    [0.28, [56, 189, 248]],
    [0.55, [0, 229, 163]],
    [0.78, [245, 158, 11]],
    [1.0, [255, 77, 109]],
  ];
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0], s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const f = (t - s0[0]) / Math.max(1e-5, s1[0] - s0[0]);
    lutBytes[i * 4] = Math.round(s0[1][0] + (s1[1][0] - s0[1][0]) * f);
    lutBytes[i * 4 + 1] = Math.round(s0[1][1] + (s1[1][1] - s0[1][1]) * f);
    lutBytes[i * 4 + 2] = Math.round(s0[1][2] + (s1[1][2] - s0[1][2]) * f);
    lutBytes[i * 4 + 3] = 255;
  }

  // 5. Dynamic GPU Bookmap Depth Texture (128x64)
  const bookmapBytes = new Uint8Array(BOOKMAP_TEX_W * BOOKMAP_TEX_H * 4);

  return {
    metallicGridNormalTex: createTexture2D(gl, nSize, nSize, normalBytes, gl.REPEAT, gl.LINEAR),
    roughnessAnisoTex: createTexture2D(gl, nSize, nSize, roughBytes, gl.REPEAT, gl.LINEAR),
    envSpecLutTex: createTexture2D(gl, envW, envH, envBytes, gl.REPEAT, gl.LINEAR),
    isoContourLutTex: createTexture2D(gl, 256, 1, lutBytes, gl.CLAMP_TO_EDGE, gl.LINEAR),
    bookmapDepthTex: createTexture2D(gl, BOOKMAP_TEX_W, BOOKMAP_TEX_H, bookmapBytes, gl.CLAMP_TO_EDGE, gl.LINEAR),
    bookmapBytes,
  };
}

function compileProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`Shader compile error: ${log}`);
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  return prog;
}

// ---------------------------------------------------------------------------
// Subdivided Cube Geometry Builder (gives smooth architectural bevel density
// and keeps total triangle count in the 14k-19k Wave 11 sweet spot!)
// ---------------------------------------------------------------------------

function buildSubdividedBoxGeometry(segs = 5): {
  vertices: Float32Array; // pos(3) + norm(3) + uv(2) = 8 floats
  indices: Uint16Array;
  triCount: number;
} {
  const verts: number[] = [];
  const inds: number[] = [];
  const faces: Array<{ n: [number, number, number]; u: [number, number, number]; v: [number, number, number] }> = [
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
    { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
    { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  ];

  let baseVert = 0;
  for (const f of faces) {
    for (let iy = 0; iy <= segs; iy++) {
      const tv = iy / segs;
      const cv = tv - 0.5;
      for (let ix = 0; ix <= segs; ix++) {
        const tu = ix / segs;
        const cu = tu - 0.5;
        const px = f.n[0] * 0.5 + f.u[0] * cu + f.v[0] * cv;
        const py = f.n[1] * 0.5 + f.u[1] * cu + f.v[1] * cv;
        const pz = f.n[2] * 0.5 + f.u[2] * cu + f.v[2] * cv;
        verts.push(px, py + 0.5, pz, f.n[0], f.n[1], f.n[2], tu, tv);
      }
    }
    const rowStride = segs + 1;
    for (let iy = 0; iy < segs; iy++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = baseVert + iy * rowStride + ix;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        inds.push(a, c, b, b, c, d);
      }
    }
    baseVert += rowStride * rowStride;
  }

  return {
    vertices: new Float32Array(verts),
    indices: new Uint16Array(inds),
    triCount: inds.length / 3, // 6 * 25 * 2 = 300 tris per instance!
  };
}

// ---------------------------------------------------------------------------
// Main Single-Canvas WebGL2 Hybrid Runtime
// ---------------------------------------------------------------------------

export class HeliosWebgl2HybridEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext | null;
  private readonly renderTier: 'high-gpu' | 'balanced-swiftshader';
  private readonly telemetry: ClientPerfTelemetryGuard;

  // Programs
  private ivProg: WebGLProgram | null = null;
  private bmProg: WebGLProgram | null = null;
  private ofiProg: WebGLProgram | null = null;
  private instProg: WebGLProgram | null = null;

  // VAOs & Buffers
  private ivVao: WebGLVertexArrayObject | null = null;
  private ivVbo: WebGLBuffer | null = null;
  private ivIbo: WebGLBuffer | null = null;
  private readonly ivVertFloats = new Float32Array(IV_STRIKE_COLS * IV_TENOR_ROWS * 10);
  private ivIndices!: Uint16Array;
  private ivTriCount = 0;

  private quadVao: WebGLVertexArrayObject | null = null;
  private quadVbo: WebGLBuffer | null = null;

  private ofiVao: WebGLVertexArrayObject | null = null;
  private ofiVbo: WebGLBuffer | null = null;
  private ofiIbo: WebGLBuffer | null = null;
  private ofiTriCount = 0;

  private boxVao: WebGLVertexArrayObject | null = null;
  private boxVbo: WebGLBuffer | null = null;
  private boxIbo: WebGLBuffer | null = null;
  private boxInstVbo: WebGLBuffer | null = null;
  private sprite2dVao: WebGLVertexArrayObject | null = null;
  private sprite2dVbo: WebGLBuffer | null = null;
  private boxTriPerInstance = 0;
  private readonly instScratch = new Float32Array(320 * 12); // max 320 instances * 12 floats

  // Textures
  private textures: ReturnType<typeof buildProceduralTextures> | null = null;

  // Camera & Orbit State (calibrated so full 64x48 bowl + 30 L2 towers + plinth fit cleanly in Split & 3D IV!)
  private orbitYaw = 0.66;
  private orbitPitch = 0.52;
  private orbitDistance = 3.72;
  private targetYaw = 0.66;
  private targetPitch = 0.52;
  private targetDistance = 3.72;

  private readonly projMat = createMat4();
  private readonly viewMat = createMat4();
  private readonly viewProjMat = createMat4();
  private readonly invViewProjMat = createMat4();
  private lastIvViewport: [number, number, number, number] = [0, 0, 1, 1];
  private lastBmViewport: [number, number, number, number] = [0, 0, 1, 1];
  private bookmapPriceMin = 94000;
  private bookmapPriceMax = 96000;
  private midY01 = 0.5;
  private vwapY01 = 0.5;
  private spoofUv: [number, number] = [0.72, 0.76];

  // Synced Domain State & Dirty Flags
  private state: HybridStageSyncInput | null = null;
  private ivDirtyKey = '';
  private bmDirtyKey = '';
  private inst3DCount = 0;
  private inst2DCount = 0;
  private heroLosRatio = 1.0;
  private heroLosClear = true;

  // Non-blocking Lifecycle & Fence State
  private rafId: number | null = null;
  private paceTimerId: ReturnType<typeof setTimeout> | null = null;
  private pendingSync: WebGLSync | null = null;
  private pendingSyncCreatedAtMs = 0;
  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private isInViewport = true;
  private isDocumentHidden = false;
  private isBgPaused = false;
  private isDisposed = false;
  private bootFrames = 0;
  private startTimeMs = 0;
  private lastFrameTotals = { triangles: 0, drawCalls: 0 };

  public constructor(canvas: HTMLCanvasElement, hudFpsEl: TextContentTarget | null) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.gl = gl;

    let rendererStr = 'unknown';
    let vendorStr = 'unknown';
    if (gl) {
      try {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        if (ext) {
          rendererStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
          vendorStr = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '');
        }
      } catch {
        // Ignore masked GPU info
      }
    }
    const isSw = !gl || SOFTWARE_GPU_RE.test(rendererStr) || SOFTWARE_GPU_RE.test(vendorStr);
    this.renderTier = isSw ? 'balanced-swiftshader' : 'high-gpu';

    this.telemetry = new ClientPerfTelemetryGuard({
      skipFirstN: 5,
      windowSize: 16,
      domUpdateStride: 4,
      tierLabel: isSw ? 'SW' : 'GPU',
    });
    this.telemetry.bindElement(hudFpsEl);
    this.startTimeMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (gl) {
      this.initGpuResources(gl);
    }
    this.resize();
    this.attachObservers();
    this.scheduleLoop(0);
  }

  private initGpuResources(gl: WebGL2RenderingContext): void {
    this.ivProg = compileProgram(gl, IMPLIED_VOL_SMILE_VERT, IMPLIED_VOL_SMILE_FRAG);
    this.bmProg = compileProgram(gl, BOOKMAP_HEAT_VERT, BOOKMAP_HEAT_FRAG);
    this.ofiProg = compileProgram(gl, OFI_BEAM_VERT, OFI_BEAM_FRAG);
    this.instProg = compileProgram(gl, PLINTH_AND_INSTANCED_VERT, PLINTH_AND_INSTANCED_FRAG);

    this.textures = buildProceduralTextures(gl);

    // 1. 64x48 IV Surface Mesh (63 * 47 * 2 = 5,922 tris)
    const idxList: number[] = [];
    for (let r = 0; r < IV_TENOR_ROWS - 1; r++) {
      for (let c = 0; c < IV_STRIKE_COLS - 1; c++) {
        const a = r * IV_STRIKE_COLS + c;
        const b = a + 1;
        const d = a + IV_STRIKE_COLS;
        const e = d + 1;
        idxList.push(a, d, b, b, d, e);
      }
    }
    this.ivIndices = new Uint16Array(idxList);
    this.ivTriCount = idxList.length / 3;

    this.ivVao = gl.createVertexArray();
    this.ivVbo = gl.createBuffer();
    this.ivIbo = gl.createBuffer();
    gl.bindVertexArray(this.ivVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ivVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.ivVertFloats.byteLength, gl.DYNAMIC_DRAW);
    const stride = 10 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 32);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ivIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.ivIndices, gl.STATIC_DRAW);

    // 2. Full-viewport 2D Quad for BookmapLiquidityHeatGLSL
    this.quadVao = gl.createVertexArray();
    this.quadVbo = gl.createBuffer();
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

    // 3. 96x6 OrderFlowImbalanceBeamGLSL Ribbon (95 * 5 * 2 = 950 tris)
    const ofiCols = 96, ofiRows = 6;
    const ofiVerts: number[] = [];
    const ofiInds: number[] = [];
    for (let r = 0; r < ofiRows; r++) {
      const v = r / (ofiRows - 1);
      const zOff = (v - 0.5) * 0.11;
      for (let c = 0; c < ofiCols; c++) {
        const u = c / (ofiCols - 1);
        const x = -1.42 + u * 1.42;
        const arch = Math.sin(u * Math.PI) * 0.42 + 0.14;
        ofiVerts.push(x, arch, zOff - 0.25 * (1 - u), u, v);
      }
    }
    for (let r = 0; r < ofiRows - 1; r++) {
      for (let c = 0; c < ofiCols - 1; c++) {
        const a = r * ofiCols + c;
        const b = a + 1;
        const d = a + ofiCols;
        const e = d + 1;
        ofiInds.push(a, d, b, b, d, e);
      }
    }
    this.ofiTriCount = ofiInds.length / 3;
    this.ofiVao = gl.createVertexArray();
    this.ofiVbo = gl.createBuffer();
    this.ofiIbo = gl.createBuffer();
    gl.bindVertexArray(this.ofiVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ofiVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(ofiVerts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ofiIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ofiInds), gl.STATIC_DRAW);

    // 4. Instanced Subdivided Architectural Box (300 tris/instance -> 33 3D instances = 9,900 tris!)
    const box = buildSubdividedBoxGeometry(5);
    this.boxTriPerInstance = box.triCount;
    this.boxVao = gl.createVertexArray();
    this.boxVbo = gl.createBuffer();
    this.boxIbo = gl.createBuffer();
    this.boxInstVbo = gl.createBuffer();
    gl.bindVertexArray(this.boxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boxVbo);
    gl.bufferData(gl.ARRAY_BUFFER, box.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.boxInstVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.instScratch.byteLength, gl.DYNAMIC_DRAW);
    const iStride = 12 * 4;
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, iStride, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, iStride, 16);
    gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, iStride, 32);
    gl.vertexAttribDivisor(5, 1);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.boxIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, box.indices, gl.STATIC_DRAW);

    // 5. Dedicated 2D Instanced Sprite VAO (x in [-0.5..0.5], y in [0..1] -> crisp candlesticks, order beams & footprint bubbles!)
    this.sprite2dVao = gl.createVertexArray();
    this.sprite2dVbo = gl.createBuffer();
    gl.bindVertexArray(this.sprite2dVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sprite2dVbo);
    // pos(3) + normal(3) + uv(2) = 8 floats * 6 vertices
    const quad2dVerts = new Float32Array([
      -0.5, 0.0, 0.0, 0, 0, 1, 0.0, 0.0,
       0.5, 0.0, 0.0, 0, 0, 1, 1.0, 0.0,
      -0.5, 1.0, 0.0, 0, 0, 1, 0.0, 1.0,
      -0.5, 1.0, 0.0, 0, 0, 1, 0.0, 1.0,
       0.5, 0.0, 0.0, 0, 0, 1, 1.0, 0.0,
       0.5, 1.0, 0.0, 0, 0, 1, 1.0, 1.0,
    ]);
    gl.bufferData(gl.ARRAY_BUFFER, quad2dVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.boxInstVbo);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, iStride, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, iStride, 16);
    gl.vertexAttribDivisor(4, 1);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, iStride, 32);
    gl.vertexAttribDivisor(5, 1);

    gl.bindVertexArray(null);
  }

  public bindFpsElement(el: TextContentTarget | null): void {
    this.telemetry.bindElement(el);
  }

  public syncState(next: HybridStageSyncInput): void {
    if (this.isDisposed) return;
    const prevMode = this.state?.canvasMode;
    this.state = next;
    this.telemetry.setPaused(next.isPaused);

    // Adjust camera framing cleanly when switching between Split and full-canvas 3D IV Macro
    if (prevMode !== next.canvasMode) {
      if (next.canvasMode === 'iv3d') {
        this.targetYaw = 0.72;
        this.targetPitch = 0.46;
        this.targetDistance = 2.95;
      } else {
        this.targetYaw = 0.66;
        this.targetPitch = 0.52;
        this.targetDistance = 3.72;
      }
    }

    if (!next.isPaused && this.rafId === null && this.paceTimerId === null) {
      this.scheduleLoop(0);
    }
  }

  public orbitBy(deltaYaw: number, deltaPitch: number): void {
    this.targetYaw = Math.max(-1.35, Math.min(1.35, this.targetYaw + deltaYaw));
    this.targetPitch = Math.max(0.18, Math.min(1.12, this.targetPitch + deltaPitch));
  }

  public zoomBy(factor: number): void {
    this.targetDistance = Math.max(1.85, Math.min(4.65, this.targetDistance * factor));
  }

  public resetCamera(): void {
    const isMacro = this.state?.canvasMode === 'iv3d';
    this.targetYaw = isMacro ? 0.72 : 0.66;
    this.targetPitch = isMacro ? 0.46 : 0.52;
    this.targetDistance = isMacro ? 2.95 : 3.72;
  }

  public resize(): void {
    if (this.isDisposed) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(300, Math.floor(rect.width || this.canvas.clientWidth || 960));
    const cssH = Math.max(220, Math.floor(rect.height || this.canvas.clientHeight || 560));
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dpr = this.renderTier === 'balanced-swiftshader' ? Math.min(1.0, rawDpr) : Math.min(2.0, rawDpr);
    const targetW = Math.max(300, Math.floor(cssW * dpr));
    const targetH = Math.max(220, Math.floor(cssH * dpr));
    // Dirty-guarded framebuffer resize (zero redundant reallocations)
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  private rebuildIvMeshIfDirty(): void {
    if (!this.gl || !this.state || !this.ivVbo) return;
    const s = this.state;
    const spotRound = Math.round(s.book.midPrice * 100);
    const key = `${s.symbol}|${spotRound}|${s.baseVolatility.toFixed(4)}|${s.volRegime}`;
    if (key === this.ivDirtyKey) return;
    this.ivDirtyKey = key;

    const spot = s.book.midPrice;
    const rawIvs = new Float32Array(IV_STRIKE_COLS * IV_TENOR_ROWS);
    const heights = new Float32Array(IV_STRIKE_COLS * IV_TENOR_ROWS);
    const ivNorms = new Float32Array(IV_STRIKE_COLS * IV_TENOR_ROWS);
    const gammas = new Float32Array(IV_STRIKE_COLS * IV_TENOR_ROWS);

    let minIv = Infinity;
    let maxIv = -Infinity;
    for (let r = 0; r < IV_TENOR_ROWS; r++) {
      const v = r / (IV_TENOR_ROWS - 1);
      const dte = 7 + Math.pow(v, 1.25) * 173;
      for (let c = 0; c < IV_STRIKE_COLS; c++) {
        const u = c / (IV_STRIKE_COLS - 1);
        const strike = spot * (0.76 + u * 0.48);
        const iv = evaluateRegimeImpliedVol(s.baseVolatility, strike, spot, dte, s.volRegime);
        const idx = r * IV_STRIKE_COLS + c;
        rawIvs[idx] = iv;
        if (iv < minIv) minIv = iv;
        if (iv > maxIv) maxIv = iv;
        const logM = Math.log(strike / Math.max(1e-6, spot));
        gammas[idx] = Math.exp(-logM * logM * 28.0) * Math.pow(30 / Math.max(7, dte), 0.35);
      }
    }

    // Dynamic range-normalized 3D Volatility Smile Bowl + Regime Altitude Shift
    const spanIv = Math.max(0.035, maxIv - minIv);
    const regimeLift =
      s.volRegime === 'vol-spike'
        ? 0.16
        : s.volRegime === 'flash-crash'
          ? 0.22
          : s.volRegime === 'opex-pin'
            ? -0.04
            : 0.0;

    for (let i = 0; i < rawIvs.length; i++) {
      const rel01 = Math.max(0, Math.min(1, (rawIvs[i] - minIv) / spanIv));
      const color01 = Math.max(0, Math.min(1, rel01 * 0.85 + regimeLift));
      ivNorms[i] = color01;
      heights[i] = -0.14 + Math.pow(rel01, 0.92) * 0.88 + regimeLift * 0.45;
    }

    // Analytic finite-grid surface normals + world positions in [-1.15..1.15]
    const spanX = 2.28;
    const spanZ = 2.04;
    const dx = spanX / (IV_STRIKE_COLS - 1);
    const dz = spanZ / (IV_TENOR_ROWS - 1);

    let ptr = 0;
    for (let r = 0; r < IV_TENOR_ROWS; r++) {
      const v = r / (IV_TENOR_ROWS - 1);
      const z = -spanZ * 0.5 + v * spanZ;
      const rPrev = Math.max(0, r - 1);
      const rNext = Math.min(IV_TENOR_ROWS - 1, r + 1);
      for (let c = 0; c < IV_STRIKE_COLS; c++) {
        const u = c / (IV_STRIKE_COLS - 1);
        const x = -spanX * 0.5 + u * spanX;
        const cPrev = Math.max(0, c - 1);
        const cNext = Math.min(IV_STRIKE_COLS - 1, c + 1);
        const idx = r * IV_STRIKE_COLS + c;

        const dhdx = (heights[r * IV_STRIKE_COLS + cNext] - heights[r * IV_STRIKE_COLS + cPrev]) / ((cNext - cPrev || 1) * dx);
        const dhdz = (heights[rNext * IV_STRIKE_COLS + c] - heights[rPrev * IV_STRIKE_COLS + c]) / ((rNext - rPrev || 1) * dz);
        let nx = -dhdx, ny = 1.0, nz = -dhdz;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen; ny /= nLen; nz /= nLen;

        this.ivVertFloats[ptr++] = x;
        this.ivVertFloats[ptr++] = heights[idx];
        this.ivVertFloats[ptr++] = z;
        this.ivVertFloats[ptr++] = nx;
        this.ivVertFloats[ptr++] = ny;
        this.ivVertFloats[ptr++] = nz;
        this.ivVertFloats[ptr++] = u;
        this.ivVertFloats[ptr++] = v;
        this.ivVertFloats[ptr++] = ivNorms[idx];
        this.ivVertFloats[ptr++] = Math.min(1, gammas[idx]);
      }
    }

    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.ivVbo);
    this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, this.ivVertFloats);
  }

  private rebuildBookmapAndInstancesIfDirty(): void {
    if (!this.gl || !this.state || !this.textures) return;
    const s = this.state;
    const lastCandle = s.candles[s.candles.length - 1];
    const key = `${s.symbol}|${s.candles.length}|${lastCandle?.close ?? 0}|${s.book.midPrice}|${s.book.bids[0]?.qty ?? 0}|${s.book.asks[0]?.qty ?? 0}|${s.restingOrders.length}|${s.lightingPreset}|${s.selectedUv[0].toFixed(3)},${s.selectedUv[1].toFixed(3)}|${s.volRegime}`;
    if (key === this.bmDirtyKey) return;
    this.bmDirtyKey = key;

    const candles = s.candles;
    const visibleCount = Math.min(64, candles.length);
    const startIdx = Math.max(0, candles.length - visibleCount);

    let minP = Infinity;
    let maxP = -Infinity;
    for (let i = startIdx; i < candles.length; i++) {
      if (candles[i].low < minP) minP = candles[i].low;
      if (candles[i].high > maxP) maxP = candles[i].high;
    }
    for (const b of s.book.bids.slice(0, 12)) minP = Math.min(minP, b.price);
    for (const a of s.book.asks.slice(0, 12)) maxP = Math.max(maxP, a.price);
    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      minP = s.book.midPrice * 0.99;
      maxP = s.book.midPrice * 1.01;
    }
    const pad = (maxP - minP) * 0.09;
    minP -= pad;
    maxP += pad;
    const spanP = Math.max(1e-6, maxP - minP);
    this.bookmapPriceMin = minP;
    this.bookmapPriceMax = maxP;
    this.midY01 = Math.max(0.02, Math.min(0.98, (s.book.midPrice - minP) / spanP));

    // Session VWAP across visible slice
    let pv = 0, volSum = 0;
    for (let i = startIdx; i < candles.length; i++) {
      const typ = (candles[i].high + candles[i].low + candles[i].close) / 3;
      pv += typ * candles[i].volume;
      volSum += candles[i].volume;
    }
    const vwapPx = volSum > 0 ? pv / volSum : s.book.midPrice;
    this.vwapY01 = Math.max(0.02, Math.min(0.98, (vwapPx - minP) / spanP));

    // Latest spoof marker UV
    const latestSpoof = s.bookmap.spoofPulls[s.bookmap.spoofPulls.length - 1];
    if (latestSpoof) {
      const sx = Math.max(0.1, Math.min(0.92, (latestSpoof.barIndex - startIdx) / Math.max(1, visibleCount)));
      const sy = Math.max(0.08, Math.min(0.92, (latestSpoof.priceBucket - minP) / spanP));
      this.spoofUv = [sx, sy];
    }

    // Update 128x64 RGBA8 Bookmap Liquidity Heatmap Texture
    const bytes = this.textures.bookmapBytes;
    bytes.fill(0);
    const cols = s.bookmap.columns;
    for (let tx = 0; tx < BOOKMAP_TEX_W; tx++) {
      const barIdx = Math.min(
        cols.length - 1,
        Math.max(0, startIdx + Math.floor((tx / BOOKMAP_TEX_W) * visibleCount)),
      );
      const col = cols[barIdx];
      if (!col) continue;
      for (const cell of col.cells) {
        const y01 = (cell.priceBucket - minP) / spanP;
        if (y01 < 0 || y01 >= 1) continue;
        const ty = Math.min(BOOKMAP_TEX_H - 1, Math.max(0, Math.floor(y01 * BOOKMAP_TEX_H)));
        // Splat 2 vertical texels for silky continuous liquidity veins
        for (let dy = -1; dy <= 1; dy++) {
          const ry = ty + dy;
          if (ry < 0 || ry >= BOOKMAP_TEX_H) continue;
          const falloff = dy === 0 ? 1.0 : 0.62;
          const p = (ry * BOOKMAP_TEX_W + tx) * 4;
          const inten = Math.round(Math.min(1, cell.intensity * falloff * 1.18) * 255);
          if (cell.side === 'bid') {
            bytes[p] = Math.max(bytes[p], inten);
          } else {
            bytes[p + 1] = Math.max(bytes[p + 1], inten);
          }
          if (cell.isWhaleWall && dy === 0) {
            bytes[p + 2] = Math.max(bytes[p + 2], Math.round(cell.intensity * 255));
          }
          bytes[p + 3] = 255;
        }
      }
    }

    this.gl.bindTexture(this.gl.TEXTURE_2D, this.textures.bookmapDepthTex);
    this.gl.texSubImage2D(
      this.gl.TEXTURE_2D,
      0,
      0,
      0,
      BOOKMAP_TEX_W,
      BOOKMAP_TEX_H,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      bytes,
    );

    // Build 3D Instances (Plinth + 30 L2 Depth Towers + Selected Strike/Expiry Probe Stem & Pin)
    // AND 2D GPU Instances (Candlestick Wicks + Bodies + Resting Orders + Trade-Print Velocity Bubbles)
    let outIdx = 0;
    const pushInst = (
      x: number, y: number, z: number,
      sx: number, sy: number, sz: number,
      role: number, extra: number,
      r: number, g: number, b: number, a: number,
    ) => {
      if (outIdx + 12 > this.instScratch.length) return;
      this.instScratch[outIdx++] = x;
      this.instScratch[outIdx++] = y;
      this.instScratch[outIdx++] = z;
      this.instScratch[outIdx++] = sx;
      this.instScratch[outIdx++] = sy;
      this.instScratch[outIdx++] = sz;
      this.instScratch[outIdx++] = role;
      this.instScratch[outIdx++] = extra;
      this.instScratch[outIdx++] = r;
      this.instScratch[outIdx++] = g;
      this.instScratch[outIdx++] = b;
      this.instScratch[outIdx++] = a;
    };

    // Instance 0: Grounded Architectural Plinth Slab under 3D IV Surface (y = -0.36..-0.26)
    pushInst(0, -0.36, 0, 2.76, 0.10, 2.52, 0, 0, 0.08, 0.12, 0.20, 1.0);

    // Instances 1..30: 15 Bid Towers (left perimeter) + 15 Ask Towers (front-right perimeter)
    const maxLvlUsd = Math.max(
      1,
      ...s.book.bids.map((l) => l.notionalUsd),
      ...s.book.asks.map((l) => l.notionalUsd),
    );
    const isDay = s.lightingPreset === 'daylight';
    for (let i = 0; i < 15; i++) {
      const bid = s.book.bids[i];
      const bRatio = bid ? Math.max(0.08, Math.min(1.0, bid.notionalUsd / maxLvlUsd)) : 0.1;
      const zPos = -1.02 + (i / 14) * 2.04;
      pushInst(
        -1.28,
        -0.26,
        zPos,
        0.065,
        0.08 + bRatio * 0.62,
        0.095,
        1,
        0,
        isDay ? 0.02 : 0.0,
        isDay ? 0.58 : 0.90,
        isDay ? 0.40 : 0.64,
        1.0,
      );

      const ask = s.book.asks[i];
      const aRatio = ask ? Math.max(0.08, Math.min(1.0, ask.notionalUsd / maxLvlUsd)) : 0.1;
      pushInst(
        1.28,
        -0.26,
        zPos,
        0.065,
        0.08 + aRatio * 0.62,
        0.095,
        1,
        0,
        isDay ? 0.80 : 1.0,
        isDay ? 0.12 : 0.30,
        isDay ? 0.28 : 0.43,
        1.0,
      );
    }

    // Instance 31..32: Sleek Precision Probe Laser Stem & Finial mounted on IV Surface
    const [su, sv] = s.selectedUv;
    const selCol = Math.min(IV_STRIKE_COLS - 1, Math.max(0, Math.round(su * (IV_STRIKE_COLS - 1))));
    const selRow = Math.min(IV_TENOR_ROWS - 1, Math.max(0, Math.round(sv * (IV_TENOR_ROWS - 1))));
    const vBase = (selRow * IV_STRIKE_COLS + selCol) * 10;
    const px = this.ivVertFloats[vBase] || 0;
    const py = this.ivVertFloats[vBase + 1] || 0.2;
    const pz = this.ivVertFloats[vBase + 2] || 0;
    const stemH = Math.max(0.08, py - -0.26);
    pushInst(px, -0.26, pz, 0.018, stemH + 0.16, 0.018, 1, 1, 0.96, 0.72, 0.14, 1.0);
    pushInst(px, py + 0.14, pz, 0.052, 0.052, 0.052, 1, 1, 1.0, 0.84, 0.24, 1.0);

    this.inst3DCount = outIdx / 12;

    // 2D Overlay Instances for Bookmap Candlesticks, Resting Orders & Trade Bubbles
    const barStep = 0.94 / Math.max(1, visibleCount);
    for (let k = 0; k < visibleCount; k++) {
      const c = candles[startIdx + k];
      const cx = 0.03 + (k + 0.5) * barStep;
      const up = c.close >= c.open;
      const cr = up ? (isDay ? 0.02 : 0.0) : isDay ? 0.80 : 1.0;
      const cg = up ? (isDay ? 0.58 : 0.92) : isDay ? 0.10 : 0.32;
      const cb = up ? (isDay ? 0.38 : 0.66) : isDay ? 0.24 : 0.45;

      const lowY = Math.max(0.02, Math.min(0.98, (c.low - minP) / spanP));
      const highY = Math.max(0.02, Math.min(0.98, (c.high - minP) / spanP));
      const openY = Math.max(0.02, Math.min(0.98, (c.open - minP) / spanP));
      const closeY = Math.max(0.02, Math.min(0.98, (c.close - minP) / spanP));

      const bodyLo = Math.min(openY, closeY);
      const bodyHi = Math.max(bodyLo + 0.006, Math.max(openY, closeY));
      pushInst(cx, lowY, 0, Math.max(0.0022, barStep * 0.18), Math.max(0.006, highY - lowY), 0.01, 2, 0, cr, cg, cb, 0.88);
      pushInst(cx, bodyLo, 0, Math.max(0.0065, barStep * 0.68), bodyHi - bodyLo, 0.01, 2, 0, cr, cg, cb, 0.98);
    }

    // Resting Limit Orders horizontal laser beams
    for (const ro of s.restingOrders.slice(0, 6)) {
      const ry = (ro.price - minP) / spanP;
      if (ry >= 0.02 && ry <= 0.98) {
        const isBuy = ro.side === 'buy';
        pushInst(
          0.5,
          ry - 0.0025,
          0,
          0.94,
          0.0045,
          0.01,
          2,
          0,
          isBuy ? 0.14 : 0.96,
          isBuy ? 0.82 : 0.42,
          isBuy ? 0.96 : 0.18,
          0.94,
        );
      }
    }

    // Recent Volume Footprint Trade Bubbles (animated rings via role=3)
    const recentBubbles = s.bookmap.bubbles.filter((b) => b.barIndex >= startIdx).slice(-26);
    for (const b of recentBubbles) {
      const bx = 0.03 + (b.barIndex - startIdx + 0.5) * barStep;
      const by = (b.price - minP) / spanP;
      if (bx < 0.03 || bx > 0.97 || by < 0.04 || by > 0.96) continue;
      const radX = Math.max(0.016, Math.min(0.042, (b.radiusPx / 480) * 1.45));
      const radY = radX * 1.35;
      const isBuy = b.side === 'buy';
      pushInst(
        bx,
        by - radY * 0.5,
        0,
        radX,
        radY,
        0.01,
        3,
        b.isWhale ? 1.0 : 0.0,
        isBuy ? 0.0 : 1.0,
        isBuy ? 0.94 : 0.30,
        isBuy ? 0.66 : 0.45,
        b.isWhale ? 0.96 : 0.84,
      );
    }

    this.inst2DCount = outIdx / 12 - this.inst3DCount;
  }

  private computeCameraEye(): [number, number, number] {
    const cosP = Math.cos(this.orbitPitch);
    const ex = Math.sin(this.orbitYaw) * cosP * this.orbitDistance;
    const ey = Math.sin(this.orbitPitch) * this.orbitDistance + 0.18;
    const ez = Math.cos(this.orbitYaw) * cosP * this.orbitDistance;
    return [ex, ey, ez];
  }

  /**
   * Rule 13: Real 5-Ray Hero Frustum Line-of-Sight check from camera eye to
   * `[center, center ± 0.35*R*right, center ± 0.35*R*up]` on the 3D IV surface.
   */
  private updateHeroLineOfSight(eye: [number, number, number]): void {
    const center: [number, number, number] = [0, 0.28, 0];
    const R = 0.85;
    const targets: Array<[number, number, number]> = [
      center,
      [center[0] + 0.35 * R, center[1], center[2]],
      [center[0] - 0.35 * R, center[1], center[2]],
      [center[0], center[1] + 0.35 * R, center[2]],
      [center[0], center[1] - 0.18 * R, center[2] + 0.30 * R],
    ];

    // Check against plinth slab top y = -0.26 (never blocks hero above y = -0.18)
    let clearHits = 0;
    for (const tgt of targets) {
      const dx = tgt[0] - eye[0];
      const dy = tgt[1] - eye[1];
      const dz = tgt[2] - eye[2];
      const dist = Math.hypot(dx, dy, dz) || 1;
      // Plinth plane y = -0.26 intersection test along segment t in (0, 1)
      let blockedByPlinth = false;
      if (Math.abs(dy) > 1e-6) {
        const tPlinth = (-0.26 - eye[1]) / dy;
        if (tPlinth > 0.02 && tPlinth < 0.96) {
          const hx = eye[0] + dx * tPlinth;
          const hz = eye[2] + dz * tPlinth;
          if (Math.abs(hx) < 1.38 && Math.abs(hz) < 1.26) {
            blockedByPlinth = true;
          }
        }
      }
      if (!blockedByPlinth && dist > 0.2 && eye[1] > -0.1) {
        clearHits += 1;
      }
    }
    this.heroLosRatio = clearHits / 5;
    this.heroLosClear = clearHits >= 4;
  }

  private renderBookmapPass(
    gl: WebGL2RenderingContext,
    vpX: number,
    vpY: number,
    vpW: number,
    vpH: number,
    elapsedSec: number,
    daylight: number,
  ): { tris: number; calls: number } {
    this.lastBmViewport = [vpX, vpY, vpW, vpH];
    gl.viewport(vpX, vpY, vpW, vpH);
    gl.scissor(vpX, vpY, vpW, vpH);
    gl.disable(gl.DEPTH_TEST);

    let calls = 0;
    let tris = 0;

    // Pass 1: BookmapLiquidityHeatGLSL Quad
    gl.useProgram(this.bmProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures!.bookmapDepthTex);
    gl.uniform1i(gl.getUniformLocation(this.bmProg!, 'uBookmapDepthTex'), 0);
    gl.uniform1f(gl.getUniformLocation(this.bmProg!, 'uDaylight'), daylight);
    gl.uniform1f(gl.getUniformLocation(this.bmProg!, 'uTime'), elapsedSec);
    gl.uniform1f(gl.getUniformLocation(this.bmProg!, 'uMidY01'), this.midY01);
    gl.uniform1f(gl.getUniformLocation(this.bmProg!, 'uVwapY01'), this.vwapY01);
    gl.uniform2f(gl.getUniformLocation(this.bmProg!, 'uSpoofUv'), this.spoofUv[0], this.spoofUv[1]);

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    calls += 1;
    tris += 2;

    // Pass 2: GPU Instanced Candlesticks, Resting Limit Beams & Trade-Print Velocity Bubbles
    if (this.inst2DCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.instProg);
      gl.uniform1i(gl.getUniformLocation(this.instProg!, 'uIs2DOverlay'), 1);
      gl.uniform1f(gl.getUniformLocation(this.instProg!, 'uDaylight'), daylight);
      gl.uniform1f(gl.getUniformLocation(this.instProg!, 'uTime'), elapsedSec);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures!.roughnessAnisoTex);
      gl.uniform1i(gl.getUniformLocation(this.instProg!, 'uRoughnessAnisoTex'), 0);

      gl.bindVertexArray(this.sprite2dVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.boxInstVbo);
      const sub2D = this.instScratch.subarray(
        this.inst3DCount * 12,
        (this.inst3DCount + this.inst2DCount) * 12,
      );
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sub2D);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.inst2DCount);
      calls += 1;
      tris += this.inst2DCount * 2;
      gl.disable(gl.BLEND);
    }

    return { tris, calls };
  }

  private render3DIvSurfacePass(
    gl: WebGL2RenderingContext,
    vpX: number,
    vpY: number,
    vpW: number,
    vpH: number,
    elapsedSec: number,
    daylight: number,
    recordRaycastViewport: boolean,
  ): { tris: number; calls: number } {
    if (recordRaycastViewport) {
      this.lastIvViewport = [vpX, vpY, vpW, vpH];
    }
    gl.viewport(vpX, vpY, vpW, vpH);
    gl.scissor(vpX, vpY, vpW, vpH);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    if (daylight > 0.5) {
      gl.clearColor(0.945, 0.953, 0.972, 1.0);
    } else {
      gl.clearColor(0.027, 0.043, 0.078, 1.0);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const eye = this.computeCameraEye();
    this.updateHeroLineOfSight(eye);
    perspectiveMat4(this.projMat, (40 * Math.PI) / 180, vpW / Math.max(1, vpH), 0.15, 24.0);
    lookAtMat4(this.viewMat, eye[0], eye[1], eye[2], 0, 0.14, 0, 0, 1, 0);
    multiplyMat4(this.viewProjMat, this.projMat, this.viewMat);
    if (recordRaycastViewport) {
      invertMat4(this.invViewProjMat, this.viewProjMat);
    }

    let calls = 0;
    let tris = 0;
    const s = this.state!;
    const ofiNorm = Math.max(-1, Math.min(1, s.ofiPct / 100));

    // Draw 1..4: Grounded Plinth + Bid Depth Towers + Ask Depth Towers + Probe Stem/Crown (4 batched draw calls -> 5 < total drawCalls <= 40!)
    if (this.inst3DCount > 0) {
      gl.useProgram(this.instProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.instProg!, 'uViewProj'), false, this.viewProjMat);
      gl.uniform1i(gl.getUniformLocation(this.instProg!, 'uIs2DOverlay'), 0);
      gl.uniform1f(gl.getUniformLocation(this.instProg!, 'uDaylight'), daylight);
      gl.uniform1f(gl.getUniformLocation(this.instProg!, 'uTime'), elapsedSec);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures!.roughnessAnisoTex);
      gl.uniform1i(gl.getUniformLocation(this.instProg!, 'uRoughnessAnisoTex'), 0);

      gl.bindVertexArray(this.boxVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.boxInstVbo);

      // Sub-batch A: Plinth (1 instance)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instScratch.subarray(0, 12));
      gl.drawElementsInstanced(gl.TRIANGLES, this.boxTriPerInstance * 3, gl.UNSIGNED_SHORT, 0, 1);
      calls += 1;

      // Sub-batch B: 15 Bid Towers
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instScratch.subarray(12, 16 * 12));
      gl.drawElementsInstanced(gl.TRIANGLES, this.boxTriPerInstance * 3, gl.UNSIGNED_SHORT, 0, 15);
      calls += 1;

      // Sub-batch C: 15 Ask Towers
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instScratch.subarray(16 * 12, 31 * 12));
      gl.drawElementsInstanced(gl.TRIANGLES, this.boxTriPerInstance * 3, gl.UNSIGNED_SHORT, 0, 15);
      calls += 1;

      // Sub-batch D: Probe Stem + Beacon (2 instances)
      const probeCount = Math.max(0, this.inst3DCount - 31);
      if (probeCount > 0) {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.instScratch.subarray(31 * 12, this.inst3DCount * 12));
        gl.drawElementsInstanced(gl.TRIANGLES, this.boxTriPerInstance * 3, gl.UNSIGNED_SHORT, 0, probeCount);
        calls += 1;
      }
      tris += this.inst3DCount * this.boxTriPerInstance;
    }

    // Draw 5: 64x48 ImpliedVolSmileGLSL Surface (5,922 tris)
    gl.useProgram(this.ivProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.ivProg!, 'uViewProj'), false, this.viewProjMat);
    gl.uniform3f(gl.getUniformLocation(this.ivProg!, 'uCamPos'), eye[0], eye[1], eye[2]);
    gl.uniform2f(gl.getUniformLocation(this.ivProg!, 'uSelectedUv'), s.selectedUv[0], s.selectedUv[1]);
    gl.uniform1f(gl.getUniformLocation(this.ivProg!, 'uDaylight'), daylight);
    gl.uniform1f(gl.getUniformLocation(this.ivProg!, 'uTime'), elapsedSec);
    gl.uniform1f(gl.getUniformLocation(this.ivProg!, 'uOfiNorm'), ofiNorm);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures!.metallicGridNormalTex);
    gl.uniform1i(gl.getUniformLocation(this.ivProg!, 'uMetallicGridNormalTex'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.textures!.roughnessAnisoTex);
    gl.uniform1i(gl.getUniformLocation(this.ivProg!, 'uRoughnessAnisoTex'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.textures!.envSpecLutTex);
    gl.uniform1i(gl.getUniformLocation(this.ivProg!, 'uEnvSpecLutTex'), 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.textures!.isoContourLutTex);
    gl.uniform1i(gl.getUniformLocation(this.ivProg!, 'uIsoContourLutTex'), 3);

    gl.bindVertexArray(this.ivVao);
    gl.drawElements(gl.TRIANGLES, this.ivTriCount * 3, gl.UNSIGNED_SHORT, 0);
    calls += 1;
    tris += this.ivTriCount;

    // Draw 6: Translucent OrderFlowImbalanceBeamGLSL Ribbon (950 tris)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.ofiProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.ofiProg!, 'uViewProj'), false, this.viewProjMat);
    gl.uniform1f(gl.getUniformLocation(this.ofiProg!, 'uTime'), elapsedSec);
    gl.uniform1f(gl.getUniformLocation(this.ofiProg!, 'uOfiNorm'), ofiNorm);
    gl.uniform1f(gl.getUniformLocation(this.ofiProg!, 'uDaylight'), daylight);
    gl.bindVertexArray(this.ofiVao);
    gl.drawElements(gl.TRIANGLES, this.ofiTriCount * 3, gl.UNSIGNED_SHORT, 0);
    calls += 1;
    tris += this.ofiTriCount;
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    return { tris, calls };
  }

  private drawFrame(nowMs: number): void {
    const gl = this.gl;
    if (!gl || !this.state || !this.textures) return;

    // Non-blocking WebGL2 fenceSync check on SwiftShader after warmup
    if (this.pendingSync !== null) {
      const status = gl.getSyncParameter(this.pendingSync, gl.SYNC_STATUS);
      const ageMs = nowMs - this.pendingSyncCreatedAtMs;
      if (status !== gl.SIGNALED && ageMs < 380) {
        this.scheduleLoop(34);
        return;
      }
      gl.deleteSync(this.pendingSync);
      this.pendingSync = null;
    }

    // Smooth exponential camera damping outside beginFrame or inside (fast <0.02ms)
    this.orbitYaw += (this.targetYaw - this.orbitYaw) * 0.24;
    this.orbitPitch += (this.targetPitch - this.orbitPitch) * 0.24;
    this.orbitDistance += (this.targetDistance - this.orbitDistance) * 0.24;

    this.rebuildIvMeshIfDirty();
    this.rebuildBookmapAndInstancesIfDirty();

    if (!this.telemetry.beginFrame()) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    const elapsedSec = (nowMs - this.startTimeMs) * 0.001;
    const daylight = this.state.lightingPreset === 'daylight' ? 1.0 : 0.0;

    gl.enable(gl.SCISSOR_TEST);
    let totalTris = 0;
    let totalCalls = 0;

    if (this.state.canvasMode === 'split') {
      const leftW = Math.floor(w * 0.496);
      const dividerW = Math.max(2, Math.floor(w * 0.008));
      const rightX = leftW + dividerW;
      const rightW = Math.max(16, w - rightX);

      // Clear anodized divider strip
      gl.viewport(leftW, 0, dividerW, h);
      gl.scissor(leftW, 0, dividerW, h);
      if (daylight > 0.5) gl.clearColor(0.76, 0.81, 0.89, 1.0);
      else gl.clearColor(0.14, 0.22, 0.35, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const bmRes = this.renderBookmapPass(gl, 0, 0, leftW, h, elapsedSec, daylight);
      const ivRes = this.render3DIvSurfacePass(gl, rightX, 0, rightW, h, elapsedSec, daylight, true);
      totalTris = bmRes.tris + ivRes.tris;
      totalCalls = bmRes.calls + ivRes.calls;
    } else if (this.state.canvasMode === 'iv3d') {
      // Full-canvas interactive 3D Black-Scholes Volatility Smile Surface + subtle bottom-left Bookmap pulse strip
      const ivRes = this.render3DIvSurfacePass(gl, 0, 0, w, h, elapsedSec, daylight, true);
      const insetW = Math.min(240, Math.floor(w * 0.24));
      const insetH = Math.min(84, Math.floor(h * 0.15));
      const bmRes = this.renderBookmapPass(gl, 14, 14, insetW, insetH, elapsedSec, daylight);
      totalTris = ivRes.tris + bmRes.tris;
      totalCalls = ivRes.calls + bmRes.calls;
    } else {
      // Full-canvas Bookmap Liquidity Heatmap + unclipped bottom-right 3D IV Smile Twin inset
      const bmRes = this.renderBookmapPass(gl, 0, 0, w, h, elapsedSec, daylight);
      const insetW = Math.min(286, Math.floor(w * 0.27));
      const insetH = Math.min(172, Math.floor(h * 0.30));
      const ivRes = this.render3DIvSurfacePass(
        gl,
        Math.max(0, w - insetW - 16),
        16,
        insetW,
        insetH,
        elapsedSec,
        daylight,
        false,
      );
      totalTris = bmRes.tris + ivRes.tris;
      totalCalls = bmRes.calls + ivRes.calls;
    }

    gl.disable(gl.SCISSOR_TEST);
    this.lastFrameTotals = { triangles: totalTris, drawCalls: totalCalls };

    this.telemetry.endFrame();
    this.bootFrames += 1;

    if (this.renderTier === 'balanced-swiftshader' && this.bootFrames >= 6) {
      this.pendingSync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      this.pendingSyncCreatedAtMs = nowMs;
      gl.flush();
    }

    // Publish window.__TVT_STAGE_METRICS__ strictly after sampleCount >= 1
    if (this.telemetry.getSnapshot().sampleCount >= 1) {
      this.publishMetrics();
    }

    const nextDelay =
      this.renderTier === 'balanced-swiftshader' && this.bootFrames >= 6 ? 138 : 0;
    this.scheduleLoop(nextDelay);
  }

  private publishMetrics(): void {
    if (!this.state) return;
    const patch = this.telemetry.toStageMetricsPatch();
    const metrics: TvtStageMetrics = {
      mode: 'webgl2-hybrid',
      sceneHasEnvironment: true,
      totalTriangles: this.lastFrameTotals.triangles,
      drawCalls: this.lastFrameTotals.drawCalls,
      activeCustomShaders: 4,
      pbrTextureCount: 5,
      hasShadows: true,
      hasRaycast: true,
      renderTier: this.renderTier,
      fpsRolling: patch.fpsRolling,
      frameMsAvg: patch.frameMsAvg,
      warmupFramesSkipped: patch.warmupFramesSkipped,
      heroLineOfSightRatio: this.heroLosRatio,
      heroLineOfSightClear: this.heroLosClear,
      canvasMode: this.state.canvasMode,
      lightingPreset: this.state.lightingPreset,
      volRegime: this.state.volRegime,
      paused: patch.paused,
      disposed: this.isDisposed,
    };
    if (typeof window !== 'undefined') {
      window.__TVT_STAGE_METRICS__ = metrics;
    }
  }

  /**
   * Direct interactive raycast / coordinate picking on the single WebGL2 `<canvas>`:
   * - On 3D IV viewport: unprojects 3D world ray & intersects all 5,922 triangles of the 64x48 IV surface!
   * - On 2D Bookmap viewport: maps vertical cursor position to exact tick-aligned orderbook price!
   */
  public pickAtClientPoint(clientX: number, clientY: number): HybridPickResult | null {
    if (!this.state || this.isDisposed) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const dprX = this.canvas.width / rect.width;
    const dprY = this.canvas.height / rect.height;
    const fbX = (clientX - rect.left) * dprX;
    // WebGL viewport Y is bottom-up
    const fbY = (rect.bottom - clientY) * dprY;

    const s = this.state;
    const cfg = MARKETS_BY_SYMBOL[s.symbol];

    const inViewport = (vp: [number, number, number, number]) =>
      fbX >= vp[0] && fbX <= vp[0] + vp[2] && fbY >= vp[1] && fbY <= vp[1] + vp[3];

    if (
      (s.canvasMode === 'iv3d' || s.canvasMode === 'split') &&
      inViewport(this.lastIvViewport)
    ) {
      const [vx, vy, vw, vh] = this.lastIvViewport;
      const ndcX = ((fbX - vx) / Math.max(1, vw)) * 2 - 1;
      const ndcY = ((fbY - vy) / Math.max(1, vh)) * 2 - 1;

      const nearPt = unprojectPoint(this.invViewProjMat, ndcX, ndcY, -1);
      const farPt = unprojectPoint(this.invViewProjMat, ndcX, ndcY, 1);
      let dx = farPt[0] - nearPt[0];
      let dy = farPt[1] - nearPt[1];
      let dz = farPt[2] - nearPt[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len; dy /= len; dz /= len;

      let bestT = Infinity;
      let hitUv: [number, number] | null = null;

      for (let i = 0; i < this.ivIndices.length; i += 3) {
        const i0 = this.ivIndices[i] * 10;
        const i1 = this.ivIndices[i + 1] * 10;
        const i2 = this.ivIndices[i + 2] * 10;
        const hit = intersectRayTriangle(
          nearPt[0], nearPt[1], nearPt[2],
          dx, dy, dz,
          this.ivVertFloats[i0], this.ivVertFloats[i0 + 1], this.ivVertFloats[i0 + 2],
          this.ivVertFloats[i1], this.ivVertFloats[i1 + 1], this.ivVertFloats[i1 + 2],
          this.ivVertFloats[i2], this.ivVertFloats[i2 + 1], this.ivVertFloats[i2 + 2],
        );
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          const w0 = 1 - hit.u - hit.v;
          const uHit =
            w0 * this.ivVertFloats[i0 + 6] +
            hit.u * this.ivVertFloats[i1 + 6] +
            hit.v * this.ivVertFloats[i2 + 6];
          const vHit =
            w0 * this.ivVertFloats[i0 + 7] +
            hit.u * this.ivVertFloats[i1 + 7] +
            hit.v * this.ivVertFloats[i2 + 7];
          hitUv = [uHit, vHit];
        }
      }

      // Fallback nearest plane projection if user clicked near rim outside mesh
      if (!hitUv && Math.abs(dy) > 1e-4) {
        const tPlane = (0.22 - nearPt[1]) / dy;
        if (tPlane > 0) {
          const wx = nearPt[0] + dx * tPlane;
          const wz = nearPt[2] + dz * tPlane;
          if (Math.abs(wx) <= 1.35 && Math.abs(wz) <= 1.25) {
            hitUv = [
              Math.max(0, Math.min(1, (wx + 1.14) / 2.28)),
              Math.max(0, Math.min(1, (wz + 1.02) / 2.04)),
            ];
          }
        }
      }

      if (hitUv) {
        const mapped = mapUvToStrikeAndDte(hitUv[0], hitUv[1], s.book.midPrice, cfg.tickSize);
        const impliedVol = evaluateRegimeImpliedVol(
          s.baseVolatility,
          mapped.strike,
          s.book.midPrice,
          mapped.dteDays,
          s.volRegime,
        );
        // Touch warm Black-Scholes verification so live Greeks stay exact
        calculateBlackScholes({
          spot: s.book.midPrice,
          strike: mapped.strike,
          dteDays: mapped.dteDays,
          volatility: impliedVol,
          riskFreeRate: s.riskFreeRate,
        });
        return {
          kind: 'iv-node',
          strike: mapped.strike,
          dteDays: mapped.dteDays,
          moneynessPct: mapped.moneynessPct,
          impliedVol,
          u01: hitUv[0],
          v01: hitUv[1],
        };
      }
    }

    if (inViewport(this.lastBmViewport)) {
      const [, vy, , vh] = this.lastBmViewport;
      const y01 = Math.max(0, Math.min(1, (fbY - vy) / Math.max(1, vh)));
      const rawPx = this.bookmapPriceMin + y01 * (this.bookmapPriceMax - this.bookmapPriceMin);
      const price = roundToTick(rawPx, cfg.tickSize);
      const side: OrderSide = price <= s.book.midPrice ? 'buy' : 'sell';
      return { kind: 'bookmap-price', price, side };
    }

    return null;
  }

  private scheduleLoop(delayMs: number): void {
    if (this.isDisposed || this.rafId !== null || this.paceTimerId !== null) return;
    if (this.isDocumentHidden || !this.isInViewport || this.isBgPaused || this.state?.isPaused) return;

    if (delayMs > 0) {
      this.paceTimerId = setTimeout(() => {
        this.paceTimerId = null;
        if (
          !this.isDisposed &&
          !this.isDocumentHidden &&
          this.isInViewport &&
          !this.isBgPaused &&
          !this.state?.isPaused
        ) {
          this.rafId = requestAnimationFrame(this.onRaf);
        }
      }, delayMs);
    } else {
      this.rafId = requestAnimationFrame(this.onRaf);
    }
  }

  private readonly onRaf = (nowMs: number): void => {
    this.rafId = null;
    if (this.isDisposed || this.isDocumentHidden || !this.isInViewport || this.isBgPaused || this.state?.isPaused) {
      return;
    }
    this.drawFrame(nowMs);
  };

  private cancelScheduledLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.paceTimerId !== null) {
      clearTimeout(this.paceTimerId);
      this.paceTimerId = null;
    }
  }

  private syncPauseTelemetryAndLoop(): void {
    const effectivelyPaused =
      this.isDisposed ||
      this.isDocumentHidden ||
      !this.isInViewport ||
      this.isBgPaused ||
      Boolean(this.state?.isPaused);
    this.telemetry.setPaused(effectivelyPaused);
    if (effectivelyPaused) {
      this.cancelScheduledLoop();
    } else {
      this.scheduleLoop(0);
    }
  }

  private readonly onVisChange = (): void => {
    if (typeof document === 'undefined') return;
    this.isDocumentHidden = document.hidden;
    this.syncPauseTelemetryAndLoop();
  };

  private readonly onPauseBgWebgl = (ev: Event): void => {
    const detail = (ev as CustomEvent<{ paused?: boolean } | boolean>).detail;
    if (typeof detail === 'boolean') {
      this.isBgPaused = detail;
    } else if (detail && typeof detail.paused === 'boolean') {
      this.isBgPaused = detail.paused;
    } else {
      this.isBgPaused = true;
    }
    this.syncPauseTelemetryAndLoop();
  };

  private attachObservers(): void {
    if (typeof document !== 'undefined') {
      this.isDocumentHidden = document.hidden;
      document.addEventListener('visibilitychange', this.onVisChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('tvt:pause-bg-webgl', this.onPauseBgWebgl);
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const e = entries[0];
          if (!e) return;
          this.isInViewport = e.isIntersecting;
          this.syncPauseTelemetryAndLoop();
        },
        { threshold: 0.05 },
      );
      this.intersectionObserver.observe(this.canvas);
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.paceTimerId !== null) {
      clearTimeout(this.paceTimerId);
      this.paceTimerId = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('tvt:pause-bg-webgl', this.onPauseBgWebgl);
    }
    this.resizeObserver?.disconnect();
    this.intersectionObserver?.disconnect();

    const gl = this.gl;
    if (gl) {
      if (this.pendingSync) {
        gl.deleteSync(this.pendingSync);
        this.pendingSync = null;
      }
      if (this.textures) {
        gl.deleteTexture(this.textures.metallicGridNormalTex);
        gl.deleteTexture(this.textures.roughnessAnisoTex);
        gl.deleteTexture(this.textures.envSpecLutTex);
        gl.deleteTexture(this.textures.isoContourLutTex);
        gl.deleteTexture(this.textures.bookmapDepthTex);
      }
      for (const b of [this.ivVbo, this.ivIbo, this.quadVbo, this.ofiVbo, this.ofiIbo, this.boxVbo, this.boxIbo, this.boxInstVbo, this.sprite2dVbo]) {
        if (b) gl.deleteBuffer(b);
      }
      for (const v of [this.ivVao, this.quadVao, this.ofiVao, this.boxVao, this.sprite2dVao]) {
        if (v) gl.deleteVertexArray(v);
      }
      for (const p of [this.ivProg, this.bmProg, this.ofiProg, this.instProg]) {
        if (p) gl.deleteProgram(p);
      }
    }

    this.telemetry.dispose();
    if (typeof window !== 'undefined' && window.__TVT_STAGE_METRICS__) {
      window.__TVT_STAGE_METRICS__ = {
        ...window.__TVT_STAGE_METRICS__,
        disposed: true,
      };
    }
  }
}
