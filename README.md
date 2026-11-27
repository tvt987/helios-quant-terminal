# HELIOS QUANT TERMINAL v3.0 — Institutional Multi-Venue SOR, Options Greeks Surface & FastAPI Risk Engine

**Deterministic FIFO Price-Time L2 Matching Engine · Black-Scholes Options Pricing, IV Smile & Greeks Surface Lab · Multi-Venue Smart Order Router (SOR) & Implementation Shortfall Analyzer · 2D 6×6 Sharpe Grid-Search Backtester · 6-Asset Rolling Pearson Correlation & OFI % · Python 3.12 FastAPI Quant Backend**

[![Live Terminal](https://img.shields.io/badge/Live_Demo-GitHub_Pages-10b981?style=flat-square)](https://tvt987.github.io/helios-quant-terminal/)
[![Frontend Stack](https://img.shields.io/badge/Frontend-React_19_+_TypeScript_5_+_Vite_6-22d3ee?style=flat-square)](#architecture)
[![Backend Stack](https://img.shields.io/badge/Backend-Python_3.12_+_FastAPI_+_Pydantic_v2-f59e0b?style=flat-square)](#backend-fastapi-quant-engine)
[![Tests](https://img.shields.io/badge/Verified_Tests-157_Vitest_+_45_Pytest-10b981?style=flat-square)](#verification--benchmarks)

---

## Institutional Capabilities (v3.0)

1. **Black-Scholes Options Pricing, Implied Volatility Smile & Greeks Surface Lab (`OptionsGreeksLab`):**
   - Pure mathematical **Black-Scholes-Merton** pricing engine using Abramowitz-Stegun 26.2.17 cumulative normal CDF (`< 7.5e-8` precision) satisfying exact Put-Call Parity ($C - P = S - K e^{-rT}$ to `< 1e-5`).
   - Full 5-Greek sensitivity attribution (**Delta Δ**, **Gamma Γ**, **Vega ν**, **Theta Θ**, **Rho ρ**) across strikes, DTE (`7–180` days), and ATM volatility (`15%–90%`), complete with a **9-strike IV Smile SVG** and **6×9 Term-Structure Greeks Surface** heatmap.
   - Interactive **SVG Payoff & P&L Diagram** plotting **Expiration Payoff vs T+0 Live Black-Scholes Curve & T/2 Mid-Life Curve**, exact analytical **Breakeven Markers**, **Max Profit / Max Loss**, and risk-neutral **Probability of Profit (%)** across 4 institutional multi-leg strategies:
     - *Long Call* · *Bull Call Spread* · *Iron Condor (4-Leg Credit)* · *Delta-Neutral Straddle ($d_1 = 0, \Delta = 0.00$)*
2. **Multi-Venue Smart Order Router (SOR) & Implementation Shortfall Analyzer (`SmartOrderRouterPanel`):**
   - Exact **KKT Convex Water-Filling Optimizer** splitting institutional parent orders (`$250K – $10M`) across 4 simulated liquidity venues — **Binance Institutional**, **Coinbase Prime**, **CME Globex**, and **VN30F1M HOSE Dark Pool** — minimizing market impact + spread crossing + maker/taker fees.
   - Provably guarantees SOR total execution cost (bps) `<=` any single-venue sweep; displays real-time **bps slippage saved**, **USD implementation shortfall saved**, **VWAP price improvement**, live **multi-venue fill allocation bars**, and a stacked **Shortfall Decomposition SVG**.
3. **Deterministic L2 Limit Order Book & Execution Desk (`6` Global Markets):**
   - Multi-asset institutional feed across `BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `VN30F1M` (HNX Derivatives), `XAU/USD`, and `NVDA/USD`.
   - Strict **Price-Time (FIFO) Priority** matching across Market, Limit, Stop-Limit, TWAP, and Iceberg orders with exact VWAP fills, adverse slippage (bps), and maker/taker fees (`2 bps / 5 bps`).
   - **1-Click Liquidity Stress Shock Lab:** Simulate Flash Crash (`-10%`), Short Squeeze (`+12%`), Whale `$50M` Sweep, and Liquidity Restoration live against the active order book.
4. **2D Strategy Parameter Grid-Search Sharpe Heatmap (`6×6 = 36 Cells`):**
   - Deterministic `6×6` parameter sweep (`Fast EMA 5..20 × Slow EMA 21..60` and `Bollinger StdDev 1.2σ..2.6σ × Lookback 14..36`) executing over 500 OHLCV bars in `< 25ms` with 1-click apply directly into the Backtester tear-sheet.
5. **6-Asset Rolling Pearson Correlation Matrix & Order-Flow Imbalance (`OFI %`) Depth Chart:**
   - Real logarithmic-return Pearson correlation matrix across all 6 live markets (`30B / 60B / 120B / 240B` rolling windows), clickable pairwise rolling correlation sparkline, diversification score, and live Bid/Ask Market Depth SVG with Microprice & weighted OFI %.
6. **Production Python 3.12 FastAPI Quant & Risk Engine (`backend/`):**
   - Mirrors the FIFO matching engine, 500-bar strategy backtester + `6×6` Grid-Search, **Black-Scholes Options & Greeks API** (`POST /api/v1/options/greeks`), and **Multi-Venue Smart Order Router API** (`POST /api/v1/execution/smart-route`) behind a validated OpenAPI 3.1 contract.
7. **Hardened Security & Code-Split Performance:**
   - Strict Content-Security-Policy (`default-src 'self'; script-src 'self'; object-src 'none'`), `strict-origin-when-cross-origin` Referrer-Policy, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`, zero custom mouse cursors, zero UI emojis.
   - `React.lazy` + Vite `manualChunks` keeps the initial entry bundle at **`82.41 kB`** (`20.72 kB` gzip) — well under `< 95 kB`!

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["React 19 + TypeScript 5 Workstation (Obsidian Bloomberg UI)"]
        DESK["Execution Desk\nCanvas 2D Candles + L2 Book + Depth/OFI"]
        BT["Algo Backtest Lab (Lazy)\n500-Bar Engine + 6x6 Sharpe Heatmap"]
        OPT["Options Greeks Lab (Lazy)\nBSM Pricing + IV Smile + SVG Payoff"]
        SOR["Smart Order Router (Lazy)\n4-Venue KKT Allocator + TCA Shortfall"]
        RISK["Risk & Correlation View (Lazy)\n6-Asset Rolling Pearson + Shock Stress"]
    end

    subgraph Edge["Nginx 1.27 Alpine Reverse Proxy"]
        NGX["Static Assets + Strict CSP\n/api/* -> FastAPI"]
    end

    subgraph Backend["Python 3.12 FastAPI Quant Engine (backend/helios_api)"]
        API["REST API (OpenAPI 3.1)\n/orderbook/match, /backtest/*\n/options/greeks, /execution/smart-route"]
        FIFO["Deterministic FIFO\nPrice-Time Order Book"]
        OPTENG["Black-Scholes BSM &\nKKT Multi-Venue SOR"]
        SIM["500-Bar Backtester &\n6x6 Grid-Search Optimizer"]
    end

    subgraph Data["Persistence & Streaming Stack"]
        TSDB[("TimescaleDB PG16\nOHLCV Hypertables & Fills")]
        REDIS[("Redis 7\nL2 Snapshots & Pub/Sub")]
    end

    DESK --> NGX
    BT --> NGX
    OPT --> NGX
    SOR --> NGX
    RISK --> NGX
    NGX --> API
    API --> FIFO
    API --> OPTENG
    API --> SIM
    API --> TSDB
    API --> REDIS
```

---

## Repository Structure

```text
helios-quant-terminal/
├── src/
│   ├── components/
│   │   ├── QuantChartCanvas.tsx         # HiDPI Canvas 2D Candlesticks + EMA/BB/VWAP/RSI/MACD
│   │   ├── OrderBookPanel.tsx           # 15x15 L2 Book + Split Depth + Tape
│   │   ├── DepthChartSvg.tsx            # Cumulative Bid/Ask Depth SVG + Mid-Spread + OFI %
│   │   ├── AlgoBacktestLab.tsx          # Lazy 500-Bar Backtester + Tear-Sheet + VaR
│   │   ├── GridSearchHeatmapPanel.tsx   # Lazy 2D 6x6 Sharpe/Drawdown Heatmap
│   │   ├── OptionsGreeksLab.tsx         # Lazy Black-Scholes IV Smile, Greeks Surface & Payoff SVG
│   │   ├── SmartOrderRouterPanel.tsx    # Lazy 4-Venue KKT Smart Order Router & TCA Shortfall
│   │   ├── RiskMatrixView.tsx           # Lazy 6-Asset Rolling Pearson Matrix + Shock Stress
│   │   └── LicenseModal.tsx             # Lazy Institutional License & VietQR Modal
│   └── engines/
│       ├── matchingEngine.ts            # Deterministic L2 FIFO matching & shock engine
│       ├── indicators.ts                # EMA, SMA, Bollinger, VWAP, RSI, MACD
│       ├── backtester.ts                # 500-bar strategy backtester & VaR analytics
│       ├── gridSearchEngine.ts          # 6x6 parameter sweep optimizer (<25ms)
│       ├── correlationEngine.ts         # 6-asset Pearson rolling correlation & OFI %
│       ├── optionsGreeksEngine.ts       # Black-Scholes-Merton (A&S 7.5e-8), IV Smile & Multi-Leg Payoff
│       ├── smartRouterEngine.ts         # KKT convex 4-venue Smart Order Router & Shortfall engine
│       └── __tests__/                   # 157 Vitest unit & mathematical invariant tests
├── backend/
│   ├── helios_api/
│   │   ├── main.py                      # FastAPI v3.0 REST routes
│   │   ├── models.py                    # Pydantic v2 strict validation schemas
│   │   ├── quant_engine.py              # FIFO Order Book, Backtester & Grid-Search
│   │   └── options_sor_engine.py        # Black-Scholes Greeks & KKT Multi-Venue SOR engine
│   ├── tests/
│   │   └── test_quant_api.py            # 45 Pytest + TestClient integration & math invariant tests
│   ├── Dockerfile                       # Multi-stage Python 3.12-slim non-root container
│   └── requirements.txt
├── docs/
│   ├── openapi.yaml                     # OpenAPI 3.1.0 contract matching all 9 FastAPI routes
│   ├── ADR-001-Deterministic-FIFO-Matching-Engine.md
│   └── ADR-002-Sub5ms-Quant-Backtest-GridSearch.md
├── Dockerfile                           # Multi-stage Node 22 -> Nginx 1.27 container
├── nginx.conf                           # Strict CSP + immutable caching + /api proxy
└── docker-compose.yml                   # web + api + timescaledb + redis stack
```

---

## Quickstart (Docker Compose — Full Stack)

```bash
# Build and launch React/Nginx (:8080) + FastAPI (:8000) + TimescaleDB (:5432) + Redis (:6379)
docker compose up --build -d

# Verify FastAPI Quant Engine health (v3.0.0)
curl http://localhost:8000/health

# Open Institutional Workstation
# http://localhost:8080
# Interactive Swagger OpenAPI UI: http://localhost:8000/docs
```

## Local Development & Test Execution

### Frontend (Node 22 + React 19 + Vitest)

```bash
npm ci
npm test           # Runs 157 Vitest tests across 9 suites
npm run build      # Strict tsc -b + code-split Vite production bundle
npm run preview    # Serves dist/ on http://localhost:4382
```

### Backend (Python 3.12 + FastAPI + Pytest)

```bash
pip install -r backend/requirements.txt
python -m pytest backend/tests -v
uvicorn helios_api.main:app --app-dir backend --reload --port 8000
```

---

## Backend FastAPI Quant Engine Endpoints

Full OpenAPI 3.1 specification: [`docs/openapi.yaml`](docs/openapi.yaml)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Service readiness, version `3.0.0`, loaded market count (`6`), engine `deterministic-fifo-v3` |
| `GET` | `/api/v1/markets` | Live quotes, spread (bps), and weighted `OFI %` across all 6 instruments |
| `GET` | `/api/v1/orderbook?symbol=BTC/USDT` | Sorted 15×15 L2 bid/ask depth snapshot with mid-price and OFI telemetry |
| `POST` | `/api/v1/orderbook/match` | Submits Limit/Market order to deterministic FIFO book; returns fills, VWAP, slippage bps |
| `POST` | `/api/v1/orderbook/reset` | Resets all 6 L2 order books to canonical seeded liquidity |
| `POST` | `/api/v1/backtest/run` | Executes 500-bar strategy simulation; returns equity curve, Sharpe, Sortino, Calmar, 99% VaR |
| `POST` | `/api/v1/backtest/grid-search` | Runs `6×6` parameter sweep (`ema-sweep` or `bb-sweep`); returns 36-cell Sharpe matrix + optimal cell |
| `POST` | `/api/v1/options/greeks` | Computes Black-Scholes Call/Put prices, 5 Greeks, Put-Call Parity check & 4-strategy payoff curve |
| `POST` | `/api/v1/execution/smart-route` | Optimizes 4-venue child order slices minimizing Implementation Shortfall bps & USD cost vs single-venue sweep |

---

## Verification & Benchmarks

| Gate | Suite / Artifact | Status | Metric / Details |
| :--- | :--- | :--- | :--- |
| **Gate 1: Frontend Unit Tests** | `npm test` (Vitest) | PASS | **157 / 157 tests** across 9 suites (`optionsGreeksEngine`, `smartRouterEngine`, `gridSearchEngine`, `correlationEngine`, `matchingEngine`, `backtester`, `indicators`, `exportAndPayment`, `quantSuiteExpanded`) |
| **Gate 2: Production Build** | `npm run build` (`tsc -b && vite build`) | PASS | `0` TypeScript errors; lean entry chunk **`index`: `82.41 kB` (`20.72 kB` gzip)** (`< 95 kB`); lazy chunks: `OptionsGreeksLab` (`31.47 kB`), `AlgoBacktestLab` (`28.80 kB`), `SmartOrderRouterPanel` (`20.93 kB`), `RiskMatrixView` (`12.01 kB`), `GridSearchHeatmapPanel` (`10.46 kB`), `LicenseModal` (`6.73 kB`) |
| **Gate 3: Backend Tests** | `python -m pytest backend/tests` | PASS | **45 / 45 tests** verifying FIFO matching, `422` validation, Sharpe/VaR, `6×6` Grid-Search, Put-Call Parity (`< 1e-4`), Delta bounds, Gamma symmetry, multi-leg strategies, and KKT SOR cost `<=` single-venue sweep |
| **Gate 4: Headless E2E QA** | Playwright (`1440×900` & `390×844`) | PASS | `0` console errors, `0` page errors, `0` failed requests, `0px` horizontal overflow; verified live Options strategy switch (Long Call → Iron Condor → Delta-Neutral Straddle + IV slider), SOR order size slider (`$2.5M → $9M`) recalculating venue allocations & bps savings, and Strict CSP intact |

---

## Architecture Decision Records

- [`docs/ADR-001-Deterministic-FIFO-Matching-Engine.md`](docs/ADR-001-Deterministic-FIFO-Matching-Engine.md)
- [`docs/ADR-002-Sub5ms-Quant-Backtest-GridSearch.md`](docs/ADR-002-Sub5ms-Quant-Backtest-GridSearch.md)

---

## Author

**Truong Van Tinh (TVT Studio)** — Principal Solution Architect & Full-Stack Quant Systems Engineer  
GitHub: [github.com/tvt987](https://github.com/tvt987) · Email: `tinhkun102@gmail.com`
