import {
  MARKETS_BY_SYMBOL,
  MARKET_LIST,
  TIMEFRAMES,
  TIMEFRAME_SECONDS,
  createSeededRng,
  gaussianSample,
  generateDeterministicCandles,
  roundToLot,
  roundToTick,
} from '../data/markets';
import type {
  Candle,
  DeskAccountState,
  DeskRiskSummary,
  ExecutionResult,
  FillRecord,
  MarketState,
  MarketSymbol,
  OrderBook,
  OrderBookLevel,
  OrderRequest,
  OrderSide,
  Position,
  PreTradeEstimate,
  QueueEntry,
  RestingOrder,
  ShockRegime,
  ShockType,
  TapePrint,
  Timeframe,
} from '../types/quant';

export const MAKER_FEE_RATE = 0.0002; // 0.02% (2 bps)
export const TAKER_FEE_RATE = 0.0005; // 0.05% (5 bps)
export const BOOK_DEPTH_LEVELS = 15;
export const DEFAULT_INITIAL_BALANCE_USD = 250_000;

let idSequence = 1000;
function nextId(prefix: string): string {
  idSequence += 1;
  return `${prefix}-${idSequence}`;
}

export function resetSequenceForTests(start = 1000): void {
  idSequence = start;
}

function rebuildSideLevels(
  symbol: MarketSymbol,
  rawLevels: OrderBookLevel[],
  side: 'bid' | 'ask',
): OrderBookLevel[] {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const filtered = rawLevels
    .map((lvl) => {
      const activeQueue = lvl.queue.filter((q) => q.qty > cfg.lotSize * 0.01);
      const totalQty = roundToLot(
        activeQueue.reduce((acc, q) => acc + q.qty, 0),
        cfg.lotSize,
      );
      return {
        price: roundToTick(lvl.price, cfg.tickSize),
        qty: totalQty,
        cumulativeQty: 0,
        notionalUsd: totalQty * lvl.price * cfg.contractMultiplierUsd,
        orderCount: activeQueue.length,
        hasUserOrder: activeQueue.some((q) => q.isUser),
        queue: activeQueue,
      };
    })
    .filter((lvl) => lvl.qty > 0);

  filtered.sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));

  let running = 0;
  for (const lvl of filtered) {
    running = roundToLot(running + lvl.qty, cfg.lotSize);
    lvl.cumulativeQty = running;
  }
  return filtered;
}

export function computeBookMetrics(
  symbol: MarketSymbol,
  bidsInput: OrderBookLevel[],
  asksInput: OrderBookLevel[],
  liquidityHealth = 100,
): OrderBook {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const bids = rebuildSideLevels(symbol, bidsInput, 'bid').slice(0, BOOK_DEPTH_LEVELS);
  const asks = rebuildSideLevels(symbol, asksInput, 'ask').slice(0, BOOK_DEPTH_LEVELS);

  const bestBid = bids.length > 0 ? bids[0].price : roundToTick(cfg.basePrice - cfg.tickSize, cfg.tickSize);
  const bestAsk = asks.length > 0 ? asks[0].price : roundToTick(cfg.basePrice + cfg.tickSize, cfg.tickSize);
  const midPrice = (bestBid + bestAsk) / 2;
  const spreadAbs = Math.max(0, bestAsk - bestBid);
  const spreadBps = midPrice > 0 ? (spreadAbs / midPrice) * 10_000 : 0;

  const bidDepthUsd = bids.reduce((sum, l) => sum + l.notionalUsd, 0);
  const askDepthUsd = asks.reduce((sum, l) => sum + l.notionalUsd, 0);
  const totalDepth = bidDepthUsd + askDepthUsd;
  const imbalance = totalDepth > 0 ? (bidDepthUsd - askDepthUsd) / totalDepth : 0;

  return {
    symbol,
    bids,
    asks,
    bestBid,
    bestAsk,
    midPrice,
    spreadAbs,
    spreadBps,
    bidDepthUsd,
    askDepthUsd,
    imbalance,
    liquidityHealth: Math.max(5, Math.min(100, Math.round(liquidityHealth))),
  };
}

/**
 * Generates an institutional 15-bid / 15-ask L2 Orderbook centered around `midPrice`.
 */
export function buildInstitutionalOrderBook(
  symbol: MarketSymbol,
  midPrice: number,
  seed: number,
  options?: {
    spreadTicks?: number;
    bidLiquidityScale?: number;
    askLiquidityScale?: number;
    liquidityHealth?: number;
    preserveUserOrders?: RestingOrder[];
  },
): OrderBook {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const rng = createSeededRng(seed);
  const spreadTicks = Math.max(1, options?.spreadTicks ?? 2);
  const bidScale = options?.bidLiquidityScale ?? 1;
  const askScale = options?.askLiquidityScale ?? 1;

  const halfSpread = Math.max(cfg.tickSize, roundToTick((spreadTicks * cfg.tickSize) / 2, cfg.tickSize));
  const topBid = roundToTick(midPrice - halfSpread, cfg.tickSize);
  const topAsk = roundToTick(Math.max(topBid + cfg.tickSize, midPrice + halfSpread), cfg.tickSize);

  const unitNotional = Math.max(1, midPrice * cfg.contractMultiplierUsd);
  const levelBaseUsd = cfg.baseDepthUsd / BOOK_DEPTH_LEVELS;

  // Step ticks scale smoothly for deep levels so 15 levels cover realistic institutional depth
  const tickStep = Math.max(cfg.tickSize, roundToTick(midPrice * 0.00035, cfg.tickSize));

  const bids: OrderBookLevel[] = [];
  const asks: OrderBookLevel[] = [];

  for (let i = 0; i < BOOK_DEPTH_LEVELS; i++) {
    const bidPrice = roundToTick(Math.max(cfg.tickSize, topBid - i * tickStep), cfg.tickSize);
    const askPrice = roundToTick(topAsk + i * tickStep, cfg.tickSize);
    const depthProfile = 0.55 + i * 0.14 + (i % 4 === 3 ? 0.45 : 0);

    const bidUsd = levelBaseUsd * depthProfile * (0.75 + rng() * 0.65) * bidScale;
    const askUsd = levelBaseUsd * depthProfile * (0.75 + rng() * 0.65) * askScale;

    const bidQty = Math.max(cfg.lotSize, roundToLot(bidUsd / unitNotional, cfg.lotSize));
    const askQty = Math.max(cfg.lotSize, roundToLot(askUsd / unitNotional, cfg.lotSize));

    const bidOrders = 2 + Math.floor(rng() * 5);
    const askOrders = 2 + Math.floor(rng() * 5);

    bids.push({
      price: bidPrice,
      qty: bidQty,
      cumulativeQty: 0,
      notionalUsd: bidQty * bidPrice * cfg.contractMultiplierUsd,
      orderCount: bidOrders,
      hasUserOrder: false,
      queue: splitIntoQueueEntries(bidQty, bidOrders, cfg.lotSize, `MM-B-${i}`, 1_700_000_000 + i),
    });

    asks.push({
      price: askPrice,
      qty: askQty,
      cumulativeQty: 0,
      notionalUsd: askQty * askPrice * cfg.contractMultiplierUsd,
      orderCount: askOrders,
      hasUserOrder: false,
      queue: splitIntoQueueEntries(askQty, askOrders, cfg.lotSize, `MM-A-${i}`, 1_700_000_000 + i),
    });
  }

  // Re-attach user resting limit / iceberg orders on the appropriate side
  if (options?.preserveUserOrders) {
    for (const ro of options.preserveUserOrders) {
      if (ro.symbol !== symbol || ro.status !== 'resting' || ro.remainingQty <= 0) continue;
      const visibleQty =
        ro.type === 'iceberg' && ro.displayQty
          ? Math.min(ro.displayQty, ro.remainingQty)
          : ro.remainingQty;
      const targetSide = ro.side === 'buy' ? bids : asks;
      const existing = targetSide.find((l) => Math.abs(l.price - ro.price) < cfg.tickSize * 0.5);
      const entry: QueueEntry = {
        orderId: ro.orderId,
        qty: visibleQty,
        timestamp: ro.timestamp,
        isUser: true,
        displayQty: ro.displayQty,
        reserveQty: ro.reserveQty,
      };
      if (existing) {
        existing.queue.push(entry);
      } else {
        targetSide.push({
          price: ro.price,
          qty: visibleQty,
          cumulativeQty: 0,
          notionalUsd: visibleQty * ro.price * cfg.contractMultiplierUsd,
          orderCount: 1,
          hasUserOrder: true,
          queue: [entry],
        });
      }
    }
  }

  return computeBookMetrics(symbol, bids, asks, options?.liquidityHealth ?? 100);
}

