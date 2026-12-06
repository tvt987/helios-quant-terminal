import type { VolRegimeId } from '../graphics/heliosWebgl2HybridEngine';

export type QuantActivityPhaseId =
  | 'delta-hedge'
  | 'gamma-squeeze'
  | 'vol-shock'
  | 'alpha-locked';

export type StrategistMood =
  | 'focused'
  | 'alert-bullish'
  | 'defensive'
  | 'triumphant';

export type WhaleShuttleKind = 'call-sweep' | 'put-hedge' | 'block-liquidity';
export type HedgeDroneRole = 'bid-mm' | 'ask-mm' | 'vega-guard';
export type ShockwaveTone = 'gold' | 'cyan' | 'amber' | 'emerald';

export interface QuantActivityPhaseSpec {
  id: QuantActivityPhaseId;
  order: number;
  labelEn: string;
  labelVi: string;
  badgeEn: string;
  badgeVi: string;
  headlineEn: string;
  headlineVi: string;
  linkedVolRegime: VolRegimeId;
  targetUv: readonly [number, number];
  accentHex: string;
  secondaryHex: string;
  strategistMood: StrategistMood;
  targetNetDelta: number;
  targetGammaImpulse: number;
  targetVegaShield: number;
  targetSharpe: number;
}

export const QUANT_ACTIVITY_PHASES: readonly QuantActivityPhaseSpec[] = [
  {
    id: 'delta-hedge',
    order: 0,
    labelEn: 'Delta Hedge',
    labelVi: 'Phòng Hộ Delta Tự Động',
    badgeEn: 'DELTA NEUTRAL',
    badgeVi: 'TRUNG HÒA DELTA',
    headlineEn: 'MM-Hedge drones balancing book Delta -> 0.00',
    headlineVi: 'Drone tạo lập cân bằng sổ lệnh Delta -> 0.00',
    linkedVolRegime: 'normal',
    targetUv: [0.5, 0.24],
    accentHex: '#38bdf8',
    secondaryHex: '#00e5a3',
    strategistMood: 'focused',
    targetNetDelta: 0.0,
    targetGammaImpulse: 0.28,
    targetVegaShield: 0.44,
    targetSharpe: 2.41,
  },
  {
    id: 'gamma-squeeze',
    order: 1,
    labelEn: 'Gamma Squeeze',
    labelVi: 'Sóng Đẩy Gamma Đột Biến',
    badgeEn: 'GAMMA SURGE',
    badgeVi: 'SÓNG ĐẨY GAMMA',
    headlineEn: 'Whale $42M call sweeps triggering golden Gamma rings',
    headlineVi: 'Cá voi quét Call $42M kích hoạt vòng sóng Gamma vàng',
    linkedVolRegime: 'vol-spike',
    targetUv: [0.72, 0.14],
    accentHex: '#fbbf24',
    secondaryHex: '#00e5a3',
    strategistMood: 'alert-bullish',
    targetNetDelta: 0.64,
    targetGammaImpulse: 0.94,
    targetVegaShield: 0.68,
    targetSharpe: 3.18,
  },
  {
    id: 'vol-shock',
    order: 2,
    labelEn: 'Vol Shock',
    labelVi: 'Cú Sốc Biến Động VIX',
    badgeEn: 'VIX DEFENSE',
    badgeVi: 'PHÒNG THỦ VIX',
    headlineEn: 'Tail-risk scanner sweeping skew · Vega shield armed',
    headlineVi: 'Radar rủi ro đuôi quét độ lệch · Khiên Vega kích hoạt',
    linkedVolRegime: 'flash-crash',
    targetUv: [0.24, 0.16],
    accentHex: '#f59e0b',
    secondaryHex: '#ff4d6d',
    strategistMood: 'defensive',
    targetNetDelta: -0.38,
    targetGammaImpulse: 0.72,
    targetVegaShield: 0.96,
    targetSharpe: 2.74,
  },
  {
    id: 'alpha-locked',
    order: 3,
    labelEn: 'Alpha Locked',
    labelVi: 'Khóa Biên Lợi Nhuận Alpha',
    badgeEn: 'SHARPE VERIFIED',
    badgeVi: 'SHARPE ĐÃ XÁC THỰC',
    headlineEn: 'Risk book signed off · Sharpe 3.42 Alpha Locked',
    headlineVi: 'Chốt sổ rủi ro · Khóa biên lợi nhuận Alpha Sharpe 3.42',
    linkedVolRegime: 'opex-pin',
    targetUv: [0.5, 0.34],
    accentHex: '#00e5a3',
    secondaryHex: '#34d399',
    strategistMood: 'triumphant',
    targetNetDelta: 0.02,
    targetGammaImpulse: 0.22,
    targetVegaShield: 0.88,
    targetSharpe: 3.42,
  },
] as const;

