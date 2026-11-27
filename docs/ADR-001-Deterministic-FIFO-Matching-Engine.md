# ADR-001: Deterministic FIFO Price-Time Priority Matching Engine

- **Status:** Accepted (v2.0 Production)
- **Date:** 2026-11-28
- **Author:** Truong Van Tinh — Principal Solution Architect
- **Applies To:** `backend/helios_api/quant_engine.py`, `src/engines/matchingEngine.ts`

---

## 1. Context & Problem Statement

Institutional trading desks, algorithmic execution simulators, and risk stress-testing platforms require **100% reproducible order book execution**. When an aggressive Market or marketable Limit order sweeps an L2 Limit Order Book across multiple price ticks, any non-determinism in queue priority, floating-point tick rounding, or partial-fill accounting breaks:

1. **Auditability & Replay:** Replaying identical order flow must yield bit-for-bit identical fill prices, fill sequences, VWAP, and adverse slippage (bps).
2. **Cross-Stack Parity:** Helios Quant Terminal v2.0 runs both a zero-latency in-browser TypeScript desk engine (for interactive GitHub Pages & offline execution) and a Python 3.12 FastAPI backend engine (for institutional API orchestration, persistence into TimescaleDB, and Redis pub/sub streaming). Both engines must adhere to the exact same matching semantics.
3. **Microstructure Telemetry:** Downstream analytics—specifically **Order-Flow Imbalance (`OFI %`)** and **Microprice**—depend on strict top-of-book integrity (`bestBid < bestAsk`) and accurate per-level cumulative depth.

## 2. Architectural Decision

We implement a **Strict Price-Time Priority (FIFO) Limit Order Book** with fixed tick/lot quantization across both the Python FastAPI backend (`FIFOOrderBook`) and TypeScript frontend (`matchingEngine.ts`):

1. **Two-Tier Book Data Structure:**
   - **Price Map:** Separate bid and ask price maps keyed by quantized tick prices (`round_to_tick(price, tick_size)`). Bids are traversed strictly descending; asks strictly ascending.
   - **Per-Level FIFO Queue:** Each price level holds a `collections.deque[QueueOrder]` (Python) / ordered `QueueEntry[]` (TypeScript). Incoming resting orders append to the tail (`O(1)`); aggressive matches consume strictly from index `0` (`O(1)` popleft) until depleted.
2. **Monotonic Nanosecond Sequencer:**
   - Every order insertion and fill event receives a strictly monotonic deterministic sequence ID (`ORD-N`, `FILL-N`) and nanosecond logical clock (`_clock_ns += 1000`), eliminating wall-clock race conditions during batch replay.
3. **Partial Fill & Remainder Semantics:**
   - If `incoming_qty < head_maker.remaining_qty`, the head maker's remaining quantity is decremented in place while preserving its #1 time priority at the front of the queue.
   - If a Limit order partially sweeps marketable levels and retains `remaining_qty > eps`, the exact remainder rests at the tail of its limit price level (`status = "partial-resting"`).
   - Market orders never rest; if liquidity exhausts, they return `status = "partial-unfilled"` with exact realized VWAP.
4. **Execution Quality Metrics:**
   - **VWAP:** $\text{VWAP} = \frac{\sum_i p_i q_i}{\sum_i q_i}$.
   - **Adverse Slippage (bps):** Computed strictly against the pre-trade touch (`bestAsk` for buy sweeps, `bestBid` for sell sweeps), clamped to $\ge 0$.
   - **Depth-Weighted OFI %:** Inverse-rank weighted imbalance across up to 15 L2 levels:
     $$w_k = \frac{1}{1 + 0.35k}, \quad \text{OFI}\% = 100 \cdot \frac{\sum w_k B_k - \sum w_k A_k}{\sum w_k B_k + \sum w_k A_k}$$

## 3. Alternatives Considered

| Alternative | Pros | Why Rejected for v2.0 |
| :--- | :--- | :--- |
| **Pro-Rata Allocation** (e.g., CME Eurodollar style) | Incentivizes deep top-of-book quoting | Encourages quote stuffing / over-quoting and breaks intuitive queue-position visualization for spot crypto, VN30F1M futures, and equity ECNs. |
| **Float Mid-Price Approximation (No L2 Queue)** | Trivial `O(1)` math | Cannot model multi-level market impact, partial fills, whale sweep slippage, or resting Iceberg / TWAP orders. |
| **External C++ Matching Daemon Only** | Sub-microsecond latency | Breaks zero-install web demoability and complicates Python quant research integration. Our clean Python/TS engines provide deterministic reference behavior and can be fronted by a C++/Rust ring buffer later behind the same OpenAPI 3.1 contract. |

## 4. Consequences & Verification

- **Positive:**
  - Verified by **26 pytest FastAPI integration/unit tests** (`test_strict_fifo_time_priority_on_identical_ask_price`, `test_strict_fifo_time_priority_on_identical_bid_price`, `test_price_priority_fills_cheapest_ask_first`, `test_partial_fill_limit_order_rests_remainder_on_book`, `test_market_buy_sweep_across_multiple_levels_calculates_exact_vwap_and_slippage`) and **74+ TypeScript matching engine Vitest tests**.
  - Strict Pydantic v2 validation rejects zero/negative quantities, negative prices, and missing limit prices with HTTP `422 Unprocessable Entity` before touching engine state.
- **Trade-offs:**
  - Sorting active price keys on every sweep is $O(L \log L)$ where $L \le 15$ active levels—negligible in practice (<0.05ms per match), though migrating to a balanced B-Tree or integer tick array is recommended if book depth exceeds $L > 1{,}000$ levels.
