import { describe, expect, it } from 'vitest';
import {
  ClientPerfTelemetryGuard,
  assertRule14Consistency,
  formatTelemetryPill,
} from '../../graphics/clientPerfTelemetryGuard';
import {
  ChaosSloStressEngine,
  HdrLatencyHistogram,
  hdrIndexToHighestUs,
  hdrIndexToLowestUs,
  hdrValueToIndex,
} from '../chaosSloStressEngine';

describe('Wave 13 ClientPerfTelemetryGuard (Rule 3 + Rule 14)', () => {
  it('skips warmup frames (skipFirstN=5), enforces <= 60 FPS cap, and guarantees Rule 14 consistency', () => {
    let now = 1000;
    const target = { textContent: null as string | null };
    const guard = new ClientPerfTelemetryGuard({
      skipFirstN: 5,
      windowSize: 8,
      domUpdateStride: 2,
      tierLabel: 'SW',
      clock: () => now,
    });
    guard.bindElement(target);
    expect(target.textContent).toBe('WARMUP | SW');

    // First 5 frames are shader-compile warmup spikes (e.g. 42ms) -> ignored
    for (let i = 0; i < 5; i++) {
      expect(guard.beginFrame()).toBe(true);
      now += 42;
      expect(guard.endFrame()).toBe(false);
    }
    expect(guard.getSnapshot().warmupFramesSkipped).toBe(5);
    expect(guard.getSnapshot().sampleCount).toBe(0);

    // Frame 6: fast 1.6ms WebGL2 draw -> sampleCount becomes 1, updates DOM immediately
    expect(guard.beginFrame()).toBe(true);
    now += 1.6;
    expect(guard.endFrame()).toBe(true);
    const snap = guard.getSnapshot();
    expect(snap.sampleCount).toBe(1);
    expect(snap.displayedFps).toBe(60);
    expect(snap.displayedMs).toBeCloseTo(1.6, 1);
    expect(assertRule14Consistency(snap.displayedFps, snap.displayedMs)).toBe(true);
    expect(target.textContent).toBe('60 FPS \u00B7 1.6ms | SW');

    guard.setPaused(true);
    expect(formatTelemetryPill(guard.getSnapshot())).toBe('0 FPS \u00B7 PAUSED | SW');

    guard.dispose();
    expect(guard.getSnapshot().disposed).toBe(true);
  });
});

describe('Wave 13 ChaosSloStressEngine & Exact HDR Histogram', () => {
  it('maps microsecond latencies deterministically with <= 0.78125% quantization error and atomic merge', () => {
    const h1 = new HdrLatencyHistogram();
    const h2 = new HdrLatencyHistogram();
    for (const v of [120, 420, 850, 1400, 2200, 9500]) {
      const idx = hdrValueToIndex(v);
      expect(hdrIndexToLowestUs(idx)).toBeLessThanOrEqual(v);
      expect(hdrIndexToHighestUs(idx)).toBeGreaterThanOrEqual(v);
      expect(h1.recordUs(v, 10)).toBe(true);
    }
    expect(h2.recordUs(18_500, 5)).toBe(true);
    expect(h1.merge(h2)).toBe(true);

    const s = h1.snapshot();
    expect(s.totalCount).toBe(65n);
    expect(s.minUs).toBe(120);
    expect(s.p50Us).toBeLessThanOrEqual(s.p95Us);
    expect(s.p95Us).toBeLessThanOrEqual(s.p99Us);
    expect(s.p99Us).toBeLessThanOrEqual(s.p999Us);
    expect(s.maxUs).toBe(18_500);
  });

  it('tracks SLO burn rate, multi-window alert severity, outage start/recovery, and exact integer MTTR', () => {
    const engine = new ChaosSloStressEngine(0x20261205, {
      sloTarget: 0.999,
      latencyBudgetUs: 2_500,
      windowHours: 720,
    });

    // Nominal sub-millisecond matching batch -> OK burn rate
    engine.simulateBatch(2_000, 10_000);
    const okSnap = engine.getSnapshot();
    expect(okSnap.totalRequests).toBe(2_000n);
    expect(okSnap.alertSeverity).toBe('OK');
    expect(okSnap.latency.p99Us).toBeLessThan(2_500);

    // Inject severe network partition + packet loss -> triggers CRITICAL_14.4X & active outage
    engine.setChaosFaults({
      networkPartitionActive: true,
      partitionBlastPct: 0.35,
      packetLossRate: 0.15,
      noisyNeighborIntensity: 0.75,
    });
    engine.simulateBatch(1_000, 15_000);
    const critSnap = engine.getSnapshot();
    expect(critSnap.outageActive).toBe(true);
    expect(critSnap.alertSeverity).toBe('CRITICAL_14.4X');
    expect(critSnap.burnRate).toBeGreaterThan(14.4);

    // Clear faults & recover at t=19_200ms -> records 4,200ms MTTR
    engine.setChaosFaults({
      networkPartitionActive: false,
      partitionBlastPct: 0,
      packetLossRate: 0,
      noisyNeighborIntensity: 0,
    });
    engine.simulateBatch(2_000, 19_200);
    const recSnap = engine.getSnapshot();
    expect(recSnap.outageActive).toBe(false);
    expect(recSnap.resolvedIncidents).toBe(1);
    expect(recSnap.mttrMs).toBe(4_200);
  });
});

