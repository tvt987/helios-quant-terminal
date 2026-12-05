from __future__ import annotations

import math
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Callable

from .models import (
    BacktestRequest,
    BacktestResponse,
    BacktestTradeItem,
    BookLevelSnapshot,
    FillItem,
    GridSearchCellItem,
    GridSearchMode,
    GridSearchRequest,
    GridSearchResponse,
    MarketSummary,
    MarketSymbol,
    OrderBookSnapshot,
    OrderMatchRequest,
    OrderMatchResponse,
    OrderSide,
    OrderType,
)

MAKER_FEE_RATE = 0.0002  # 2 bps
TAKER_FEE_RATE = 0.0005  # 5 bps
BOOK_DEPTH_LEVELS = 15

EMA_FAST_GRID: tuple[int, ...] = (5, 8, 11, 14, 17, 20)
EMA_SLOW_GRID: tuple[int, ...] = (21, 28, 35, 42, 50, 60)
BB_STDDEV_GRID: tuple[float, ...] = (1.2, 1.5, 1.8, 2.0, 2.3, 2.6)
BB_LOOKBACK_GRID: tuple[int, ...] = (14, 18, 22, 26, 30, 36)


@dataclass(frozen=True)
class MarketSpec:
    symbol: MarketSymbol
    name: str
    exchange: str
    asset_class: str
    base_price: float
    tick_size: float
    lot_size: float
    price_decimals: int
    qty_decimals: int
    quote_currency: str
    contract_multiplier_usd: float
    daily_volatility: float
    base_depth_usd: float
    max_leverage: int
    seed: int


MARKET_SPECS: dict[MarketSymbol, MarketSpec] = {
    "BTC/USDT": MarketSpec(
        symbol="BTC/USDT",
        name="Bitcoin Perpetual",
        exchange="HELIOS-PERP",
        asset_class="crypto",
        base_price=94850.0,
        tick_size=0.5,
        lot_size=0.001,
        price_decimals=2,
        qty_decimals=3,
        quote_currency="USDT",
        contract_multiplier_usd=1.0,
        daily_volatility=0.032,
        base_depth_usd=4_800_000.0,
        max_leverage=20,
        seed=101101,
    ),
    "ETH/USDT": MarketSpec(
        symbol="ETH/USDT",
        name="Ethereum Perpetual",
        exchange="HELIOS-PERP",
        asset_class="crypto",
        base_price=3420.5,
        tick_size=0.1,
        lot_size=0.01,
        price_decimals=2,
        qty_decimals=2,
        quote_currency="USDT",
        contract_multiplier_usd=1.0,
        daily_volatility=0.038,
        base_depth_usd=3_100_000.0,
        max_leverage=20,
        seed=202202,
    ),
    "SOL/USDT": MarketSpec(
        symbol="SOL/USDT",
        name="Solana Perpetual",
        exchange="HELIOS-PERP",
        asset_class="crypto",
        base_price=218.4,
        tick_size=0.05,
        lot_size=0.1,
        price_decimals=2,
        qty_decimals=1,
        quote_currency="USDT",
        contract_multiplier_usd=1.0,
        daily_volatility=0.052,
        base_depth_usd=1_900_000.0,
        max_leverage=20,
        seed=303303,
    ),
    "VN30F1M": MarketSpec(
        symbol="VN30F1M",
        name="VN30 Index Futures (HNX)",
        exchange="HNX-DERIV",
        asset_class="vietnam-futures",
        base_price=1342.5,
        tick_size=0.1,
        lot_size=1.0,
        price_decimals=1,
        qty_decimals=0,
        quote_currency="PTS",
        contract_multiplier_usd=4.0,
        daily_volatility=0.014,
        base_depth_usd=2_600_000.0,
        max_leverage=10,
        seed=404404,
    ),
    "XAU/USD": MarketSpec(
        symbol="XAU/USD",
        name="Spot Gold Institutional",
        exchange="LBMA-ECN",
        asset_class="commodity",
        base_price=2684.2,
        tick_size=0.1,
        lot_size=0.1,
        price_decimals=2,
        qty_decimals=1,
        quote_currency="USD",
        contract_multiplier_usd=1.0,
        daily_volatility=0.012,
        base_depth_usd=5_400_000.0,
        max_leverage=20,
        seed=505505,
    ),
    "NVDA/USD": MarketSpec(
        symbol="NVDA/USD",
        name="NVIDIA Corp ECN",
        exchange="NASDAQ-ECN",
        asset_class="equity",
        base_price=146.8,
        tick_size=0.01,
        lot_size=1.0,
        price_decimals=2,
        qty_decimals=0,
        quote_currency="USD",
        contract_multiplier_usd=1.0,
        daily_volatility=0.029,
        base_depth_usd=3_750_000.0,
        max_leverage=10,
        seed=606606,
    ),
}


@dataclass(frozen=True)
class Candle:
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float


def _imul32(a: int, b: int) -> int:
    return ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF


def create_seeded_rng(seed: int) -> Callable[[], float]:
    """Deterministic Mulberry32 PRNG matching the TypeScript frontend engine bit-for-bit."""
    state = seed & 0xFFFFFFFF

    def _next() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = _imul32(state ^ (state >> 15), 1 | state)
        t = (t + _imul32(t ^ (t >> 7), 61 | t)) & 0xFFFFFFFF
        t = t ^ (t >> 14)
        return (t & 0xFFFFFFFF) / 4294967296.0

    return _next


