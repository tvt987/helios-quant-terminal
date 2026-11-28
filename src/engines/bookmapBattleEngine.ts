import {
  MARKETS_BY_SYMBOL,
  createSeededRng,
  roundToLot,
  roundToTick,
} from '../data/markets';
import { MAKER_FEE_RATE, TAKER_FEE_RATE } from './matchingEngine';
import type {
  AlgoBattleState,
  BattleBotAccount,
  BattleExecutionMarker,
  BattleLeaderboardEntry,
  BattleMode,
  BookmapColumn,
  BookmapState,
  Candle,
  ChartViewport,
  FibonacciLevelSpec,
  HeatmapCell,
  MarketConfig,
  MarketState,
  MarketSymbol,
  OrderBook,
  OrderSide,
  Position,
  RiskRewardDrawing,
  RiskRewardMetrics,
  SpoofPullEvent,
  TapePrint,
  TradeBubble,
} from '../types/quant';

// ---------------------------------------------------------------------------
// 1. BOOKMAP LIQUIDITY HEATMAP, WHALE WALLS & SPOOFING DETECTOR
// ---------------------------------------------------------------------------

export const MIN_VISIBLE_BARS = 24;
export const MAX_VISIBLE_BARS = 160;
export const DEFAULT_VISIBLE_BARS = 78;
export const WHALE_PERCENTILE = 0.75;
export const SPOOF_DROP_THRESHOLD = 0.65;

export const FIBONACCI_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

const FIB_COLORS: Record<number, { stroke: string; fill: string }> = {
  0: { stroke: '#94a3b8', fill: 'rgba(148, 163, 184, 0.05)' },
  0.236: { stroke: '#38bdf8', fill: 'rgba(56, 189, 248, 0.06)' },
  0.382: { stroke: '#22d3ee', fill: 'rgba(34, 211, 238, 0.07)' },
  0.5: { stroke: '#a78bfa', fill: 'rgba(167, 139, 250, 0.08)' },
  0.618: { stroke: '#fbbf24', fill: 'rgba(251, 191, 36, 0.14)' }, // Golden Pocket
  0.786: { stroke: '#f59e0b', fill: 'rgba(245, 158, 11, 0.09)' },
  1: { stroke: '#94a3b8', fill: 'rgba(148, 163, 184, 0.04)' },
};

/**
 * Exact linear-interpolated percentile over positive/finite numbers.
 */
export function computePercentile(values: number[], q: number): number {
  const clean = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (clean.length === 0) return 0;
  const clampedQ = Math.max(0, Math.min(1, q));
  const pos = (clean.length - 1) * clampedQ;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return clean[lo];
  const frac = pos - lo;
  return clean[lo] + (clean[hi] - clean[lo]) * frac;
}

/**
 * Computes a clean tick-aligned vertical price bucket size spanning candle range.
 */
export function computeBucketStep(
  candles: Candle[],
  tickSize: number,
  targetBuckets = 34,
): number {
  if (candles.length === 0) return Math.max(tickSize, 1);
  let lo = Infinity;
  let hi = -Infinity;
  const start = Math.max(0, candles.length - 110);
  for (let i = start; i < candles.length; i++) {
    lo = Math.min(lo, candles[i].low);
    hi = Math.max(hi, candles[i].high);
  }
  const span = Math.max(tickSize * 12, (hi - lo) * 1.18);
  const rawStep = span / Math.max(10, targetBuckets);
  const ticks = Math.max(1, Math.round(rawStep / tickSize));
  return Number((ticks * tickSize).toFixed(6));
}

export function quantizePriceToBucket(
  price: number,
  bucketStep: number,
  tickSize: number,
): number {
  const safeStep = Math.max(tickSize, bucketStep);
  const idx = Math.round(price / safeStep);
  return roundToTick(Math.max(tickSize, idx * safeStep), tickSize);
}

/**
 * Scales volume footprint trade bubble radius smoothly by sqrt(notional).
 */
export function computeBubbleRadius(
  notionalUsd: number,
  referenceNotionalUsd: number,
): number {
  const safeRef = Math.max(1000, referenceNotionalUsd);
  const ratio = Math.max(0.05, notionalUsd / safeRef);
  return Number(Math.max(3.2, Math.min(13.0, 2.5 + Math.sqrt(ratio) * 3.4)).toFixed(2));
}

/**
 * Quantizes an L2 OrderBook snapshot into HeatmapCell buckets and tags Whale Walls (> 75th percentile).
 */
export function quantizeOrderBookToCells(
  book: OrderBook,
  bucketStep: number,
  tickSize: number,
  whaleThresholdOverride?: number,
): { cells: HeatmapCell[]; whaleThresholdUsd: number } {
  const bucketMap = new Map<number, { bidUsd: number; askUsd: number }>();

  for (const lvl of book.bids) {
    const b = quantizePriceToBucket(lvl.price, bucketStep, tickSize);
    const cur = bucketMap.get(b) ?? { bidUsd: 0, askUsd: 0 };
    cur.bidUsd += lvl.notionalUsd;
    bucketMap.set(b, cur);
  }
  for (const lvl of book.asks) {
    const b = quantizePriceToBucket(lvl.price, bucketStep, tickSize);
    const cur = bucketMap.get(b) ?? { bidUsd: 0, askUsd: 0 };
    cur.askUsd += lvl.notionalUsd;
    bucketMap.set(b, cur);
  }

  const totals: number[] = [];
  for (const v of bucketMap.values()) {
    const tot = v.bidUsd + v.askUsd;
    if (tot > 0) totals.push(tot);
  }

  const p75 = computePercentile(totals, WHALE_PERCENTILE);
  const whaleThresholdUsd =
    whaleThresholdOverride !== undefined && whaleThresholdOverride > 0
      ? whaleThresholdOverride
      : p75;
  const maxDepth = Math.max(1, computePercentile(totals, 0.98), ...totals);

  const cells: HeatmapCell[] = [];
  for (const [priceBucket, v] of bucketMap.entries()) {
    const totalDepthUsd = v.bidUsd + v.askUsd;
    const side: HeatmapCell['side'] =
      v.bidUsd > v.askUsd * 1.05
        ? 'bid'
        : v.askUsd > v.bidUsd * 1.05
          ? 'ask'
          : 'neutral';
    cells.push({
      priceBucket,
      bidDepthUsd: v.bidUsd,
      askDepthUsd: v.askUsd,
      totalDepthUsd,
      intensity: Math.max(0, Math.min(1, totalDepthUsd / maxDepth)),
      side,
      isWhaleWall: totalDepthUsd > 0 && totalDepthUsd >= whaleThresholdUsd,
    });
  }

  cells.sort((a, b) => a.priceBucket - b.priceBucket);
  return { cells, whaleThresholdUsd };
}

/**
 * Live Spoofing / Liquidity Pull Detector:
 * Triggers when a Whale Wall (> 75th pct) drops by >= 65% in 1 step
 * WITHOUT equivalent traded volume absorbing that liquidity.
 */
export function detectSpoofPulls(
  prevCol: BookmapColumn,
  nextCol: BookmapColumn,
  barIndex: number,
  time: number,
  tradedVolumeUsd: number,
  dropThreshold = SPOOF_DROP_THRESHOLD,
): SpoofPullEvent[] {
  const nextByBucket = new Map<number, HeatmapCell>();
  for (const c of nextCol.cells) {
    nextByBucket.set(c.priceBucket, c);
  }

  const events: SpoofPullEvent[] = [];
  for (const prevCell of prevCol.cells) {
    if (!prevCell.isWhaleWall || prevCell.totalDepthUsd <= 0) continue;
    const nextCell = nextByBucket.get(prevCell.priceBucket);
    const nextDepth = nextCell ? nextCell.totalDepthUsd : 0;
    const dropUsd = prevCell.totalDepthUsd - nextDepth;
    if (dropUsd <= 0) continue;
    const dropPct = dropUsd / prevCell.totalDepthUsd;
    if (dropPct >= dropThreshold && tradedVolumeUsd < dropUsd * 0.45) {
      events.push({
        id: `SPOOF-${barIndex}-${prevCell.priceBucket}`,
        barIndex,
        time,
        priceBucket: prevCell.priceBucket,
        side: prevCell.side === 'ask' ? 'ask' : 'bid',
        prevDepthUsd: prevCell.totalDepthUsd,
        nextDepthUsd: nextDepth,
        dropPct: Number(dropPct.toFixed(3)),
        tradedVolumeUsd,
      });
    }
  }
  return events;
}