function splitIntoQueueEntries(
  totalQty: number,
  count: number,
  lotSize: number,
  prefix: string,
  baseTs: number,
): QueueEntry[] {
  const entries: QueueEntry[] = [];
  let remaining = totalQty;
  for (let k = 0; k < count; k++) {
    const share = k === count - 1 ? remaining : roundToLot(remaining / (count - k), lotSize);
    if (share > 0) {
      entries.push({
        orderId: `${prefix}-${k}`,
        qty: share,
        timestamp: baseTs + k * 10,
        isUser: false,
      });
      remaining = Math.max(0, roundToLot(remaining - share, lotSize));
    }
  }
  if (entries.length === 0 && totalQty > 0) {
    entries.push({
      orderId: `${prefix}-0`,
      qty: totalQty,
      timestamp: baseTs,
      isUser: false,
    });
  }
  return entries;
}

export function createInitialMarketState(symbol: MarketSymbol, seedOffset = 0): MarketState {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const candlesByTf = {} as Record<Timeframe, Candle[]>;
  for (const tf of TIMEFRAMES) {
    candlesByTf[tf] = generateDeterministicCandles(symbol, tf, 160, seedOffset);
  }
  const primary = candlesByTf['15m'];
  const lastCandle = primary[primary.length - 1];
  const open24h = primary[Math.max(0, primary.length - 96)].open;
  let high24h = lastCandle.high;
  let low24h = lastCandle.low;
  let volume24hUnits = 0;
  for (let i = Math.max(0, primary.length - 96); i < primary.length; i++) {
    high24h = Math.max(high24h, primary[i].high);
    low24h = Math.min(low24h, primary[i].low);
    volume24hUnits += primary[i].volume;
  }

  const book = buildInstitutionalOrderBook(symbol, lastCandle.close, cfg.seed + 777 + seedOffset);
  const rng = createSeededRng(cfg.seed + 999 + seedOffset);
  const tape: TapePrint[] = [];
  for (let i = 0; i < 18; i++) {
    const side: OrderSide = rng() > 0.48 ? 'buy' : 'sell';
    const px = side === 'buy' ? book.bestAsk : book.bestBid;
    const qty = Math.max(
      cfg.lotSize,
      roundToLot(
        (cfg.baseDepthUsd / 120 / Math.max(1, px * cfg.contractMultiplierUsd)) * (0.2 + rng() * 1.4),
        cfg.lotSize,
      ),
    );
    tape.push({
      id: `INIT-T-${symbol}-${i}`,
      price: px,
      qty,
      side,
      timestamp: lastCandle.time * 1000 - i * 1800,
    });
  }

  return {
    symbol,
    book,
    candlesByTf,
    lastPrice: lastCandle.close,
    open24h,
    high24h,
    low24h,
    change24hPct: ((lastCandle.close - open24h) / open24h) * 100,
    volume24hUsd: volume24hUnits * lastCandle.close * cfg.contractMultiplierUsd,
    tape,
    shockRegime: 'normal',
    tickCounter: 0,
  };
}

export function createInitialMarketsMap(): Record<MarketSymbol, MarketState> {
  const map = {} as Record<MarketSymbol, MarketState>;
  for (const m of MARKET_LIST) {
    map[m.symbol] = createInitialMarketState(m.symbol);
  }
  return map;
}

export function createInitialDeskAccount(
  initialBalanceUsd = DEFAULT_INITIAL_BALANCE_USD,
): DeskAccountState {
  return {
    initialBalanceUsd,
    cashBalanceUsd: initialBalanceUsd,
    realizedPnlUsd: 0,
    totalFeesUsd: 0,
    positions: {},
    restingOrders: [],
    fills: [],
  };
}

/**
 * Computes isolated liquidation price for a position.
 */
export function computeLiquidationPrice(
  side: 'long' | 'short',
  entryPrice: number,
  leverage: number,
  maintenanceMarginRate: number,
  tickSize: number,
): number {
  const safeLev = Math.max(1, leverage);
  const buffer = 1 / safeLev - maintenanceMarginRate;
  if (side === 'long') {
    const raw = entryPrice * (1 - Math.max(0.005, buffer));
    return roundToTick(Math.max(tickSize, raw), tickSize);
  }
  const raw = entryPrice * (1 + Math.max(0.005, buffer));
  return roundToTick(raw, tickSize);
}

/**
 * Pure pre-trade analytics estimator: simulates sweeping the opposite book
 * without mutating state to show exact VWAP, slippage bps, fee, margin, and liquidation price.
 */
export function previewOrderExecution(
  book: OrderBook,
  request: OrderRequest,
): PreTradeEstimate {
  const cfg = MARKETS_BY_SYMBOL[request.symbol];
  const qty = Math.max(cfg.lotSize, roundToLot(request.qty, cfg.lotSize));
  const leverage = Math.min(cfg.maxLeverage, Math.max(1, Math.round(request.leverage)));

  const oppositeLevels = request.side === 'buy' ? book.asks : book.bids;
  const referenceBest = request.side === 'buy' ? book.bestAsk : book.bestBid;

  let canFillImmediately = request.type === 'market' || request.type === 'twap';
  const limitPrice = request.price ?? referenceBest;

  if (request.type === 'limit' || request.type === 'iceberg') {
    canFillImmediately =
      request.side === 'buy' ? limitPrice >= book.bestAsk : limitPrice <= book.bestBid;
  } else if (request.type === 'stop-limit') {
    canFillImmediately = false;
  }

  let estVwap = limitPrice;
  let slippageBps = 0;
  let liquidity: 'maker' | 'taker' = canFillImmediately ? 'taker' : 'maker';

  if (canFillImmediately && oppositeLevels.length > 0) {
    let rem = qty;
    let cost = 0;
    let filled = 0;
    for (const lvl of oppositeLevels) {
      if (
        (request.type === 'limit' || request.type === 'iceberg') &&
        ((request.side === 'buy' && lvl.price > limitPrice) ||
          (request.side === 'sell' && lvl.price < limitPrice))
      ) {
        break;
      }
      const take = Math.min(rem, lvl.qty);
      cost += take * lvl.price;
      filled += take;
      rem -= take;
      if (rem <= 1e-12) break;
    }
    if (rem > 1e-12) {
      // Extrapolate deeper impact if sweeping past level 15
      const tailPrice = oppositeLevels[oppositeLevels.length - 1].price;
      const penaltyStep = request.side === 'buy' ? 1.004 : 0.996;
      cost += rem * tailPrice * penaltyStep;
      filled += rem;
    }
    estVwap = filled > 0 ? cost / filled : referenceBest;
    const rawSlip =
      request.side === 'buy'
        ? ((estVwap - referenceBest) / referenceBest) * 10_000
        : ((referenceBest - estVwap) / referenceBest) * 10_000;
    slippageBps = Math.max(0, Number(rawSlip.toFixed(2)));
    liquidity = 'taker';
  } else {
    estVwap = roundToTick(limitPrice, cfg.tickSize);
    slippageBps = 0;
    liquidity = 'maker';
  }

  const feeRate = liquidity === 'taker' ? TAKER_FEE_RATE : MAKER_FEE_RATE;
  const notionalUsd = qty * estVwap * cfg.contractMultiplierUsd;
  const feeUsd = notionalUsd * feeRate;
  const requiredMarginUsd = notionalUsd / leverage;
  const estLiquidationPrice = computeLiquidationPrice(
    request.side === 'buy' ? 'long' : 'short',
    estVwap,
    leverage,
    cfg.maintenanceMarginRate,
    cfg.tickSize,
  );

  return {
    estVwap: Number(estVwap.toFixed(cfg.priceDecimals + 2)),
    slippageBps,
    liquidity,
    feeRate,
    feeUsd,
    notionalUsd,
    requiredMarginUsd,
    estLiquidationPrice,
    canFillImmediately,
  };
}