def gaussian_sample(rng: Callable[[], float]) -> float:
    u1 = max(1e-9, rng())
    u2 = rng()
    return math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)


def round_to_tick(price: float, tick_size: float) -> float:
    inv = 1.0 / tick_size
    return max(tick_size, round(price * inv) / inv)


def round_to_lot(qty: float, lot_size: float) -> float:
    inv = 1.0 / lot_size
    return max(0.0, round(qty * inv) / inv)


def generate_deterministic_candles(
    symbol: MarketSymbol,
    count: int = 500,
    tf_sec: int = 900,
    seed_offset: int = 7331,
    end_unix_seconds: int = 1795680000,
) -> list[Candle]:
    cfg = MARKET_SPECS[symbol]
    tf_scale = math.sqrt(tf_sec / 86400.0)
    bar_vol = cfg.daily_volatility * tf_scale
    rng = create_seeded_rng(cfg.seed + tf_sec * 13 + count * 7 + seed_offset)

    raw_closes: list[float] = []
    price = cfg.base_price
    local_vol = bar_vol
    drift = 0.0

    for i in range(count):
        if i % 45 == 0:
            regime_pick = rng()
            if regime_pick < 0.35:
                drift = bar_vol * 0.28
            elif regime_pick < 0.65:
                drift = -bar_vol * 0.24
            else:
                drift = 0.0
        z = gaussian_sample(rng)
        local_vol = min(
            bar_vol * 2.6,
            max(bar_vol * 0.45, 0.86 * local_vol + 0.14 * bar_vol * abs(z)),
        )
        mean_rev = ((cfg.base_price - price) / cfg.base_price) * 0.008
        ret = drift + mean_rev + local_vol * z
        price = max(cfg.tick_size * 20.0, price * (1.0 + ret))
        raw_closes.append(price)

    scale_factor = cfg.base_price / raw_closes[-1]
    candles: list[Candle] = []
    start_time = end_unix_seconds - count * tf_sec

    prev_close = round_to_tick(raw_closes[0] * scale_factor, cfg.tick_size)
    for i in range(count):
        close = round_to_tick(raw_closes[i] * scale_factor, cfg.tick_size)
        open_p = prev_close
        range_span = max(
            cfg.tick_size * 2.0,
            abs(close - open_p) + close * bar_vol * (0.45 + rng() * 0.9),
        )
        high = round_to_tick(
            max(open_p, close) + range_span * (0.2 + rng() * 0.45), cfg.tick_size
        )
        low = round_to_tick(
            max(cfg.tick_size, min(open_p, close) - range_span * (0.2 + rng() * 0.45)),
            cfg.tick_size,
        )
        move_intensity = abs(close - open_p) / max(cfg.tick_size, open_p * bar_vol)
        base_vol_units = (
            cfg.base_depth_usd / max(1.0, close * cfg.contract_multiplier_usd)
        ) * (tf_sec / 300.0)
        volume = round(
            base_vol_units * (0.45 + rng() * 1.15 + move_intensity * 0.85),
            max(0, cfg.qty_decimals),
        )
        candles.append(
            Candle(
                time=start_time + i * tf_sec,
                open=open_p,
                high=max(high, open_p, close),
                low=min(low, open_p, close),
                close=close,
                volume=max(cfg.lot_size, volume),
            )
        )
        prev_close = close

    return candles


# ---------------------------------------------------------------------------
# Deterministic FIFO Price-Time Priority Limit Order Book Engine
# ---------------------------------------------------------------------------


@dataclass
class QueueOrder:
    order_id: str
    side: OrderSide
    price: float
    remaining_qty: float
    timestamp_ns: int
    owner: str = "mm"