interface SyntheticVein {
  priceBucket: number;
  side: 'bid' | 'ask';
  strength: number; // multiplier on base bucket depth
  startBar: number;
  endBar: number;
  spoofPullBar?: number;
}

/**
 * Seeds a rich, institutional Bookmap L2 liquidity heatmap matrix + volume footprint bubbles
 * + authentic spoof pulls across the full historical candle series so the stage is immediately
 * alive and visually stunning on first load.
 */
export function seedBookmapState(
  symbol: MarketSymbol,
  candles: Candle[],
  book: OrderBook,
): BookmapState {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const bucketStep = computeBucketStep(candles, cfg.tickSize, 42);
  if (candles.length === 0) {
    return {
      symbol,
      bucketStep,
      columns: [],
      bubbles: [],
      spoofPulls: [],
      whaleWallCount: 0,
      activeWhaleBids: [],
      activeWhaleAsks: [],
      seenTapeIds: [],
    };
  }

  const rng = createSeededRng(cfg.seed + 51509);
  const n = candles.length;
  const lastCandle = candles[n - 1];

  // Determine overall price envelope across visible + recent bars
  let envMin = Infinity;
  let envMax = -Infinity;
  const recentStart = Math.max(0, n - 120);
  for (let i = recentStart; i < n; i++) {
    envMin = Math.min(envMin, candles[i].low);
    envMax = Math.max(envMax, candles[i].high);
  }
  const envSpan = Math.max(bucketStep * 8, envMax - envMin);
  const gridMin = quantizePriceToBucket(envMin - envSpan * 0.14, bucketStep, cfg.tickSize);
  const gridMax = quantizePriceToBucket(envMax + envSpan * 0.14, bucketStep, cfg.tickSize);

  const allBuckets: number[] = [];
  for (let p = gridMin; p <= gridMax + bucketStep * 0.1 && allBuckets.length < 64; p += bucketStep) {
    allBuckets.push(roundToTick(p, cfg.tickSize));
  }

  // Construct persistent institutional Whale Liquidity Walls (veins) spanning multi-bar corridors
  const veins: SyntheticVein[] = [];
  const lastClose = lastCandle.close;
  const recentCloseMin = envMin;
  const recentCloseMax = envMax;

  // 2 major ask resistance walls + 2 major bid support walls + 2 spoofed fake walls cleanly inside visible viewport
  const clampBucket = (p: number) => {
    const clamped = Math.max(gridMin + bucketStep, Math.min(gridMax - bucketStep, p));
    return quantizePriceToBucket(clamped, bucketStep, cfg.tickSize);
  };
  const spoofBar1 = Math.max(10, n - 14);
  const spoofBar2 = Math.max(8, n - 38);
  const askAnchor1 = clampBucket(lastClose + envSpan * 0.15);
  const askAnchor2 = clampBucket(recentCloseMax - envSpan * 0.04);
  const askSpoofAnchor = clampBucket(candles[spoofBar1].high + envSpan * 0.12);
  const bidAnchor1 = clampBucket(lastClose - envSpan * 0.15);
  const bidAnchor2 = clampBucket(recentCloseMin + envSpan * 0.04);
  const bidSpoofAnchor = clampBucket(candles[spoofBar2].low - envSpan * 0.12);

  veins.push(
    { priceBucket: askAnchor1, side: 'ask', strength: 3.15, startBar: Math.max(0, n - 86), endBar: n + 10 },
    { priceBucket: askAnchor2, side: 'ask', strength: 2.55, startBar: Math.max(0, n - 125), endBar: n + 10 },
    {
      priceBucket: askSpoofAnchor,
      side: 'ask',
      strength: 3.55,
      startBar: Math.max(0, spoofBar1 - 22),
      endBar: n + 10,
      spoofPullBar: spoofBar1,
    },
    { priceBucket: bidAnchor1, side: 'bid', strength: 3.2, startBar: Math.max(0, n - 92), endBar: n + 10 },
    { priceBucket: bidAnchor2, side: 'bid', strength: 2.6, startBar: Math.max(0, n - 135), endBar: n + 10 },
    {
      priceBucket: bidSpoofAnchor,
      side: 'bid',
      strength: 3.4,
      startBar: Math.max(0, spoofBar2 - 24),
      endBar: n + 10,
      spoofPullBar: spoofBar2,
    },
  );

  // Subtle secondary mid-depth liquidity shelves (smoothly tapered so they NEVER trigger false -100% spoofs)
  for (let k = 0; k < 4; k++) {
    const startBar = Math.max(0, n - 110 + k * 22);
    const refBar = candles[Math.min(n - 1, startBar + 8)];
    const isAsk = k % 2 === 0;
    const offset = (0.08 + rng() * 0.11) * envSpan * (isAsk ? 1 : -1);
    veins.push({
      priceBucket: clampBucket(refBar.close + offset),
      side: isAsk ? 'ask' : 'bid',
      strength: 1.85 + rng() * 0.45,
      startBar,
      endBar: Math.min(n + 8, startBar + 34 + Math.floor(rng() * 18)),
    });
  }

  const baseBucketUsd = cfg.baseDepthUsd / 14;
  const columns: BookmapColumn[] = [];
  const spoofPulls: SpoofPullEvent[] = [];
  const bubbles: TradeBubble[] = [];

  // Reference notional for bubble scaling
  const avgVol =
    candles.slice(recentStart).reduce((s, c) => s + c.volume, 0) /
    Math.max(1, n - recentStart);
  const refBubbleNotional = Math.max(
    10_000,
    avgVol * lastClose * cfg.contractMultiplierUsd * 0.35,
  );

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const barMid = (c.high + c.low) / 2;
    const rawCells: { priceBucket: number; bidUsd: number; askUsd: number }[] = [];

    for (const bucket of allBuckets) {
      const distBuckets = Math.abs(bucket - barMid) / Math.max(cfg.tickSize, bucketStep);
      // Populate rich ambient depth across full visible vertical horizon
      if (distBuckets > 26) continue;

      // Ambient institutional layered depth curve (silky Bookmap cloud around mid)
      const radialFalloff = Math.exp(-Math.pow((distBuckets - 4.8) / 9.2, 2));
      const wave = 0.76 + 0.24 * Math.sin(i * 0.09 + bucket * 0.015 + cfg.seed * 0.001);
      const microNoise = 0.86 + rng() * 0.28;
      let depthUsd = baseBucketUsd * (0.24 + radialFalloff * 0.88) * wave * microNoise;

      // Price sweeping right through a bucket absorbs resting depth
      if (bucket >= c.low && bucket <= c.high) {
        depthUsd *= 0.24;
      }

      const isAskSide = bucket > c.close;

      // Apply persistent institutional whale walls
      for (const vein of veins) {
        if (i < vein.startBar || i > vein.endBar) continue;
        if (Math.abs(bucket - vein.priceBucket) > bucketStep * 0.52) continue;

        if (vein.spoofPullBar !== undefined && i >= vein.spoofPullBar) {
          // Wall suddenly pulled! Drops ~81% instantaneously on spoofPullBar
          depthUsd = Math.min(depthUsd, baseBucketUsd * 0.45);
        } else {
          // Smooth organic ramp-in & taper-out on non-spoof veins
          const rampIn = Math.min(1, (i - vein.startBar + 1) / 4);
          const taperOut =
            vein.spoofPullBar === undefined ? Math.min(1, Math.max(0.15, (vein.endBar - i) / 9)) : 1;
          const veinWave = 0.93 + 0.14 * Math.sin(i * 0.22 + vein.strength);
          depthUsd = Math.max(depthUsd, baseBucketUsd * vein.strength * veinWave * rampIn * taperOut);
        }
      }

      rawCells.push({
        priceBucket: bucket,
        bidUsd: isAskSide ? 0 : depthUsd,
        askUsd: isAskSide ? depthUsd : 0,
      });
    }

    // On the very latest bar, blend real live L2 OrderBook depth directly
    if (i === n - 1) {
      const liveMap = new Map<number, { bidUsd: number; askUsd: number }>();
      for (const cell of rawCells) {
        liveMap.set(cell.priceBucket, { bidUsd: cell.bidUsd * 0.55, askUsd: cell.askUsd * 0.55 });
      }
      for (const lvl of book.bids) {
        const b = quantizePriceToBucket(lvl.price, bucketStep, cfg.tickSize);
        const cur = liveMap.get(b) ?? { bidUsd: 0, askUsd: 0 };
        cur.bidUsd += lvl.notionalUsd * 1.45;
        liveMap.set(b, cur);
      }
      for (const lvl of book.asks) {
        const b = quantizePriceToBucket(lvl.price, bucketStep, cfg.tickSize);
        const cur = liveMap.get(b) ?? { bidUsd: 0, askUsd: 0 };
        cur.askUsd += lvl.notionalUsd * 1.45;
        liveMap.set(b, cur);
      }
      rawCells.length = 0;
      for (const [priceBucket, v] of liveMap.entries()) {
        rawCells.push({ priceBucket, bidUsd: v.bidUsd, askUsd: v.askUsd });
      }
    }

    const totals = rawCells.map((rc) => rc.bidUsd + rc.askUsd);
    const whaleThresholdUsd = computePercentile(totals, WHALE_PERCENTILE);
    const scaleTop = Math.max(1, computePercentile(totals, 0.97));

    const cells: HeatmapCell[] = rawCells
      .map((rc) => {
        const total = rc.bidUsd + rc.askUsd;
        return {
          priceBucket: rc.priceBucket,
          bidDepthUsd: rc.bidUsd,
          askDepthUsd: rc.askUsd,
          totalDepthUsd: total,
          intensity: Math.max(0, Math.min(1, total / scaleTop)),
          side: (rc.bidUsd >= rc.askUsd ? 'bid' : 'ask') as 'bid' | 'ask',
          isWhaleWall: total >= whaleThresholdUsd && total > baseBucketUsd * 1.55,
        };
      })
      .sort((a, b) => a.priceBucket - b.priceBucket);

    const col: BookmapColumn = {
      barIndex: i,
      time: c.time,
      bucketStep,
      cells,
      whaleThresholdUsd,
    };

    if (i > 0) {
      // Check spoof pulls specifically at untouched price levels outside candle [low, high] (zero traded volume there!)
      const prevCol = columns[i - 1];
      const detected = detectSpoofPulls(
        prevCol,
        col,
        i,
        c.time,
        0,
        SPOOF_DROP_THRESHOLD,
      ).filter((ev) => ev.priceBucket > c.high + bucketStep * 0.4 || ev.priceBucket < c.low - bucketStep * 0.4);

      for (const ev of detected) {
        // Avoid duplicate spoof markers within 6 bars on same price bucket
        const recentDup = spoofPulls.some(
          (s) => Math.abs(s.barIndex - ev.barIndex) <= 6 && Math.abs(s.priceBucket - ev.priceBucket) <= bucketStep,
        );
        if (!recentDup) {
          spoofPulls.push(ev);
        }
      }
    }

    columns.push(col);

    // Seed crisp Volume Footprint Trade Bubbles on significant bars across recent 110 bars
    if (i >= Math.max(0, n - 115)) {
      const volRatio = c.volume / Math.max(1e-9, avgVol);
      if (volRatio >= 0.72 || i % 3 === 0 || i >= n - 6) {
        const side: OrderSide = c.close >= c.open ? 'buy' : 'sell';
        const execPrice = roundToTick(
          side === 'buy'
            ? c.open + (c.close - c.open) * (0.45 + rng() * 0.5)
            : c.open - (c.open - c.close) * (0.45 + rng() * 0.5),
          cfg.tickSize,
        );
        const bubbleQty = Math.max(
          cfg.lotSize,
          roundToLot(c.volume * (0.28 + rng() * 0.42), cfg.lotSize),
        );
        const notionalUsd = bubbleQty * execPrice * cfg.contractMultiplierUsd;
        const isWhale = volRatio >= 1.55 || notionalUsd >= refBubbleNotional * 2.4;
        bubbles.push({
          id: `BUB-${symbol}-${i}`,
          barIndex: i,
          time: c.time,
          price: execPrice,
          qty: bubbleQty,
          notionalUsd,
          side,
          radiusPx: computeBubbleRadius(notionalUsd, refBubbleNotional),
          isWhale,
        });
      }
    }
  }

  const latestCol = columns[columns.length - 1];
  const activeWhaleBids = latestCol.cells
    .filter((c) => c.isWhaleWall && c.side === 'bid')
    .sort((a, b) => b.totalDepthUsd - a.totalDepthUsd)
    .slice(0, 4)
    .map((c) => ({ price: c.priceBucket, depthUsd: c.totalDepthUsd }));

  const activeWhaleAsks = latestCol.cells
    .filter((c) => c.isWhaleWall && c.side === 'ask')
    .sort((a, b) => b.totalDepthUsd - a.totalDepthUsd)
    .slice(0, 4)
    .map((c) => ({ price: c.priceBucket, depthUsd: c.totalDepthUsd }));

  return {
    symbol,
    bucketStep,
    columns,
    bubbles: bubbles.slice(-110),
    spoofPulls: spoofPulls.slice(-10),
    whaleWallCount: activeWhaleBids.length + activeWhaleAsks.length,
    activeWhaleBids,
    activeWhaleAsks,
    seenTapeIds: [],
  };
}

