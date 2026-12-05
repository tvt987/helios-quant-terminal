/**
 * TVT Wave 13 — SRE Chaos & Exact HDR-Histogram SLO Engine (< 5 kB gz)
 *
 * Pure integer bitwise Gil Tene HDR logarithmic latency histogram (`0 .. 60,000,000 us`,
 * `<= 0.78125%` relative quantization error, 2,560 `BigUint64Array` buckets, ZERO `Math.log`
 * bucket drift, UINT64 overflow-safe atomic merge, exact BigInt ranks & PPM burn-rate math)
 * paired with a deterministic `SplitMix32` 4-vector SRE Chaos Injector and exact integer-ms MTTR.
 */

export interface ChaosFaultConfig {
  baseLatencyUs: number;
  jitterUs: number;
  packetLossRate: number;
  maxRetries: number;
  retryTimeoutUs: number;
  networkPartitionActive: boolean;
  partitionBlastPct: number;
  thermalThrottlePct: number;
  noisyNeighborIntensity: number;
}

export interface SloPolicy {
  sloTarget: number;
  latencyBudgetUs: number;
  windowHours: number;
}

export type BurnAlertSeverity = 'OK' | 'TICKET_2X' | 'PAGE_6X' | 'CRITICAL_14.4X';

export interface HdrPercentileSnapshot {
  readonly totalCount: bigint;
  readonly minUs: number;
  readonly meanUs: number;
  readonly p50Us: number;
  readonly p95Us: number;
  readonly p99Us: number;
  readonly p999Us: number;
  readonly maxUs: number;
}

export interface SloBurnAndMttrSnapshot {
  readonly totalRequests: bigint;
  readonly badRequests: bigint;
  readonly failedRequests: bigint;
  readonly latencyBreaches: bigint;
  readonly sloTarget: number;
  readonly errorBudget: number;
  readonly observedErrorRate: number;
  readonly burnRate: number;
  readonly errorBudgetRemainingPct: number;
  readonly timeToExhaustionHours: number | null;
  readonly alertSeverity: BurnAlertSeverity;
  readonly outageActive: boolean;
  readonly activeOutageMs: number;
  readonly resolvedIncidents: number;
  readonly totalDowntimeMs: number;
  readonly mttrMs: number;
  readonly latency: HdrPercentileSnapshot;
}

export const HDR_MAX_LATENCY_US = 60_000_000;
const SUB_BUCKET_HALF_BITS = 7;
const SUB_BUCKET_COUNT = 256;
const MAX_BUCKET_INDEX = 18;
export const HDR_SLOT_COUNT = (MAX_BUCKET_INDEX << SUB_BUCKET_HALF_BITS) + SUB_BUCKET_COUNT; // 2,560
const UINT64_MAX = 0xffff_ffff_ffff_ffffn;

function clampFinite(v: unknown, fallback: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return v < lo ? lo : v > hi ? hi : v;
}

function clampSlotIdx(idx: number): number {
  if (typeof idx !== 'number' || !Number.isFinite(idx) || idx <= 0) return 0;
  const t = Math.trunc(idx);
  return t >= HDR_SLOT_COUNT ? HDR_SLOT_COUNT - 1 : t;
}

/** Pure integer bitwise value -> HDR bucket slot (0..2559), ZERO Math.log floating-point drift! */
export function hdrValueToIndex(usInt: number): number {
  const v = usInt < 0 ? 0 : usInt > HDR_MAX_LATENCY_US ? HDR_MAX_LATENCY_US : usInt | 0;
  if (v < SUB_BUCKET_COUNT) return v;
  const msb = 31 - Math.clz32(v);
  const bucket = msb - SUB_BUCKET_HALF_BITS;
  const sub = v >>> bucket;
  return (bucket << SUB_BUCKET_HALF_BITS) + sub;
}