@dataclass
class FIFOOrderBook:
    """Institutional L2 Limit Order Book with strict Price-Time (FIFO) priority."""

    symbol: MarketSymbol
    bids: dict[float, deque[QueueOrder]] = field(default_factory=dict)
    asks: dict[float, deque[QueueOrder]] = field(default_factory=dict)
    _seq: int = 1000
    _clock_ns: int = 1_795_680_000_000_000_000
    last_price: float = 0.0

    def __post_init__(self) -> None:
        if self.last_price <= 0:
            self.last_price = MARKET_SPECS[self.symbol].base_price

    @property
    def spec(self) -> MarketSpec:
        return MARKET_SPECS[self.symbol]

    def _next_id(self, prefix: str) -> str:
        self._seq += 1
        return f"{prefix}-{self._seq}"

    def _next_ts(self) -> int:
        self._clock_ns += 1_000
        return self._clock_ns

    def seed_institutional_depth(self, levels: int = BOOK_DEPTH_LEVELS) -> None:
        """Deterministically seeds 15 bid + 15 ask levels with multi-order FIFO queues."""
        self.bids.clear()
        self.asks.clear()
        cfg = self.spec
        rng = create_seeded_rng(cfg.seed + 5511)
        mid = cfg.base_price
        self.last_price = mid
        per_level_usd = cfg.base_depth_usd / (levels * 2.0)

        for lvl in range(1, levels + 1):
            bid_px = round_to_tick(mid - lvl * cfg.tick_size, cfg.tick_size)
            ask_px = round_to_tick(mid + lvl * cfg.tick_size, cfg.tick_size)

            depth_factor = 0.75 + 0.14 * lvl + rng() * 0.55
            bid_total = max(
                cfg.lot_size * 2,
                round_to_lot(
                    (per_level_usd * depth_factor) / (bid_px * cfg.contract_multiplier_usd),
                    cfg.lot_size,
                ),
            )
            ask_total = max(
                cfg.lot_size * 2,
                round_to_lot(
                    (per_level_usd * (0.75 + 0.14 * lvl + rng() * 0.55))
                    / (ask_px * cfg.contract_multiplier_usd),
                    cfg.lot_size,
                ),
            )

            # Split each price level into 2 resting FIFO orders for realistic queue priority
            b1 = round_to_lot(bid_total * 0.55, cfg.lot_size)
            b2 = round_to_lot(max(cfg.lot_size, bid_total - b1), cfg.lot_size)
            self.add_resting_order("buy", bid_px, b1, owner="mm-prime")
            if b2 > 0:
                self.add_resting_order("buy", bid_px, b2, owner="mm-liquidity")

            a1 = round_to_lot(ask_total * 0.55, cfg.lot_size)
            a2 = round_to_lot(max(cfg.lot_size, ask_total - a1), cfg.lot_size)
            self.add_resting_order("sell", ask_px, a1, owner="mm-prime")
            if a2 > 0:
                self.add_resting_order("sell", ask_px, a2, owner="mm-liquidity")

    def add_resting_order(
        self,
        side: OrderSide,
        price: float,
        qty: float,
        order_id: str | None = None,
        owner: str = "client",
    ) -> QueueOrder:
        cfg = self.spec
        px = round_to_tick(price, cfg.tick_size)
        q = round_to_lot(qty, cfg.lot_size)
        if q <= 0:
            raise ValueError("Resting order qty must round to > 0 lots")

        oid = order_id or self._next_id("ORD")
        entry = QueueOrder(
            order_id=oid,
            side=side,
            price=px,
            remaining_qty=q,
            timestamp_ns=self._next_ts(),
            owner=owner,
        )
        book_side = self.bids if side == "buy" else self.asks
        if px not in book_side:
            book_side[px] = deque()
        book_side[px].append(entry)
        return entry

    def _sorted_bid_prices(self) -> list[float]:
        return sorted((p for p, q in self.bids.items() if q), reverse=True)

    def _sorted_ask_prices(self) -> list[float]:
        return sorted(p for p, q in self.asks.items() if q)

    def best_bid(self) -> float:
        prices = self._sorted_bid_prices()
        return prices[0] if prices else round_to_tick(self.last_price - self.spec.tick_size, self.spec.tick_size)

    def best_ask(self) -> float:
        prices = self._sorted_ask_prices()
        return prices[0] if prices else round_to_tick(self.last_price + self.spec.tick_size, self.spec.tick_size)

    def snapshot(self, depth: int = BOOK_DEPTH_LEVELS) -> OrderBookSnapshot:
        cfg = self.spec
        bid_prices = self._sorted_bid_prices()[:depth]
        ask_prices = self._sorted_ask_prices()[:depth]

        bid_levels: list[BookLevelSnapshot] = []
        cum_bid = 0.0
        bid_depth_usd = 0.0
        weighted_bid = 0.0
        for idx, px in enumerate(bid_prices):
            queue = self.bids[px]
            lvl_qty = round_to_lot(sum(o.remaining_qty for o in queue), cfg.lot_size)
            cum_bid = round_to_lot(cum_bid + lvl_qty, cfg.lot_size)
            notional = lvl_qty * px * cfg.contract_multiplier_usd
            bid_depth_usd += notional
            weighted_bid += notional / (1.0 + idx * 0.35)
            bid_levels.append(
                BookLevelSnapshot(
                    price=px,
                    qty=lvl_qty,
                    cumulative_qty=cum_bid,
                    order_count=len(queue),
                )
            )

        ask_levels: list[BookLevelSnapshot] = []
        cum_ask = 0.0
        ask_depth_usd = 0.0
        weighted_ask = 0.0
        for idx, px in enumerate(ask_prices):
            queue = self.asks[px]
            lvl_qty = round_to_lot(sum(o.remaining_qty for o in queue), cfg.lot_size)
            cum_ask = round_to_lot(cum_ask + lvl_qty, cfg.lot_size)
            notional = lvl_qty * px * cfg.contract_multiplier_usd
            ask_depth_usd += notional
            weighted_ask += notional / (1.0 + idx * 0.35)
            ask_levels.append(
                BookLevelSnapshot(
                    price=px,
                    qty=lvl_qty,
                    cumulative_qty=cum_ask,
                    order_count=len(queue),
                )
            )

        bb = bid_levels[0].price if bid_levels else self.best_bid()
        ba = ask_levels[0].price if ask_levels else self.best_ask()
        mid = (bb + ba) / 2.0
        spread_abs = max(0.0, ba - bb)
        spread_bps = (spread_abs / mid) * 10_000.0 if mid > 0 else 0.0
        w_tot = weighted_bid + weighted_ask
        ofi_pct = ((weighted_bid - weighted_ask) / w_tot) * 100.0 if w_tot > 1e-12 else 0.0

        return OrderBookSnapshot(
            symbol=self.symbol,
            best_bid=bb,
            best_ask=ba,
            mid_price=round(mid, cfg.price_decimals + 1),
            spread_abs=round(spread_abs, cfg.price_decimals + 1),
            spread_bps=round(spread_bps, 3),
            ofi_pct=round(ofi_pct, 2),
            bid_depth_usd=round(bid_depth_usd, 2),
            ask_depth_usd=round(ask_depth_usd, 2),
            bids=bid_levels,
            asks=ask_levels,
        )

    def match_order(self, req: OrderMatchRequest) -> OrderMatchResponse:
        cfg = self.spec
        eps = cfg.lot_size * 0.001
        order_id = req.client_order_id or self._next_id("ORD")
        requested_qty = round_to_lot(req.qty, cfg.lot_size)
        if requested_qty <= eps:
            requested_qty = req.qty

        limit_px = round_to_tick(req.price, cfg.tick_size) if req.price is not None else None
        pre_bb = self.best_bid()
        pre_ba = self.best_ask()
        pre_mid = (pre_bb + pre_ba) / 2.0
        ref_price = pre_ba if req.side == "buy" else pre_bb

        opposite_book = self.asks if req.side == "buy" else self.bids
        sorted_opp_prices = (
            self._sorted_ask_prices() if req.side == "buy" else self._sorted_bid_prices()
        )

        remaining = requested_qty
        fills: list[FillItem] = []
        total_notional = 0.0
        total_filled = 0.0
        total_fee = 0.0

        for px in sorted_opp_prices:
            if remaining <= eps:
                break
            if req.order_type == "limit" and limit_px is not None:
                if req.side == "buy" and px > limit_px + 1e-12:
                    break
                if req.side == "sell" and px < limit_px - 1e-12:
                    break

            queue = opposite_book.get(px)
            if not queue:
                continue

            while queue and remaining > eps:
                maker = queue[0]
                fill_qty = min(remaining, maker.remaining_qty)
                if fill_qty <= eps:
                    queue.popleft()
                    continue

                notional = fill_qty * px * cfg.contract_multiplier_usd
                fee = notional * TAKER_FEE_RATE
                fills.append(
                    FillItem(
                        fill_id=self._next_id("FILL"),
                        maker_order_id=maker.order_id,
                        price=px,
                        qty=round(fill_qty, max(4, cfg.qty_decimals + 2)),
                        notional_usd=round(notional, 4),
                        fee_usd=round(fee, 4),
                        liquidity="taker",
                        timestamp_ns=self._next_ts(),
                    )
                )
                total_filled += fill_qty
                total_notional += fill_qty * px
                total_fee += fee
                remaining = max(0.0, remaining - fill_qty)
                maker.remaining_qty = max(0.0, maker.remaining_qty - fill_qty)
                self.last_price = px

                if maker.remaining_qty <= eps:
                    queue.popleft()

            if not queue:
                opposite_book.pop(px, None)

        # Rest unfilled remainder for limit orders
        rested = False
        if remaining > eps and req.order_type == "limit" and limit_px is not None:
            self.add_resting_order(
                side=req.side,
                price=limit_px,
                qty=remaining,
                order_id=order_id,
                owner="client",
            )
            rested = True

        if total_filled > eps:
            vwap_price = total_notional / total_filled
            signed_mid_slip_bps = ((vwap_price - pre_mid) / pre_mid) * 10_000.0 if pre_mid > 0 else 0.0
            if ref_price > 0:
                if req.side == "buy":
                    slippage_bps = max(0.0, ((vwap_price - ref_price) / ref_price) * 10_000.0)
                else:
                    slippage_bps = max(0.0, ((ref_price - vwap_price) / ref_price) * 10_000.0)
            else:
                slippage_bps = 0.0
        else:
            vwap_price = limit_px if limit_px is not None else ref_price
            slippage_bps = 0.0
            signed_mid_slip_bps = 0.0

        if remaining <= eps:
            status = "filled"
        elif total_filled > eps and rested:
            status = "partial-resting"
        elif total_filled > eps and not rested:
            status = "partial-unfilled"
        else:
            status = "resting"

        return OrderMatchResponse(
            order_id=order_id,
            symbol=self.symbol,
            side=req.side,
            order_type=req.order_type,
            status=status,
            requested_qty=round(requested_qty, max(4, cfg.qty_decimals + 2)),
            filled_qty=round(total_filled, max(4, cfg.qty_decimals + 2)),
            remaining_qty=round(max(0.0, remaining), max(4, cfg.qty_decimals + 2)),
            vwap_price=round(vwap_price, 8),
            reference_price=round(ref_price, cfg.price_decimals + 2),
            slippage_bps=round(slippage_bps, 6),
            signed_mid_slippage_bps=round(signed_mid_slip_bps, 6),
            total_fee_usd=round(total_fee, 4),
            fills=fills,
            book_snapshot=self.snapshot(),
        )