/**
 * Updates Bookmap Heatmap, Spoof Detector & Trade Bubbles cleanly on every live market tick.
 */
export function stepBookmapOnTick(
  prev: BookmapState,
  candles: Candle[],
  book: OrderBook,
  tape: TapePrint[],
  tickCounter: number,
): BookmapState {
  if (candles.length === 0) return prev;
  if (prev.symbol !== book.symbol || prev.columns.length === 0) {
    return seedBookmapState(book.symbol, candles, book);
  }

  const cfg = MARKETS_BY_SYMBOL[book.symbol];
  const bucketStep = prev.bucketStep;
  const lastIdx = candles.length - 1;
  const lastCandle = candles[lastIdx];
  const prevLatestCol = prev.columns[prev.columns.length - 1];
  const rolledNewBar = candles.length > prev.columns.length || lastCandle.time > prevLatestCol.time;

  // Build updated column by blending prior persistent walls with current live L2 Book
  const cellMap = new Map<number, { bidUsd: number; askUsd: number }>();
  const rng = createSeededRng(cfg.seed + tickCounter * 4099);

  // Carry forward prior walls smoothly (exponential persistence = horizontal heatmap streaks)
  for (const old of prevLatestCol.cells) {
    const decay = rolledNewBar ? 0.88 : 0.94;
    const jitter = 0.94 + rng() * 0.12;
    const carryBid = old.priceBucket <= book.midPrice ? old.bidDepthUsd * decay * jitter : 0;
    const carryAsk = old.priceBucket > book.midPrice ? old.askDepthUsd * decay * jitter : 0;
    if (carryBid + carryAsk > 100) {
      cellMap.set(old.priceBucket, { bidUsd: carryBid, askUsd: carryAsk });
    }
  }

  // Inject live OrderBook levels
  for (const lvl of book.bids) {
    const b = quantizePriceToBucket(lvl.price, bucketStep, cfg.tickSize);
    const cur = cellMap.get(b) ?? { bidUsd: 0, askUsd: 0 };
    cur.bidUsd = cur.bidUsd * 0.55 + lvl.notionalUsd * 1.4;
    cellMap.set(b, cur);
  }
  for (const lvl of book.asks) {
    const b = quantizePriceToBucket(lvl.price, bucketStep, cfg.tickSize);
    const cur = cellMap.get(b) ?? { bidUsd: 0, askUsd: 0 };
    cur.askUsd = cur.askUsd * 0.55 + lvl.notionalUsd * 1.4;
    cellMap.set(b, cur);
  }

  // Periodic realistic institutional spoofing simulation: every 16 ticks, pull an outer whale wall >72%
  if (tickCounter > 0 && tickCounter % 16 === 0) {
    const outerWhale = prevLatestCol.cells.find(
      (c) => c.isWhaleWall && Math.abs(c.priceBucket - book.midPrice) > bucketStep * 2.5,
    );
    if (outerWhale) {
      const target = cellMap.get(outerWhale.priceBucket);
      if (target) {
        target.bidUsd *= 0.18;
        target.askUsd *= 0.18;
      }
    }
  }

  const baseBucketUsd = cfg.baseDepthUsd / 14;
  const totals = Array.from(cellMap.values()).map((v) => v.bidUsd + v.askUsd);
  const whaleThresholdUsd = computePercentile(totals, WHALE_PERCENTILE);
  const scaleTop = Math.max(1, computePercentile(totals, 0.97));

  const nextCells: HeatmapCell[] = Array.from(cellMap.entries())
    .map(([priceBucket, v]) => {
      const total = v.bidUsd + v.askUsd;
      return {
        priceBucket,
        bidDepthUsd: v.bidUsd,
        askDepthUsd: v.askUsd,
        totalDepthUsd: total,
        intensity: Math.max(0, Math.min(1, total / scaleTop)),
        side: (v.bidUsd >= v.askUsd ? 'bid' : 'ask') as 'bid' | 'ask',
        isWhaleWall: total >= whaleThresholdUsd && total > baseBucketUsd * 1.4,
      };
    })
    .sort((a, b) => a.priceBucket - b.priceBucket);

  const nextCol: BookmapColumn = {
    barIndex: lastIdx,
    time: lastCandle.time,
    bucketStep,
    cells: nextCells,
    whaleThresholdUsd,
  };

  // Detect live spoofing pulls
  const latestPrint = tape[0];
  const recentTradedUsd = latestPrint
    ? latestPrint.qty * latestPrint.price * cfg.contractMultiplierUsd
    : 0;
  const newlyDetected = detectSpoofPulls(
    prevLatestCol,
    nextCol,
    lastIdx,
    lastCandle.time,
    recentTradedUsd,
    SPOOF_DROP_THRESHOLD,
  );

  const nextSpoofs = [...prev.spoofPulls];
  for (const ev of newlyDetected) {
    const dup = nextSpoofs.some(
      (s) => Math.abs(s.barIndex - ev.barIndex) <= 3 && Math.abs(s.priceBucket - ev.priceBucket) <= bucketStep,
    );
    if (!dup) nextSpoofs.push(ev);
  }

  // Update columns list aligned 1:1 with candles length
  let nextColumns: BookmapColumn[];
  if (rolledNewBar) {
    nextColumns = [...prev.columns, nextCol].slice(-candles.length);
  } else {
    nextColumns = [...prev.columns.slice(0, -1), nextCol];
  }
  // Re-index columns cleanly
  nextColumns = nextColumns.map((col, idx) => ({ ...col, barIndex: idx }));

  // Append fresh Volume Footprint Trade Bubbles from unseen tape prints
  const seenSet = new Set(prev.seenTapeIds);
  const nextBubbles = [...prev.bubbles];
  const refNotional = Math.max(15_000, cfg.baseDepthUsd / 85);

  for (const p of tape.slice(0, 4)) {
    if (seenSet.has(p.id)) continue;
    seenSet.add(p.id);
    const notionalUsd = p.qty * p.price * cfg.contractMultiplierUsd;
    const isWhale = Boolean(p.isWhale) || notionalUsd >= refNotional * 2.2;
    nextBubbles.push({
      id: `BUB-${p.id}`,
      barIndex: lastIdx,
      time: lastCandle.time,
      price: p.price,
      qty: p.qty,
      notionalUsd,
      side: p.side,
      radiusPx: computeBubbleRadius(notionalUsd, refNotional),
      isWhale,
    });
  }

  // If bars rolled off the left edge (max 180 candles), shift bubble/spoof bar indices
  const shift = candles.length === prev.columns.length && rolledNewBar ? 1 : 0;
  const adjustedBubbles =
    shift > 0
      ? nextBubbles
          .map((b) => ({ ...b, barIndex: b.barIndex - shift }))
          .filter((b) => b.barIndex >= 0)
      : nextBubbles;
  const adjustedSpoofs =
    shift > 0
      ? nextSpoofs
          .map((s) => ({ ...s, barIndex: s.barIndex - shift }))
          .filter((s) => s.barIndex >= 0)
      : nextSpoofs;

  const activeWhaleBids = nextCells
    .filter((c) => c.isWhaleWall && c.side === 'bid')
    .sort((a, b) => b.totalDepthUsd - a.totalDepthUsd)
    .slice(0, 4)
    .map((c) => ({ price: c.priceBucket, depthUsd: c.totalDepthUsd }));

  const activeWhaleAsks = nextCells
    .filter((c) => c.isWhaleWall && c.side === 'ask')
    .sort((a, b) => b.totalDepthUsd - a.totalDepthUsd)
    .slice(0, 4)
    .map((c) => ({ price: c.priceBucket, depthUsd: c.totalDepthUsd }));

  return {
    symbol: book.symbol,
    bucketStep,
    columns: nextColumns,
    bubbles: adjustedBubbles.slice(-120),
    spoofPulls: adjustedSpoofs.slice(-12),
    whaleWallCount: activeWhaleBids.length + activeWhaleAsks.length,
    activeWhaleBids,
    activeWhaleAsks,
    seenTapeIds: Array.from(seenSet).slice(-120),
  };
}

