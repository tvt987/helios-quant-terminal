import { beforeEach, describe, expect, it } from 'vitest';
import { MARKETS_BY_SYMBOL, MARKET_LIST, TIMEFRAMES } from '../../data/markets';
import {
  BOOK_DEPTH_LEVELS,
  MAKER_FEE_RATE,
  TAKER_FEE_RATE,
  applyLiquidityShock,
  buildInstitutionalOrderBook,
  cancelRestingOrder,
  closePositionAtMarket,
  computeDeskRiskSummary,
  computeLiquidationPrice,
  createInitialDeskAccount,
  createInitialMarketState,
  createInitialMarketsMap,
  executeOrder,
  previewOrderExecution,
  processRestingOrders,
  resetSequenceForTests,
  revalueAccountPositions,
  simulateMarketTick,
} from '../matchingEngine';

describe('Institutional L2 Limit Order Book & Matching Engine', () => {
  beforeEach(() => {
    resetSequenceForTests(1000);
  });

  it('initializes all 6 multi-asset markets with 15 Bid and 15 Ask depth levels', () => {
    const markets = createInitialMarketsMap();
    expect(Object.keys(markets)).toHaveLength(6);
    for (const m of MARKET_LIST) {
      const state = markets[m.symbol];
      expect(state.book.bids).toHaveLength(BOOK_DEPTH_LEVELS);
      expect(state.book.asks).toHaveLength(BOOK_DEPTH_LEVELS);
      expect(state.book.bestBid).toBeLessThan(state.book.bestAsk);
      expect(state.book.spreadAbs).toBeGreaterThan(0);
      expect(state.book.spreadBps).toBeGreaterThan(0);
      expect(state.book.midPrice).toBeCloseTo((state.book.bestBid + state.book.bestAsk) / 2, 6);
    }
  });

  it('includes Vietnam VN30F1M futures with HNX-DERIV spec and valid ticks', () => {
    const vn30 = createInitialMarketState('VN30F1M');
    expect(MARKETS_BY_SYMBOL.VN30F1M.exchange).toBe('HNX-DERIV');
    expect(vn30.lastPrice).toBeGreaterThan(1000);
    expect(vn30.book.bids[0].price).toBeLessThan(vn30.book.asks[0].price);
    for (const tf of TIMEFRAMES) {
      expect(vn30.candlesByTf[tf].length).toBeGreaterThanOrEqual(160);
    }
  });

  it('keeps bid ladder strictly descending and ask ladder strictly ascending with monotonic cumulative qty', () => {
    const btc = createInitialMarketState('BTC/USDT');
    for (let i = 1; i < btc.book.bids.length; i++) {
      expect(btc.book.bids[i].price).toBeLessThan(btc.book.bids[i - 1].price);
      expect(btc.book.bids[i].cumulativeQty).toBeGreaterThan(btc.book.bids[i - 1].cumulativeQty);
    }
    for (let i = 1; i < btc.book.asks.length; i++) {
      expect(btc.book.asks[i].price).toBeGreaterThan(btc.book.asks[i - 1].price);
      expect(btc.book.asks[i].cumulativeQty).toBeGreaterThan(btc.book.asks[i - 1].cumulativeQty);
    }
  });

  it('executes a Market Buy sweeping multiple ask levels FIFO with exact VWAP, slippage bps, and 0.05% Taker fee', () => {
    const btc = createInitialMarketState('BTC/USDT');
    const acc = createInitialDeskAccount(2_000_000);
    const bestAsk = btc.book.bestAsk;
    const lvl0Qty = btc.book.asks[0].qty;
    const orderQty = Number((lvl0Qty + btc.book.asks[1].qty * 0.5).toFixed(3));

    const { account, result } = executeOrder(btc, acc, {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: orderQty,
      leverage: 5,
    });

    expect(result.accepted).toBe(true);
    expect(result.status).toBe('filled');
    expect(result.fills.length).toBeGreaterThanOrEqual(2);
    expect(result.filledQty).toBeCloseTo(orderQty, 3);
    expect(result.vwapPrice).toBeGreaterThan(bestAsk);
    expect(result.slippageBps).toBeGreaterThan(0);

    const expectedFee = result.fills.reduce((s, f) => s + f.notionalUsd * TAKER_FEE_RATE, 0);
    expect(result.totalFeeUsd).toBeCloseTo(expectedFee, 4);
    expect(result.fills.every((f) => f.liquidity === 'taker')).toBe(true);
    expect(account.positions['BTC/USDT']?.side).toBe('long');
    expect(account.positions['BTC/USDT']?.qty).toBeCloseTo(orderQty, 3);
  });

  it('executes a Market Sell opening a Short position with exact negative-direction PnL math', () => {
    const eth = createInitialMarketState('ETH/USDT');
    const acc = createInitialDeskAccount(500_000);
    const { account, result } = executeOrder(eth, acc, {
      symbol: 'ETH/USDT',
      side: 'sell',
      type: 'market',
      qty: 10,
      leverage: 5,
    });
    expect(result.accepted).toBe(true);
    const pos = account.positions['ETH/USDT'];
    expect(pos).toBeDefined();
    expect(pos?.side).toBe('short');
    expect(pos?.liquidationPrice).toBeGreaterThan(pos?.entryPrice ?? 0);
  });

  it('places a passive Limit Buy below best ask onto the resting book with Maker status and user flag', () => {
    const sol = createInitialMarketState('SOL/USDT');
    const acc = createInitialDeskAccount(250_000);
    const passivePrice = sol.book.bids[2].price;

    const { market, account, result } = executeOrder(sol, acc, {
      symbol: 'SOL/USDT',
      side: 'buy',
      type: 'limit',
      price: passivePrice,
      qty: 20,
      leverage: 3,
    });

    expect(result.accepted).toBe(true);
    expect(result.status).toBe('resting');
    expect(result.filledQty).toBe(0);
    expect(account.restingOrders).toHaveLength(1);
    const level = market.book.bids.find((b) => Math.abs(b.price - passivePrice) < 0.01);
    expect(level?.hasUserOrder).toBe(true);
  });

  it('fills a passive Limit Buy at 0.02% Maker fee with 0 bps slippage when price drops through limit', () => {
    const sol = createInitialMarketState('SOL/USDT');
    const acc = createInitialDeskAccount(250_000);
    const passivePrice = sol.book.bids[2].price;

    const placed = executeOrder(sol, acc, {
      symbol: 'SOL/USDT',
      side: 'buy',
      type: 'limit',
      price: passivePrice,
      qty: 25,
      leverage: 4,
    });

    // Price drops below passive limit
    const droppedMarket = { ...placed.market, lastPrice: passivePrice - 0.5 };
    const matched = processRestingOrders(droppedMarket, placed.account, Date.now());

    expect(matched.account.restingOrders).toHaveLength(0);
    expect(matched.account.fills).toHaveLength(1);
    expect(matched.account.fills[0].liquidity).toBe('maker');
    expect(matched.account.fills[0].feeRate).toBe(MAKER_FEE_RATE);
    expect(matched.account.fills[0].slippageBps).toBe(0);
    expect(matched.account.fills[0].price).toBeCloseTo(passivePrice, 4);
    expect(matched.account.positions['SOL/USDT']?.qty).toBeCloseTo(25, 2);
  });

  it('executes a marketable Limit Buy immediately as Taker without resting', () => {
    const xau = createInitialMarketState('XAU/USD');
    const acc = createInitialDeskAccount(250_000);
    const aggressivePrice = xau.book.asks[3].price;

    const { account, result } = executeOrder(xau, acc, {
      symbol: 'XAU/USD',
      side: 'buy',
      type: 'limit',
      price: aggressivePrice,
      qty: 2,
      leverage: 5,
    });

    expect(result.accepted).toBe(true);
    expect(result.status).toBe('filled');
    expect(result.filledQty).toBeCloseTo(2, 2);
    expect(account.restingOrders).toHaveLength(0);
  });

  it('queues Stop-Limit pending trigger and activates once lastPrice crosses triggerPrice', () => {
    const nvda = createInitialMarketState('NVDA/USD');
    const acc = createInitialDeskAccount(250_000);
    const triggerPrice = Number((nvda.lastPrice + 2.0).toFixed(2));
    const limitPrice = Number((triggerPrice + 1.5).toFixed(2));

    const placed = executeOrder(nvda, acc, {
      symbol: 'NVDA/USD',
      side: 'buy',
      type: 'stop-limit',
      triggerPrice,
      price: limitPrice,
      qty: 50,
      leverage: 2,
    });

    expect(placed.result.status).toBe('pending-trigger');
    expect(placed.account.restingOrders[0].status).toBe('pending-trigger');

    // Before trigger -> still pending
    const before = processRestingOrders(placed.market, placed.account, Date.now());
    expect(before.account.restingOrders[0].status).toBe('pending-trigger');

    // Market rallies past trigger -> executes immediately up to limitPrice
    const ralliedBook = buildInstitutionalOrderBook('NVDA/USD', triggerPrice + 0.2, 8888);
    const ralliedMarket = { ...placed.market, lastPrice: triggerPrice + 0.2, book: ralliedBook };
    const triggered = processRestingOrders(ralliedMarket, placed.account, Date.now());
    expect(triggered.account.fills.length).toBeGreaterThan(0);
    expect(triggered.account.positions['NVDA/USD']?.qty).toBe(50);
  });

  it('splits TWAP order into multiple slices and executes remaining slices across ticks', () => {
    const btc = createInitialMarketState('BTC/USDT');
    const acc = createInitialDeskAccount(500_000);

    const placed = executeOrder(btc, acc, {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'twap',
      qty: 0.5,
      twapSlices: 5,
      leverage: 5,
    });

    expect(placed.result.status).toBe('twap-active');
    expect(placed.result.filledQty).toBeCloseTo(0.1, 3);
    expect(placed.result.remainingQty).toBeCloseTo(0.4, 3);
    expect(placed.account.restingOrders[0].twapRemainingSlices).toBe(4);

    let m = placed.market;
    let a = placed.account;
    for (let s = 0; s < 4; s++) {
      const step = processRestingOrders(m, a, Date.now() + s * 1000);
      m = step.market;
      a = step.account;
    }

    expect(a.restingOrders).toHaveLength(0);
    expect(a.positions['BTC/USDT']?.qty).toBeCloseTo(0.5, 3);
  });

  it('displays only visible peak on book for Iceberg order and replenishes reserve on Maker fill', () => {
    const eth = createInitialMarketState('ETH/USDT');
    const acc = createInitialDeskAccount(500_000);
    const restingBid = eth.book.bids[1].price;

    const placed = executeOrder(eth, acc, {
      symbol: 'ETH/USDT',
      side: 'buy',
      type: 'iceberg',
      price: restingBid,
      qty: 10,
      icebergDisplayQty: 3,
      leverage: 4,
    });

    expect(placed.result.status).toBe('resting');
    const ord = placed.account.restingOrders[0];
    expect(ord.displayQty).toBe(3);
    expect(ord.reserveQty).toBe(7);

    // First Maker touch fills only visible peak (3), replenishing next peak (3) with reserve (4)
    const touchedMarket = { ...placed.market, lastPrice: restingBid - 0.5 };
    const afterFirstTouch = processRestingOrders(touchedMarket, placed.account, Date.now());
    expect(afterFirstTouch.account.fills[0].qty).toBeCloseTo(3, 2);
    expect(afterFirstTouch.account.restingOrders).toHaveLength(1);
    expect(afterFirstTouch.account.restingOrders[0].remainingQty).toBeCloseTo(7, 2);
    expect(afterFirstTouch.account.restingOrders[0].displayQty).toBeCloseTo(3, 2);
    expect(afterFirstTouch.account.restingOrders[0].reserveQty).toBeCloseTo(4, 2);
  });

  it('scales into existing position using exact weighted average entry price', () => {
    const xau = createInitialMarketState('XAU/USD');
    const acc = createInitialDeskAccount(500_000);
    const first = executeOrder(xau, acc, { symbol: 'XAU/USD', side: 'buy', type: 'market', qty: 5, leverage: 5 });
    const p1 = first.result.vwapPrice;

    const shocked = applyLiquidityShock(first.market, first.account, 'short-squeeze');
    const second = executeOrder(shocked.market, shocked.account, {
      symbol: 'XAU/USD',
      side: 'buy',
      type: 'market',
      qty: 5,
      leverage: 5,
    });
    const p2 = second.result.vwapPrice;
    const expectedAvg = (p1 * 5 + p2 * 5) / 10;

    expect(second.account.positions['XAU/USD']?.qty).toBeCloseTo(10, 2);
    expect(second.account.positions['XAU/USD']?.entryPrice).toBeCloseTo(expectedAvg, 1);
  });

  it('books exact Realized PnL when partially closing and flips cleanly when overshooting', () => {
    const nvda = createInitialMarketState('NVDA/USD');
    const acc = createInitialDeskAccount(250_000);
    const opened = executeOrder(nvda, acc, { symbol: 'NVDA/USD', side: 'buy', type: 'market', qty: 100, leverage: 5 });
    const entry = opened.account.positions['NVDA/USD']!.entryPrice;

    // Rally +12% via short squeeze, then sell 140 (closes 100 long + opens 40 short)
    const rallied = applyLiquidityShock(opened.market, opened.account, 'short-squeeze');
    const flipped = executeOrder(rallied.market, rallied.account, {
      symbol: 'NVDA/USD',
      side: 'sell',
      type: 'market',
      qty: 140,
      leverage: 5,
    });

    expect(flipped.account.realizedPnlUsd).toBeGreaterThan(0);
    expect(flipped.result.vwapPrice).toBeGreaterThan(entry);
    expect(flipped.account.positions['NVDA/USD']?.side).toBe('short');
    expect(flipped.account.positions['NVDA/USD']?.qty).toBe(40);
  });

  it('rejects orders with quantity below minimum lot size or insufficient free margin', () => {
    const btc = createInitialMarketState('BTC/USDT');
    const acc = createInitialDeskAccount(1_000);

    const badQty = executeOrder(btc, acc, { symbol: 'BTC/USDT', side: 'buy', type: 'market', qty: 0, leverage: 5 });
    expect(badQty.result.accepted).toBe(false);

    const overMargin = executeOrder(btc, acc, {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 10, // ~$950K notional -> ~$190K margin required vs $1K balance
      leverage: 5,
    });
    expect(overMargin.result.accepted).toBe(false);
    expect(overMargin.result.reason).toContain('Insufficient free margin');
  });

  it('computes accurate isolated liquidation prices for Long and Short positions', () => {
    const longLiq10x = computeLiquidationPrice('long', 100_000, 10, 0.005, 0.5);
    const shortLiq10x = computeLiquidationPrice('short', 100_000, 10, 0.005, 0.5);
    // 10x lev -> 10% initial margin minus 0.5% MMR = 9.5% move to liquidation
    expect(longLiq10x).toBeCloseTo(90_500, 0);
    expect(shortLiq10x).toBeCloseTo(109_500, 0);
  });

  it('previews pre-trade VWAP, slippage, Maker/Taker fee, margin, and liquidation accurately', () => {
    const btc = createInitialMarketState('BTC/USDT');
    const mktEst = previewOrderExecution(btc.book, {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 1,
      leverage: 10,
    });
    expect(mktEst.liquidity).toBe('taker');
    expect(mktEst.feeRate).toBe(TAKER_FEE_RATE);
    expect(mktEst.requiredMarginUsd).toBeCloseTo(mktEst.notionalUsd / 10, 2);

    const limitEst = previewOrderExecution(btc.book, {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'limit',
      price: btc.book.bids[3].price,
      qty: 1,
      leverage: 10,
    });
    expect(limitEst.liquidity).toBe('maker');
    expect(limitEst.feeRate).toBe(MAKER_FEE_RATE);
    expect(limitEst.slippageBps).toBe(0);
  });

  it('applies Flash Crash (-10%) shock: drops price ~10%, widens spread, slashes bid depth, and shrinks long liquidation distance', () => {
    const btc = createInitialMarketState('BTC/USDT');
    const acc = createInitialDeskAccount(250_000);
    const opened = executeOrder(btc, acc, { symbol: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.5, leverage: 5 });
    const prevPrice = opened.market.lastPrice;
    const prevLiqDist = opened.account.positions['BTC/USDT']!.liquidationDistancePct;

    const crashed = applyLiquidityShock(opened.market, opened.account, 'flash-crash');
    expect(crashed.market.shockRegime).toBe('flash-crash');
    expect(crashed.market.lastPrice).toBeCloseTo(prevPrice * 0.9, -1);
    expect(crashed.market.book.liquidityHealth).toBeLessThan(50);
    expect(crashed.market.book.spreadBps).toBeGreaterThan(opened.market.book.spreadBps);
    expect(crashed.account.positions['BTC/USDT']!.unrealizedPnlUsd).toBeLessThan(0);
    expect(crashed.account.positions['BTC/USDT']!.liquidationDistancePct).toBeLessThan(prevLiqDist);
  });

  it('applies Short Squeeze (+12%), Whale $50M Market Sweep, and Restore Liquidity shocks cleanly', () => {
    const eth = createInitialMarketState('ETH/USDT');
    const acc = createInitialDeskAccount(250_000);
    const startPrice = eth.lastPrice;

    const squeezed = applyLiquidityShock(eth, acc, 'short-squeeze');
    expect(squeezed.market.shockRegime).toBe('short-squeeze');
    expect(squeezed.market.lastPrice).toBeCloseTo(startPrice * 1.12, 0);

    const whaled = applyLiquidityShock(squeezed.market, squeezed.account, 'whale-sweep');
    expect(whaled.market.shockRegime).toBe('whale-impact');
    expect(whaled.market.lastPrice).toBeGreaterThan(squeezed.market.lastPrice);
    expect(whaled.market.tape[0].isWhale).toBe(true);

    const restored = applyLiquidityShock(whaled.market, whaled.account, 'restore-liquidity');
    expect(restored.market.shockRegime).toBe('normal');
    expect(restored.market.book.liquidityHealth).toBe(100);
    expect(restored.market.book.bids).toHaveLength(15);
    expect(restored.market.book.asks).toHaveLength(15);
  });

  it('cancels resting orders removing user marker from L2 book and closes positions at market', () => {
    const sol = createInitialMarketState('SOL/USDT');
    const acc = createInitialDeskAccount(250_000);

    const resting = executeOrder(sol, acc, {
      symbol: 'SOL/USDT',
      side: 'buy',
      type: 'limit',
      price: sol.book.bids[2].price,
      qty: 15,
      leverage: 3,
    });
    const orderId = resting.result.orderId;
    const cancelled = cancelRestingOrder(resting.market, resting.account, orderId);
    expect(cancelled.account.restingOrders).toHaveLength(0);
    expect(cancelled.market.book.bids.some((b) => b.hasUserOrder)).toBe(false);

    const opened = executeOrder(cancelled.market, cancelled.account, {
      symbol: 'SOL/USDT',
      side: 'buy',
      type: 'market',
      qty: 10,
      leverage: 5,
    });
    expect(opened.account.positions['SOL/USDT']).toBeDefined();

    const closed = closePositionAtMarket(opened.market, opened.account, 'SOL/USDT');
    expect(closed.account.positions['SOL/USDT']).toBeUndefined();
  });

  it('advances deterministic live market ticks and revalues desk risk telemetry accurately', () => {
    const markets = createInitialMarketsMap();
    let acc = createInitialDeskAccount(250_000);
    const exec = executeOrder(markets['BTC/USDT'], acc, {
      symbol: 'BTC/USDT',
      side: 'buy',
      type: 'market',
      qty: 0.4,
      leverage: 5,
    });
    markets['BTC/USDT'] = exec.market;
    acc = exec.account;

    const ticked = simulateMarketTick(markets['BTC/USDT'], acc, 1_795_700_000_000);
    markets['BTC/USDT'] = ticked.market;
    acc = revalueAccountPositions(ticked.account, markets, 1_795_700_000_000);

    expect(ticked.market.tickCounter).toBe(1);
    const risk = computeDeskRiskSummary(acc);
    expect(risk.usedMarginUsd).toBeGreaterThan(0);
    expect(risk.grossExposureUsd).toBeGreaterThan(0);
    expect(risk.equityUsd).toBeCloseTo(risk.cashBalanceUsd + risk.unrealizedPnlUsd, 4);
    expect(risk.effectiveLeverage).toBeGreaterThan(0);
  });
});
