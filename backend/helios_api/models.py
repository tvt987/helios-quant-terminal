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
OptionStrategyId = Literal[
    "long-call",
    "bull-call-spread",
    "iron-condor",
    "delta-neutral-straddle",
]
SorUrgency = Literal["passive", "balanced", "aggressive"]
SorVenueId = Literal[
    "binance-inst",
    "coinbase-prime",
    "cme-globex",
    "vn30f1m-hose-dark",
]
RiskInstrumentId = Literal[
    "BTC-PERP",
    "ETH-PERP",
    "VN30F1M",
    "XAU-USD",
    "NVDA-EQ",
]
HoldingHorizonDays = Literal[1, 5, 10]
CrisisScenarioId = Literal[
    "gfc-2008",
    "covid-2020",
    "rate-hike-2022",
    "vn30-flash-crash",
]
MarginSurvivalVerdict = Literal["SURVIVES", "LIQUIDATION BREACH"]
SabrTenorDays = Literal[7, 30, 90, 180]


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
    signed_mid_slippage_bps: float = 0.0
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


# ---------------------------------------------------------------------------
# v3.0 Black-Scholes Options Pricing, IV Smile & Greeks Surface Models
# ---------------------------------------------------------------------------


class OptionsGreeksRequest(BaseModel):
    spot: float = Field(..., gt=0, description="Current underlying spot price")
    strike: float | None = Field(
        default=None,
        gt=0,
        description="Option strike price (defaults to ATM spot when omitted)",
    )
    dte_days: int = Field(default=30, ge=1, le=365, description="Days to expiration")
    volatility: float = Field(
        default=0.45,
        ge=0.05,
        le=2.5,
        description="Annualized implied volatility as decimal (e.g. 0.45 for 45%)",
    )
    risk_free_rate: float = Field(
        default=0.045,
        ge=-0.05,
        le=0.25,
        description="Annualized continuous risk-free interest rate",
    )
    dividend_yield: float = Field(
        default=0.0,
        ge=0.0,
        le=0.25,
        description="Annualized continuous dividend / convenience yield q",
    )
    strategy: OptionStrategyId = "long-call"
    contracts: float = Field(default=1.0, gt=0, le=1000.0)
    grid_points: int = Field(default=41, ge=11, le=121)


class SingleOptionGreeksItem(BaseModel):
    call_price: float
    put_price: float
    call_delta: float
    put_delta: float
    gamma: float
    vega: float
    call_theta: float
    put_theta: float
    call_rho: float
    put_rho: float
    d1: float
    d2: float
    put_call_parity_residual: float


class OptionLegItem(BaseModel):
    id: str
    label: str
    option_type: Literal["call", "put"]
    side: Literal["long", "short"]
    strike: float
    qty: float
    implied_vol: float
    entry_price: float
    delta: float
    gamma: float
    vega: float
    theta: float
    rho: float


class PayoffPointItem(BaseModel):
    spot: float
    expiration_pnl: float
    t0_pnl: float
    mid_life_pnl: float


class OptionsGreeksResponse(BaseModel):
    spot: float
    strike: float
    dte_days: int
    volatility: float
    risk_free_rate: float
    strategy: OptionStrategyId
    contracts: float
    single_option: SingleOptionGreeksItem
    legs: list[OptionLegItem]
    net_premium_usd: float
    net_delta: float
    net_gamma: float
    net_vega: float
    net_theta: float
    net_rho: float
    max_profit_usd: float | None
    max_loss_usd: float | None
    breakevens: list[float]
    probability_of_profit_pct: float
    payoff_curve: list[PayoffPointItem]


# ---------------------------------------------------------------------------
# v3.0 Multi-Venue Smart Order Router (SOR) & Implementation Shortfall Models
# ---------------------------------------------------------------------------