export const QUANT_ACTIVITY_PHASE_MAP: Record<QuantActivityPhaseId, QuantActivityPhaseSpec> = {
  'delta-hedge': QUANT_ACTIVITY_PHASES[0],
  'gamma-squeeze': QUANT_ACTIVITY_PHASES[1],
  'vol-shock': QUANT_ACTIVITY_PHASES[2],
  'alpha-locked': QUANT_ACTIVITY_PHASES[3],
};

export const WHALE_TRAIL_LENGTH = 10;
export const WHALE_POOL_SIZE = 5;
export const DRONE_POOL_SIZE = 6;
export const SHOCKWAVE_POOL_SIZE = 8;

export interface WhaleShuttleActor {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  scale: number;
  notionalM: number;
  kind: WhaleShuttleKind;
  intensity: number;
  glowPhase: number;
  label: string;
  trailX: Float32Array;
  trailY: Float32Array;
  trailHead: number;
  trailCount: number;
  trailTimer: number;
}

export interface HedgeDroneActor {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  homeX: number;
  homeY: number;
  targetX: number;
  targetY: number;
  tetherX: number;
  tetherY: number;
  heading: number;
  rotorAngle: number;
  intensity: number;
  shieldArcAlpha: number;
  role: HedgeDroneRole;
}

export interface ShockwavePulseActor {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  speed: number;
  lineWidth: number;
  tone: ShockwaveTone;
}

export interface SweepBeamState {
  x01: number;
  y01: number;
  sweepDir: number;
  beamWidth01: number;
  reticleX01: number;
  reticleY01: number;
  lockStrength: number;
  scanPulse: number;
  tone: ShockwaveTone;
}

export interface StrategistActorState {
  mood: StrategistMood;
  breathPhase: number;
  headNodRad: number;
  headTiltRad: number;
  eyeBlink01: number;
  blinkCooldownSec: number;
  gazeX: number;
  gazeY: number;
  browLift: number;
  mouthSmile: number;
  handPulse: number;
  consoleWavePhase: number;
  badgeGlow01: number;
  netDelta: number;
  gammaImpulse: number;
  vegaShield: number;
  sharpeRatio: number;
}

export interface QuantDirectorSnapshot {
  phaseId: QuantActivityPhaseId;
  phase: QuantActivityPhaseSpec;
  autoCycle: boolean;
  cycleDurationSec: number;
  phaseElapsedSec: number;
  phaseProgress01: number;
  totalTimeSec: number;
  whales: readonly WhaleShuttleActor[];
  drones: readonly HedgeDroneActor[];
  shockwaves: readonly ShockwavePulseActor[];
  sweepBeam: Readonly<SweepBeamState>;
  strategist: Readonly<StrategistActorState>;
}

export interface QuantDirectorOptions {
  initialPhase?: QuantActivityPhaseId;
  autoCycle?: boolean;
  cycleDurationSec?: number;
}

const DEFAULT_CYCLE_DURATION_SEC = 9.0;
const MAX_STEP_DT_SEC = 0.05;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function expApproach(current: number, target: number, rate: number, dt: number): number {
  const factor = 1 - Math.exp(-rate * dt);
  return current + (target - current) * factor;
}

function getPhaseOrderIndex(id: QuantActivityPhaseId): number {
  return QUANT_ACTIVITY_PHASE_MAP[id].order;
}

export class QuantActivityDirector {
  private phaseId: QuantActivityPhaseId;
  private autoCycle: boolean;
  private readonly cycleDurationSec: number;
  private phaseElapsedSec = 0;
  private totalTimeSec = 0;
  private shockwaveCursor = 0;
  private shockwaveSpawnTimer = 0;

  private readonly whales: WhaleShuttleActor[];
  private readonly drones: HedgeDroneActor[];
  private readonly shockwaves: ShockwavePulseActor[];
  private readonly sweepBeam: SweepBeamState;
  private readonly strategist: StrategistActorState;
  private readonly snapshotView: QuantDirectorSnapshot;