/** Exact upper-equivalent integer microseconds in [0, HDR_MAX_LATENCY_US] for clamped slot `idx`. */
export function hdrIndexToHighestUs(idx: number): number {
  const i = clampSlotIdx(idx);
  if (i < SUB_BUCKET_COUNT) return i;
  const bucket = (i >>> SUB_BUCKET_HALF_BITS) - 1;
  const sub = (i & 127) + 128;
  return Math.min(HDR_MAX_LATENCY_US, ((sub + 1) << bucket) - 1);
}

/** Exact lower-equivalent integer microseconds in [0, HDR_MAX_LATENCY_US] for clamped slot `idx`. */
export function hdrIndexToLowestUs(idx: number): number {
  const i = clampSlotIdx(idx);
  if (i < SUB_BUCKET_COUNT) return i;
  const bucket = (i >>> SUB_BUCKET_HALF_BITS) - 1;
  const sub = (i & 127) + 128;
  return Math.min(HDR_MAX_LATENCY_US, sub << bucket);
}

export class HdrLatencyHistogram {
  private readonly counts = new BigUint64Array(HDR_SLOT_COUNT);
  private totalCount = 0n;
  private sumUs = 0n;
  private minUs = HDR_MAX_LATENCY_US;
  private maxUs = 0;

  /** Records `count` integer samples at `latencyUs`. Rejects NaN, ±Infinity, < 0, count < 1, or uint64 overflow. */
  recordUs(latencyUs: number, count = 1): boolean {
    if (typeof latencyUs !== 'number' || !Number.isFinite(latencyUs) || latencyUs < 0) return false;
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 1) return false;
    const c = Math.min(1_000_000_000, Math.trunc(count));
    const clamped = latencyUs > HDR_MAX_LATENCY_US ? HDR_MAX_LATENCY_US : Math.round(latencyUs);
    const idx = hdrValueToIndex(clamped);
    const cBig = BigInt(c);
    if (UINT64_MAX - this.counts[idx] < cBig) return false;
    this.counts[idx] += cBig;
    this.totalCount += cBig;
    this.sumUs += BigInt(clamped) * cBig;
    if (clamped < this.minUs) this.minUs = clamped;
    if (clamped > this.maxUs) this.maxUs = clamped;
    return true;
  }

  /** Two-pass atomic associative merge; returns false WITHOUT mutating if any bucket would wrap uint64. */
  merge(other: HdrLatencyHistogram): boolean {
    const otherTotal = other.totalCount;
    if (otherTotal === 0n) return true;
    for (let i = 0; i < HDR_SLOT_COUNT; i++) {
      const oc = other.counts[i];
      if (oc > 0n && UINT64_MAX - this.counts[i] < oc) return false;
    }
    const otherSum = other.sumUs;
    const otherMin = other.minUs;
    const otherMax = other.maxUs;
    for (let i = 0; i < HDR_SLOT_COUNT; i++) {
      const oc = other.counts[i];
      if (oc > 0n) this.counts[i] += oc;
    }
    if (this.totalCount === 0n || otherMin < this.minUs) this.minUs = otherMin;
    if (otherMax > this.maxUs) this.maxUs = otherMax;
    this.totalCount += otherTotal;
    this.sumUs += otherSum;
    return true;
  }

  reset(): void {
    this.counts.fill(0n);
    this.totalCount = 0n;
    this.sumUs = 0n;
    this.minUs = HDR_MAX_LATENCY_US;
    this.maxUs = 0;
  }

  percentileUs(pct: number): number {
    if (this.totalCount === 0n) return 0;
    const p = clampFinite(pct, 0, 0, 100);
    if (p <= 0) return this.minUs;
    if (p >= 100) return this.maxUs;
    const pctPpm = BigInt(Math.round(p * 10_000));
    let targetRank = (this.totalCount * pctPpm + 999_999n) / 1_000_000n;
    if (targetRank < 1n) targetRank = 1n;
    if (targetRank > this.totalCount) targetRank = this.totalCount;

    let acc = 0n;
    for (let i = 0; i < HDR_SLOT_COUNT; i++) {
      const c = this.counts[i];
      if (c === 0n) continue;
      acc += c;
      if (acc >= targetRank) {
        const hi = hdrIndexToHighestUs(i);
        return hi < this.minUs ? this.minUs : hi > this.maxUs ? this.maxUs : hi;
      }
    }
    return this.maxUs;
  }

  getMeanUs(): number {
    if (this.totalCount === 0n) return 0;
    return Number((this.sumUs * 1000n) / this.totalCount) / 1000;
  }

  snapshot(): HdrPercentileSnapshot {
    if (this.totalCount === 0n) {
      return { totalCount: 0n, minUs: 0, meanUs: 0, p50Us: 0, p95Us: 0, p99Us: 0, p999Us: 0, maxUs: 0 };
    }
    return {
      totalCount: this.totalCount,
      minUs: this.minUs,
      meanUs: this.getMeanUs(),
      p50Us: this.percentileUs(50),
      p95Us: this.percentileUs(95),
      p99Us: this.percentileUs(99),
      p999Us: this.percentileUs(99.9),
      maxUs: this.maxUs,
    };
  }
}

