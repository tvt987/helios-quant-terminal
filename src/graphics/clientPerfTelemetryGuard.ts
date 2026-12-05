/** Wave 14 Zero-Dep Client Perf Telemetry Guard (Rule 3 + Rule 14, < 3 kB raw gz). */

export type RenderTierLabel = 'SW' | 'GPU' | string;
export interface TextContentTarget {
  textContent: string | null;
}

export interface TelemetryGuardOptions {
  skipFirstN?: number;
  windowSize?: number;
  domUpdateStride?: number;
  tierLabel?: RenderTierLabel;
  discontinuityMs?: number;
  clock?: () => number;
}

export interface PerfTelemetrySnapshot {
  displayedFps: number;
  displayedMs: number;
  rawAvgMs: number;
  sampleCount: number;
  totalFramesRecorded: number;
  warmupFramesSkipped: number;
  warmingUp: boolean;
  paused: boolean;
  disposed: boolean;
  tierLabel: string;
}

export interface StageMetricsPerfPatch {
  fpsRolling: number;
  frameMsAvg: number;
  warmupFramesSkipped: number;
  paused: boolean;
  disposed: boolean;
}

const DEFAULT_CLOCK = (): number =>
  typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now();

const clampInt = (v: unknown, fb: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.trunc(v))) : fb;

const sanitizeTier = (v: unknown): string => {
  const s = typeof v === 'string' ? v.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12) : '';
  return s || 'SW';
};

/** Pure Rule 3 + Rule 14 predicate: 0 <= fps <= 60 and fps <= min(60, ceil(1000 / max(0.1, ms))). */
export function assertRule14Consistency(displayedFps: number, displayedMs: number): boolean {
  if (
    typeof displayedFps !== 'number' ||
    typeof displayedMs !== 'number' ||
    !Number.isFinite(displayedFps) ||
    !Number.isFinite(displayedMs) ||
    displayedFps < 0 ||
    displayedFps > 60 ||
    displayedMs < 0
  ) {
    return false;
  }
  if (displayedMs === 0) return displayedFps === 0;
  return displayedFps <= Math.min(60, Math.ceil(1000 / Math.max(0.1, displayedMs)));
}

export function formatTelemetryPill(snap: Readonly<PerfTelemetrySnapshot>): string {
  if (snap.paused) return `0 FPS \u00B7 PAUSED | ${snap.tierLabel}`;
  if (snap.warmingUp || snap.sampleCount === 0) return `WARMUP | ${snap.tierLabel}`;
  return `${snap.displayedFps} FPS \u00B7 ${snap.displayedMs.toFixed(1)}ms | ${snap.tierLabel}`;
}

export class ClientPerfTelemetryGuard {
  private readonly skipFirstN: number;
  private readonly windowSize: number;
  private readonly domUpdateStride: number;
  private readonly discontinuityMs: number;
  private readonly clock: () => number;
  private readonly ring: Float32Array;
  private readonly snap: PerfTelemetrySnapshot;

  private head = 0;
  private count = 0;
  private frameOpen = false;
  private frameStartMs = 0;
  private boundEl: TextContentTarget | null = null;
  private strideCounter = 0;
  private lastDomFps = -1;
  private lastDomMsTenth = -1;
  private lastDomMode = -1;

  constructor(options: TelemetryGuardOptions = {}) {
    this.skipFirstN = clampInt(options.skipFirstN, 5, 0, 60);
    this.windowSize = clampInt(options.windowSize, 16, 1, 60);
    this.domUpdateStride = clampInt(options.domUpdateStride, 4, 1, 60);
    this.discontinuityMs =
      typeof options.discontinuityMs === 'number' &&
      Number.isFinite(options.discontinuityMs) &&
      options.discontinuityMs >= 50
        ? Math.min(options.discontinuityMs, 60_000)
        : 10_000;
    this.clock = typeof options.clock === 'function' ? options.clock : DEFAULT_CLOCK;
    this.ring = new Float32Array(this.windowSize);
    this.snap = {
      displayedFps: 0,
      displayedMs: 0,
      rawAvgMs: 0,
      sampleCount: 0,
      totalFramesRecorded: 0,
      warmupFramesSkipped: 0,
      warmingUp: this.skipFirstN > 0,
      paused: false,
      disposed: false,
      tierLabel: sanitizeTier(options.tierLabel),
    };
  }

  bindElement(el: TextContentTarget | null): void {
    if (this.snap.disposed) return;
    this.boundEl = el;
    this.lastDomMode = -1;
    this.flushDom(true);
  }

  unbindElement(): void {
    this.boundEl = null;
    this.lastDomMode = -1;
  }