/**
 * Updates position state, unrealized/realized PnL, margin, and liquidation price
 * after an executed fill.
 */
export function applyFillToAccount(
  account: DeskAccountState,
  fill: FillRecord,
  markPrice: number,
  leverage: number,
): DeskAccountState {
  const cfg = MARKETS_BY_SYMBOL[fill.symbol];
  const existing = account.positions[fill.symbol];
  const fillPosSide: 'long' | 'short' = fill.side === 'buy' ? 'long' : 'short';
  const safeLev = Math.min(cfg.maxLeverage, Math.max(1, leverage));

  let realizedDelta = 0;
  let nextPos: Position | undefined;

  if (!existing) {
    nextPos = buildPositionRecord(
      fill.symbol,
      fillPosSide,
      fill.qty,
      fill.price,
      markPrice,
      safeLev,
      fill.timestamp,
    );
  } else if (existing.side === fillPosSide) {
    // Scaling into existing position -> weighted average entry
    const totalQty = roundToLot(existing.qty + fill.qty, cfg.lotSize);
    const avgEntry = (existing.entryPrice * existing.qty + fill.price * fill.qty) / totalQty;
    nextPos = buildPositionRecord(
      fill.symbol,
      existing.side,
      totalQty,
      avgEntry,
      markPrice,
      safeLev,
      fill.timestamp,
    );
  } else {
    // Reducing, closing, or flipping position
    const closeQty = Math.min(existing.qty, fill.qty);
    const direction = existing.side === 'long' ? 1 : -1;
    realizedDelta = (fill.price - existing.entryPrice) * closeQty * cfg.contractMultiplierUsd * direction;
    const leftover = roundToLot(Math.abs(existing.qty - fill.qty), cfg.lotSize);

    if (leftover <= cfg.lotSize * 0.01) {
      nextPos = undefined;
    } else if (existing.qty > fill.qty) {
      nextPos = buildPositionRecord(
        fill.symbol,
        existing.side,
        leftover,
        existing.entryPrice,
        markPrice,
        existing.leverage,
        fill.timestamp,
      );
    } else {
      // Flipped direction
      nextPos = buildPositionRecord(
        fill.symbol,
        fillPosSide,
        leftover,
        fill.price,
        markPrice,
        safeLev,
        fill.timestamp,
      );
    }
  }

  const enrichedFill: FillRecord = {
    ...fill,
    realizedPnlUsd: realizedDelta,
  };

  const nextPositions = { ...account.positions };
  if (nextPos) {
    nextPositions[fill.symbol] = nextPos;
  } else {
    delete nextPositions[fill.symbol];
  }

  return {
    ...account,
    cashBalanceUsd: account.cashBalanceUsd + realizedDelta - fill.feeUsd,
    realizedPnlUsd: account.realizedPnlUsd + realizedDelta,
    totalFeesUsd: account.totalFeesUsd + fill.feeUsd,
    positions: nextPositions,
    fills: [enrichedFill, ...account.fills].slice(0, 200),
  };
}

export function buildPositionRecord(
  symbol: MarketSymbol,
  side: 'long' | 'short',
  qty: number,
  entryPrice: number,
  markPrice: number,
  leverage: number,
  timestamp: number,
): Position {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const direction = side === 'long' ? 1 : -1;
  const notionalEntry = qty * entryPrice * cfg.contractMultiplierUsd;
  const initialMarginUsd = notionalEntry / Math.max(1, leverage);
  const maintenanceMarginUsd = notionalEntry * cfg.maintenanceMarginRate;
  const unrealizedPnlUsd = (markPrice - entryPrice) * qty * cfg.contractMultiplierUsd * direction;
  const roePct = initialMarginUsd > 0 ? (unrealizedPnlUsd / initialMarginUsd) * 100 : 0;
  const liquidationPrice = computeLiquidationPrice(
    side,
    entryPrice,
    leverage,
    cfg.maintenanceMarginRate,
    cfg.tickSize,
  );
  const rawDist =
    side === 'long'
      ? ((markPrice - liquidationPrice) / Math.max(cfg.tickSize, markPrice)) * 100
      : ((liquidationPrice - markPrice) / Math.max(cfg.tickSize, markPrice)) * 100;

  return {
    symbol,
    side,
    qty,
    entryPrice,
    markPrice,
    leverage,
    initialMarginUsd,
    maintenanceMarginUsd,
    unrealizedPnlUsd,
    roePct,
    liquidationPrice,
    liquidationDistancePct: Math.max(0, rawDist),
    updatedAt: timestamp,
  };
}

export function revalueAccountPositions(
  account: DeskAccountState,
  markets: Record<MarketSymbol, MarketState>,
  nowTs: number,
): DeskAccountState {
  const nextPositions: Partial<Record<MarketSymbol, Position>> = {};
  let changed = false;
  for (const sym of Object.keys(account.positions) as MarketSymbol[]) {
    const pos = account.positions[sym];
    if (!pos) continue;
    const mark = markets[sym].book.midPrice;
    if (Math.abs(mark - pos.markPrice) > 1e-9) changed = true;
    nextPositions[sym] = buildPositionRecord(
      sym,
      pos.side,
      pos.qty,
      pos.entryPrice,
      mark,
      pos.leverage,
      nowTs,
    );
  }
  return changed ? { ...account, positions: nextPositions } : account;
}

export function computeDeskRiskSummary(account: DeskAccountState): DeskRiskSummary {
  let usedMarginUsd = 0;
  let unrealizedPnlUsd = 0;
  let grossExposureUsd = 0;
  let netExposureUsd = 0;

  for (const sym of Object.keys(account.positions) as MarketSymbol[]) {
    const pos = account.positions[sym];
    if (!pos) continue;
    const cfg = MARKETS_BY_SYMBOL[sym];
    const notional = pos.qty * pos.markPrice * cfg.contractMultiplierUsd;
    usedMarginUsd += pos.initialMarginUsd;
    unrealizedPnlUsd += pos.unrealizedPnlUsd;
    grossExposureUsd += notional;
    netExposureUsd += pos.side === 'long' ? notional : -notional;
  }

  const equityUsd = account.cashBalanceUsd + unrealizedPnlUsd;
  const freeMarginUsd = Math.max(0, equityUsd - usedMarginUsd);
  const marginRatioPct = equityUsd > 0 ? (usedMarginUsd / equityUsd) * 100 : 100;
  const effectiveLeverage = equityUsd > 0 ? grossExposureUsd / equityUsd : 0;

  return {
    equityUsd,
    cashBalanceUsd: account.cashBalanceUsd,
    usedMarginUsd,
    freeMarginUsd,
    marginRatioPct,
    unrealizedPnlUsd,
    realizedPnlUsd: account.realizedPnlUsd,
    totalFeesUsd: account.totalFeesUsd,
    grossExposureUsd,
    netExposureUsd,
    effectiveLeverage,
  };
}

/**
 * Core Price-Time Priority (FIFO) LOB sweep helper.
 */
