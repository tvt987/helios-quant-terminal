import { describe, expect, it } from 'vitest';
import {
  DRONE_POOL_SIZE,
  QUANT_ACTIVITY_PHASES,
  QuantActivityDirector,
  SHOCKWAVE_POOL_SIZE,
  WHALE_POOL_SIZE,
} from '../quantActivityDirector';

const EMOJI_OR_DINGBAT_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

describe('Wave 18 QuantActivityDirector Living World Choreography Engine', () => {
  it('defines all 4 bilingual phases with valid linked WebGL2 regimes, UVs, and zero emojis', () => {
    expect(QUANT_ACTIVITY_PHASES).toHaveLength(4);
    expect(QUANT_ACTIVITY_PHASES.map((p) => p.id)).toEqual([
      'delta-hedge',
      'gamma-squeeze',
      'vol-shock',
      'alpha-locked',
    ]);
    expect(QUANT_ACTIVITY_PHASES.map((p) => p.labelEn)).toEqual([
      'Delta Hedge',
      'Gamma Squeeze',
      'Vol Shock',
      'Alpha Locked',
    ]);
    expect(QUANT_ACTIVITY_PHASES.map((p) => p.labelVi)).toEqual([
      'Phòng Hộ Delta Tự Động',
      'Sóng Đẩy Gamma Đột Biến',
      'Cú Sốc Biến Động VIX',
      'Khóa Biên Lợi Nhuận Alpha',
    ]);

    for (const phase of QUANT_ACTIVITY_PHASES) {
      expect(phase.targetUv[0]).toBeGreaterThanOrEqual(0);
      expect(phase.targetUv[0]).toBeLessThanOrEqual(1);
      expect(phase.targetUv[1]).toBeGreaterThanOrEqual(0);
      expect(phase.targetUv[1]).toBeLessThanOrEqual(1);

      for (const text of [
        phase.labelEn,
        phase.labelVi,
        phase.badgeEn,
        phase.badgeVi,
        phase.headlineEn,
        phase.headlineVi,
      ]) {
        expect(EMOJI_OR_DINGBAT_RE.test(text)).toBe(false);
      }
    }
  });

  it('pre-allocates fixed actor pools and clamps oversized or invalid dt to <= 0.05s', () => {
    const dir = new QuantActivityDirector({ initialPhase: 'delta-hedge', autoCycle: true });
    const snap0 = dir.getSnapshot();
    expect(snap0.whales).toHaveLength(WHALE_POOL_SIZE);
    expect(snap0.drones).toHaveLength(DRONE_POOL_SIZE);
    expect(snap0.shockwaves).toHaveLength(SHOCKWAVE_POOL_SIZE);

    // Invalid or huge frame deltas must never produce NaN or exceed 0.05s advance
    expect(dir.step(Number.NaN)).toBe(false);
    expect(dir.step(-0.5)).toBe(false);
    expect(dir.getSnapshot().totalTimeSec).toBe(0);

    dir.step(12.5);
    const snapAfterHuge = dir.getSnapshot();
    expect(snapAfterHuge.totalTimeSec).toBeCloseTo(0.05, 6);

    for (const w of snapAfterHuge.whales) {
      expect(Number.isFinite(w.x)).toBe(true);
      expect(Number.isFinite(w.y)).toBe(true);
      expect(w.x).toBeGreaterThanOrEqual(0);
      expect(w.x).toBeLessThanOrEqual(1);
    }
    for (const d of snapAfterHuge.drones) {
      expect(Number.isFinite(d.x)).toBe(true);
      expect(Number.isFinite(d.y)).toBe(true);
    }
  });

  it('supports manual phase transitions, nextPhase wrap-around, and Auto-Cycle toggling', () => {
    const dir = new QuantActivityDirector({
      initialPhase: 'delta-hedge',
      autoCycle: true,
      cycleDurationSec: 4.0,
    });

    // Auto-cycle advances cleanly after 4.0s (80 clamped steps of 0.05s)
    let advanced = false;
    for (let i = 0; i < 81; i++) {
      if (dir.step(0.05)) {
        advanced = true;
        break;
      }
    }
    expect(advanced).toBe(true);
    expect(dir.getPhaseId()).toBe('gamma-squeeze');

    // Manual selection with pauseAutoCycle stops automatic advancement
    dir.selectPhase('vol-shock', { pauseAutoCycle: true });
    expect(dir.getPhaseId()).toBe('vol-shock');
    expect(dir.isAutoCycleEnabled()).toBe(false);

    for (let i = 0; i < 120; i++) {
      expect(dir.step(0.05)).toBe(false);
    }
    expect(dir.getPhaseId()).toBe('vol-shock');

    // nextPhase wraps from alpha-locked back to delta-hedge
    dir.nextPhase();
    expect(dir.getPhaseId()).toBe('alpha-locked');
    dir.nextPhase();
    expect(dir.getPhaseId()).toBe('delta-hedge');

    // Toggle autoCycle back on
    expect(dir.toggleAutoCycle()).toBe(true);
    expect(dir.isAutoCycleEnabled()).toBe(true);
  });

  it('drives distinct strategist mood, Greeks convergence, whale sweeps, and drone shields per phase', () => {
    const dir = new QuantActivityDirector({ initialPhase: 'delta-hedge', autoCycle: false });

    // Phase 1: Delta Hedge holds netDelta near 0.00
    for (let i = 0; i < 60; i++) dir.step(0.05);
    const deltaSnap = dir.getSnapshot();
    expect(Math.abs(deltaSnap.strategist.netDelta)).toBeLessThan(0.05);
    expect(deltaSnap.strategist.mood).toBe('focused');

    // Phase 2: Gamma Squeeze boosts gammaImpulse, golden sweep beam, whale surge & active shockwaves
    dir.selectPhase('gamma-squeeze', { pauseAutoCycle: true });
    for (let i = 0; i < 60; i++) dir.step(0.05);
    const gammaSnap = dir.getSnapshot();
    expect(gammaSnap.strategist.mood).toBe('alert-bullish');
    expect(gammaSnap.strategist.gammaImpulse).toBeGreaterThan(0.82);
    expect(gammaSnap.sweepBeam.tone).toBe('gold');
    expect(gammaSnap.whales[0].intensity).toBeGreaterThan(0.85);
    expect(gammaSnap.shockwaves.some((s) => s.active && s.tone === 'gold')).toBe(true);

    // Phase 3: Vol Shock activates Vega shield & drone defensive shield arcs
    dir.selectPhase('vol-shock', { pauseAutoCycle: true });
    for (let i = 0; i < 60; i++) dir.step(0.05);
    const shockSnap = dir.getSnapshot();
    expect(shockSnap.strategist.mood).toBe('defensive');
    expect(shockSnap.strategist.vegaShield).toBeGreaterThan(0.85);
    expect(shockSnap.strategist.browLift).toBeLessThan(0);
    expect(shockSnap.drones.every((d) => d.shieldArcAlpha > 0.7)).toBe(true);

    // Phase 4: Alpha Locked locks high Sharpe ratio with triumphant strategist smile
    dir.selectPhase('alpha-locked', { pauseAutoCycle: true });
    for (let i = 0; i < 60; i++) dir.step(0.05);
    const alphaSnap = dir.getSnapshot();
    expect(alphaSnap.strategist.mood).toBe('triumphant');
    expect(alphaSnap.strategist.sharpeRatio).toBeGreaterThan(3.25);
    expect(alphaSnap.strategist.mouthSmile).toBeGreaterThan(0.75);
    expect(alphaSnap.sweepBeam.tone).toBe('emerald');
  });
});