# ---------------------------------------------------------------------------
# Technical Indicators, 500-Bar Strategy Backtester & 2D Grid-Search Optimizer
# ---------------------------------------------------------------------------


def calculate_ema(values: list[float], period: int) -> list[float | None]:
    n = len(values)
    out: list[float | None] = [None] * n
    if period <= 0 or n < period:
        return out
    ema = sum(values[:period]) / period
    out[period - 1] = ema
    k = 2.0 / (period + 1.0)
    for i in range(period, n):
        ema = (values[i] - ema) * k + ema
        out[i] = ema
    return out


def calculate_bollinger_bands(
    values: list[float], period: int = 20, std_mult: float = 2.0
) -> tuple[list[float | None], list[float | None], list[float | None]]:
    n = len(values)
    upper: list[float | None] = [None] * n
    middle: list[float | None] = [None] * n
    lower: list[float | None] = [None] * n
    if period <= 1 or n < period:
        return upper, middle, lower

    window_sum = sum(values[:period])
    window_sq_sum = sum(v * v for v in values[:period])
    for i in range(period - 1, n):
        if i > period - 1:
            outgoing = values[i - period]
            incoming = values[i]
            window_sum += incoming - outgoing
            window_sq_sum += incoming * incoming - outgoing * outgoing
        mean = window_sum / period
        variance = max(0.0, (window_sq_sum / period) - (mean * mean))
        std = math.sqrt(variance)
        middle[i] = mean
        upper[i] = mean + std_mult * std
        lower[i] = mean - std_mult * std
    return upper, middle, lower


