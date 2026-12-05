from __future__ import annotations

import math
import time
from dataclasses import dataclass

from .models import (
    MarketSymbol,
    OptionLegItem,
    OptionsGreeksRequest,
    OptionsGreeksResponse,
    OptionStrategyId,
    PayoffPointItem,
    SingleOptionGreeksItem,
    SingleVenueBenchmarkItem,
    SmartRouteRequest,
    SmartRouteResponse,
    SorUrgency,
    SorVenueId,
    VenueAllocationItem,
)
from .quant_engine import MARKET_SPECS

INV_SQRT_2PI = 0.3989422804014327

# Abramowitz & Stegun 26.2.17 constants (max error < 7.5e-8)
AS_P = 0.2316419
AS_B1 = 0.31938153
AS_B2 = -0.356563782
AS_B3 = 1.781477937
AS_B4 = -1.821255978
AS_B5 = 1.330274429


def normal_pdf(x: float) -> float:
    return INV_SQRT_2PI * math.exp(-0.5 * x * x)


def normal_cdf(x: float) -> float:
    """Cumulative normal distribution N(x) via Abramowitz-Stegun 26.2.17 (<7.5e-8 precision)."""
    if not math.isfinite(x):
        return 1.0 if x > 0 else 0.0
    if x == 0.0:
        return 0.5
    ax = abs(x)
    if ax > 10.0:
        return 1.0 if x > 0 else 0.0
    t = 1.0 / (1.0 + AS_P * ax)
    poly = t * (AS_B1 + t * (AS_B2 + t * (AS_B3 + t * (AS_B4 + t * AS_B5))))
    cdf_pos = 1.0 - normal_pdf(ax) * poly
    return cdf_pos if x > 0 else 1.0 - cdf_pos


def calculate_black_scholes(
    spot: float,
    strike: float,
    dte_days: float,
    volatility: float,
    risk_free_rate: float,
    dividend_yield: float = 0.0,
) -> SingleOptionGreeksItem:
    s = max(1e-6, spot)
    k = max(1e-6, strike)
    t_yr = max(0.0, dte_days) / 365.0
    sigma = max(1e-4, volatility)
    r = risk_free_rate
    q = max(0.0, dividend_yield)

    if t_yr <= 1e-9:
        c_px = max(0.0, s - k)
        p_px = max(0.0, k - s)
        c_delta = 1.0 if s > k else (0.0 if s < k else 0.5)
        return SingleOptionGreeksItem(
            call_price=round(c_px, 10),
            put_price=round(p_px, 10),
            call_delta=c_delta,
            put_delta=c_delta - 1.0,
            gamma=0.0,
            vega=0.0,
            call_theta=0.0,
            put_theta=0.0,
            call_rho=0.0,
            put_rho=0.0,
            d1=10.0 if s > k else (-10.0 if s < k else 0.0),
            d2=10.0 if s > k else (-10.0 if s < k else 0.0),
            put_call_parity_residual=abs((c_px - p_px) - (s - k)),
        )

    sqrt_t = math.sqrt(t_yr)
    sigma_sqrt_t = sigma * sqrt_t
    d1 = (math.log(s / k) + (r - q + 0.5 * sigma * sigma) * t_yr) / sigma_sqrt_t
    d2 = d1 - sigma_sqrt_t

    disc = math.exp(-r * t_yr)
    disc_q = math.exp(-q * t_yr)
    nd1 = normal_cdf(d1)
    nd2 = normal_cdf(d2)
    n_neg_d1 = normal_cdf(-d1)
    n_neg_d2 = normal_cdf(-d2)
    pdf_d1 = normal_pdf(d1)

    call_price = max(0.0, s * disc_q * nd1 - k * disc * nd2)
    put_price = max(0.0, k * disc * n_neg_d2 - s * disc_q * n_neg_d1)

    call_delta = disc_q * nd1
    put_delta = disc_q * (nd1 - 1.0)
    gamma = (disc_q * pdf_d1) / (s * sigma_sqrt_t)
    vega = (s * disc_q * pdf_d1 * sqrt_t) / 100.0

    common_theta = -(s * disc_q * pdf_d1 * sigma) / (2.0 * sqrt_t)
    call_theta = (common_theta - r * k * disc * nd2 + q * s * disc_q * nd1) / 365.0
    put_theta = (common_theta + r * k * disc * n_neg_d2 - q * s * disc_q * n_neg_d1) / 365.0

    call_rho = (k * t_yr * disc * nd2) / 100.0
    put_rho = -(k * t_yr * disc * n_neg_d2) / 100.0

    parity_residual = abs((call_price - put_price) - (s * disc_q - k * disc))

    return SingleOptionGreeksItem(
        call_price=round(call_price, 10),
        put_price=round(put_price, 10),
        call_delta=round(call_delta, 10),
        put_delta=round(put_delta, 10),
        gamma=round(gamma, 10),
        vega=round(vega, 10),
        call_theta=round(call_theta, 10),
        put_theta=round(put_theta, 10),
        call_rho=round(call_rho, 10),
        put_rho=round(put_rho, 10),
        d1=round(d1, 8),
        d2=round(d2, 8),
        put_call_parity_residual=parity_residual,
    )