class SmartRouteRequest(BaseModel):
    symbol: MarketSymbol = "BTC/USDT"
    side: OrderSide = "buy"
    order_notional_usd: float = Field(
        default=2_500_000.0,
        ge=10_000.0,
        le=50_000_000.0,
        description="Institutional parent order notional in USD ($10K to $50M)",
    )
    reference_price: float | None = Field(default=None, gt=0)
    urgency: SorUrgency = "balanced"


class VenueAllocationItem(BaseModel):
    venue_id: SorVenueId
    venue_name: str
    venue_type: Literal["lit-cex", "prime-ecn", "regulated-futures", "dark-pool"]
    allocated_notional_usd: float
    allocation_pct: float
    child_qty: float
    effective_fee_bps: float
    spread_cost_bps: float
    market_impact_bps: float
    total_venue_cost_bps: float
    venue_exec_price: float
    latency_ms: int


class SingleVenueBenchmarkItem(BaseModel):
    venue_id: SorVenueId
    venue_name: str
    total_cost_bps: float
    spread_cost_bps: float
    market_impact_bps: float
    fee_bps: float
    total_cost_usd: float
    exec_price: float


class SmartRouteResponse(BaseModel):
    symbol: MarketSymbol
    side: OrderSide
    urgency: SorUrgency
    order_notional_usd: float
    total_qty: float
    reference_price: float
    sor_vwap_price: float
    sor_total_cost_bps: float
    sor_spread_cost_bps: float
    sor_market_impact_bps: float
    sor_fee_bps: float
    sor_total_cost_usd: float
    single_venue_baseline: SingleVenueBenchmarkItem
    best_single_venue: SingleVenueBenchmarkItem
    all_single_venue_benchmarks: list[SingleVenueBenchmarkItem]
    slippage_saved_bps: float
    dollar_saved_usd: float
    vs_best_single_saved_bps: float
    vs_best_single_saved_usd: float
    vwap_improvement_abs: float
    vwap_improvement_bps: float
    allocations: list[VenueAllocationItem]
    execution_time_ms: float


# ---------------------------------------------------------------------------
# v4.0 Institutional VaR / CVaR Stress Studio & SABR IV Smile Surface Models
# ---------------------------------------------------------------------------


class RiskVarStressRequest(BaseModel):
    weights: dict[RiskInstrumentId, float] | None = Field(
        default=None,
        description="Allocation weights across BTC-PERP, ETH-PERP, VN30F1M, XAU-USD, NVDA-EQ (auto-normalized to 100%)",
    )
    portfolio_notional_usd: float = Field(
        default=2_500_000.0,
        ge=100_000.0,
        le=10_000_000.0,
        description="Portfolio equity notional in USD ($100K to $10M)",
    )
    horizon_days: HoldingHorizonDays = Field(
        default=1,
        description="Holding horizon in trading days (1, 5, or 10)",
    )
    leverage: float = Field(
        default=2.5,
        ge=1.0,
        le=5.0,
        description="Portfolio gross leverage multiplier (1x to 5x)",
    )
    scenario_id: CrisisScenarioId = Field(
        default="gfc-2008",
        description="Active historical crisis stress replay preset",
    )
    num_paths: int = Field(
        default=1000,
        ge=200,
        le=5000,
        description="Number of seeded Box-Muller correlated Monte Carlo paths",
    )
    seed: int = Field(
        default=20260401,
        ge=1,
        le=2_147_483_647,
        description="Deterministic Mulberry32 simulation seed",
    )
    sabr_atm_vol: float = Field(
        default=0.45,
        ge=0.15,
        le=0.95,
        description="SABR ATM implied volatility sigma_0 (0.15 to 0.95)",
    )
    sabr_skew: float = Field(
        default=-0.35,
        ge=-0.85,
        le=0.50,
        description="SABR spot-volatility skew correlation rho (-0.85 to +0.50)",
    )
    sabr_convexity: float = Field(
        default=0.55,
        ge=0.10,
        le=1.20,
        description="SABR vol-of-vol smile convexity nu (0.10 to 1.20)",
    )

    @model_validator(mode="after")
    def validate_weights(self) -> "RiskVarStressRequest":
        if self.weights is not None:
            for k, v in self.weights.items():
                if v < 0:
                    raise ValueError(f"weight for {k} must be non-negative")
            if sum(self.weights.values()) <= 0:
                raise ValueError("sum of portfolio weights must be strictly positive")
        return self


