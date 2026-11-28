from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient

from helios_api.main import app
from helios_api.risk_var_engine import (
    CORRELATION_MATRIX_5X5,
    Mulberry32,
    cholesky_decompose,
    compute_sabr_implied_vol,
)

client = TestClient(app)


# ---------------------------------------------------------------------------
# 1. Cholesky Positive-Definiteness & Cross-Language PRNG Parity
# ---------------------------------------------------------------------------


def test_cholesky_5x5_reconstructs_correlation_matrix_and_rejects_invalid() -> None:
    lower = cholesky_decompose(CORRELATION_MATRIX_5X5)
    assert len(lower) == 5
    for i in range(5):
        assert lower[i][i] > 0.0
        for j in range(5):
            if j > i:
                assert lower[i][j] == 0.0
            reconstructed = sum(lower[i][k] * lower[j][k] for k in range(5))
            assert abs(reconstructed - CORRELATION_MATRIX_5X5[i][j]) < 1e-12

    with pytest.raises(ValueError, match="positive-definite"):
        cholesky_decompose([[1.0, 0.95, 0.95], [0.95, 1.0, -0.95], [0.95, -0.95, 1.0]])

    with pytest.raises(ValueError, match="symmetric"):
        cholesky_decompose([[1.0, 0.5], [0.1, 1.0]])


def test_mulberry32_prng_matches_typescript_bit_for_bit() -> None:
    rng = Mulberry32(20260401)
    seq = [rng.next() for _ in range(3)]
    assert seq[0] == pytest.approx(0.465074717533, abs=1e-11)
    assert seq[1] == pytest.approx(0.817771123955, abs=1e-11)
    assert seq[2] == pytest.approx(0.194915237138, abs=1e-11)