  public constructor(options: QuantDirectorOptions = {}) {
    this.phaseId = options.initialPhase ?? 'delta-hedge';
    this.autoCycle = options.autoCycle ?? true;
    this.cycleDurationSec = clamp(
      options.cycleDurationSec ?? DEFAULT_CYCLE_DURATION_SEC,
      3.0,
      30.0,
    );

    const spec = QUANT_ACTIVITY_PHASE_MAP[this.phaseId];

    // Pre-allocate 5 institutional whale order shuttles (zero per-frame allocations)
    const whaleSeeds: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      scale: number;
      notionalM: number;
      kind: WhaleShuttleKind;
      label: string;
    }> = [
      { x: 0.16, y: 0.66, vx: 0.11, vy: -0.032, scale: 1.12, notionalM: 42, kind: 'call-sweep', label: '$42M CALL' },
      { x: 0.36, y: 0.48, vx: 0.095, vy: -0.025, scale: 0.96, notionalM: 28, kind: 'call-sweep', label: '$28M SWEEP' },
      { x: 0.62, y: 0.38, vx: 0.088, vy: 0.018, scale: 0.88, notionalM: 19, kind: 'block-liquidity', label: '$19M BLOCK' },
      { x: 0.28, y: 0.32, vx: 0.082, vy: 0.028, scale: 0.92, notionalM: 24, kind: 'put-hedge', label: '$24M PUT' },
      { x: 0.54, y: 0.68, vx: 0.105, vy: -0.036, scale: 1.04, notionalM: 35, kind: 'call-sweep', label: '$35M GAMMA' },
    ];

    this.whales = whaleSeeds.map((seed, idx) => {
      const trailX = new Float32Array(WHALE_TRAIL_LENGTH);
      const trailY = new Float32Array(WHALE_TRAIL_LENGTH);
      for (let t = 0; t < WHALE_TRAIL_LENGTH; t++) {
        const back = (WHALE_TRAIL_LENGTH - 1 - t) * 0.014;
        trailX[t] = clamp(seed.x - seed.vx * back * 3.5, 0.02, 0.98);
        trailY[t] = clamp(seed.y - seed.vy * back * 3.5, 0.08, 0.92);
      }
      return {
        id: idx,
        x: seed.x,
        y: seed.y,
        vx: seed.vx,
        vy: seed.vy,
        heading: Math.atan2(seed.vy, seed.vx),
        scale: seed.scale,
        notionalM: seed.notionalM,
        kind: seed.kind,
        intensity: idx < 2 ? 0.72 : 0.45,
        glowPhase: idx * 1.25,
        label: seed.label,
        trailX,
        trailY,
        trailHead: 0,
        trailCount: WHALE_TRAIL_LENGTH,
        trailTimer: 0,
      };
    });

    // Pre-allocate 6 autonomous market-maker delta-hedge drones
    const droneSeeds: Array<{
      x: number;
      y: number;
      role: HedgeDroneRole;
    }> = [
      { x: 0.24, y: 0.52, role: 'bid-mm' },
      { x: 0.39, y: 0.44, role: 'bid-mm' },
      { x: 0.47, y: 0.57, role: 'ask-mm' },
      { x: 0.64, y: 0.42, role: 'ask-mm' },
      { x: 0.76, y: 0.52, role: 'vega-guard' },
      { x: 0.84, y: 0.38, role: 'vega-guard' },
    ];

    this.drones = droneSeeds.map((seed, idx) => ({
      id: idx,
      x: seed.x,
      y: seed.y,
      vx: 0,
      vy: 0,
      homeX: seed.x,
      homeY: seed.y,
      targetX: seed.x,
      targetY: seed.y,
      tetherX: 0.5,
      tetherY: 0.5,
      heading: 0,
      rotorAngle: idx * 1.05,
      intensity: 0.85,
      shieldArcAlpha: 0.2,
      role: seed.role,
    }));

    // Pre-allocate 8 expanding shockwave pulse rings
    this.shockwaves = Array.from({ length: SHOCKWAVE_POOL_SIZE }, () => ({
      active: false,
      x: 0.5,
      y: 0.5,
      radius: 0,
      maxRadius: 0.14,
      alpha: 0,
      speed: 0.12,
      lineWidth: 2,
      tone: 'cyan',
    }));

    this.sweepBeam = {
      x01: 0.54,
      y01: 0.46,
      sweepDir: 1,
      beamWidth01: 0.08,
      reticleX01: 0.74,
      reticleY01: 0.46,
      lockStrength: 0.78,
      scanPulse: 0,
      tone: 'cyan',
    };

    this.strategist = {
      mood: spec.strategistMood,
      breathPhase: 0,
      headNodRad: 0,
      headTiltRad: 0,
      eyeBlink01: 0,
      blinkCooldownSec: 2.2,
      gazeX: 0.25,
      gazeY: 0.05,
      browLift: 0,
      mouthSmile: 0.25,
      handPulse: 0,
      consoleWavePhase: 0,
      badgeGlow01: 0.25,
      netDelta: spec.targetNetDelta,
      gammaImpulse: spec.targetGammaImpulse,
      vegaShield: spec.targetVegaShield,
      sharpeRatio: spec.targetSharpe,
    };

