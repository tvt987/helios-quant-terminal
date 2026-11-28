from __future__ import annotations

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware

from . import __version__
from .models import (
    BacktestRequest,
    BacktestResponse,
    GridSearchRequest,
    GridSearchResponse,
    HealthResponse,
    MarketsResponse,
    MarketSymbol,
    OptionsGreeksRequest,
    OptionsGreeksResponse,
    OrderBookSnapshot,
    OrderMatchRequest,
    OrderMatchResponse,
    RiskVarStressRequest,
    RiskVarStressResponse,
    SmartRouteRequest,
    SmartRouteResponse,
)
from .options_sor_engine import (
    run_options_greeks_engine,
    run_smart_order_router_engine,
)
from .quant_engine import (
    QuantEngineState,
    run_backtest_engine,
    run_grid_search_engine,
)
from .risk_var_engine import run_risk_var_stress_engine

engine_state = QuantEngineState()

app = FastAPI(
    title="HELIOS QUANT TERMINAL v4.0 — Institutional Quantitative Engine API",
    description=(
        "Deterministic FIFO Price-Time L2 Matching Engine, Parametric + Seeded Monte Carlo "
        "VaR/CVaR Historical-Shock Stress Studio & SABR IV Smile Engine, Black-Scholes Options "
        "Pricing & Multi-Leg Greeks Engine, KKT Multi-Venue Smart Order Router (SOR), 500-Bar "
        "Vectorized Strategy Backtester, and 2D 6x6 Parameter Grid-Search Optimizer."
    ),
    version=__version__,
    docs_url="/docs",
    redoc_url="/redoc",
    openapi_url="/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse, tags=["System"])
def get_health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service="helios-quant-api",
        version=__version__,
        markets_loaded=len(engine_state.books),
        engine="deterministic-fifo-v4",
    )


@app.get("/api/v1/markets", response_model=MarketsResponse, tags=["Markets"])
def get_markets() -> MarketsResponse:
    items = engine_state.list_markets()
    return MarketsResponse(count=len(items), markets=items)


@app.get("/api/v1/orderbook", response_model=OrderBookSnapshot, tags=["OrderBook"])
def get_orderbook(
    symbol: MarketSymbol = Query(default="BTC/USDT", description="Active market symbol"),
) -> OrderBookSnapshot:
    return engine_state.get_book(symbol).snapshot()


@app.post(
    "/api/v1/orderbook/match",
    response_model=OrderMatchResponse,
    tags=["OrderBook"],
)
def match_order(request: OrderMatchRequest) -> OrderMatchResponse:
    book = engine_state.get_book(request.symbol)
    return book.match_order(request)


@app.post("/api/v1/orderbook/reset", response_model=MarketsResponse, tags=["OrderBook"])
def reset_orderbooks() -> MarketsResponse:
    engine_state.reset_all_books()
    items = engine_state.list_markets()
    return MarketsResponse(count=len(items), markets=items)


@app.post(
    "/api/v1/backtest/run",
    response_model=BacktestResponse,
    tags=["Backtester"],
)
def run_backtest(request: BacktestRequest) -> BacktestResponse:
    return run_backtest_engine(request)


@app.post(
    "/api/v1/backtest/grid-search",
    response_model=GridSearchResponse,
    tags=["Backtester"],
)
def run_grid_search(request: GridSearchRequest) -> GridSearchResponse:
    return run_grid_search_engine(request)


@app.post(
    "/api/v1/options/greeks",
    response_model=OptionsGreeksResponse,
    tags=["Options"],
)
def compute_options_greeks(request: OptionsGreeksRequest) -> OptionsGreeksResponse:
    return run_options_greeks_engine(request)


@app.post(
    "/api/v1/execution/smart-route",
    response_model=SmartRouteResponse,
    tags=["Execution"],
)
def compute_smart_route(request: SmartRouteRequest) -> SmartRouteResponse:
    return run_smart_order_router_engine(request)


@app.post(
    "/api/v1/risk/var-stress",
    response_model=RiskVarStressResponse,
    tags=["Risk"],
)
def compute_risk_var_stress(request: RiskVarStressRequest) -> RiskVarStressResponse:
    return run_risk_var_stress_engine(request)