def compute_iv_smile(base_vol: float, strike: float, spot: float, dte_days: int) -> float:
    safe_base = max(0.05, min(2.0, base_vol))
    m = math.log(max(1e-6, strike) / max(1e-6, spot))
    if abs(m) < 1e-9:
        return safe_base
    dte = max(7, dte_days)
    term_factor = min(1.45, (30.0 / dte) ** 0.25)
    mult = 1.0 + (-0.24 * term_factor) * m + (0.85 * term_factor) * m * m
    return max(0.08, min(1.8, safe_base * max(0.72, mult)))


def _round_strike(raw: float, spot: float) -> float:
    if spot >= 20_000:
        return round(raw / 250.0) * 250.0
    if spot >= 1_000:
        return round(raw / 10.0) * 10.0
    if spot >= 100:
        return round(raw * 2.0) / 2.0
    return round(raw, 2)


def _eval_exp_pnl(legs: list[OptionLegItem], net_prem: float, terminal_spot: float) -> float:
    val = 0.0
    for leg in legs:
        sign = 1.0 if leg.side == "long" else -1.0
        intrinsic = (
            max(0.0, terminal_spot - leg.strike)
            if leg.option_type == "call"
            else max(0.0, leg.strike - terminal_spot)
        )
        val += sign * leg.qty * intrinsic
    return val - net_prem


def _eval_live_pnl(
    legs: list[OptionLegItem],
    net_prem: float,
    eval_spot: float,
    dte_days: float,
    risk_free_rate: float,
) -> float:
    val = 0.0
    for leg in legs:
        sign = 1.0 if leg.side == "long" else -1.0
        g = calculate_black_scholes(
            spot=eval_spot,
            strike=leg.strike,
            dte_days=dte_days,
            volatility=leg.implied_vol,
            risk_free_rate=risk_free_rate,
        )
        px = g.call_price if leg.option_type == "call" else g.put_price
        val += sign * leg.qty * px
    return val - net_prem