    this.snapshotView = {
      phaseId: this.phaseId,
      phase: spec,
      autoCycle: this.autoCycle,
      cycleDurationSec: this.cycleDurationSec,
      phaseElapsedSec: 0,
      phaseProgress01: 0,
      totalTimeSec: 0,
      whales: this.whales,
      drones: this.drones,
      shockwaves: this.shockwaves,
      sweepBeam: this.sweepBeam,
      strategist: this.strategist,
    };

    // Seed initial visual shockwaves so frame 0 is immediately alive
    this.spawnShockwave(0.74, 0.46, 0.12, 0.09, 'cyan', 1.8);
    this.spawnShockwave(0.36, 0.51, 0.09, 0.08, 'emerald', 1.5);
  }

  public getPhaseId(): QuantActivityPhaseId {
    return this.phaseId;
  }

  public isAutoCycleEnabled(): boolean {
    return this.autoCycle;
  }

  public setAutoCycle(enabled: boolean): void {
    this.autoCycle = Boolean(enabled);
    this.snapshotView.autoCycle = this.autoCycle;
  }

  public toggleAutoCycle(): boolean {
    this.setAutoCycle(!this.autoCycle);
    return this.autoCycle;
  }

  public selectPhase(
    nextPhase: QuantActivityPhaseId,
    options: { pauseAutoCycle?: boolean } = {},
  ): QuantActivityPhaseSpec {
    if (options.pauseAutoCycle) {
      this.autoCycle = false;
    }
    this.phaseId = nextPhase;
    this.phaseElapsedSec = 0;
    const spec = QUANT_ACTIVITY_PHASE_MAP[nextPhase];
    this.strategist.mood = spec.strategistMood;
    this.snapshotView.phaseId = nextPhase;
    this.snapshotView.phase = spec;
    this.snapshotView.autoCycle = this.autoCycle;
    this.snapshotView.phaseElapsedSec = 0;
    this.snapshotView.phaseProgress01 = 0;

    this.applyPhaseTransitionBurst(nextPhase);
    return spec;
  }

  public nextPhase(options: { pauseAutoCycle?: boolean } = {}): QuantActivityPhaseSpec {
    const curIdx = getPhaseOrderIndex(this.phaseId);
    const nextSpec = QUANT_ACTIVITY_PHASES[(curIdx + 1) % QUANT_ACTIVITY_PHASES.length];
    return this.selectPhase(nextSpec.id, options);
  }

  private spawnShockwave(
    x: number,
    y: number,
    maxRadius: number,
    speed: number,
    tone: ShockwaveTone,
    lineWidth = 2.0,
  ): void {
    const slot = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % SHOCKWAVE_POOL_SIZE;
    slot.active = true;
    slot.x = clamp(x, 0.06, 0.94);
    slot.y = clamp(y, 0.12, 0.88);
    slot.radius = 0.012;
    slot.maxRadius = maxRadius;
    slot.alpha = 0.92;
    slot.speed = speed;
    slot.lineWidth = lineWidth;
    slot.tone = tone;
  }

  private applyPhaseTransitionBurst(phase: QuantActivityPhaseId): void {
    if (phase === 'gamma-squeeze') {
      this.sweepBeam.tone = 'gold';
      // Position whale call sweeps right into dynamic visible flight corridors across Bookmap & 3D IV!
      this.whales[0].x = 0.24;
      this.whales[0].y = 0.68;
      this.whales[1].x = 0.44;
      this.whales[1].y = 0.52;
      this.whales[4].x = 0.64;
      this.whales[4].y = 0.36;
      this.spawnShockwave(0.38, 0.54, 0.17, 0.14, 'gold', 2.6);
      this.spawnShockwave(0.76, 0.38, 0.2, 0.16, 'gold', 2.8);
      this.spawnShockwave(0.56, 0.44, 0.15, 0.13, 'emerald', 2.0);
    } else if (phase === 'vol-shock') {
      this.sweepBeam.tone = 'amber';
      this.whales[3].x = 0.72;
      this.whales[3].y = 0.28;
      this.spawnShockwave(0.64, 0.56, 0.19, 0.14, 'amber', 2.5);
      this.spawnShockwave(0.34, 0.62, 0.16, 0.13, 'amber', 2.2);
    } else if (phase === 'alpha-locked') {
      this.sweepBeam.tone = 'emerald';
      this.spawnShockwave(0.74, 0.42, 0.18, 0.11, 'emerald', 2.4);
      this.spawnShockwave(0.42, 0.48, 0.14, 0.1, 'emerald', 2.0);
    } else {
      this.sweepBeam.tone = 'cyan';
      this.spawnShockwave(0.74, 0.46, 0.14, 0.1, 'cyan', 2.0);
      this.spawnShockwave(0.36, 0.5, 0.11, 0.09, 'emerald', 1.7);
    }
  }

  /**
   * Advances all actors deterministically with strictly clamped dt <= 0.05s.
   * Returns true if Auto-Cycle transitioned into a new phase during this step.
   */
  public step(rawDtSec: number): boolean {
    const dt = Number.isFinite(rawDtSec) ? clamp(rawDtSec, 0, MAX_STEP_DT_SEC) : 0;
    if (dt <= 0) {
      return false;
    }

    let phaseChanged = false;
    this.totalTimeSec += dt;
    this.phaseElapsedSec += dt;

    if (this.autoCycle && this.phaseElapsedSec >= this.cycleDurationSec) {
      const curIdx = getPhaseOrderIndex(this.phaseId);
      const nextSpec = QUANT_ACTIVITY_PHASES[(curIdx + 1) % QUANT_ACTIVITY_PHASES.length];
      this.phaseId = nextSpec.id;
      this.phaseElapsedSec = 0;
      this.strategist.mood = nextSpec.strategistMood;
      this.applyPhaseTransitionBurst(this.phaseId);
      phaseChanged = true;
    }

    const spec = QUANT_ACTIVITY_PHASE_MAP[this.phaseId];
    const t = this.totalTimeSec;

    this.stepStrategist(spec, dt, t);
    this.stepSweepBeam(spec, dt, t);
    this.stepWhales(dt, t);
    this.stepDrones(dt, t);
    this.stepShockwaves(dt, t);

    this.snapshotView.phaseId = this.phaseId;
    this.snapshotView.phase = spec;
    this.snapshotView.autoCycle = this.autoCycle;
    this.snapshotView.phaseElapsedSec = this.phaseElapsedSec;
    this.snapshotView.phaseProgress01 = clamp(this.phaseElapsedSec / this.cycleDurationSec, 0, 1);
    this.snapshotView.totalTimeSec = this.totalTimeSec;

    return phaseChanged;
  }

  private stepStrategist(spec: QuantActivityPhaseSpec, dt: number, t: number): void {
    const st = this.strategist;
    st.mood = spec.strategistMood;
    st.breathPhase = (st.breathPhase + dt * 1.85) % (Math.PI * 2);
    st.consoleWavePhase = (st.consoleWavePhase + dt * (this.phaseId === 'gamma-squeeze' ? 4.4 : this.phaseId === 'vol-shock' ? 3.8 : 2.2)) % (Math.PI * 2);

    // Expressive natural blinking every ~2.6 - 4.2s
    st.blinkCooldownSec -= dt;
    if (st.blinkCooldownSec <= 0) {
      st.blinkCooldownSec = 2.8 + Math.abs(Math.sin(t * 1.37)) * 1.4;
    }
    st.eyeBlink01 = st.blinkCooldownSec < 0.14 ? Math.sin((st.blinkCooldownSec / 0.14) * Math.PI) : 0;

    // Regime-specific head nod, gaze tracking, eyebrows, and mouth expression
    let targetNod = Math.sin(t * 1.6) * 0.045;
    let targetTilt = Math.sin(t * 0.9) * 0.03;
    let targetGazeX = 0.35 + Math.sin(t * 1.2) * 0.25;
    let targetGazeY = 0.06 + Math.cos(t * 0.95) * 0.08;
    let targetBrow = 0.08;
    let targetSmile = 0.28;
    let targetHand = 0.25;
    let targetBadgeGlow = 0.22;

    if (this.phaseId === 'gamma-squeeze') {
      targetNod = Math.sin(t * 3.1) * 0.075;
      targetTilt = -0.04 + Math.sin(t * 1.8) * 0.035;
      targetGazeX = 0.45 + Math.sin(t * 2.8) * 0.32;
      targetGazeY = -0.08 + Math.sin(t * 2.1) * 0.1;
      targetBrow = 0.72;
      targetSmile = 0.62;
      targetHand = 0.88;
      targetBadgeGlow = 0.78;
    } else if (this.phaseId === 'vol-shock') {
      targetNod = Math.sin(t * 2.2) * 0.035;
      targetTilt = 0.045 + Math.cos(t * 1.4) * 0.025;
      targetGazeX = 0.22 + Math.sin(t * 3.4) * 0.4;
      targetGazeY = 0.12 + Math.sin(t * 1.7) * 0.08;
      targetBrow = -0.52;
      targetSmile = -0.12;
      targetHand = 0.65;
      targetBadgeGlow = 0.68;
    } else if (this.phaseId === 'alpha-locked') {
      targetNod = Math.sin(t * 2.0) * 0.085;
      targetTilt = -0.02 + Math.sin(t * 0.8) * 0.02;
      targetGazeX = 0.18 + Math.sin(t * 0.75) * 0.16;
      targetGazeY = 0.0;
      targetBrow = 0.35;
      targetSmile = 0.92;
      targetHand = 0.95;
      targetBadgeGlow = 1.0;
    }

    st.headNodRad = expApproach(st.headNodRad, targetNod, 7.0, dt);
    st.headTiltRad = expApproach(st.headTiltRad, targetTilt, 6.0, dt);
    st.gazeX = expApproach(st.gazeX, targetGazeX, 8.0, dt);
    st.gazeY = expApproach(st.gazeY, targetGazeY, 8.0, dt);
    st.browLift = expApproach(st.browLift, targetBrow, 7.5, dt);
    st.mouthSmile = expApproach(st.mouthSmile, targetSmile, 6.5, dt);
    st.handPulse = expApproach(st.handPulse, targetHand, 6.0, dt);
    st.badgeGlow01 = expApproach(st.badgeGlow01, targetBadgeGlow, 5.5, dt);

    // Smooth live Greeks/Sharpe telemetry with micro-oscillation
    const deltaWave =
      this.phaseId === 'delta-hedge'
        ? Math.sin(t * 2.4) * 0.014
        : this.phaseId === 'alpha-locked'
          ? Math.sin(t * 1.3) * 0.008
          : Math.sin(t * 3.2) * 0.04;
    st.netDelta = expApproach(st.netDelta, spec.targetNetDelta + deltaWave, 4.5, dt);
    st.gammaImpulse = expApproach(
      st.gammaImpulse,
      clamp(spec.targetGammaImpulse + Math.sin(t * 2.8) * 0.035, 0, 1),
      4.5,
      dt,
    );
    st.vegaShield = expApproach(
      st.vegaShield,
      clamp(spec.targetVegaShield + Math.cos(t * 2.1) * 0.025, 0, 1),
      4.5,
      dt,
    );
    st.sharpeRatio = expApproach(st.sharpeRatio, spec.targetSharpe, 3.8, dt);
  }

  private stepSweepBeam(spec: QuantActivityPhaseSpec, dt: number, t: number): void {
    const b = this.sweepBeam;
    b.scanPulse = (b.scanPulse + dt * (this.phaseId === 'gamma-squeeze' ? 3.2 : 2.0)) % (Math.PI * 2);

    const sweepSpeed =
      this.phaseId === 'gamma-squeeze'
        ? 0.28
        : this.phaseId === 'vol-shock'
          ? 0.24
          : this.phaseId === 'alpha-locked'
            ? 0.12
            : 0.16;

    b.x01 += b.sweepDir * sweepSpeed * dt;
    if (b.x01 > 0.94) {
      b.x01 = 0.94;
      b.sweepDir = -1;
    } else if (b.x01 < 0.08) {
      b.x01 = 0.08;
      b.sweepDir = 1;
    }

    // Target reticle maps onto the active 3D Volatility Surface zone on the right pane (0.56..0.92)
    const targetReticleX = 0.56 + spec.targetUv[0] * 0.34;
    const targetReticleY =
      this.phaseId === 'gamma-squeeze'
        ? 0.34 + Math.sin(t * 2.2) * 0.02
        : this.phaseId === 'vol-shock'
          ? 0.56 + Math.cos(t * 2.6) * 0.025
          : this.phaseId === 'alpha-locked'
            ? 0.41 + Math.sin(t * 1.4) * 0.012
            : 0.47 + Math.sin(t * 1.6) * 0.018;

    b.reticleX01 = expApproach(b.reticleX01, targetReticleX, 5.2, dt);
    b.reticleY01 = expApproach(b.reticleY01, targetReticleY, 5.2, dt);
    b.y01 = b.reticleY01;
    b.beamWidth01 = expApproach(
      b.beamWidth01,
      this.phaseId === 'vol-shock' ? 0.11 : this.phaseId === 'gamma-squeeze' ? 0.095 : 0.075,
      4.0,
      dt,
    );
    b.lockStrength = expApproach(
      b.lockStrength,
      this.phaseId === 'alpha-locked' ? 1.0 : this.phaseId === 'gamma-squeeze' ? 0.92 : 0.78,
      4.0,
      dt,
    );
    b.tone =
      this.phaseId === 'gamma-squeeze'
        ? 'gold'
        : this.phaseId === 'vol-shock'
          ? 'amber'
          : this.phaseId === 'alpha-locked'
            ? 'emerald'
            : 'cyan';
  }

  private stepWhales(dt: number, t: number): void {
    const isGamma = this.phaseId === 'gamma-squeeze';
    const isShock = this.phaseId === 'vol-shock';
    const isAlpha = this.phaseId === 'alpha-locked';

    for (let i = 0; i < this.whales.length; i++) {
      const w = this.whales[i];
      w.glowPhase = (w.glowPhase + dt * (isGamma ? 5.2 : 2.6)) % (Math.PI * 2);

      let targetVx = 0.085 + (i % 3) * 0.018;
      let targetVy = Math.sin(t * 1.1 + i * 1.4) * 0.018;
      let targetIntensity = i < 2 ? 0.68 : 0.34;

      if (isGamma) {
        // Surging upward-right institutional call sweeps across Bookmap into 3D IV call wing!
        targetVx = 0.165 + (i % 3) * 0.032;
        targetVy = -0.052 - (i % 2) * 0.022 + Math.sin(t * 2.5 + i) * 0.012;
        targetIntensity = 0.98;
      } else if (isShock) {
        // Put-hedge defensive institutional sweeps diving diagonally left-down toward crash wing
        targetVx = w.kind === 'put-hedge' || i % 2 === 1 ? -0.145 : 0.075;
        targetVy = 0.048 + Math.cos(t * 2.2 + i) * 0.015;
        targetIntensity = w.kind === 'put-hedge' || i % 2 === 1 ? 0.92 : 0.48;
      } else if (isAlpha) {
        // Calm synchronized settlement cruisers gliding horizontally in laminar formation
        targetVx = 0.072 + (i % 2) * 0.012;
        targetVy = Math.sin(t * 0.9 + i * 1.2) * 0.008;
        targetIntensity = i < 3 ? 0.78 : 0.42;
      }

      w.vx = expApproach(w.vx, targetVx, 4.5, dt);
      w.vy = expApproach(w.vy, targetVy, 4.5, dt);
      w.intensity = expApproach(w.intensity, targetIntensity, 4.0, dt);

      w.x += w.vx * dt;
      w.y += w.vy * dt;

      // Wrap seamlessly across stage while avoiding the top-left Strategist vignette box
      let wrapped = false;
      if (w.x > 0.98) {
        w.x = 0.05;
        w.y = 0.44 + ((i * 0.13 + Math.abs(Math.sin(t))) % 0.4);
        wrapped = true;
      } else if (w.x < 0.02) {
        w.x = 0.95;
        w.y = 0.24 + ((i * 0.14) % 0.44);
        wrapped = true;
      }
      if (w.y < 0.14) {
        w.y = 0.76 - (i % 3) * 0.09;
        wrapped = true;
      } else if (w.y > 0.88) {
        w.y = 0.22 + (i % 3) * 0.08;
        wrapped = true;
      }

      w.heading = Math.atan2(w.vy, w.vx);

      if (wrapped) {
        for (let k = 0; k < WHALE_TRAIL_LENGTH; k++) {
          w.trailX[k] = w.x;
          w.trailY[k] = w.y;
        }
        w.trailHead = 0;
        w.trailCount = 1;
      } else {
        w.trailTimer += dt;
        if (w.trailTimer >= 0.028) {
          w.trailTimer = 0;
          w.trailHead = (w.trailHead + 1) % WHALE_TRAIL_LENGTH;
          w.trailX[w.trailHead] = w.x;
          w.trailY[w.trailHead] = w.y;
          if (w.trailCount < WHALE_TRAIL_LENGTH) {
            w.trailCount += 1;
          }
        }
      }
    }
  }

  private stepDrones(dt: number, t: number): void {
    const rx = this.sweepBeam.reticleX01;
    const ry = this.sweepBeam.reticleY01;

    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i];
      d.rotorAngle = (d.rotorAngle + dt * (this.phaseId === 'gamma-squeeze' ? 14.0 : 9.5)) % (Math.PI * 2);

      let goalX = d.homeX;
      let goalY = d.homeY;
      let tetherX = 0.5;
      let tetherY = 0.5;
      let targetShield = 0.15;

      if (this.phaseId === 'delta-hedge') {
        // Symmetric bid/ask market-maker drones holding Delta equilibrium line smoothly near 0.00
        const side = i < 3 ? -1 : 1;
        const lane = i % 3;
        goalX = 0.32 + lane * 0.18 + Math.sin(t * 1.4 + i) * 0.02;
        goalY = 0.5 + side * (0.11 + Math.sin(t * 1.8 + lane) * 0.018);
        tetherX = goalX;
        tetherY = 0.5;
        targetShield = 0.25;
      } else if (this.phaseId === 'gamma-squeeze') {
        // Rapid chase orbit tracking golden whale gamma impulse around the Call Wing reticle
        const angle = t * 1.9 + (i * Math.PI * 2) / DRONE_POOL_SIZE;
        const orbitRx = i < 3 ? 0.11 : 0.16;
        const orbitRy = i < 3 ? 0.13 : 0.19;
        goalX = clamp(rx + Math.cos(angle) * orbitRx, 0.26, 0.94);
        goalY = clamp(ry + Math.sin(angle) * orbitRy, 0.16, 0.84);
        tetherX = rx;
        tetherY = ry;
        targetShield = 0.45;
      } else if (this.phaseId === 'vol-shock') {
        // Protective curved Vega-shield phalanx guarding left Put Skew crash corridor
        const arcAngle = -1.15 + (i / (DRONE_POOL_SIZE - 1)) * 2.3;
        goalX = clamp(rx - 0.06 + Math.cos(arcAngle) * 0.13, 0.28, 0.9);
        goalY = clamp(ry + Math.sin(arcAngle) * 0.22, 0.18, 0.84);
        tetherX = rx;
        tetherY = ry;
        targetShield = 0.96;
      } else {
        // Alpha Locked: crisp diamond-escort symmetry crowning the Sharpe-verified pinnacle
        const ringAngle = t * 0.75 + (i * Math.PI * 2) / DRONE_POOL_SIZE;
        goalX = clamp(rx + Math.cos(ringAngle) * 0.125, 0.3, 0.92);
        goalY = clamp(ry + Math.sin(ringAngle) * 0.145, 0.18, 0.82);
        tetherX = rx;
        tetherY = ry;
        targetShield = 0.65;
      }

      d.targetX = goalX;
      d.targetY = goalY;
      d.tetherX = expApproach(d.tetherX, tetherX, 6.0, dt);
      d.tetherY = expApproach(d.tetherY, tetherY, 6.0, dt);

      const prevX = d.x;
      const prevY = d.y;
      d.x = expApproach(d.x, goalX, 4.8, dt);
      d.y = expApproach(d.y, goalY, 4.8, dt);
      d.vx = (d.x - prevX) / Math.max(0.001, dt);
      d.vy = (d.y - prevY) / Math.max(0.001, dt);
      if (Math.hypot(d.vx, d.vy) > 0.004) {
        d.heading = Math.atan2(d.vy, d.vx);
      }
      d.shieldArcAlpha = expApproach(d.shieldArcAlpha, targetShield, 5.0, dt);
      d.intensity = expApproach(d.intensity, 0.92, 4.0, dt);
    }
  }

  private stepShockwaves(dt: number, t: number): void {
    const spawnCadence =
      this.phaseId === 'gamma-squeeze'
        ? 0.58
        : this.phaseId === 'vol-shock'
          ? 0.75
          : this.phaseId === 'alpha-locked'
            ? 1.15
            : 1.35;

    this.shockwaveSpawnTimer += dt;
    if (this.shockwaveSpawnTimer >= spawnCadence) {
      this.shockwaveSpawnTimer = 0;
      if (this.phaseId === 'gamma-squeeze') {
        const w = this.whales[Math.floor(t * 2) % 2 === 0 ? 0 : 4];
        this.spawnShockwave(w.x, w.y, 0.18, 0.14, 'gold', 2.4);
      } else if (this.phaseId === 'vol-shock') {
        this.spawnShockwave(
          this.sweepBeam.reticleX01,
          this.sweepBeam.reticleY01,
          0.2,
          0.13,
          'amber',
          2.2,
        );
      } else if (this.phaseId === 'alpha-locked') {
        this.spawnShockwave(
          this.sweepBeam.reticleX01,
          this.sweepBeam.reticleY01,
          0.16,
          0.095,
          'emerald',
          2.0,
        );
      } else {
        this.spawnShockwave(
          this.sweepBeam.reticleX01,
          this.sweepBeam.reticleY01,
          0.13,
          0.085,
          'cyan',
          1.7,
        );
      }
    }

    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      sw.radius += sw.speed * dt;
      const prog = sw.radius / Math.max(0.001, sw.maxRadius);
      sw.alpha = Math.max(0, (1 - prog) * (1 - prog * 0.25));
      if (prog >= 1.0) {
        sw.active = false;
      }
    }
  }

  public getSnapshot(): Readonly<QuantDirectorSnapshot> {
    return this.snapshotView;
  }
}
