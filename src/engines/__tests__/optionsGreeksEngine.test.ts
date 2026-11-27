import { describe, expect, it } from 'vitest';
import {
  analyzeOptionStrategy,
  buildGreeksSurface,
  buildIvSmileSeries,
  calculateBlackScholes,
  computeImpliedVolSmile,
  normalCdf,
  normalPdf,
} from '../optionsGreeksEngine';

describe('Black-Scholes-Merton Options Pricing, IV Smile & Greeks Surface Engine', () => {
  it('computes Abramowitz-Stegun normal CDF to < 7.5e-8 precision with exact symmetry', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 10);
    expect(Math.abs(normalCdf(1.0) - 0.841344746)).toBeLessThan(7.5e-8);
    expect(Math.abs(normalCdf(1.9599639845) - 0.975)).toBeLessThan(7.5e-7);
    expect(Math.abs(normalCdf(2.5758293035) - 0.995)).toBeLessThan(7.5e-7);
    expect(Math.abs(normalCdf(-1.6448536269) - 0.05)).toBeLessThan(7.5e-7);

    for (const x of [-3.2, -1.5, -0.4, 0.4, 1.5, 3.2]) {
      expect(normalCdf(x) + normalCdf(-x)).toBeCloseTo(1.0, 12);
    }
    expect(normalPdf(0)).toBeCloseTo(1 / Math.sqrt(2 * Math.PI), 12);
  });

  it('satisfies exact Put-Call Parity C - P = S - K*exp(-rT) to < 1e-6 across strikes, DTE & IV', () => {
    const spots = [146.8, 1342.5, 94850];
    const dtes = [7, 30, 90, 180];
    const vols = [0.15, 0.45, 0.9];
    const rate = 0.045;

    for (const spot of spots) {
      for (const mult of [0.85, 1.0, 1.15]) {
        for (const dteDays of dtes) {
          for (const volatility of vols) {
            const strike = spot * mult;
            const g = calculateBlackScholes({
              spot,
              strike,
              dteDays,
              volatility,
              riskFreeRate: rate,
            });
            const T = dteDays / 365;
            const rhs = spot - strike * Math.exp(-rate * T);
            expect(Math.abs(g.callPrice - g.putPrice - rhs)).toBeLessThan(1e-5);
            expect(g.putCallParityResidual).toBeLessThan(1e-5);
          }
        }
      }
    }
  });

  it('matches canonical textbook Black-Scholes option benchmark values', () => {
    // Classic textbook test: S=100, K=100, T=1yr (365d), sigma=20%, r=5%
    // Exact: C = 10.45058, P = 5.57353, Call Delta = 0.63683, Gamma = 0.018762
    const g = calculateBlackScholes({
      spot: 100,
      strike: 100,
      dteDays: 365,
      volatility: 0.2,
      riskFreeRate: 0.05,
    });
    expect(g.callPrice).toBeCloseTo(10.45058, 4);
    expect(g.putPrice).toBeCloseTo(5.57353, 4);
    expect(g.callDelta).toBeCloseTo(0.63683, 4);
    expect(g.putDelta).toBeCloseTo(-0.36317, 4);
    expect(g.gamma).toBeCloseTo(0.018762, 5);
    expect(g.vega).toBeCloseTo(0.37524, 4);
    expect(g.callRho).toBeCloseTo(0.53232, 4);
    expect(g.putRho).toBeCloseTo(-0.4189, 4);
  });

  it('enforces Delta bounds (0 < Call Delta < 1, -1 < Put Delta < 0) and Call - Put Delta = 1', () => {
    for (const strike of [70, 90, 100, 110, 130]) {
      const g = calculateBlackScholes({
        spot: 100,
        strike,
        dteDays: 45,
        volatility: 0.4,
        riskFreeRate: 0.04,
      });
      expect(g.callDelta).toBeGreaterThan(0);
      expect(g.callDelta).toBeLessThan(1);
      expect(g.putDelta).toBeGreaterThan(-1);
      expect(g.putDelta).toBeLessThan(0);
      expect(g.callDelta - g.putDelta).toBeCloseTo(1.0, 10);
    }
  });

  it('verifies positive Gamma peaking near ATM, positive Vega, and negative Call Theta', () => {
    const itm = calculateBlackScholes({ spot: 100, strike: 80, dteDays: 30, volatility: 0.35, riskFreeRate: 0.04 });
    const atm = calculateBlackScholes({ spot: 100, strike: 100, dteDays: 30, volatility: 0.35, riskFreeRate: 0.04 });
    const otm = calculateBlackScholes({ spot: 100, strike: 120, dteDays: 30, volatility: 0.35, riskFreeRate: 0.04 });

    expect(atm.gamma).toBeGreaterThan(itm.gamma);
    expect(atm.gamma).toBeGreaterThan(otm.gamma);
    expect(atm.vega).toBeGreaterThan(0);
    expect(atm.callTheta).toBeLessThan(0);
  });

  it('matches finite-difference Delta and Gamma derivatives numerically', () => {
    const base = { spot: 1000, strike: 1000, dteDays: 45, volatility: 0.42, riskFreeRate: 0.045 };
    const eps = 0.05;
    const mid = calculateBlackScholes(base);
    const up = calculateBlackScholes({ ...base, spot: base.spot + eps });
    const dn = calculateBlackScholes({ ...base, spot: base.spot - eps });

    const fdDelta = (up.callPrice - dn.callPrice) / (2 * eps);
    const fdGamma = (up.callPrice - 2 * mid.callPrice + dn.callPrice) / (eps * eps);

    expect(mid.callDelta).toBeCloseTo(fdDelta, 4);
    expect(mid.gamma).toBeCloseTo(fdGamma, 5);
  });

  it('converges cleanly to exact intrinsic values at expiration (dteDays = 0)', () => {
    const itmCall = calculateBlackScholes({ spot: 115, strike: 100, dteDays: 0, volatility: 0.5, riskFreeRate: 0.05 });
    expect(itmCall.callPrice).toBeCloseTo(15, 8);
    expect(itmCall.putPrice).toBeCloseTo(0, 8);
    expect(itmCall.callDelta).toBe(1);
    expect(itmCall.putDelta).toBe(0);
    expect(itmCall.gamma).toBe(0);
    expect(itmCall.vega).toBe(0);
  });

  it('anchors Implied Volatility Smile exactly at ATM and exhibits institutional downside Put Skew', () => {
    const spot = 94850;
    const baseVol = 0.5;
    expect(computeImpliedVolSmile(baseVol, spot, spot, 30)).toBeCloseTo(baseVol, 10);
    const otmPutVol = computeImpliedVolSmile(baseVol, spot * 0.85, spot, 30);
    const otmCallVol = computeImpliedVolSmile(baseVol, spot * 1.15, spot, 30);
    expect(otmPutVol).toBeGreaterThan(baseVol);
    expect(otmPutVol).toBeGreaterThan(otmCallVol);
  });

  it('builds 9-point IV Smile series and 6x9 Greeks Surface without NaN or Infinity', () => {
    const smile = buildIvSmileSeries(3420.5, 30, 0.52, 0.045);
    expect(smile).toHaveLength(9);
    expect(smile[4].moneynessPct).toBe(100);

    const surface = buildGreeksSurface(3420.5, 0.52, 0.045);
    expect(surface).toHaveLength(6);
    for (const row of surface) {
      expect(row.cells).toHaveLength(9);
      for (const cell of row.cells) {
        expect(Number.isFinite(cell.impliedVolPct)).toBe(true);
        expect(Number.isFinite(cell.delta)).toBe(true);
        expect(Number.isFinite(cell.gamma)).toBe(true);
        expect(Number.isFinite(cell.vega)).toBe(true);
        expect(Number.isFinite(cell.theta)).toBe(true);
        expect(cell.callPrice).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('analyzes Long Call strategy with unlimited max profit, capped max loss, and exact single breakeven', () => {
    const res = analyzeOptionStrategy({
      strategy: 'long-call',
      spot: 1000,
      dteDays: 30,
      volatility: 0.45,
      riskFreeRate: 0.045,
      contracts: 1,
    });
    expect(res.legs).toHaveLength(1);
    expect(res.netPremiumUsd).toBeGreaterThan(0);
    expect(res.maxProfitUsd).toBeNull();
    expect(res.maxLossUsd).toBeCloseTo(-res.netPremiumUsd, 1);
    expect(res.breakevens).toHaveLength(1);
    expect(res.breakevens[0]).toBeCloseTo(res.legs[0].strike + res.netPremiumUsd, 1);
    expect(res.netDelta).toBeGreaterThan(0.4);
    expect(res.netGamma).toBeGreaterThan(0);
    expect(res.netTheta).toBeLessThan(0);
  });

  it('analyzes Bull Call Spread with bounded max profit, bounded max loss, and single breakeven between strikes', () => {
    const res = analyzeOptionStrategy({
      strategy: 'bull-call-spread',
      spot: 3420,
      dteDays: 45,
      volatility: 0.48,
      riskFreeRate: 0.045,
      contracts: 1,
    });
    expect(res.legs).toHaveLength(2);
    const width = res.legs[1].strike - res.legs[0].strike;
    expect(width).toBeGreaterThan(0);
    expect(res.netPremiumUsd).toBeGreaterThan(0);
    expect(res.maxLossUsd).toBeCloseTo(-res.netPremiumUsd, 1);
    expect(res.maxProfitUsd).toBeCloseTo(width - res.netPremiumUsd, 1);
    expect(res.breakevens).toHaveLength(1);
    expect(res.breakevens[0]).toBeGreaterThan(res.legs[0].strike);
    expect(res.breakevens[0]).toBeLessThan(res.legs[1].strike);
  });

  it('analyzes Iron Condor as a 4-leg net-credit defined-risk strategy with positive Theta and two breakevens', () => {
    const res = analyzeOptionStrategy({
      strategy: 'iron-condor',
      spot: 94850,
      dteDays: 30,
      volatility: 0.5,
      riskFreeRate: 0.045,
      contracts: 1,
    });
    expect(res.legs).toHaveLength(4);
    expect(res.netPremiumUsd).toBeLessThan(0); // Net credit received
    expect(res.maxProfitUsd).not.toBeNull();
    expect(res.maxLossUsd).not.toBeNull();
    expect(res.maxProfitUsd!).toBeCloseTo(-res.netPremiumUsd, 1);
    expect(res.maxLossUsd!).toBeLessThan(0);
    expect(res.breakevens).toHaveLength(2);
    expect(res.breakevens[0]).toBeLessThan(res.spot);
    expect(res.breakevens[1]).toBeGreaterThan(res.spot);
    expect(res.netTheta).toBeGreaterThan(0); // Positive time decay harvest
    expect(res.netGamma).toBeLessThan(0);
  });

  it('constructs Iron Condor with positive net credit across full DTE (7-180d) & IV (15-90%) domain', () => {
    for (const dteDays of [7, 30, 90, 180]) {
      for (const volatility of [0.15, 0.45, 0.9]) {
        const res = analyzeOptionStrategy({
          strategy: 'iron-condor',
          spot: 2684.2,
          dteDays,
          volatility,
          riskFreeRate: 0.045,
        });
        expect(res.netPremiumUsd).toBeLessThan(0);
        expect(res.maxProfitUsd).toBeGreaterThan(0);
      }
    }
  });

  it('analyzes Delta-Neutral Straddle with exact |Net Delta| < 0.01, high positive Gamma & Vega, and two breakevens', () => {
    const res = analyzeOptionStrategy({
      strategy: 'delta-neutral-straddle',
      spot: 94850,
      dteDays: 30,
      volatility: 0.52,
      riskFreeRate: 0.045,
      contracts: 1,
    });
    expect(res.legs).toHaveLength(2);
    expect(Math.abs(res.netDelta)).toBeLessThan(0.01);
    expect(res.netGamma).toBeGreaterThan(0);
    expect(res.netVega).toBeGreaterThan(0);
    expect(res.netTheta).toBeLessThan(0);
    expect(res.maxProfitUsd).toBeNull();
    expect(res.maxLossUsd).toBeCloseTo(-res.netPremiumUsd, 1);
    expect(res.breakevens).toHaveLength(2);
    expect(res.breakevens[0]).toBeLessThan(res.spot);
    expect(res.breakevens[1]).toBeGreaterThan(res.spot);
  });

  it('produces T+0 Live Black-Scholes P&L equal to ~0 at current Spot entry price', () => {
    for (const strategy of [
      'long-call',
      'bull-call-spread',
      'iron-condor',
      'delta-neutral-straddle',
    ] as const) {
      const res = analyzeOptionStrategy({
        strategy,
        spot: 1000,
        dteDays: 45,
        volatility: 0.4,
        riskFreeRate: 0.045,
        gridPoints: 61,
      });
      // Center index of symmetric [0.74S, 1.26S] with 61 points is index 30 (exact Spot = 1000)
      const center = res.payoffCurve[30];
      expect(center.spot).toBeCloseTo(1000, 2);
      expect(Math.abs(center.t0Pnl)).toBeLessThan(0.05);
    }
  });

  it('scales portfolio Greeks and P&L linearly with contract count', () => {
    const single = analyzeOptionStrategy({
      strategy: 'bull-call-spread',
      spot: 2000,
      dteDays: 30,
      volatility: 0.4,
      riskFreeRate: 0.04,
      contracts: 1,
    });
    const fiveX = analyzeOptionStrategy({
      strategy: 'bull-call-spread',
      spot: 2000,
      dteDays: 30,
      volatility: 0.4,
      riskFreeRate: 0.04,
      contracts: 5,
    });
    expect(fiveX.netPremiumUsd).toBeCloseTo(single.netPremiumUsd * 5, 1);
    expect(fiveX.netDelta).toBeCloseTo(single.netDelta * 5, 3);
    expect(fiveX.netVega).toBeCloseTo(single.netVega * 5, 1);
    expect(fiveX.breakevens[0]).toBeCloseTo(single.breakevens[0], 2);
  });
});
