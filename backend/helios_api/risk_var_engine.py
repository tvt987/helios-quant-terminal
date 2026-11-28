from __future__ import annotations

import math
import time
from typing import Literal

from .models import (
    AutoDeleverageHedgeItem,
    ComponentVarItem,
    CrisisAssetImpactItem,
    CrisisScenarioId,
    CrisisStressResultItem,
    MarginSurvivalVerdict,
    RiskInstrumentId,
    RiskVarStressRequest,
    RiskVarStressResponse,
    SabrSmilePointItem,
    SabrTenorCurveItem,
    SabrTenorDays,
    VarHistogramBinItem,
)

TRADING_DAYS_PER_YEAR = 252
SQRT_TRADING_DAYS = math.sqrt(TRADING_DAYS_PER_YEAR)
MAINTENANCE_MARGIN_RATE = 0.10
DEFAULT_MC_PATHS = 1000
DEFAULT_MC_SEED = 20260401

Z_SCORE_95 = 1.6448536269514722
Z_SCORE_99 = 2.3263478740408408
GAUSSIAN_CVAR_99_MULT = 2.665214220345808

RISK_INSTRUMENT_IDS: tuple[RiskInstrumentId, ...] = (
    "BTC-PERP",
    "ETH-PERP",
    "VN30F1M",
    "XAU-USD",
    "NVDA-EQ",
)

RISK_INSTRUMENT_SPECS: dict[RiskInstrumentId, dict[str, object]] = {
    "BTC-PERP": {
        "name": "Bitcoin Perpetual",
        "annual_vol": 0.72,
        "daily_vol": 0.72 / SQRT_TRADING_DAYS,
        "default_weight_pct": 25.0,
    },
    "ETH-PERP": {
        "name": "Ethereum Perpetual",
        "annual_vol": 0.82,
        "daily_vol": 0.82 / SQRT_TRADING_DAYS,
        "default_weight_pct": 15.0,
    },
    "VN30F1M": {
        "name": "VN30 Front-Month Futures",
        "annual_vol": 0.24,
        "daily_vol": 0.24 / SQRT_TRADING_DAYS,
        "default_weight_pct": 20.0,
    },
    "XAU-USD": {
        "name": "Spot Gold Bullion",
        "annual_vol": 0.155,
        "daily_vol": 0.155 / SQRT_TRADING_DAYS,
        "default_weight_pct": 15.0,
    },
    "NVDA-EQ": {
        "name": "NVIDIA Institutional Equity",
        "annual_vol": 0.52,
        "daily_vol": 0.52 / SQRT_TRADING_DAYS,
        "default_weight_pct": 25.0,
    },
}

DEFAULT_RISK_WEIGHTS: dict[RiskInstrumentId, float] = {
    "BTC-PERP": 25.0,
    "ETH-PERP": 15.0,
    "VN30F1M": 20.0,
    "XAU-USD": 15.0,
    "NVDA-EQ": 25.0,
}

# Fixed symmetric positive-definite 5x5 correlation matrix
# Order: [BTC-PERP, ETH-PERP, VN30F1M, XAU-USD, NVDA-EQ]
CORRELATION_MATRIX_5X5: tuple[tuple[float, ...], ...] = (
    (1.0, 0.84, 0.26, 0.08, 0.52),
    (0.84, 1.0, 0.24, 0.05, 0.48),
    (0.26, 0.24, 1.0, -0.06, 0.34),
    (0.08, 0.05, -0.06, 1.0, -0.10),
    (0.52, 0.48, 0.34, -0.10, 1.0),
)

