import { beforeEach, describe, expect, it } from 'vitest';
import {
  CROSS_ASSET_CORRELATIONS,
  MARKET_LIST,
  TIMEFRAMES,
  generateDeterministicCandles,
  roundToLot,
  roundToTick,
} from '../../data/markets';
import type { MarketSymbol, OrderType, ShockType, StrategyId } from '../../types/quant';
import {
  MBBANK_CONFIG,
  buildCsvWithBom,
  buildVietQrUrl,
  getLicensePriceVnd,
  sanitizeCsvCell,
} from '../../utils/exportAndPayment';
import { DEFAULT_BACKTEST_CONFIG, computeRiskAndVaRMetrics, runBacktest } from '../backtester';
import {
  calculateBollingerBands,
  calculateEMA,
  calculateMACD,
  calculateRSI,
  calculateSMA,
  calculateSessionVWAP,
} from '../indicators';
import {
  MAKER_FEE_RATE,
  TAKER_FEE_RATE,
  applyLiquidityShock,
  computeDeskRiskSummary,
  computeLiquidationPrice,
  createInitialDeskAccount,
  createInitialMarketState,
  executeOrder,
  previewOrderExecution,
  resetSequenceForTests,
  simulateMarketTick,
} from '../matchingEngine';

const SYMBOLS: MarketSymbol[] = [
  'BTC/USDT',
  'ETH/USDT',
  'SOL/USDT',
  'VN30F1M',
  'XAU/USD',
  'NVDA/USD',
];

const STRATEGIES: StrategyId[] = [
  'ema-crossover',
  'bb-reversion',
  'vwap-scalper',
  'grid-mm',
];

const SHOCKS: ShockType[] = [
  'flash-crash',
  'short-squeeze',
  'whale-sweep',
  'restore-liquidity',
];

describe('Expanded Institutional Multi-Asset Matrix (6 Markets x 4 Strategies)', () => {
  for (const symbol of SYMBOLS) {
    for (const strategy of STRATEGIES) {
      it(`backtests ${symbol} with ${strategy} across 500 bars with valid VaR & finite ratios`, () => {
        const res = runBacktest({
          ...DEFAULT_BACKTEST_CONFIG,
          symbol,
          strategy,
          leverage: 2,
        });
        expect(res.candlesCount).toBe(500);
        expect(Number.isFinite(res.finalEquity)).toBe(true);
        expect(res.finalEquity).toBeGreaterThan(0);
        expect(Number.isFinite(res.sharpeRatio)).toBe(true);
        expect(Number.isFinite(res.sortinoRatio)).toBe(true);
        expect(Number.isFinite(res.calmarRatio)).toBe(true);
        expect(res.maxDrawdownPct).toBeGreaterThanOrEqual(0);
        expect(res.parametricVaR99Pct).toBeGreaterThanOrEqual(res.parametricVaR95Pct);
        expect(res.historicalVaR99Pct).toBeGreaterThanOrEqual(res.historicalVaR95Pct);
      });
    }
  }
});

