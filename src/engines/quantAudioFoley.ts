import type { QuantActivityPhaseId } from './quantActivityDirector';
import type { OrderSide } from '../types/quant';

export type VolAlertKind = 'gamma-squeeze' | 'vol-shock';

export interface QuantAudioStateSnapshot {
  enabled: boolean;
  contextCreated: boolean;
  supported: boolean;
  suspended: boolean;
  bgPaused: boolean;
  documentHidden: boolean;
  externalPaused: boolean;
  disposed: boolean;
}

export interface QuantAudioFoleyOptions {
  /** Optional custom factory for deterministic unit testing without browser AudioContext. */
  audioContextFactory?: () => AudioContext | null;
  /** Minimum interval in ms between subtle tape-tick micro-pulses (default 950ms). */
  tapeTickCooldownMs?: number;
  /** Master output gain ceiling when unmuted (default 0.14 for tasteful institutional volume). */
  masterGainLevel?: number;
  /** Optional clock override for deterministic cooldown tests. */
  nowMs?: () => number;
}

interface AmbientNodes {
  humOscA: OscillatorNode;
  humOscB: OscillatorNode;
  lfoOsc: OscillatorNode;
  lfoDepth: GainNode;
  filter: BiquadFilterNode;
  bedGain: GainNode;
}

