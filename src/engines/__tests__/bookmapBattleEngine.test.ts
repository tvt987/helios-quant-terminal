import { describe, expect, it } from 'vitest';
import { MARKETS_BY_SYMBOL, generateDeterministicCandles } from '../../data/markets';
import {
  FIBONACCI_RATIOS,
  MAX_VISIBLE_BARS,
  MIN_VISIBLE_BARS,
  SPOOF_DROP_THRESHOLD,
  applyBotExecution,
  clampViewport,
  computeBubbleRadius,
  computeBucketStep,
  computeFibonacciLevels,
  computePercentile,
  computeRiskRewardMetrics,
  computeTrendlineDelta,
  createAlgoBattleState,
  createDefaultRiskRewardBox,
  detectSpoofPulls,
  getQuickScalpQty,
  getVisibleSliceRange,
  panViewportByBars,
  quantizeOrderBookToCells,
  quantizePriceToBucket,
  rankBattleContestants,
  recordHumanBattleFill,
  seedBookmapState,
  stepAlgoBattleTick,
  stepBookmapOnTick,
  updateRiskRewardHandle,
  zoomViewportAtCursor,
} from '../bookmapBattleEngine';
import {
  MAKER_FEE_RATE,
  TAKER_FEE_RATE,
  createInitialDeskAccount,
  createInitialMarketState,
  executeOrder,
  modifyRestingOrderPrice,
  simulateMarketTick,
} from '../matchingEngine';
import type { BookmapColumn } from '../../types/quant';