CRISIS_SCENARIOS: tuple[dict[str, object], ...] = (
    {
        "id": "gfc-2008",
        "name": "2008 Global Financial Crisis",
        "subtitle": "-42% EQ / +18% Gold",
        "shocks": {
            "BTC-PERP": -0.48,
            "ETH-PERP": -0.54,
            "VN30F1M": -0.45,
            "XAU-USD": 0.18,
            "NVDA-EQ": -0.42,
        },
    },
    {
        "id": "covid-2020",
        "name": "2020 COVID Liquidity Shock",
        "subtitle": "-35% Multi-Asset",
        "shocks": {
            "BTC-PERP": -0.44,
            "ETH-PERP": -0.48,
            "VN30F1M": -0.33,
            "XAU-USD": -0.12,
            "NVDA-EQ": -0.35,
        },
    },
    {
        "id": "rate-hike-2022",
        "name": "2022 Aggressive Rate Hike",
        "subtitle": "-28% Tech / -65% Crypto",
        "shocks": {
            "BTC-PERP": -0.65,
            "ETH-PERP": -0.68,
            "VN30F1M": -0.32,
            "XAU-USD": -0.02,
            "NVDA-EQ": -0.28,
        },
    },
    {
        "id": "vn30-flash-crash",
        "name": "VN30F1M Limit-Down Flash Crash",
        "subtitle": "-7% Intraday",
        "shocks": {
            "BTC-PERP": -0.045,
            "ETH-PERP": -0.052,
            "VN30F1M": -0.070,
            "XAU-USD": 0.018,
            "NVDA-EQ": -0.032,
        },
    },
)

SABR_TENORS: tuple[tuple[SabrTenorDays, Literal["7D", "30D", "90D", "180D"]], ...] = (
    (7, "7D"),
    (30, "30D"),
    (90, "90D"),
    (180, "180D"),
)

SABR_MONEYNESS_PCTS: tuple[float, ...] = (
    75.0,
    77.5,
    80.0,
    82.5,
    85.0,
    87.5,
    90.0,
    92.5,
    95.0,
    97.5,
    100.0,
    102.5,
    105.0,
    107.5,
    110.0,
    112.5,
    115.0,
    117.5,
    120.0,
    122.5,
    125.0,
)


def _imul32(a: int, b: int) -> int:
    return ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF


class Mulberry32:
    """Bit-for-bit parity PRNG with TypeScript createMulberry32."""

    def __init__(self, seed: int) -> None:
        self.state = seed & 0xFFFFFFFF

    def next(self) -> float:
        self.state = (self.state + 0x6D2B79F5) & 0xFFFFFFFF
        t = _imul32(self.state ^ (self.state >> 15), 1 | self.state)
        t = ((t + _imul32(t ^ (t >> 7), 61 | t)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0


def _next_standard_normal_pair(rng: Mulberry32) -> tuple[float, float]:
    u1 = max(1e-12, rng.next())
    u2 = rng.next()
    radius = math.sqrt(-2.0 * math.log(u1))
    angle = 2.0 * math.pi * u2
    return (radius * math.cos(angle), radius * math.sin(angle))


def cholesky_decompose(matrix: tuple[tuple[float, ...], ...] | list[list[float]]) -> list[list[float]]:
    n = len(matrix)
    if n == 0:
        raise ValueError("Correlation matrix must be non-empty")
    lower = [[0.0] * n for _ in range(n)]
    for i in range(n):
        if len(matrix[i]) != n:
            raise ValueError("Correlation matrix must be square")
        for j in range(i + 1):
            if abs(matrix[i][j] - matrix[j][i]) > 1e-9:
                raise ValueError(f"Correlation matrix is not symmetric at ({i}, {j})")
            acc = sum(lower[i][k] * lower[j][k] for k in range(j))
            if i == j:
                pivot = matrix[i][i] - acc
                if pivot <= 1e-12:
                    raise ValueError(f"Correlation matrix is not positive-definite at diagonal {i}")
                lower[i][j] = math.sqrt(pivot)
            else:
                lower[i][j] = (matrix[i][j] - acc) / lower[j][j]
    return lower


def normalize_weights(
    weights: dict[RiskInstrumentId, float] | None,
) -> dict[RiskInstrumentId, float]:
    source = weights if weights is not None else DEFAULT_RISK_WEIGHTS
    raw: dict[RiskInstrumentId, float] = {
        sym: max(0.0, float(source.get(sym, 0.0))) for sym in RISK_INSTRUMENT_IDS
    }
    total = sum(raw.values())
    if total <= 1e-12:
        return {
            "BTC-PERP": 0.25,
            "ETH-PERP": 0.15,
            "VN30F1M": 0.20,
            "XAU-USD": 0.15,
            "NVDA-EQ": 0.25,
        }
    return {sym: raw[sym] / total for sym in RISK_INSTRUMENT_IDS}


def evaluate_crisis_scenario(
    normalized_weights: dict[RiskInstrumentId, float],
    portfolio_notional_usd: float,
    leverage: float,
    scenario_id: CrisisScenarioId,
) -> CrisisStressResultItem:
    preset = next((s for s in CRISIS_SCENARIOS if s["id"] == scenario_id), CRISIS_SCENARIOS[0])
    shocks: dict[RiskInstrumentId, float] = preset["shocks"]  # type: ignore[assignment]

    unlevered_return = 0.0
    asset_impacts: list[CrisisAssetImpactItem] = []
    for sym in RISK_INSTRUMENT_IDS:
        w = normalized_weights[sym]
        shock = shocks[sym]
        unlevered_return += w * shock
        lev_pnl = portfolio_notional_usd * leverage * w * shock
        asset_impacts.append(
            CrisisAssetImpactItem(
                symbol=sym,
                weight_pct=round(w * 100.0, 2),
                shock_pct=round(shock * 100.0, 2),
                leveraged_pnl_usd=round(lev_pnl, 2),
            )
        )

    leveraged_return = unlevered_return * leverage
    pnl_drawdown_usd = portfolio_notional_usd * leveraged_return
    post_shock_equity = portfolio_notional_usd + pnl_drawdown_usd
    maintenance_margin = portfolio_notional_usd * leverage * MAINTENANCE_MARGIN_RATE
    margin_surplus_usd = post_shock_equity - maintenance_margin
    margin_surplus_pct = (margin_surplus_usd / portfolio_notional_usd) * 100.0
    verdict: MarginSurvivalVerdict = (
        "SURVIVES" if post_shock_equity > maintenance_margin else "LIQUIDATION BREACH"
    )

    return CrisisStressResultItem(
        scenario_id=preset["id"],  # type: ignore[arg-type]
        name=str(preset["name"]),
        subtitle=str(preset["subtitle"]),
        unlevered_return_pct=round(unlevered_return * 100.0, 2),
        leveraged_return_pct=round(leveraged_return * 100.0, 2),
        pnl_drawdown_usd=round(pnl_drawdown_usd, 2),
        post_shock_equity_usd=round(post_shock_equity, 2),
        maintenance_margin_usd=round(maintenance_margin, 2),
        margin_surplus_usd=round(margin_surplus_usd, 2),
        margin_surplus_pct=round(margin_surplus_pct, 2),
        verdict=verdict,
        asset_impacts=asset_impacts,
    )


def compute_auto_deleverage_hedge(
    normalized_weights: dict[RiskInstrumentId, float],
    portfolio_notional_usd: float,
    leverage: float,
    scenario_id: CrisisScenarioId,
) -> AutoDeleverageHedgeItem:
    current_stress = evaluate_crisis_scenario(
        normalized_weights, portfolio_notional_usd, leverage, scenario_id
    )
    preset = next((s for s in CRISIS_SCENARIOS if s["id"] == scenario_id), CRISIS_SCENARIOS[0])
    shocks: dict[RiskInstrumentId, float] = preset["shocks"]  # type: ignore[assignment]

    target_gold = min(0.45, max(normalized_weights["XAU-USD"], 0.35))
    raw_defensive: dict[RiskInstrumentId, float] = {
        "BTC-PERP": normalized_weights["BTC-PERP"] * 0.45,
        "ETH-PERP": normalized_weights["ETH-PERP"] * 0.40,
        "VN30F1M": normalized_weights["VN30F1M"] * 0.90,
        "XAU-USD": target_gold,
        "NVDA-EQ": normalized_weights["NVDA-EQ"] * 0.85,
    }
    non_gold_sum = (
        raw_defensive["BTC-PERP"]
        + raw_defensive["ETH-PERP"]
        + raw_defensive["VN30F1M"]
        + raw_defensive["NVDA-EQ"]
    )
    remaining_share = 1.0 - target_gold

    hedged_weights: dict[RiskInstrumentId, float] = {
        "BTC-PERP": 0.0,
        "ETH-PERP": 0.0,
        "VN30F1M": 0.0,
        "XAU-USD": target_gold,
        "NVDA-EQ": 0.0,
    }
    if non_gold_sum > 1e-9:
        scale = remaining_share / non_gold_sum
        hedged_weights["BTC-PERP"] = raw_defensive["BTC-PERP"] * scale
        hedged_weights["ETH-PERP"] = raw_defensive["ETH-PERP"] * scale
        hedged_weights["VN30F1M"] = raw_defensive["VN30F1M"] * scale
        hedged_weights["NVDA-EQ"] = raw_defensive["NVDA-EQ"] * scale
    else:
        hedged_weights["VN30F1M"] = remaining_share * 0.5
        hedged_weights["NVDA-EQ"] = remaining_share * 0.5

    recommended_weights_pct: dict[RiskInstrumentId, int] = {
        sym: int(math.floor(hedged_weights[sym] * 100.0 + 0.5))
        for sym in RISK_INSTRUMENT_IDS
    }
    pct_sum = sum(recommended_weights_pct.values())
    diff = 100 - pct_sum
    if recommended_weights_pct["VN30F1M"] + diff >= 0:
        recommended_weights_pct["VN30F1M"] += diff
    else:
        recommended_weights_pct["XAU-USD"] += diff

    final_normalized = normalize_weights(
        {sym: float(recommended_weights_pct[sym]) for sym in RISK_INSTRUMENT_IDS}
    )

    hedged_unlevered_ret = sum(
        final_normalized[sym] * shocks[sym] for sym in RISK_INSTRUMENT_IDS
    )
    unlevered_loss_frac = max(0.0, -hedged_unlevered_ret)
    target_surplus = 0.25
    max_safe_lev = (1.0 - target_surplus) / (unlevered_loss_frac + MAINTENANCE_MARGIN_RATE)
    clamped_lev = min(leverage, max(1.0, max_safe_lev))
    recommended_leverage = max(1.0, math.floor(clamped_lev * 4.0) / 4.0)

    projected = evaluate_crisis_scenario(
        final_normalized, portfolio_notional_usd, recommended_leverage, scenario_id
    )
    loss_reduction = max(0.0, projected.pnl_drawdown_usd - current_stress.pnl_drawdown_usd)

    rationale = (
        f"De-risk leverage {leverage:.2f}x -> {recommended_leverage:.2f}x & rotate "
        f"{recommended_weights_pct['XAU-USD']}% into XAU-USD hedge; trims {preset['name']} "
        f"drawdown by ${round(loss_reduction):,} and secures +{projected.margin_surplus_pct:.1f}% margin buffer."
    )

    return AutoDeleverageHedgeItem(
        target_scenario_id=scenario_id,
        current_leverage=round(leverage, 2),
        recommended_leverage=round(recommended_leverage, 2),
        recommended_weights_pct=recommended_weights_pct,
        projected_drawdown_usd=projected.pnl_drawdown_usd,
        projected_post_shock_equity_usd=projected.post_shock_equity_usd,
        projected_margin_surplus_pct=projected.margin_surplus_pct,
        projected_verdict=projected.verdict,
        loss_reduction_usd=round(loss_reduction, 2),
        rationale=rationale,
    )


def compute_sabr_implied_vol(
    atm_vol: float,
    skew: float,
    convexity: float,
    moneyness_ratio: float,
    tenor_days: SabrTenorDays,
) -> float:
    sigma0 = max(0.05, min(2.0, atm_vol))
    rho = max(-0.92, min(0.85, skew))
    nu = max(0.05, min(2.0, convexity))
    m = max(0.5, min(2.0, moneyness_ratio))

    t_yr = tenor_days / 365.0
    nu_eff = nu * ((30.0 / tenor_days) ** 0.16)
    alpha = sigma0 * (1.0 + 0.06 * (math.sqrt(t_yr) - math.sqrt(30.0 / 365.0)))

    k = math.log(m)
    z = -(nu_eff / max(alpha, 1e-6)) * k

    if abs(z) < 1e-7:
        zx = 1.0
    else:
        disc = math.sqrt(max(1e-12, 1.0 - 2.0 * rho * z + z * z))
        num = disc + z - rho
        den = max(1e-12, 1.0 - rho)
        xz = math.log(max(1e-12, num / den))
        zx = z / xz if abs(xz) > 1e-12 else 1.0

    t_corr = max(
        0.65,
        1.0
        + (0.25 * rho * nu_eff * alpha + ((2.0 - 3.0 * rho * rho) / 24.0) * nu_eff * nu_eff)
        * t_yr,
    )
    wing_convexity = 1.0 + 0.22 * (nu_eff * nu_eff) * (k * k)

    return max(0.05, alpha * zx * t_corr * wing_convexity)


def build_sabr_smile_surface(
    atm_vol: float,
    skew: float,
    convexity: float,
) -> list[SabrTenorCurveItem]:
    curves: list[SabrTenorCurveItem] = []
    for tenor_days, label in SABR_TENORS:
        points: list[SabrSmilePointItem] = []
        iv_by_pct: dict[float, float] = {}
        for m_pct in SABR_MONEYNESS_PCTS:
            ratio = m_pct / 100.0
            iv_pct = round(
                compute_sabr_implied_vol(atm_vol, skew, convexity, ratio, tenor_days) * 100.0,
                2,
            )
            iv_by_pct[m_pct] = iv_pct
            points.append(
                SabrSmilePointItem(
                    moneyness_pct=m_pct,
                    log_moneyness=round(math.log(ratio), 5),
                    implied_vol_pct=iv_pct,
                )
            )
        atm_pct = iv_by_pct[100.0]
        rr25 = round(iv_by_pct[90.0] - iv_by_pct[110.0], 2)
        bf25 = round(0.5 * (iv_by_pct[80.0] + iv_by_pct[125.0]) - atm_pct, 2)
        curves.append(
            SabrTenorCurveItem(
                tenor_days=tenor_days,
                label=label,
                atm_vol_pct=atm_pct,
                risk_reversal_25_pct=rr25,
                butterfly_25_pct=bf25,
                points=points,
            )
        )
    return curves


def run_risk_var_stress_engine(request: RiskVarStressRequest) -> RiskVarStressResponse:
    t0 = time.perf_counter()

    notional = request.portfolio_notional_usd
    leverage = request.leverage
    horizon_days = request.horizon_days
    num_paths = request.num_paths
    seed = request.seed

    normalized = normalize_weights(request.weights)
    w_vec = [normalized[sym] for sym in RISK_INSTRUMENT_IDS]
    daily_vols = [float(RISK_INSTRUMENT_SPECS[sym]["daily_vol"]) for sym in RISK_INSTRUMENT_IDS]
    n = len(RISK_INSTRUMENT_IDS)

    # 1. Cholesky decomposition
    chol = cholesky_decompose(CORRELATION_MATRIX_5X5)

    # 2. Parametric VaR & CVaR via exact daily covariance matrix
    cov_daily = [
        [CORRELATION_MATRIX_5X5[i][j] * daily_vols[i] * daily_vols[j] for j in range(n)]
        for i in range(n)
    ]
    sigma_w = [sum(cov_daily[i][j] * w_vec[j] for j in range(n)) for i in range(n)]
    portfolio_daily_var = sum(w_vec[i] * sigma_w[i] for i in range(n))
    portfolio_daily_vol = math.sqrt(max(1e-16, portfolio_daily_var))
    sqrt_h = math.sqrt(horizon_days)
    portfolio_horizon_vol = portfolio_daily_vol * sqrt_h * leverage
    gross_exposure = notional * leverage
    sigma_usd_h = notional * portfolio_horizon_vol

    param_var_95 = Z_SCORE_95 * sigma_usd_h
    param_var_99 = Z_SCORE_99 * sigma_usd_h
    param_cvar_99 = GAUSSIAN_CVAR_99_MULT * sigma_usd_h

    # 3. Seeded Box-Muller correlated Monte Carlo paths (exact parity with TS engine)
    rng = Mulberry32(seed)
    sim_paths: list[tuple[float, list[float]]] = []
    min_pnl = float("inf")
    max_pnl = float("-inf")

    for _ in range(num_paths):
        z0, z1 = _next_standard_normal_pair(rng)
        z2, z3 = _next_standard_normal_pair(rng)
        z4, _ = _next_standard_normal_pair(rng)
        z = (z0, z1, z2, z3, z4)

        asset_pnls = [0.0] * n
        total_pnl = 0.0
        for i in range(n):
            corr_z = sum(chol[i][j] * z[j] for j in range(i + 1))
            ret_h = corr_z * daily_vols[i] * sqrt_h
            apnl = notional * leverage * w_vec[i] * ret_h
            asset_pnls[i] = apnl
            total_pnl += apnl

        sim_paths.append((total_pnl, asset_pnls))
        if total_pnl < min_pnl:
            min_pnl = total_pnl
        if total_pnl > max_pnl:
            max_pnl = total_pnl

    sim_paths.sort(key=lambda item: item[0])

    idx95 = max(0, int(math.floor(0.05 * num_paths)) - 1)
    idx99 = max(0, int(math.floor(0.01 * num_paths)) - 1)
    mc_var_95 = max(0.0, -sim_paths[idx95][0])
    mc_var_99 = max(mc_var_95, -sim_paths[idx99][0])

    tail_count = idx99 + 1
    tail_loss_sum = sum(-sim_paths[k][0] for k in range(tail_count))
    asset_tail_sums = [
        sum(-sim_paths[k][1][i] for k in range(tail_count)) for i in range(n)
    ]
    mc_cvar_99 = max(mc_var_99, tail_loss_sum / tail_count)

    # 4. Component VaR Attribution
    standalone_sum = 0.0
    component_var: list[ComponentVarItem] = []
    for i, sym in enumerate(RISK_INSTRUMENT_IDS):
        spec = RISK_INSTRUMENT_SPECS[sym]
        standalone_var = Z_SCORE_99 * notional * leverage * w_vec[i] * daily_vols[i] * sqrt_h
        standalone_sum += standalone_var
        share_frac = (
            (w_vec[i] * sigma_w[i]) / portfolio_daily_var
            if portfolio_daily_var > 1e-16
            else 0.0
        )
        comp_var = param_var_99 * share_frac
        mc_cvar_contrib = asset_tail_sums[i] / tail_count
        component_var.append(
            ComponentVarItem(
                symbol=sym,
                name=str(spec["name"]),
                weight_pct=round(w_vec[i] * 100.0, 2),
                notional_usd=round(gross_exposure * w_vec[i], 2),
                annual_vol_pct=round(float(spec["annual_vol"]) * 100.0, 1),
                standalone_var_99_usd=round(standalone_var, 2),
                component_var_99_usd=round(comp_var, 2),
                component_var_share_pct=round(share_frac * 100.0, 2),
                mc_cvar_99_contrib_usd=round(mc_cvar_contrib, 2),
            )
        )

    div_benefit_usd = max(0.0, standalone_sum - param_var_99)
    div_benefit_pct = (div_benefit_usd / standalone_sum * 100.0) if standalone_sum > 1e-9 else 0.0

    # 5. Margin Call Buffer %
    maintenance_margin = gross_exposure * MAINTENANCE_MARGIN_RATE
    margin_call_buffer_pct = ((notional - maintenance_margin - mc_cvar_99) / notional) * 100.0

    # 6. 28-Bin Histogram
    num_bins = 28
    span = max(1.0, max_pnl - min_pnl)
    bin_w = span / num_bins
    counts = [0] * num_bins
    for pnl_val, _ in sim_paths:
        raw_idx = int(math.floor((pnl_val - min_pnl) / bin_w))
        bin_idx = max(0, min(num_bins - 1, raw_idx))
        counts[bin_idx] += 1

    histogram: list[VarHistogramBinItem] = []
    for idx, cnt in enumerate(counts):
        b_min = min_pnl + idx * bin_w
        b_max = b_min + bin_w
        b_mid = 0.5 * (b_min + b_max)
        histogram.append(
            VarHistogramBinItem(
                bin_index=idx,
                min_pnl_usd=round(b_min, 2),
                max_pnl_usd=round(b_max, 2),
                mid_pnl_usd=round(b_mid, 2),
                count=cnt,
                density_pct=round((cnt / num_paths) * 100.0, 2),
                is_cvar_tail=b_mid <= -mc_var_99,
                is_var_95_tail=b_mid <= -mc_var_95,
            )
        )

    # 7. Historical Crisis Stress Presets + Auto-Deleverage Hedge
    all_crises = [
        evaluate_crisis_scenario(normalized, notional, leverage, preset["id"])  # type: ignore[arg-type]
        for preset in CRISIS_SCENARIOS
    ]
    active_crisis = next(
        (c for c in all_crises if c.scenario_id == request.scenario_id),
        all_crises[0],
    )
    hedge = compute_auto_deleverage_hedge(
        normalized, notional, leverage, active_crisis.scenario_id
    )

    # 8. SABR IV Smile Multi-Tenor Surface
    iv_surface = build_sabr_smile_surface(
        request.sabr_atm_vol, request.sabr_skew, request.sabr_convexity
    )

    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    return RiskVarStressResponse(
        portfolio_notional_usd=round(notional, 2),
        gross_exposure_usd=round(gross_exposure, 2),
        horizon_days=horizon_days,
        leverage=round(leverage, 2),
        num_paths=num_paths,
        seed=seed,
        normalized_weights={sym: round(normalized[sym], 6) for sym in RISK_INSTRUMENT_IDS},
        portfolio_daily_vol_pct=round(portfolio_daily_vol * 100.0, 3),
        portfolio_horizon_vol_pct=round(portfolio_horizon_vol * 100.0, 3),
        parametric_var_95_usd=round(param_var_95, 2),
        parametric_var_95_pct=round((param_var_95 / notional) * 100.0, 2),
        parametric_var_99_usd=round(param_var_99, 2),
        parametric_var_99_pct=round((param_var_99 / notional) * 100.0, 2),
        parametric_cvar_99_usd=round(param_cvar_99, 2),
        parametric_cvar_99_pct=round((param_cvar_99 / notional) * 100.0, 2),
        mc_var_95_usd=round(mc_var_95, 2),
        mc_var_95_pct=round((mc_var_95 / notional) * 100.0, 2),
        mc_var_99_usd=round(mc_var_99, 2),
        mc_var_99_pct=round((mc_var_99 / notional) * 100.0, 2),
        mc_cvar_99_usd=round(mc_cvar_99, 2),
        mc_cvar_99_pct=round((mc_cvar_99 / notional) * 100.0, 2),
        maintenance_margin_usd=round(maintenance_margin, 2),
        margin_call_buffer_pct=round(margin_call_buffer_pct, 2),
        diversification_benefit_usd=round(div_benefit_usd, 2),
        diversification_benefit_pct=round(div_benefit_pct, 2),
        component_var=component_var,
        histogram=histogram,
        active_crisis=active_crisis,
        all_crises=all_crises,
        auto_deleverage_hedge=hedge,
        iv_smile_surface=iv_surface,
        cholesky_lower=[[round(v, 6) for v in row] for row in chol],
        execution_time_ms=round(max(0.01, elapsed_ms), 3),
    )
