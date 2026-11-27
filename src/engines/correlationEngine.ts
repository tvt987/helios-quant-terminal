import { MARKET_LIST } from '../data/markets';
import type {
  Candle,
  CorrelationMatrixResult,
  MarketSymbol,
  OrderBook,
  OrderFlowMetrics,
} from '../types/quant';

/**
 * Computes logarithmic bar returns ln(C_t / C_{t-1}) for stationary correlation estimation.
 */
export function computeLogReturns(closes: number[]): number[] {
  if (closes.length < 2) return [];
  const out: number[] = new Array(closes.length - 1);
  for (let i = 1; i < closes.length; i++) {
    const prev = closes[i - 1];
    const curr = closes[i];
    out[i - 1] = prev > 0 && curr > 0 ? Math.log(curr / prev) : 0;
  }
  return out;
}

/**
 * Computes exact sample Pearson correlation coefficient r in [-1, 1].
 * Returns 0 safely if either input series has zero variance or fewer than 2 samples.
 */
export function computePearsonCorrelation(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i];
    sumY += y[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    const dy = y[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }

  const denom = Math.sqrt(varX * varY);
  if (denom <= 1e-15) return 0;
  const r = cov / denom;
  return Math.max(-1, Math.min(1, Number(r.toFixed(4))));
}

/**
 * Computes the real 6x6 rolling Pearson correlation matrix across all 6 institutional
 * markets (BTC, ETH, SOL, VN30F1M, XAU, NVDA) over the trailing `windowBars` OHLCV closes.
 */
export function computeRollingCorrelationMatrix(
  candlesBySymbol: Record<MarketSymbol, Candle[]>,
  windowBars = 60,
): CorrelationMatrixResult {
  const symbols: MarketSymbol[] = MARKET_LIST.map((m) => m.symbol);
  const safeWindow = Math.max(10, Math.round(windowBars));

  const returnsBySymbol = {} as Record<MarketSymbol, number[]>;
  for (const sym of symbols) {
    const series = candlesBySymbol[sym] ?? [];
    const slice = series.slice(-Math.min(series.length, safeWindow + 1));
    returnsBySymbol[sym] = computeLogReturns(slice.map((c) => c.close));
  }

  const matrix = {} as Record<MarketSymbol, Record<MarketSymbol, number>>;
  let offDiagSum = 0;
  let offDiagCount = 0;
  let highestPair: { a: MarketSymbol; b: MarketSymbol; corr: number } = {
    a: symbols[0],
    b: symbols[1],
    corr: -2,
  };
  let lowestPair: { a: MarketSymbol; b: MarketSymbol; corr: number } = {
    a: symbols[0],
    b: symbols[1],
    corr: 2,
  };

  for (let i = 0; i < symbols.length; i++) {
    const symI = symbols[i];
    matrix[symI] = {} as Record<MarketSymbol, number>;
    for (let j = 0; j < symbols.length; j++) {
      const symJ = symbols[j];
      if (i === j) {
        matrix[symI][symJ] = 1.0;
      } else if (j < i) {
        matrix[symI][symJ] = matrix[symJ][symI];
      } else {
        const r = computePearsonCorrelation(returnsBySymbol[symI], returnsBySymbol[symJ]);
        matrix[symI][symJ] = r;
        offDiagSum += r;
        offDiagCount += 1;
        if (r > highestPair.corr) {
          highestPair = { a: symI, b: symJ, corr: r };
        }
        if (r < lowestPair.corr) {
          lowestPair = { a: symI, b: symJ, corr: r };
        }
      }
    }
  }

  const avgOffDiagonalCorr =
    offDiagCount > 0 ? Number((offDiagSum / offDiagCount).toFixed(4)) : 0;
  // Diversification score: 100 when avg off-diagonal corr <= 0, 0 when avg == 1
  const diversificationScore = Math.max(
    0,
    Math.min(100, Math.round((1 - Math.max(0, avgOffDiagonalCorr)) * 100)),
  );

  return {
    symbols,
    windowBars: safeWindow,
    matrix,
    avgOffDiagonalCorr,
    diversificationScore,
    highestPair,
    lowestPair,
  };
}