def calculate_session_vwap(candles: list[Candle]) -> list[float]:
    out: list[float] = []
    cum_pv = 0.0
    cum_vol = 0.0
    for c in candles:
        typical = (c.high + c.low + c.close) / 3.0
        vol = max(0.0, c.volume)
        cum_pv += typical * vol
        cum_vol += vol
        out.append(cum_pv / cum_vol if cum_vol > 0 else typical)
    return out


def calculate_rsi(values: list[float], period: int = 14) -> list[float | None]:
    n = len(values)
    out: list[float | None] = [None] * n
    if period <= 0 or n <= period:
        return out

    gain_sum = 0.0
    loss_sum = 0.0
    for i in range(1, period + 1):
        delta = values[i] - values[i - 1]
        if delta >= 0:
            gain_sum += delta
        else:
            loss_sum += -delta

    avg_gain = gain_sum / period
    avg_loss = loss_sum / period

    def _rsi(ag: float, al: float) -> float:
        if ag == 0 and al == 0:
            return 50.0
        if al == 0:
            return 100.0
        if ag == 0:
            return 0.0
        rs = ag / al
        return 100.0 - 100.0 / (1.0 + rs)

    out[period] = _rsi(avg_gain, avg_loss)
    for i in range(period + 1, n):
        delta = values[i] - values[i - 1]
        gain = delta if delta > 0 else 0.0
        loss = -delta if delta < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
        out[i] = _rsi(avg_gain, avg_loss)
    return out


def compute_risk_and_var(
    bar_returns: list[float],
    total_return_pct: float,
    max_drawdown_pct: float,
    periods_per_year: int = 252,
) -> dict[str, float]:
    n = len(bar_returns)
    if n < 2:
        return {
            "sharpe_ratio": 0.0,
            "sortino_ratio": 0.0,
            "calmar_ratio": 0.0,
            "parametric_var_95_pct": 0.0,
            "parametric_var_99_pct": 0.0,
            "historical_var_95_pct": 0.0,
            "historical_var_99_pct": 0.0,
        }

    mean = sum(bar_returns) / n
    var_sum = sum((r - mean) ** 2 for r in bar_returns)
    downside_sq_sum = sum(r * r for r in bar_returns if r < 0)

    std_dev = math.sqrt(var_sum / (n - 1))
    downside_dev = math.sqrt(downside_sq_sum / n)
    ann_factor = math.sqrt(periods_per_year)

    sharpe = (mean / std_dev) * ann_factor if std_dev > 1e-12 else 0.0
    sortino = (
        (mean / downside_dev) * ann_factor
        if downside_dev > 1e-12
        else (sharpe * 1.35 if mean > 0 else 0.0)
    )
    calmar = (
        total_return_pct / max_drawdown_pct
        if max_drawdown_pct > 0.05
        else (5.0 if total_return_pct > 0 else 0.0)
    )

    z95 = 1.6448536
    z99 = 2.3263479
    p_var95 = max(0.0, -(mean - z95 * std_dev) * 100.0)
    p_var99 = max(0.0, -(mean - z99 * std_dev) * 100.0)

    sorted_ret = sorted(bar_returns)
    idx95 = max(0, min(n - 1, int(math.floor(0.05 * n))))
    idx99 = max(0, min(n - 1, int(math.floor(0.01 * n))))
    h_var95 = max(0.0, -sorted_ret[idx95] * 100.0)
    h_var99 = max(0.0, -sorted_ret[idx99] * 100.0)

    return {
        "sharpe_ratio": round(sharpe, 2),
        "sortino_ratio": round(sortino, 2),
        "calmar_ratio": round(calmar, 2),
        "parametric_var_95_pct": round(p_var95, 3),
        "parametric_var_99_pct": round(p_var99, 3),
        "historical_var_95_pct": round(h_var95, 3),
        "historical_var_99_pct": round(h_var99, 3),
    }