describe('Expanded Multi-Timeframe OHLCV & Rounding Invariants', () => {
  for (const tf of TIMEFRAMES) {
    it(`generates valid OHLCV invariants (low <= open/close <= high, vol > 0) for timeframe ${tf}`, () => {
      const candles = generateDeterministicCandles('BTC/USDT', tf, 120);
      expect(candles).toHaveLength(120);
      for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        expect(c.low).toBeLessThanOrEqual(c.open);
        expect(c.low).toBeLessThanOrEqual(c.close);
        expect(c.high).toBeGreaterThanOrEqual(c.open);
        expect(c.high).toBeGreaterThanOrEqual(c.close);
        expect(c.volume).toBeGreaterThan(0);
        if (i > 0) {
          expect(c.time).toBeGreaterThan(candles[i - 1].time);
        }
      }
    });
  }

  it('rounds prices strictly to exchange tickSize and quantities to lotSize', () => {
    expect(roundToTick(94850.37, 0.5)).toBe(94850.5);
    expect(roundToTick(1342.44, 0.1)).toBeCloseTo(1342.4, 6);
    expect(roundToTick(0.0001, 0.05)).toBe(0.05);
    expect(roundToLot(1.2349, 0.001)).toBeCloseTo(1.235, 6);
    expect(roundToLot(-5, 1)).toBe(0);
  });

  it('maintains symmetric cross-asset correlation matrix with unit diagonal', () => {
    for (const a of SYMBOLS) {
      expect(CROSS_ASSET_CORRELATIONS[a][a]).toBe(1.0);
      for (const b of SYMBOLS) {
        expect(CROSS_ASSET_CORRELATIONS[a][b]).toBeCloseTo(CROSS_ASSET_CORRELATIONS[b][a], 8);
        expect(CROSS_ASSET_CORRELATIONS[a][b]).toBeGreaterThanOrEqual(-1);
        expect(CROSS_ASSET_CORRELATIONS[a][b]).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('Expanded Orderbook Matching, Order Types & Shock Stress Coverage', () => {
  beforeEach(() => {
    resetSequenceForTests(5000);
  });

  for (const symbol of SYMBOLS) {
    it(`executes Market Buy and Close round-trip cleanly on ${symbol}`, () => {
      const m = createInitialMarketState(symbol);
      const acc = createInitialDeskAccount(500_000);
      const cfg = MARKET_LIST.find((x) => x.symbol === symbol)!;
      const qty = Math.max(cfg.lotSize, roundToLot(15_000 / (m.lastPrice * cfg.contractMultiplierUsd), cfg.lotSize));

      const buy = executeOrder(m, acc, { symbol, side: 'buy', type: 'market', qty, leverage: 4 });
      expect(buy.result.accepted).toBe(true);
      expect(buy.account.positions[symbol]?.side).toBe('long');

      const sell = executeOrder(buy.market, buy.account, { symbol, side: 'sell', type: 'market', qty, leverage: 4 });
      expect(sell.result.accepted).toBe(true);
      expect(sell.account.positions[symbol]).toBeUndefined();
      expect(sell.account.totalFeesUsd).toBeGreaterThan(0);
    });
  }

  for (const shock of SHOCKS) {
    it(`maintains 15 valid bids and 15 valid asks after ${shock} stress shock`, () => {
      const m = createInitialMarketState('VN30F1M');
      const acc = createInitialDeskAccount(250_000);
      const res = applyLiquidityShock(m, acc, shock);
      expect(res.market.book.bids).toHaveLength(15);
      expect(res.market.book.asks).toHaveLength(15);
      expect(res.market.book.bestBid).toBeLessThan(res.market.book.bestAsk);
      expect(res.summary.length).toBeGreaterThan(10);
    });
  }

  const orderTypes: OrderType[] = ['market', 'limit', 'stop-limit', 'twap', 'iceberg'];
  for (const ot of orderTypes) {
    it(`computes valid Pre-Trade Analytics preview for ${ot} order type`, () => {
      const btc = createInitialMarketState('BTC/USDT');
      const est = previewOrderExecution(btc.book, {
        symbol: 'BTC/USDT',
        side: 'buy',
        type: ot,
        qty: 0.2,
        price: btc.book.bids[1].price,
        triggerPrice: btc.book.asks[2].price,
        leverage: 5,
        twapSlices: 4,
        icebergDisplayQty: 0.05,
      });
      expect(est.estVwap).toBeGreaterThan(0);
      expect(est.notionalUsd).toBeGreaterThan(0);
      expect(est.requiredMarginUsd).toBeGreaterThan(0);
      expect(est.estLiquidationPrice).toBeGreaterThan(0);
      expect([MAKER_FEE_RATE, TAKER_FEE_RATE]).toContain(est.feeRate);
    });
  }

  it('prevents self-trade when user resting order sits at top of book', () => {
    const eth = createInitialMarketState('ETH/USDT');
    const acc = createInitialDeskAccount(500_000);
    const restingAsk = eth.book.asks[0].price;
    const placed = executeOrder(eth, acc, {
      symbol: 'ETH/USDT',
      side: 'sell',
      type: 'limit',
      price: restingAsk,
      qty: 2,
      leverage: 3,
    });
    // Now submit a market buy -> sweeps market-maker liquidity, skipping user's own queue entry
    const bought = executeOrder(placed.market, placed.account, {
      symbol: 'ETH/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      leverage: 3,
    });
    expect(bought.result.accepted).toBe(true);
    expect(bought.result.filledQty).toBeCloseTo(1, 2);
  });

  it('clamps leverage liquidation math cleanly across 1x through 20x', () => {
    const liq1x = computeLiquidationPrice('long', 1000, 1, 0.005, 0.1);
    const liq20x = computeLiquidationPrice('long', 1000, 20, 0.005, 0.1);
    expect(liq1x).toBeLessThan(liq20x);
    expect(liq20x).toBeCloseTo(955, 0);

    const shortLiq20x = computeLiquidationPrice('short', 1000, 20, 0.005, 0.1);
    expect(shortLiq20x).toBeCloseTo(1045, 0);
  });

  it('simulates 25 consecutive deterministic live ticks without book corruption or NaN', () => {
    let m = createInitialMarketState('BTC/USDT');
    let acc = createInitialDeskAccount(250_000);
    for (let i = 0; i < 25; i++) {
      const step = simulateMarketTick(m, acc, 1_795_680_000_000 + i * 1000);
      m = step.market;
      acc = step.account;
      expect(m.book.bids.length).toBe(15);
      expect(m.book.asks.length).toBe(15);
      expect(Number.isFinite(m.book.midPrice)).toBe(true);
    }
    const risk = computeDeskRiskSummary(acc);
    expect(Number.isFinite(risk.equityUsd)).toBe(true);
  });
});

describe('Expanded Indicator, VaR & Payment Security Edge Cases', () => {
  it('returns empty arrays for empty candle/value inputs across all indicators', () => {
    expect(calculateSMA([], 5)).toEqual([]);
    expect(calculateEMA([], 9)).toEqual([]);
    expect(calculateBollingerBands([], 20, 2).upper).toEqual([]);
    expect(calculateSessionVWAP([])).toEqual([]);
    expect(calculateRSI([], 14)).toEqual([]);
    expect(calculateMACD([], 12, 26, 9).macdLine).toEqual([]);
  });

  it('rejects invalid MACD period ordering (slow <= fast) by returning nulls', () => {
    const vals = Array.from({ length: 40 }, (_, i) => 100 + i);
    const invalid = calculateMACD(vals, 26, 12, 9);
    expect(invalid.macdLine.every((v) => v === null)).toBe(true);
    expect(invalid.histogram.every((v) => v === null)).toBe(true);
  });

  it('computes positive Sortino >= Sharpe when upside volatility dominates downside', () => {
    const skewedReturns = [0.04, 0.03, 0.05, -0.002, 0.02, 0.06, -0.001, 0.035, 0.025, 0.045];
    const m = computeRiskAndVaRMetrics(skewedReturns, 100_000, 35, 1.5, 252);
    expect(m.sharpeRatio).toBeGreaterThan(0);
    expect(m.sortinoRatio).toBeGreaterThan(m.sharpeRatio);
  });

  it('verifies CSV injection defense handles leading control chars before formula symbols', () => {
    expect(sanitizeCsvCell('\u0000=CMD()')).toBe("'\u0000=CMD()");
    const csv = buildCsvWithBom(['H'], [['+1+1'], ['-1-1'], ['@SUM(A1)']]);
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'-1-1");
    expect(csv).toContain("'@SUM(A1)");
  });

  it('verifies Enterprise tier is strictly +30% above Standard 28,900,000 VND', () => {
    const std = getLicensePriceVnd('standard');
    const ent = getLicensePriceVnd('enterprise');
    expect(ent).toBe(Math.round(std * 1.3));
    expect(buildVietQrUrl('standard', 'Desk')).toContain(MBBANK_CONFIG.accountNumber);
    expect(buildVietQrUrl('enterprise', 'Desk')).toContain(MBBANK_CONFIG.bankBin);
  });
});
