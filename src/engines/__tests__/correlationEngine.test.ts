import { describe, expect, it } from 'vitest';
import { MARKET_LIST, generateDeterministicCandles } from '../../data/markets';
import type { Candle, MarketSymbol, OrderBook } from '../../types/quant';
import {
  computeLogReturns,
  computeOrderFlowImbalance,
  computePairwiseRollingSeries,
  computePearsonCorrelation,
  computeRollingCorrelationMatrix,
} from '../correlationEngine';
import { computeBookMetrics, createInitialMarketsMap } from '../matchingEngine';

describe('6-Asset Rolling Pearson Correlation Matrix & Order-Flow Imbalance (OFI) Engine', () => {
  it('computes exact logarithmic returns ln(C_t / C_{t-1})', () => {
    const returns = computeLogReturns([100, 110, 110, 99]);
    expect(returns).toHaveLength(3);
    expect(returns[0]).toBeCloseTo(Math.log(1.1), 8);
    expect(returns[1]).toBeCloseTo(0, 8);
    expect(returns[2]).toBeCloseTo(Math.log(0.9), 8);
  });

  it('returns +1.0 for perfectly collinear series and -1.0 for perfectly inverse series', () => {
    const x = [0.01, -0.02, 0.03, -0.015, 0.025, 0.005, -0.01];
    const yPos = x.map((v) => v * 2.5 + 0.001);
    const yNeg = x.map((v) => -v * 1.8 - 0.002);

    expect(computePearsonCorrelation(x, yPos)).toBeCloseTo(1.0, 4);
    expect(computePearsonCorrelation(x, yNeg)).toBeCloseTo(-1.0, 4);
  });

  it('returns 0 safely for zero-variance constant series or insufficient samples', () => {
    expect(computePearsonCorrelation([0, 0, 0, 0], [1, 2, 3, 4])).toBe(0);
    expect(computePearsonCorrelation([0.01], [0.02])).toBe(0);
    expect(computePearsonCorrelation([], [])).toBe(0);
  });

  it('builds a symmetric 6x6 Pearson correlation matrix with unit diagonal across all 6 markets', () => {
    const candlesBySymbol = {} as Record<MarketSymbol, Candle[]>;
    for (const m of MARKET_LIST) {
      candlesBySymbol[m.symbol] = generateDeterministicCandles(m.symbol, '15m', 240);
    }

    const res = computeRollingCorrelationMatrix(candlesBySymbol, 60);
    expect(res.symbols).toHaveLength(6);
    expect(res.windowBars).toBe(60);

    for (const a of res.symbols) {
      expect(res.matrix[a][a]).toBe(1.0);
      for (const b of res.symbols) {
        expect(res.matrix[a][b]).toBe(res.matrix[b][a]);
        expect(res.matrix[a][b]).toBeGreaterThanOrEqual(-1);
        expect(res.matrix[a][b]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('computes valid diversification score in [0, 100] and accurate highest/lowest pairs', () => {
    const candlesBySymbol = {} as Record<MarketSymbol, Candle[]>;
    for (const m of MARKET_LIST) {
      candlesBySymbol[m.symbol] = generateDeterministicCandles(m.symbol, '15m', 180);
    }

    const res = computeRollingCorrelationMatrix(candlesBySymbol, 120);
    expect(res.diversificationScore).toBeGreaterThanOrEqual(0);
    expect(res.diversificationScore).toBeLessThanOrEqual(100);
    expect(res.highestPair.a).not.toBe(res.highestPair.b);
    expect(res.lowestPair.a).not.toBe(res.lowestPair.b);
    expect(res.highestPair.corr).toBeGreaterThanOrEqual(res.lowestPair.corr);
  });

  it('responds dynamically when rolling window changes from 30B to 120B', () => {
    const candlesBySymbol = {} as Record<MarketSymbol, Candle[]>;
    for (const m of MARKET_LIST) {
      candlesBySymbol[m.symbol] = generateDeterministicCandles(m.symbol, '15m', 240);
    }

    const r30 = computeRollingCorrelationMatrix(candlesBySymbol, 30);
    const r120 = computeRollingCorrelationMatrix(candlesBySymbol, 120);

    expect(r30.windowBars).toBe(30);
    expect(r120.windowBars).toBe(120);
    // At least one pair differs between 30-bar and 120-bar trailing windows
    const anyDiff = r30.symbols.some((a) =>
      r30.symbols.some((b) => a !== b && r30.matrix[a][b] !== r120.matrix[a][b]),
    );
    expect(anyDiff).toBe(true);
  });

  it('computes pairwise rolling correlation series strictly bounded in [-1, 1]', () => {
    const btc = generateDeterministicCandles('BTC/USDT', '15m', 120);
    const eth = generateDeterministicCandles('ETH/USDT', '15m', 120);
    const series = computePairwiseRollingSeries(btc, eth, 30);

    // 120 candles -> 119 returns -> 119 - 30 + 1 = 90 rolling points
    expect(series).toHaveLength(90);
    for (const val of series) {
      expect(val).toBeGreaterThanOrEqual(-1);
      expect(val).toBeLessThanOrEqual(1);
    }
  });

  it('computes near-zero OFI % and centered microprice on a perfectly symmetric L2 book', () => {
    const symmetricBook: OrderBook = computeBookMetrics(
      'BTC/USDT',
      [
        {
          price: 94849.5,
          qty: 5,
          cumulativeQty: 5,
          notionalUsd: 94849.5 * 5,
          orderCount: 1,
          hasUserOrder: false,
          queue: [{ orderId: 'b1', qty: 5, timestamp: 1, isUser: false }],
        },
      ],
      [
        {
          price: 94850.5,
          qty: 5,
          cumulativeQty: 5,
          notionalUsd: 94850.5 * 5,
          orderCount: 1,
          hasUserOrder: false,
          queue: [{ orderId: 'a1', qty: 5, timestamp: 1, isUser: false }],
        },
      ],
    );

    const ofi = computeOrderFlowImbalance(symmetricBook);
    expect(ofi.l1OfiPct).toBeCloseTo(0, 1);
    expect(ofi.microPrice).toBeCloseTo(94850.0, 2);
    expect(ofi.spreadAbs).toBeCloseTo(1.0, 4);
    expect(ofi.regimeBias).toBe('balanced');
  });

  it('reports strongly positive OFI % and bid-dominant bias when bid depth overwhelms asks', () => {
    const bidHeavy = computeBookMetrics(
      'ETH/USDT',
      [
        {
          price: 3420.0,
          qty: 40,
          cumulativeQty: 40,
          notionalUsd: 3420 * 40,
          orderCount: 1,
          hasUserOrder: false,
          queue: [{ orderId: 'b1', qty: 40, timestamp: 1, isUser: false }],
        },
      ],
      [
        {
          price: 3420.2,
          qty: 5,
          cumulativeQty: 5,
          notionalUsd: 3420.2 * 5,
          orderCount: 1,
          hasUserOrder: false,
          queue: [{ orderId: 'a1', qty: 5, timestamp: 1, isUser: false }],
        },
      ],
    );

    const ofi = computeOrderFlowImbalance(bidHeavy);
    expect(ofi.l1OfiPct).toBeGreaterThan(70);
    expect(ofi.depthOfiPct).toBeGreaterThan(70);
    expect(ofi.regimeBias).toBe('bid-dominant');
    // Microprice leans toward bestAsk when bid size >> ask size
    expect(ofi.microPrice).toBeGreaterThan(ofi.midPrice);
    expect(ofi.microPrice).toBeLessThanOrEqual(bidHeavy.bestAsk);
  });

  it('reports strongly negative OFI % and ask-dominant bias when ask depth overwhelms bids', () => {
    const askHeavy = computeBookMetrics(
      'SOL/USDT',
      [
        {
          price: 218.0,
          qty: 10,
          cumulativeQty: 10,
          notionalUsd: 218 * 10,
          orderCount: 1,
          hasUserOrder: false,
          queue: [{ orderId: 'b1', qty: 10, timestamp: 1, isUser: false }],
        },
      ],
      [
        {
          price: 218.1,
          qty: 90,
          cumulativeQty: 90,
          notionalUsd: 218.1 * 90,
          orderCount: 1,
          hasUserOrder: false,
          queue: [{ orderId: 'a1', qty: 90, timestamp: 1, isUser: false }],
        },
      ],
    );

    const ofi = computeOrderFlowImbalance(askHeavy);
    expect(ofi.l1OfiPct).toBeCloseTo(-80, 1);
    expect(ofi.depthOfiPct).toBeLessThan(-75);
    expect(ofi.regimeBias).toBe('ask-dominant');
    // Microprice leans toward bestBid when ask size >> bid size
    expect(ofi.microPrice).toBeLessThan(ofi.midPrice);
    expect(ofi.microPrice).toBeGreaterThanOrEqual(askHeavy.bestBid);
  });

  it('computes finite bounded OFI % and valid bid/ask shares across all 6 live initial orderbooks', () => {
    const markets = createInitialMarketsMap();
    for (const m of MARKET_LIST) {
      const ofi = computeOrderFlowImbalance(markets[m.symbol].book, 15);
      expect(ofi.l1OfiPct).toBeGreaterThanOrEqual(-100);
      expect(ofi.l1OfiPct).toBeLessThanOrEqual(100);
      expect(ofi.depthOfiPct).toBeGreaterThanOrEqual(-100);
      expect(ofi.depthOfiPct).toBeLessThanOrEqual(100);
      expect(ofi.bidSharePct + ofi.askSharePct).toBeCloseTo(100, 1);
      expect(ofi.spreadBps).toBeGreaterThan(0);
      expect(ofi.microPrice).toBeGreaterThanOrEqual(markets[m.symbol].book.bestBid);
      expect(ofi.microPrice).toBeLessThanOrEqual(markets[m.symbol].book.bestAsk);
    }
  });

  it('handles empty candle arrays gracefully in rolling correlation computation', () => {
    const emptyMap = {} as Record<MarketSymbol, Candle[]>;
    for (const m of MARKET_LIST) {
      emptyMap[m.symbol] = [];
    }
    const res = computeRollingCorrelationMatrix(emptyMap, 30);
    expect(res.matrix['BTC/USDT']['BTC/USDT']).toBe(1.0);
    expect(res.matrix['BTC/USDT']['ETH/USDT']).toBe(0);
    expect(res.avgOffDiagonalCorr).toBe(0);
  });
});