def run_backtest_engine(
    req: BacktestRequest, candles: list[Candle] | None = None
) -> BacktestResponse:
    t0 = time.perf_counter()
    series = (
        candles
        if candles is not None and len(candles) >= 30
        else generate_deterministic_candles(req.symbol, count=req.bar_count)
    )
    n = len(series)
    closes = [c.close for c in series]

    fast = max(2, min(50, req.fast_period))
    slow = max(fast + 1, min(120, req.slow_period))
    leverage = max(1.0, min(10.0, req.leverage))
    sl_ratio = max(0.002, req.stop_loss_pct / 100.0)
    tp_ratio = max(0.003, req.take_profit_pct / 100.0)
    fee_rate = max(0.0, req.fee_bps) / 10_000.0
    slip_rate = max(0.0, req.slippage_bps) / 10_000.0

    ema_fast = calculate_ema(closes, fast) if req.strategy == "ema-crossover" else []
    ema_slow = calculate_ema(closes, slow) if req.strategy == "ema-crossover" else []
    bb_upper, bb_mid, bb_lower = (
        calculate_bollinger_bands(closes, max(10, slow), req.bb_std_dev)
        if req.strategy in ("bb-reversion", "grid-mm")
        else ([], [], [])
    )
    vwap = (
        calculate_session_vwap(series)
        if req.strategy in ("vwap-scalper", "grid-mm")
        else []
    )
    rsi = (
        calculate_rsi(closes, max(6, min(21, fast + 5)))
        if req.strategy == "vwap-scalper"
        else []
    )

    cash = req.initial_capital
    open_pos: dict[str, float | int | str] | None = None
    trades: list[BacktestTradeItem] = []
    equity_curve: list[float] = [0.0] * n
    bh_curve: list[float] = [0.0] * n
    bar_returns: list[float] = []

    bh_units = req.initial_capital / max(1e-9, series[0].close)
    last_grid_anchor = series[0].close
    grid_step_pct = max(0.004, sl_ratio * 0.55)
    warmup = max(slow, 20)

    def _close_pos(
        pos: dict[str, float | int | str],
        exit_bar: int,
        raw_px: float,
        reason: str,
    ) -> None:
        nonlocal cash
        side = str(pos["side"])
        exit_px = raw_px * (1.0 - slip_rate) if side == "long" else raw_px * (1.0 + slip_rate)
        direction = 1.0 if side == "long" else -1.0
        qty = float(pos["qty"])
        entry_px = float(pos["entry_price"])
        notional = float(pos["notional"])
        entry_fee = float(pos["entry_fee"])

        gross_pnl = (exit_px - entry_px) * qty * direction
        exit_fee = abs(exit_px * qty) * fee_rate
        total_fee = entry_fee + exit_fee
        net_pnl = gross_pnl - total_fee
        cash = max(0.0, cash + gross_pnl - exit_fee)

        trades.append(
            BacktestTradeItem(
                id=len(trades) + 1,
                side="long" if side == "long" else "short",
                entry_bar=int(pos["entry_bar"]),
                exit_bar=exit_bar,
                entry_price=round(entry_px, 4),
                exit_price=round(exit_px, 4),
                net_pnl=round(net_pnl, 2),
                return_pct=round((net_pnl / (notional / leverage)) * 100.0, 2)
                if notional > 0
                else 0.0,
                exit_reason=reason,  # type: ignore[arg-type]
            )
        )

    def _open_pos(side: str, bar_idx: int, raw_px: float) -> None:
        nonlocal cash, open_pos
        if cash <= req.initial_capital * 0.02:
            return
        entry_px = raw_px * (1.0 + slip_rate) if side == "long" else raw_px * (1.0 - slip_rate)
        alloc = cash * 0.92
        notional = alloc * leverage
        qty = notional / max(1e-9, entry_px)
        entry_fee = notional * fee_rate
        cash = max(0.0, cash - entry_fee)
        open_pos = {
            "side": side,
            "entry_bar": bar_idx,
            "entry_price": entry_px,
            "qty": qty,
            "notional": notional,
            "entry_fee": entry_fee,
        }

    for i, c in enumerate(series):
        bh_curve[i] = round(bh_units * c.close, 2)

        # 1. Intrabar SL/TP check
        if open_pos is not None:
            ep = float(open_pos["entry_price"])
            if open_pos["side"] == "long":
                stop_px = ep * (1.0 - sl_ratio)
                tp_px = ep * (1.0 + tp_ratio)
                if c.low <= stop_px:
                    _close_pos(open_pos, i, stop_px, "stop-loss")
                    open_pos = None
                elif c.high >= tp_px:
                    _close_pos(open_pos, i, tp_px, "take-profit")
                    open_pos = None
            else:
                stop_px = ep * (1.0 + sl_ratio)
                tp_px = ep * (1.0 - tp_ratio)
                if c.high >= stop_px:
                    _close_pos(open_pos, i, stop_px, "stop-loss")
                    open_pos = None
                elif c.low <= tp_px:
                    _close_pos(open_pos, i, tp_px, "take-profit")
                    open_pos = None

        # 2. Strategy signals
        if warmup <= i < n - 1:
            signal: str | None = None
            if req.strategy == "ema-crossover":
                fn, sn = ema_fast[i], ema_slow[i]
                fp, sp = ema_fast[i - 1], ema_slow[i - 1]
                if fn is not None and sn is not None and fp is not None and sp is not None:
                    if fp <= sp and fn > sn:
                        signal = "long"
                    elif fp >= sp and fn < sn:
                        signal = "short"
            elif req.strategy == "bb-reversion":
                up, lo, mid = bb_upper[i], bb_lower[i], bb_mid[i]
                if up is not None and lo is not None and mid is not None:
                    if c.close < lo:
                        signal = "long"
                    elif c.close > up:
                        signal = "short"
                    elif open_pos is not None:
                        if (open_pos["side"] == "long" and c.close >= mid) or (
                            open_pos["side"] == "short" and c.close <= mid
                        ):
                            signal = "flat"
            elif req.strategy == "vwap-scalper":
                v_now, r_now = vwap[i], rsi[i]
                if v_now > 0 and r_now is not None:
                    dev = (c.close - v_now) / v_now
                    if dev < -0.004 and r_now < 42.0:
                        signal = "long"
                    elif dev > 0.004 and r_now > 58.0:
                        signal = "short"
                    elif open_pos is not None:
                        if (open_pos["side"] == "long" and dev > 0.0025) or (
                            open_pos["side"] == "short" and dev < -0.0025
                        ):
                            signal = "flat"
            elif req.strategy == "grid-mm":
                mid_eq = bb_mid[i] if bb_mid[i] is not None else vwap[i]
                if i == warmup:
                    last_grid_anchor = mid_eq
                pct_from_anchor = (c.close - last_grid_anchor) / max(1e-9, last_grid_anchor)
                if pct_from_anchor <= -grid_step_pct:
                    signal = "long"
                    last_grid_anchor = c.close
                elif pct_from_anchor >= grid_step_pct:
                    signal = "short"
                    last_grid_anchor = c.close

            if signal == "flat" and open_pos is not None:
                _close_pos(open_pos, i, c.close, "signal")
                open_pos = None
            elif signal in ("long", "short"):
                if open_pos is None:
                    _open_pos(signal, i, c.close)
                elif open_pos["side"] != signal:
                    _close_pos(open_pos, i, c.close, "signal")
                    open_pos = None
                    _open_pos(signal, i, c.close)

        # 3. Close at end-of-test
        if i == n - 1 and open_pos is not None:
            _close_pos(open_pos, i, c.close, "end-of-test")
            open_pos = None

        mtm = cash
        if open_pos is not None:
            direction = 1.0 if open_pos["side"] == "long" else -1.0
            mtm += (c.close - float(open_pos["entry_price"])) * float(open_pos["qty"]) * direction
        equity_curve[i] = round(max(0.0, mtm), 2)

        if i > 0 and equity_curve[i - 1] > 0:
            bar_returns.append((equity_curve[i] - equity_curve[i - 1]) / equity_curve[i - 1])

    # Underwater drawdown series
    underwater: list[float] = [0.0] * n
    peak = equity_curve[0] or req.initial_capital
    max_dd_pct = 0.0
    for i, eq in enumerate(equity_curve):
        if eq >= peak:
            peak = eq
            underwater[i] = 0.0
        else:
            dd = ((eq - peak) / peak) * 100.0 if peak > 0 else 0.0
            underwater[i] = round(dd, 3)
            max_dd_pct = max(max_dd_pct, abs(dd))

    final_equity = equity_curve[-1]
    total_return_pct = ((final_equity - req.initial_capital) / req.initial_capital) * 100.0
    bh_return_pct = ((bh_curve[-1] - req.initial_capital) / req.initial_capital) * 100.0
    alpha_pct = total_return_pct - bh_return_pct

    risk = compute_risk_and_var(bar_returns, total_return_pct, max_dd_pct)
    winners = [t for t in trades if t.net_pnl > 0]
    losers = [t for t in trades if t.net_pnl <= 0]
    gross_win = sum(t.net_pnl for t in winners)
    gross_loss_abs = abs(sum(t.net_pnl for t in losers))
    win_rate_pct = (len(winners) / len(trades)) * 100.0 if trades else 0.0
    profit_factor = (
        gross_win / gross_loss_abs
        if gross_loss_abs > 1e-9
        else (9.99 if gross_win > 0 else 0.0)
    )

    elapsed_ms = max(0.05, (time.perf_counter() - t0) * 1000.0)

    return BacktestResponse(
        symbol=req.symbol,
        strategy=req.strategy,
        candles_count=n,
        execution_time_ms=round(elapsed_ms, 2),
        initial_capital=req.initial_capital,
        final_equity=round(final_equity, 2),
        total_return_pct=round(total_return_pct, 3),
        buy_and_hold_return_pct=round(bh_return_pct, 3),
        alpha_pct=round(alpha_pct, 3),
        sharpe_ratio=risk["sharpe_ratio"],
        sortino_ratio=risk["sortino_ratio"],
        calmar_ratio=risk["calmar_ratio"],
        max_drawdown_pct=round(max_dd_pct, 3),
        win_rate_pct=round(win_rate_pct, 2),
        profit_factor=round(min(99.99, profit_factor), 2),
        total_trades=len(trades),
        parametric_var_95_pct=risk["parametric_var_95_pct"],
        parametric_var_99_pct=risk["parametric_var_99_pct"],
        historical_var_95_pct=risk["historical_var_95_pct"],
        historical_var_99_pct=risk["historical_var_99_pct"],
        equity_curve=equity_curve,
        buy_and_hold_curve=bh_curve,
        underwater_drawdown=underwater,
        trades=trades,
    )