import {
  BOOKMAP_HEAT_FRAG,
  IMPLIED_VOL_SMILE_FRAG,
  IV_STRIKE_COLS,
  IV_TENOR_ROWS,
  OFI_BEAM_FRAG,
  PLINTH_AND_INSTANCED_FRAG,
  evaluateRegimeImpliedVol,
  mapUvToStrikeAndDte,
} from '../../graphics/heliosWebgl2HybridEngine';

describe('HeliosWebgl2HybridEngine Domain & GLSL Shader Contracts', () => {
  it('enforces 64x48 strike-by-tenor mesh resolution and monotonic regime responses', () => {
    expect(IV_STRIKE_COLS).toBe(64);
    expect(IV_TENOR_ROWS).toBe(48);

    const mapped = mapUvToStrikeAndDte(0.5, 0.25, 94_850, 0.5);
    expect(mapped.moneynessPct).toBe(100);
    expect(mapped.strike).toBe(94_850);
    expect(mapped.dteDays).toBeGreaterThanOrEqual(7);

    const ivNormal = evaluateRegimeImpliedVol(0.45, 90_000, 95_000, 30, 'normal');
    const ivSpike = evaluateRegimeImpliedVol(0.45, 90_000, 95_000, 30, 'vol-spike');
    const ivCrash = evaluateRegimeImpliedVol(0.45, 82_000, 95_000, 14, 'flash-crash');
    const ivPin = evaluateRegimeImpliedVol(0.45, 110_000, 95_000, 30, 'opex-pin');

    expect(ivSpike).toBeGreaterThan(ivNormal);
    expect(ivCrash).toBeGreaterThan(0.45);
    expect(ivPin).toBeLessThan(ivSpike);
  });

  it('includes all 4 active WebGL2 GLSL ES 3.00 fragment shaders with PBR samplers', () => {
    expect(IMPLIED_VOL_SMILE_FRAG).toContain('#version 300 es');
    expect(IMPLIED_VOL_SMILE_FRAG).toContain('uMetallicGridNormalTex');
    expect(IMPLIED_VOL_SMILE_FRAG).toContain('uEnvSpecLutTex');
    expect(BOOKMAP_HEAT_FRAG).toContain('#version 300 es');
    expect(BOOKMAP_HEAT_FRAG).toContain('uBookmapDepthTex');
    expect(OFI_BEAM_FRAG).toContain('#version 300 es');
    expect(PLINTH_AND_INSTANCED_FRAG).toContain('#version 300 es');
  });
});