export const DEFAULT_CHAOS_CONFIG: Readonly<ChaosFaultConfig> = {
  baseLatencyUs: 420,
  jitterUs: 180,
  packetLossRate: 0,
  maxRetries: 2,
  retryTimeoutUs: 4_500,
  networkPartitionActive: false,
  partitionBlastPct: 0,
  thermalThrottlePct: 0,
  noisyNeighborIntensity: 0,
};

export const DEFAULT_SLO_POLICY: Readonly<SloPolicy> = {
  sloTarget: 0.999,
  latencyBudgetUs: 2_500,
  windowHours: 720,
};

export class ChaosSloStressEngine {
  private readonly hist = new HdrLatencyHistogram();
  private rngState: number;
  private fault: ChaosFaultConfig;
  private slo: SloPolicy;
  private sloTargetPpm = 999_000;

  private totalRequests = 0n;
  private badRequests = 0n;
  private failedRequests = 0n;
  private latencyBreaches = 0n;

  private outageActive = false;
  private outageStartMs = 0n;
  private lastTsMs = 0n;
  private resolvedIncidents = 0;
  private totalDowntimeMs = 0n;

  constructor(seed = 0x20261205, slo?: Partial<SloPolicy>, fault?: Partial<ChaosFaultConfig>) {
    this.rngState = (Number.isFinite(seed) ? Math.trunc(seed) : 0x20261205) >>> 0;
    this.slo = { ...DEFAULT_SLO_POLICY };
    this.fault = { ...DEFAULT_CHAOS_CONFIG };
    if (slo) this.setSloPolicy(slo);
    if (fault) this.setChaosFaults(fault);
  }