def run_options_greeks_engine(req: OptionsGreeksRequest) -> OptionsGreeksResponse:
    spot = req.spot
    strike = req.strike if req.strike is not None else spot
    single = calculate_black_scholes(
        spot=spot,
        strike=strike,
        dte_days=req.dte_days,
        volatility=req.volatility,
        risk_free_rate=req.risk_free_rate,
        dividend_yield=req.dividend_yield,
    )

    t_yr = req.dte_days / 365.0
    strategy: OptionStrategyId = req.strategy
    contracts = req.contracts

    drafts: list[tuple[str, str, str, str, float, bool]] = []
    if strategy == "long-call":
        drafts = [("leg-1", "Long ATM Call", "call", "long", strike, True)]
    elif strategy == "bull-call-spread":
        k_long = _round_strike(spot * 0.97, spot)
        k_short = max(k_long + max(1.0, spot * 0.02), _round_strike(spot * 1.06, spot))
        drafts = [
            ("leg-1", "Long Lower Call", "call", "long", k_long, False),
            ("leg-2", "Short Upper Call", "call", "short", k_short, False),
        ]
    elif strategy == "iron-condor":
        drafts = [
            ("leg-1", "Long Wing Put", "put", "long", _round_strike(spot * 0.88, spot), False),
            ("leg-2", "Short Body Put", "put", "short", _round_strike(spot * 0.94, spot), False),
            ("leg-3", "Short Body Call", "call", "short", _round_strike(spot * 1.06, spot), False),
            ("leg-4", "Long Wing Call", "call", "long", _round_strike(spot * 1.12, spot), False),
        ]
    else:  # delta-neutral-straddle
        dn_k = round(
            spot * math.exp((req.risk_free_rate + 0.5 * req.volatility * req.volatility) * t_yr),
            2 if spot >= 100 else 4,
        )
        drafts = [
            ("leg-1", "Long DN Call", "call", "long", dn_k, True),
            ("leg-2", "Long DN Put", "put", "long", dn_k, True),
        ]

    legs: list[OptionLegItem] = []
    net_prem = 0.0
    net_delta = 0.0
    net_gamma = 0.0
    net_vega = 0.0
    net_theta = 0.0
    net_rho = 0.0

    for lid, label, opt_type, side, leg_k, use_flat in drafts:
        iv = (
            req.volatility
            if use_flat
            else compute_iv_smile(req.volatility, leg_k, spot, req.dte_days)
        )
        g = calculate_black_scholes(
            spot=spot,
            strike=leg_k,
            dte_days=req.dte_days,
            volatility=iv,
            risk_free_rate=req.risk_free_rate,
        )
        sign = 1.0 if side == "long" else -1.0
        entry_px = g.call_price if opt_type == "call" else g.put_price
        delta = sign * contracts * (g.call_delta if opt_type == "call" else g.put_delta)
        gamma = sign * contracts * g.gamma
        vega = sign * contracts * g.vega
        theta = sign * contracts * (g.call_theta if opt_type == "call" else g.put_theta)
        rho = sign * contracts * (g.call_rho if opt_type == "call" else g.put_rho)

        net_prem += sign * contracts * entry_px
        net_delta += delta
        net_gamma += gamma
        net_vega += vega
        net_theta += theta
        net_rho += rho

        legs.append(
            OptionLegItem(
                id=lid,
                label=label,
                option_type=opt_type,  # type: ignore[arg-type]
                side=side,  # type: ignore[arg-type]
                strike=leg_k,
                qty=contracts,
                implied_vol=round(iv, 6),
                entry_price=round(entry_px, 4),
                delta=round(delta, 6),
                gamma=round(gamma, 8),
                vega=round(vega, 4),
                theta=round(theta, 4),
                rho=round(rho, 4),
            )
        )

    # Exact piecewise-linear extrema, breakevens & PoP
    unique_strikes = sorted({leg.strike for leg in legs})
    vertices = [0.0, *unique_strikes]
    v_pnls = [_eval_exp_pnl(legs, net_prem, v) for v in vertices]

    slope_inf = sum(
        (1.0 if leg.side == "long" else -1.0) * leg.qty
        for leg in legs
        if leg.option_type == "call"
    )
    max_profit: float | None = round(max(v_pnls), 2)
    max_loss: float | None = round(min(v_pnls), 2)
    if slope_inf > 1e-8:
        max_profit = None
    elif slope_inf < -1e-8:
        max_loss = None

    raw_be: list[float] = []
    for i in range(len(vertices) - 1):
        x1, x2 = vertices[i], vertices[i + 1]
        y1, y2 = v_pnls[i], v_pnls[i + 1]
        if abs(y1) < 1e-8 and x1 > 0:
            raw_be.append(x1)
        elif (y1 < 0 < y2) or (y1 > 0 > y2):
            root = x1 + (-y1 / (y2 - y1)) * (x2 - x1)
            if root > 0:
                raw_be.append(root)
    last_x, last_y = vertices[-1], v_pnls[-1]
    if abs(last_y) < 1e-8 and last_x > 0:
        raw_be.append(last_x)
    elif abs(slope_inf) > 1e-8:
        root = last_x - last_y / slope_inf
        if root > last_x:
            raw_be.append(root)

    raw_be.sort()
    breakevens: list[float] = []
    for b in raw_be:
        if not breakevens or abs(b - breakevens[-1]) > spot * 1e-5:
            breakevens.append(round(b, 2 if spot >= 100 else 4))

    sigma_sqrt_t = max(0.01, req.volatility) * math.sqrt(max(1.0 / 365.0, t_yr))
    drift = (req.risk_free_rate - 0.5 * req.volatility * req.volatility) * t_yr

    def _cdf_at(px: float) -> float:
        if px <= 0:
            return 0.0
        if not math.isfinite(px):
            return 1.0
        return normal_cdf((math.log(px / spot) - drift) / sigma_sqrt_t)

    split_pts = sorted({0.0, *unique_strikes, *breakevens})
    pop = 0.0
    for i, lo in enumerate(split_pts):
        hi = split_pts[i + 1] if i + 1 < len(split_pts) else math.inf
        probe = (lo + hi) * 0.5 if math.isfinite(hi) else lo + max(1.0, spot * 0.25)
        if _eval_exp_pnl(legs, net_prem, probe) > 0:
            pop += max(0.0, _cdf_at(hi) - _cdf_at(lo))

    min_s = spot * 0.74
    max_s = spot * 1.26
    step = (max_s - min_s) / (req.grid_points - 1)
    mid_dte = max(0.5, req.dte_days * 0.5)
    curve: list[PayoffPointItem] = []
    for idx in range(req.grid_points):
        s_val = min_s + idx * step
        curve.append(
            PayoffPointItem(
                spot=round(s_val, 2 if spot >= 100 else 4),
                expiration_pnl=round(_eval_exp_pnl(legs, net_prem, s_val), 2),
                t0_pnl=round(
                    _eval_live_pnl(legs, net_prem, s_val, req.dte_days, req.risk_free_rate),
                    2,
                ),
                mid_life_pnl=round(
                    _eval_live_pnl(legs, net_prem, s_val, mid_dte, req.risk_free_rate),
                    2,
                ),
            )
        )

    return OptionsGreeksResponse(
        spot=spot,
        strike=strike,
        dte_days=req.dte_days,
        volatility=req.volatility,
        risk_free_rate=req.risk_free_rate,
        strategy=strategy,
        contracts=contracts,
        single_option=single,
        legs=legs,
        net_premium_usd=round(net_prem, 2),
        net_delta=round(net_delta, 4),
        net_gamma=round(net_gamma, 6),
        net_vega=round(net_vega, 2),
        net_theta=round(net_theta, 2),
        net_rho=round(net_rho, 2),
        max_profit_usd=max_profit,
        max_loss_usd=max_loss,
        breakevens=breakevens,
        probability_of_profit_pct=round(max(0.0, min(100.0, pop * 100.0)), 1),
        payoff_curve=curve,
    )