function sweepOppositeLevels(
  symbol: MarketSymbol,
  side: OrderSide,
  qtyToFill: number,
  limitPrice: number | null,
  book: OrderBook,
  orderId: string,
  orderType: OrderRequest['type'],
  nowTs: number,
): {
  updatedBook: OrderBook;
  fills: FillRecord[];
  filledQty: number;
  vwapPrice: number;
  slippageBps: number;
  totalFeeUsd: number;
  tapePrints: TapePrint[];
} {
  const cfg = MARKETS_BY_SYMBOL[symbol];
  const bids = book.bids.map((l) => ({
    ...l,
    queue: l.queue.map((q) => ({ ...q })),
  }));
  const asks = book.asks.map((l) => ({
    ...l,
    queue: l.queue.map((q) => ({ ...q })),
  }));

  const targetLevels = side === 'buy' ? asks : bids;
  const referenceBest = side === 'buy' ? book.bestAsk : book.bestBid;

  let remaining = roundToLot(qtyToFill, cfg.lotSize);
  let totalCost = 0;
  let totalFilled = 0;
  let totalFeeUsd = 0;
  const fills: FillRecord[] = [];
  const tapePrints: TapePrint[] = [];

  for (const level of targetLevels) {
    if (remaining <= cfg.lotSize * 0.01) break;
    if (limitPrice !== null) {
      if (side === 'buy' && level.price > limitPrice) break;
      if (side === 'sell' && level.price < limitPrice) break;
    }

    // FIFO queue consumption at this price level
    let levelFilled = 0;
    for (const qEntry of level.queue) {
      if (remaining <= cfg.lotSize * 0.01) break;
      if (qEntry.isUser) continue; // self-trade prevention
      const take = Math.min(remaining, qEntry.qty);
      if (take <= 0) continue;
      qEntry.qty = roundToLot(qEntry.qty - take, cfg.lotSize);
      remaining = roundToLot(remaining - take, cfg.lotSize);
      levelFilled = roundToLot(levelFilled + take, cfg.lotSize);
    }

    if (levelFilled > 0) {
      const notionalUsd = levelFilled * level.price * cfg.contractMultiplierUsd;
      const feeUsd = notionalUsd * TAKER_FEE_RATE;
      const levelSlip =
        side === 'buy'
          ? Math.max(0, ((level.price - referenceBest) / referenceBest) * 10_000)
          : Math.max(0, ((referenceBest - level.price) / referenceBest) * 10_000);

      fills.push({
        fillId: nextId('FILL'),
        orderId,
        symbol,
        side,
        orderType,
        liquidity: 'taker',
        price: level.price,
        qty: levelFilled,
        notionalUsd,
        feeRate: TAKER_FEE_RATE,
        feeUsd,
        slippageBps: Number(levelSlip.toFixed(2)),
        realizedPnlUsd: 0,
        timestamp: nowTs,
      });

      tapePrints.push({
        id: nextId('TAPE'),
        price: level.price,
        qty: levelFilled,
        side,
        timestamp: nowTs,
        isWhale: notionalUsd >= 250_000,
      });

      totalCost += levelFilled * level.price;
      totalFilled = roundToLot(totalFilled + levelFilled, cfg.lotSize);
      totalFeeUsd += feeUsd;
    }
  }

  // If market/twap order sweeps past top 15 levels, fill remainder on synthetic liquidity backstop with realistic impact
  if (remaining > cfg.lotSize * 0.01 && limitPrice === null && targetLevels.length > 0) {
    const worstPrice = targetLevels[targetLevels.length - 1].price;
    const impactPrice = roundToTick(
      side === 'buy' ? worstPrice * 1.0045 : Math.max(cfg.tickSize, worstPrice * 0.9955),
      cfg.tickSize,
    );
    const notionalUsd = remaining * impactPrice * cfg.contractMultiplierUsd;
    const feeUsd = notionalUsd * TAKER_FEE_RATE;
    const backstopSlip =
      side === 'buy'
        ? Math.max(0, ((impactPrice - referenceBest) / referenceBest) * 10_000)
        : Math.max(0, ((referenceBest - impactPrice) / referenceBest) * 10_000);

    fills.push({
      fillId: nextId('FILL'),
      orderId,
      symbol,
      side,
      orderType,
      liquidity: 'taker',
      price: impactPrice,
      qty: remaining,
      notionalUsd,
      feeRate: TAKER_FEE_RATE,
      feeUsd,
      slippageBps: Number(backstopSlip.toFixed(2)),
      realizedPnlUsd: 0,
      timestamp: nowTs,
    });
    tapePrints.push({
      id: nextId('TAPE'),
      price: impactPrice,
      qty: remaining,
      side,
      timestamp: nowTs,
      isWhale: notionalUsd >= 250_000,
    });

    totalCost += remaining * impactPrice;
    totalFilled = roundToLot(totalFilled + remaining, cfg.lotSize);
    totalFeeUsd += feeUsd;
    remaining = 0;
  }

  const updatedBook = computeBookMetrics(symbol, bids, asks, book.liquidityHealth);
  const vwapPrice = totalFilled > 0 ? totalCost / totalFilled : referenceBest;
  const slippageBps =
    totalFilled > 0
      ? Number(
          Math.max(
            0,
            side === 'buy'
              ? ((vwapPrice - referenceBest) / referenceBest) * 10_000
              : ((referenceBest - vwapPrice) / referenceBest) * 10_000,
          ).toFixed(2),
        )
      : 0;

  return {
    updatedBook,
    fills,
    filledQty: totalFilled,
    vwapPrice,
    slippageBps,
    totalFeeUsd,
    tapePrints,
  };
}

function insertRestingUserOrderOnBook(
  book: OrderBook,
  order: RestingOrder,
): OrderBook {
  const cfg = MARKETS_BY_SYMBOL[order.symbol];
  const bids = book.bids.map((l) => ({ ...l, queue: l.queue.map((q) => ({ ...q })) }));
  const asks = book.asks.map((l) => ({ ...l, queue: l.queue.map((q) => ({ ...q })) }));

  const visibleQty =
    order.type === 'iceberg' && order.displayQty
      ? Math.min(order.displayQty, order.remainingQty)
      : order.remainingQty;

  if (visibleQty <= 0) return book;

  const targetSide = order.side === 'buy' ? bids : asks;
  const matchLevel = targetSide.find((l) => Math.abs(l.price - order.price) < cfg.tickSize * 0.5);
  const queueEntry: QueueEntry = {
    orderId: order.orderId,
    qty: visibleQty,
    timestamp: order.timestamp,
    isUser: true,
    displayQty: order.displayQty,
    reserveQty: order.reserveQty,
  };

  if (matchLevel) {
    matchLevel.queue.push(queueEntry);
  } else {
    targetSide.push({
      price: order.price,
      qty: visibleQty,
      cumulativeQty: 0,
      notionalUsd: visibleQty * order.price * cfg.contractMultiplierUsd,
      orderCount: 1,
      hasUserOrder: true,
      queue: [queueEntry],
    });
  }

  return computeBookMetrics(order.symbol, bids, asks, book.liquidityHealth);
}

/**
 * Executes Market, Limit, Stop-Limit, TWAP (multi-slice), and Iceberg orders
 * with strict margin checks, price-time priority, maker/taker fees, and live PnL updates.
 */
