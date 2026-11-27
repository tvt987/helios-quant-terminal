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
    OrderBookSnapshot,
    OrderMatchRequest,
    OrderMatchResponse,
)
from .quant_engine import (
    QuantEngineState,
    run_backtest_engine,
    run_grid_search_engine,
)

engine_state = QuantEngineState()

app = FastAPI(
    title="HELIOS QUANT TERMINAL — Institutional Quantitative Engine API",
    description=(
        "Deterministic FIFO Price-Time L2 Matching Engine, 500-Bar Vectorized Strategy "
        "Backtester (Sharpe, Sortino, Calmar, Parametric/Historical 99% VaR), and "
        "2D 6x6 Parameter Grid-Search Optimizer."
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
        engine="deterministic-fifo-v2",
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
