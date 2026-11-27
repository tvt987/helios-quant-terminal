from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

MarketSymbol = Literal[
    "BTC/USDT",
    "ETH/USDT",
    "SOL/USDT",
    "VN30F1M",
    "XAU/USD",
    "NVDA/USD",
]

OrderSide = Literal["buy", "sell"]
OrderType = Literal["limit", "market"]
StrategyId = Literal["ema-crossover", "bb-reversion", "vwap-scalper", "grid-mm"]
GridSearchMode = Literal["ema-sweep", "bb-sweep"]


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str
    version: str
    markets_loaded: int
    engine: str


class MarketSummary(BaseModel):
    symbol: MarketSymbol
    name: str
    exchange: str
    asset_class: str
    base_price: float
    last_price: float
    tick_size: float
    lot_size: float
    quote_currency: str
    contract_multiplier_usd: float
    max_leverage: int
    best_bid: float
    best_ask: float
    mid_price: float
    spread_bps: float
    ofi_pct: float


class MarketsResponse(BaseModel):
    count: int
    markets: list[MarketSummary]


class OrderMatchRequest(BaseModel):
    symbol: MarketSymbol = "BTC/USDT"
    side: OrderSide
    order_type: OrderType = "limit"
    qty: float = Field(..., gt=0, description="Order quantity; must be strictly positive")
    price: float | None = Field(
        default=None,
        gt=0,
        description="Limit price; required for limit orders and strictly positive when provided",
    )
    client_order_id: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def validate_limit_price(self) -> "OrderMatchRequest":
        if self.order_type == "limit" and self.price is None:
            raise ValueError("price is required for limit orders")
        return self


class FillItem(BaseModel):
    fill_id: str
    maker_order_id: str
    price: float
    qty: float
    notional_usd: float
    fee_usd: float
    liquidity: Literal["maker", "taker"]
    timestamp_ns: int


class BookLevelSnapshot(BaseModel):
    price: float
    qty: float
    cumulative_qty: float
    order_count: int


class OrderBookSnapshot(BaseModel):
    symbol: MarketSymbol
    best_bid: float
    best_ask: float
    mid_price: float
    spread_abs: float
    spread_bps: float
    ofi_pct: float
    bid_depth_usd: float
    ask_depth_usd: float
    bids: list[BookLevelSnapshot]
    asks: list[BookLevelSnapshot]


class OrderMatchResponse(BaseModel):
    order_id: str
    symbol: MarketSymbol
    side: OrderSide
    order_type: OrderType
    status: Literal["filled", "partial-resting", "partial-unfilled", "resting"]
    requested_qty: float
    filled_qty: float
    remaining_qty: float
    vwap_price: float
    reference_price: float
    slippage_bps: float
    total_fee_usd: float
    fills: list[FillItem]
    book_snapshot: OrderBookSnapshot


class BacktestRequest(BaseModel):
    symbol: MarketSymbol = "BTC/USDT"
    strategy: StrategyId = "ema-crossover"
    fast_period: int = Field(default=9, ge=2, le=50)
    slow_period: int = Field(default=21, ge=4, le=120)
    bb_std_dev: float = Field(default=2.0, ge=0.5, le=4.0)
    stop_loss_pct: float = Field(default=2.5, gt=0.1, le=50.0)
    take_profit_pct: float = Field(default=5.5, gt=0.1, le=100.0)
    leverage: float = Field(default=3.0, ge=1.0, le=10.0)
    initial_capital: float = Field(default=100_000.0, gt=0)
    fee_bps: float = Field(default=3.5, ge=0.0, le=100.0)
    slippage_bps: float = Field(default=2.0, ge=0.0, le=100.0)
    bar_count: int = Field(default=500, ge=60, le=1000)

    @model_validator(mode="after")
    def validate_periods(self) -> "BacktestRequest":
        if self.fast_period >= self.slow_period:
            raise ValueError("fast_period must be strictly less than slow_period")
        return self


class BacktestTradeItem(BaseModel):
    id: int
    side: Literal["long", "short"]
    entry_bar: int
    exit_bar: int
    entry_price: float
    exit_price: float
    net_pnl: float
    return_pct: float
    exit_reason: Literal["signal", "stop-loss", "take-profit", "end-of-test"]


class BacktestResponse(BaseModel):
    symbol: MarketSymbol
    strategy: StrategyId
    candles_count: int
    execution_time_ms: float
    initial_capital: float
    final_equity: float
    total_return_pct: float
    buy_and_hold_return_pct: float
    alpha_pct: float
    sharpe_ratio: float
    sortino_ratio: float
    calmar_ratio: float
    max_drawdown_pct: float
    win_rate_pct: float
    profit_factor: float
    total_trades: int
    parametric_var_95_pct: float
    parametric_var_99_pct: float
    historical_var_95_pct: float
    historical_var_99_pct: float
    equity_curve: list[float]
    buy_and_hold_curve: list[float]
    underwater_drawdown: list[float]
    trades: list[BacktestTradeItem]


class GridSearchRequest(BaseModel):
    symbol: MarketSymbol = "BTC/USDT"
    strategy: StrategyId = "ema-crossover"
    mode: GridSearchMode | None = None
    stop_loss_pct: float = Field(default=2.5, gt=0.1, le=50.0)
    take_profit_pct: float = Field(default=5.5, gt=0.1, le=100.0)
    leverage: float = Field(default=3.0, ge=1.0, le=10.0)
    initial_capital: float = Field(default=100_000.0, gt=0)
    fee_bps: float = Field(default=3.5, ge=0.0, le=100.0)
    slippage_bps: float = Field(default=2.0, ge=0.0, le=100.0)
    bar_count: int = Field(default=500, ge=60, le=1000)


class GridSearchCellItem(BaseModel):
    row_index: int
    col_index: int
    row_value: float
    col_value: float
    fast_period: int
    slow_period: int
    bb_std_dev: float
    sharpe_ratio: float
    sortino_ratio: float
    max_drawdown_pct: float
    total_return_pct: float
    win_rate_pct: float
    total_trades: int
    is_optimal: bool


class GridSearchResponse(BaseModel):
    symbol: MarketSymbol
    strategy: StrategyId
    mode: GridSearchMode
    row_axis_label: str
    col_axis_label: str
    row_values: list[float]
    col_values: list[float]
    cells: list[list[GridSearchCellItem]]
    optimal_cell: GridSearchCellItem
    min_sharpe: float
    max_sharpe: float
    candles_count: int
    execution_time_ms: float
