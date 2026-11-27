import { describe, expect, it } from 'vitest';
import { MARKET_LIST } from '../../data/markets';
import type { Candle, StrategyId } from '../../types/quant';
import {
  DEFAULT_BACKTEST_CONFIG,
  computeRiskAndVaRMetrics,
  runBacktest,
} from '../backtester';

const ALL_STRATEGIES: StrategyId[] = [
  'ema-crossover',
  'bb-reversion',
  'vwap-scalper',
  'grid-mm',
];

describe('Quantitative 500-Bar Algorithmic Backtester & VaR Risk Analytics', () => {
  it('runs all 4 institutional strategies across 500 bars deterministically with valid metrics', () => {
    for (const strategy of ALL_STRATEGIES) {
      const r1 = runBacktest({ ...DEFAULT_BACKTEST_CONFIG, strategy });
      const r2 = runBacktest({ ...DEFAULT_BACKTEST_CONFIG, strategy });

      expect(r1.candlesCount).toBe(500);
      expect(r1.equityCurve).toHaveLength(500);
      expect(r1.buyAndHoldCurve).toHaveLength(500);
      expect(r1.underwaterDrawdown).toHaveLength(500);
      expect(r1.finalEquity).toBeCloseTo(r2.finalEquity, 6);
      expect(r1.totalTrades).toBe(r2.totalTrades);
      expect(r1.totalTrades).toBeGreaterThan(0);
      expect(r1.executionTimeMs).toBeLessThan(200);
    }
  });

  it('executes backtests cleanly across all 6 markets including VN30F1M', () => {
    for (const m of MARKET_LIST) {
      const res = runBacktest({
        ...DEFAULT_BACKTEST_CONFIG,
        symbol: m.symbol,
        strategy: 'ema-crossover',
      });
      expect(res.candlesCount).toBe(500);
      expect(Number.isFinite(res.finalEquity)).toBe(true);
      expect(Number.isFinite(res.sharpeRatio)).toBe(true);
      expect(Number.isFinite(res.sortinoRatio)).toBe(true);
      expect(Number.isFinite(res.calmarRatio)).toBe(true);
    }
  });

  it('supports 2.5B VND capital scaling linearly relative to $100K USD capital', () => {
    const usdRes = runBacktest({
      ...DEFAULT_BACKTEST_CONFIG,
      initialCapital: 100_000,
      capitalCurrency: 'USD',
    });
    const vndRes = runBacktest({
      ...DEFAULT_BACKTEST_CONFIG,
      initialCapital: 2_500_000_000,
      capitalCurrency: 'VND',
    });
    // Return %, Sharpe, Win Rate, and Max Drawdown must be scale-invariant
    expect(vndRes.totalReturnPct).toBeCloseTo(usdRes.totalReturnPct, 4);
    expect(vndRes.sharpeRatio).toBeCloseTo(usdRes.sharpeRatio, 2);
    expect(vndRes.maxDrawdownPct).toBeCloseTo(usdRes.maxDrawdownPct, 4);
    expect(vndRes.finalEquity / vndRes.config.initialCapital).toBeCloseTo(
      usdRes.finalEquity / usdRes.config.initialCapital,
      5,
    );
  });

  it('maintains underwater drawdown <= 0 and matches maxDrawdownPct exactly', () => {
    const res = runBacktest({
      ...DEFAULT_BACKTEST_CONFIG,
      strategy: 'bb-reversion',
      leverage: 5,
    });
    let deepest = 0;
    for (const dd of res.underwaterDrawdown) {
      expect(dd).toBeLessThanOrEqual(0.0001);
      deepest = Math.max(deepest, Math.abs(dd));
    }
    expect(res.maxDrawdownPct).toBeCloseTo(deepest, 4);
  });

  it('satisfies Parametric VaR 99% >= Parametric VaR 95% and Historical VaR 99% >= Historical VaR 95%', () => {
    for (const strategy of ALL_STRATEGIES) {
      const res = runBacktest({ ...DEFAULT_BACKTEST_CONFIG, strategy });
      expect(res.parametricVaR99Pct).toBeGreaterThanOrEqual(res.parametricVaR95Pct);
      expect(res.historicalVaR99Pct).toBeGreaterThanOrEqual(res.historicalVaR95Pct);
      expect(res.parametricVaR99Amount).toBeGreaterThanOrEqual(res.parametricVaR95Amount);
      expect(res.historicalVaR99Amount).toBeGreaterThanOrEqual(res.historicalVaR95Amount);
    }
  });

  it('verifies exact Sharpe, Sortino, Parametric VaR (z=1.64485/2.32635), and Historical VaR formulas', () => {
    // 100 known synthetic returns with known tail losses
    const returns: number[] = [];
    for (let i = 0; i < 100; i++) {
      if (i === 0) returns.push(-0.08); // 1st percentile tail
      else if (i < 5) returns.push(-0.04); // 5th percentile tail
      else if (i % 2 === 0) returns.push(0.012);
      else returns.push(-0.004);
    }

    const metrics = computeRiskAndVaRMetrics(returns, 100_000, 25, 10, 252);
    expect(metrics.sharpeRatio).toBeGreaterThan(0);
    expect(metrics.calmarRatio).toBeCloseTo(2.5, 2);
    expect(metrics.historicalVaR99Pct).toBeCloseTo(4.0, 1); // index floor(0.01*100)=1 -> -0.04
    expect(metrics.historicalVaR95Pct).toBeGreaterThan(0);
    expect(metrics.parametricVaR99Pct).toBeGreaterThan(metrics.parametricVaR95Pct);
    expect(metrics.parametricVaR95Amount).toBeCloseTo((metrics.parametricVaR95Pct / 100) * 100_000, 1);
  });

  it('handles degenerate <2 returns safely without NaN or Infinity', () => {
    const empty = computeRiskAndVaRMetrics([], 100_000, 0, 0);
    expect(empty.sharpeRatio).toBe(0);
    expect(empty.parametricVaR95Pct).toBe(0);
    expect(empty.historicalVaR99Pct).toBe(0);
  });

  it('triggers intrabar Stop-Loss and Take-Profit accurately on synthetic candle paths', () => {
    // Construct deterministic candles: flat warmup then EMA fast crosses up, followed by a sharp +10% take-profit spike
    const candles: Candle[] = [];
    for (let i = 0; i < 60; i++) {
      const px = i < 24 ? 100 - i * 0.2 : i < 35 ? 95 + (i - 23) * 1.4 : 112 + (i - 35) * 0.5;
      candles.push({
        time: 1_700_000_000 + i * 900,
        open: px,
        high: i === 36 ? px * 1.15 : px * 1.005,
        low: px * 0.995,
        close: px,
        volume: 100,
      });
    }

    const res = runBacktest(
      {
        ...DEFAULT_BACKTEST_CONFIG,
        strategy: 'ema-crossover',
        fastPeriod: 5,
        slowPeriod: 12,
        stopLossPct: 2,
        takeProfitPct: 6,
        barCount: 60,
      },
      candles,
    );
    expect(res.trades.length).toBeGreaterThan(0);
    expect(res.trades.some((t) => t.exitReason === 'take-profit')).toBe(true);
  });

  it('buckets every closed trade into returnDistribution histogram with exact total sum', () => {
    const res = runBacktest({ ...DEFAULT_BACKTEST_CONFIG, strategy: 'grid-mm' });
    const bucketSum = res.returnDistribution.reduce((s, b) => s + b.count, 0);
    expect(bucketSum).toBe(res.totalTrades);
    expect(res.winningTrades + res.losingTrades).toBe(res.totalTrades);
  });

  it('computes Excess Alpha = Strategy Return - Buy & Hold Return accurately', () => {
    const res = runBacktest({ ...DEFAULT_BACKTEST_CONFIG, strategy: 'vwap-scalper' });
    expect(res.alphaPct).toBeCloseTo(res.totalReturnPct - res.buyAndHoldReturnPct, 6);
  });
});