export function executeOrder(
  market: MarketState,
  account: DeskAccountState,
  request: OrderRequest,
  nowTs = Date.now(),
): {
  market: MarketState;
  account: DeskAccountState;
  result: ExecutionResult;
} {
  const cfg = MARKETS_BY_SYMBOL[request.symbol];
  const qty = roundToLot(request.qty, cfg.lotSize);
  const leverage = Math.min(cfg.maxLeverage, Math.max(1, Math.round(request.leverage)));

  if (!Number.isFinite(qty) || qty < cfg.lotSize) {
    return {
      market,
      account,
      result: {
        orderId: nextId('REJ'),
        accepted: false,
        reason: 'Invalid quantity below minimum lot size',
        vwapPrice: 0,
        filledQty: 0,
        remainingQty: 0,
        slippageBps: 0,
        totalFeeUsd: 0,
        fills: [],
        status: 'rejected',
      },
    };
  }

  const estimate = previewOrderExecution(market.book, { ...request, qty, leverage });
  const risk = computeDeskRiskSummary(account);
  const existingPos = account.positions[request.symbol];
  const isReducing =
    existingPos !== undefined &&
    ((existingPos.side === 'long' && request.side === 'sell') ||
      (existingPos.side === 'short' && request.side === 'buy')) &&
    qty <= existingPos.qty;

  if (!isReducing && estimate.requiredMarginUsd + estimate.feeUsd > risk.freeMarginUsd * 1.001) {
    return {
      market,
      account,
      result: {
        orderId: nextId('REJ'),
        accepted: false,
        reason: 'Insufficient free margin for order notional & leverage',
        vwapPrice: 0,
        filledQty: 0,
        remainingQty: qty,
        slippageBps: 0,
        totalFeeUsd: 0,
        fills: [],
        status: 'rejected',
      },
    };
  }

  const orderId = nextId('ORD');
  let nextMarket = market;
  let nextAccount = account;

  // 1. MARKET ORDER
  if (request.type === 'market') {
    const sweep = sweepOppositeLevels(
      request.symbol,
      request.side,
      qty,
      null,
      market.book,
      orderId,
      'market',
      nowTs,
    );
    for (const fill of sweep.fills) {
      nextAccount = applyFillToAccount(nextAccount, fill, sweep.updatedBook.midPrice, leverage);
    }
    nextMarket = applyExecutionToMarket(market, sweep.updatedBook, sweep.tapePrints, sweep.vwapPrice);

    return {
      market: nextMarket,
      account: nextAccount,
      result: {
        orderId,
        accepted: true,
        vwapPrice: sweep.vwapPrice,
        filledQty: sweep.filledQty,
        remainingQty: Math.max(0, roundToLot(qty - sweep.filledQty, cfg.lotSize)),
        slippageBps: sweep.slippageBps,
        totalFeeUsd: sweep.totalFeeUsd,
        fills: sweep.fills,
        status: 'filled',
      },
    };
  }

  // 2. STOP-LIMIT ORDER
  if (request.type === 'stop-limit') {
    const triggerPrice = roundToTick(
      request.triggerPrice ??
        (request.side === 'buy' ? market.book.bestAsk * 1.005 : market.book.bestBid * 0.995),
      cfg.tickSize,
    );
    const limitPrice = roundToTick(request.price ?? triggerPrice, cfg.tickSize);
    const resting: RestingOrder = {
      orderId,
      symbol: request.symbol,
      side: request.side,
      type: 'stop-limit',
      price: limitPrice,
      triggerPrice,
      triggered: false,
      totalQty: qty,
      filledQty: 0,
      remainingQty: qty,
      leverage,
      timestamp: nowTs,
      status: 'pending-trigger',
    };
    nextAccount = {
      ...nextAccount,
      restingOrders: [resting, ...nextAccount.restingOrders],
    };
    return {
      market: nextMarket,
      account: nextAccount,
      result: {
        orderId,
        accepted: true,
        vwapPrice: limitPrice,
        filledQty: 0,
        remainingQty: qty,
        slippageBps: 0,
        totalFeeUsd: 0,
        fills: [],
        restingOrder: resting,
        status: 'pending-trigger',
      },
    };
  }

  // 3. TWAP (MULTI-SLICE) ORDER
  if (request.type === 'twap') {
    const slices = Math.min(10, Math.max(2, Math.round(request.twapSlices ?? 5)));
    const firstSliceQty = Math.max(cfg.lotSize, roundToLot(qty / slices, cfg.lotSize));
    const remainingQty = Math.max(0, roundToLot(qty - firstSliceQty, cfg.lotSize));

    const sweep = sweepOppositeLevels(
      request.symbol,
      request.side,
      firstSliceQty,
      null,
      market.book,
      orderId,
      'twap',
      nowTs,
    );
    for (const fill of sweep.fills) {
      nextAccount = applyFillToAccount(nextAccount, fill, sweep.updatedBook.midPrice, leverage);
    }
    nextMarket = applyExecutionToMarket(market, sweep.updatedBook, sweep.tapePrints, sweep.vwapPrice);

    let resting: RestingOrder | undefined;
    if (remainingQty >= cfg.lotSize) {
      resting = {
        orderId,
        symbol: request.symbol,
        side: request.side,
        type: 'twap',
        price: sweep.vwapPrice,
        totalQty: qty,
        filledQty: sweep.filledQty,
        remainingQty,
        twapTotalSlices: slices,
        twapRemainingSlices: slices - 1,
        twapSliceQty: firstSliceQty,
        leverage,
        timestamp: nowTs,
        status: 'twap-active',
      };
      nextAccount = {
        ...nextAccount,
        restingOrders: [resting, ...nextAccount.restingOrders],
      };
    }

    return {
      market: nextMarket,
      account: nextAccount,
      result: {
        orderId,
        accepted: true,
        vwapPrice: sweep.vwapPrice,
        filledQty: sweep.filledQty,
        remainingQty,
        slippageBps: sweep.slippageBps,
        totalFeeUsd: sweep.totalFeeUsd,
        fills: sweep.fills,
        restingOrder: resting,
        status: resting ? 'twap-active' : 'filled',
      },
    };
  }

  // 4. LIMIT & 5. ICEBERG ORDERS
  const limitPrice = roundToTick(
    request.price ?? (request.side === 'buy' ? market.book.bestBid : market.book.bestAsk),
    cfg.tickSize,
  );
  const sweep = sweepOppositeLevels(
    request.symbol,
    request.side,
    qty,
    limitPrice,
    market.book,
    orderId,
    request.type,
    nowTs,
  );

  for (const fill of sweep.fills) {
    nextAccount = applyFillToAccount(nextAccount, fill, sweep.updatedBook.midPrice, leverage);
  }
  let workingBook = sweep.updatedBook;
  const remainingQty = Math.max(0, roundToLot(qty - sweep.filledQty, cfg.lotSize));

  let resting: RestingOrder | undefined;
  if (remainingQty >= cfg.lotSize) {
    const displayQty =
      request.type === 'iceberg'
        ? Math.min(
            remainingQty,
            Math.max(cfg.lotSize, roundToLot(request.icebergDisplayQty ?? remainingQty * 0.2, cfg.lotSize)),
          )
        : undefined;
    const reserveQty =
      request.type === 'iceberg' && displayQty !== undefined
        ? Math.max(0, roundToLot(remainingQty - displayQty, cfg.lotSize))
        : undefined;

    resting = {
      orderId,
      symbol: request.symbol,
      side: request.side,
      type: request.type,
      price: limitPrice,
      totalQty: qty,
      filledQty: sweep.filledQty,
      remainingQty,
      displayQty,
      reserveQty,
      leverage,
      timestamp: nowTs,
      status: 'resting',
    };
    workingBook = insertRestingUserOrderOnBook(workingBook, resting);
    nextAccount = {
      ...nextAccount,
      restingOrders: [resting, ...nextAccount.restingOrders],
    };
  }

  nextMarket = applyExecutionToMarket(
    market,
    workingBook,
    sweep.tapePrints,
    sweep.filledQty > 0 ? sweep.vwapPrice : market.lastPrice,
  );

  return {
    market: nextMarket,
    account: nextAccount,
    result: {
      orderId,
      accepted: true,
      vwapPrice: sweep.filledQty > 0 ? sweep.vwapPrice : limitPrice,
      filledQty: sweep.filledQty,
      remainingQty,
      slippageBps: sweep.slippageBps,
      totalFeeUsd: sweep.totalFeeUsd,
      fills: sweep.fills,
      restingOrder: resting,
      status:
        remainingQty <= 0
          ? 'filled'
          : sweep.filledQty > 0
            ? 'partial-resting'
            : 'resting',
    },
  };
}