# ---------------------------------------------------------------------------
# 2. Core VaR / CVaR Invariants, Scaling & Euler Attribution
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("horizon_days", [1, 5, 10])
def test_var_stress_endpoint_enforces_cvar_gte_var99_gte_var95_gt_zero(
    horizon_days: int,
) -> None:
    resp = client.post(
        "/api/v1/risk/var-stress",
        json={
            "portfolio_notional_usd": 2_500_000.0,
            "horizon_days": horizon_days,
            "leverage": 2.5,
            "scenario_id": "gfc-2008",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["horizon_days"] == horizon_days
    assert body["num_paths"] == 1000
    assert body["mc_var_95_usd"] > 0.0
    assert body["mc_var_99_usd"] >= body["mc_var_95_usd"]
    assert body["mc_cvar_99_usd"] >= body["mc_var_99_usd"]

    assert body["parametric_var_95_usd"] > 0.0
    assert body["parametric_var_99_usd"] > body["parametric_var_95_usd"]
    assert body["parametric_cvar_99_usd"] > body["parametric_var_99_usd"]

    # Histogram conserves all 1,000 Monte Carlo paths
    assert len(body["histogram"]) == 28
    assert sum(b["count"] for b in body["histogram"]) == 1000
    assert any(b["is_cvar_tail"] for b in body["histogram"])


def test_var_stress_endpoint_is_deterministic_with_identical_seed() -> None:
    payload = {
        "portfolio_notional_usd": 3_000_000.0,
        "horizon_days": 5,
        "leverage": 2.0,
        "scenario_id": "covid-2020",
        "seed": 20260401,
    }
    r1 = client.post("/api/v1/risk/var-stress", json=payload).json()
    r2 = client.post("/api/v1/risk/var-stress", json=payload).json()
    assert r1["mc_var_95_usd"] == r2["mc_var_95_usd"]
    assert r1["mc_var_99_usd"] == r2["mc_var_99_usd"]
    assert r1["mc_cvar_99_usd"] == r2["mc_cvar_99_usd"]
    assert r1["histogram"] == r2["histogram"]


def test_var_stress_leverage_and_horizon_scaling_laws() -> None:
    r_1x_1d = client.post(
        "/api/v1/risk/var-stress",
        json={"portfolio_notional_usd": 2_000_000.0, "horizon_days": 1, "leverage": 1.0},
    ).json()
    r_3x_1d = client.post(
        "/api/v1/risk/var-stress",
        json={"portfolio_notional_usd": 2_000_000.0, "horizon_days": 1, "leverage": 3.0},
    ).json()
    r_1x_10d = client.post(
        "/api/v1/risk/var-stress",
        json={"portfolio_notional_usd": 2_000_000.0, "horizon_days": 10, "leverage": 1.0},
    ).json()

    assert r_3x_1d["parametric_var_99_usd"] / r_1x_1d["parametric_var_99_usd"] == pytest.approx(3.0, rel=1e-3)
    assert r_3x_1d["mc_cvar_99_usd"] / r_1x_1d["mc_cvar_99_usd"] == pytest.approx(3.0, rel=1e-3)
    assert r_1x_10d["parametric_var_99_usd"] / r_1x_1d["parametric_var_99_usd"] == pytest.approx(
        math.sqrt(10.0), rel=1e-3
    )
    assert r_1x_10d["mc_cvar_99_usd"] / r_1x_1d["mc_cvar_99_usd"] == pytest.approx(
        math.sqrt(10.0), rel=1e-3
    )
    assert r_3x_1d["margin_call_buffer_pct"] < r_1x_1d["margin_call_buffer_pct"]


def test_component_var_euler_attribution_and_diversification_benefit() -> None:
    body = client.post(
        "/api/v1/risk/var-stress",
        json={"portfolio_notional_usd": 2_500_000.0, "horizon_days": 1, "leverage": 2.0},
    ).json()
    comps = body["component_var"]
    assert len(comps) == 5
    comp_sum = sum(c["component_var_99_usd"] for c in comps)
    share_sum = sum(c["component_var_share_pct"] for c in comps)
    cvar_sum = sum(c["mc_cvar_99_contrib_usd"] for c in comps)

    assert comp_sum == pytest.approx(body["parametric_var_99_usd"], abs=1.0)
    assert share_sum == pytest.approx(100.0, abs=0.1)
    assert cvar_sum == pytest.approx(body["mc_cvar_99_usd"], abs=1.0)
    assert body["diversification_benefit_usd"] > 0.0
    assert body["diversification_benefit_pct"] > 5.0


# ---------------------------------------------------------------------------
# 3. All 4 Historical Crisis Stress Scenarios & Auto-Deleverage Hedge
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("scenario_id", "expected_verdict_at_3x"),
    [
        ("gfc-2008", "LIQUIDATION BREACH"),
        ("covid-2020", "LIQUIDATION BREACH"),
        ("rate-hike-2022", "LIQUIDATION BREACH"),
        ("vn30-flash-crash", "SURVIVES"),
    ],
)
def test_all_four_historical_crisis_stress_scenarios(
    scenario_id: str,
    expected_verdict_at_3x: str,
) -> None:
    resp = client.post(
        "/api/v1/risk/var-stress",
        json={
            "portfolio_notional_usd": 2_500_000.0,
            "horizon_days": 1,
            "leverage": 3.0,
            "scenario_id": scenario_id,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    active = body["active_crisis"]
    assert active["scenario_id"] == scenario_id
    assert active["verdict"] == expected_verdict_at_3x
    assert len(body["all_crises"]) == 4
    impact_sum = sum(a["leveraged_pnl_usd"] for a in active["asset_impacts"])
    assert impact_sum == pytest.approx(active["pnl_drawdown_usd"], abs=1.0)


def test_auto_deleverage_hedge_replays_to_survives_from_extreme_5x_crypto_breach() -> None:
    extreme_payload = {
        "weights": {
            "BTC-PERP": 50,
            "ETH-PERP": 35,
            "VN30F1M": 5,
            "XAU-USD": 0,
            "NVDA-EQ": 10,
        },
        "portfolio_notional_usd": 2_500_000.0,
        "horizon_days": 1,
        "leverage": 5.0,
        "scenario_id": "rate-hike-2022",
    }
    before = client.post("/api/v1/risk/var-stress", json=extreme_payload).json()
    assert before["active_crisis"]["verdict"] == "LIQUIDATION BREACH"

    hedge = before["auto_deleverage_hedge"]
    assert hedge["projected_verdict"] == "SURVIVES"
    assert hedge["loss_reduction_usd"] > 0.0
    assert sum(hedge["recommended_weights_pct"].values()) == 100
    assert hedge["recommended_weights_pct"]["XAU-USD"] >= 35

    after = client.post(
        "/api/v1/risk/var-stress",
        json={
            "weights": hedge["recommended_weights_pct"],
            "portfolio_notional_usd": 2_500_000.0,
            "horizon_days": 1,
            "leverage": hedge["recommended_leverage"],
            "scenario_id": "rate-hike-2022",
        },
    ).json()
    assert after["active_crisis"]["verdict"] == "SURVIVES"
    assert after["mc_cvar_99_usd"] < before["mc_cvar_99_usd"]
    assert after["margin_call_buffer_pct"] > before["margin_call_buffer_pct"]


# ---------------------------------------------------------------------------
# 4. SABR-Inspired Implied Volatility Smile & Term-Structure Monotonicity
# ---------------------------------------------------------------------------


def test_sabr_iv_smile_multi_tenor_surface_and_short_tenor_wing_steepening() -> None:
    body = client.post(
        "/api/v1/risk/var-stress",
        json={
            "sabr_atm_vol": 0.45,
            "sabr_skew": -0.35,
            "sabr_convexity": 0.60,
        },
    ).json()
    surface = body["iv_smile_surface"]
    assert [c["label"] for c in surface] == ["7D", "30D", "90D", "180D"]
    for curve in surface:
        assert len(curve["points"]) == 21
        assert curve["points"][0]["moneyness_pct"] == 75.0
        assert curve["points"][-1]["moneyness_pct"] == 125.0
        assert curve["butterfly_25_pct"] > 0.0

    # Short-dated 7D smile has steeper wing convexity than long-dated 180D
    assert surface[0]["butterfly_25_pct"] > surface[1]["butterfly_25_pct"]
    assert surface[1]["butterfly_25_pct"] > surface[2]["butterfly_25_pct"]
    assert surface[2]["butterfly_25_pct"] > surface[3]["butterfly_25_pct"]


def test_sabr_skew_and_convexity_monotonicity_via_api_and_unit() -> None:
    # Skew monotonicity: more negative rho strictly raises 25D Risk Reversal (IV90 - IV110)
    rr_values = []
    for rho in (0.40, 0.0, -0.35, -0.75):
        s = client.post(
            "/api/v1/risk/var-stress",
            json={"sabr_atm_vol": 0.45, "sabr_skew": rho, "sabr_convexity": 0.55},
        ).json()["iv_smile_surface"]
        rr_values.append(s[1]["risk_reversal_25_pct"])
    assert rr_values[0] < rr_values[1] < rr_values[2] < rr_values[3]

    # Convexity monotonicity: higher nu strictly raises 30D butterfly curvature
    bf_values = []
    for nu in (0.15, 0.45, 0.80, 1.15):
        s = client.post(
            "/api/v1/risk/var-stress",
            json={"sabr_atm_vol": 0.45, "sabr_skew": -0.35, "sabr_convexity": nu},
        ).json()["iv_smile_surface"]
        bf_values.append(s[1]["butterfly_25_pct"])
    assert bf_values[0] < bf_values[1] < bf_values[2] < bf_values[3]

    # Log-symmetric symmetry when rho == 0 (80% vs 125%)
    assert compute_sabr_implied_vol(0.45, 0.0, 0.65, 0.80, 30) == pytest.approx(
        compute_sabr_implied_vol(0.45, 0.0, 0.65, 1.25, 30), abs=1e-10
    )


# ---------------------------------------------------------------------------
# 5. Strict Pydantic v2 Input Validation (HTTP 422)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "bad_payload",
    [
        {"portfolio_notional_usd": 50_000.0},  # below $100K minimum
        {"horizon_days": 7},  # only 1, 5, 10 allowed
        {"leverage": 8.0},  # exceeds 5.0x maximum
        {"scenario_id": "dotcom-2000"},  # unsupported crisis preset
        {"weights": {"BTC-PERP": -10, "ETH-PERP": 50}},  # negative weight
        {"weights": {"BTC-PERP": 0, "ETH-PERP": 0, "VN30F1M": 0, "XAU-USD": 0, "NVDA-EQ": 0}},
        {"sabr_skew": -0.99},  # below -0.85
    ],
)
def test_var_stress_rejects_invalid_payloads_with_422(bad_payload: dict) -> None:
    resp = client.post("/api/v1/risk/var-stress", json=bad_payload)
    assert resp.status_code == 422
