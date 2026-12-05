from __future__ import annotations

import json
import math
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helios_api.main import app, engine_state

GOLDEN_PATH = Path(__file__).resolve().parents[2] / "tests" / "golden_vectors.json"
GOLDEN = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))
TOL = GOLDEN["tolerances"]

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_books() -> None:
    engine_state.reset_all_books()


def _compute_depth_weighted_ofi_pct(
    bid_notionals: list[float],
    ask_notionals: list[float],
    top_n: int,
) -> float:
    n = max(0, min(top_n, max(len(bid_notionals), len(ask_notionals))))
    w_bid = 0.0
    w_ask = 0.0
    for idx in range(n):
        w = 1.0 / (1.0 + idx * 0.35)
        if idx < len(bid_notionals) and bid_notionals[idx] > 0:
            w_bid += bid_notionals[idx] * w
        if idx < len(ask_notionals) and ask_notionals[idx] > 0:
            w_ask += ask_notionals[idx] * w
    tot = w_bid + w_ask
    if tot <= 1e-12:
        return 0.0
    return max(-100.0, min(100.0, ((w_bid - w_ask) / tot) * 100.0))


@pytest.mark.parametrize("vec", GOLDEN["fifo_l2_matching"], ids=lambda v: v["id"])
def test_golden_fifo_l2_matching_parity(vec: dict) -> None:
    book = engine_state.get_book(vec["symbol"])
    book.bids.clear()
    book.asks.clear()
    for b in vec["resting_bids"]:
        book.add_resting_order("buy", b["price"], b["qty"], order_id=b["order_id"])
    for a in vec["resting_asks"]:
        book.add_resting_order("sell", a["price"], a["qty"], order_id=a["order_id"])

    payload = {"symbol": vec["symbol"], **vec["order"]}
    resp = client.post("/api/v1/orderbook/match", json=payload)
    assert resp.status_code == 200
    body = resp.json()
    exp = vec["expected"]

    assert body["status"] == exp["status"]
    assert abs(body["filled_qty"] - exp["filled_qty"]) <= TOL["fifo_qty"]
    assert abs(body["remaining_qty"] - exp["remaining_qty"]) <= TOL["fifo_qty"]
    assert abs(body["vwap_price"] - exp["vwap_price"]) <= TOL["vwap_and_slippage"]
    assert len(body["fills"]) == len(exp["fills"])

    for actual_fill, exp_fill in zip(body["fills"], exp["fills"]):
        assert actual_fill["maker_order_id"] == exp_fill["maker_order_id"]
        assert abs(actual_fill["price"] - exp_fill["price"]) <= TOL["vwap_and_slippage"]
        assert abs(actual_fill["qty"] - exp_fill["qty"]) <= TOL["fifo_qty"]

    if "post_asks" in exp:
        snap_asks = body["book_snapshot"]["asks"]
        assert len(snap_asks) == len(exp["post_asks"])
        for s_lvl, e_lvl in zip(snap_asks, exp["post_asks"]):
            assert abs(s_lvl["price"] - e_lvl["price"]) <= TOL["vwap_and_slippage"]
            assert abs(s_lvl["qty"] - e_lvl["qty"]) <= TOL["fifo_qty"]
            assert abs(s_lvl["cumulative_qty"] - e_lvl["cumulative_qty"]) <= TOL["fifo_qty"]
            assert s_lvl["order_count"] == e_lvl["order_count"]
            assert book.asks[e_lvl["price"]][0].order_id == e_lvl["head_order_id"]

    if "post_bids" in exp:
        snap_bids = body["book_snapshot"]["bids"]
        assert len(snap_bids) == len(exp["post_bids"])
        for s_lvl, e_lvl in zip(snap_bids, exp["post_bids"]):
            assert abs(s_lvl["price"] - e_lvl["price"]) <= TOL["vwap_and_slippage"]
            assert abs(s_lvl["qty"] - e_lvl["qty"]) <= TOL["fifo_qty"]
            assert abs(s_lvl["cumulative_qty"] - e_lvl["cumulative_qty"]) <= TOL["fifo_qty"]
            assert s_lvl["order_count"] == e_lvl["order_count"]
            assert book.bids[e_lvl["price"]][0].order_id == e_lvl["head_order_id"]