function applyExecutionToMarket(
  market: MarketState,
  book: OrderBook,
  newPrints: TapePrint[],
  lastPrice: number,
): MarketState {
  const cfg = MARKETS_BY_SYMBOL[market.symbol];
  const tradeVolUsd = newPrints.reduce(
    (sum, p) => sum + p.qty * p.price * cfg.contractMultiplierUsd,
    0,
  );
  const nextCandles = updateLatestCandlePrice(market.candlesByTf, lastPrice, newPrints.reduce((s, p) => s + p.qty, 0));

  return {
    ...market,
    book,
    candlesByTf: nextCandles,
    lastPrice,
    high24h: Math.max(market.high24h, lastPrice),
    low24h: Math.min(market.low24h, lastPrice),
    change24hPct: ((lastPrice - market.open24h) / market.open24h) * 100,
    volume24hUsd: market.volume24hUsd + tradeVolUsd,
    tape: [...newPrints, ...market.tape].slice(0, 40),
  };
}

function updateLatestCandlePrice(
  candlesByTf: Record<Timeframe, Candle[]>,
  price: number,
  addedVolume: number,
  rollNewBar = false,
): Record<Timeframe, Candle[]> {
  const next = {} as Record<Timeframe, Candle[]>;
  for (const tf of TIMEFRAMES) {
    const arr = candlesByTf[tf];
    const last = arr[arr.length - 1];
    if (rollNewBar && tf === '1m') {
      const nextCandle: Candle = {
        time: last.time + TIMEFRAME_SECONDS[tf],
        open: last.close,
        high: Math.max(last.close, price),
        low: Math.min(last.close, price),
        close: price,
        volume: Math.max(0.01, addedVolume),
      };
      next[tf] = [...arr.slice(-179), nextCandle];
    } else {
      const updatedLast: Candle = {
        ...last,
        high: Math.max(last.high, price),
        low: Math.min(last.low, price),
        close: price,
        volume: Number((last.volume + addedVolume).toFixed(4)),
      };
      next[tf] = [...arr.slice(0, -1), updatedLast];
    }
  }
  return next;
}

/**
 * Steps resting TWAP slices, triggers Stop-Limit orders, and matches resting Limit/Iceberg
 * orders whose price has been crossed by the live market price.
 */
export function processRestingOrders(
  market: MarketState,
  account: DeskAccountState,
  nowTs: number,
): { market: MarketState; account: DeskAccountState } {
  const cfg = MARKETS_BY_SYMBOL[market.symbol];
  let nextMarket = market;
  let nextAccount = account;
  const surviving: RestingOrder[] = [];

  for (const order of account.restingOrders) {
    if (order.symbol !== market.symbol) {
      surviving.push(order);
      continue;
    }

    // 1. TWAP scheduled slice execution
    if (order.type === 'twap' && order.status === 'twap-active' && order.remainingQty > 0) {
      const slicesLeft = Math.max(1, order.twapRemainingSlices ?? 1);
      const sliceQty =
        slicesLeft === 1
          ? order.remainingQty
          : Math.min(order.remainingQty, Math.max(cfg.lotSize, order.twapSliceQty ?? order.remainingQty / slicesLeft));

      const sweep = sweepOppositeLevels(
        order.symbol,
        order.side,
        sliceQty,
        null,
        nextMarket.book,
        order.orderId,
        'twap',
        nowTs,
      );
      for (const fill of sweep.fills) {
        nextAccount = applyFillToAccount(nextAccount, fill, sweep.updatedBook.midPrice, order.leverage);
      }
      nextMarket = applyExecutionToMarket(nextMarket, sweep.updatedBook, sweep.tapePrints, sweep.vwapPrice);

      const newRem = Math.max(0, roundToLot(order.remainingQty - sweep.filledQty, cfg.lotSize));
      if (newRem >= cfg.lotSize && slicesLeft > 1) {
        surviving.push({
          ...order,
          filledQty: roundToLot(order.filledQty + sweep.filledQty, cfg.lotSize),
          remainingQty: newRem,
          twapRemainingSlices: slicesLeft - 1,
        });
      }
      continue;
    }

    // 2. Stop-Limit trigger check
    if (order.type === 'stop-limit' && order.status === 'pending-trigger' && order.triggerPrice !== undefined) {
      const triggered =
        order.side === 'buy'
          ? nextMarket.lastPrice >= order.triggerPrice
          : nextMarket.lastPrice <= order.triggerPrice;
      if (triggered) {
        const sweep = sweepOppositeLevels(
          order.symbol,
          order.side,
          order.remainingQty,
          order.price,
          nextMarket.book,
          order.orderId,
          'stop-limit',
          nowTs,
        );
        for (const fill of sweep.fills) {
          nextAccount = applyFillToAccount(nextAccount, fill, sweep.updatedBook.midPrice, order.leverage);
        }
        let workingBook = sweep.updatedBook;
        const newRem = Math.max(0, roundToLot(order.remainingQty - sweep.filledQty, cfg.lotSize));
        if (newRem >= cfg.lotSize) {
          const converted: RestingOrder = {
            ...order,
            triggered: true,
            status: 'resting',
            filledQty: roundToLot(order.filledQty + sweep.filledQty, cfg.lotSize),
            remainingQty: newRem,
          };
          workingBook = insertRestingUserOrderOnBook(workingBook, converted);
          surviving.push(converted);
        }
        nextMarket = applyExecutionToMarket(
          nextMarket,
          workingBook,
          sweep.tapePrints,
          sweep.filledQty > 0 ? sweep.vwapPrice : nextMarket.lastPrice,
        );
      } else {
        surviving.push(order);
      }
      continue;
    }

    // 3. Resting Limit / Iceberg Maker fill when market price touches or crosses limit price
    if (order.status === 'resting') {
      const crossed =
        order.side === 'buy'
          ? nextMarket.lastPrice <= order.price
          : nextMarket.lastPrice >= order.price;
      if (crossed) {
        const fillQty =
          order.type === 'iceberg' && order.displayQty
            ? Math.min(order.displayQty, order.remainingQty)
            : order.remainingQty;
        const notionalUsd = fillQty * order.price * cfg.contractMultiplierUsd;
        const feeUsd = notionalUsd * MAKER_FEE_RATE;
        const makerFill: FillRecord = {
          fillId: nextId('FILL'),
          orderId: order.orderId,
          symbol: order.symbol,
          side: order.side,
          orderType: order.type,
          liquidity: 'maker',
          price: order.price,
          qty: fillQty,
          notionalUsd,
          feeRate: MAKER_FEE_RATE,
          feeUsd,
          slippageBps: 0,
          realizedPnlUsd: 0,
          timestamp: nowTs,
        };
        nextAccount = applyFillToAccount(nextAccount, makerFill, nextMarket.book.midPrice, order.leverage);
        const newRem = Math.max(0, roundToLot(order.remainingQty - fillQty, cfg.lotSize));

        if (newRem >= cfg.lotSize) {
          // Iceberg peak replenishment
          const nextDisplay = order.displayQty ? Math.min(order.displayQty, newRem) : newRem;
          const nextReserve = Math.max(0, roundToLot(newRem - nextDisplay, cfg.lotSize));
          surviving.push({
            ...order,
            filledQty: roundToLot(order.filledQty + fillQty, cfg.lotSize),
            remainingQty: newRem,
            displayQty: nextDisplay,
            reserveQty: nextReserve,
            timestamp: nowTs, // loses time priority on peak refresh (authentic iceberg FIFO)
          });
        }
        continue;
      }
      surviving.push(order);
    }
  }

  return {
    market: nextMarket,
    account: {
      ...nextAccount,
      restingOrders: surviving,
    },
  };
}

