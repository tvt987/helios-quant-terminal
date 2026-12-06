import {
  WHALE_TRAIL_LENGTH,
  type HedgeDroneActor,
  type QuantDirectorSnapshot,
  type ShockwaveTone,
  type WhaleShuttleActor,
} from '../engines/quantActivityDirector';
import type { HybridCanvasMode, LightingPreset } from './heliosWebgl2HybridEngine';
import type { Locale } from '../types/quant';

export interface QuantLivingRenderParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  snapshot: Readonly<QuantDirectorSnapshot>;
  lightingPreset: LightingPreset;
  canvasMode: HybridCanvasMode;
  locale: Locale;
}

interface TonePalette {
  stroke: string;
  glow: string;
  soft: string;
  text: string;
}

const DARK_TONES: Record<ShockwaveTone, TonePalette> = {
  cyan: {
    stroke: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.34)',
    soft: 'rgba(56, 189, 248, 0.14)',
    text: '#bae6fd',
  },
  gold: {
    stroke: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.42)',
    soft: 'rgba(251, 191, 36, 0.16)',
    text: '#fef3c7',
  },
  amber: {
    stroke: '#f59e0b',
    glow: 'rgba(245, 158, 11, 0.38)',
    soft: 'rgba(255, 77, 109, 0.16)',
    text: '#fde68a',
  },
  emerald: {
    stroke: '#00e5a3',
    glow: 'rgba(0, 229, 163, 0.36)',
    soft: 'rgba(0, 229, 163, 0.15)',
    text: '#a7f3d0',
  },
};

const LIGHT_TONES: Record<ShockwaveTone, TonePalette> = {
  cyan: {
    stroke: '#0284c7',
    glow: 'rgba(2, 132, 199, 0.28)',
    soft: 'rgba(2, 132, 199, 0.12)',
    text: '#0c4a6e',
  },
  gold: {
    stroke: '#d97706',
    glow: 'rgba(217, 119, 6, 0.34)',
    soft: 'rgba(217, 119, 6, 0.15)',
    text: '#78350f',
  },
  amber: {
    stroke: '#be123c',
    glow: 'rgba(190, 18, 60, 0.30)',
    soft: 'rgba(190, 18, 60, 0.14)',
    text: '#881337',
  },
  emerald: {
    stroke: '#047857',
    glow: 'rgba(4, 120, 87, 0.30)',
    soft: 'rgba(4, 120, 87, 0.14)',
    text: '#064e3b',
  },
};

