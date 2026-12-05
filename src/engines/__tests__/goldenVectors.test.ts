import { describe, expect, it } from 'vitest';
import GOLDEN from '../../../tests/golden_vectors.json';
import {
  computeDepthWeightedOfiPct,
  computeVwapAndSlippage,
  executeCanonicalFifoMatch,
  validateQuantApiPayload,
  type FifoMatchInput,
} from '../goldenParityEngine';
import { calculateBlackScholes } from '../optionsGreeksEngine';

const TOL = GOLDEN.tolerances;

describe('Cross-Language Golden Vectors Parity (Vitest <-> FastAPI pytest)', () => {
  for (const vec of GOLDEN.fifo_l2_matching) {
    it(`FIFO L2 Matching Vector: ${vec.id}`, () => {
      const res = executeCanonicalFifoMatch(vec as FifoMatchInput);
      const exp = vec.expected;
      expect(res.status).toBe(exp.status);
      expect(Math.abs(res.filled_qty - exp.filled_qty)).toBeLessThanOrEqual(TOL.fifo_qty);
      expect(Math.abs(res.remaining_qty - exp.remaining_qty)).toBeLessThanOrEqual(TOL.fifo_qty);
      expect(Math.abs(res.vwap_price - exp.vwap_price)).toBeLessThanOrEqual(TOL.vwap_and_slippage);
      expect(res.fills).toHaveLength(exp.fills.length);

      exp.fills.forEach(
        (ef: { maker_order_id: string; price: number; qty: number }, idx: number) => {
          expect(res.fills[idx].maker_order_id).toBe(ef.maker_order_id);
          expect(Math.abs(res.fills[idx].price - ef.price)).toBeLessThanOrEqual(
            TOL.vwap_and_slippage,
          );
          expect(Math.abs(res.fills[idx].qty - ef.qty)).toBeLessThanOrEqual(TOL.fifo_qty);
        },
      );

      if (exp.post_asks) {
        expect(res.post_asks).toHaveLength(exp.post_asks.length);
        exp.post_asks.forEach(
          (
            el: {
              price: number;
              qty: number;
              cumulative_qty: number;
              order_count: number;
              head_order_id: string;
            },
            idx: number,
          ) => {
            expect(Math.abs(res.post_asks[idx].price - el.price)).toBeLessThanOrEqual(
              TOL.vwap_and_slippage,
            );
            expect(Math.abs(res.post_asks[idx].qty - el.qty)).toBeLessThanOrEqual(TOL.fifo_qty);
            expect(
              Math.abs(res.post_asks[idx].cumulative_qty - el.cumulative_qty),
            ).toBeLessThanOrEqual(TOL.fifo_qty);
            expect(res.post_asks[idx].order_count).toBe(el.order_count);
            expect(res.post_asks[idx].head_order_id).toBe(el.head_order_id);
          },
        );
      }

      if (exp.post_bids) {
        expect(res.post_bids).toHaveLength(exp.post_bids.length);
        exp.post_bids.forEach(
          (
            el: {
              price: number;
              qty: number;
              cumulative_qty: number;
              order_count: number;
              head_order_id: string;
            },
            idx: number,
          ) => {
            expect(Math.abs(res.post_bids[idx].price - el.price)).toBeLessThanOrEqual(
              TOL.vwap_and_slippage,
            );
            expect(Math.abs(res.post_bids[idx].qty - el.qty)).toBeLessThanOrEqual(TOL.fifo_qty);
            expect(
              Math.abs(res.post_bids[idx].cumulative_qty - el.cumulative_qty),
            ).toBeLessThanOrEqual(TOL.fifo_qty);
            expect(res.post_bids[idx].order_count).toBe(el.order_count);
            expect(res.post_bids[idx].head_order_id).toBe(el.head_order_id);
          },
        );
      }
    });
  }

  for (const vec of GOLDEN.vwap_and_slippage) {
    it(`VWAP & Signed/Adverse Slippage bps Vector: ${vec.id}`, () => {
      const refBbo = vec.side === 'buy' ? vec.best_ask : vec.best_bid;
      const res = computeVwapAndSlippage(
        vec.fills,
        vec.mid_price,
        refBbo,
        vec.side as 'buy' | 'sell',
      );
      expect(Math.abs(res.vwapPrice - vec.expected_vwap)).toBeLessThanOrEqual(
        TOL.vwap_and_slippage,
      );
      expect(
        Math.abs(res.signedMidSlippageBps - vec.expected_signed_mid_slippage_bps),
      ).toBeLessThanOrEqual(TOL.vwap_and_slippage);
      expect(
        Math.abs(res.adverseBboSlippageBps - vec.expected_adverse_bbo_slippage_bps),
      ).toBeLessThanOrEqual(TOL.vwap_and_slippage);
    });
  }

  for (const vec of GOLDEN.depth_weighted_ofi) {
    it(`Depth-Weighted OFI% Vector: ${vec.id}`, () => {
      const ofi = computeDepthWeightedOfiPct(vec.bid_notionals, vec.ask_notionals, vec.top_n);
      expect(ofi).toBeGreaterThanOrEqual(-100);
      expect(ofi).toBeLessThanOrEqual(100);
      expect(Math.abs(ofi - vec.expected_ofi_pct)).toBeLessThanOrEqual(TOL.ofi_pct);
    });
  }

  for (const vec of GOLDEN.black_scholes_greeks) {
    it(`Black-Scholes Greeks & 1e-8 Put-Call Parity Vector: ${vec.id}`, () => {
      const g = calculateBlackScholes({
        spot: vec.spot,
        strike: vec.strike,
        dteDays: vec.dte_days,
        volatility: vec.volatility,
        riskFreeRate: vec.risk_free_rate,
        dividendYield: vec.dividend_yield,
      });
      const exp = vec.expected;
      expect(Math.abs(g.callPrice - exp.call_price)).toBeLessThanOrEqual(
        TOL.black_scholes_greeks,
      );
      expect(Math.abs(g.putPrice - exp.put_price)).toBeLessThanOrEqual(TOL.black_scholes_greeks);
      expect(Math.abs(g.callDelta - exp.call_delta)).toBeLessThanOrEqual(
        TOL.black_scholes_greeks,
      );
      expect(Math.abs(g.putDelta - exp.put_delta)).toBeLessThanOrEqual(TOL.black_scholes_greeks);
      expect(Math.abs(g.gamma - exp.gamma)).toBeLessThanOrEqual(TOL.black_scholes_greeks);
      expect(Math.abs(g.vega - exp.vega)).toBeLessThanOrEqual(TOL.black_scholes_greeks);
      expect(Math.abs(g.callTheta - exp.call_theta)).toBeLessThanOrEqual(
        TOL.black_scholes_greeks,
      );
      expect(Math.abs(g.putTheta - exp.put_theta)).toBeLessThanOrEqual(TOL.black_scholes_greeks);
      expect(Math.abs(g.callRho - exp.call_rho)).toBeLessThanOrEqual(TOL.black_scholes_greeks);
      expect(Math.abs(g.putRho - exp.put_rho)).toBeLessThanOrEqual(TOL.black_scholes_greeks);

      const T = vec.dte_days / 365;
      const rhs =
        vec.spot * Math.exp(-vec.dividend_yield * T) -
        vec.strike * Math.exp(-vec.risk_free_rate * T);
      expect(Math.abs(g.callPrice - g.putPrice - rhs)).toBeLessThanOrEqual(TOL.put_call_parity);
      expect(g.putCallParityResidual).toBeLessThanOrEqual(TOL.put_call_parity);
    });
  }

  for (const vec of GOLDEN.validation_422) {
    it(`Strict HTTP 422 Input Validation Vector: ${vec.id}`, () => {
      const res = validateQuantApiPayload(vec.endpoint, vec.payload);
      expect(res.valid).toBe(false);
      expect(res.status).toBe(vec.expected_status);
    });
  }
});