/**
 * Deterministic institutional tick simulation: updates L2 orderbook, mid-price,
 * live candles, fill tape, and triggers any resting orders.
 */
export function simulateMarketTick(
  market: MarketState,
  account: DeskAccountState,
  nowTs = Date.now(),
): { market: MarketState; account: DeskAccountState } {
  const cfg = MARKETS_BY_SYMBOL[market.symbol];
  const tickNumber = market.tickCounter + 1;
  const rng = createSeededRng(cfg.seed + tickNumber * 7919);

  // Subtle institutional mean-reverting micro-drift + volatility pulse
  const stepVol = cfg.dailyVolatility * 0.018 * (market.shockRegime === 'normal' ? 1 : 1.75);
  const z = gaussianSample(rng);
  const revertPull = ((cfg.basePrice - market.lastPrice) / cfg.basePrice) * 0.004;
  const pctMove = z * stepVol + revertPull;

  const nextPrice = roundToTick(
    Math.max(cfg.tickSize * 10, market.lastPrice * (1 + pctMove)),
    cfg.tickSize,
  );

  const spreadTicks =
    market.shockRegime === 'normal'
      ? 1 + Math.floor(rng() * 2)
      : 3 + Math.floor(rng() * 4);
  const bidScale = market.shockRegime === 'flash-crash' ? 0.45 : 0.9 + rng() * 0.25;
  const askScale = market.shockRegime === 'short-squeeze' ? 0.45 : 0.9 + rng() * 0.25;

  const nextBook = buildInstitutionalOrderBook(
    market.symbol,
    nextPrice,
    cfg.seed + tickNumber * 313,
    {
      spreadTicks,
      bidLiquidityScale: bidScale,
      askLiquidityScale: askScale,
      liquidityHealth: Math.min(100, market.book.liquidityHealth + (market.shockRegime === 'normal' ? 2 : 1)),
      preserveUserOrders: account.restingOrders,
    },
  );

  const tapeSide: OrderSide = nextPrice >= market.lastPrice ? 'buy' : 'sell';
  const printQty = Math.max(
    cfg.lotSize,
    roundToLot(
      (cfg.baseDepthUsd / 140 / Math.max(1, nextPrice * cfg.contractMultiplierUsd)) * (0.25 + rng() * 1.4),
      cfg.lotSize,
    ),
  );
  const print: TapePrint = {
    id: nextId('T'),
    price: nextPrice,
    qty: printQty,
    side: tapeSide,
    timestamp: nowTs,
  };

  const rollNewBar = tickNumber % 2 === 0;
  const updatedCandles = updateLatestCandlePrice(market.candlesByTf, nextPrice, printQty, rollNewBar);

  let nextMarket: MarketState = {
    ...market,
    book: nextBook,
    candlesByTf: updatedCandles,
    lastPrice: nextPrice,
    high24h: Math.max(market.high24h, nextPrice),
    low24h: Math.min(market.low24h, nextPrice),
    change24hPct: ((nextPrice - market.open24h) / market.open24h) * 100,
    volume24hUsd: market.volume24hUsd + printQty * nextPrice * cfg.contractMultiplierUsd,
    tape: [print, ...market.tape].slice(0, 40),
    tickCounter: tickNumber,
  };

  const processed = processRestingOrders(nextMarket, account, nowTs);
  nextMarket = processed.market;
  return { market: nextMarket, account: processed.account };
}

/**
 * 1-Click Liquidity Stress Shock Lab:
 * - flash-crash (-10%): pulls 65% bid liquidity, widens spread 3.5x, injects panic crash bar
 * - short-squeeze (+12%): wipes overhead asks, launches +12% squeeze candle
 * - whale-sweep ($50M): sweeps real depth for $50,000,000 notional with authentic price impact
 * - restore-liquidity: market makers re-quote full 15-level tight spread around current mid
 */
export function applyLiquidityShock(
  market: MarketState,
  account: DeskAccountState,
  shockType: ShockType,
  nowTs = Date.now(),
): { market: MarketState; account: DeskAccountState; summary: string } {
  const cfg = MARKETS_BY_SYMBOL[market.symbol];
  const prevPrice = market.lastPrice;
  let targetPrice = prevPrice;
  let spreadTicks = 2;
  let bidScale = 1;
  let askScale = 1;
  let health = 100;
  let regime: ShockRegime = 'normal';
  const shockPrints: TapePrint[] = [];
  let summary = '';

  if (shockType === 'flash-crash') {
    targetPrice = roundToTick(prevPrice * 0.9, cfg.tickSize);
    spreadTicks = 8;
    bidScale = 0.35;
    askScale = 1.65;
    health = 32;
    regime = 'flash-crash';
    const panicQty = roundToLot(
      (cfg.baseDepthUsd * 1.8) / Math.max(1, targetPrice * cfg.contractMultiplierUsd),
      cfg.lotSize,
    );
    shockPrints.push(
      { id: nextId('SHK'), price: roundToTick(prevPrice * 0.96, cfg.tickSize), qty: panicQty * 0.4, side: 'sell', timestamp: nowTs - 80, isWhale: true },
      { id: nextId('SHK'), price: roundToTick(prevPrice * 0.925, cfg.tickSize), qty: panicQty * 0.35, side: 'sell', timestamp: nowTs - 40, isWhale: true },
      { id: nextId('SHK'), price: targetPrice, qty: panicQty * 0.25, side: 'sell', timestamp: nowTs, isWhale: true },
    );
    summary = `FLASH CRASH -10.0%: ${market.symbol} swept to ${targetPrice.toFixed(cfg.priceDecimals)}, bid depth pulled -65%`;
  } else if (shockType === 'short-squeeze') {
    targetPrice = roundToTick(prevPrice * 1.12, cfg.tickSize);
    spreadTicks = 7;
    bidScale = 1.75;
    askScale = 0.38;
    health = 38;
    regime = 'short-squeeze';
    const squeezeQty = roundToLot(
      (cfg.baseDepthUsd * 2.1) / Math.max(1, targetPrice * cfg.contractMultiplierUsd),
      cfg.lotSize,
    );
    shockPrints.push(
      { id: nextId('SHK'), price: roundToTick(prevPrice * 1.045, cfg.tickSize), qty: squeezeQty * 0.35, side: 'buy', timestamp: nowTs - 80, isWhale: true },
      { id: nextId('SHK'), price: roundToTick(prevPrice * 1.088, cfg.tickSize), qty: squeezeQty * 0.35, side: 'buy', timestamp: nowTs - 40, isWhale: true },
      { id: nextId('SHK'), price: targetPrice, qty: squeezeQty * 0.3, side: 'buy', timestamp: nowTs, isWhale: true },
    );
    summary = `SHORT SQUEEZE +12.0%: ${market.symbol} forced buy-ins to ${targetPrice.toFixed(cfg.priceDecimals)}`;
  } else if (shockType === 'whale-sweep') {
    const whaleNotionalUsd = 50_000_000;
    const bookDepth = Math.max(1_000_000, market.book.askDepthUsd);
    // Realistic square-root Kyle/Almgren-Chriss market impact capped cleanly
    const impactRatio = Math.min(0.068, Math.max(0.022, 0.014 * Math.sqrt(whaleNotionalUsd / bookDepth)));
    targetPrice = roundToTick(prevPrice * (1 + impactRatio), cfg.tickSize);
    spreadTicks = 6;
    bidScale = 1.4;
    askScale = 0.42;
    health = 46;
    regime = 'whale-impact';
    const whaleQty = Math.max(
      cfg.lotSize,
      roundToLot(whaleNotionalUsd / Math.max(1, targetPrice * cfg.contractMultiplierUsd), cfg.lotSize),
    );
    shockPrints.push(
      { id: nextId('WHL'), price: roundToTick(prevPrice * (1 + impactRatio * 0.45), cfg.tickSize), qty: roundToLot(whaleQty * 0.5, cfg.lotSize), side: 'buy', timestamp: nowTs - 50, isWhale: true },
      { id: nextId('WHL'), price: targetPrice, qty: roundToLot(whaleQty * 0.5, cfg.lotSize), side: 'buy', timestamp: nowTs, isWhale: true },
    );
    summary = `WHALE $50M SWEEP: +${(impactRatio * 100).toFixed(2)}% price impact across 15 ask levels`;
  } else {
    // restore-liquidity
    targetPrice = prevPrice;
    spreadTicks = 1;
    bidScale = 1.15;
    askScale = 1.15;
    health = 100;
    regime = 'normal';
    summary = `LIQUIDITY RESTORED: 15x15 institutional market-maker depth normalized on ${market.symbol}`;
  }

  const nextBook = buildInstitutionalOrderBook(
    market.symbol,
    targetPrice,
    cfg.seed + market.tickCounter * 97 + (nowTs % 9973),
    {
      spreadTicks,
      bidLiquidityScale: bidScale,
      askLiquidityScale: askScale,
      liquidityHealth: health,
      preserveUserOrders: account.restingOrders,
    },
  );

  // Inject an authentic shock candle across all timeframes when shock moves price
  const nextCandles = {} as Record<Timeframe, Candle[]>;
  const shockVolUnits = shockPrints.reduce((s, p) => s + p.qty, 0);
  for (const tf of TIMEFRAMES) {
    const arr = market.candlesByTf[tf];
    const last = arr[arr.length - 1];
    if (shockType === 'restore-liquidity') {
      nextCandles[tf] = arr;
    } else {
      const wickHi = Math.max(last.close, targetPrice) * (shockType === 'flash-crash' ? 1.003 : 1.008);
      const wickLo = Math.min(last.close, targetPrice) * (shockType === 'flash-crash' ? 0.992 : 0.997);
      const shockCandle: Candle = {
        time: last.time + TIMEFRAME_SECONDS[tf],
        open: last.close,
        high: roundToTick(wickHi, cfg.tickSize),
        low: roundToTick(Math.max(cfg.tickSize, wickLo), cfg.tickSize),
        close: targetPrice,
        volume: Math.max(cfg.lotSize, Number((last.volume * 2.8 + shockVolUnits).toFixed(cfg.qtyDecimals))),
      };
      nextCandles[tf] = [...arr.slice(-179), shockCandle];
    }
  }

  const shockNotionalUsd = shockPrints.reduce(
    (s, p) => s + p.qty * p.price * cfg.contractMultiplierUsd,
    0,
  );

  let nextMarket: MarketState = {
    ...market,
    book: nextBook,
    candlesByTf: nextCandles,
    lastPrice: targetPrice,
    high24h: Math.max(market.high24h, targetPrice),
    low24h: Math.min(market.low24h, targetPrice),
    change24hPct: ((targetPrice - market.open24h) / market.open24h) * 100,
    volume24hUsd: market.volume24hUsd + shockNotionalUsd,
    tape: [...shockPrints, ...market.tape].slice(0, 40),
    shockRegime: regime,
    tickCounter: market.tickCounter + 1,
  };

  // Evaluate resting stop-limit & resting limit orders against the shocked price
  const processed = processRestingOrders(nextMarket, account, nowTs);
  nextMarket = processed.market;
  let nextAccount = processed.account;

  // Update position mark price & liquidation distance immediately
  const existingPos = nextAccount.positions[market.symbol];
  if (existingPos) {
    nextAccount = {
      ...nextAccount,
      positions: {
        ...nextAccount.positions,
        [market.symbol]: buildPositionRecord(
          market.symbol,
          existingPos.side,
          existingPos.qty,
          existingPos.entryPrice,
          nextMarket.book.midPrice,
          existingPos.leverage,
          nowTs,
        ),
      },
    };
  }

  return { market: nextMarket, account: nextAccount, summary };
}