  setTierLabel(tier: RenderTierLabel): void {
    if (this.snap.disposed) return;
    const next = sanitizeTier(tier);
    if (next !== this.snap.tierLabel) {
      this.snap.tierLabel = next;
      this.lastDomMode = -1;
      this.flushDom(true);
    }
  }

  setPaused(paused: boolean): void {
    if (this.snap.disposed) return;
    const next = Boolean(paused);
    this.frameOpen = false;
    if (this.snap.paused === next) return;
    this.snap.paused = next;
    if (next) this.snap.displayedFps = 0;
    else if (this.count > 0) this.recompute();
    this.flushDom(true);
  }

  beginFrame(nowMs?: number): boolean {
    if (this.snap.disposed || this.snap.paused) return false;
    const t = nowMs !== undefined ? nowMs : this.clock();
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) {
      this.frameOpen = false;
      return false;
    }
    this.frameStartMs = t;
    this.frameOpen = true;
    return true;
  }

  /** Zero-allocation hot path: exact O(windowSize) ring sum + Rule 14 quantized FPS derivation. */
  endFrame(nowMs?: number): boolean {
    if (this.snap.disposed || this.snap.paused || !this.frameOpen) return false;
    this.frameOpen = false;
    const t = nowMs !== undefined ? nowMs : this.clock();
    if (typeof t !== 'number' || !Number.isFinite(t) || t < this.frameStartMs) return false;
    const workMs = t - this.frameStartMs;
    if (!Number.isFinite(workMs) || workMs < 0 || workMs > this.discontinuityMs) return false;

    if (this.snap.warmupFramesSkipped < this.skipFirstN) {
      this.snap.warmupFramesSkipped += 1;
      this.snap.warmingUp = this.snap.warmupFramesSkipped < this.skipFirstN;
      return false;
    }

    this.snap.warmingUp = false;
    this.ring[this.head] = workMs;
    this.head = this.head + 1 >= this.windowSize ? 0 : this.head + 1;
    if (this.count < this.windowSize) this.count += 1;
    this.snap.sampleCount = this.count;
    this.snap.totalFramesRecorded += 1;

    this.recompute();

    this.strideCounter += 1;
    if (this.strideCounter >= this.domUpdateStride || this.snap.totalFramesRecorded === 1) {
      this.strideCounter = 0;
      this.flushDom(false);
    }
    return true;
  }

  getSnapshot(): Readonly<PerfTelemetrySnapshot> {
    return this.snap;
  }

  cloneSnapshot(): PerfTelemetrySnapshot {
    return { ...this.snap };
  }

  toStageMetricsPatch(): StageMetricsPerfPatch {
    return {
      fpsRolling: this.snap.displayedFps,
      frameMsAvg: this.snap.displayedMs,
      warmupFramesSkipped: this.snap.warmupFramesSkipped,
      paused: this.snap.paused,
      disposed: this.snap.disposed,
    };
  }

  reset(): void {
    if (this.snap.disposed) return;
    this.ring.fill(0);
    this.head = this.count = this.frameStartMs = this.strideCounter = 0;
    this.frameOpen = false;
    this.snap.displayedFps = this.snap.displayedMs = this.snap.rawAvgMs = 0;
    this.snap.sampleCount = this.snap.totalFramesRecorded = this.snap.warmupFramesSkipped = 0;
    this.snap.warmingUp = this.skipFirstN > 0;
    this.lastDomMode = -1;
    this.flushDom(true);
  }

  dispose(): void {
    if (this.snap.disposed) return;
    this.frameOpen = false;
    this.boundEl = null;
    this.snap.disposed = true;
    this.lastDomMode = -1;
  }

  private recompute(): void {
    let sum = 0;
    for (let i = 0; i < this.count; i += 1) sum += this.ring[i];
    const avgMs = sum / this.count;
    const msTenth = Math.max(1, Math.round(avgMs * 10));
    const displayedMs = msTenth / 10;
    const rawFps = 1000 / displayedMs;
    this.snap.rawAvgMs = avgMs;
    this.snap.displayedMs = displayedMs;
    this.snap.displayedFps = Math.max(0, Math.min(Math.min(60, Math.ceil(rawFps)), Math.round(rawFps)));
  }

  private flushDom(force: boolean): void {
    const el = this.boundEl;
    if (!el) return;
    const mode = this.snap.paused ? 2 : this.snap.warmingUp || this.count === 0 ? 0 : 1;
    const msTenth = Math.round(this.snap.displayedMs * 10);
    if (!force && mode === this.lastDomMode && this.snap.displayedFps === this.lastDomFps && msTenth === this.lastDomMsTenth) {
      return;
    }
    this.lastDomMode = mode;
    this.lastDomFps = this.snap.displayedFps;
    this.lastDomMsTenth = msTenth;
    el.textContent = formatTelemetryPill(this.snap);
  }
}
