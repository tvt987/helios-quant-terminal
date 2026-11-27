from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient

from helios_api.main import app, engine_state
from helios_api.options_sor_engine import calculate_black_scholes, normal_cdf
from helios_api.quant_engine import FIFOOrderBook, compute_risk_and_var


@pytest.fixture(autouse=True)
def reset_engine_books() -> None:
    """Guarantee deterministic, isolated book state for every test."""
    engine_state.reset_all_books()


client = TestClient(app)


# ---------------------------------------------------------------------------
# 1. System Health & Multi-Asset Markets Registry
# ---------------------------------------------------------------------------


def test_health_endpoint_returns_ok_and_all_six_markets() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "helios-quant-api"
    assert body["version"] == "3.0.0"
    assert body["markets_loaded"] == 6


def test_markets_endpoint_lists_all_six_institutional_instruments() -> None:
    resp = client.get("/api/v1/markets")
    assert resp.status_code == 200
    body = resp.json()
    assert body["count"] == 6
    symbols = {m["symbol"] for m in body["markets"]}
    assert symbols == {
        "BTC/USDT",
        "ETH/USDT",
        "SOL/USDT",
        "VN30F1M",
        "XAU/USD",
        "NVDA/USD",
    }
    for m in body["markets"]:
        assert m["best_bid"] > 0
        assert m["best_ask"] > m["best_bid"]
        assert m["spread_bps"] > 0
        assert -100.0 <= m["ofi_pct"] <= 100.0


def test_orderbook_snapshot_endpoint_returns_15_sorted_levels() -> None:
    resp = client.get("/api/v1/orderbook", params={"symbol": "VN30F1M"})
    assert resp.status_code == 200
    snap = resp.json()
    assert snap["symbol"] == "VN30F1M"
    assert len(snap["bids"]) == 15
    assert len(snap["asks"]) == 15
    # Strict price sorting: bids descending, asks ascending
    bid_prices = [lvl["price"] for lvl in snap["bids"]]
    ask_prices = [lvl["price"] for lvl in snap["asks"]]
    assert bid_prices == sorted(bid_prices, reverse=True)
    assert ask_prices == sorted(ask_prices)
    assert bid_prices[0] < ask_prices[0]


# ---------------------------------------------------------------------------
# 2. FIFO Price-Time Priority, Partial Fills & Market Sweep Slippage
# ---------------------------------------------------------------------------


def test_strict_fifo_time_priority_on_identical_ask_price() -> None:
    """Earlier resting order MUST fill completely before newer order at the same price."""
    book = engine_state.get_book("BTC/USDT")
    book.bids.clear()
    book.asks.clear()
    book.add_resting_order("sell", 95000.0, 2.0, order_id="ASK-FIRST")
    book.add_resting_order("sell", 95000.0, 3.0, order_id="ASK-SECOND")

    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": "BTC/USDT",
            "side": "buy",
            "order_type": "limit",
            "qty": 2.5,
            "price": 95000.0,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "filled"
    assert data["filled_qty"] == pytest.approx(2.5)
    assert data["remaining_qty"] == pytest.approx(0.0)
    assert len(data["fills"]) == 2
    assert data["fills"][0]["maker_order_id"] == "ASK-FIRST"
    assert data["fills"][0]["qty"] == pytest.approx(2.0)
    assert data["fills"][1]["maker_order_id"] == "ASK-SECOND"
    assert data["fills"][1]["qty"] == pytest.approx(0.5)
    # Remaining resting volume at 95000.0 must be 2.5 belonging strictly to ASK-SECOND
    assert len(book.asks[95000.0]) == 1
    assert book.asks[95000.0][0].order_id == "ASK-SECOND"
    assert book.asks[95000.0][0].remaining_qty == pytest.approx(2.5)


def test_strict_fifo_time_priority_on_identical_bid_price() -> None:
    """Earlier resting bid fills before newer bid at the exact same price level."""
    book = engine_state.get_book("ETH/USDT")
    book.bids.clear()
    book.asks.clear()
    book.add_resting_order("buy", 3400.0, 4.0, order_id="BID-ALPHA")
    book.add_resting_order("buy", 3400.0, 6.0, order_id="BID-BETA")

    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": "ETH/USDT",
            "side": "sell",
            "order_type": "market",
            "qty": 5.0,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "filled"
    assert [f["maker_order_id"] for f in data["fills"]] == ["BID-ALPHA", "BID-BETA"]
    assert data["fills"][0]["qty"] == pytest.approx(4.0)
    assert data["fills"][1]["qty"] == pytest.approx(1.0)
    assert book.bids[3400.0][0].order_id == "BID-BETA"
    assert book.bids[3400.0][0].remaining_qty == pytest.approx(5.0)