describe('Bookmap Liquidity Heatmap & Spoofing Pull Detector', () => {
  it('computes exact linear-interpolated percentiles for whale threshold', () => {
    expect(computePercentile([10, 20, 30, 40, 50], 0.75)).toBeCloseTo(40, 6);
    expect(computePercentile([100, 200, 300, 400], 0.5)).toBeCloseTo(250, 6);
    expect(computePercentile([], 0.75)).toBe(0);
  });

  it('computes tick-aligned bucket steps and price quantization', () => {
    const candles = generateDeterministicCandles('BTC/USDT', '15m', 160);
    const cfg = MARKETS_BY_SYMBOL['BTC/USDT'];
    const step = computeBucketStep(candles, cfg.tickSize, 32);
    expect(step).toBeGreaterThanOrEqual(cfg.tickSize);
    expect(Math.round(step / cfg.tickSize) * cfg.tickSize).toBeCloseTo(step, 6);

    const q = quantizePriceToBucket(94851.3, step, cfg.tickSize);
    expect(q % cfg.tickSize).toBeCloseTo(0, 5);
  });

  it('quantizes L2 OrderBook levels and flags top-quartile Whale Walls', () => {
    const market = createInitialMarketState('BTC/USDT');
    const cfg = MARKETS_BY_SYMBOL['BTC/USDT'];
    const step = computeBucketStep(market.candlesByTf['15m'], cfg.tickSize);
    const { cells, whaleThresholdUsd } = quantizeOrderBookToCells(market.book, step, cfg.tickSize);

    expect(cells.length).toBeGreaterThan(0);
    expect(whaleThresholdUsd).toBeGreaterThan(0);
    const whales = cells.filter((c) => c.isWhaleWall);
    expect(whales.length).toBeGreaterThan(0);
    for (const w of whales) {
      expect(w.totalDepthUsd).toBeGreaterThanOrEqual(whaleThresholdUsd);
      expect(w.intensity).toBeGreaterThan(0);
      expect(w.intensity).toBeLessThanOrEqual(1);
    }
    // Cells sorted ascending by priceBucket
    for (let i = 1; i < cells.length; i++) {
      expect(cells[i].priceBucket).toBeGreaterThanOrEqual(cells[i - 1].priceBucket);
    }
  });

  it('seeds full historical Bookmap matrix deterministically with Whale Walls, Spoof Pulls & Trade Bubbles', () => {
    const market = createInitialMarketState('BTC/USDT');
    const bm1 = seedBookmapState('BTC/USDT', market.candlesByTf['15m'], market.book);
    const bm2 = seedBookmapState('BTC/USDT', market.candlesByTf['15m'], market.book);

    expect(bm1.columns.length).toBe(market.candlesByTf['15m'].length);
    expect(bm1.whaleWallCount).toBeGreaterThan(0);
    expect(bm1.bubbles.length).toBeGreaterThan(20);
    expect(bm1.spoofPulls.length).toBeGreaterThanOrEqual(1);
    // Strict determinism check
    expect(bm1.whaleWallCount).toBe(bm2.whaleWallCount);
    expect(bm1.spoofPulls.length).toBe(bm2.spoofPulls.length);
    expect(bm1.bubbles[0].notionalUsd).toBe(bm2.bubbles[0].notionalUsd);
  });

  it('detects genuine Spoof Pull when whale wall drops >= 65% without matching traded volume', () => {
    const prevCol: BookmapColumn = {
      barIndex: 50,
      time: 1_700_000_000,
      bucketStep: 50,
      whaleThresholdUsd: 500_000,
      cells: [
        {
          priceBucket: 95200,
          bidDepthUsd: 0,
          askDepthUsd: 1_000_000,
          totalDepthUsd: 1_000_000,
          intensity: 0.95,
          side: 'ask',
          isWhaleWall: true,
        },
      ],
    };
    const nextCol: BookmapColumn = {
      ...prevCol,
      barIndex: 51,
      time: 1_700_000_900,
      cells: [
        {
          priceBucket: 95200,
          bidDepthUsd: 0,
          askDepthUsd: 180_000, // 82% drop!
          totalDepthUsd: 180_000,
          intensity: 0.18,
          side: 'ask',
          isWhaleWall: false,
        },
      ],
    };

    const events = detectSpoofPulls(prevCol, nextCol, 51, 1_700_000_900, 45_000, SPOOF_DROP_THRESHOLD);
    expect(events).toHaveLength(1);
    expect(events[0].priceBucket).toBe(95200);
    expect(events[0].side).toBe('ask');
    expect(events[0].dropPct).toBeCloseTo(0.82, 2);
  });

  it('does NOT trigger Spoof Pull when depth drop was legitimately absorbed by high traded volume', () => {
    const prevCol: BookmapColumn = {
      barIndex: 50,
      time: 1_700_000_000,
      bucketStep: 50,
      whaleThresholdUsd: 500_000,
      cells: [
        {
          priceBucket: 95200,
          bidDepthUsd: 0,
          askDepthUsd: 1_000_000,
          totalDepthUsd: 1_000_000,
          intensity: 0.95,
          side: 'ask',
          isWhaleWall: true,
        },
      ],
    };
    const nextCol: BookmapColumn = {
      ...prevCol,
      barIndex: 51,
      cells: [
        {
          priceBucket: 95200,
          bidDepthUsd: 0,
          askDepthUsd: 150_000,
          totalDepthUsd: 150_000,
          intensity: 0.15,
          side: 'ask',
          isWhaleWall: false,
        },
      ],
    };

    // $750k traded against $850k drop => real absorption, NOT spoofing
    const events = detectSpoofPulls(prevCol, nextCol, 51, 1_700_000_900, 750_000, SPOOF_DROP_THRESHOLD);
    expect(events).toHaveLength(0);
  });

  it('does NOT trigger Spoof Pull for non-whale cells or shallow drops (< 65%)', () => {
    const prevCol: BookmapColumn = {
      barIndex: 50,
      time: 1_700_000_000,
      bucketStep: 50,
      whaleThresholdUsd: 800_000,
      cells: [
        {
          priceBucket: 94500,
          bidDepthUsd: 1_000_000,
          askDepthUsd: 0,
          totalDepthUsd: 1_000_000,
          intensity: 0.9,
          side: 'bid',
          isWhaleWall: true,
        },
        {
          priceBucket: 94400,
          bidDepthUsd: 300_000,
          askDepthUsd: 0,
          totalDepthUsd: 300_000,
          intensity: 0.3,
          side: 'bid',
          isWhaleWall: false,
        },
      ],
    };
    const nextCol: BookmapColumn = {
      ...prevCol,
      barIndex: 51,
      cells: [
        {
          ...prevCol.cells[0],
          bidDepthUsd: 550_000, // only 45% drop
          totalDepthUsd: 550_000,
        },
        {
          ...prevCol.cells[1],
          bidDepthUsd: 20_000, // 93% drop but NOT a whale wall
          totalDepthUsd: 20_000,
        },
      ],
    };
    expect(detectSpoofPulls(prevCol, nextCol, 51, 1_700_000_900, 0)).toHaveLength(0);
  });

  it('scales volume footprint bubble radius monotonically by sqrt(notional) within [3.2, 13.0]', () => {
    const rSmall = computeBubbleRadius(5_000, 100_000);
    const rMid = computeBubbleRadius(100_000, 100_000);
    const rWhale = computeBubbleRadius(1_600_000, 100_000);
    const rMega = computeBubbleRadius(90_000_000, 100_000);

    expect(rSmall).toBeGreaterThanOrEqual(3.2);
    expect(rMid).toBeGreaterThan(rSmall);
    expect(rWhale).toBeGreaterThan(rMid);
    expect(rMega).toBeLessThanOrEqual(13.0);
  });

  it('advances Bookmap state on live market ticks and records new trade bubbles without duplicating tape IDs', () => {
    let market = createInitialMarketState('BTC/USDT');
    let acc = createInitialDeskAccount();
    let bm = seedBookmapState('BTC/USDT', market.candlesByTf['15m'], market.book);
    const initialBubbles = bm.bubbles.length;

    for (let i = 0; i < 6; i++) {
      const stepped = simulateMarketTick(market, acc, 1_795_680_000_000 + i * 1000);
      market = stepped.market;
      acc = stepped.account;
      bm = stepBookmapOnTick(bm, market.candlesByTf['15m'], market.book, market.tape, market.tickCounter);
    }

    expect(bm.columns.length).toBe(market.candlesByTf['15m'].length);
    expect(bm.bubbles.length).toBeGreaterThanOrEqual(initialBubbles);
    const ids = bm.bubbles.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('TradingView Pro Viewport, Fibonacci, Trendline & Risk-Reward Math', () => {
  it('clamps viewport visibleBars to [24, 160] and rightOffsetBars to valid history bounds', () => {
    const tooSmall = clampViewport({ visibleBars: 5, rightOffsetBars: -10 }, 160);
    expect(tooSmall.visibleBars).toBe(MIN_VISIBLE_BARS);
    expect(tooSmall.rightOffsetBars).toBe(0);

    const tooLarge = clampViewport({ visibleBars: 400, rightOffsetBars: 500 }, 160);
    expect(tooLarge.visibleBars).toBe(MAX_VISIBLE_BARS);
    expect(tooLarge.rightOffsetBars).toBe(0);

    const panned = clampViewport({ visibleBars: 60, rightOffsetBars: 200 }, 160);
    expect(panned.visibleBars).toBe(60);
    expect(panned.rightOffsetBars).toBe(100);
  });

  it('zooms smoothly around cursor anchor ratio and clamps cleanly', () => {
    const initial = { visibleBars: 80, rightOffsetBars: 10 };
    const zoomedIn = zoomViewportAtCursor(initial, 160, 0.75, 0.5);
    expect(zoomedIn.visibleBars).toBe(60);
    // Anchor bar at center (50%): old anchor = (160 - 10 - 80) + 0.5*80 = 110
    const slice = getVisibleSliceRange(zoomedIn, 160);
    const newCenterBar = slice.startIdx + 0.5 * slice.count;
    expect(Math.abs(newCenterBar - 110)).toBeLessThanOrEqual(1);
  });

  it('pans horizontally across history without exceeding edges', () => {
    const start = { visibleBars: 60, rightOffsetBars: 0 };
    const pannedLeft = panViewportByBars(start, 160, 35);
    expect(pannedLeft.rightOffsetBars).toBe(35);
    const slice = getVisibleSliceRange(pannedLeft, 160);
    expect(slice.endIdx).toBe(125);
    expect(slice.startIdx).toBe(65);

    const pannedPastRight = panViewportByBars(pannedLeft, 160, -100);
    expect(pannedPastRight.rightOffsetBars).toBe(0);
  });

  it('computes all 7 canonical Fibonacci retracement levels accurately for bullish and bearish swings', () => {
    const bull = computeFibonacciLevels(100, 200);
    expect(bull).toHaveLength(FIBONACCI_RATIOS.length);
    expect(bull[0].price).toBeCloseTo(200, 6); // 0.0
    expect(bull[1].price).toBeCloseTo(176.4, 4); // 0.236
    expect(bull[2].price).toBeCloseTo(161.8, 4); // 0.382
    expect(bull[3].price).toBeCloseTo(150, 6); // 0.5
    expect(bull[4].price).toBeCloseTo(138.2, 4); // 0.618
    expect(bull[5].price).toBeCloseTo(121.4, 4); // 0.786
    expect(bull[6].price).toBeCloseTo(100, 6); // 1.0

    const bear = computeFibonacciLevels(200, 100);
    expect(bear[0].price).toBeCloseTo(100, 6);
    expect(bear[3].price).toBeCloseTo(150, 6);
    expect(bear[4].price).toBeCloseTo(161.8, 4);
    expect(bear[6].price).toBeCloseTo(200, 6);
  });

  it('calculates exact trendline price delta and percentage change', () => {
    const up = computeTrendlineDelta(90_000, 94_500);
    expect(up.deltaPrice).toBeCloseTo(4_500, 6);
    expect(up.deltaPct).toBeCloseTo(5.0, 6);
    expect(up.isUp).toBe(true);

    const down = computeTrendlineDelta(100, 92);
    expect(down.deltaPrice).toBeCloseTo(-8, 6);
    expect(down.deltaPct).toBeCloseTo(-8, 6);
    expect(down.isUp).toBe(false);
  });

  it('computes exact Long & Short Risk-Reward ratios, USD PnL and contract multiplier scaling', () => {
    const longMetrics = computeRiskRewardMetrics(
      {
        side: 'long',
        entryPrice: 95_000,
        takeProfitPrice: 97_500,
        stopLossPrice: 94_000,
        qty: 0.5,
      },
      1,
    );
    expect(longMetrics.isValid).toBe(true);
    expect(longMetrics.rewardUsd).toBeCloseTo(1_250, 4);
    expect(longMetrics.riskUsd).toBeCloseTo(500, 4);
    expect(longMetrics.rrRatio).toBeCloseTo(2.5, 4);
    expect(longMetrics.summaryLabel).toContain('1 : 2.50');

    // VN30F1M contractMultiplierUsd = 4
    const shortVn30 = computeRiskRewardMetrics(
      {
        side: 'short',
        entryPrice: 1350,
        takeProfitPrice: 1320,
        stopLossPrice: 1365,
        qty: 5,
      },
      4,
    );
    expect(shortVn30.isValid).toBe(true);
    expect(shortVn30.rewardUsd).toBeCloseTo(600, 4);
    expect(shortVn30.riskUsd).toBeCloseTo(300, 4);
    expect(shortVn30.rrRatio).toBeCloseTo(2.0, 4);
  });

  it('creates valid default 1:2.5 Risk-Reward boxes and clamps handle drags safely', () => {
    const cfg = MARKETS_BY_SYMBOL['BTC/USDT'];
    const longBox = createDefaultRiskRewardBox('long', 120, 95_000, cfg, 0.25);
    expect(longBox.takeProfitPrice).toBeGreaterThan(longBox.entryPrice);
    expect(longBox.stopLossPrice).toBeLessThan(longBox.entryPrice);
    const m0 = computeRiskRewardMetrics(longBox, cfg.contractMultiplierUsd);
    expect(m0.rrRatio).toBeCloseTo(2.5, 1);

    // Dragging TP below entry clamps strictly above entry
    const clampedTp = updateRiskRewardHandle(longBox, 'tp', 90_000, cfg.tickSize);
    expect(clampedTp.takeProfitPrice).toBeGreaterThan(clampedTp.entryPrice);

    // Dragging Entry shifts TP & SL together preserving R:R
    const shifted = updateRiskRewardHandle(longBox, 'entry', 96_000, cfg.tickSize);
    expect(shifted.entryPrice).toBe(96_000);
    expect(shifted.takeProfitPrice - shifted.entryPrice).toBeCloseTo(
      longBox.takeProfitPrice - longBox.entryPrice,
      4,
    );

    const shortBox = createDefaultRiskRewardBox('short', 120, 95_000, cfg, 0.25);
    expect(shortBox.takeProfitPrice).toBeLessThan(shortBox.entryPrice);
    expect(shortBox.stopLossPrice).toBeGreaterThan(shortBox.entryPrice);
    const clampedShortSl = updateRiskRewardHandle(shortBox, 'sl', 90_000, cfg.tickSize);
    expect(clampedShortSl.stopLossPrice).toBeGreaterThan(shortBox.entryPrice);
  });

  it('modifies resting limit order price on the matching engine and fills if dragged across spot', () => {
    let market = createInitialMarketState('BTC/USDT');
    let acc = createInitialDeskAccount();
    const bidPx = market.book.bestBid - 300;
    const placed = executeOrder(market, acc, {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'limit',
      qty: 0.2,
      price: bidPx,
      leverage: 5,
    });
    expect(placed.result.restingOrder).toBeDefined();
    market = placed.market;
    acc = placed.account;
    const orderId = placed.result.restingOrder!.orderId;

    // Amend to another resting price still below market
    const amended = modifyRestingOrderPrice(market, acc, orderId, bidPx + 120);
    expect(amended.filledImmediately).toBe(false);
    expect(amended.updatedOrder?.price).toBeCloseTo(bidPx + 120, 2);
    expect(amended.account.restingOrders.find((o) => o.orderId === orderId)?.price).toBeCloseTo(
      bidPx + 120,
      2,
    );

    // Dragging Buy Limit ABOVE live spot executes immediately!
    const crossed = modifyRestingOrderPrice(
      amended.market,
      amended.account,
      orderId,
      amended.market.lastPrice + 250,
    );
    expect(crossed.filledImmediately).toBe(true);
    expect(crossed.account.restingOrders.find((o) => o.orderId === orderId)).toBeUndefined();
    expect(crossed.account.positions['BTC/USDT']?.side).toBe('long');
  });
});

describe('Live Algo Battle Arena (YOU vs MM-Alpha vs Apex-Momentum)', () => {
  it('initializes clean 3-way Battle Arena with identical $0 starting PnL baseline', () => {
    const battle = createAlgoBattleState('BTC/USDT', 252_000, 'sprint-60s', 1_795_680_000_000);
    expect(battle.active).toBe(true);
    expect(battle.finished).toBe(false);
    expect(battle.bots['mm-alpha'].pnlUsd).toBe(0);
    expect(battle.bots['apex-momentum'].pnlUsd).toBe(0);
    const ranked = rankBattleContestants(battle, 252_000);
    expect(ranked).toHaveLength(3);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(ranked.every((r) => r.pnlUsd === 0)).toBe(true);
  });

  it('tracks bot average-cost entry, realized PnL, maker/taker fees and win rate accurately', () => {
    const battle = createAlgoBattleState('BTC/USDT', 250_000);
    const mm0 = battle.bots['mm-alpha'];
    const open = applyBotExecution(mm0, 'buy', 0.5, 95_000, MAKER_FEE_RATE, 1, 95_000, 0.001, 'Open');
    expect(open.bot.positionQty).toBeCloseTo(0.5, 6);
    expect(open.bot.avgEntryPrice).toBeCloseTo(95_000, 4);
    expect(open.bot.totalFeesUsd).toBeCloseTo(95_000 * 0.5 * MAKER_FEE_RATE, 4);

    // Close at +$1,000 profit
    const close = applyBotExecution(
      open.bot,
      'sell',
      0.5,
      97_000,
      TAKER_FEE_RATE,
      1,
      97_000,
      0.001,
      'Close',
    );
    expect(close.realizedDelta).toBeCloseTo(1_000, 4);
    expect(close.bot.positionQty).toBe(0);
    expect(close.bot.winningTrades).toBe(1);
    expect(close.bot.closingTrades).toBe(1);
    expect(close.bot.winRatePct).toBeCloseTo(100, 4);
    expect(close.bot.pnlUsd).toBeCloseTo(1_000 - close.bot.totalFeesUsd, 4);
  });

  it('executes both MM-Alpha and Apex-Momentum deterministically across live market ticks', () => {
    const runBattleSim = () => {
      let market = createInitialMarketState('BTC/USDT');
      let acc = createInitialDeskAccount();
      let bm = seedBookmapState('BTC/USDT', market.candlesByTf['15m'], market.book);
      let battle = createAlgoBattleState('BTC/USDT', 250_000, 'continuous', 1_795_680_000_000);

      for (let i = 1; i <= 24; i++) {
        const stepped = simulateMarketTick(market, acc, 1_795_680_000_000 + i * 1000);
        market = stepped.market;
        acc = stepped.account;
        bm = stepBookmapOnTick(bm, market.candlesByTf['15m'], market.book, market.tape, market.tickCounter);
        battle = stepAlgoBattleTick(
          battle,
          market,
          market.candlesByTf['15m'],
          bm,
          250_000,
          1.25,
          1_795_680_000_000 + i * 1000,
        );
      }
      return battle;
    };

    const run1 = runBattleSim();
    const run2 = runBattleSim();

    // Strict determinism
    expect(run1.bots['mm-alpha'].pnlUsd).toBeCloseTo(run2.bots['mm-alpha'].pnlUsd, 6);
    expect(run1.bots['apex-momentum'].pnlUsd).toBeCloseTo(run2.bots['apex-momentum'].pnlUsd, 6);
    expect(run1.markers.length).toBe(run2.markers.length);

    // Both institutional bots actively executed trades and generated chart markers
    expect(run1.bots['mm-alpha'].tradesCount).toBeGreaterThan(0);
    expect(run1.bots['apex-momentum'].tradesCount).toBeGreaterThan(0);
    expect(run1.markers.some((m) => m.actor === 'mm-alpha')).toBe(true);
    expect(run1.markers.some((m) => m.actor === 'apex-momentum')).toBe(true);
    expect(run1.humanEquityCurve.length).toBe(25);
  });

  it('records Human Desk execution markers and maintains strict descending PnL leaderboard order', () => {
    let battle = createAlgoBattleState('BTC/USDT', 250_000, 'sprint-60s');
    battle = recordHumanBattleFill(battle, 'buy', 0.25, 94_800, 0, 159, 1_795_680_000, 'Scalp Buy');
    battle = recordHumanBattleFill(battle, 'sell', 0.25, 95_400, 150, 159, 1_795_680_060, 'Scalp Exit');

    expect(battle.humanTrades).toBe(2);
    expect(battle.humanWinningTrades).toBe(1);
    expect(battle.markers.filter((m) => m.actor === 'human')).toHaveLength(2);

    // Human up +$850, MM-Alpha up +$120, Apex down -$95
    battle = {
      ...battle,
      bots: {
        'mm-alpha': { ...battle.bots['mm-alpha'], pnlUsd: 120, pnlPct: 0.048 },
        'apex-momentum': { ...battle.bots['apex-momentum'], pnlUsd: -95, pnlPct: -0.038 },
      },
    };

    const ranked = rankBattleContestants(battle, 250_850);
    expect(ranked[0].actor).toBe('human');
    expect(ranked[0].rank).toBe(1);
    expect(ranked[1].actor).toBe('mm-alpha');
    expect(ranked[1].rank).toBe(2);
    expect(ranked[2].actor).toBe('apex-momentum');
    expect(ranked[2].rank).toBe(3);
    expect(ranked[0].pnlUsd).toBeGreaterThan(ranked[1].pnlUsd);
    expect(ranked[1].pnlUsd).toBeGreaterThan(ranked[2].pnlUsd);
  });

  it('halts 60s Sprint Battle automatically once elapsedSec reaches durationSec', () => {
    const market = createInitialMarketState('BTC/USDT');
    const bm = seedBookmapState('BTC/USDT', market.candlesByTf['15m'], market.book);
    let battle = createAlgoBattleState('BTC/USDT', 250_000, 'sprint-60s');

    battle = stepAlgoBattleTick(battle, market, market.candlesByTf['15m'], bm, 250_000, 62);
    expect(battle.finished).toBe(true);
    expect(battle.elapsedSec).toBe(60);

    const tickBefore = battle.tickCount;
    const afterFinished = stepAlgoBattleTick(battle, market, market.candlesByTf['15m'], bm, 250_000, 5);
    expect(afterFinished.tickCount).toBe(tickBefore);
  });

  it('returns calibrated quick-scalp clip sizes across all 6 institutional markets', () => {
    expect(getQuickScalpQty('BTC/USDT')).toBe(0.25);
    expect(getQuickScalpQty('ETH/USDT')).toBeGreaterThan(0);
    expect(getQuickScalpQty('SOL/USDT')).toBeGreaterThan(0);
    expect(getQuickScalpQty('VN30F1M')).toBeGreaterThanOrEqual(1);
    expect(getQuickScalpQty('XAU/USD')).toBeGreaterThan(0);
    expect(getQuickScalpQty('NVDA/USD')).toBeGreaterThanOrEqual(1);
  });

  it('seeds clean finite Bookmap heatmaps across all 6 institutional markets', () => {
    const symbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'VN30F1M', 'XAU/USD', 'NVDA/USD'] as const;
    for (const sym of symbols) {
      const m = createInitialMarketState(sym);
      const bm = seedBookmapState(sym, m.candlesByTf['15m'], m.book);
      expect(bm.columns.length).toBe(m.candlesByTf['15m'].length);
      expect(bm.bucketStep).toBeGreaterThan(0);
      expect(bm.whaleWallCount).toBeGreaterThan(0);
      for (const cell of bm.columns[bm.columns.length - 1].cells) {
        expect(Number.isFinite(cell.totalDepthUsd)).toBe(true);
        expect(cell.intensity).toBeGreaterThanOrEqual(0);
        expect(cell.intensity).toBeLessThanOrEqual(1);
      }
    }
  });

  it('handles bot position flip from Long to Short with exact realized PnL and fresh entry price', () => {
    const battle = createAlgoBattleState('BTC/USDT', 250_000);
    const open = applyBotExecution(
      battle.bots['apex-momentum'],
      'buy',
      0.4,
      94_000,
      TAKER_FEE_RATE,
      1,
      94_000,
      0.001,
      'Open Long',
    );
    const flip = applyBotExecution(
      open.bot,
      'sell',
      0.9,
      95_000,
      TAKER_FEE_RATE,
      1,
      95_000,
      0.001,
      'Flip Short',
    );
    expect(flip.realizedDelta).toBeCloseTo(400, 4); // 0.4 * +$1000
    expect(flip.bot.positionQty).toBeCloseTo(-0.5, 6);
    expect(flip.bot.avgEntryPrice).toBeCloseTo(95_000, 4);
    expect(flip.bot.closingTrades).toBe(1);
    expect(flip.bot.winningTrades).toBe(1);
  });

  it('keeps Continuous Battle mode running indefinitely past 60 seconds', () => {
    const market = createInitialMarketState('ETH/USDT');
    const bm = seedBookmapState('ETH/USDT', market.candlesByTf['15m'], market.book);
    let battle = createAlgoBattleState('ETH/USDT', 250_000, 'continuous');
    battle = stepAlgoBattleTick(battle, market, market.candlesByTf['15m'], bm, 250_000, 95);
    expect(battle.finished).toBe(false);
    expect(battle.elapsedSec).toBeCloseTo(95, 4);
  });

  it('flags invalid Risk-Reward geometries cleanly when TP or SL violates side direction', () => {
    const invalidLong = computeRiskRewardMetrics(
      {
        side: 'long',
        entryPrice: 95_000,
        takeProfitPrice: 94_000, // below entry!
        stopLossPrice: 93_000,
        qty: 0.25,
      },
      1,
    );
    expect(invalidLong.isValid).toBe(false);
    expect(invalidLong.rewardUsd).toBe(0);

    const invalidShort = computeRiskRewardMetrics(
      {
        side: 'short',
        entryPrice: 95_000,
        takeProfitPrice: 94_000,
        stopLossPrice: 94_500, // below entry!
        qty: 0.25,
      },
      1,
    );
    expect(invalidShort.isValid).toBe(false);
    expect(invalidShort.riskUsd).toBe(0);
  });

  it('respects MIN_VISIBLE_BARS and MAX_VISIBLE_BARS on repeated extreme zoom gestures', () => {
    let vp = { visibleBars: 78, rightOffsetBars: 0 };
    for (let i = 0; i < 20; i++) {
      vp = zoomViewportAtCursor(vp, 160, 0.8, 0.5);
    }
    expect(vp.visibleBars).toBe(MIN_VISIBLE_BARS);

    for (let i = 0; i < 25; i++) {
      vp = zoomViewportAtCursor(vp, 160, 1.25, 0.5);
    }
    expect(vp.visibleBars).toBe(MAX_VISIBLE_BARS);
    expect(vp.rightOffsetBars).toBe(0);
  });

  it('separates bid vs ask sides cleanly in quantizeOrderBookToCells with custom threshold', () => {
    const market = createInitialMarketState('VN30F1M');
    const cfg = MARKETS_BY_SYMBOL.VN30F1M;
    const { cells, whaleThresholdUsd } = quantizeOrderBookToCells(market.book, 1.0, cfg.tickSize, 100);
    expect(whaleThresholdUsd).toBe(100);
    expect(cells.some((c) => c.side === 'bid')).toBe(true);
    expect(cells.some((c) => c.side === 'ask')).toBe(true);
    expect(cells.every((c) => c.isWhaleWall)).toBe(true);
  });

  it('re-seeds Bookmap gracefully if stepBookmapOnTick receives a switched symbol', () => {
    const btc = createInitialMarketState('BTC/USDT');
    const eth = createInitialMarketState('ETH/USDT');
    const bmBtc = seedBookmapState('BTC/USDT', btc.candlesByTf['15m'], btc.book);
    const switched = stepBookmapOnTick(bmBtc, eth.candlesByTf['15m'], eth.book, eth.tape, 1);
    expect(switched.symbol).toBe('ETH/USDT');
    expect(switched.columns.length).toBe(eth.candlesByTf['15m'].length);
  });
});