// ---------------------------------------------------------------------------
// 2. TRADINGVIEW-PRO VIEWPORT (ZOOM/PAN), FIBONACCI & RISK-REWARD MATH
// ---------------------------------------------------------------------------

export function clampViewport(
  viewport: ChartViewport,
  totalCandles: number,
): ChartViewport {
  const safeTotal = Math.max(1, totalCandles);
  const maxAllowed = Math.min(MAX_VISIBLE_BARS, Math.max(MIN_VISIBLE_BARS, safeTotal));
  const minAllowed = Math.min(MIN_VISIBLE_BARS, safeTotal);
  const visibleBars = Math.round(
    Math.max(minAllowed, Math.min(maxAllowed, viewport.visibleBars)),
  );
  const maxOffset = Math.max(0, safeTotal - visibleBars);
  const rightOffsetBars = Math.round(
    Math.max(0, Math.min(maxOffset, viewport.rightOffsetBars)),
  );
  return { visibleBars, rightOffsetBars };
}

export function getVisibleSliceRange(
  viewport: ChartViewport,
  totalCandles: number,
): { startIdx: number; endIdx: number; count: number } {
  const clamped = clampViewport(viewport, totalCandles);
  const endIdx = Math.max(1, totalCandles - clamped.rightOffsetBars);
  const startIdx = Math.max(0, endIdx - clamped.visibleBars);
  return { startIdx, endIdx, count: Math.max(1, endIdx - startIdx) };
}