@pytest.mark.parametrize("vec", GOLDEN["vwap_and_slippage"], ids=lambda v: v["id"])
def test_golden_vwap_and_slippage_bps_parity(vec: dict) -> None:
    book = engine_state.get_book(vec["symbol"])
    book.bids.clear()
    book.asks.clear()

    if vec["side"] == "buy":
        book.add_resting_order("buy", vec["best_bid"], 5.0, order_id="ANCHOR-BID")
        for idx, f in enumerate(vec["fills"]):
            book.add_resting_order("sell", f["price"], f["qty"], order_id=f"ASK-{idx}")
    else:
        book.add_resting_order("sell", vec["best_ask"], 5.0, order_id="ANCHOR-ASK")
        for idx, f in enumerate(vec["fills"]):
            book.add_resting_order("buy", f["price"], f["qty"], order_id=f"BID-{idx}")

    total_qty = sum(f["qty"] for f in vec["fills"])
    resp = client.post(
        "/api/v1/orderbook/match",
        json={
            "symbol": vec["symbol"],
            "side": vec["side"],
            "order_type": "market",
            "qty": total_qty,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert abs(body["vwap_price"] - vec["expected_vwap"]) <= TOL["vwap_and_slippage"]
    assert abs(body["signed_mid_slippage_bps"] - vec["expected_signed_mid_slippage_bps"]) <= 1e-5
    assert abs(body["slippage_bps"] - vec["expected_adverse_bbo_slippage_bps"]) <= 1e-5


@pytest.mark.parametrize("vec", GOLDEN["depth_weighted_ofi"], ids=lambda v: v["id"])
def test_golden_depth_weighted_ofi_bounds_and_polarity(vec: dict) -> None:
    ofi = _compute_depth_weighted_ofi_pct(
        vec["bid_notionals"], vec["ask_notionals"], vec["top_n"]
    )
    assert -100.0 <= ofi <= 100.0
    assert abs(ofi - vec["expected_ofi_pct"]) <= TOL["ofi_pct"]


@pytest.mark.parametrize("vec", GOLDEN["black_scholes_greeks"], ids=lambda v: v["id"])
def test_golden_black_scholes_greeks_and_1e8_put_call_parity(vec: dict) -> None:
    resp = client.post(
        "/api/v1/options/greeks",
        json={
            "spot": vec["spot"],
            "strike": vec["strike"],
            "dte_days": vec["dte_days"],
            "volatility": vec["volatility"],
            "risk_free_rate": vec["risk_free_rate"],
            "dividend_yield": vec["dividend_yield"],
            "strategy": "long-call",
        },
    )
    assert resp.status_code == 200
    s = resp.json()["single_option"]
    exp = vec["expected"]

    for field in (
        "call_price",
        "put_price",
        "call_delta",
        "put_delta",
        "gamma",
        "vega",
        "call_theta",
        "put_theta",
        "call_rho",
        "put_rho",
    ):
        assert abs(s[field] - exp[field]) <= TOL["black_scholes_greeks"], f"Mismatch on {field}"

    t_yr = vec["dte_days"] / 365.0
    exact_rhs = vec["spot"] * math.exp(-vec["dividend_yield"] * t_yr) - vec["strike"] * math.exp(
        -vec["risk_free_rate"] * t_yr
    )
    assert abs((s["call_price"] - s["put_price"]) - exact_rhs) <= TOL["put_call_parity"]
    assert s["put_call_parity_residual"] <= TOL["put_call_parity"]


@pytest.mark.parametrize("vec", GOLDEN["validation_422"], ids=lambda v: v["id"])
def test_golden_strict_http_422_input_validation(vec: dict) -> None:
    resp = client.post(vec["endpoint"], json=vec["payload"])
    assert resp.status_code == vec["expected_status"]