class ComponentVarItem(BaseModel):
    symbol: RiskInstrumentId
    name: str
    weight_pct: float
    notional_usd: float
    annual_vol_pct: float
    standalone_var_99_usd: float
    component_var_99_usd: float
    component_var_share_pct: float
    mc_cvar_99_contrib_usd: float


class VarHistogramBinItem(BaseModel):
    bin_index: int
    min_pnl_usd: float
    max_pnl_usd: float
    mid_pnl_usd: float
    count: int
    density_pct: float
    is_cvar_tail: bool
    is_var_95_tail: bool


class CrisisAssetImpactItem(BaseModel):
    symbol: RiskInstrumentId
    weight_pct: float
    shock_pct: float
    leveraged_pnl_usd: float


class CrisisStressResultItem(BaseModel):
    scenario_id: CrisisScenarioId
    name: str
    subtitle: str
    unlevered_return_pct: float
    leveraged_return_pct: float
    pnl_drawdown_usd: float
    post_shock_equity_usd: float
    maintenance_margin_usd: float
    margin_surplus_usd: float
    margin_surplus_pct: float
    verdict: MarginSurvivalVerdict
    asset_impacts: list[CrisisAssetImpactItem]


class AutoDeleverageHedgeItem(BaseModel):
    target_scenario_id: CrisisScenarioId
    current_leverage: float
    recommended_leverage: float
    recommended_weights_pct: dict[RiskInstrumentId, int]
    projected_drawdown_usd: float
    projected_post_shock_equity_usd: float
    projected_margin_surplus_pct: float
    projected_verdict: MarginSurvivalVerdict
    loss_reduction_usd: float
    rationale: str


class SabrSmilePointItem(BaseModel):
    moneyness_pct: float
    log_moneyness: float
    implied_vol_pct: float


class SabrTenorCurveItem(BaseModel):
    tenor_days: SabrTenorDays
    label: Literal["7D", "30D", "90D", "180D"]
    atm_vol_pct: float
    risk_reversal_25_pct: float
    butterfly_25_pct: float
    points: list[SabrSmilePointItem]


class RiskVarStressResponse(BaseModel):
    portfolio_notional_usd: float
    gross_exposure_usd: float
    horizon_days: HoldingHorizonDays
    leverage: float
    num_paths: int
    seed: int
    normalized_weights: dict[RiskInstrumentId, float]
    portfolio_daily_vol_pct: float
    portfolio_horizon_vol_pct: float
    parametric_var_95_usd: float
    parametric_var_95_pct: float
    parametric_var_99_usd: float
    parametric_var_99_pct: float
    parametric_cvar_99_usd: float
    parametric_cvar_99_pct: float
    mc_var_95_usd: float
    mc_var_95_pct: float
    mc_var_99_usd: float
    mc_var_99_pct: float
    mc_cvar_99_usd: float
    mc_cvar_99_pct: float
    maintenance_margin_usd: float
    margin_call_buffer_pct: float
    diversification_benefit_usd: float
    diversification_benefit_pct: float
    component_var: list[ComponentVarItem]
    histogram: list[VarHistogramBinItem]
    active_crisis: CrisisStressResultItem
    all_crises: list[CrisisStressResultItem]
    auto_deleverage_hedge: AutoDeleverageHedgeItem
    iv_smile_surface: list[SabrTenorCurveItem]
    cholesky_lower: list[list[float]]
    execution_time_ms: float