def run_grid_search_engine(req: GridSearchRequest) -> GridSearchResponse:
    t0 = time.perf_counter()
    resolved_mode: GridSearchMode = (
        req.mode
        if req.mode is not None
        else ("bb-sweep" if req.strategy == "bb-reversion" else "ema-sweep")
    )
    candles = generate_deterministic_candles(req.symbol, count=req.bar_count)

    row_values: list[float] = (
        [float(v) for v in BB_STDDEV_GRID]
        if resolved_mode == "bb-sweep"
        else [float(v) for v in EMA_FAST_GRID]
    )
    col_values: list[float] = (
        [float(v) for v in BB_LOOKBACK_GRID]
        if resolved_mode == "bb-sweep"
        else [float(v) for v in EMA_SLOW_GRID]
    )

    row_label = "BB StdDev (sigma)" if resolved_mode == "bb-sweep" else "Fast EMA Period"
    col_label = "BB Lookback Bars" if resolved_mode == "bb-sweep" else "Slow EMA Period"
    sweep_strategy = (
        "bb-reversion"
        if resolved_mode == "bb-sweep"
        else ("ema-crossover" if req.strategy == "bb-reversion" else req.strategy)
    )

    cells: list[list[GridSearchCellItem]] = []
    optimal: GridSearchCellItem | None = None
    min_sharpe = float("inf")
    max_sharpe = float("-inf")

    for r_idx, r_val in enumerate(row_values):
        row_items: list[GridSearchCellItem] = []
        for c_idx, c_val in enumerate(col_values):
            fast_p = 9 if resolved_mode == "bb-sweep" else int(r_val)
            slow_p = int(c_val)
            bb_std = float(r_val) if resolved_mode == "bb-sweep" else 2.0

            bt_req = BacktestRequest(
                symbol=req.symbol,
                strategy=sweep_strategy,
                fast_period=min(fast_p, slow_p - 1),
                slow_period=slow_p,
                bb_std_dev=bb_std,
                stop_loss_pct=req.stop_loss_pct,
                take_profit_pct=req.take_profit_pct,
                leverage=req.leverage,
                initial_capital=req.initial_capital,
                fee_bps=req.fee_bps,
                slippage_bps=req.slippage_bps,
                bar_count=len(candles),
            )
            bt = run_backtest_engine(bt_req, candles=candles)

            cell = GridSearchCellItem(
                row_index=r_idx,
                col_index=c_idx,
                row_value=r_val,
                col_value=c_val,
                fast_period=bt_req.fast_period,
                slow_period=bt_req.slow_period,
                bb_std_dev=bt_req.bb_std_dev,
                sharpe_ratio=bt.sharpe_ratio,
                sortino_ratio=bt.sortino_ratio,
                max_drawdown_pct=round(bt.max_drawdown_pct, 2),
                total_return_pct=round(bt.total_return_pct, 2),
                win_rate_pct=round(bt.win_rate_pct, 1),
                total_trades=bt.total_trades,
                is_optimal=False,
            )
            min_sharpe = min(min_sharpe, cell.sharpe_ratio)
            max_sharpe = max(max_sharpe, cell.sharpe_ratio)

            if (
                optimal is None
                or cell.sharpe_ratio > optimal.sharpe_ratio
                or (
                    cell.sharpe_ratio == optimal.sharpe_ratio
                    and cell.max_drawdown_pct < optimal.max_drawdown_pct
                )
                or (
                    cell.sharpe_ratio == optimal.sharpe_ratio
                    and cell.max_drawdown_pct == optimal.max_drawdown_pct
                    and cell.total_return_pct > optimal.total_return_pct
                )
            ):
                optimal = cell

            row_items.append(cell)
        cells.append(row_items)

    assert optimal is not None
    optimal_marked = optimal.model_copy(update={"is_optimal": True})
    cells[optimal_marked.row_index][optimal_marked.col_index] = optimal_marked

    elapsed_ms = max(0.1, (time.perf_counter() - t0) * 1000.0)
    return GridSearchResponse(
        symbol=req.symbol,
        strategy=sweep_strategy,
        mode=resolved_mode,
        row_axis_label=row_label,
        col_axis_label=col_label,
        row_values=row_values,
        col_values=col_values,
        cells=cells,
        optimal_cell=optimal_marked,
        min_sharpe=min_sharpe,
        max_sharpe=max_sharpe,
        candles_count=len(candles),
        execution_time_ms=round(elapsed_ms, 2),
    )