/**
 * Smooth cursor-anchored wheel zoom: keeps the candle under cursorRatio01 stationary.
 */
export function zoomViewportAtCursor(
  viewport: ChartViewport,
  totalCandles: number,
  zoomFactor: number, // <1 zooms in (fewer bars), >1 zooms out (more bars)
  cursorRatio01: number, // 0 = left edge, 1 = right edge
): ChartViewport {
  const cur = clampViewport(viewport, totalCandles);
  const ratio = Math.max(0, Math.min(1, cursorRatio01));
  const oldSlice = getVisibleSliceRange(cur, totalCandles);
  const anchorBar = oldSlice.startIdx + ratio * cur.visibleBars;

  const targetBars = Math.round(cur.visibleBars * zoomFactor);
  const safeBars = clampViewport({ visibleBars: targetBars, rightOffsetBars: 0 }, totalCandles).visibleBars;

  const newStart = anchorBar - ratio * safeBars;
  const newEnd = newStart + safeBars;
  const newRightOffset = totalCandles - newEnd;

  return clampViewport(
    { visibleBars: safeBars, rightOffsetBars: newRightOffset },
    totalCandles,
  );
}

/**
 * Horizontal drag pan across candle history.
 * Positive deltaBars pans left into older history (increases rightOffsetBars).
 */
export function panViewportByBars(
  viewport: ChartViewport,
  totalCandles: number,
  deltaBars: number,
): ChartViewport {
  const cur = clampViewport(viewport, totalCandles);
  return clampViewport(
    {
      visibleBars: cur.visibleBars,
      rightOffsetBars: cur.rightOffsetBars + deltaBars,
    },
    totalCandles,
  );
}

/**
 * Computes exact canonical 7-level Fibonacci Retracement prices from startPrice -> endPrice.
 */
export function computeFibonacciLevels(
  startPrice: number,
  endPrice: number,
): FibonacciLevelSpec[] {
  const diff = startPrice - endPrice;
  return FIBONACCI_RATIOS.map((ratio) => {
    const price = endPrice + diff * ratio;
    const palette = FIB_COLORS[ratio] ?? FIB_COLORS[0.5];
    return {
      ratio,
      label: ratio === 0 ? '0.0' : ratio === 1 ? '1.0' : ratio.toFixed(3),
      price,
      strokeColor: palette.stroke,
      fillColor: palette.fill,
    };
  });
}

/**
 * Trendline Δ Price & % Change calculation.
 */
export function computeTrendlineDelta(
  startPrice: number,
  endPrice: number,
): { deltaPrice: number; deltaPct: number; isUp: boolean } {
  const deltaPrice = endPrice - startPrice;
  const deltaPct = startPrice > 0 ? (deltaPrice / startPrice) * 100 : 0;
  return {
    deltaPrice,
    deltaPct,
    isUp: deltaPrice >= 0,
  };
}

/**
 * Computes exact Long / Short Risk-Reward Ratio, Reward USD, Risk USD & % moves.
 */