export function cancelRestingOrder(
  market: MarketState,
  account: DeskAccountState,
  orderId: string,
): { market: MarketState; account: DeskAccountState } {
  const remaining = account.restingOrders.filter((o) => o.orderId !== orderId);
  const cleanedBids = market.book.bids.map((l) => ({
    ...l,
    queue: l.queue.filter((q) => q.orderId !== orderId),
  }));
  const cleanedAsks = market.book.asks.map((l) => ({
    ...l,
    queue: l.queue.filter((q) => q.orderId !== orderId),
  }));

  return {
    market: {
      ...market,
      book: computeBookMetrics(market.symbol, cleanedBids, cleanedAsks, market.book.liquidityHealth),
    },
    account: {
      ...account,
      restingOrders: remaining,
    },
  };
}

/**
 * Real-time price amendment for a resting Limit / Iceberg / Stop-Limit order
 * (used by direct Chart Canvas vertical order-line dragging).
 */
export function modifyRestingOrderPrice(
  market: MarketState,
  account: DeskAccountState,
  orderId: string,
  newPrice: number,
  nowTs = Date.now(),
): { market: MarketState; account: DeskAccountState; updatedOrder?: RestingOrder; filledImmediately: boolean } {
  const target = account.restingOrders.find(
    (o) => o.orderId === orderId && o.symbol === market.symbol,
  );
  if (!target || (target.status !== 'resting' && target.status !== 'pending-trigger')) {
    return { market, account, filledImmediately: false };
  }

  const cfg = MARKETS_BY_SYMBOL[market.symbol];
  const snappedPrice = roundToTick(Math.max(cfg.tickSize, newPrice), cfg.tickSize);
  if (Math.abs(snappedPrice - target.price) < cfg.tickSize * 0.25) {
    return { market, account, updatedOrder: target, filledImmediately: false };
  }

  // Strip old queue entry from L2 book
  const cleanedBids = market.book.bids.map((l) => ({
    ...l,
    queue: l.queue.filter((q) => q.orderId !== orderId),
  }));
  const cleanedAsks = market.book.asks.map((l) => ({
    ...l,
    queue: l.queue.filter((q) => q.orderId !== orderId),
  }));
  let nextBook = computeBookMetrics(
    market.symbol,
    cleanedBids,
    cleanedAsks,
    market.book.liquidityHealth,
  );

  const deltaPrice = snappedPrice - target.price;
  const amended: RestingOrder = {
    ...target,
    price: snappedPrice,
    triggerPrice:
      target.type === 'stop-limit' && target.triggerPrice !== undefined
        ? roundToTick(Math.max(cfg.tickSize, target.triggerPrice + deltaPrice), cfg.tickSize)
        : target.triggerPrice,
    timestamp: nowTs,
  };

  if (amended.status === 'resting') {
    nextBook = insertRestingUserOrderOnBook(nextBook, amended);
  }

  const nextMarket: MarketState = {
    ...market,
    book: nextBook,
  };
  const nextAccount: DeskAccountState = {
    ...account,
    restingOrders: account.restingOrders.map((o) => (o.orderId === orderId ? amended : o)),
  };

  // If the amended limit price now crosses the live market, execute immediately via matching engine
  const processed = processRestingOrders(nextMarket, nextAccount, nowTs);
  const stillResting = processed.account.restingOrders.find((o) => o.orderId === orderId);
  return {
    market: processed.market,
    account: processed.account,
    updatedOrder: stillResting ?? amended,
    filledImmediately: !stillResting,
  };
}

export function closePositionAtMarket(
  market: MarketState,
  account: DeskAccountState,
  symbol: MarketSymbol,
  nowTs = Date.now(),
): { market: MarketState; account: DeskAccountState; result?: ExecutionResult } {
  const pos = account.positions[symbol];
  if (!pos) return { market, account };
  const closeSide: OrderSide = pos.side === 'long' ? 'sell' : 'buy';
  return executeOrder(
    market,
    account,
    {
      symbol,
      side: closeSide,
      type: 'market',
      qty: pos.qty,
      leverage: pos.leverage,
    },
    nowTs,
  );
}