/**
 * Computes a trailing rolling pairwise Pearson correlation series for charting
 * regime shifts between any two symbols.
 */
export function computePairwiseRollingSeries(
  candlesA: Candle[],
  candlesB: Candle[],
  windowBars = 30,
): number[] {
  const retA = computeLogReturns(candlesA.map((c) => c.close));
  const retB = computeLogReturns(candlesB.map((c) => c.close));
  const n = Math.min(retA.length, retB.length);
  const w = Math.max(5, Math.min(windowBars, n));
  if (n < w) return [];

  const alignedA = retA.slice(retA.length - n);
  const alignedB = retB.slice(retB.length - n);
  const series: number[] = [];

  for (let end = w; end <= n; end++) {
    series.push(
      computePearsonCorrelation(
        alignedA.slice(end - w, end),
        alignedB.slice(end - w, end),
      ),
    );
  }
  return series;
}

/**
 * Computes institutional Order-Flow Imbalance (OFI %) and Microprice telemetry
 * from a live L2 Limit Order Book snapshot.
 *
 * - L1 OFI % = ((BestBidQty - BestAskQty) / (BestBidQty + BestAskQty)) * 100
 * - Depth OFI % = inverse-rank weighted multi-level notional imbalance in [-100, +100]
 * - Microprice = (BestBid * BestAskQty + BestAsk * BestBidQty) / (BestBidQty + BestAskQty)
 */
export function computeOrderFlowImbalance(
  book: OrderBook,
  depthLevels = 10,
): OrderFlowMetrics {
  const bestBidLvl = book.bids[0];
  const bestAskLvl = book.asks[0];
  const bestBidQty = bestBidLvl?.qty ?? 0;
  const bestAskQty = bestAskLvl?.qty ?? 0;
  const l1Total = bestBidQty + bestAskQty;

  const l1OfiPct =
    l1Total > 1e-12 ? ((bestBidQty - bestAskQty) / l1Total) * 100 : 0;

  const microPrice =
    l1Total > 1e-12
      ? (book.bestBid * bestAskQty + book.bestAsk * bestBidQty) / l1Total
      : book.midPrice;

  const maxLevels = Math.max(1, Math.min(depthLevels, Math.max(book.bids.length, book.asks.length)));
  let weightedBid = 0;
  let weightedAsk = 0;

  for (let i = 0; i < maxLevels; i++) {
    const weight = 1 / (1 + i * 0.35);
    if (i < book.bids.length) {
      weightedBid += book.bids[i].notionalUsd * weight;
    }
    if (i < book.asks.length) {
      weightedAsk += book.asks[i].notionalUsd * weight;
    }
  }

  const weightedTotal = weightedBid + weightedAsk;
  const depthOfiPct =
    weightedTotal > 1e-12
      ? ((weightedBid - weightedAsk) / weightedTotal) * 100
      : 0;

  const totalNotional = book.bidDepthUsd + book.askDepthUsd;
  const bidSharePct =
    totalNotional > 1e-12 ? (book.bidDepthUsd / totalNotional) * 100 : 50;
  const askSharePct = 100 - bidSharePct;

  const regimeBias: OrderFlowMetrics['regimeBias'] =
    depthOfiPct >= 8
      ? 'bid-dominant'
      : depthOfiPct <= -8
        ? 'ask-dominant'
        : 'balanced';

  return {
    symbol: book.symbol,
    midPrice: book.midPrice,
    microPrice,
    spreadAbs: book.spreadAbs,
    spreadBps: book.spreadBps,
    l1OfiPct: Number(l1OfiPct.toFixed(1)),
    depthOfiPct: Number(depthOfiPct.toFixed(1)),
    bidDepthUsd: book.bidDepthUsd,
    askDepthUsd: book.askDepthUsd,
    bidSharePct: Number(bidSharePct.toFixed(1)),
    askSharePct: Number(askSharePct.toFixed(1)),
    regimeBias,
  };
}