def test_price_priority_fills_cheapest_ask_first() -> None:
    book = engine_state.get_book("SOL/USDT")
    book.bids.clear()
    book.asks.clear()
    # Insert worse price BEFORE better price to ensure price priority dominates arrival time
    book.add_resting_order("sell", 221.0, 10.0, order_id="ASK-EXPENSIVE")
    book.add_resting_order("sell", 219.0, 5.0, order_id="ASK-CHEAP")

    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": "SOL/USDT",
            "side": "buy",
            "order_type": "limit",
            "qty": 7.0,
            "price": 221.0,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["fills"][0]["maker_order_id"] == "ASK-CHEAP"
    assert data["fills"][0]["price"] == pytest.approx(219.0)
    assert data["fills"][1]["maker_order_id"] == "ASK-EXPENSIVE"
    assert data["fills"][1]["price"] == pytest.approx(221.0)
    expected_vwap = (5.0 * 219.0 + 2.0 * 221.0) / 7.0
    assert data["vwap_price"] == pytest.approx(expected_vwap, rel=1e-4)


def test_partial_fill_limit_order_rests_remainder_on_book() -> None:
    book = engine_state.get_book("XAU/USD")
    book.bids.clear()
    book.asks.clear()
    book.add_resting_order("sell", 2685.0, 3.0, order_id="ASK-L1")
    book.add_resting_order("sell", 2687.0, 10.0, order_id="ASK-L2")

    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": "XAU/USD",
            "side": "buy",
            "order_type": "limit",
            "qty": 8.0,
            "price": 2685.5,
            "client_order_id": "CLIENT-PARTIAL-1",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "partial-resting"
    assert data["filled_qty"] == pytest.approx(3.0)
    assert data["remaining_qty"] == pytest.approx(5.0)
    assert data["vwap_price"] == pytest.approx(2685.0)
    # Leftover 5.0 must now rest as best bid at 2685.5
    assert data["book_snapshot"]["best_bid"] == pytest.approx(2685.5)
    assert book.bids[2685.5][0].order_id == "CLIENT-PARTIAL-1"
    assert book.bids[2685.5][0].remaining_qty == pytest.approx(5.0)


def test_passive_non_marketable_limit_rests_without_fills() -> None:
    snap_before = client.get("/api/v1/orderbook", params={"symbol": "NVDA/USD"}).json()
    passive_bid = round(snap_before["best_bid"] - 0.50, 2)

    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": "NVDA/USD",
            "side": "buy",
            "order_type": "limit",
            "qty": 25.0,
            "price": passive_bid,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "resting"
    assert data["filled_qty"] == 0.0
    assert data["remaining_qty"] == pytest.approx(25.0)
    assert data["fills"] == []
    assert data["slippage_bps"] == 0.0


def test_market_buy_sweep_across_multiple_levels_calculates_exact_vwap_and_slippage() -> None:
    book = engine_state.get_book("BTC/USDT")
    book.bids.clear()
    book.asks.clear()
    book.add_resting_order("sell", 95000.0, 1.0, order_id="A1")
    book.add_resting_order("sell", 95050.0, 1.0, order_id="A2")
    book.add_resting_order("sell", 95100.0, 2.0, order_id="A3")

    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": "BTC/USDT",
            "side": "buy",
            "order_type": "market",
            "qty": 4.0,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    expected_vwap = (95000.0 * 1.0 + 95050.0 * 1.0 + 95100.0 * 2.0) / 4.0
    expected_slip_bps = ((expected_vwap - 95000.0) / 95000.0) * 10_000.0

    assert data["status"] == "filled"
    assert data["filled_qty"] == pytest.approx(4.0)
    assert data["vwap_price"] == pytest.approx(expected_vwap, rel=1e-5)
    assert data["slippage_bps"] == pytest.approx(expected_slip_bps, rel=1e-3)
    assert data["slippage_bps"] > 0
    assert data["total_fee_usd"] > 0


