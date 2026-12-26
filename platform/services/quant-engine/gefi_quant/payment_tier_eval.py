"""GF-M14 replay evaluation of fee-tier route recommendations against a direct-route baseline.

`payment_router.evaluate_routes` accepts only flat-fee hops, and reads its baseline from the same bounded search as the
recommendation: when maxPaths stops that search, a direct route it never reached is reported as unavailable. Here

- cases are routed by payment-router-fee-tiers-1.0.0, unchanged;
- the direct baseline has its own search over every single-hop path, so it never depends on maxPaths;
- cases whose search was cut short are labelled and summarised apart from complete ones, never pooled with them.

Research replay only: no payment is authorised, initiated or transmitted.
"""
from copy import deepcopy
from fractions import Fraction as F

from . import payment_router as base
from . import payment_router_tiers as tiers
from .reference_common import NumericalError, blocked, fields, identity, metadata, nonnegative, ratio

VERSION = "payment-tier-route-eval-1.0.0"
MODEL = base.MODEL
MAX_CASES = 200
SEARCHES = ("complete", "truncated")
RULES = {
    "routing": "every case is routed by payment-router-fee-tiers-1.0.0 with its own maxHops, maxPaths and objective",
    "baseline": "best feasible route among all single-hop paths, from a separate search that maxPaths does not limit; "
                "cheapest_direct orders by (cost, arrival, routeId), fastest_direct by (arrival, cost, routeId)",
    "routeStatus": "recommended; no_feasible_route when a complete search found none; undetermined_search_truncated "
                   "when a truncated search found none",
    "savingsDestinationMinor": "chosen landed - baseline landed, only when both exist (positive = chosen delivers more)",
    "arrivalAdvanceMinutes": "baseline arrival - chosen arrival (positive = chosen earlier)",
    "landedErrorMinor": "predicted landed - observed landed, only for an observation of the chosen route",
    "settlementErrorSeconds": "observed arrival - predicted arrival, exact (positive = late)",
    "settlementErrorMinutes": "settlementErrorSeconds / 60 truncated toward zero, so a difference under a minute is 0 "
                              "whether early or late; meanLatenessMinutes uses the exact seconds",
    "aggregation": "by destination currency and by complete or truncated search; amounts are never converted or pooled "
                   "across either",
}
LIMITATIONS = [*tiers.LIMITATIONS,
               "Replay cases and observations are caller-supplied; no predictive or savings claim is made beyond them.",
               "In a truncated case the chosen route is the best of the paths searched, which may not be the best route."]


def _error(code, field):
    raise NumericalError(code, field)


def _ranked(cfg, objective):
    paths, complete = base._paths(cfg)
    feasible = [route for route, ok in (tiers._evaluate(cfg, path) for path in paths) if ok]
    return sorted(feasible, key=base._key(objective)), len(paths), complete


def _route(cfg, objective, field):
    """_ranked, with the router's calendar overflow as a typed refusal: an arrival after 9999-12-31 has no date."""
    try:
        return _ranked(cfg, objective)
    except OverflowError as error:
        raise NumericalError("DATE_RANGE", field) from error


def _mean(values):
    return ratio(F(sum(values), len(values))) if values else None


def _observe(row, observed, chosen, request, field):
    if observed is None:
        return
    fields(observed, "routeId landedAmountMinor arrivedAt", field)
    if not isinstance(observed["routeId"], str):
        _error("INVALID_ID", field + ".routeId")
    landed = nonnegative(observed["landedAmountMinor"], field + ".landedAmountMinor")
    arrived = base.instant(observed["arrivedAt"], field + ".arrivedAt")
    if arrived < request:
        _error("ARRIVAL_BEFORE_REQUEST", field + ".arrivedAt")
    if chosen is None or observed["routeId"] != chosen["routeId"]:
        row["observation"] = "observation_route_mismatch_excluded"
        return
    seconds = int((arrived - chosen["_t"]).total_seconds())
    row.update(observation="matched", landedErrorMinor=str(int(chosen["landedAmountMinor"]) - landed),
               settlementErrorSeconds=seconds, settlementErrorMinutes=int(F(seconds, 60)))


