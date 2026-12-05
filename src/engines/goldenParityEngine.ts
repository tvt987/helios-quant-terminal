import { MARKETS_BY_SYMBOL, roundToLot, roundToTick } from '../data/markets';
import type { MarketSymbol, OrderSide } from '../types/quant';
import { TAKER_FEE_RATE } from './matchingEngine';

export interface FifoQueueSeed {
  order_id: string;
  price: number;
  qty: number;
}

export interface FifoMatchInput {
  symbol: MarketSymbol;
  resting_bids: FifoQueueSeed[];
  resting_asks: FifoQueueSeed[];
  order: {
    side: OrderSide;
    order_type: 'limit' | 'market';
    qty: number;
    price?: number;
    client_order_id?: string;
  };
}

export interface FifoFillOutput {
  maker_order_id: string;
  price: number;
  qty: number;
  notional_usd: number;
  fee_usd: number;
}

export interface FifoLevelSnapshot {
  price: number;
  qty: number;
  cumulative_qty: number;
  order_count: number;
  head_order_id: string;
}

export interface FifoMatchOutput {
  status: 'filled' | 'partial-resting' | 'partial-unfilled' | 'resting';
  filled_qty: number;
  remaining_qty: number;
  vwap_price: number;
  signed_mid_slippage_bps: number;
  adverse_bbo_slippage_bps: number;
  fills: FifoFillOutput[];
  post_bids: FifoLevelSnapshot[];
  post_asks: FifoLevelSnapshot[];
}

interface InternalOrder {
  order_id: string;
  price: number;
  remaining_qty: number;
}

/**
 * Exact cross-language deterministic FIFO Price-Time L2 Order Matcher
 * matching `backend/helios_api/quant_engine.py::FIFOOrderBook.match_order` bit-for-bit.
 */