export function computeRiskRewardMetrics(
  box: Pick<RiskRewardDrawing, 'side' | 'entryPrice' | 'takeProfitPrice' | 'stopLossPrice' | 'qty'>,
  contractMultiplierUsd: number,
): RiskRewardMetrics {
  const dir = box.side === 'long' ? 1 : -1;
  const rewardPerUnit = (box.takeProfitPrice - box.entryPrice) * dir;
  const riskPerUnit = (box.entryPrice - box.stopLossPrice) * dir;

  const rewardUsd = Math.max(0, rewardPerUnit * box.qty * contractMultiplierUsd);
  const riskUsd = Math.max(0, riskPerUnit * box.qty * contractMultiplierUsd);

  const rewardPct = box.entryPrice > 0 ? (rewardPerUnit / box.entryPrice) * 100 : 0;
  const riskPct = box.entryPrice > 0 ? (riskPerUnit / box.entryPrice) * 100 : 0;
  const rrRatio = riskUsd > 1e-9 ? rewardUsd / riskUsd : 0;
  const isValid = rewardPerUnit > 0 && riskPerUnit > 0 && box.qty > 0;

  const fmtUsd = (n: number) =>
    Math.round(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const summaryLabel = `R:R 1 : ${rrRatio.toFixed(2)} | +$${fmtUsd(rewardUsd)} / -$${fmtUsd(riskUsd)}`;

  return {
    rewardUsd,
    riskUsd,
    rewardPct,
    riskPct,
    rrRatio,
    isValid,
    summaryLabel,
  };
}

/**
 * Drops a clean, pre-calibrated 1 : 2.5 Risk-Reward Position Planner Box on the chart.
 */
export function createDefaultRiskRewardBox(
  side: 'long' | 'short',
  barIndex: number,
  clickPrice: number,
  cfg: MarketConfig,
  qty?: number,
): RiskRewardDrawing {
  const entry = roundToTick(clickPrice, cfg.tickSize);
  const stepPct = Math.max(0.005, cfg.dailyVolatility * 0.28); // ~0.9% for BTC
  const tpDist = Math.max(cfg.tickSize * 5, entry * stepPct * 2.5);
  const slDist = Math.max(cfg.tickSize * 2, entry * stepPct);

  const takeProfitPrice = roundToTick(
    side === 'long' ? entry + tpDist : Math.max(cfg.tickSize, entry - tpDist),
    cfg.tickSize,
  );
  const stopLossPrice = roundToTick(
    side === 'long' ? Math.max(cfg.tickSize, entry - slDist) : entry + slDist,
    cfg.tickSize,
  );

  const defaultQty = qty ?? getQuickScalpQty(cfg.symbol);
  return {
    id: `RR-${side}-${barIndex}-${Math.round(entry * 10)}`,
    type: 'rr-box',
    side,
    startBar: barIndex,
    endBar: barIndex + 16,
    entryPrice: entry,
    takeProfitPrice,
    stopLossPrice,
    qty: defaultQty,
    leverage: Math.min(5, cfg.maxLeverage),
  };
}

/**
 * Updates Entry, Take-Profit, or Stop-Loss handle while preserving directional validity.
 */
export function updateRiskRewardHandle(
  box: RiskRewardDrawing,
  handle: 'entry' | 'tp' | 'sl',
  newPrice: number,
  tickSize: number,
): RiskRewardDrawing {
  const snapped = roundToTick(Math.max(tickSize, newPrice), tickSize);
  const minGap = tickSize * 2;

  if (handle === 'entry') {
    const delta = snapped - box.entryPrice;
    return {
      ...box,
      entryPrice: snapped,
      takeProfitPrice: roundToTick(Math.max(tickSize, box.takeProfitPrice + delta), tickSize),
      stopLossPrice: roundToTick(Math.max(tickSize, box.stopLossPrice + delta), tickSize),
    };
  }

  if (box.side === 'long') {
    if (handle === 'tp') {
      return { ...box, takeProfitPrice: Math.max(box.entryPrice + minGap, snapped) };
    }
    return { ...box, stopLossPrice: Math.min(box.entryPrice - minGap, snapped) };
  }

  // Short side
  if (handle === 'tp') {
    return { ...box, takeProfitPrice: Math.min(box.entryPrice - minGap, snapped) };
  }
  return { ...box, stopLossPrice: Math.max(box.entryPrice + minGap, snapped) };
}

// ---------------------------------------------------------------------------
// 3. LIVE ALGO BATTLE ARENA (YOU vs MM-Alpha vs Apex-Momentum)
// ---------------------------------------------------------------------------

const BOT_INITIAL_EQUITY_USD = 250_000;

export function getQuickScalpQty(symbol: MarketSymbol): number {
  switch (symbol) {
    case 'BTC/USDT':
      return 0.25;
    case 'ETH/USDT':
      return 4.0;
    case 'SOL/USDT':
      return 60;
    case 'VN30F1M':
      return 4;
    case 'XAU/USD':
      return 8;
    case 'NVDA/USD':
      return 120;
  }
}

function createInitialBot(
  id: 'mm-alpha' | 'apex-momentum',
  name: string,
  role: string,
  color: string,
): BattleBotAccount {
  return {
    id,
    name,
    role,
    color,
    initialEquityUsd: BOT_INITIAL_EQUITY_USD,
    cashUsd: BOT_INITIAL_EQUITY_USD,
    positionQty: 0,
    avgEntryPrice: 0,
    realizedPnlUsd: 0,
    unrealizedPnlUsd: 0,
    equityUsd: BOT_INITIAL_EQUITY_USD,
    pnlUsd: 0,
    pnlPct: 0,
    tradesCount: 0,
    winningTrades: 0,
    closingTrades: 0,
    winRatePct: 0,
    totalFeesUsd: 0,
    lastSignal: 'Scanning L2...',
    equityCurve: [0],
  };
}

export function createAlgoBattleState(
  symbol: MarketSymbol,
  humanEquityUsd: number,
  mode: BattleMode = 'sprint-60s',
  nowTs = Date.now(),
): AlgoBattleState {
  return {
    active: true,
    mode,
    symbol,
    startedAt: nowTs,
    elapsedSec: 0,
    durationSec: 60,
    finished: false,
    tickCount: 0,
    humanBaselineEquityUsd: humanEquityUsd,
    humanEquityCurve: [0],
    humanTrades: 0,
    humanWinningTrades: 0,
    humanClosingTrades: 0,
    bots: {
      'mm-alpha': createInitialBot('mm-alpha', 'MM-Alpha', 'Market Maker', '#a78bfa'),
      'apex-momentum': createInitialBot('apex-momentum', 'Apex-Momentum', 'Breakout Sniper', '#fbbf24'),
    },
    markers: [],
  };
}

function revalueBot(
  bot: BattleBotAccount,
  markPrice: number,
  contractMultiplierUsd: number,
): BattleBotAccount {
  const unrealizedPnlUsd =
    bot.positionQty !== 0
      ? (markPrice - bot.avgEntryPrice) * bot.positionQty * contractMultiplierUsd
      : 0;
  const equityUsd = bot.cashUsd + unrealizedPnlUsd;
  const pnlUsd = equityUsd - bot.initialEquityUsd;
  const pnlPct = (pnlUsd / bot.initialEquityUsd) * 100;
  const winRatePct =
    bot.closingTrades > 0 ? (bot.winningTrades / bot.closingTrades) * 100 : 0;

  return {
    ...bot,
    unrealizedPnlUsd,
    equityUsd,
    pnlUsd,
    pnlPct,
    winRatePct,
  };
}

/**
 * Pure deterministic bot execution with authentic average-cost position tracking & fees.
 */
export function applyBotExecution(
  bot: BattleBotAccount,
  side: OrderSide,
  qty: number,
  execPrice: number,
  feeRate: number,
  contractMultiplierUsd: number,
  markPrice: number,
  lotSize: number,
  signal: string,
): { bot: BattleBotAccount; realizedDelta: number } {
  const signedQty = side === 'buy' ? qty : -qty;
  const notional = qty * execPrice * contractMultiplierUsd;
  const feeUsd = notional * feeRate;

  let nextPos = bot.positionQty;
  let nextEntry = bot.avgEntryPrice;
  let realizedDelta = 0;
  let closingTrades = bot.closingTrades;
  let winningTrades = bot.winningTrades;

  if (Math.abs(bot.positionQty) < lotSize * 0.01) {
    // Opening fresh position
    nextPos = signedQty;
    nextEntry = execPrice;
  } else if (Math.sign(bot.positionQty) === Math.sign(signedQty)) {
    // Scaling into existing direction
    const absOld = Math.abs(bot.positionQty);
    const absNew = absOld + qty;
    nextPos = bot.positionQty + signedQty;
    nextEntry = (bot.avgEntryPrice * absOld + execPrice * qty) / absNew;
  } else {
    // Reducing, closing, or flipping
    const absOld = Math.abs(bot.positionQty);
    const closeQty = Math.min(absOld, qty);
    const dir = Math.sign(bot.positionQty);
    realizedDelta = (execPrice - bot.avgEntryPrice) * closeQty * contractMultiplierUsd * dir;
    closingTrades += 1;
    if (realizedDelta - feeUsd > 0) winningTrades += 1;

    const remainingSigned = bot.positionQty + signedQty;
    if (Math.abs(remainingSigned) < lotSize * 0.01) {
      nextPos = 0;
      nextEntry = 0;
    } else if (Math.sign(remainingSigned) === Math.sign(bot.positionQty)) {
      nextPos = remainingSigned;
      nextEntry = bot.avgEntryPrice;
    } else {
      nextPos = remainingSigned;
      nextEntry = execPrice;
    }
  }

  const updated: BattleBotAccount = {
    ...bot,
    cashUsd: bot.cashUsd + realizedDelta - feeUsd,
    positionQty: Number(nextPos.toFixed(6)),
    avgEntryPrice: nextEntry,
    realizedPnlUsd: bot.realizedPnlUsd + realizedDelta,
    totalFeesUsd: bot.totalFeesUsd + feeUsd,
    tradesCount: bot.tradesCount + 1,
    closingTrades,
    winningTrades,
    lastSignal: signal,
  };

  return {
    bot: revalueBot(updated, markPrice, contractMultiplierUsd),
    realizedDelta,
  };
}

function quickEmaLast(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

/**
 * Steps both institutional bots (`MM-Alpha` & `Apex-Momentum`) deterministically on every tick
 * using the live L2 orderbook, candles, and Bookmap Whale Walls.
 */
export function stepAlgoBattleTick(
  state: AlgoBattleState,
  market: MarketState,
  candles: Candle[],
  bookmap: BookmapState,
  humanEquityUsd: number,
  elapsedIncrementSec: number,
  nowTs = Date.now(),
): AlgoBattleState {
  if (!state.active || state.finished || candles.length === 0) return state;

  const cfg = MARKETS_BY_SYMBOL[market.symbol];
  const tickCount = state.tickCount + 1;
  const barIndex = candles.length - 1;
  const lastCandle = candles[barIndex];
  const mid = market.book.midPrice;
  const bestBid = market.book.bestBid;
  const bestAsk = market.book.bestAsk;

  const recentCloses = candles.slice(-22).map((c) => c.close);
  const sma8 =
    recentCloses.slice(-8).reduce((s, v) => s + v, 0) / Math.max(1, Math.min(8, recentCloses.length));
  const ema5 = quickEmaLast(recentCloses, 5);
  const ema13 = quickEmaLast(recentCloses, 13);

  const unitClip = getQuickScalpQty(market.symbol);
  const newMarkers: BattleExecutionMarker[] = [];

  // -------------------------------------------------------------------------
  // BOT 1: MM-Alpha (Inventory-Skewed Market Maker — violet)
  // Quotes tighter on low vol, skews quotes inversely to inventory, captures bid-ask spread
  // -------------------------------------------------------------------------
  let mmBot = state.bots['mm-alpha'];
  const mmClip = Math.max(cfg.lotSize, roundToLot(unitClip * 0.85, cfg.lotSize));
  const mmMaxInv = mmClip * 3;
  const invRatio = mmBot.positionQty / Math.max(cfg.lotSize, mmMaxInv); // -1..+1
  const spreadRatio = Math.max(0.00018, market.book.spreadAbs / Math.max(1, mid));
  const meanDev = (mid - sma8) / Math.max(1, sma8);

  // Maker passive fill price benefits from capturing half-spread
  const makerBuyPx = roundToTick(Math.min(mid, bestBid + cfg.tickSize * 0.5), cfg.tickSize);
  const makerSellPx = roundToTick(Math.max(mid, bestAsk - cfg.tickSize * 0.5), cfg.tickSize);

  let mmExecuted = false;
  if (mmBot.positionQty > cfg.lotSize * 0.1) {
    // Carrying Long inventory -> unwind on upward bounce or spread profit
    const unrealPct = (makerSellPx - mmBot.avgEntryPrice) / Math.max(1, mmBot.avgEntryPrice);
    if (unrealPct >= spreadRatio * 1.1 || invRatio > 0.65 || (tickCount % 3 === 0 && meanDev > 0.00015)) {
      const unwindQty = Math.min(Math.abs(mmBot.positionQty), mmClip);
      const res = applyBotExecution(
        mmBot,
        'sell',
        unwindQty,
        makerSellPx,
        MAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        `Ask Skew (${unrealPct >= 0 ? '+' : ''}${(unrealPct * 10_000).toFixed(1)}bp)`,
      );
      mmBot = res.bot;
      mmExecuted = true;
      newMarkers.push({
        id: `BM-MM-${tickCount}`,
        actor: 'mm-alpha',
        barIndex,
        time: lastCandle.time,
        side: 'sell',
        price: makerSellPx,
        qty: unwindQty,
        realizedPnlUsd: res.realizedDelta,
        reason: mmBot.lastSignal,
      });
    }
  } else if (mmBot.positionQty < -cfg.lotSize * 0.1) {
    // Carrying Short inventory -> cover on downward dip or spread profit
    const unrealPct = (mmBot.avgEntryPrice - makerBuyPx) / Math.max(1, mmBot.avgEntryPrice);
    if (unrealPct >= spreadRatio * 1.1 || invRatio < -0.65 || (tickCount % 3 === 0 && meanDev < -0.00015)) {
      const coverQty = Math.min(Math.abs(mmBot.positionQty), mmClip);
      const res = applyBotExecution(
        mmBot,
        'buy',
        coverQty,
        makerBuyPx,
        MAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        `Bid Skew (${unrealPct >= 0 ? '+' : ''}${(unrealPct * 10_000).toFixed(1)}bp)`,
      );
      mmBot = res.bot;
      mmExecuted = true;
      newMarkers.push({
        id: `BM-MM-${tickCount}`,
        actor: 'mm-alpha',
        barIndex,
        time: lastCandle.time,
        side: 'buy',
        price: makerBuyPx,
        qty: coverQty,
        realizedPnlUsd: res.realizedDelta,
        reason: mmBot.lastSignal,
      });
    }
  }

  // Quote passively into liquidity pullbacks when flat or light inventory
  if (!mmExecuted && Math.abs(mmBot.positionQty) < mmMaxInv * 0.9 && (tickCount === 1 || tickCount % 2 === 0)) {
    const quoteBias = -meanDev * 400 - invRatio * 0.8 + market.book.imbalance * 0.45;
    if (quoteBias >= 0.08) {
      const res = applyBotExecution(
        mmBot,
        'buy',
        mmClip,
        makerBuyPx,
        MAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        `Bid Quote Fill (Skew ${(-invRatio).toFixed(2)})`,
      );
      mmBot = res.bot;
      newMarkers.push({
        id: `BM-MM-${tickCount}`,
        actor: 'mm-alpha',
        barIndex,
        time: lastCandle.time,
        side: 'buy',
        price: makerBuyPx,
        qty: mmClip,
        realizedPnlUsd: res.realizedDelta,
        reason: mmBot.lastSignal,
      });
    } else if (quoteBias <= -0.08) {
      const res = applyBotExecution(
        mmBot,
        'sell',
        mmClip,
        makerSellPx,
        MAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        `Ask Quote Fill (Skew ${(-invRatio).toFixed(2)})`,
      );
      mmBot = res.bot;
      newMarkers.push({
        id: `BM-MM-${tickCount}`,
        actor: 'mm-alpha',
        barIndex,
        time: lastCandle.time,
        side: 'sell',
        price: makerSellPx,
        qty: mmClip,
        realizedPnlUsd: res.realizedDelta,
        reason: mmBot.lastSignal,
      });
    } else {
      mmBot = revalueBot(mmBot, mid, cfg.contractMultiplierUsd);
    }
  } else if (!mmExecuted) {
    mmBot = revalueBot(mmBot, mid, cfg.contractMultiplierUsd);
  }

  // -------------------------------------------------------------------------
  // BOT 2: Apex-Momentum (OFI + EMA Momentum + Whale Wall Breakout Sniper — amber)
  // -------------------------------------------------------------------------
  let apexBot = state.bots['apex-momentum'];
  const apexClip = Math.max(cfg.lotSize, roundToLot(unitClip * 1.15, cfg.lotSize));
  const emaDiffPct = ema13 > 0 ? ((ema5 - ema13) / ema13) * 100 : 0;
  const ofi = market.book.imbalance; // -1..+1
  const prevClose = recentCloses.length >= 2 ? recentCloses[recentCloses.length - 2] : mid;
  const barImpulsePct = prevClose > 0 ? ((mid - prevClose) / prevClose) * 100 : 0;

  // Whale wall breakthrough bonus: if spot breaks close to / above nearest Whale Ask or below Whale Bid
  const nearestAskWall = bookmap.activeWhaleAsks[0]?.price;
  const nearestBidWall = bookmap.activeWhaleBids[0]?.price;
  let whaleBreakSignal = 0;
  if (nearestAskWall && mid >= nearestAskWall * 0.9992) whaleBreakSignal = 0.65;
  else if (nearestBidWall && mid <= nearestBidWall * 1.0008) whaleBreakSignal = -0.65;

  const conviction = emaDiffPct * 2.4 + ofi * 0.95 + barImpulsePct * 3.2 + whaleBreakSignal;

  let apexExecuted = false;
  // Trailing stop / take-profit management
  if (apexBot.positionQty > cfg.lotSize * 0.1) {
    const roeMovePct = ((bestBid - apexBot.avgEntryPrice) / Math.max(1, apexBot.avgEntryPrice)) * 100;
    if (roeMovePct >= 0.16 || roeMovePct <= -0.11 || conviction < -0.35) {
      const closeQty = Math.abs(apexBot.positionQty);
      const res = applyBotExecution(
        apexBot,
        'sell',
        closeQty,
        bestBid,
        TAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        roeMovePct >= 0 ? `TP Exit (+${(roeMovePct * 100).toFixed(0)}bp)` : `Momentum Stop (${(roeMovePct * 100).toFixed(0)}bp)`,
      );
      apexBot = res.bot;
      apexExecuted = true;
      newMarkers.push({
        id: `BM-APX-${tickCount}`,
        actor: 'apex-momentum',
        barIndex,
        time: lastCandle.time,
        side: 'sell',
        price: bestBid,
        qty: closeQty,
        realizedPnlUsd: res.realizedDelta,
        reason: apexBot.lastSignal,
      });
    }
  } else if (apexBot.positionQty < -cfg.lotSize * 0.1) {
    const roeMovePct = ((apexBot.avgEntryPrice - bestAsk) / Math.max(1, apexBot.avgEntryPrice)) * 100;
    if (roeMovePct >= 0.16 || roeMovePct <= -0.11 || conviction > 0.35) {
      const closeQty = Math.abs(apexBot.positionQty);
      const res = applyBotExecution(
        apexBot,
        'buy',
        closeQty,
        bestAsk,
        TAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        roeMovePct >= 0 ? `Short TP (+${(roeMovePct * 100).toFixed(0)}bp)` : `Breakout Stop (${(roeMovePct * 100).toFixed(0)}bp)`,
      );
      apexBot = res.bot;
      apexExecuted = true;
      newMarkers.push({
        id: `BM-APX-${tickCount}`,
        actor: 'apex-momentum',
        barIndex,
        time: lastCandle.time,
        side: 'buy',
        price: bestAsk,
        qty: closeQty,
        realizedPnlUsd: res.realizedDelta,
        reason: apexBot.lastSignal,
      });
    }
  }

  // Fresh breakout entry when flat
  if (!apexExecuted && Math.abs(apexBot.positionQty) < cfg.lotSize * 0.1 && (tickCount === 2 || tickCount % 3 === 0 || Math.abs(conviction) > 0.42)) {
    if (conviction >= 0.14) {
      const res = applyBotExecution(
        apexBot,
        'buy',
        apexClip,
        bestAsk,
        TAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        whaleBreakSignal > 0 ? 'Whale Ask Breakout' : `OFI+EMA Long (${conviction.toFixed(2)})`,
      );
      apexBot = res.bot;
      newMarkers.push({
        id: `BM-APX-${tickCount}`,
        actor: 'apex-momentum',
        barIndex,
        time: lastCandle.time,
        side: 'buy',
        price: bestAsk,
        qty: apexClip,
        realizedPnlUsd: res.realizedDelta,
        reason: apexBot.lastSignal,
      });
    } else if (conviction <= -0.14) {
      const res = applyBotExecution(
        apexBot,
        'sell',
        apexClip,
        bestBid,
        TAKER_FEE_RATE,
        cfg.contractMultiplierUsd,
        mid,
        cfg.lotSize,
        whaleBreakSignal < 0 ? 'Whale Bid Breakdown' : `OFI+EMA Short (${conviction.toFixed(2)})`,
      );
      apexBot = res.bot;
      newMarkers.push({
        id: `BM-APX-${tickCount}`,
        actor: 'apex-momentum',
        barIndex,
        time: lastCandle.time,
        side: 'sell',
        price: bestBid,
        qty: apexClip,
        realizedPnlUsd: res.realizedDelta,
        reason: apexBot.lastSignal,
      });
    } else {
      apexBot = revalueBot(apexBot, mid, cfg.contractMultiplierUsd);
    }
  } else if (!apexExecuted) {
    apexBot = revalueBot(apexBot, mid, cfg.contractMultiplierUsd);
  }

  // Append racing equity curves
  const humanPnlUsd = humanEquityUsd - state.humanBaselineEquityUsd;
  const nextElapsed = state.elapsedSec + elapsedIncrementSec;
  const finished = state.mode === 'sprint-60s' && nextElapsed >= state.durationSec;

  return {
    ...state,
    elapsedSec: state.mode === 'sprint-60s' ? Math.min(state.durationSec, nextElapsed) : nextElapsed,
    finished,
    tickCount,
    humanEquityCurve: [...state.humanEquityCurve, Number(humanPnlUsd.toFixed(2))].slice(-90),
    bots: {
      'mm-alpha': {
        ...mmBot,
        equityCurve: [...mmBot.equityCurve, Number(mmBot.pnlUsd.toFixed(2))].slice(-90),
      },
      'apex-momentum': {
        ...apexBot,
        equityCurve: [...apexBot.equityCurve, Number(apexBot.pnlUsd.toFixed(2))].slice(-90),
      },
    },
    markers: [...state.markers, ...newMarkers].slice(-90),
    startedAt: state.startedAt || nowTs,
  };
}

/**
 * Records a Human Desk execution marker directly onto the Battle Arena chart & counters.
 */
export function recordHumanBattleFill(
  state: AlgoBattleState,
  side: OrderSide,
  qty: number,
  price: number,
  realizedPnlUsd: number,
  barIndex: number,
  time: number,
  reason = 'Manual Scalp',
): AlgoBattleState {
  if (!state.active) return state;
  const marker: BattleExecutionMarker = {
    id: `BM-YOU-${state.markers.length + 1}-${Math.round(price * 10)}`,
    actor: 'human',
    barIndex,
    time,
    side,
    price,
    qty,
    realizedPnlUsd,
    reason,
  };
  const closingDelta = realizedPnlUsd !== 0 ? 1 : 0;
  const winDelta = realizedPnlUsd > 0 ? 1 : 0;
  return {
    ...state,
    humanTrades: state.humanTrades + 1,
    humanClosingTrades: state.humanClosingTrades + closingDelta,
    humanWinningTrades: state.humanWinningTrades + winDelta,
    markers: [...state.markers, marker].slice(-90),
  };
}

/**
 * Ranks YOU vs MM-Alpha vs Apex-Momentum deterministically by live Battle PnL.
 */
export function rankBattleContestants(
  state: AlgoBattleState,
  humanCurrentEquityUsd: number,
  humanPosition?: Position,
): BattleLeaderboardEntry[] {
  const cfg = MARKETS_BY_SYMBOL[state.symbol];
  const humanPnlUsd = humanCurrentEquityUsd - state.humanBaselineEquityUsd;
  const humanPnlPct =
    state.humanBaselineEquityUsd > 0
      ? (humanPnlUsd / state.humanBaselineEquityUsd) * 100
      : 0;
  const humanWinRate =
    state.humanClosingTrades > 0
      ? (state.humanWinningTrades / state.humanClosingTrades) * 100
      : humanPnlUsd > 0 && state.humanTrades > 0
        ? 100
        : 0;

  const humanPosLabel = humanPosition
    ? `${humanPosition.side.toUpperCase()} ${humanPosition.qty.toFixed(cfg.qtyDecimals)}`
    : 'FLAT';

  const formatBotPos = (qty: number) =>
    Math.abs(qty) < cfg.lotSize * 0.05
      ? 'FLAT'
      : `${qty > 0 ? 'LONG' : 'SHORT'} ${Math.abs(qty).toFixed(cfg.qtyDecimals)}`;

  const mm = state.bots['mm-alpha'];
  const apex = state.bots['apex-momentum'];

  const raw: Omit<BattleLeaderboardEntry, 'rank'>[] = [
    {
      actor: 'human',
      name: 'YOU (Desk)',
      role: 'Human Trader',
      color: '#22d3ee',
      pnlUsd: humanPnlUsd,
      pnlPct: humanPnlPct,
      tradesCount: state.humanTrades,
      winRatePct: humanWinRate,
      positionLabel: humanPosLabel,
      lastSignal: humanPosition ? `Mark ${humanPosition.markPrice.toFixed(cfg.priceDecimals)}` : 'Ready to Scalp',
      equityCurve: state.humanEquityCurve,
    },
    {
      actor: 'mm-alpha',
      name: mm.name,
      role: mm.role,
      color: mm.color,
      pnlUsd: mm.pnlUsd,
      pnlPct: mm.pnlPct,
      tradesCount: mm.tradesCount,
      winRatePct: mm.winRatePct,
      positionLabel: formatBotPos(mm.positionQty),
      lastSignal: mm.lastSignal,
      equityCurve: mm.equityCurve,
    },
    {
      actor: 'apex-momentum',
      name: apex.name,
      role: apex.role,
      color: apex.color,
      pnlUsd: apex.pnlUsd,
      pnlPct: apex.pnlPct,
      tradesCount: apex.tradesCount,
      winRatePct: apex.winRatePct,
      positionLabel: formatBotPos(apex.positionQty),
      lastSignal: apex.lastSignal,
      equityCurve: apex.equityCurve,
    },
  ];

  // Deterministic tie-breaker: PnL desc -> trades desc -> actor order
  const orderPriority: Record<BattleLeaderboardEntry['actor'], number> = {
    human: 0,
    'mm-alpha': 1,
    'apex-momentum': 2,
  };

  raw.sort((a, b) => {
    if (Math.abs(b.pnlUsd - a.pnlUsd) > 1e-6) return b.pnlUsd - a.pnlUsd;
    if (b.tradesCount !== a.tradesCount) return b.tradesCount - a.tradesCount;
    return orderPriority[a.actor] - orderPriority[b.actor];
  });

  return raw.map((entry, idx) => ({
    ...entry,
    rank: (idx + 1) as 1 | 2 | 3,
  }));
}