  private nextUnit(): number {
    this.rngState = (this.rngState + 0x9e3779b9) >>> 0;
    let z = Math.imul(this.rngState ^ (this.rngState >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
  }

  setSloPolicy(patch: Partial<SloPolicy>): void {
    const rawTarget = clampFinite(patch.sloTarget, this.slo.sloTarget, 0.5, 0.999999);
    this.sloTargetPpm = Math.max(500_000, Math.min(999_999, Math.round(rawTarget * 1_000_000)));
    this.slo = {
      sloTarget: this.sloTargetPpm / 1_000_000,
      latencyBudgetUs: Math.round(clampFinite(patch.latencyBudgetUs, this.slo.latencyBudgetUs, 100, HDR_MAX_LATENCY_US)),
      windowHours: clampFinite(patch.windowHours, this.slo.windowHours, 1, 8760),
    };
  }

  setChaosFaults(patch: Partial<ChaosFaultConfig>): void {
    this.fault = {
      baseLatencyUs: clampFinite(patch.baseLatencyUs, this.fault.baseLatencyUs, 100, 10_000_000),
      jitterUs: clampFinite(patch.jitterUs, this.fault.jitterUs, 0, 5_000_000),
      packetLossRate: clampFinite(patch.packetLossRate, this.fault.packetLossRate, 0, 1),
      maxRetries: Math.round(clampFinite(patch.maxRetries, this.fault.maxRetries, 0, 5)),
      retryTimeoutUs: clampFinite(patch.retryTimeoutUs, this.fault.retryTimeoutUs, 500, 5_000_000),
      networkPartitionActive:
        typeof patch.networkPartitionActive === 'boolean' ? patch.networkPartitionActive : this.fault.networkPartitionActive,
      partitionBlastPct: clampFinite(patch.partitionBlastPct, this.fault.partitionBlastPct, 0, 1),
      thermalThrottlePct: clampFinite(patch.thermalThrottlePct, this.fault.thermalThrottlePct, 0, 0.95),
      noisyNeighborIntensity: clampFinite(patch.noisyNeighborIntensity, this.fault.noisyNeighborIntensity, 0, 1),
    };
  }

  getChaosFaults(): Readonly<ChaosFaultConfig> {
    return this.fault;
  }

  getSloPolicy(): Readonly<SloPolicy> {
    return this.slo;
  }

  markOutageStart(tsMs: number): boolean {
    if (typeof tsMs !== 'number' || !Number.isFinite(tsMs) || tsMs < 0) return false;
    const t = BigInt(Math.round(Math.min(1e15, tsMs)));
    if (t < this.lastTsMs) return false;
    this.lastTsMs = t;
    if (!this.outageActive) {
      this.outageActive = true;
      this.outageStartMs = t;
      return true;
    }
    return false;
  }

  /** Rejects stale/non-finite/negative recovery timestamps (< outageStartMs) without corrupting MTTR! */
  markOutageRecovered(tsMs: number): number {
    if (!this.outageActive || typeof tsMs !== 'number' || !Number.isFinite(tsMs) || tsMs < 0) return 0;
    const t = BigInt(Math.round(Math.min(1e15, tsMs)));
    if (t < this.outageStartMs) return 0;
    if (t > this.lastTsMs) this.lastTsMs = t;
    const dur = t - this.outageStartMs;
    this.outageActive = false;
    this.resolvedIncidents++;
    this.totalDowntimeMs += dur;
    return Number(dur);
  }

  recordObservation(latencyUs: number, failed: boolean): boolean {
    if (!this.hist.recordUs(latencyUs, 1)) return false;
    this.totalRequests += 1n;
    const clampedLat = latencyUs > HDR_MAX_LATENCY_US ? HDR_MAX_LATENCY_US : Math.round(latencyUs);
    const breached = clampedLat > this.slo.latencyBudgetUs;
    if (failed) this.failedRequests += 1n;
    if (breached) this.latencyBreaches += 1n;
    if (failed || breached) this.badRequests += 1n;
    return true;
  }

  simulateBatch(count: number, simTimestampMs: number): { batchBadRate: number; simulated: number } {
    const n = Math.min(250_000, Math.max(0, Math.trunc(clampFinite(count, 0, 0, 250_000))));
    const validTs = typeof simTimestampMs === 'number' && Number.isFinite(simTimestampMs) && simTimestampMs >= 0;
    const tsBig = validTs ? BigInt(Math.round(Math.min(1e15, simTimestampMs))) : this.lastTsMs;
    const effectiveTs = tsBig >= this.lastTsMs ? tsBig : this.lastTsMs;
    this.lastTsMs = effectiveTs;
    if (n === 0) return { batchBadRate: 0, simulated: 0 };

    const f = this.fault;
    const thermalMult = 1 / (1 - f.thermalThrottlePct * 0.85);
    const rho = f.noisyNeighborIntensity * 0.94;
    const queueScaleUs = rho > 0 ? (f.baseLatencyUs * rho) / (1 - rho) : 0;

    let batchBad = 0;
    for (let i = 0; i < n; i++) {
      if (f.networkPartitionActive && this.nextUnit() < f.partitionBlastPct) {
        this.recordObservation(Math.min(HDR_MAX_LATENCY_US, f.retryTimeoutUs * 3), true);
        batchBad++;
        continue;
      }
      let retries = 0,
        retryPenaltyUs = 0,
        droppedOut = false;
      while (f.packetLossRate > 0 && this.nextUnit() < f.packetLossRate) {
        retryPenaltyUs += f.retryTimeoutUs * (1 << retries);
        if (retries >= f.maxRetries) {
          droppedOut = true;
          break;
        }
        retries++;
      }
      const jitter = (this.nextUnit() * 2 - 1) * f.jitterUs;
      const computeUs = Math.max(50, (f.baseLatencyUs + jitter) * thermalMult);
      const queueUs = queueScaleUs > 0 ? -Math.log(Math.max(1e-9, 1 - this.nextUnit())) * queueScaleUs : 0;
      const totalUs = Math.min(HDR_MAX_LATENCY_US, Math.round(computeUs + queueUs + retryPenaltyUs));
      this.recordObservation(totalUs, droppedOut);
      if (droppedOut || totalUs > this.slo.latencyBudgetUs) batchBad++;
    }

    // Exact BigInt cross-multiplied 2x error-budget outage trigger (ZERO float drift!)
    const budgetPpm = BigInt(1_000_000 - this.sloTargetPpm);
    if (BigInt(batchBad) * 1_000_000n > BigInt(n) * budgetPpm * 2n) {
      if (!this.outageActive) this.markOutageStart(Number(effectiveTs));
    } else if (this.outageActive && effectiveTs >= this.outageStartMs) {
      this.markOutageRecovered(Number(effectiveTs));
    }
    return { batchBadRate: batchBad / n, simulated: n };
  }

  getSnapshot(): SloBurnAndMttrSnapshot {
    const errorBudgetPpm = BigInt(1_000_000 - this.sloTargetPpm);
    const errorBudget = Number(errorBudgetPpm) / 1_000_000;
    let observedErrorRate = 0,
      burnRate = 0,
      errorBudgetRemainingPct = 100;
    let alertSeverity: BurnAlertSeverity = 'OK';

    if (this.totalRequests > 0n) {
      observedErrorRate = Number((this.badRequests * 1_000_000_000n) / this.totalRequests) / 1e9;
      const burnMicro = (this.badRequests * 1_000_000_000_000n) / (this.totalRequests * errorBudgetPpm);
      burnRate = Number(burnMicro) / 1_000_000;
      errorBudgetRemainingPct = burnMicro >= 1_000_000n ? 0 : Number(1_000_000n - burnMicro) / 10_000;
      const lhs = this.badRequests * 10_000_000n;
      const rhsUnit = this.totalRequests * errorBudgetPpm;
      alertSeverity =
        lhs >= rhsUnit * 144n
          ? 'CRITICAL_14.4X'
          : lhs >= rhsUnit * 60n
            ? 'PAGE_6X'
            : lhs >= rhsUnit * 20n
              ? 'TICKET_2X'
              : 'OK';
    }

    const timeToExhaustionHours = burnRate <= 0 ? null : Math.max(0, this.slo.windowHours / burnRate);
    const activeOutageMs = this.outageActive ? Number(this.lastTsMs - this.outageStartMs) : 0;
    const mttrMs = this.resolvedIncidents === 0 ? 0 : Number(this.totalDowntimeMs) / this.resolvedIncidents;
    return {
      totalRequests: this.totalRequests,
      badRequests: this.badRequests,
      failedRequests: this.failedRequests,
      latencyBreaches: this.latencyBreaches,
      sloTarget: this.slo.sloTarget,
      errorBudget,
      observedErrorRate,
      burnRate,
      errorBudgetRemainingPct,
      timeToExhaustionHours,
      alertSeverity,
      outageActive: this.outageActive,
      activeOutageMs,
      resolvedIncidents: this.resolvedIncidents,
      totalDowntimeMs: Number(this.totalDowntimeMs),
      mttrMs,
      latency: this.hist.snapshot(),
    };
  }

  reset(): void {
    this.hist.reset();
    this.totalRequests = 0n;
    this.badRequests = 0n;
    this.failedRequests = 0n;
    this.latencyBreaches = 0n;
    this.outageActive = false;
    this.outageStartMs = 0n;
    this.lastTsMs = 0n;
    this.resolvedIncidents = 0;
    this.totalDowntimeMs = 0n;
  }
}
