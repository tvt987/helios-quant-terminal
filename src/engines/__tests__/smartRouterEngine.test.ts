import { describe, expect, it } from 'vitest';
import { MARKET_LIST } from '../../data/markets';
import { SOR_VENUES, optimizeSmartOrderRoute } from '../smartRouterEngine';

describe('Multi-Venue Smart Order Router (SOR) & Implementation Shortfall Engine', () => {
  it('exposes all 4 canonical institutional liquidity venues', () => {
    const names = SOR_VENUES.map((v) => v.name);
    expect(names).toEqual([
      'Binance Institutional',
      'Coinbase Prime',
      'CME Globex',
      'VN30F1M HOSE Dark Pool',
    ]);
  });

  it('conserves 100% of parent notional across child venue slices from $250K to $10M', () => {
    for (const notional of [250_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000]) {
      const res = optimizeSmartOrderRoute({
        symbol: 'BTC/USDT',
        side: 'buy',
        orderNotionalUsd: notional,
        referencePrice: 94850,
        urgency: 'balanced',
      });
      const sumUsd = res.allocations.reduce((s, a) => s + a.allocatedNotionalUsd, 0);
      const sumPct = res.allocations.reduce((s, a) => s + a.allocationPct, 0);
      expect(Math.abs(sumUsd - notional)).toBeLessThan(1.0);
      expect(sumPct).toBeCloseTo(100, 1);
      for (const a of res.allocations) {
        expect(a.allocatedNotionalUsd).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('mathematically guarantees SOR cost bps <= single-venue sweep AND <= best single venue', () => {
    for (const notional of [250_000, 750_000, 2_500_000, 6_000_000, 10_000_000]) {
      for (const urgency of ['passive', 'balanced', 'aggressive'] as const) {
        for (const side of ['buy', 'sell'] as const) {
          const res = optimizeSmartOrderRoute({
            symbol: 'BTC/USDT',
            side,
            orderNotionalUsd: notional,
            referencePrice: 94850,
            urgency,
          });
          expect(res.sorTotalCostBps).toBeLessThanOrEqual(
            res.singleVenueBaseline.totalCostBps + 1e-6,
          );
          expect(res.sorTotalCostBps).toBeLessThanOrEqual(
            res.bestSingleVenue.totalCostBps + 1e-6,
          );
          expect(res.slippageSavedBps).toBeGreaterThanOrEqual(0);
          expect(res.dollarSavedUsd).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('delivers strictly positive bps and USD savings vs single-venue sweep on large institutional orders', () => {
    const res = optimizeSmartOrderRoute({
      symbol: 'BTC/USDT',
      side: 'buy',
      orderNotionalUsd: 5_000_000,
      referencePrice: 94850,
      urgency: 'balanced',
    });
    expect(res.slippageSavedBps).toBeGreaterThan(2.0);
    expect(res.dollarSavedUsd).toBeGreaterThan(1000);
    expect(res.vsBestSingleSavedBps).toBeGreaterThan(1.0);
  });

  it('respects VN30F1M HOSE Dark Pool block capacity cap on mega $10M orders', () => {
    const res = optimizeSmartOrderRoute({
      symbol: 'BTC/USDT',
      side: 'buy',
      orderNotionalUsd: 10_000_000,
      referencePrice: 94850,
      urgency: 'balanced',
    });
    const dark = res.allocations.find((a) => a.venueId === 'vn30f1m-hose-dark')!;
    // BTC liquidity factor is 1.0 -> dark cap is $3.2M
    expect(dark.allocatedNotionalUsd).toBeLessThanOrEqual(3_200_001);
    expect(dark.allocatedNotionalUsd).toBeGreaterThan(0);
  });

  it('improves Buy VWAP downward (cheaper fill) and Sell VWAP upward (higher proceeds)', () => {
    const buy = optimizeSmartOrderRoute({
      symbol: 'ETH/USDT',
      side: 'buy',
      orderNotionalUsd: 3_000_000,
      referencePrice: 3420.5,
      urgency: 'balanced',
    });
    expect(buy.sorVwapPrice).toBeGreaterThan(buy.referencePrice);
    expect(buy.sorVwapPrice).toBeLessThan(buy.singleVenueBaseline.execPrice);

    const sell = optimizeSmartOrderRoute({
      symbol: 'ETH/USDT',
      side: 'sell',
      orderNotionalUsd: 3_000_000,
      referencePrice: 3420.5,
      urgency: 'balanced',
    });
    expect(sell.sorVwapPrice).toBeLessThan(sell.referencePrice);
    expect(sell.sorVwapPrice).toBeGreaterThan(sell.singleVenueBaseline.execPrice);
  });

  it('scales market impact bps and dollar savings monotonically as order size grows', () => {
    const sizes = [250_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000];
    const results = sizes.map((orderNotionalUsd) =>
      optimizeSmartOrderRoute({
        symbol: 'BTC/USDT',
        side: 'buy',
        orderNotionalUsd,
        referencePrice: 94850,
        urgency: 'balanced',
      }),
    );

    for (let i = 1; i < results.length; i++) {
      expect(results[i].sorMarketImpactBps).toBeGreaterThan(
        results[i - 1].sorMarketImpactBps,
      );
      expect(results[i].dollarSavedUsd).toBeGreaterThan(results[i - 1].dollarSavedUsd);
    }
  });

  it('orders execution cost strictly Passive < Balanced < Aggressive', () => {
    const passive = optimizeSmartOrderRoute({
      symbol: 'XAU/USD',
      side: 'buy',
      orderNotionalUsd: 4_000_000,
      referencePrice: 2684.2,
      urgency: 'passive',
    });
    const balanced = optimizeSmartOrderRoute({
      symbol: 'XAU/USD',
      side: 'buy',
      orderNotionalUsd: 4_000_000,
      referencePrice: 2684.2,
      urgency: 'balanced',
    });
    const aggressive = optimizeSmartOrderRoute({
      symbol: 'XAU/USD',
      side: 'buy',
      orderNotionalUsd: 4_000_000,
      referencePrice: 2684.2,
      urgency: 'aggressive',
    });

    expect(passive.sorTotalCostBps).toBeLessThan(balanced.sorTotalCostBps);
    expect(balanced.sorTotalCostBps).toBeLessThan(aggressive.sorTotalCostBps);
  });

  it('decomposes total SOR bps exactly into Spread + Market Impact + Fees', () => {
    const res = optimizeSmartOrderRoute({
      symbol: 'VN30F1M',
      side: 'buy',
      orderNotionalUsd: 2_500_000,
      referencePrice: 1342.5,
      urgency: 'balanced',
    });
    const parts = res.sorSpreadCostBps + res.sorMarketImpactBps + res.sorFeeBps;
    expect(res.sorTotalCostBps).toBeCloseTo(parts, 2);
    expect(res.sorTotalCostUsd).toBeCloseTo(
      (res.orderNotionalUsd * res.sorTotalCostBps) / 10_000,
      0,
    );
  });

  it('executes deterministically across all 6 institutional markets without NaN or Infinity', () => {
    for (const m of MARKET_LIST) {
      const r1 = optimizeSmartOrderRoute({
        symbol: m.symbol,
        side: 'buy',
        orderNotionalUsd: 2_500_000,
        referencePrice: m.basePrice,
        urgency: 'balanced',
      });
      const r2 = optimizeSmartOrderRoute({
        symbol: m.symbol,
        side: 'buy',
        orderNotionalUsd: 2_500_000,
        referencePrice: m.basePrice,
        urgency: 'balanced',
      });
      expect(r1.sorTotalCostBps).toBe(r2.sorTotalCostBps);
      expect(r1.sorVwapPrice).toBe(r2.sorVwapPrice);
      expect(Number.isFinite(r1.sorVwapPrice)).toBe(true);
      expect(Number.isFinite(r1.dollarSavedUsd)).toBe(true);
      expect(r1.allocations).toHaveLength(4);
    }
  });

  it('routes non-zero flow to at least 3 venues on institutional $2.5M orders', () => {
    const res = optimizeSmartOrderRoute({
      symbol: 'NVDA/USD',
      side: 'sell',
      orderNotionalUsd: 2_500_000,
      referencePrice: 146.8,
      urgency: 'balanced',
    });
    const activeVenues = res.allocations.filter((a) => a.allocatedNotionalUsd > 1000);
    expect(activeVenues.length).toBeGreaterThanOrEqual(3);
  });

  it('assigns zero spread cost to midpoint VN30F1M HOSE Dark Pool slices', () => {
    const res = optimizeSmartOrderRoute({
      symbol: 'VN30F1M',
      side: 'buy',
      orderNotionalUsd: 1_500_000,
      referencePrice: 1342.5,
      urgency: 'balanced',
    });
    const dark = res.allocations.find((a) => a.venueId === 'vn30f1m-hose-dark')!;
    expect(dark.spreadCostBps).toBe(0);
    expect(dark.allocatedNotionalUsd).toBeGreaterThan(0);
  });

  it('computes child quantities matching allocated notional / (refPrice * contractMultiplier)', () => {
    const res = optimizeSmartOrderRoute({
      symbol: 'VN30F1M',
      side: 'buy',
      orderNotionalUsd: 2_000_000,
      referencePrice: 1342.5,
      urgency: 'balanced',
    });
    // VN30F1M contractMultiplierUsd = 4.0
    const sumQty = res.allocations.reduce((s, a) => s + a.childQty, 0);
    expect(sumQty).toBeCloseTo(2_000_000 / (1342.5 * 4.0), 1);
  });

  it('produces all 4 single-venue sweep benchmarks for transparent TCA reporting', () => {
    const res = optimizeSmartOrderRoute({
      symbol: 'SOL/USDT',
      side: 'buy',
      orderNotionalUsd: 1_250_000,
      referencePrice: 218.4,
      urgency: 'aggressive',
    });
    expect(res.allSingleVenueBenchmarks).toHaveLength(4);
    for (const b of res.allSingleVenueBenchmarks) {
      expect(b.totalCostBps).toBeGreaterThanOrEqual(res.sorTotalCostBps - 1e-6);
      expect(b.totalCostUsd).toBeGreaterThan(0);
    }
  });
});