def _summary(rows):
    def values(key):
        return [int(r[key]) for r in rows if r[key] is not None]

    savings, errors, lateness = values("savingsDestinationMinor"), values("landedErrorMinor"), values("settlementErrorSeconds")
    n = len(rows)
    return {
        "cases": n, "recommended": sum(r["routeStatus"] == "recommended" for r in rows),
        "baselineAvailable": sum(r["baselineRouteId"] is not None for r in rows),
        "recommendedRate": ratio(F(sum(r["routeStatus"] == "recommended" for r in rows), n)),
        "baselineAvailableRate": ratio(F(sum(r["baselineRouteId"] is not None for r in rows), n)),
        "directRouteMissedBySearch": sum(r["directRouteMissedBySearch"] for r in rows),
        "comparableCases": len(savings), "meanSavingsDestinationMinor": _mean(savings),
        "casesChosenDeliversMore": sum(s > 0 for s in savings), "casesEqual": sum(s == 0 for s in savings),
        "casesChosenDeliversLess": sum(s < 0 for s in savings),
        "meanArrivalAdvanceMinutes": _mean(values("arrivalAdvanceMinutes")),
        "observedCases": len(errors), "meanLandedErrorMinor": _mean(errors),
        "meanAbsoluteLandedErrorMinor": _mean([abs(e) for e in errors]),
        "meanLatenessMinutes": _mean([F(max(0, s), 60) for s in lateness])}


def evaluate_tier_routes(c):
    fields(c, "cases baseline requestedAssurance", "evaluateTierRoutes")
    meta = metadata(c, MODEL, VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    if c["baseline"] not in base.BASELINES:
        _error("BASELINE_POLICY", "baseline")
    if not isinstance(c["cases"], list) or not 1 <= len(c["cases"]) <= MAX_CASES:
        _error("CASE_COUNT", "cases")
    direct_order = "min_cost" if c["baseline"] == "cheapest_direct" else "earliest_arrival"
    rows, seen, groups = [], set(), {}
    for i, case in enumerate(c["cases"]):
        at = f"cases[{i}]"
        fields(case, "caseId router observed", at)
        if identity(case["caseId"], at + ".caseId") in seen:
            _error("DUPLICATE_CASE_ID", at + ".caseId")
        seen.add(case["caseId"])
        if not isinstance(case["router"], dict) or case["router"].get("requestedAssurance") != "none":
            _error("ASSURANCE_POLICY", at + ".router.requestedAssurance")
        cfg = tiers._config(deepcopy(case["router"]))
        when = at + ".router.payment.requestTime"
        feasible, searched, complete = _route(cfg, cfg["objective"], when)
        # At most 500 hops are admitted, so 10000 one-hop paths is always a complete direct search.
        direct, _, _ = _route({**cfg, "search": {"maxHops": 1, "maxPaths": 10000}}, direct_order, when)
        chosen, baseline = feasible[0] if feasible else None, direct[0] if direct else None
        found = {r["routeId"] for r in feasible}
        row = {
            "caseId": case["caseId"], "destinationCurrency": cfg["payment"]["destinationCurrency"],
            "search": SEARCHES[not complete], "candidatesEvaluated": searched,
            "routeStatus": "recommended" if chosen else "no_feasible_route" if complete else "undetermined_search_truncated",
            "chosenRouteId": chosen["routeId"] if chosen else None,
            "baselineRouteId": baseline["routeId"] if baseline else None,
            "directRouteMissedBySearch": any(r["routeId"] not in found for r in direct),
            "savingsDestinationMinor": None, "arrivalAdvanceMinutes": None, "observation": "none",
            "landedErrorMinor": None, "settlementErrorSeconds": None, "settlementErrorMinutes": None}
        if chosen and baseline:
            row["savingsDestinationMinor"] = str(int(chosen["landedAmountMinor"]) - int(baseline["landedAmountMinor"]))
            row["arrivalAdvanceMinutes"] = int((baseline["_t"] - chosen["_t"]).total_seconds() // 60)
        _observe(row, case["observed"], chosen, cfg["payment"]["request"], at + ".observed")
        rows.append(row)
        groups.setdefault(row["destinationCurrency"], {s: [] for s in SEARCHES})[row["search"]].append(row)
    return {**meta, "computationStatus": "computed_provisional", "paymentInitiation": "not_supported_recommendation_only",
            "routerVersion": tiers.VERSION, "baseline": c["baseline"], "units": dict(tiers.UNITS), "rules": dict(RULES),
            "cases": rows,
            "byDestinationCurrency": {k: {s: _summary(g[s]) if g[s] else None for s in SEARCHES}
                                      for k, g in sorted(groups.items())},
            "thresholds": "none_declared: metrics are descriptive only", "limitations": list(LIMITATIONS)}