# ---------------------------------------------------------------------------
# Multi-Venue Smart Order Router (KKT Convex Implementation Shortfall Minimizer)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SorVenueSpec:
    id: SorVenueId
    name: str
    venue_type: str
    available_depth_usd: float
    max_capacity_usd: float
    base_spread_bps: float
    maker_fee_bps: float
    taker_fee_bps: float
    impact_coeff_bps: float
    latency_ms: int


SOR_VENUE_SPECS: tuple[SorVenueSpec, ...] = (
    SorVenueSpec(
        id="binance-inst",
        name="Binance Institutional",
        venue_type="lit-cex",
        available_depth_usd=5_500_000.0,
        max_capacity_usd=15_000_000.0,
        base_spread_bps=1.2,
        maker_fee_bps=1.0,
        taker_fee_bps=2.5,
        impact_coeff_bps=9.5,
        latency_ms=14,
    ),
    SorVenueSpec(
        id="coinbase-prime",
        name="Coinbase Prime",
        venue_type="prime-ecn",
        available_depth_usd=4_200_000.0,
        max_capacity_usd=15_000_000.0,
        base_spread_bps=1.8,
        maker_fee_bps=1.4,
        taker_fee_bps=3.1,
        impact_coeff_bps=10.8,
        latency_ms=19,
    ),
    SorVenueSpec(
        id="cme-globex",
        name="CME Globex",
        venue_type="regulated-futures",
        available_depth_usd=4_800_000.0,
        max_capacity_usd=15_000_000.0,
        base_spread_bps=1.5,
        maker_fee_bps=0.8,
        taker_fee_bps=1.8,
        impact_coeff_bps=10.2,
        latency_ms=11,
    ),
    SorVenueSpec(
        id="vn30f1m-hose-dark",
        name="VN30F1M HOSE Dark Pool",
        venue_type="dark-pool",
        available_depth_usd=2_600_000.0,
        max_capacity_usd=3_200_000.0,
        base_spread_bps=0.0,
        maker_fee_bps=0.6,
        taker_fee_bps=1.2,
        impact_coeff_bps=7.4,
        latency_ms=8,
    ),
)