function getTonePalette(tone: ShockwaveTone, isDaylight: boolean): TonePalette {
  return isDaylight ? LIGHT_TONES[tone] : DARK_TONES[tone];
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function insideExclusionBox(
  px: number,
  py: number,
  exW: number,
  exH: number,
): boolean {
  return px < exW && py < exH;
}

const RETICLE_SCRATCH = new Float32Array(2);
const BAR_VALS_SCRATCH = new Float32Array(4);
const RETICLE_PILL_RECT = new Float32Array(4); // [x, y, w, h] for anti-overlap label guard

function computeReticleCoordinates(
  reticleX01: number,
  reticleY01: number,
  width: number,
  height: number,
  canvasMode: HybridCanvasMode,
): void {
  if (canvasMode === 'iv3d') {
    // Full-canvas 3D IV surface centered across stage
    const normalizedRight = (reticleX01 - 0.56) / 0.34;
    RETICLE_SCRATCH[0] = width * (0.34 + normalizedRight * 0.42);
    RETICLE_SCRATCH[1] = height * reticleY01;
    return;
  }
  if (canvasMode === 'bookmap') {
    // Focus reticle over live Bookmap right-side tape zone
    RETICLE_SCRATCH[0] = width * (0.46 + (reticleX01 - 0.56) * 0.8);
    RETICLE_SCRATCH[1] = height * reticleY01;
    return;
  }
  RETICLE_SCRATCH[0] = width * reticleX01;
  RETICLE_SCRATCH[1] = height * reticleY01;
}

function drawSweepBeamAndReticle(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: Readonly<QuantDirectorSnapshot>,
  isDaylight: boolean,
  canvasMode: HybridCanvasMode,
  locale: Locale,
  exW: number,
  exH: number,
): void {
  const beam = snapshot.sweepBeam;
  const pal = getTonePalette(beam.tone, isDaylight);
  const bx = beam.x01 * width;
  const bw = Math.max(26, beam.beamWidth01 * width);

  // 1. Translucent vertical risk-parity sweep curtain
  const grad = ctx.createLinearGradient(
    bx - bw * beam.sweepDir,
    0,
    bx + bw * 0.25 * beam.sweepDir,
    0,
  );
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.75, pal.soft);
  grad.addColorStop(1, pal.glow);

  ctx.save();
  // Clip out the top-left Strategist vignette so the sweep curtain flows cleanly behind it
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.rect(exW - 8, 0, -(exW - 8), exH - 8);
  ctx.clip('evenodd');

  ctx.fillStyle = grad;
  ctx.fillRect(bx - bw, 0, bw * 2, height);

  // Leading laser scanline
  ctx.strokeStyle = pal.stroke;
  ctx.globalAlpha = isDaylight ? 0.52 : 0.72;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(bx, 10);
  ctx.lineTo(bx, height - 10);
  ctx.stroke();

  // Horizontal micro-ticks along leading scanline
  ctx.globalAlpha = isDaylight ? 0.32 : 0.45;
  for (let i = 1; i <= 7; i++) {
    const ty = (height * i) / 8;
    ctx.beginPath();
    ctx.moveTo(bx - 5, ty);
    ctx.lineTo(bx + 5, ty);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Precision Volatility Surface Scanning Reticle
  computeReticleCoordinates(
    beam.reticleX01,
    beam.reticleY01,
    width,
    height,
    canvasMode,
  );
  const rx = RETICLE_SCRATCH[0];
  const ry = RETICLE_SCRATCH[1];
  const pulse = 0.5 + 0.5 * Math.sin(beam.scanPulse);
  const outerR = 24 + pulse * 5;
  const innerR = 11 + pulse * 1.5;

  ctx.save();
  ctx.translate(rx, ry);

  // Outer rotating calibration ring
  ctx.strokeStyle = pal.stroke;
  ctx.globalAlpha = isDaylight ? 0.65 : 0.82;
  ctx.lineWidth = 1.35;
  ctx.setLineDash([7, 5]);
  ctx.save();
  ctx.rotate(snapshot.totalTimeSec * 0.65);
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.setLineDash([]);

  // Crisp inner lock ring & quadrant brackets (subtle dark halo in obsidian for razor contrast over bright 3D IV)
  if (!isDaylight) {
    ctx.strokeStyle = 'rgba(4, 10, 20, 0.58)';
    ctx.lineWidth = 3.2;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 1.65;
  ctx.globalAlpha = isDaylight ? 0.84 : 0.96;
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.stroke();

  const bOff = outerR + 5;
  const bLen = 6;
  ctx.beginPath();
  // Top-left bracket
  ctx.moveTo(-bOff, -bOff + bLen);
  ctx.lineTo(-bOff, -bOff);
  ctx.lineTo(-bOff + bLen, -bOff);
  // Top-right bracket
  ctx.moveTo(bOff - bLen, -bOff);
  ctx.lineTo(bOff, -bOff);
  ctx.lineTo(bOff, -bOff + bLen);
  // Bottom-left bracket
  ctx.moveTo(-bOff, bOff - bLen);
  ctx.lineTo(-bOff, bOff);
  ctx.lineTo(-bOff + bLen, bOff);
  // Bottom-right bracket
  ctx.moveTo(bOff - bLen, bOff);
  ctx.lineTo(bOff, bOff);
  ctx.lineTo(bOff, bOff - bLen);
  ctx.stroke();

  // Center dot
  ctx.fillStyle = pal.stroke;
  ctx.beginPath();
  ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Reticle floating telemetry callout tag (clamped inside canvas bounds)
  const st = snapshot.strategist;
  let tagText = '';
  if (snapshot.phaseId === 'gamma-squeeze') {
    tagText = locale === 'vi'
      ? `Γ ĐỈNH ${st.gammaImpulse.toFixed(2)} · CALL SWEEP`
      : `Γ PEAK ${st.gammaImpulse.toFixed(2)} · CALL SWEEP`;
  } else if (snapshot.phaseId === 'vol-shock') {
    tagText = locale === 'vi'
      ? `KHIÊN VEGA ${Math.round(st.vegaShield * 100)}%`
      : `VEGA SHIELD ${Math.round(st.vegaShield * 100)}%`;
  } else if (snapshot.phaseId === 'alpha-locked') {
    tagText = locale === 'vi'
      ? `SHARPE ${st.sharpeRatio.toFixed(2)} · ĐÃ KHÓA`
      : `SHARPE ${st.sharpeRatio.toFixed(2)} · LOCKED`;
  } else {
    const sign = st.netDelta >= 0 ? '+' : '';
    tagText = `Δ LOCK ${sign}${st.netDelta.toFixed(2)}`;
  }

  ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
  const textW = ctx.measureText(tagText).width;
  const pillW = textW + 14;
  const pillH = 18;
  let pillX = -pillW * 0.5;
  let pillY = -outerR - 26;
  if (rx + pillX < 10) pillX = 10 - rx;
  if (rx + pillX + pillW > width - 10) pillX = width - 10 - pillW - rx;
  if (ry + pillY < 10) pillY = outerR + 10;

  // Store absolute screen bounds of reticle pill so shuttle tags never graze it
  RETICLE_PILL_RECT[0] = rx + pillX;
  RETICLE_PILL_RECT[1] = ry + pillY;
  RETICLE_PILL_RECT[2] = pillW;
  RETICLE_PILL_RECT[3] = pillH;

  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 4);
  ctx.fillStyle = isDaylight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(7, 13, 24, 0.92)';
  ctx.fill();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.fillStyle = pal.text;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(tagText, pillX + 7, pillY + pillH * 0.5 + 0.5);

  ctx.restore();
}

function drawShockwaves(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: Readonly<QuantDirectorSnapshot>,
  isDaylight: boolean,
): void {
  const minDim = Math.min(width, height);
  for (let i = 0; i < snapshot.shockwaves.length; i++) {
    const sw = snapshot.shockwaves[i];
    if (!sw.active || sw.alpha <= 0.01) continue;
    const pal = getTonePalette(sw.tone, isDaylight);
    const px = sw.x * width;
    const py = sw.y * height;
    const rad = sw.radius * minDim;

    ctx.save();
    ctx.strokeStyle = pal.stroke;
    ctx.globalAlpha = sw.alpha * (isDaylight ? 0.65 : 0.82);
    ctx.lineWidth = sw.lineWidth;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.stroke();

    // Inner echo harmonic ring
    if (rad > 12) {
      ctx.globalAlpha = sw.alpha * (isDaylight ? 0.28 : 0.38);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, py, rad * 0.68, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawWhaleShuttle(
  ctx: CanvasRenderingContext2D,
  w: WhaleShuttleActor,
  width: number,
  height: number,
  phaseId: QuantDirectorSnapshot['phaseId'],
  isDaylight: boolean,
  exW: number,
  exH: number,
): void {
  const px = w.x * width;
  const py = w.y * height;
  const inVig = insideExclusionBox(px, py, exW + 14, exH + 14);
  const baseAlpha = (inVig ? 0.16 : 1.0) * w.intensity;
  if (baseAlpha < 0.08) return;

  const tone: ShockwaveTone =
    phaseId === 'gamma-squeeze'
      ? 'gold'
      : phaseId === 'vol-shock'
        ? w.kind === 'put-hedge'
          ? 'amber'
          : 'cyan'
        : phaseId === 'alpha-locked'
          ? 'emerald'
          : w.kind === 'call-sweep'
            ? 'emerald'
            : 'cyan';
  const pal = getTonePalette(tone, isDaylight);

  ctx.save();
  // 1. Luminous parabolic wake trail from ring buffer
  if (w.trailCount > 1) {
    for (let k = 0; k < w.trailCount - 1; k++) {
      const idx0 = (w.trailHead - k + WHALE_TRAIL_LENGTH) % WHALE_TRAIL_LENGTH;
      const idx1 = (w.trailHead - k - 1 + WHALE_TRAIL_LENGTH) % WHALE_TRAIL_LENGTH;
      const x0 = w.trailX[idx0] * width;
      const y0 = w.trailY[idx0] * height;
      const x1 = w.trailX[idx1] * width;
      const y1 = w.trailY[idx1] * height;
      // Guard against wrap-around line jumps
      if (Math.hypot(x1 - x0, y1 - y0) > width * 0.25) break;
      const fade = 1 - k / w.trailCount;
      ctx.strokeStyle = pal.stroke;
      ctx.globalAlpha = baseAlpha * fade * 0.58;
      ctx.lineWidth = (2.8 * w.scale) * fade + 0.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  }

  // 2. Aerodynamic Institutional Whale Shuttle Craft
  ctx.translate(px, py);
  ctx.rotate(w.heading);
  const s = 10.5 * w.scale;

  // Soft engine thruster halo
  const thrusterPulse = 0.72 + 0.28 * Math.sin(w.glowPhase);
  ctx.fillStyle = pal.glow;
  ctx.globalAlpha = baseAlpha * 0.75 * thrusterPulse;
  ctx.beginPath();
  ctx.ellipse(-s * 0.78, 0, s * 0.85, s * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sculpted chevron shuttle hull
  ctx.globalAlpha = baseAlpha * 0.96;
  ctx.fillStyle = isDaylight ? '#ffffff' : '#0b1526';
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(s * 1.25, 0);
  ctx.lineTo(-s * 0.45, -s * 0.58);
  ctx.lineTo(-s * 0.88, -s * 0.22);
  ctx.lineTo(-s * 0.52, 0);
  ctx.lineTo(-s * 0.88, s * 0.22);
  ctx.lineTo(-s * 0.45, s * 0.58);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Illuminated canopy / payload core
  ctx.fillStyle = pal.stroke;
  ctx.beginPath();
  ctx.moveTo(s * 0.78, 0);
  ctx.lineTo(0, -s * 0.22);
  ctx.lineTo(-s * 0.25, 0);
  ctx.lineTo(0, s * 0.22);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // 3. Compact Institutional Notional Callout Badge (phase-coherent label + anti-overlap guard vs reticle pill)
  if (!inVig && w.intensity >= 0.65 && px > 45 && px < width - 78 && py > 28 && py < height - 22) {
    const displayLabel =
      phaseId === 'gamma-squeeze' && w.kind === 'put-hedge'
        ? '$24M CALL'
        : phaseId === 'vol-shock' && w.kind === 'call-sweep'
          ? `$${w.notionalM}M HEDGE`
          : phaseId === 'alpha-locked'
            ? `$${w.notionalM}M FILL`
            : w.label;

    ctx.save();
    ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
    const tw = ctx.measureText(displayLabel).width;
    const bw = tw + 10;
    const bh = 14;
    const bx = px - bw * 0.5;
    let by = py - 21;

    // Anti-overlap check against reticle pill (flip below shuttle if grazing, or skip if still overlapping)
    const rPad = 8;
    const overlapsRect = (lx: number, ly: number) =>
      lx < RETICLE_PILL_RECT[0] + RETICLE_PILL_RECT[2] + rPad &&
      lx + bw > RETICLE_PILL_RECT[0] - rPad &&
      ly < RETICLE_PILL_RECT[1] + RETICLE_PILL_RECT[3] + rPad &&
      ly + bh > RETICLE_PILL_RECT[1] - rPad;

    let canDraw = true;
    if (overlapsRect(bx, by)) {
      by = py + 11;
      if (by + bh > height - 10 || overlapsRect(bx, by)) {
        canDraw = false;
      }
    }

    if (canDraw) {
      ctx.globalAlpha = Math.min(0.92, baseAlpha);
      drawRoundedRectPath(ctx, bx, by, bw, bh, 3);
      ctx.fillStyle = isDaylight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(8, 15, 28, 0.88)';
      ctx.fill();
      ctx.strokeStyle = pal.stroke;
      ctx.lineWidth = 0.95;
      ctx.stroke();
      ctx.fillStyle = pal.text;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(displayLabel, bx + 5, by + bh * 0.5 + 0.5);
    }
    ctx.restore();
  }
}

function drawHedgeDrone(
  ctx: CanvasRenderingContext2D,
  d: HedgeDroneActor,
  width: number,
  height: number,
  phaseId: QuantDirectorSnapshot['phaseId'],
  isDaylight: boolean,
  exW: number,
  exH: number,
): void {
  const px = d.x * width;
  const py = d.y * height;
  const tx = d.tetherX * width;
  const ty = d.tetherY * height;
  const inVig = insideExclusionBox(px, py, exW + 10, exH + 10);
  const alpha = (inVig ? 0.16 : 0.94) * d.intensity;

  const tone: ShockwaveTone =
    phaseId === 'vol-shock'
      ? 'amber'
      : phaseId === 'gamma-squeeze'
        ? 'gold'
        : phaseId === 'alpha-locked'
          ? 'emerald'
          : d.role === 'bid-mm'
            ? 'emerald'
            : 'cyan';
  const pal = getTonePalette(tone, isDaylight);

  ctx.save();

  // 1. Delta-balancing laser tether beam to equilibrium or reticle
  ctx.strokeStyle = pal.stroke;
  ctx.globalAlpha = alpha * (phaseId === 'vol-shock' ? 0.45 : 0.32);
  ctx.lineWidth = 1.05;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  ctx.setLineDash([]);

  // 2. Active Vega-defense protective energy arc in Vol Shock / Alpha Locked
  if (d.shieldArcAlpha > 0.35 && !inVig) {
    const faceAngle = Math.atan2(ty - py, tx - px);
    ctx.strokeStyle = pal.stroke;
    ctx.globalAlpha = alpha * d.shieldArcAlpha * 0.65;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(px, py, 14, faceAngle - 0.85, faceAngle + 0.85);
    ctx.stroke();
  }

  // 3. Autonomous Hexagonal Market-Maker Micro-Drone Chassis
  ctx.translate(px, py);

  // Dual spinning micro-rotors
  ctx.strokeStyle = pal.stroke;
  ctx.globalAlpha = alpha * 0.55;
  ctx.lineWidth = 1.1;
  for (let r = -1; r <= 1; r += 2) {
    const rx = r * 7.5;
    ctx.beginPath();
    ctx.arc(rx, 0, 3.8, d.rotorAngle, d.rotorAngle + Math.PI * 1.35);
    ctx.stroke();
  }

  // Hexagonal body with crisp dark halo rim so drones pop cleanly over luminous 3D IV surface
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    const hx = Math.cos(a) * 6.0;
    const hy = Math.sin(a) * 6.0;
    if (k === 0) ctx.moveTo(hx, hy);
    else ctx.lineTo(hx, hy);
  }
  ctx.closePath();
  if (!isDaylight) {
    ctx.strokeStyle = 'rgba(4, 10, 20, 0.72)';
    ctx.lineWidth = 3.0;
    ctx.stroke();
  }
  ctx.fillStyle = isDaylight ? '#f8fafc' : '#081224';
  ctx.fill();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 1.45;
  ctx.stroke();

  // Glowing center telemetry diode
  ctx.fillStyle = pal.stroke;
  ctx.beginPath();
  ctx.arc(0, 0, 2.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawAlphaVerifiedCrown(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snapshot: Readonly<QuantDirectorSnapshot>,
  isDaylight: boolean,
  locale: Locale,
): void {
  if (snapshot.phaseId !== 'alpha-locked') return;
  const pal = getTonePalette('emerald', isDaylight);
  const cx = width * 0.85;
  const cy = Math.max(46, height * 0.13);
  const pulse = 0.85 + 0.15 * Math.sin(snapshot.totalTimeSec * 3.0);

  const badgeW = 152;
  const badgeH = 38;
  const bx = Math.min(width - badgeW - 12, cx - badgeW * 0.5);
  const by = cy - badgeH * 0.5;

  ctx.save();
  drawRoundedRectPath(ctx, bx, by, badgeW, badgeH, 7);
  ctx.fillStyle = isDaylight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(6, 18, 24, 0.90)';
  ctx.fill();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Crisp Geometric Verification Shield + Checkmark (zero emoji!)
  const sx = bx + 18;
  const sy = by + badgeH * 0.5;
  ctx.globalAlpha = pulse;
  ctx.fillStyle = pal.soft;
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 10);
  ctx.lineTo(sx + 8.5, sy - 6.5);
  ctx.lineTo(sx + 8.5, sy + 1.5);
  ctx.quadraticCurveTo(sx + 8.5, sy + 7.8, sx, sy + 10.5);
  ctx.quadraticCurveTo(sx - 8.5, sy + 7.8, sx - 8.5, sy + 1.5);
  ctx.lineTo(sx - 8.5, sy - 6.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Checkmark inside shield
  ctx.beginPath();
  ctx.moveTo(sx - 3.6, sy + 0.4);
  ctx.lineTo(sx - 0.8, sy + 3.4);
  ctx.lineTo(sx + 4.4, sy - 2.6);
  ctx.stroke();

  // Sharp verified text
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = pal.stroke;
  ctx.fillText(
    locale === 'vi' ? 'SHARPE ĐÃ XÁC THỰC' : 'SHARPE VERIFIED',
    bx + 34,
    by + 13,
  );
  ctx.font = '700 10.5px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = isDaylight ? '#0f172a' : '#f1f5f9';
  ctx.fillText(
    `SR ${snapshot.strategist.sharpeRatio.toFixed(2)} · ALPHA LOCK`,
    bx + 34,
    by + 26,
  );
  ctx.restore();
}

/**
 * Draws the expressive Senior Derivatives Quant Strategist Avatar & Dual Volatility Console Vignette
 * in the non-blocking top-left corner HUD badge.
 * Face craft: hair sits cleanly above/behind forehead (100% unobstructed face, bright white sclera,
 * tracking irises, white catchlights, arched expressive eyebrows, warm responsive mouth).
 */
function drawQuantStrategistVignette(
  ctx: CanvasRenderingContext2D,
  width: number,
  snapshot: Readonly<QuantDirectorSnapshot>,
  isDaylight: boolean,
  locale: Locale,
): void {
  const scale = width < 520 ? Math.max(0.7, Math.min(0.84, (width - 24) / 270)) : 1.0;
  const cardW = 258;
  const cardH = 114;
  const padX = 12;
  const padY = 12;

  const st = snapshot.strategist;
  const spec = snapshot.phase;
  const pal = getTonePalette(snapshot.sweepBeam.tone, isDaylight);

  ctx.save();
  ctx.translate(padX, padY);
  ctx.scale(scale, scale);

  // Outer institutional glass card frame
  drawRoundedRectPath(ctx, 0, 0, cardW, cardH, 9);
  ctx.fillStyle = isDaylight ? 'rgba(255, 255, 255, 0.93)' : 'rgba(8, 14, 26, 0.88)';
  ctx.fill();
  ctx.strokeStyle = isDaylight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Accent top-edge laser strip matching active regime
  ctx.fillStyle = pal.stroke;
  drawRoundedRectPath(ctx, 10, 0, cardW - 20, 2.4, 1.2);
  ctx.fill();

  // =========================================================================
  // LEFT CHAMBER: Expressive Illustrated Senior Derivatives Quant Strategist
  // =========================================================================
  const portX = 6;
  const portY = 7;
  const portW = 84;
  const portH = 100;

  ctx.save();
  drawRoundedRectPath(ctx, portX, portY, portW, portH, 6);
  const bgGrad = ctx.createLinearGradient(portX, portY, portX, portY + portH);
  if (isDaylight) {
    bgGrad.addColorStop(0, '#e2ebf7');
    bgGrad.addColorStop(1, '#cfdced');
  } else {
    bgGrad.addColorStop(0, '#101d34');
    bgGrad.addColorStop(1, '#091120');
  }
  ctx.fillStyle = bgGrad;
  ctx.fill();
  ctx.strokeStyle = pal.soft;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.clip();

  // Subtle studio rim halo behind strategist
  const haloGrad = ctx.createRadialGradient(
    portX + portW * 0.5,
    portY + 42,
    4,
    portX + portW * 0.5,
    portY + 42,
    44,
  );
  haloGrad.addColorStop(0, pal.glow);
  haloGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = haloGrad;
  ctx.fillRect(portX, portY, portW, portH);

  const breathY = Math.sin(st.breathPhase) * 1.4;
  const cx = portX + portW * 0.5;
  const shoulderY = portY + 84 + breathY;

  // Tailored Navy/Charcoal Institutional Blazer Shoulders
  ctx.fillStyle = isDaylight ? '#1e293b' : '#1b2840';
  ctx.beginPath();
  ctx.moveTo(cx - 34, portY + portH + 6);
  ctx.quadraticCurveTo(cx - 32, shoulderY - 12, cx - 12, shoulderY - 16);
  ctx.lineTo(cx + 12, shoulderY - 16);
  ctx.quadraticCurveTo(cx + 32, shoulderY - 12, cx + 34, portY + portH + 6);
  ctx.closePath();
  ctx.fill();

  // Crisp White Dress Shirt V-Collar
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(cx - 9, shoulderY - 16);
  ctx.lineTo(cx, shoulderY + 3);
  ctx.lineTo(cx + 9, shoulderY - 16);
  ctx.closePath();
  ctx.fill();

  // Tailored Institutional Tie (regime-accented sheen)
  ctx.fillStyle = pal.stroke;
  ctx.beginPath();
  ctx.moveTo(cx - 2.6, shoulderY - 13);
  ctx.lineTo(cx + 2.6, shoulderY - 13);
  ctx.lineTo(cx + 3.6, shoulderY + 12);
  ctx.lineTo(cx, shoulderY + 18);
  ctx.lineTo(cx - 3.6, shoulderY + 12);
  ctx.closePath();
  ctx.fill();

  // Blazer Lapels & Lapel Pin
  ctx.strokeStyle = isDaylight ? '#334155' : '#334c75';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - 11, shoulderY - 15);
  ctx.lineTo(cx - 3, shoulderY + 4);
  ctx.moveTo(cx + 11, shoulderY - 15);
  ctx.lineTo(cx + 3, shoulderY + 4);
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(cx + 12, shoulderY - 5, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // Neck
  ctx.fillStyle = '#dea37e';
  drawRoundedRectPath(ctx, cx - 5.5, shoulderY - 26, 11, 13, 4);
  ctx.fill();

  // Animated Head Assembly (natural gentle nod & tilt!)
  ctx.save();
  const headX = cx;
  const headY = portY + 42 + breathY * 0.75 + Math.sin(st.headNodRad) * 2.2;
  ctx.translate(headX, headY);
  ctx.rotate(st.headTiltRad);

  // Back/side hair silhouette neatly BEHIND head (zero occlusion of front face!)
  ctx.fillStyle = '#1b1d29';
  ctx.beginPath();
  ctx.ellipse(0, -5, 19.5, 20.5, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  // Clean side temple taper
  ctx.beginPath();
  ctx.ellipse(-16.2, -3, 3.8, 9.5, 0.12, 0, Math.PI * 2);
  ctx.ellipse(16.2, -3, 3.8, 9.5, -0.12, 0, Math.PI * 2);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#e4ac88';
  ctx.beginPath();
  ctx.ellipse(-16.8, 2.5, 3.1, 4.8, 0, 0, Math.PI * 2);
  ctx.ellipse(16.8, 2.5, 3.1, 4.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sculpted Warm Face Oval (100% open, bright, clean!)
  const faceGrad = ctx.createRadialGradient(-3, -4, 3, 0, 2, 22);
  faceGrad.addColorStop(0, '#f8cfb0');
  faceGrad.addColorStop(0.75, '#eab48f');
  faceGrad.addColorStop(1, '#d89b74');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.ellipse(0, 1.5, 16.2, 19.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Soft healthy cheek warmth
  ctx.fillStyle = 'rgba(235, 118, 108, 0.16)';
  ctx.beginPath();
  ctx.ellipse(-8.5, 6.2, 4.2, 2.4, 0, 0, Math.PI * 2);
  ctx.ellipse(8.5, 6.2, 4.2, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Styled Executive Swept Hair Crown STRICTLY ABOVE forehead hairline (y <= -11.5!)
  ctx.fillStyle = '#1c2030';
  ctx.beginPath();
  ctx.moveTo(-16.5, -7.5);
  ctx.quadraticCurveTo(-15.5, -23.5, 0.5, -24.5);
  ctx.quadraticCurveTo(16.8, -24.0, 16.5, -7.5);
  ctx.quadraticCurveTo(9.0, -14.2, 1.0, -14.5);
  ctx.quadraticCurveTo(-8.5, -14.8, -16.5, -7.5);
  ctx.closePath();
  ctx.fill();

  // Subtle hair highlight wave on crown
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-8, -18.5);
  ctx.quadraticCurveTo(0, -21.5, 9, -17.5);
  ctx.stroke();

  // Expressive Arched Eyebrows (responding smoothly to Gamma / Vol Shock / Alpha)
  const browY = -5.6 - st.browLift * 1.8;
  const browTilt = st.browLift < 0 ? 1.5 : -0.6;
  ctx.strokeStyle = '#24222c';
  ctx.lineWidth = 1.75;
  ctx.lineCap = 'round';
  ctx.beginPath();
  // Left eyebrow
  ctx.moveTo(-10.5, browY + 0.8);
  ctx.quadraticCurveTo(-6.4, browY - 1.4, -2.8, browY + browTilt * 0.55);
  // Right eyebrow
  ctx.moveTo(2.8, browY + browTilt * 0.55);
  ctx.quadraticCurveTo(6.4, browY - 1.4, 10.5, browY + 0.8);
  ctx.stroke();

  // Crisp Expressive Eyes (White Sclera + Tracking Dark Irises + Bright White Catchlights)
  const eyeOpen = Math.max(0.12, 1 - st.eyeBlink01 * 0.92);
  const eyeY = 0.2;
  for (let side = -1; side <= 1; side += 2) {
    const ex = side * 6.3;
    // White sclera
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, 3.6, 2.75 * eyeOpen, 0, 0, Math.PI * 2);
    ctx.fill();

    if (eyeOpen > 0.28) {
      const ix = ex + st.gazeX * 1.15;
      const iy = eyeY + st.gazeY * 0.7;
      // Rich dark iris
      ctx.fillStyle = '#18243a';
      ctx.beginPath();
      ctx.arc(ix, iy, 1.95, 0, Math.PI * 2);
      ctx.fill();
      // Pupil core
      ctx.fillStyle = '#070b14';
      ctx.beginPath();
      ctx.arc(ix, iy, 0.95, 0, Math.PI * 2);
      ctx.fill();
      // Bright white specular catchlight
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ix - 0.65, iy - 0.65, 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp upper eyelid arc
    ctx.strokeStyle = '#1e202c';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY - 0.2, 3.8, 2.85 * eyeOpen, 0, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();
  }

  // Subtle Sculpted Nose
  ctx.strokeStyle = 'rgba(155, 96, 68, 0.55)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0.2, 1.8);
  ctx.lineTo(1.0, 6.2);
  ctx.quadraticCurveTo(0, 7.1, -1.3, 6.4);
  ctx.stroke();

  // Warm Expressive Mouth (responsive to strategist mood!)
  const smileCurve = st.mouthSmile * 3.4;
  ctx.strokeStyle = '#8b453a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-4.8, 11.4 - smileCurve * 0.16);
  ctx.quadraticCurveTo(0, 11.6 + smileCurve, 4.8, 11.4 - smileCurve * 0.16);
  ctx.stroke();
  if (st.mouthSmile > 0.55) {
    // Subtle bright smile highlight in Gamma Squeeze & Alpha Locked
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.ellipse(0, 11.8 + smileCurve * 0.24, 2.6, 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sleek Institutional Trading Headset + Slim Boom Mic + Glowing Desk LED
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(0, -3.5, 19.0, Math.PI * 1.06, Math.PI * 1.94);
  ctx.stroke();

  // Titanium Left Earcup
  ctx.fillStyle = '#334155';
  drawRoundedRectPath(ctx, -20.0, -2.0, 4.8, 9.6, 2.2);
  ctx.fill();
  ctx.fillStyle = pal.stroke;
  ctx.beginPath();
  ctx.arc(-17.6, 2.8, 1.35, 0, Math.PI * 2);
  ctx.fill();

  // Slim curved boom mic ending cleanly beside lower cheek (never blocks mouth!)
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-17.8, 6.2);
  ctx.quadraticCurveTo(-15.5, 12.8, -7.8, 12.4);
  ctx.stroke();
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(-7.6, 12.4, 1.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore(); // end head transform

  // Subtle desk rim glow at bottom of portrait
  ctx.fillStyle = pal.soft;
  ctx.fillRect(portX, portY + portH - 5, portW, 5);
  ctx.restore(); // end portrait clip

  // =========================================================================
  // RIGHT CHAMBER: Dual Illuminated Volatility Console & Live Greeks Readout
  // =========================================================================
  const rx = 98;
  const rw = cardW - rx - 8;

  // Header: Role Title + Live Active Indicator Dot
  ctx.fillStyle = pal.stroke;
  ctx.beginPath();
  ctx.arc(rx + 4, 15, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = isDaylight ? '#334155' : '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    locale === 'vi' ? 'CHIẾN LƯỢC GIA QUANT' : 'SR. QUANT STRATEGIST',
    rx + 11,
    15.5,
  );

  // Active Regime Status Pill
  const badgeLabel = locale === 'vi' ? spec.badgeVi : spec.badgeEn;
  drawRoundedRectPath(ctx, rx, 24, rw, 17, 4);
  ctx.fillStyle = pal.soft;
  ctx.fill();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = pal.text;
  ctx.fillText(badgeLabel, rx + 7, 32.8);

  // Live Sharpe mini-tag right-aligned inside badge
  const srTag = `SR ${st.sharpeRatio.toFixed(2)}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = pal.stroke;
  ctx.fillText(srTag, rx + rw - 6, 32.8);
  ctx.textAlign = 'left';

  // Dual Illuminated Volatility Micro-Monitors (side by side)
  const monY = 46;
  const monH = 44;
  const monGap = 6;
  const monW = (rw - monGap) * 0.5;

  // --- Monitor 1: Live Volatility Smile Curve ---
  drawRoundedRectPath(ctx, rx, monY, monW, monH, 4);
  ctx.fillStyle = isDaylight ? '#f1f5f9' : '#050b16';
  ctx.fill();
  ctx.strokeStyle = isDaylight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(56, 189, 248, 0.28)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.font = '700 7px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = isDaylight ? '#475569' : '#64748b';
  ctx.fillText('IV SMILE', rx + 4, monY + 7);

  ctx.save();
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const skewTilt =
    snapshot.phaseId === 'vol-shock'
      ? -0.45
      : snapshot.phaseId === 'gamma-squeeze'
        ? 0.48
        : 0.0;
  const liftAmt =
    snapshot.phaseId === 'alpha-locked' ? 0.42 : 0.72;
  for (let i = 0; i <= 14; i++) {
    const u = i / 14;
    const centered = u * 2 - 1;
    const smile =
      centered * centered * liftAmt +
      centered * skewTilt +
      Math.sin(st.consoleWavePhase + u * 5.0) * 0.08;
    const gx = rx + 5 + u * (monW - 10);
    const gy = monY + monH - 8 - Math.max(0, Math.min(1, 0.24 + smile * 0.52)) * (monH - 18);
    if (i === 0) ctx.moveTo(gx, gy);
    else ctx.lineTo(gx, gy);
  }
  ctx.stroke();
  ctx.restore();

  // --- Monitor 2: Live Delta Equilibrium & Vega Shield Bars ---
  const mon2X = rx + monW + monGap;
  drawRoundedRectPath(ctx, mon2X, monY, monW, monH, 4);
  ctx.fillStyle = isDaylight ? '#f1f5f9' : '#050b16';
  ctx.fill();
  ctx.strokeStyle = isDaylight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(0, 229, 163, 0.28)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.font = '700 7px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = isDaylight ? '#475569' : '#64748b';
  ctx.fillText('RISK BOOK', mon2X + 4, monY + 7);

  // 4 animated mini telemetry bars (Delta, Gamma, Vega, Shield) — zero-allocation scratch
  BAR_VALS_SCRATCH[0] = Math.min(1, 0.28 + Math.abs(st.netDelta) * 0.95);
  BAR_VALS_SCRATCH[1] = st.gammaImpulse;
  BAR_VALS_SCRATCH[2] = st.vegaShield;
  BAR_VALS_SCRATCH[3] = Math.min(1, st.sharpeRatio / 4.0);
  const barW = (monW - 16) / 4;
  for (let b = 0; b < 4; b++) {
    const bx = mon2X + 5 + b * (barW + 2);
    const bh = Math.max(4, BAR_VALS_SCRATCH[b] * (monH - 19));
    const by = monY + monH - 5 - bh;
    ctx.fillStyle = b === 1 ? '#fbbf24' : b === 2 ? '#38bdf8' : '#00e5a3';
    ctx.globalAlpha = 0.88;
    ctx.fillRect(bx, by, barW, bh);
  }
  ctx.globalAlpha = 1;

  // Bottom Crisp Tabular Greeks Strip
  const deltaSign = st.netDelta >= 0 ? '+' : '';
  ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = isDaylight ? '#0f172a' : '#e2e8f0';
  ctx.fillText(
    `Δ ${deltaSign}${st.netDelta.toFixed(2)} · Γ ${st.gammaImpulse.toFixed(2)} · V ${Math.round(st.vegaShield * 100)}%`,
    rx,
    102,
  );

  ctx.restore();
}

export function renderQuantLivingWorld(params: QuantLivingRenderParams): void {
  const { ctx, width, height, snapshot, lightingPreset, canvasMode, locale } = params;
  if (width <= 0 || height <= 0) return;

  const isDaylight = lightingPreset === 'daylight';
  ctx.clearRect(0, 0, width, height);

  // Compute exclusion box of top-left Strategist vignette first
  const vigScale = width < 520 ? Math.max(0.7, Math.min(0.84, (width - 24) / 270)) : 1.0;
  const exW = 12 + 258 * vigScale;
  const exH = 12 + 114 * vigScale;

  // 1. Phase-Synced Volatility Surface & Risk-Parity Sweep Beam + Scanning Reticle
  drawSweepBeamAndReticle(
    ctx,
    width,
    height,
    snapshot,
    isDaylight,
    canvasMode,
    locale,
    exW,
    exH,
  );

  // 2. Live Gamma-Squeeze & Risk Shockwave Pulses
  drawShockwaves(ctx, width, height, snapshot, isDaylight);

  // 3. Autonomous Market-Maker Delta-Hedge Drones
  for (let i = 0; i < snapshot.drones.length; i++) {
    drawHedgeDrone(
      ctx,
      snapshot.drones[i],
      width,
      height,
      snapshot.phaseId,
      isDaylight,
      exW,
      exH,
    );
  }

  // 4. Institutional Whale Order Shuttles & Luminous Wakes
  for (let i = 0; i < snapshot.whales.length; i++) {
    drawWhaleShuttle(
      ctx,
      snapshot.whales[i],
      width,
      height,
      snapshot.phaseId,
      isDaylight,
      exW,
      exH,
    );
  }

  // 5. Alpha Locked Sharpe-Verified Geometric Crown Seal
  drawAlphaVerifiedCrown(ctx, width, height, snapshot, isDaylight, locale);

  // 6. Senior Derivatives Quant Strategist Avatar & Dual Volatility Console Vignette (foreground HUD badge)
  drawQuantStrategistVignette(ctx, width, snapshot, isDaylight, locale);
}
