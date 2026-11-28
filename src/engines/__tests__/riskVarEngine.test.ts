import { describe, expect, it } from 'vitest';
import {
  CORRELATION_MATRIX_5X5,
  CRISIS_SCENARIOS,
  DEFAULT_MC_PATHS,
  DEFAULT_MC_SEED,
  DEFAULT_RISK_WEIGHTS,
  RISK_INSTRUMENT_IDS,
  SABR_MONEYNESS_PCTS,
  buildSabrSmileSurface,
  choleskyDecompose,
  computeAutoDeleverageHedge,
  computeRiskVarEngine,
  computeSabrImpliedVol,
  createMulberry32,
  evaluateCrisisScenario,
  normalizeWeights,
} from '../riskVarEngine';
import type { CrisisScenarioId, HoldingHorizonDays } from '../../types/quant';

describe('Risk VaR/CVaR Historical-Shock Stress & SABR IV Smile Engine (v4.0)', () => {
  // -------------------------------------------------------------------------
  // 1. Cholesky Decomposition & Positive-Definiteness
  // -------------------------------------------------------------------------

  it('1. Cholesky factor L reconstructs the fixed 5x5 correlation matrix L*L^T = Sigma to < 1e-12', () => {
    const L = choleskyDecompose(CORRELATION_MATRIX_5X5);
    expect(L.length).toBe(5);
    for (let i = 0; i < 5; i++) {
      expect(L[i].length).toBe(5);
      expect(L[i][i]).toBeGreaterThan(0);
      for (let j = 0; j < 5; j++) {
        if (j > i) {
          expect(L[i][j]).toBe(0);
        }
        let reconstructed = 0;
        for (let k = 0; k < 5; k++) {
          reconstructed += L[i][k] * L[j][k];
        }
        expect(Math.abs(reconstructed - CORRELATION_MATRIX_5X5[i][j])).toBeLessThan(1e-12);
      }
    }
  });

  it('2. Cholesky rejects non-positive-definite correlation matrices', () => {
    const nonPd = [
      [1.0, 0.95, 0.95],
      [0.95, 1.0, -0.95],
      [0.95, -0.95, 1.0],
    ];
    expect(() => choleskyDecompose(nonPd)).toThrow(/positive-definite/i);
  });

  it('3. Cholesky rejects asymmetric matrices', () => {
    const asymmetric = [
      [1.0, 0.4],
      [0.1, 1.0],
    ];
    expect(() => choleskyDecompose(asymmetric)).toThrow(/symmetric/i);
  });

  // -------------------------------------------------------------------------
  // 2. Deterministic Seeded Repeatability & PRNG Parity
  // -------------------------------------------------------------------------

  it('4. Mulberry32 PRNG produces exact canonical bit-parity sequence for seed 20260401', () => {
    const rng = createMulberry32(DEFAULT_MC_SEED);
    const first3 = [rng(), rng(), rng()];
    expect(first3[0]).toBeCloseTo(0.465074717533, 10);
    expect(first3[1]).toBeCloseTo(0.817771123955, 10);
    expect(first3[2]).toBeCloseTo(0.194915237138, 10);
  });

  it('5. computeRiskVarEngine is 100% deterministic for identical seed and inputs', () => {
    const input = {
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1 as HoldingHorizonDays,
      leverage: 2.5,
      scenarioId: 'gfc-2008' as CrisisScenarioId,
      numPaths: DEFAULT_MC_PATHS,
      seed: DEFAULT_MC_SEED,
    };
    const r1 = computeRiskVarEngine(input);
    const r2 = computeRiskVarEngine(input);

    expect(r1.mcVar95Usd).toBe(r2.mcVar95Usd);
    expect(r1.mcVar99Usd).toBe(r2.mcVar99Usd);
    expect(r1.mcCvar99Usd).toBe(r2.mcCvar99Usd);
    expect(r1.parametricVar99Usd).toBe(r2.parametricVar99Usd);
    expect(r1.histogram).toEqual(r2.histogram);
    expect(r1.componentVar).toEqual(r2.componentVar);
  });

  it('6. Different Monte Carlo seeds alter empirical MC tail estimates while Parametric VaR remains invariant', () => {
    const base = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
      seed: 20260401,
    });
    const alt = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
      seed: 99991234,
    });
    expect(base.parametricVar99Usd).toBe(alt.parametricVar99Usd);
    expect(base.mcCvar99Usd).not.toBe(alt.mcCvar99Usd);
  });

  // -------------------------------------------------------------------------
  // 3. VaR / CVaR Mathematical Ordering, Euler Attribution & Histogram
  // -------------------------------------------------------------------------

  it('7. Satisfies strict ordering CVaR 99% >= VaR 99% >= VaR 95% > 0 across 1d, 5d, and 10d horizons', () => {
    for (const horizonDays of [1, 5, 10] as const) {
      const res = computeRiskVarEngine({
        weights: DEFAULT_RISK_WEIGHTS,
        portfolioNotionalUsd: 2_500_000,
        horizonDays,
        leverage: 2.5,
        scenarioId: 'gfc-2008',
      });
      expect(res.mcVar95Usd).toBeGreaterThan(0);
      expect(res.mcVar99Usd).toBeGreaterThanOrEqual(res.mcVar95Usd);
      expect(res.mcCvar99Usd).toBeGreaterThanOrEqual(res.mcVar99Usd);

      expect(res.parametricVar95Usd).toBeGreaterThan(0);
      expect(res.parametricVar99Usd).toBeGreaterThan(res.parametricVar95Usd);
      expect(res.parametricCvar99Usd).toBeGreaterThan(res.parametricVar99Usd);
    }
  });

  it('8. Exact Euler Component VaR sums strictly to Portfolio Parametric 99% VaR and shares sum to 100%', () => {
    const res = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 3_000_000,
      horizonDays: 5,
      leverage: 2.0,
      scenarioId: 'covid-2020',
    });
    const compSum = res.componentVar.reduce((acc, c) => acc + c.componentVar99Usd, 0);
    const shareSum = res.componentVar.reduce((acc, c) => acc + c.componentVarSharePct, 0);
    const mcCvarSum = res.componentVar.reduce((acc, c) => acc + c.mcCvar99ContribUsd, 0);

    expect(compSum).toBeCloseTo(res.parametricVar99Usd, 0);
    expect(shareSum).toBeCloseTo(100.0, 1);
    expect(mcCvarSum).toBeCloseTo(res.mcCvar99Usd, 0);
  });

  it('9. Multi-asset portfolio exhibits positive diversification benefit whereas single-asset has zero', () => {
    const multi = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });
    expect(multi.diversificationBenefitUsd).toBeGreaterThan(0);
    expect(multi.diversificationBenefitPct).toBeGreaterThan(5);

    const single = computeRiskVarEngine({
      weights: {
        'BTC-PERP': 100,
        'ETH-PERP': 0,
        VN30F1M: 0,
        'XAU-USD': 0,
        'NVDA-EQ': 0,
      },
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });
    expect(single.diversificationBenefitUsd).toBeCloseTo(0, 1);
    expect(single.diversificationBenefitPct).toBeCloseTo(0, 1);
  });

  it('10. Histogram bins conserve all 1,000 simulated paths and tag CVaR 99% & VaR 95% tail bins', () => {
    const res = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 2.5,
      scenarioId: 'gfc-2008',
      numPaths: 1000,
    });
    expect(res.histogram.length).toBe(28);
    const totalPaths = res.histogram.reduce((acc, bin) => acc + bin.count, 0);
    expect(totalPaths).toBe(1000);
    expect(res.histogram.some((b) => b.isCvarTail)).toBe(true);
    expect(res.histogram.some((b) => b.isVar95Tail)).toBe(true);
    for (const bin of res.histogram) {
      if (bin.isCvarTail) {
        expect(bin.isVar95Tail).toBe(true);
      }
    }
  });

  it('11. normalizeWeights handles arbitrary positive weights and gracefully falls back when all zero', () => {
    const norm = normalizeWeights({
      'BTC-PERP': 50,
      'ETH-PERP': 50,
      VN30F1M: 0,
      'XAU-USD': 100,
      'NVDA-EQ': 0,
    });
    expect(norm['BTC-PERP']).toBeCloseTo(0.25, 6);
    expect(norm['ETH-PERP']).toBeCloseTo(0.25, 6);
    expect(norm['XAU-USD']).toBeCloseTo(0.5, 6);
    expect(RISK_INSTRUMENT_IDS.reduce((s, id) => s + norm[id], 0)).toBeCloseTo(1.0, 10);

    const zeroFallback = normalizeWeights({
      'BTC-PERP': 0,
      'ETH-PERP': 0,
      VN30F1M: 0,
      'XAU-USD': 0,
      'NVDA-EQ': 0,
    });
    expect(RISK_INSTRUMENT_IDS.reduce((s, id) => s + zeroFallback[id], 0)).toBeCloseTo(1.0, 10);
  });

  // -------------------------------------------------------------------------
  // 4. Leverage, Notional & Holding-Horizon Scaling Invariants
  // -------------------------------------------------------------------------

  it('12. Leverage scaling linearly scales Parametric VaR, MC VaR 95/99, and MC CVaR 99', () => {
    const r1x = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_000_000,
      horizonDays: 1,
      leverage: 1.0,
      scenarioId: 'gfc-2008',
    });
    const r2x = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_000_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });
    const r4x = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_000_000,
      horizonDays: 1,
      leverage: 4.0,
      scenarioId: 'gfc-2008',
    });

    expect(r2x.parametricVar99Usd / r1x.parametricVar99Usd).toBeCloseTo(2.0, 3);
    expect(r4x.parametricVar99Usd / r1x.parametricVar99Usd).toBeCloseTo(4.0, 3);
    expect(r2x.mcVar95Usd / r1x.mcVar95Usd).toBeCloseTo(2.0, 3);
    expect(r2x.mcVar99Usd / r1x.mcVar99Usd).toBeCloseTo(2.0, 3);
    expect(r4x.mcCvar99Usd / r1x.mcCvar99Usd).toBeCloseTo(4.0, 3);
  });

  it('13. Notional scaling scales USD risk linearly while keeping % of equity constant', () => {
    const r1m = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 1_000_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });
    const r5m = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 5_000_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });

    expect(r5m.mcCvar99Usd / r1m.mcCvar99Usd).toBeCloseTo(5.0, 3);
    expect(r5m.mcVar99Pct).toBeCloseTo(r1m.mcVar99Pct, 2);
    expect(r5m.marginCallBufferPct).toBeCloseTo(r1m.marginCallBufferPct, 2);
  });

  it('14. Holding horizon scales VaR & CVaR strictly by sqrt(horizonDays)', () => {
    const d1 = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });
    const d5 = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 5,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });
    const d10 = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 10,
      leverage: 2.0,
      scenarioId: 'gfc-2008',
    });

    expect(d5.parametricVar99Usd / d1.parametricVar99Usd).toBeCloseTo(Math.sqrt(5), 3);
    expect(d10.parametricVar99Usd / d1.parametricVar99Usd).toBeCloseTo(Math.sqrt(10), 3);
    expect(d5.mcCvar99Usd / d1.mcCvar99Usd).toBeCloseTo(Math.sqrt(5), 3);
    expect(d10.mcCvar99Usd / d1.mcCvar99Usd).toBeCloseTo(Math.sqrt(10), 3);
  });

  it('15. Margin Call Buffer % monotonically decreases as leverage rises from 1x to 5x', () => {
    const buffers = [1.0, 2.0, 3.0, 4.0, 5.0].map(
      (lev) =>
        computeRiskVarEngine({
          weights: DEFAULT_RISK_WEIGHTS,
          portfolioNotionalUsd: 2_500_000,
          horizonDays: 5,
          leverage: lev,
          scenarioId: 'gfc-2008',
        }).marginCallBufferPct,
    );
    for (let i = 1; i < buffers.length; i++) {
      expect(buffers[i]).toBeLessThan(buffers[i - 1]);
    }
  });

  // -------------------------------------------------------------------------
  // 5. All 4 Historical Crisis Stress Scenarios
  // -------------------------------------------------------------------------

  it('16. Evaluates all 4 historical crisis presets with exact asset-level attribution', () => {
    const res = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 2.5,
      scenarioId: 'gfc-2008',
    });
    expect(res.allCrises.length).toBe(4);
    expect(res.allCrises.map((c) => c.scenarioId)).toEqual([
      'gfc-2008',
      'covid-2020',
      'rate-hike-2022',
      'vn30-flash-crash',
    ]);
    for (const crisis of res.allCrises) {
      const impactSum = crisis.assetImpacts.reduce(
        (acc, imp) => acc + imp.leveragedPnlUsd,
        0,
      );
      expect(impactSum).toBeCloseTo(crisis.pnlDrawdownUsd, 0);
    }
  });

  it('17. 2008 GFC scenario gives positive +18% Gold hedge P&L while equities drop -42%', () => {
    const norm = normalizeWeights(DEFAULT_RISK_WEIGHTS);
    const gfc = evaluateCrisisScenario(norm, 2_500_000, 2.5, 'gfc-2008');
    const gold = gfc.assetImpacts.find((a) => a.symbol === 'XAU-USD');
    const nvda = gfc.assetImpacts.find((a) => a.symbol === 'NVDA-EQ');
    expect(gold?.shockPct).toBe(18);
    expect(gold?.leveragedPnlUsd).toBeGreaterThan(0);
    expect(nvda?.shockPct).toBe(-42);
    expect(nvda?.leveragedPnlUsd).toBeLessThan(0);
    expect(gfc.verdict).toBe('LIQUIDATION BREACH');
  });

  it('18. 2020 COVID Liquidity Shock hits all 5 asset classes simultaneously', () => {
    const norm = normalizeWeights(DEFAULT_RISK_WEIGHTS);
    const covid = evaluateCrisisScenario(norm, 2_500_000, 2.5, 'covid-2020');
    expect(covid.assetImpacts.every((a) => a.leveragedPnlUsd < 0)).toBe(true);
    expect(covid.pnlDrawdownUsd).toBeLessThan(-1_500_000);
    expect(covid.verdict).toBe('LIQUIDATION BREACH');
  });

  it('19. 2022 Aggressive Rate Hike inflicts severe -65% Crypto / -28% Tech losses', () => {
    const norm = normalizeWeights(DEFAULT_RISK_WEIGHTS);
    const hike = evaluateCrisisScenario(norm, 2_500_000, 3.0, 'rate-hike-2022');
    const btc = hike.assetImpacts.find((a) => a.symbol === 'BTC-PERP');
    const nvda = hike.assetImpacts.find((a) => a.symbol === 'NVDA-EQ');
    expect(btc?.shockPct).toBe(-65);
    expect(nvda?.shockPct).toBe(-28);
    expect(hike.verdict).toBe('LIQUIDATION BREACH');
  });

  it('20. VN30F1M Limit-Down Flash Crash applies -7% intraday shock and Gold flight +1.8%', () => {
    const norm = normalizeWeights(DEFAULT_RISK_WEIGHTS);
    const flash = evaluateCrisisScenario(norm, 2_500_000, 2.5, 'vn30-flash-crash');
    const vn30 = flash.assetImpacts.find((a) => a.symbol === 'VN30F1M');
    const gold = flash.assetImpacts.find((a) => a.symbol === 'XAU-USD');
    expect(vn30?.shockPct).toBe(-7);
    expect(gold?.shockPct).toBe(1.8);
    expect(flash.verdict).toBe('SURVIVES');
    expect(flash.marginSurplusPct).toBeGreaterThan(50);
  });

  it('21. Unlevered 1.0x balanced portfolio survives all 4 historical crisis presets', () => {
    const norm = normalizeWeights(DEFAULT_RISK_WEIGHTS);
    for (const preset of CRISIS_SCENARIOS) {
      const stress = evaluateCrisisScenario(norm, 2_500_000, 1.0, preset.id);
      expect(stress.verdict).toBe('SURVIVES');
      expect(stress.postShockEquityUsd).toBeGreaterThan(stress.maintenanceMarginUsd);
    }
  });

  // -------------------------------------------------------------------------
  // 6. Auto-Deleverage Hedge Survival Guarantee
  // -------------------------------------------------------------------------

  it('22. Auto-Deleverage Hedge guarantees SURVIVES across all 4 crises even from 5x extreme Crypto breach', () => {
    const extremeWeights = {
      'BTC-PERP': 50,
      'ETH-PERP': 35,
      VN30F1M: 5,
      'XAU-USD': 0,
      'NVDA-EQ': 10,
    };
    const norm = normalizeWeights(extremeWeights);

    for (const preset of CRISIS_SCENARIOS) {
      const hedge = computeAutoDeleverageHedge(norm, 2_500_000, 5.0, preset.id);
      expect(hedge.projectedVerdict).toBe('SURVIVES');
      expect(hedge.recommendedLeverage).toBeLessThanOrEqual(5.0);
      expect(hedge.recommendedLeverage).toBeGreaterThanOrEqual(1.0);
      expect(hedge.recommendedWeightsPct['XAU-USD']).toBeGreaterThanOrEqual(35);

      const pctSum = RISK_INSTRUMENT_IDS.reduce(
        (acc, id) => acc + hedge.recommendedWeightsPct[id],
        0,
      );
      expect(pctSum).toBe(100);

      // Applying the hedge back into the full engine must confirm SURVIVES
      const postHedge = computeRiskVarEngine({
        weights: hedge.recommendedWeightsPct,
        portfolioNotionalUsd: 2_500_000,
        horizonDays: 1,
        leverage: hedge.recommendedLeverage,
        scenarioId: preset.id,
      });
      expect(postHedge.activeCrisis.verdict).toBe('SURVIVES');
      expect(hedge.lossReductionUsd).toBeGreaterThan(0);
    }
  });

  it('23. Applying Auto-Deleverage Hedge strictly compresses portfolio MC 99% CVaR', () => {
    const before = computeRiskVarEngine({
      weights: DEFAULT_RISK_WEIGHTS,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: 3.5,
      scenarioId: 'rate-hike-2022',
    });
    expect(before.activeCrisis.verdict).toBe('LIQUIDATION BREACH');

    const rec = before.autoDeleverageHedge;
    const after = computeRiskVarEngine({
      weights: rec.recommendedWeightsPct,
      portfolioNotionalUsd: 2_500_000,
      horizonDays: 1,
      leverage: rec.recommendedLeverage,
      scenarioId: 'rate-hike-2022',
    });
    expect(after.activeCrisis.verdict).toBe('SURVIVES');
    expect(after.mcCvar99Usd).toBeLessThan(before.mcCvar99Usd);
    expect(after.marginCallBufferPct).toBeGreaterThan(before.marginCallBufferPct);
  });

  // -------------------------------------------------------------------------
  // 7. SABR-Inspired Implied Volatility Smile & Term-Structure Surface
  // -------------------------------------------------------------------------

  it('24. Builds 4 multi-tenor SABR smile curves (7D/30D/90D/180D) across 21 moneyness strikes (75%-125%)', () => {
    const surface = buildSabrSmileSurface({
      atmVol: 0.45,
      skew: -0.35,
      convexity: 0.55,
    });
    expect(surface.length).toBe(4);
    expect(surface.map((c) => c.label)).toEqual(['7D', '30D', '90D', '180D']);
    for (const curve of surface) {
      expect(curve.points.length).toBe(SABR_MONEYNESS_PCTS.length);
      expect(curve.points[0].moneynessPct).toBe(75);
      expect(curve.points[curve.points.length - 1].moneynessPct).toBe(125);
      for (const pt of curve.points) {
        expect(pt.impliedVolPct).toBeGreaterThan(5);
        expect(Number.isFinite(pt.impliedVolPct)).toBe(true);
      }
    }
  });

  it('25. Raising ATM Vol sigma_0 strictly elevates ATM implied volatility across all 4 tenors', () => {
    const low = buildSabrSmileSurface({ atmVol: 0.25, skew: -0.3, convexity: 0.5 });
    const mid = buildSabrSmileSurface({ atmVol: 0.45, skew: -0.3, convexity: 0.5 });
    const high = buildSabrSmileSurface({ atmVol: 0.75, skew: -0.3, convexity: 0.5 });

    for (let i = 0; i < 4; i++) {
      expect(mid[i].atmVolPct).toBeGreaterThan(low[i].atmVolPct);
      expect(high[i].atmVolPct).toBeGreaterThan(mid[i].atmVolPct);
    }
  });

  it('26. Skew monotonicity: more negative rho strictly increases downside Put Skew IV(80%) - IV(120%)', () => {
    const rhos = [0.4, 0.0, -0.35, -0.75];
    const skews = rhos.map(
      (rho) =>
        computeSabrImpliedVol(0.45, rho, 0.55, 0.8, 30) -
        computeSabrImpliedVol(0.45, rho, 0.55, 1.2, 30),
    );
    for (let i = 1; i < skews.length; i++) {
      expect(skews[i]).toBeGreaterThan(skews[i - 1]);
    }
    // Negative rho gives positive downside put skew; positive rho gives upside call skew
    expect(skews[skews.length - 1]).toBeGreaterThan(0.05);
    expect(skews[0]).toBeLessThan(-0.02);
  });

  it('27. Zero-skew SABR curve (rho = 0) is strictly symmetric in log-moneyness (80% vs 125%)', () => {
    const ivPut = computeSabrImpliedVol(0.45, 0.0, 0.65, 0.8, 30);
    const ivCall = computeSabrImpliedVol(0.45, 0.0, 0.65, 1.25, 30);
    const ivAtm = computeSabrImpliedVol(0.45, 0.0, 0.65, 1.0, 30);
    // ln(0.80) = -ln(1.25), so exact smile symmetry holds!
    expect(ivPut).toBeCloseTo(ivCall, 10);
    expect(ivPut).toBeGreaterThan(ivAtm);
  });

  it('28. Convexity monotonicity: higher nu strictly increases log-symmetric butterfly curvature across all skews', () => {
    for (const rho of [-0.65, -0.35, 0.0, 0.35]) {
      const nus = [0.15, 0.4, 0.75, 1.15];
      const butterflies = nus.map((nu) => {
        const iv80 = computeSabrImpliedVol(0.45, rho, nu, 0.8, 30);
        const iv100 = computeSabrImpliedVol(0.45, rho, nu, 1.0, 30);
        const iv125 = computeSabrImpliedVol(0.45, rho, nu, 1.25, 30);
        return 0.5 * (iv80 + iv125) - iv100;
      });
      for (let i = 0; i < butterflies.length; i++) {
        expect(butterflies[i]).toBeGreaterThan(0);
        if (i > 0) {
          expect(butterflies[i]).toBeGreaterThan(butterflies[i - 1]);
        }
      }
    }
  });

  it('29. Short-dated 7D smile exhibits steeper butterfly convexity than long-dated 180D smile', () => {
    const surface = buildSabrSmileSurface({
      atmVol: 0.45,
      skew: -0.35,
      convexity: 0.6,
    });
    const curve7d = surface[0];
    const curve30d = surface[1];
    const curve90d = surface[2];
    const curve180d = surface[3];

    expect(curve7d.butterfly25Pct).toBeGreaterThan(curve30d.butterfly25Pct);
    expect(curve30d.butterfly25Pct).toBeGreaterThan(curve90d.butterfly25Pct);
    expect(curve90d.butterfly25Pct).toBeGreaterThan(curve180d.butterfly25Pct);
  });

  it('30. 25D Risk Reversal (IV90 - IV110) moves monotonically with SABR skew parameter rho', () => {
    const rrPos = buildSabrSmileSurface({ atmVol: 0.45, skew: 0.35, convexity: 0.55 })[1]
      .riskReversal25Pct;
    const rrZero = buildSabrSmileSurface({ atmVol: 0.45, skew: 0.0, convexity: 0.55 })[1]
      .riskReversal25Pct;
    const rrNeg = buildSabrSmileSurface({ atmVol: 0.45, skew: -0.45, convexity: 0.55 })[1]
      .riskReversal25Pct;

    expect(rrNeg).toBeGreaterThan(rrZero);
    expect(rrZero).toBeGreaterThan(rrPos);
  });
});