export function executeCanonicalFifoMatch(input: FifoMatchInput): FifoMatchOutput {
  const cfg = MARKETS_BY_SYMBOL[input.symbol];
  const eps = cfg.lotSize * 0.001;

  const bids = new Map<number, InternalOrder[]>();
  const asks = new Map<number, InternalOrder[]>();

  const insertOrder = (map: Map<number, InternalOrder[]>, oid: string, rawPx: number, rawQty: number) => {
    const px = roundToTick(rawPx, cfg.tickSize);
    const q = roundToLot(rawQty, cfg.lotSize);
    if (q <= 0) return;
    const arr = map.get(px) ?? [];
    arr.push({ order_id: oid, price: px, remaining_qty: q });
    map.set(px, arr);
  };

  for (const b of input.resting_bids) insertOrder(bids, b.order_id, b.price, b.qty);
  for (const a of input.resting_asks) insertOrder(asks, a.order_id, a.price, a.qty);

  const sortedBidPrices = () =>
    Array.from(bids.entries())
      .filter(([, q]) => q.length > 0)
      .map(([p]) => p)
      .sort((a, b) => b - a);
  const sortedAskPrices = () =>
    Array.from(asks.entries())
      .filter(([, q]) => q.length > 0)
      .map(([p]) => p)
      .sort((a, b) => a - b);

  const preBb = sortedBidPrices()[0] ?? roundToTick(cfg.basePrice - cfg.tickSize, cfg.tickSize);
  const preBa = sortedAskPrices()[0] ?? roundToTick(cfg.basePrice + cfg.tickSize, cfg.tickSize);
  const preMid = (preBb + preBa) / 2;
  const refPrice = input.order.side === 'buy' ? preBa : preBb;

  const limitPx =
    input.order.price !== undefined ? roundToTick(input.order.price, cfg.tickSize) : undefined;
  let requestedQty = roundToLot(input.order.qty, cfg.lotSize);
  if (requestedQty <= eps) requestedQty = input.order.qty;

  const oppMap = input.order.side === 'buy' ? asks : bids;
  const oppPrices = input.order.side === 'buy' ? sortedAskPrices() : sortedBidPrices();

  let remaining = requestedQty;
  let totalFilled = 0;
  let totalNotional = 0;
  const fills: FifoFillOutput[] = [];

  for (const px of oppPrices) {
    if (remaining <= eps) break;
    if (input.order.order_type === 'limit' && limitPx !== undefined) {
      if (input.order.side === 'buy' && px > limitPx + 1e-12) break;
      if (input.order.side === 'sell' && px < limitPx - 1e-12) break;
    }

    const queue = oppMap.get(px);
    if (!queue || queue.length === 0) continue;

    while (queue.length > 0 && remaining > eps) {
      const maker = queue[0];
      const fillQty = Math.min(remaining, maker.remaining_qty);
      if (fillQty <= eps) {
        queue.shift();
        continue;
      }
      const notional = fillQty * px * cfg.contractMultiplierUsd;
      const fee = notional * TAKER_FEE_RATE;
      fills.push({
        maker_order_id: maker.order_id,
        price: px,
        qty: Number(fillQty.toFixed(Math.max(4, cfg.qtyDecimals + 2))),
        notional_usd: Number(notional.toFixed(4)),
        fee_usd: Number(fee.toFixed(4)),
      });
      totalFilled += fillQty;
      totalNotional += fillQty * px;
      remaining = Math.max(0, remaining - fillQty);
      maker.remaining_qty = Math.max(0, maker.remaining_qty - fillQty);
      if (maker.remaining_qty <= eps) {
        queue.shift();
      }
    }
    if (queue.length === 0) {
      oppMap.delete(px);
    }
  }

  let rested = false;
  if (remaining > eps && input.order.order_type === 'limit' && limitPx !== undefined) {
    const restMap = input.order.side === 'buy' ? bids : asks;
    insertOrder(restMap, input.order.client_order_id ?? 'ORD-CLIENT', limitPx, remaining);
    rested = true;
  }

  const vwapMetrics =
    totalFilled > eps
      ? computeVwapAndSlippage(fills, preMid, refPrice, input.order.side)
      : {
          vwapPrice: limitPx ?? refPrice,
          signedMidSlippageBps: 0,
          adverseBboSlippageBps: 0,
        };

  let status: FifoMatchOutput['status'];
  if (remaining <= eps) status = 'filled';
  else if (totalFilled > eps && rested) status = 'partial-resting';
  else if (totalFilled > eps && !rested) status = 'partial-unfilled';
  else status = 'resting';

  const snapshotSide = (map: Map<number, InternalOrder[]>, prices: number[]): FifoLevelSnapshot[] => {
    let cum = 0;
    return prices.map((px) => {
      const q = map.get(px)!;
      const lvlQty = roundToLot(
        q.reduce((s, o) => s + o.remaining_qty, 0),
        cfg.lotSize,
      );
      cum = roundToLot(cum + lvlQty, cfg.lotSize);
      return {
        price: px,
        qty: lvlQty,
        cumulative_qty: cum,
        order_count: q.length,
        head_order_id: q[0]?.order_id ?? '',
      };
    });
  };

  return {
    status,
    filled_qty: Number(totalFilled.toFixed(Math.max(4, cfg.qtyDecimals + 2))),
    remaining_qty: Number(Math.max(0, remaining).toFixed(Math.max(4, cfg.qtyDecimals + 2))),
    vwap_price: vwapMetrics.vwapPrice,
    signed_mid_slippage_bps: vwapMetrics.signedMidSlippageBps,
    adverse_bbo_slippage_bps: vwapMetrics.adverseBboSlippageBps,
    fills,
    post_bids: snapshotSide(bids, sortedBidPrices()),
    post_asks: snapshotSide(asks, sortedAskPrices()),
  };
}

/**
 * Exact VWAP = sum(p_i * q_i) / sum(q_i), signed mid-price slippage in bps
 * `((VWAP - mid) / mid) * 10000`, and adverse BBO slippage in bps.
 */
export function computeVwapAndSlippage(
  fills: ReadonlyArray<{ price: number; qty: number }>,
  midPrice: number,
  referenceBboPrice: number,
  side: OrderSide,
): {
  vwapPrice: number;
  signedMidSlippageBps: number;
  adverseBboSlippageBps: number;
} {
  let sumPq = 0;
  let sumQ = 0;
  for (const f of fills) {
    if (f.qty > 0 && Number.isFinite(f.price) && Number.isFinite(f.qty)) {
      sumPq += f.price * f.qty;
      sumQ += f.qty;
    }
  }
  if (sumQ <= 1e-12) {
    return { vwapPrice: midPrice, signedMidSlippageBps: 0, adverseBboSlippageBps: 0 };
  }
  const vwapPrice = sumPq / sumQ;
  const signedMidSlippageBps = midPrice > 0 ? ((vwapPrice - midPrice) / midPrice) * 10_000 : 0;
  const rawBboSlip =
    referenceBboPrice > 0
      ? side === 'buy'
        ? ((vwapPrice - referenceBboPrice) / referenceBboPrice) * 10_000
        : ((referenceBboPrice - vwapPrice) / referenceBboPrice) * 10_000
      : 0;
  return {
    vwapPrice,
    signedMidSlippageBps,
    adverseBboSlippageBps: Math.max(0, rawBboSlip),
  };
}

