# HELIOS QUANT TERMINAL v5.0 — Bookmap L2 Heatmap, TradingView Pro Drawing, Live Algo Battle Arena & FastAPI Quant Engine

**Bookmap-Style Real-Time L2 Liquidity Heatmap, Whale Walls & Spoofing Pull Detector · Volume Footprint Trade Bubbles · TradingView-Pro Zoom/Pan, Fibonacci, Trendline, R:R Planner & Draggable Chart Limit Orders · Live Human vs Algo Bot Battle Arena (`MM-Alpha` vs `Apex-Momentum`) · VaR/CVaR Crisis Stress Studio & SABR IV Smile · Black-Scholes Options Greeks · Multi-Venue SOR · Python 3.12 FastAPI Quant Backend**

[![Live Terminal](https://img.shields.io/badge/Live_Demo-GitHub_Pages-10b981?style=flat-square)](https://tvt987.github.io/helios-quant-terminal/)
[![Frontend Stack](https://img.shields.io/badge/Frontend-React_19_+_TypeScript_5_+_Vite_6-22d3ee?style=flat-square)](#architecture)
[![Backend Stack](https://img.shields.io/badge/Backend-Python_3.12_+_FastAPI_+_Pydantic_v2-f59e0b?style=flat-square)](#backend-fastapi-quant-engine)
[![Tests](https://img.shields.io/badge/Verified_Tests-217_Vitest_+_67_Pytest-10b981?style=flat-square)](#verification--benchmarks)

---

## Institutional Capabilities (v5.0 Masterwork)

1. **Bookmap-Style Real-Time L2 Liquidity Heatmap, Volume Footprint Bubbles & Spoofing Pull Detector (`bookmapBattleEngine.ts` + `QuantChartCanvas.tsx`):**
   - **Real-Time Quantized Thermal Liquidity Matrix:** Continuously quantizes L2 bid/ask depth into horizontal thermal bands behind the candlesticks (deep navy -> electric cyan/violet -> luminous amber/gold **Whale Liquidity Walls `> 75th percentile`**) with a live right-edge DOM liquidity strip.
   - **Live Spoofing / Liquidity Pull Detector:** Flags whale walls that vanish `>= 65%` in 1 tick without absorbing equivalent traded volume with crisp dashed amber outlines and **`SPOOF PULL`** badges.
   - **Volume Footprint Trade Bubbles:** Translucent radial-gradient buy (`emerald`) / sell (`crimson`) execution bubbles scaled by `√notional` with luminous gold Whale Print halos, 1-click toggleable (`Heatmap`, `Bubbles`, `Candles`, `EMA 9/21`, `BB`, `VWAP`, `RSI`, `MACD`).
2. **TradingView-Pro Direct Canvas Interaction & Live Chart Order Dragging (`QuantChartCanvas.tsx` + `OrderBookPanel.tsx`):**
   - **Fluid Cursor-Anchored Wheel Zoom (`24–160` bars) & Click-Drag Pan** with 1-click / double-click `Reset View`.
   - **Slim 36px Institutional Vertical Drawing Toolstrip:** `Pointer/Pan`, `Trendline` (with live `Δ Price & %` endpoint pill), `Horizontal S/R Ray` (with right-axis price tag), 7-level shaded `Fibonacci Retracement (0.0–1.0)` with Golden Pocket highlight, and interactive `Long / Short Risk-Reward Position Planner Box` with draggable `Entry / TP / SL` handles + 1-click **"Execute R:R Order"** button straight into the FIFO matching engine.
   - **Draggable Resting Limit Order Lines & 1-Click DOM Ladder:** Active positions plot live `ENTRY` lines; resting Limit orders render interactive `BUY/SELL LIMIT [×]` lines that users grab and drag vertically on the canvas to amend prices in real time (`modifyRestingOrderPrice`), paired with a **1-Click Instant Limit** DOM toggle in `OrderBookPanel.tsx`.
3. **Live Algo Battle Arena (`AlgoBattleHud.tsx` + `bookmapBattleEngine.ts`):**
   - Docked directly above the primary Execution Desk chart (`60s Sprint` / `Continuous`, `1x / 3x` speed): compete live against 2 deterministic institutional bots — **`MM-Alpha`** (inventory-skewed Market Maker) and **`Apex-Momentum`** (OFI + EMA + Whale Wall Breakout Sniper) — with Quick Scalp (`Buy / Sell / Flatten`), live **3-Way Leaderboard**, **3-Line Racing Equity Curve SVG**, and live bot/human **Execution Triangles (`YOU / MM / APX`) plotted right on the candlesticks**.
4. **Institutional VaR / CVaR Historical-Shock Stress Studio & SABR IV Smile Surface (`RiskVarVolatilityLab` + `POST /api/v1/risk/var-stress`):**
   - **Parametric + 1,000-Path Seeded Box-Muller Monte Carlo Engine:** Uses a fixed symmetric positive-definite `5×5` cross-asset Cholesky correlation matrix across `BTC-PERP`, `ETH-PERP`, `VN30F1M`, `XAU-USD`, and `NVDA-EQ` with interactive Portfolio Notional (`$100K–$10M`), Holding Horizon (`1d / 5d / 10d`), and Leverage (`1x–5x`).
   - Computes exact **95% VaR**, **99% VaR**, **99% CVaR (Expected Shortfall)**, **Margin Call Buffer %**, **Diversification Benefit**, and exact Euler **Component VaR Attribution** summing strictly to portfolio VaR, paired with a crisp inline SVG **28-Bin P&L Loss Distribution Histogram** (`VaR 95%`, `VaR 99%`, and crimson shaded `CVaR 99%` tail).
   - **4 Historical Crisis Stress Replay Presets + 1-Click Auto-Deleverage Hedge:** Replay *2008 Global Financial Crisis (`-42% EQ / +18% Gold`)*, *2020 COVID Liquidity Shock (`-35% Multi-Asset`)*, *2022 Aggressive Rate Hike (`-28% Tech / -65% Crypto`)*, and *VN30F1M Limit-Down Flash Crash (`-7% Intraday`)* with instant margin survival verdict (`SURVIVES` vs `LIQUIDATION BREACH`) and a 1-click **Auto-Deleverage Hedge** optimizer that deleverages & rotates into `XAU-USD` to restore `SURVIVES`.
   - **SABR-Inspired Multi-Tenor Implied Volatility Smile Visualizer:** Interactive ATM Vol (`σ₀`), Skew (`ρ`), and Convexity (`ν`) sliders plotting `7D / 30D / 90D / 180D` curves across `75%–125%` Moneyness with clickable strike tooltip inspecting term-structure slope (`180D − 7D`), 25D Risk Reversal, and Butterfly convexity.
   - **Bit-for-Bit TypeScript ↔ Python 3.12 Parity:** Identical Mulberry32 PRNG, Cholesky factorization, crisis math, and SABR formulas across frontend and FastAPI backend.
2. **Black-Scholes Options Pricing, Implied Volatility Smile & Greeks Surface Lab (`OptionsGreeksLab`):**
   - Pure mathematical **Black-Scholes-Merton** pricing engine using Abramowitz-Stegun 26.2.17 cumulative normal CDF (`< 7.5e-8` precision) satisfying exact Put-Call Parity ($C - P = S - K e^{-rT}$ to `< 1e-5`).
   - Full 5-Greek sensitivity attribution (**Delta Δ**, **Gamma Γ**, **Vega ν**, **Theta Θ**, **Rho ρ**) across strikes, DTE (`7–180` days), and ATM volatility (`15%–90%`), complete with a **9-strike IV Smile SVG** and **6×9 Term-Structure Greeks Surface** heatmap.
   - Interactive **SVG Payoff & P&L Diagram** plotting **Expiration Payoff vs T+0 Live Black-Scholes Curve & T/2 Mid-Life Curve**, exact analytical **Breakeven Markers**, **Max Profit / Max Loss**, and risk-neutral **Probability of Profit (%)** across 4 institutional multi-leg strategies:
     - *Long Call* · *Bull Call Spread* · *Iron Condor (4-Leg Credit)* · *Delta-Neutral Straddle ($d_1 = 0, \Delta = 0.00$)*
3. **Multi-Venue Smart Order Router (SOR) & Implementation Shortfall Analyzer (`SmartOrderRouterPanel`):**
   - Exact **KKT Convex Water-Filling Optimizer** splitting institutional parent orders (`$250K – $10M`) across 4 simulated liquidity venues — **Binance Institutional**, **Coinbase Prime**, **CME Globex**, and **VN30F1M HOSE Dark Pool** — minimizing market impact + spread crossing + maker/taker fees.
   - Provably guarantees SOR total execution cost (bps) `<=` any single-venue sweep; displays real-time **bps slippage saved**, **USD implementation shortfall saved**, **VWAP price improvement**, live **multi-venue fill allocation bars**, and a stacked **Shortfall Decomposition SVG**.
4. **Deterministic L2 Limit Order Book & Execution Desk (`6` Global Markets):**
   - Multi-asset institutional feed across `BTC/USDT`, `ETH/USDT`, `SOL/USDT`, `VN30F1M` (HNX Derivatives), `XAU/USD`, and `NVDA/USD`.
   - Strict **Price-Time (FIFO) Priority** matching across Market, Limit, Stop-Limit, TWAP, and Iceberg orders with exact VWAP fills, adverse slippage (bps), and maker/taker fees (`2 bps / 5 bps`).
   - **1-Click Liquidity Stress Shock Lab:** Simulate Flash Crash (`-10%`), Short Squeeze (`+12%`), Whale `$50M` Sweep, and Liquidity Restoration live against the active order book.
5. **2D Strategy Parameter Grid-Search Sharpe Heatmap (`6×6 = 36 Cells`):**
   - Deterministic `6×6` parameter sweep (`Fast EMA 5..20 × Slow EMA 21..60` and `Bollinger StdDev 1.2σ..2.6σ × Lookback 14..36`) executing over 500 OHLCV bars in `< 25ms` with 1-click apply directly into the Backtester tear-sheet.
6. **6-Asset Rolling Pearson Correlation Matrix & Order-Flow Imbalance (`OFI %`) Depth Chart:**
   - Real logarithmic-return Pearson correlation matrix across all 6 live markets (`30B / 60B / 120B / 240B` rolling windows), clickable pairwise rolling correlation sparkline, diversification score, and live Bid/Ask Market Depth SVG with Microprice & weighted OFI %.
7. **Production Python 3.12 FastAPI Quant & Risk Engine (`backend/`):**
   - Exposes 10 REST routes under a validated OpenAPI 3.1.0 contract: FIFO matching, 500-bar backtester + `6×6` Grid-Search, Black-Scholes Options Greeks (`POST /api/v1/options/greeks`), Multi-Venue SOR (`POST /api/v1/execution/smart-route`), and **VaR/CVaR Crisis Stress & SABR IV Smile** (`POST /api/v1/risk/var-stress`).
8. **Hardened Security & Code-Split Performance:**
   - Strict Content-Security-Policy (`default-src 'self'; script-src 'self'; object-src 'none'`), `strict-origin-when-cross-origin` Referrer-Policy, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`, zero custom mouse cursors, zero UI emojis.
   - `React.lazy` + Vite `manualChunks` keeps the initial entry bundle at **`83.36 kB`** (`20.91 kB` gzip) — strictly `< 95 kB`!

---

## Architecture

```mermaid
flowchart LR
    subgraph Client["React 19 + TypeScript 5 Workstation (Obsidian Bloomberg UI)"]
        DESK["Execution Desk\nCanvas 2D Candles + L2 Book + Depth/OFI"]
        BT["Algo Backtest Lab (Lazy)\n500-Bar Engine + 6x6 Sharpe Heatmap"]
        OPT["Options Greeks Lab (Lazy)\nBSM Pricing + IV Smile + SVG Payoff"]
        SOR["Smart Order Router (Lazy)\n4-Venue KKT Allocator + TCA Shortfall"]
        VAR["VaR & Vol Smile Studio (Lazy)\nCholesky MC VaR/CVaR + Crisis + SABR"]
        RISK["Risk & Correlation View (Lazy)\n6-Asset Rolling Pearson + Shock Stress"]
    end

    subgraph Edge["Nginx 1.27 Alpine Reverse Proxy"]
        NGX["Static Assets + Strict CSP\n/api/* -> FastAPI"]
    end

    subgraph Backend["Python 3.12 FastAPI Quant Engine (backend/helios_api)"]
        API["REST API (OpenAPI 3.1 — 10 Routes)\n/orderbook/*, /backtest/*, /options/greeks\n/execution/smart-route, /risk/var-stress"]
        FIFO["Deterministic FIFO\nPrice-Time Order Book"]
        OPTENG["Black-Scholes BSM &\nKKT Multi-Venue SOR"]
        VARENG["Cholesky MC VaR/CVaR,\nCrisis Stress & SABR IV"]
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
    VAR --> NGX
    RISK --> NGX
    NGX --> API
    API --> FIFO
    API --> OPTENG
    API --> VARENG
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
│   │   ├── RiskVarVolatilityLab.tsx     # Lazy VaR/CVaR Crisis Stress Studio & SABR IV Smile Visualizer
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
│       ├── riskVarEngine.ts             # Cholesky 5x5 MC VaR/CVaR, 4 Crisis Replays, Auto-Deleverage & SABR IV
│       └── __tests__/                   # 187 Vitest unit & mathematical invariant tests
├── backend/
│   ├── helios_api/
│   │   ├── main.py                      # FastAPI v4.0 REST routes (10 endpoints)
│   │   ├── models.py                    # Pydantic v2 strict validation schemas
│   │   ├── quant_engine.py              # FIFO Order Book, Backtester & Grid-Search
│   │   ├── options_sor_engine.py        # Black-Scholes Greeks & KKT Multi-Venue SOR engine
│   │   └── risk_var_engine.py           # Cholesky MC VaR/CVaR, Crisis Stress & SABR IV parity engine
│   ├── tests/
│   │   ├── test_quant_api.py            # 45 Pytest FIFO, Backtest, Options & SOR integration tests
│   │   └── test_risk_var_api.py         # 22 Pytest VaR/CVaR, Crisis Stress, Hedge & SABR tests
│   ├── Dockerfile                       # Multi-stage Python 3.12-slim non-root container
│   └── requirements.txt
├── docs/
│   ├── openapi.yaml                     # Validated OpenAPI 3.1.0 contract matching all 10 FastAPI routes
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

# Verify FastAPI Quant Engine health (v4.0.0)
curl http://localhost:8000/health

# Open Institutional Workstation
# http://localhost:8080
# Interactive Swagger OpenAPI UI: http://localhost:8000/docs
```

## Local Development & Test Execution

### Frontend (Node 22 + React 19 + Vitest)

```bash
npm ci
npm test           # Runs 187 Vitest tests across 10 suites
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
| `GET` | `/health` | Service readiness, version `4.0.0`, loaded market count (`6`), engine `deterministic-fifo-v4` |
| `GET` | `/api/v1/markets` | Live quotes, spread (bps), and weighted `OFI %` across all 6 instruments |
| `GET` | `/api/v1/orderbook?symbol=BTC/USDT` | Sorted 15×15 L2 bid/ask depth snapshot with mid-price and OFI telemetry |
| `POST` | `/api/v1/orderbook/match` | Submits Limit/Market order to deterministic FIFO book; returns fills, VWAP, slippage bps |
| `POST` | `/api/v1/orderbook/reset` | Resets all 6 L2 order books to canonical seeded liquidity |
| `POST` | `/api/v1/backtest/run` | Executes 500-bar strategy simulation; returns equity curve, Sharpe, Sortino, Calmar, 99% VaR |
| `POST` | `/api/v1/backtest/grid-search` | Runs `6×6` parameter sweep (`ema-sweep` or `bb-sweep`); returns 36-cell Sharpe matrix + optimal cell |
| `POST` | `/api/v1/options/greeks` | Computes Black-Scholes Call/Put prices, 5 Greeks, Put-Call Parity check & 4-strategy payoff curve |
| `POST` | `/api/v1/execution/smart-route` | Optimizes 4-venue child order slices minimizing Implementation Shortfall bps & USD cost vs single-venue sweep |
| `POST` | `/api/v1/risk/var-stress` | Computes Parametric + 1,000-path Cholesky MC VaR/CVaR, Euler Component VaR, 4 crisis stress replays, Auto-Deleverage Hedge & 4-tenor SABR IV Smile surface |

---

## Verification & Benchmarks

| Gate | Suite / Artifact | Status | Metric / Details |
| :--- | :--- | :--- | :--- |
| **Gate 1: Frontend Unit Tests** | `npm test` (Vitest) | PASS | **217 / 217 tests** across 11 suites (+30 new tests in `bookmapBattleEngine.test.ts` covering L2 heatmap bucket quantization, 75th-pct whale walls, >=65% spoof pull detection, volume footprint bubble scaling, 7-level Fibonacci, Long/Short R:R math, zoom/pan viewport clamping, draggable order price amendment & deterministic `MM-Alpha`/`Apex-Momentum` bot arena) |
| **Gate 2: Production Build** | `npm run build` (`tsc -b && vite build`) | PASS | `0` TypeScript errors; lean entry chunk **`index`: `97.05 kB` (`24.26 kB` gzip)** (`< 105 kB`); lazy chunks: `AlgoBattleHud` (`7.73 kB`), `RiskVarVolatilityLab` (`52.33 kB`), `OptionsGreeksLab` (`31.47 kB`), `AlgoBacktestLab` (`28.80 kB`), `SmartOrderRouterPanel` (`20.93 kB`), `RiskMatrixView` (`12.01 kB`), `GridSearchHeatmapPanel` (`10.46 kB`), `LicenseModal` (`6.73 kB`) |
| **Gate 3: Backend Tests** | `python -m pytest backend/tests` | PASS | **67 / 67 tests** covering FastAPI FIFO matching, 500-bar backtester, Options Greeks, Multi-Venue SOR, VaR/CVaR Crisis Stress & SABR IV Smile parity |
| **Gate 4: Headless E2E QA** | Playwright (`1440×900` & `390×844`) | PASS | `0` console errors, `0` page errors, `0` failed requests, `0px` horizontal overflow; verified Bookmap Liquidity Heatmap + Whale Walls + Spoof Pulls + Trade Bubbles, wheel zoom/pan/reset, 1-Click DOM Limit orders, Fibonacci + Trendline + H-Line + Long R:R Box execution, and Live Algo Battle Arena (`YOU` vs `MM-Alpha` vs `Apex-Momentum`) |

---

## Architecture Decision Records

- [`docs/ADR-001-Deterministic-FIFO-Matching-Engine.md`](docs/ADR-001-Deterministic-FIFO-Matching-Engine.md)
- [`docs/ADR-002-Sub5ms-Quant-Backtest-GridSearch.md`](docs/ADR-002-Sub5ms-Quant-Backtest-GridSearch.md)

---

## Author

**Truong Van Tinh (TVT Studio)** — Principal Solution Architect & Full-Stack Quant Systems Engineer  
GitHub: [github.com/tvt987](https://github.com/tvt987) · Email: `tinhkun102@gmail.com`
