"""GF-M57 frozen-formation residual-reversal research baseline; no order routing.

The legacy producer and its receipts remain unchanged. Reuse its OLS, residual
scoring and multiple-comparison arithmetic, with separately frozen inner/outer
universes, delayed fills and an explicit fixed-initial-capital notional ledger.
This is not a cointegration, crowding, calibrated execution or empirical study.
"""
import math
import re

from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from .strategy_common import bounded, index_range, cumulative, max_drawdown
from .stat_arb import _prices, returns, fit_names, weights_at, benjamini_hochberg, CONTROLS

VERSION = "stat-arb-causal-1.0.0"
MAX_WORK = 2_000_000


def formation_names(rets, start, end):
    """Membership uses only returns in [start, end), never evaluation availability."""
    return sorted(k for k in rets if all(rets[k][t] is not None for t in range(max(start, 1), end)))


def diagnostics(values, periods):
    n = len(values)
    mean = sum(values) / n if n else None
    sd = math.sqrt(sum((x - mean) ** 2 for x in values) / (n - 1)) if n > 1 else None
    return {"observations": n, "netPnlFractionOfInitialCapital": sum(values),
            "sampleMeanPerBar": mean, "sampleStdPerBar": sd,
            "annualizedVolatilityIIDDiagnostic": None if sd is None else sd * math.sqrt(periods),
            "annualizedSharpeToZeroIIDDiagnostic": None if sd is None or sd == 0 else mean / sd * math.sqrt(periods),
            "maxDrawdownFractionOfInitialCapital": max_drawdown(cumulative(values))}


def simulate_causal(fits, rets, market, delist, borrow_available, start, end, window,
                    threshold, delay, cost, borrow, max_weight, max_beta, funding=0.0):
    """Target w at fill t from close t-delay; earn r[t+1], then terminally unwind.

    All exposures and costs are fractions of fixed initial gross capital. Carried
    exposures drift with prices before the next rebalance. Delistings settle at
    the supplied return; their settlement has no additional transaction fee.
    """
    carried, rows = {}, []
    for t in range(start, end - 1):
        decision = t - delay
        desired = weights_at(decision, fits, rets, market, window, threshold) if decision >= start else {}
        desired = {k: w for k, w in desired.items() if w != 0}
        missing = sorted(k for k in desired if rets[k][t] is None)
        unavailable = sorted(k for k, w in desired.items() if w < 0 and not borrow_available[k][t])
        desired_beta = sum(desired[k] * fits[k]["beta"] for k in sorted(desired))
        reason = "awaiting_delayed_signal" if decision < start else "no_two_sided_signal" if not desired else None
        if missing:
            reason = "fill_price_unavailable"
        elif unavailable:
            reason = "short_borrow_unavailable"
        elif desired and max(abs(w) for w in desired.values()) > max_weight + 1e-12:
            reason = "name_exposure_limit"
        elif abs(desired_beta) > max_beta + 1e-12:
            reason = "beta_exposure_limit"
        weights = desired if reason is None else {}
        if abs(sum(weights.values())) > 1e-12 or (weights and abs(sum(abs(w) for w in weights.values()) - 1) > 1e-12):
            raise NumericalError("WEIGHT_IDENTITY", "weights")
        rebalance = sum(abs(weights.get(k, 0) - carried.get(k, 0)) for k in sorted(set(weights) | set(carried)))
        pnl, closing, delisted = 0.0, {}, []
        for k in sorted(weights):
            r = rets[k][t + 1]
            if r is None:
                r = delist[k]
                if r is None:
                    raise NumericalError("DELISTING_RETURN_REQUIRED", "assets.delistingReturn")
                delisted.append(k)
            else:
                closing[k] = weights[k] * (1 + r)
            pnl += weights[k] * r
        # Last observed close liquidates the drifted surviving exposures, not the entry weights.
        unwind = sum(abs(v) for v in closing.values()) if t == end - 2 else 0.0
        transaction = cost * (rebalance + unwind)
        borrow_cost = borrow * sum(-w for w in weights.values() if w < 0)
        funding_cost = funding * sum(w for w in weights.values() if w > 0)
        rows.append({"fillBar": t, "decisionBar": decision if decision >= start else None,
                     "returnEndBar": t + 1, "weights": weights, "closingExposuresBeforeUnwind": closing,
                     "reason": reason, "unavailablePriceIds": missing, "unavailableBorrowIds": unavailable,
                     "grossPnl": pnl, "rebalanceTurnover": rebalance, "terminalTurnover": unwind,
                     "turnover": rebalance + unwind, "transactionCost": transaction, "borrowCost": borrow_cost, "fundingCost": funding_cost,
                     "netPnl": pnl - transaction - borrow_cost - funding_cost,
                     "betaExposure": sum(weights[k] * fits[k]["beta"] for k in sorted(weights)),
                     "netExposure": sum(weights.values()), "grossExposure": sum(abs(w) for w in weights.values()),
                     "delistedIds": delisted})
        carried = {} if t == end - 2 else closing
    return rows