URGENCY_CONFIG: dict[SorUrgency, tuple[float, float, float]] = {
    "passive": (0.65, 0.65, 0.82),
    "balanced": (0.30, 1.00, 1.00),
    "aggressive": (0.00, 1.15, 1.28),
}


def run_smart_order_router_engine(req: SmartRouteRequest) -> SmartRouteResponse:
    t0 = time.perf_counter()
    spec = MARKET_SPECS[req.symbol]
    ref_price = req.reference_price if req.reference_price is not None else spec.base_price
    order_notional = req.order_notional_usd
    total_qty = order_notional / (ref_price * spec.contract_multiplier_usd)
    side_sign = 1.0 if req.side == "buy" else -1.0

    maker_share, spread_mult, impact_mult = URGENCY_CONFIG[req.urgency]
    liq_factor = max(0.55, min(1.45, spec.base_depth_usd / 4_800_000.0))

    models: list[dict[str, object]] = []
    for v in SOR_VENUE_SPECS:
        scaled_depth = v.available_depth_usd * liq_factor
        spread_bps = (v.base_spread_bps * 0.5) * spread_mult
        fee_bps = maker_share * v.maker_fee_bps + (1.0 - maker_share) * v.taker_fee_bps
        base_cost_bps = spread_bps + fee_bps
        impact_slope = (v.impact_coeff_bps * impact_mult) / scaled_depth
        cap = (
            v.max_capacity_usd * min(1.2, max(0.75, liq_factor))
            if v.venue_type == "dark-pool"
            else max(v.max_capacity_usd, order_notional * 1.25)
        )
        models.append(
            {
                "spec": v,
                "spread_bps": spread_bps,
                "fee_bps": fee_bps,
                "base_cost_bps": base_cost_bps,
                "impact_slope": impact_slope,
                "cap": cap,
            }
        )

    total_cap = sum(float(m["cap"]) for m in models)
    if total_cap < order_notional:
        scale = (order_notional * 1.05) / total_cap
        for m in models:
            m["cap"] = float(m["cap"]) * scale

    # Exact KKT convex water-filling binary search
    lo = min(float(m["base_cost_bps"]) for m in models)
    hi = (
        max(
            float(m["base_cost_bps"]) + 2.0 * float(m["impact_slope"]) * order_notional
            for m in models
        )
        + 1.0
    )

    def _alloc(lam: float) -> list[float]:
        out: list[float] = []
        for m in models:
            raw = (lam - float(m["base_cost_bps"])) / (2.0 * float(m["impact_slope"]))
            out.append(max(0.0, min(float(m["cap"]), raw)))
        return out

    for _ in range(90):
        mid = 0.5 * (lo + hi)
        if sum(_alloc(mid)) < order_notional:
            lo = mid
        else:
            hi = mid

    allocs = _alloc(0.5 * (lo + hi))
    alloc_sum = sum(allocs)
    if alloc_sum > 0 and abs(alloc_sum - order_notional) > 1e-6:
        corr = order_notional / alloc_sum
        allocs = [x * corr for x in allocs]

    w_spread = 0.0
    w_impact = 0.0
    w_fee = 0.0
    alloc_items: list[VenueAllocationItem] = []

    for m, x in zip(models, allocs):
        v = m["spec"]
        assert isinstance(v, SorVenueSpec)
        weight = x / order_notional
        spread_bps = float(m["spread_bps"])
        fee_bps = float(m["fee_bps"])
        impact_bps = float(m["impact_slope"]) * x
        venue_total_bps = spread_bps + fee_bps + impact_bps if x > 1e-6 else spread_bps + fee_bps
        venue_px = ref_price * (1.0 + (side_sign * venue_total_bps) / 10_000.0)

        w_spread += weight * spread_bps
        w_impact += weight * impact_bps
        w_fee += weight * fee_bps

        alloc_items.append(
            VenueAllocationItem(
                venue_id=v.id,
                venue_name=v.name,
                venue_type=v.venue_type,  # type: ignore[arg-type]
                allocated_notional_usd=round(x, 2),
                allocation_pct=round(weight * 100.0, 2),
                child_qty=round(x / (ref_price * spec.contract_multiplier_usd), 4),
                effective_fee_bps=round(fee_bps, 3),
                spread_cost_bps=round(spread_bps, 3),
                market_impact_bps=round(impact_bps, 3),
                total_venue_cost_bps=round(venue_total_bps, 3),
                venue_exec_price=round(venue_px, spec.price_decimals + 2),
                latency_ms=v.latency_ms,
            )
        )

    sor_total_bps = w_spread + w_impact + w_fee
    sor_total_usd = (order_notional * sor_total_bps) / 10_000.0
    sor_vwap = ref_price * (1.0 + (side_sign * sor_total_bps) / 10_000.0)

    benchmarks: list[SingleVenueBenchmarkItem] = []
    for m in models:
        v = m["spec"]
        assert isinstance(v, SorVenueSpec)
        cap = float(m["cap"])
        overflow = (
            ((order_notional - cap) / order_notional) * 8.5 if order_notional > cap else 0.0
        )
        imp = float(m["impact_slope"]) * order_notional + overflow
        tot_bps = float(m["spread_bps"]) + float(m["fee_bps"]) + imp
        tot_usd = (order_notional * tot_bps) / 10_000.0
        px = ref_price * (1.0 + (side_sign * tot_bps) / 10_000.0)
        benchmarks.append(
            SingleVenueBenchmarkItem(
                venue_id=v.id,
                venue_name=v.name,
                total_cost_bps=round(tot_bps, 3),
                spread_cost_bps=round(float(m["spread_bps"]), 3),
                market_impact_bps=round(imp, 3),
                fee_bps=round(float(m["fee_bps"]), 3),
                total_cost_usd=round(tot_usd, 2),
                exec_price=round(px, spec.price_decimals + 2),
            )
        )

    primary_id: SorVenueId = "binance-inst" if spec.asset_class == "crypto" else "cme-globex"
    baseline = next((b for b in benchmarks if b.venue_id == primary_id), benchmarks[0])
    best_single = min(benchmarks, key=lambda b: b.total_cost_bps)

    saved_bps = max(0.0, baseline.total_cost_bps - sor_total_bps)
    saved_usd = max(0.0, baseline.total_cost_usd - sor_total_usd)
    vs_best_bps = max(0.0, best_single.total_cost_bps - sor_total_bps)
    vs_best_usd = max(0.0, best_single.total_cost_usd - sor_total_usd)
    vwap_imp_abs = abs(baseline.exec_price - sor_vwap)

    elapsed_ms = max(0.02, (time.perf_counter() - t0) * 1000.0)

    return SmartRouteResponse(
        symbol=req.symbol,
        side=req.side,
        urgency=req.urgency,
        order_notional_usd=round(order_notional, 2),
        total_qty=round(total_qty, 4),
        reference_price=ref_price,
        sor_vwap_price=round(sor_vwap, spec.price_decimals + 2),
        sor_total_cost_bps=round(sor_total_bps, 3),
        sor_spread_cost_bps=round(w_spread, 3),
        sor_market_impact_bps=round(w_impact, 3),
        sor_fee_bps=round(w_fee, 3),
        sor_total_cost_usd=round(sor_total_usd, 2),
        single_venue_baseline=baseline,
        best_single_venue=best_single,
        all_single_venue_benchmarks=benchmarks,
        slippage_saved_bps=round(saved_bps, 3),
        dollar_saved_usd=round(saved_usd, 2),
        vs_best_single_saved_bps=round(vs_best_bps, 3),
        vs_best_single_saved_usd=round(vs_best_usd, 2),
        vwap_improvement_abs=round(vwap_imp_abs, spec.price_decimals + 2),
        vwap_improvement_bps=round(saved_bps, 3),
        allocations=alloc_items,
        execution_time_ms=round(elapsed_ms, 2),
    )
