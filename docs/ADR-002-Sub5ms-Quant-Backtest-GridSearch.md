# ADR-002: Sub-25ms 2D Quant Backtest Grid-Search & Lazy Bundle Isolation

- **Status:** Accepted (v2.0 Production)
- **Date:** 2026-11-28
- **Author:** Truong Van Tinh — Principal Solution Architect
- **Applies To:** `src/engines/gridSearchEngine.ts`, `src/engines/backtester.ts`, `src/engines/correlationEngine.ts`, `backend/helios_api/quant_engine.py`, `vite.config.ts`

---

## 1. Context & Problem Statement

Quantitative researchers iterating on algorithmic strategies need interactive parameter-surface exploration—specifically sweeping **36 parameter combinations (`6×6` grid)** across 500 OHLCV bars (e.g., `Fast EMA 5..20 × Slow EMA 21..60` or `Bollinger StdDev 1.2σ..2.6σ × Lookback 14..36`) and immediately applying the optimal parameter cell back into the Backtester tear-sheet.

Two engineering bottlenecks threaten real-time usability:

1. **Compute Latency:** Naively regenerating OHLCV candles and computing all 5 technical indicators (EMA, SMA, Bollinger $O(N \cdot P)$, VWAP, RSI) across all 36 cells wastes $>80\%$ of CPU cycles, causing visible UI jank (`>150ms` frame drops).
2. **Initial Bundle Bloat:** Shipping the Backtester, 6×6 Grid-Search Heatmap, 6-Asset Rolling Correlation Matrix, and Institutional License Modal inside the entry `index.js` chunk penalizes First Contentful Paint (FCP) on the Execution Desk.

## 2. Architectural Decision

### A. Single-Pass Candle Caching & Strategy-Scoped Indicator Precomputation
1. **Generate Once, Sweep 36 Times:** `runStrategyGridSearch` (TS) and `run_grid_search_engine` (Python) generate or accept the 500-bar OHLCV series **once** and pass it by reference into all 36 cell evaluations.
2. **Strategy-Scoped Indicators:** `runBacktest` computes ONLY the indicator arrays required by the active strategy (`ema-crossover` skips Bollinger, VWAP, and RSI; `bb-reversion` computes only rolling Bollinger bands). In Python, Bollinger Bands use an $O(N)$ sliding sum and sliding squared-sum window instead of nested $O(N \cdot P)$ loops.
3. **Bit-Identical Mulberry32 PRNG Across TS & Python:** Both `src/data/markets.ts` and `backend/helios_api/quant_engine.py` share an identical 32-bit unsigned Mulberry32 PRNG + Box-Muller Gaussian sampler, guaranteeing deterministic cross-stack reproducibility for any `(symbol, bar_count)` pair.
4. **Deterministic Optimal Tie-Breaking:** The optimal cell maximizes annualized **Sharpe Ratio**, breaking ties deterministically by **lowest Max Drawdown %** and then **highest Total Return %**. Replaying the selected cell into `runBacktest` reproduces the exact same Sharpe ratio, drawdown, and trade count.

### B. Rolling Pearson Correlation Engine
- Replaced static correlation constants with `computeRollingCorrelationMatrix`, computing true logarithmic return series $r_t = \ln(C_t / C_{t-1})$ and sample Pearson correlation $r_{ij} \in [-1, 1]$ across all 6 markets (`BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `VN30F1M`, `XAU/USD`, `NVDA/USD`) over interactive trailing windows (`30B`, `60B`, `120B`, `240B`), with zero-variance guards (`denom <= 1e-15 -> 0`).

### C. Route/Lab Code-Splitting (`React.lazy` + Vite `manualChunks`)
- Heavy sub-labs (`AlgoBacktestLab`, `GridSearchHeatmapPanel`, `RiskMatrixView`, `LicenseModal`) are dynamically imported via `React.lazy(...)` wrapped in semantic `<Suspense>` boundaries.
- `vite.config.ts` isolates `vendor-react`, `quant-core`, and `i18n-locale` into immutable cacheable chunks, keeping the entry `index-*.js` chunk lean (~20 kB gzipped).

## 3. Performance & Statistical Benchmarks

| Operation | Dataset | Target SLA | Observed Runtime |
| :--- | :--- | :--- | :--- |
| Single 500-bar Strategy Backtest (TS) | 500 OHLCV bars | `< 5 ms` | `~0.4 – 1.8 ms` |
| Full `6×6` Grid-Search Sweep (36 cells, TS) | 36 × 500 bars | `< 25 ms` | `~6 – 18 ms` |
| Full `6×6` Grid-Search Sweep (Python FastAPI) | 36 × 500 bars | `< 80 ms` | `~25 – 55 ms` |
| 6×6 Rolling Pearson Correlation Matrix | 6 × 240 bars | `< 3 ms` | `< 1 ms` |

## 4. Consequences & Verification

- **Positive:**
  - Interactive cell-click workflow applies optimal strategy parameters into the live Backtester in a single React render frame with zero jank.
  - Strictly validated by `gridSearchEngine.test.ts` (12 tests), `correlationEngine.test.ts` (12 tests), and `backend/tests/test_quant_api.py` (26 tests).
- **Future Scaling Path:**
  - For institutional sweeps exceeding `10×10` cells or `>10,000` tick bars, the stateless `POST /api/v1/backtest/grid-search` endpoint can fan out across Redis/Celery or Python `ProcessPoolExecutor` workers reading historical hypertables directly from `timescaledb` without altering the OpenAPI 3.1 contract.
