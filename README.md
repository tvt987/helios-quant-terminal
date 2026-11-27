# HELIOS QUANT TERMINAL v2.0 — Institutional Full-Stack Quant Monorepo

**Deterministic FIFO Price-Time L2 Matching Engine · HiDPI Canvas 2D Candlestick Suite · 2D 6×6 Strategy Parameter Grid-Search Sharpe Heatmap · 6-Asset Rolling Pearson Correlation & Order-Flow Imbalance (`OFI %`) · Python 3.12 FastAPI Quant Backend**

[![Live Terminal](https://img.shields.io/badge/Live_Demo-GitHub_Pages-10b981?style=flat-square)](https://tvt987.github.io/helios-quant-terminal/)
[![Frontend Stack](https://img.shields.io/badge/Frontend-React_19_+_TypeScript_5_+_Vite_6-22d3ee?style=flat-square)](#architecture)
[![Backend Stack](https://img.shields.io/badge/Backend-Python_3.12_+_FastAPI_+_Pydantic_v2-f59e0b?style=flat-square)](#backend-fastapi-quant-engine)
[![Tests](https://img.shields.io/badge/Verified_Tests-127_Vitest_+_26_Pytest-10b981?style=flat-square)](#verification--benchmarks)

---

## Institutional Capabilities (v2.0)

1. **Deterministic L2 Limit Order Book & Execution Desk (`6` Global Markets):**
   - Multi-asset institutional feed across `BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `VN30F1M` (HNX Derivatives), `XAU/USD`, and `NVDA/USD`.
   - Strict **Price-Time (FIFO) Priority** matching across Market, Limit, Stop-Limit, TWAP, and Iceberg orders with exact VWAP fills, adverse slippage (bps), and maker/taker fees (`2 bps / 5 bps`).
   - **1-Click Liquidity Stress Shock Lab:** Simulate Flash Crash (`-10%`), Short Squeeze (`+12%`), Whale `$50M` Sweep, and Liquidity Restoration live against the active order book.
2. **2D Strategy Parameter Grid-Search Sharpe Heatmap (`6×6 = 36 Cells`):**
   - Deterministic `6×6` parameter sweep (`Fast EMA 5..20 × Slow EMA 21..60` and `Bollinger StdDev 1.2σ..2.6σ × Lookback 14..36`) executing over 500 OHLCV bars in `<25ms`.
   - Interactive metric switch (`Sharpe Ratio` vs `Max Drawdown %`), optimal-cell highlighting, and **1-click apply** directly into the Backtester tear-sheet.
3. **6-Asset Rolling Pearson Correlation Matrix & Order-Flow Imbalance (`OFI %`) Depth Chart:**
   - Real logarithmic-return Pearson correlation matrix across all 6 live markets with selectable trailing windows (`30B / 60B / 120B / 240B`), clickable pairwise rolling correlation sparkline, and portfolio diversification score.
   - Live cumulative Bid/Ask Market Depth SVG area chart paired with **Mid-Price Spread (bps)**, **Microprice**, **L1 OFI %**, and **Depth-Weighted OFI %** readouts.
4. **Production Python 3.12 FastAPI Quant Engine (`backend/`):**
   - Mirrors the deterministic FIFO matching engine, 500-bar strategy backtester (Sharpe, Sortino, Calmar, Parametric & Historical 95%/99% VaR), and `6×6` Grid-Search optimizer behind a validated OpenAPI 3.1 REST contract.
5. **Hardened Security & Code-Split Performance:**
   - Strict Content-Security-Policy (`default-src 'self'`), `strict-origin-when-cross-origin` Referrer-Policy, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`, zero UI emojis.
   - `React.lazy` + Vite `manualChunks` splits heavy quantitative sub-labs (`AlgoBacktestLab`, `GridSearchHeatmapPanel`, `RiskMatrixView`, `LicenseModal`) into lean async bundles.

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["React 19 + TypeScript 5 Workstation (Obsidian Bloomberg UI)"]
        DESK["Execution Desk\nCanvas 2D Candles + L2 Book + Depth/OFI"]
        BT["Algo Backtest Lab (Lazy)\n500-Bar Engine + 6x6 Sharpe Heatmap"]
        RISK["Risk & Correlation View (Lazy)\n6-Asset Rolling Pearson + Shock Stress"]
    end

    subgraph Edge["Nginx 1.27 Alpine Reverse Proxy"]
        NGX["Static Assets + CSP Headers\n/api/* -> FastAPI"]
    end

    subgraph Backend["Python 3.12 FastAPI Quant Engine (backend/helios_api)"]
        API["REST API (OpenAPI 3.1)\n/health, /markets, /orderbook/match\n/backtest/run, /backtest/grid-search"]
        FIFO["Deterministic FIFO\nPrice-Time Order Book"]
        SIM["500-Bar Backtester &\n6x6 Grid-Search Optimizer"]
    end

    subgraph Data["Persistence & Streaming Stack"]
        TSDB[("TimescaleDB PG16\nOHLCV Hypertables & Fills")]
        REDIS[("Redis 7\nL2 Snapshots & Pub/Sub")]
    end

    DESK --> NGX
    BT --> NGX
    RISK --> NGX
    NGX --> API
    API --> FIFO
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
│   │   ├── RiskMatrixView.tsx           # Lazy 6-Asset Rolling Pearson Matrix + Shock Stress
│   │   └── LicenseModal.tsx             # Lazy Institutional License & VietQR Modal
│   └── engines/
│       ├── matchingEngine.ts            # Deterministic L2 FIFO matching & shock engine
│       ├── indicators.ts                # EMA, SMA, Bollinger, VWAP, RSI, MACD
│       ├── backtester.ts                # 500-bar strategy backtester & VaR analytics
│       ├── gridSearchEngine.ts          # 6x6 parameter sweep optimizer (<25ms)
│       ├── correlationEngine.ts         # 6-asset Pearson rolling correlation & OFI %
│       └── __tests__/                   # 127 Vitest unit & math invariant tests
├── backend/
│   ├── helios_api/
│   │   ├── main.py                      # FastAPI app & REST endpoints
│   │   ├── models.py                    # Pydantic v2 strict validation schemas
│   │   └── quant_engine.py              # FIFO Order Book, Backtester & Grid-Search
│   ├── tests/
│   │   └── test_quant_api.py            # 26 Pytest + TestClient integration tests
│   ├── Dockerfile                       # Multi-stage Python 3.12-slim non-root container
│   └── requirements.txt
├── docs/
│   ├── openapi.yaml                     # OpenAPI 3.1.0 contract matching FastAPI routes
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

# Verify FastAPI Quant Engine health
curl http://localhost:8000/health

# Open Institutional Workstation
# http://localhost:8080
# Interactive Swagger OpenAPI UI: http://localhost:8000/docs
```

## Local Development & Test Execution

### Frontend (Node 22 + React 19 + Vitest)

```bash
npm ci
npm test           # Runs 127 Vitest tests across 7 suites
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
| `GET` | `/health` | Service readiness, version `2.0.0`, loaded market count (`6`) |
| `GET` | `/api/v1/markets` | Live quotes, spread (bps), and weighted `OFI %` across all 6 instruments |
| `GET` | `/api/v1/orderbook?symbol=BTC/USDT` | Sorted 15×15 L2 bid/ask depth snapshot with mid-price and OFI telemetry |
| `POST` | `/api/v1/orderbook/match` | Submits Limit/Market order to deterministic FIFO book; returns fills, VWAP, slippage bps |
| `POST` | `/api/v1/orderbook/reset` | Resets all 6 L2 order books to canonical seeded liquidity |
| `POST` | `/api/v1/backtest/run` | Executes 500-bar strategy simulation; returns equity curve, Sharpe, Sortino, Calmar, 99% VaR |
| `POST` | `/api/v1/backtest/grid-search` | Runs `6×6` parameter sweep (`ema-sweep` or `bb-sweep`); returns 36-cell Sharpe matrix + optimal cell |

---

## Verification & Benchmarks

| Gate | Suite / Artifact | Status | Metric / Details |
| :--- | :--- | :--- | :--- |
| **Gate 1: Frontend Unit Tests** | `npm test` (Vitest) | PASS | **127 / 127 tests** across 7 suites (`gridSearchEngine`, `correlationEngine`, `matchingEngine`, `backtester`, `indicators`, `exportAndPayment`, `quantSuiteExpanded`) |
| **Gate 2: Production Build** | `npm run build` (`tsc -b && vite build`) | PASS | `0` TypeScript errors; lean code-split chunks (`index`: `80.47 kB` / `20.34 kB` gzip; `AlgoBacktestLab`: `28.80 kB`; `GridSearchHeatmapPanel`: `10.46 kB`; `RiskMatrixView`: `12.01 kB`; `LicenseModal`: `6.72 kB`) |
| **Gate 3: Backend Tests** | `python -m pytest backend/tests` | PASS | **26 / 26 tests** verifying FIFO time priority, price priority, partial fills, multi-level market sweep VWAP/slippage, `422` validation, Sharpe/VaR math, and `6×6` Grid-Search replay parity |
| **Gate 4: Headless E2E QA** | Playwright (`1440×900` & `390×844`) | PASS | `0` console errors, `0` page errors, `0` failed requests, `0px` horizontal overflow; verified L2 Orderbook, Canvas Candlesticks, 2D Sharpe Heatmap cell click apply, 6-Asset Rolling Correlation Matrix & Depth/OFI SVG |

---

## Architecture Decision Records

- [`docs/ADR-001-Deterministic-FIFO-Matching-Engine.md`](docs/ADR-001-Deterministic-FIFO-Matching-Engine.md)
- [`docs/ADR-002-Sub5ms-Quant-Backtest-GridSearch.md`](docs/ADR-002-Sub5ms-Quant-Backtest-GridSearch.md)

---

## Author

**Truong Van Tinh (TVT Studio)** — Principal Solution Architect & Full-Stack Quant Systems Engineer  
GitHub: [github.com/tvt987](https://github.com/tvt987) · Email: `tinhkun102@gmail.com`