def test_market_sell_sweep_computes_positive_adverse_slippage_bps() -> None:
    book = engine_state.get_book("VN30F1M")
    book.bids.clear()
    book.asks.clear()
    book.add_resting_order("buy", 1342.0, 10.0, order_id="B1")
    book.add_resting_order("buy", 1340.0, 10.0, order_id="B2")

    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": "VN30F1M",
            "side": "sell",
            "order_type": "market",
            "qty": 20.0,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["vwap_price"] == pytest.approx(1341.0, rel=1e-5)
    expected_slip = ((1342.0 - 1341.0) / 1342.0) * 10_000.0
    assert data["slippage_bps"] == pytest.approx(expected_slip, rel=1e-3)


def test_orderbook_reset_endpoint_restores_depth() -> None:
    # Deplete top level via market sweep then reset
    client.post(
        "/api/v1/orderbook/match",
        json={"symbol": "BTC/USDT", "side": "buy", "order_type": "market", "qty": 10.0},
    )
    reset_resp = client.post("/api/v1/orderbook/reset")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["count"] == 6
    snap = client.get("/api/v1/orderbook", params={"symbol": "BTC/USDT"}).json()
    assert len(snap["asks"]) == 15
    assert len(snap["bids"]) == 15


# ---------------------------------------------------------------------------
# 3. Strict Input Validation (HTTP 422 Unprocessable Entity)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "payload",
    [
        {"symbol": "BTC/USDT", "side": "buy", "order_type": "market", "qty": 0},
        {"symbol": "BTC/USDT", "side": "buy", "order_type": "market", "qty": -2.5},
        {"symbol": "BTC/USDT", "side": "sell", "order_type": "limit", "qty": 1.0, "price": -100.0},
        {"symbol": "BTC/USDT", "side": "buy", "order_type": "limit", "qty": 1.0},  # missing price
        {"symbol": "UNKNOWN/USD", "side": "buy", "order_type": "market", "qty": 1.0},
    ],
)
def test_orderbook_match_rejects_invalid_payloads_with_422(payload: dict) -> None:
    resp = client.post("/api/v1/orderbook/match", json=payload)
    assert resp.status_code == 422