class QuantEngineState:
    """In-memory multi-market matching engine registry with clean reset hooks."""

    def __init__(self) -> None:
        self.books: dict[MarketSymbol, FIFOOrderBook] = {}
        self.reset_all_books()

    def reset_all_books(self) -> None:
        self.books.clear()
        for sym in MARKET_SPECS:
            book = FIFOOrderBook(symbol=sym)
            book.seed_institutional_depth()
            self.books[sym] = book

    def get_book(self, symbol: MarketSymbol) -> FIFOOrderBook:
        return self.books[symbol]

    def list_markets(self) -> list[MarketSummary]:
        summaries: list[MarketSummary] = []
        for sym, spec in MARKET_SPECS.items():
            snap = self.books[sym].snapshot()
            summaries.append(
                MarketSummary(
                    symbol=sym,
                    name=spec.name,
                    exchange=spec.exchange,
                    asset_class=spec.asset_class,
                    base_price=spec.base_price,
                    last_price=self.books[sym].last_price,
                    tick_size=spec.tick_size,
                    lot_size=spec.lot_size,
                    quote_currency=spec.quote_currency,
                    contract_multiplier_usd=spec.contract_multiplier_usd,
                    max_leverage=spec.max_leverage,
                    best_bid=snap.best_bid,
                    best_ask=snap.best_ask,
                    mid_price=snap.mid_price,
                    spread_bps=snap.spread_bps,
                    ofi_pct=snap.ofi_pct,
                )
            )
        return summaries