def stat_arb_causal(c):
    fields(c, "currency priceConvention market assets folds signalBars thresholdCandidates innerValidationBars fillDelayBars costPerTurnover borrowPerBar fundingPerBar multipleTesting maxAbsWeight maxAbsBetaExposure annualizationPeriods requestedAssurance", "statArbCausal")
    meta = metadata(c, "GF-M57", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    if not isinstance(c["currency"], str) or not re.fullmatch("[A-Z]{3}", c["currency"]):
        raise NumericalError("INVALID_CURRENCY", "currency")
    if c["priceConvention"] != "caller_supplied_adjusted_prices_same_currency":
        raise NumericalError("PRICE_CONVENTION", "priceConvention")
    if not isinstance(c["market"], list) or not 30 <= len(c["market"]) <= 10000:
        raise NumericalError("SERIES_LENGTH", "market")
    n = len(c["market"])
    market = returns(_prices(c["market"], "market", n))
    if None in market[1:]:
        raise NumericalError("MARKET_GAP", "market")
    if not isinstance(c["assets"], list) or not 3 <= len(c["assets"]) <= 200:
        raise NumericalError("ASSET_COUNT", "assets")
    rets, delist, availability = {}, {}, {}
    for a in c["assets"]:
        fields(a, "id prices delistingReturn borrowAvailable", "assets")
        aid = identity(a["id"], "assets.id")
        if aid in rets:
            raise NumericalError("DUPLICATE_ID", "assets.id")
        prices = _prices(a["prices"], "assets.prices", n)
        if prices[0] is None:
            raise NumericalError("LISTING_AFTER_START_NOT_SUPPORTED", "assets.prices")
        if None in prices and a["delistingReturn"] is None:
            raise NumericalError("DELISTING_RETURN_REQUIRED", "assets.delistingReturn")
        if not isinstance(a["borrowAvailable"], list) or len(a["borrowAvailable"]) != n or any(type(v) is not bool for v in a["borrowAvailable"]):
            raise NumericalError("BORROW_AVAILABILITY", "assets.borrowAvailable")
        rets[aid], availability[aid] = returns(prices), a["borrowAvailable"]
        delist[aid] = None if a["delistingReturn"] is None else bounded(a["delistingReturn"], "assets.delistingReturn", -1, 10)
    window = integer(c["signalBars"], 1, 60, "signalBars")
    delay = integer(c["fillDelayBars"], 1, 20, "fillDelayBars")
    if not isinstance(c["thresholdCandidates"], list) or not 1 <= len(c["thresholdCandidates"]) <= 10:
        raise NumericalError("CANDIDATE_COUNT", "thresholdCandidates")
    candidates = [bounded(v, "thresholdCandidates", 0, 10) for v in c["thresholdCandidates"]]
    if len(set(candidates)) != len(candidates):
        raise NumericalError("DUPLICATE_THRESHOLD", "thresholdCandidates")
    inner = integer(c["innerValidationBars"], 5, 5000, "innerValidationBars")
    cost = bounded(c["costPerTurnover"], "costPerTurnover", 0, .1)
    borrow = bounded(c["borrowPerBar"], "borrowPerBar", 0, .01)
    funding = bounded(c["fundingPerBar"], "fundingPerBar", 0, .01)
    max_weight = bounded(c["maxAbsWeight"], "maxAbsWeight", 0, 1, open_lower=True)
    max_beta = bounded(c["maxAbsBetaExposure"], "maxAbsBetaExposure", 0, 10)
    periods = integer(c["annualizationPeriods"], 1, 1_000_000, "annualizationPeriods")
    fields(c["multipleTesting"], "alpha control", "multipleTesting")
    alpha = bounded(c["multipleTesting"]["alpha"], "multipleTesting.alpha", 0, .5, open_lower=True)
    control = c["multipleTesting"]["control"]
    if control not in CONTROLS:
        raise NumericalError("MULTIPLE_TESTING_CONTROL", "multipleTesting.control")
    if not isinstance(c["folds"], list) or not 1 <= len(c["folds"]) <= 20:
        raise NumericalError("FOLD_COUNT", "folds")
    ranges, previous_end, work = [], 0, 0
    for f in c["folds"]:
        fields(f, "train test", "folds")
        for key in ("train", "test"):
            fields(f[key], "start end", "folds." + key)
        a, b = index_range(f["train"], n, "folds.train")
        u, v = index_range(f["test"], n, "folds.test")
        if u < b or u < previous_end:
            raise NumericalError("TRAIN_TEST_OVERLAP", "folds")
        if b - a <= inner + 10 or v - u <= delay + 1 or inner <= delay + 1 or a < window:
            raise NumericalError("FOLD_TOO_SHORT", "folds")
        previous_end = v
        ranges.append((a, b, u, v))
        work += len(rets) * (2 * (b - a) + window * (len(candidates) * inner + 3 * (v - u)))
    if work > MAX_WORK:
        raise NumericalError("REPLAY_WORK_BOUND", "folds")
    folds = []
    for a, b, u, v in ranges:
        inner_names = formation_names(rets, a, b - inner)
        inner_fits = fit_names(inner_names, rets, market, a, b - inner)
        def simulate(fits, start, end, threshold):
            return simulate_causal(fits, rets, market, delist, availability, start, end, window, threshold,
                                   delay, cost, borrow, max_weight, max_beta, funding)
        scores = []
        for threshold in candidates:
            rows = simulate(inner_fits, b - inner, b, threshold)
            scores.append({"threshold": threshold, "validationNetPnl": sum(r["netPnl"] for r in rows)})
        selected = max(scores, key=lambda x: (x["validationNetPnl"], -x["threshold"]))["threshold"]
        outer_names = formation_names(rets, a, b)
        fits = fit_names(outer_names, rets, market, a, b)
        ordered = sorted(fits)
        p = [fits[k]["pValueMeanReversion"] for k in ordered]
        universes = {"none": ordered,
                     "bonferroni": [k for k in ordered if fits[k]["pValueMeanReversion"] <= alpha / max(1, len(ordered))],
                     "benjamini_hochberg": [ordered[i] for i in sorted(benjamini_hochberg(p, alpha))]}
        sensitivities, selected_rows = {}, []
        for name, universe in universes.items():
            rows = simulate({k: fits[k] for k in universe}, u, v, selected)
            sensitivities[name] = {"candidateCount": len(universe), "metrics": diagnostics([r["netPnl"] for r in rows], periods),
                                   "turnover": sum(r["turnover"] for r in rows)}
            if name == control:
                selected_rows = rows
        folds.append({"train": [a, b], "innerTrain": [a, b - inner], "innerValidation": [b - inner, b], "test": [u, v],
                      "innerFormationNames": inner_names, "outerFormationNames": outer_names,
                      "innerFits": inner_fits, "fits": fits, "candidateScores": scores, "selectedThreshold": selected,
                      "multipleTestingSensitivity": sensitivities, "rows": selected_rows})
    all_rows = [r for f in folds for r in f["rows"]]
    return {**meta, "computationStatus": "computed_provisional", "executionStatus": "simulated_only",
            "method": "frozen_formation_delayed_residual_reversal", "currency": c["currency"],
            "separation": {"universeAndFits": "each_training_prefix_only", "thresholdSelection": "inner_validation_inside_train",
                           "fillDelayBars": delay, "annualizationPeriods": periods},
            "units": {"prices": "common_currency_per_asset_unit", "exposures": "fraction_of_fixed_initial_gross_capital",
                      "pnlAndCosts": "fraction_of_fixed_initial_gross_capital", "turnover": "traded_notional_over_fixed_initial_gross_capital"},
            "folds": folds, "summary": {**diagnostics([r["netPnl"] for r in all_rows], periods),
                "grossPnl": sum(r["grossPnl"] for r in all_rows), "transactionCost": sum(r["transactionCost"] for r in all_rows),
                "borrowCost": sum(r["borrowCost"] for r in all_rows), "fundingCost": sum(r["fundingCost"] for r in all_rows),
                "turnover": sum(r["turnover"] for r in all_rows)},
            "permittedUse": "research_simulation_only", "crowding": {"status": "unavailable", "reason": "no_observed_crowding_source"},
            "limitations": ["Caller-supplied price adjustments, bar ordering, borrow and fees; no rights or point-in-time source verification.",
                "Residual reversal baseline, not cointegration or demonstrated arbitrage; estimated beta need not be zero.",
                "Full basket fills at supplied closes after a fixed delay; no queue, partial-fill, impact or margin model.",
                "Declared constant long funding and short borrow fees per bar; no short-proceeds rebate, dynamic rates or financing availability model.",
                "Fixed-initial-capital additive PnL, not a compounded equity return; delisting settlement has no additional fee.",
                "Normal-approximation residual p-values are diagnostics; BH assumptions and false-discovery calibration are unverified.",
                "Annualized IID diagnostics assume zero serial correlation and zero reference return; no significance or profitability claim.",
                "GF-M57 empirical experiment not_run; complete-workload proof unsupported."]}