def test_backtest_rejects_fast_period_gte_slow_period_with_422() -> None:
    resp = client.post(
        "/api/v1/backtest/run",
        json={
            "symbol": "BTC/USDT",
            "strategy": "ema-crossover",
            "fast_period": 25,
            "slow_period": 20,
        },
    )
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# 4. Quantitative 500-Bar Strategy Backtester & VaR Mathematics
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "strategy",
    ["ema-crossover", "bb-reversion", "vwap-scalper", "grid-mm"],
)
def test_backtest_runs_all_four_strategies_with_valid_risk_and_var_bounds(strategy: str) -> None:
    resp = client.post(
        "/api/v1/backtest/run",
        json={
            "symbol": "BTC/USDT",
            "strategy": strategy,
            "fast_period": 9,
            "slow_period": 21,
            "bar_count": 500,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["candles_count"] == 500
    assert len(body["equity_curve"]) == 500
    assert len(body["buy_and_hold_curve"]) == 500
    assert len(body["underwater_drawdown"]) == 500
    assert body["total_trades"] > 0
    assert body["max_drawdown_pct"] >= 0
    assert all(dd <= 0.0001 for dd in body["underwater_drawdown"])
    assert body["parametric_var_99_pct"] >= body["parametric_var_95_pct"]
    assert body["historical_var_99_pct"] >= body["historical_var_95_pct"]
    assert math.isfinite(body["sharpe_ratio"])
    assert math.isfinite(body["sortino_ratio"])
    assert math.isfinite(body["calmar_ratio"])


def test_backtest_is_100_percent_deterministic() -> None:
    payload = {
        "symbol": "VN30F1M",
        "strategy": "ema-crossover",
        "fast_period": 8,
        "slow_period": 28,
        "bar_count": 500,
    }
    r1 = client.post("/api/v1/backtest/run", json=payload).json()
    r2 = client.post("/api/v1/backtest/run", json=payload).json()
    assert r1["final_equity"] == r2["final_equity"]
    assert r1["sharpe_ratio"] == r2["sharpe_ratio"]
    assert r1["historical_var_99_pct"] == r2["historical_var_99_pct"]
    assert r1["equity_curve"] == r2["equity_curve"]


def test_compute_risk_and_var_exact_statistical_math() -> None:
    returns = [-0.08] + [-0.04] * 4 + [0.012 if i % 2 == 0 else -0.004 for i in range(95)]
    metrics = compute_risk_and_var(returns, total_return_pct=25.0, max_drawdown_pct=10.0)
    assert metrics["sharpe_ratio"] > 0
    assert metrics["calmar_ratio"] == pytest.approx(2.5, abs=0.01)
    assert metrics["historical_var_99_pct"] == pytest.approx(4.0, abs=0.1)
    assert metrics["parametric_var_99_pct"] > metrics["parametric_var_95_pct"]


# ---------------------------------------------------------------------------
# 5. 2D 6x6 Parameter Grid-Search Sharpe Heatmap API
# ---------------------------------------------------------------------------


def test_grid_search_ema_returns_exact_6x6_matrix_and_optimal_cell() -> None:
    resp = client.post(
        "/api/v1/backtest/grid-search",
        json={
            "symbol": "BTC/USDT",
            "strategy": "ema-crossover",
            "mode": "ema-sweep",
            "bar_count": 500,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "ema-sweep"
    assert body["candles_count"] == 500
    assert len(body["row_values"]) == 6
    assert len(body["col_values"]) == 6
    assert len(body["cells"]) == 6
    flat = [cell for row in body["cells"] for cell in row]
    assert len(flat) == 36

    optimal_cells = [c for c in flat if c["is_optimal"]]
    assert len(optimal_cells) == 1
    opt = body["optimal_cell"]
    assert opt == optimal_cells[0]
    assert opt["sharpe_ratio"] == body["max_sharpe"]
    for cell in flat:
        assert opt["sharpe_ratio"] >= cell["sharpe_ratio"]


def test_grid_search_bollinger_mode_and_backtest_replay_consistency() -> None:
    gs_resp = client.post(
        "/api/v1/backtest/grid-search",
        json={
            "symbol": "ETH/USDT",
            "strategy": "bb-reversion",
            "mode": "bb-sweep",
            "bar_count": 500,
        },
    )
    assert gs_resp.status_code == 200
    gs = gs_resp.json()
    assert gs["mode"] == "bb-sweep"
    assert gs["strategy"] == "bb-reversion"
    opt = gs["optimal_cell"]

    # Replaying the optimal cell directly on /api/v1/backtest/run MUST reproduce identical Sharpe & trades
    bt_resp = client.post(
        "/api/v1/backtest/run",
        json={
            "symbol": "ETH/USDT",
            "strategy": "bb-reversion",
            "fast_period": opt["fast_period"],
            "slow_period": opt["slow_period"],
            "bb_std_dev": opt["bb_std_dev"],
            "bar_count": 500,
        },
    )
    assert bt_resp.status_code == 200
    bt = bt_resp.json()
    assert bt["sharpe_ratio"] == opt["sharpe_ratio"]
    assert bt["total_trades"] == opt["total_trades"]


def test_direct_fifo_orderbook_unit_invariants() -> None:
    book = FIFOOrderBook(symbol="BTC/USDT")
    book.seed_institutional_depth(levels=10)
    snap = book.snapshot(depth=10)
    assert len(snap.bids) == 10
    assert len(snap.asks) == 10
    assert snap.bid_depth_usd > 0
    assert snap.ask_depth_usd > 0
    assert snap.best_ask > snap.best_bid


# ---------------------------------------------------------------------------
# 6. v3.0 Black-Scholes Options Pricing, Put-Call Parity & Greeks API
# ---------------------------------------------------------------------------


def test_abramowitz_stegun_normal_cdf_precision_and_symmetry() -> None:
    assert normal_cdf(0.0) == pytest.approx(0.5, abs=1e-10)
    assert abs(normal_cdf(1.0) - 0.841344746) < 7.5e-8
    assert abs(normal_cdf(1.9599639845) - 0.975) < 7.5e-7
    for x in (-2.5, -1.0, -0.35, 0.35, 1.0, 2.5):
        assert normal_cdf(x) + normal_cdf(-x) == pytest.approx(1.0, abs=1e-12)


@pytest.mark.parametrize(
    ("spot", "strike", "dte_days", "volatility", "rate"),
    [
        (94850.0, 95000.0, 30, 0.50, 0.045),
        (3420.5, 3100.0, 60, 0.65, 0.05),
        (1342.5, 1450.0, 14, 0.25, 0.04),
        (146.8, 146.8, 180, 0.85, 0.045),
    ],
)
def test_options_greeks_endpoint_satisfies_put_call_parity_under_1e4(
    spot: float,
    strike: float,
    dte_days: int,
    volatility: float,
    rate: float,
) -> None:
    """Exact Put-Call Parity: C - P = S - K * exp(-r * T) to < 1e-4."""
    resp = client.post(
        "/api/v1/options/greeks",
        json={
            "spot": spot,
            "strike": strike,
            "dte_days": dte_days,
            "volatility": volatility,
            "risk_free_rate": rate,
            "strategy": "long-call",
        },
    )
    assert resp.status_code == 200
    single = resp.json()["single_option"]
    t_yr = dte_days / 365.0
    expected_diff = spot - strike * math.exp(-rate * t_yr)
    actual_diff = single["call_price"] - single["put_price"]
    assert abs(actual_diff - expected_diff) < 1e-4
    assert single["put_call_parity_residual"] < 1e-4


def test_options_greeks_delta_bounds_gamma_symmetry_and_textbook_benchmark() -> None:
    resp = client.post(
        "/api/v1/options/greeks",
        json={
            "spot": 100.0,
            "strike": 100.0,
            "dte_days": 365,
            "volatility": 0.20,
            "risk_free_rate": 0.05,
            "strategy": "long-call",
        },
    )
    assert resp.status_code == 200
    s = resp.json()["single_option"]
    assert s["call_price"] == pytest.approx(10.45058, abs=1e-3)
    assert s["put_price"] == pytest.approx(5.57353, abs=1e-3)
    assert 0.0 < s["call_delta"] < 1.0
    assert -1.0 < s["put_delta"] < 0.0
    assert s["call_delta"] - s["put_delta"] == pytest.approx(1.0, abs=1e-5)
    assert s["gamma"] == pytest.approx(0.018762, abs=1e-4)
    assert s["vega"] > 0
    assert s["call_theta"] < 0

    # Verify Gamma symmetry between Call and Put via finite-difference second derivative
    eps = 0.05
    c_up = calculate_black_scholes(100.0 + eps, 100.0, 365, 0.20, 0.05)
    c_dn = calculate_black_scholes(100.0 - eps, 100.0, 365, 0.20, 0.05)
    c_mid = calculate_black_scholes(100.0, 100.0, 365, 0.20, 0.05)
    gamma_call_fd = (c_up.call_price - 2 * c_mid.call_price + c_dn.call_price) / (eps * eps)
    gamma_put_fd = (c_up.put_price - 2 * c_mid.put_price + c_dn.put_price) / (eps * eps)
    assert gamma_call_fd == pytest.approx(gamma_put_fd, rel=1e-3)
    assert c_mid.gamma == pytest.approx(gamma_call_fd, rel=1e-3)


def test_options_greeks_iron_condor_four_leg_credit_and_bounded_risk() -> None:
    resp = client.post(
        "/api/v1/options/greeks",
        json={
            "spot": 94850.0,
            "dte_days": 30,
            "volatility": 0.48,
            "risk_free_rate": 0.045,
            "strategy": "iron-condor",
            "grid_points": 41,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["legs"]) == 4
    assert body["net_premium_usd"] < 0  # net credit received
    assert body["max_profit_usd"] is not None and body["max_profit_usd"] > 0
    assert body["max_loss_usd"] is not None and body["max_loss_usd"] < 0
    assert body["net_theta"] > 0
    assert body["net_gamma"] < 0
    assert len(body["breakevens"]) == 2
    assert len(body["payoff_curve"]) == 41


def test_options_greeks_bull_call_spread_bounded_payoff_and_breakeven() -> None:
    resp = client.post(
        "/api/v1/options/greeks",
        json={
            "spot": 3420.5,
            "dte_days": 45,
            "volatility": 0.45,
            "risk_free_rate": 0.045,
            "strategy": "bull-call-spread",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["legs"]) == 2
    assert body["net_premium_usd"] > 0
    assert body["max_profit_usd"] is not None and body["max_profit_usd"] > 0
    assert body["max_loss_usd"] == pytest.approx(-body["net_premium_usd"], abs=0.5)
    assert len(body["breakevens"]) == 1


def test_options_greeks_delta_neutral_straddle_has_near_zero_delta_and_positive_gamma() -> None:
    resp = client.post(
        "/api/v1/options/greeks",
        json={
            "spot": 2684.2,
            "dte_days": 30,
            "volatility": 0.55,
            "risk_free_rate": 0.045,
            "strategy": "delta-neutral-straddle",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["legs"]) == 2
    assert abs(body["net_delta"]) < 0.01
    assert body["net_gamma"] > 0
    assert body["net_vega"] > 0
    assert body["max_profit_usd"] is None  # Unlimited upside
    assert len(body["breakevens"]) == 2


@pytest.mark.parametrize(
    "bad_payload",
    [
        {"spot": -100.0, "dte_days": 30, "volatility": 0.45},
        {"spot": 100.0, "dte_days": 0, "volatility": 0.45},
        {"spot": 100.0, "dte_days": 30, "volatility": 0.01},
        {"spot": 100.0, "dte_days": 30, "volatility": 0.45, "strategy": "butterfly-invalid"},
    ],
)
def test_options_greeks_rejects_invalid_inputs_with_422(bad_payload: dict) -> None:
    resp = client.post("/api/v1/options/greeks", json=bad_payload)
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# 7. v3.0 Multi-Venue Smart Order Router (SOR) & Implementation Shortfall API
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("notional", [250_000.0, 1_000_000.0, 2_500_000.0, 10_000_000.0])
def test_smart_route_cost_strictly_lte_single_venue_sweep_and_conserves_notional(
    notional: float,
) -> None:
    resp = client.post(
        "/api/v1/execution/smart-route",
        json={
            "symbol": "BTC/USDT",
            "side": "buy",
            "order_notional_usd": notional,
            "urgency": "balanced",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["allocations"]) == 4
    venue_names = [a["venue_name"] for a in body["allocations"]]
    assert venue_names == [
        "Binance Institutional",
        "Coinbase Prime",
        "CME Globex",
        "VN30F1M HOSE Dark Pool",
    ]
    alloc_sum = sum(a["allocated_notional_usd"] for a in body["allocations"])
    pct_sum = sum(a["allocation_pct"] for a in body["allocations"])
    assert alloc_sum == pytest.approx(notional, abs=1.0)
    assert pct_sum == pytest.approx(100.0, abs=0.1)

    # KKT global convexity invariant: SOR cost <= baseline sweep AND <= best single venue
    assert body["sor_total_cost_bps"] <= body["single_venue_baseline"]["total_cost_bps"] + 1e-6
    assert body["sor_total_cost_bps"] <= body["best_single_venue"]["total_cost_bps"] + 1e-6
    assert body["slippage_saved_bps"] >= 0.0
    assert body["dollar_saved_usd"] >= 0.0
    assert body["sor_vwap_price"] <= body["single_venue_baseline"]["exec_price"] + 1e-6


def test_smart_route_sell_side_improves_vwap_upward_and_respects_dark_pool_cap() -> None:
    resp = client.post(
        "/api/v1/execution/smart-route",
        json={
            "symbol": "VN30F1M",
            "side": "sell",
            "order_notional_usd": 8_000_000.0,
            "urgency": "aggressive",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["sor_vwap_price"] < body["reference_price"]
    assert body["sor_vwap_price"] >= body["single_venue_baseline"]["exec_price"] - 1e-6
    assert body["slippage_saved_bps"] > 1.0
    assert body["dollar_saved_usd"] > 500.0

    dark_slice = next(a for a in body["allocations"] if a["venue_id"] == "vn30f1m-hose-dark")
    assert dark_slice["spread_cost_bps"] == 0.0
    assert dark_slice["allocated_notional_usd"] <= 3_840_001.0


def test_smart_route_urgency_cost_ordering_and_422_validation() -> None:
    costs: dict[str, float] = {}
    for urgency in ("passive", "balanced", "aggressive"):
        r = client.post(
            "/api/v1/execution/smart-route",
            json={
                "symbol": "XAU/USD",
                "side": "buy",
                "order_notional_usd": 4_000_000.0,
                "urgency": urgency,
            },
        )
        assert r.status_code == 200
        costs[urgency] = r.json()["sor_total_cost_bps"]

    assert costs["passive"] < costs["balanced"] < costs["aggressive"]

    bad = client.post(
        "/api/v1/execution/smart-route",
        json={
            "symbol": "BTC/USDT",
            "side": "buy",
            "order_notional_usd": 500.0,  # below minimum $10K
            "urgency": "balanced",
        },
    )
    assert bad.status_code == 422