/**
 * Top-N inverse-rank Depth-Weighted Order Flow Imbalance (OFI%) strictly in [-100, +100]
 * matching `backend/helios_api/quant_engine.py` (`w_i = 1 / (1 + 0.35 * i)`).
 */
export function computeDepthWeightedOfiPct(
  bidNotionals: readonly number[],
  askNotionals: readonly number[],
  topN = 10,
): number {
  const n = Math.max(0, Math.min(topN, Math.max(bidNotionals.length, askNotionals.length)));
  let weightedBid = 0;
  let weightedAsk = 0;
  for (let i = 0; i < n; i++) {
    const w = 1 / (1 + i * 0.35);
    const b = bidNotionals[i];
    const a = askNotionals[i];
    if (typeof b === 'number' && Number.isFinite(b) && b > 0) weightedBid += b * w;
    if (typeof a === 'number' && Number.isFinite(a) && a > 0) weightedAsk += a * w;
  }
  const tot = weightedBid + weightedAsk;
  if (tot <= 1e-12) return 0;
  const raw = ((weightedBid - weightedAsk) / tot) * 100;
  return Math.max(-100, Math.min(100, raw));
}

export interface ValidationVerdict {
  valid: boolean;
  status: 200 | 422;
  errorCode?: string;
}

/**
 * Deterministic cross-language input validation mirroring FastAPI Pydantic HTTP 422 guards.
 */
export function validateQuantApiPayload(
  endpoint: '/api/v1/options/greeks' | '/api/v1/orderbook/match' | string,
  payload: Record<string, unknown>,
): ValidationVerdict {
  if (endpoint === '/api/v1/options/greeks') {
    const spot = payload.spot;
    const strike = payload.strike;
    const dte = payload.dte_days ?? 30;
    const vol = payload.volatility ?? 0.45;
    if (typeof spot !== 'number' || !Number.isFinite(spot) || spot <= 0) {
      return { valid: false, status: 422, errorCode: 'INVALID_SPOT' };
    }
    if (strike !== undefined && strike !== null) {
      if (typeof strike !== 'number' || !Number.isFinite(strike) || strike <= 0) {
        return { valid: false, status: 422, errorCode: 'INVALID_STRIKE' };
      }
    }
    if (typeof dte !== 'number' || !Number.isFinite(dte) || dte < 1 || dte > 365) {
      return { valid: false, status: 422, errorCode: 'INVALID_DTE' };
    }
    if (typeof vol !== 'number' || !Number.isFinite(vol) || vol < 0.05 || vol > 2.5) {
      return { valid: false, status: 422, errorCode: 'INVALID_VOLATILITY' };
    }
    return { valid: true, status: 200 };
  }

  if (endpoint === '/api/v1/orderbook/match') {
    const sym = payload.symbol ?? 'BTC/USDT';
    const side = payload.side;
    const orderType = payload.order_type ?? 'limit';
    const qty = payload.qty;
    const price = payload.price;

    if (typeof sym !== 'string' || !(sym in MARKETS_BY_SYMBOL)) {
      return { valid: false, status: 422, errorCode: 'UNKNOWN_SYMBOL' };
    }
    if (side !== 'buy' && side !== 'sell') {
      return { valid: false, status: 422, errorCode: 'INVALID_SIDE' };
    }
    if (orderType !== 'limit' && orderType !== 'market') {
      return { valid: false, status: 422, errorCode: 'INVALID_ORDER_TYPE' };
    }
    if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
      return { valid: false, status: 422, errorCode: 'INVALID_QUANTITY' };
    }
    if (orderType === 'limit') {
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
        return { valid: false, status: 422, errorCode: 'MISSING_OR_INVALID_LIMIT_PRICE' };
      }
    } else if (price !== undefined && price !== null) {
      if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
        return { valid: false, status: 422, errorCode: 'INVALID_PRICE' };
      }
    }
    return { valid: true, status: 200 };
  }

  return { valid: false, status: 422, errorCode: 'UNKNOWN_ENDPOINT' };
}