function defaultAudioContextFactory(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor =
    typeof AudioContext !== 'undefined'
      ? AudioContext
      : win.AudioContext ?? win.webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Wave 19H Opt-In Procedural Web Audio Institutional Quant Desk Foley Engine.
 * - Muted by default (zero AudioContext created until explicit user click).
 * - Pure Web Audio API synthesis: zero external files, zero network URLs, strict CSP-safe.
 * - Auto-silences instantaneously on `tvt:pause-bg-webgl`, `document.hidden`, Docs drawer open, or dispose().
 * - Safe silent no-op fallback if Web Audio API is unavailable.
 */
export class QuantAudioFoley {
  private readonly contextFactory: () => AudioContext | null;
  private readonly tapeTickCooldownMs: number;
  private readonly masterGainLevel: number;
  private readonly nowMs: () => number;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambient: AmbientNodes | null = null;

  private enabled = false;
  private supported = true;
  private bgPaused = false;
  private documentHidden = false;
  private externalPaused = false;
  private disposed = false;
  private listenersAttached = false;
  private lastTapeTickMs = -10_000;

  public constructor(options: QuantAudioFoleyOptions = {}) {
    this.contextFactory = options.audioContextFactory ?? defaultAudioContextFactory;
    this.tapeTickCooldownMs = Math.max(150, options.tapeTickCooldownMs ?? 950);
    this.masterGainLevel = clamp(options.masterGainLevel ?? 0.14, 0.02, 0.35);
    this.nowMs = options.nowMs ?? (() => Date.now());
    if (typeof document !== 'undefined') {
      this.documentHidden = Boolean(document.hidden);
    }
    this.attachLifecycleListeners();
  }

  public isEnabled(): boolean {
    return this.enabled && !this.disposed;
  }

  public isEffectivelyAudible(): boolean {
    return (
      !this.disposed &&
      this.enabled &&
      this.ctx !== null &&
      !this.bgPaused &&
      !this.documentHidden &&
      !this.externalPaused
    );
  }

  public getSnapshot(): QuantAudioStateSnapshot {
    return {
      enabled: this.enabled,
      contextCreated: this.ctx !== null,
      supported: this.supported,
      suspended: !this.isEffectivelyAudible(),
      bgPaused: this.bgPaused,
      documentHidden: this.documentHidden,
      externalPaused: this.externalPaused,
      disposed: this.disposed,
    };
  }

  /**
   * Opt-in activation (must be called inside a user interaction such as clicking the Sound pill).
   * Lazily instantiates the Web Audio graph only on first opt-in.
   */
  public enable(): boolean {
    if (this.disposed) return false;
    if (!this.ensureContext()) {
      this.enabled = false;
      return false;
    }
    this.enabled = true;
    this.syncAudioPowerState();
    return true;
  }

  public disable(): void {
    this.enabled = false;
    this.syncAudioPowerState();
  }

  public toggle(): boolean {
    if (this.disposed) return false;
    if (this.enabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  public setExternalPause(paused: boolean): void {
    const next = Boolean(paused);
    if (this.externalPaused === next) return;
    this.externalPaused = next;
    this.syncAudioPowerState();
  }

  /**
   * Crisp order-fill micro-pulse (institutional matching chime).
   */
  public playOrderFill(side: OrderSide, intensity = 1): void {
    if (!this.isEffectivelyAudible() || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const gainScale = clamp(intensity, 0.4, 1.3);

    // Primary harmonic match tone (Buy = crisp ascending fifth, Sell = crisp descending fourth)
    const freqs = side === 'buy' ? [880, 1318.51] : [783.99, 587.33];
    freqs.forEach((freq, idx) => {
      const start = now + idx * 0.036;
      this.scheduleTone({
        type: 'triangle',
        freqStart: freq,
        freqEnd: freq * (side === 'buy' ? 1.006 : 0.994),
        startTime: start,
        attackSec: 0.004,
        durationSec: 0.075,
        peakGain: (idx === 0 ? 0.28 : 0.22) * gainScale,
        filterFreqHz: 3200,
      });
    });

    // Ultra-crisp matching-engine micro-click transient
    this.scheduleTone({
      type: 'sine',
      freqStart: side === 'buy' ? 2349.32 : 1975.53,
      freqEnd: 1174.66,
      startTime: now,
      attackSec: 0.002,
      durationSec: 0.024,
      peakGain: 0.14 * gainScale,
      filterFreqHz: 4200,
    });
  }

  /**
   * Quiet rate-limited institutional tape-tick micro-pulse.
   */
  public playTapeTick(ofiDirection = 0): void {
    if (!this.isEffectivelyAudible() || !this.ctx || !this.masterGain) return;
    const nowWall = this.nowMs();
    if (nowWall - this.lastTapeTickMs < this.tapeTickCooldownMs) return;
    this.lastTapeTickMs = nowWall;

    const now = this.ctx.currentTime;
    const baseFreq = ofiDirection >= 0 ? 1760 : 1479.98;
    this.scheduleTone({
      type: 'sine',
      freqStart: baseFreq,
      freqEnd: baseFreq * 0.96,
      startTime: now,
      attackSec: 0.002,
      durationSec: 0.026,
      peakGain: 0.075,
      filterFreqHz: 2900,
    });
  }

  /**
   * Vol-spike / gamma-squeeze alert shimmer.
   */
  public playVolAlert(kind: VolAlertKind): void {
    if (!this.isEffectivelyAudible() || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (kind === 'gamma-squeeze') {
      // Radiant golden harmonic shimmer arpeggio (C5 -> E5 -> G5 -> C6)
      const shimmerNotes = [523.25, 659.25, 783.99, 1046.5];
      shimmerNotes.forEach((freq, idx) => {
        this.scheduleTone({
          type: idx % 2 === 0 ? 'triangle' : 'sine',
          freqStart: freq,
          freqEnd: freq * 1.008,
          startTime: now + idx * 0.045,
          attackSec: 0.012,
          durationSec: 0.26,
          peakGain: 0.19 - idx * 0.02,
          filterFreqHz: 4600,
        });
      });
      return;
    }

    // Vol-shock: controlled dual-pulse VIX risk-radar shimmer (A4 + Eb5 tritone ping)
    const radarPulses = [
      { delay: 0, freq: 440, gain: 0.22 },
      { delay: 0.05, freq: 622.25, gain: 0.18 },
      { delay: 0.17, freq: 415.3, gain: 0.16 },
    ];
    for (const p of radarPulses) {
      this.scheduleTone({
        type: 'triangle',
        freqStart: p.freq,
        freqEnd: p.freq * 0.982,
        startTime: now + p.delay,
        attackSec: 0.008,
        durationSec: 0.2,
        peakGain: p.gain,
        filterFreqHz: 2200,
      });
    }
  }

  /**
   * Warm delta-hedged confirmation chord & phase-tailored transition foley.
   */
  public playPhaseTransition(phaseId: QuantActivityPhaseId): void {
    if (!this.isEffectivelyAudible() || !this.ctx || !this.masterGain) return;
    if (phaseId === 'gamma-squeeze') {
      this.playVolAlert('gamma-squeeze');
      return;
    }
    if (phaseId === 'vol-shock') {
      this.playVolAlert('vol-shock');
      return;
    }

    const now = this.ctx.currentTime;
    if (phaseId === 'alpha-locked') {
      // Warm institutional settlement confirmation chord (Cmaj7 bloom: C4, G4, B4, E5)
      const chord = [261.63, 392.0, 493.88, 659.25];
      chord.forEach((freq, idx) => {
        this.scheduleTone({
          type: 'sine',
          freqStart: freq,
          freqEnd: freq,
          startTime: now + idx * 0.028,
          attackSec: 0.03,
          durationSec: 0.44,
          peakGain: 0.16 - idx * 0.015,
          filterFreqHz: 2600,
        });
      });
      return;
    }

    // Default 'delta-hedge': warm balanced Delta-Neutral Dmaj9 confirmation chord (D4, A4, E5, F#5)
    const neutralChord = [293.66, 440.0, 659.25, 739.99];
    neutralChord.forEach((freq, idx) => {
      this.scheduleTone({
        type: 'sine',
        freqStart: freq,
        freqEnd: freq,
        startTime: now + idx * 0.022,
        attackSec: 0.025,
        durationSec: 0.36,
        peakGain: 0.15 - idx * 0.018,
        filterFreqHz: 2400,
      });
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;
    this.detachLifecycleListeners();

    if (this.ambient) {
      try {
        this.ambient.humOscA.stop();
        this.ambient.humOscB.stop();
        this.ambient.lfoOsc.stop();
        this.ambient.humOscA.disconnect();
        this.ambient.humOscB.disconnect();
        this.ambient.lfoOsc.disconnect();
        this.ambient.lfoDepth.disconnect();
        this.ambient.filter.disconnect();
        this.ambient.bedGain.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      this.ambient = null;
    }

    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }

    if (this.ctx) {
      const toClose = this.ctx;
      this.ctx = null;
      try {
        const res = toClose.close();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore close errors
      }
    }
  }

  private ensureContext(): boolean {
    if (this.ctx) return true;
    let created: AudioContext | null = null;
    try {
      created = this.contextFactory();
    } catch {
      created = null;
    }
    if (!created) {
      this.supported = false;
      return false;
    }

    try {
      const masterGain = created.createGain();
      masterGain.gain.setValueAtTime(0.0001, created.currentTime);
      masterGain.connect(created.destination);

      this.ctx = created;
      this.masterGain = masterGain;
      this.startAmbientBed(created, masterGain);
      return true;
    } catch {
      this.supported = false;
      this.ctx = null;
      this.masterGain = null;
      return false;
    }
  }

  /**
   * Quiet Bloomberg-suite institutional ambient bed (warm 58Hz + 116Hz low-pass floor tone).
   */
  private startAmbientBed(ctx: AudioContext, destination: GainNode): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(190, ctx.currentTime);
    filter.Q.setValueAtTime(0.7, ctx.currentTime);

    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.11, ctx.currentTime);

    const humOscA = ctx.createOscillator();
    humOscA.type = 'sine';
    humOscA.frequency.setValueAtTime(58, ctx.currentTime);

    const humOscB = ctx.createOscillator();
    humOscB.type = 'triangle';
    humOscB.frequency.setValueAtTime(116, ctx.currentTime);

    // Subtle slow breathing LFO on filter cutoff (0.16 Hz)
    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.setValueAtTime(0.16, ctx.currentTime);

    const lfoDepth = ctx.createGain();
    lfoDepth.gain.setValueAtTime(28, ctx.currentTime);

    lfoOsc.connect(lfoDepth);
    lfoDepth.connect(filter.frequency);

    humOscA.connect(filter);
    humOscB.connect(filter);
    filter.connect(bedGain);
    bedGain.connect(destination);

    humOscA.start();
    humOscB.start();
    lfoOsc.start();

    this.ambient = {
      humOscA,
      humOscB,
      lfoOsc,
      lfoDepth,
      filter,
      bedGain,
    };
  }

  private scheduleTone(params: {
    type: OscillatorType;
    freqStart: number;
    freqEnd: number;
    startTime: number;
    attackSec: number;
    durationSec: number;
    peakGain: number;
    filterFreqHz: number;
  }): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;

    try {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      osc.type = params.type;
      osc.frequency.setValueAtTime(params.freqStart, params.startTime);
      if (params.freqEnd !== params.freqStart) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(20, params.freqEnd),
          params.startTime + params.durationSec,
        );
      }

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(params.filterFreqHz, params.startTime);

      env.gain.setValueAtTime(0.0001, params.startTime);
      env.gain.linearRampToValueAtTime(
        Math.max(0.001, params.peakGain),
        params.startTime + params.attackSec,
      );
      env.gain.exponentialRampToValueAtTime(
        0.0001,
        params.startTime + params.durationSec,
      );

      osc.connect(filter);
      filter.connect(env);
      env.connect(master);

      osc.start(params.startTime);
      osc.stop(params.startTime + params.durationSec + 0.02);
      osc.onended = () => {
        try {
          osc.disconnect();
          filter.disconnect();
          env.disconnect();
        } catch {
          // Ignore teardown errors
        }
      };
    } catch {
      // Never throw inside audio scheduling
    }
  }

  private syncAudioPowerState(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    const audible = this.isEffectivelyAudible();

    try {
      if (typeof master.gain.cancelScheduledValues === 'function') {
        master.gain.cancelScheduledValues(now);
      }
      if (audible) {
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          const res = ctx.resume();
          if (res && typeof res.catch === 'function') res.catch(() => {});
        }
        master.gain.setTargetAtTime(this.masterGainLevel, now, 0.035);
      } else {
        master.gain.setTargetAtTime(0.0001, now, 0.015);
        if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
          const res = ctx.suspend();
          if (res && typeof res.catch === 'function') res.catch(() => {});
        }
      }
    } catch {
      // Safe no-op on restricted audio contexts
    }
  }

  private readonly onVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    this.documentHidden = Boolean(document.hidden);
    this.syncAudioPowerState();
  };

  private readonly onPauseBgWebgl = (ev: Event): void => {
    const detail = (ev as CustomEvent<{ paused?: boolean } | boolean>).detail;
    if (typeof detail === 'boolean') {
      this.bgPaused = detail;
    } else if (detail && typeof detail.paused === 'boolean') {
      this.bgPaused = detail.paused;
    } else {
      this.bgPaused = true;
    }
    this.syncAudioPowerState();
  };

  private attachLifecycleListeners(): void {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('tvt:pause-bg-webgl', this.onPauseBgWebgl);
    }
  }

  private detachLifecycleListeners(): void {
    if (!this.listenersAttached) return;
    this.listenersAttached = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('tvt:pause-bg-webgl', this.onPauseBgWebgl);
    }
  }
}
