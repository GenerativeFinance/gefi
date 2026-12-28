"""GF-M02 weight-change attribution between two complete optimiser inputs.

The unchanged portfolio-optimiser-1.0.0 is solved for each of the 16 mixes of
old and new input groups. Shapley averaging over all orders of change then
splits every weight change exactly. Feasibility depends only on the constraints
group, so if both inputs have a feasible portfolio every mix has one. If either
input has none, the split is reported as unavailable.
"""
from fractions import Fraction as F
from itertools import combinations
from math import factorial

from .cash import NumericalError, day
from .portfolio_optimiser import portfolio_optimiser
from .reference_common import blocked, fields, metadata, ratio

VERSION = "portfolio-change-attribution-1.0.0"
GROUPS = ("forecast", "covariance", "constraints", "objective")
MARKET = {"forecast": ("expectedReturns", "expectedReturnsSourceId"),
          "covariance": ("covariance", "covarianceAsOfDate", "covarianceSourceId", "ridge")}
TOP = {"constraints": ("limits",), "objective": ("objective", "riskAversion")}
SHARED = ("currency", "minorDigits", "period", "covariancePeriod", "returnUnit", "covarianceUnit", "assetIds",
          "assetCurrencies", "covarianceAssetIds")


def _fraction(value):
    return F(int(value["numerator"]), int(value["denominator"]))


def _solve(config):
    result = portfolio_optimiser(config)
    if result["computationStatus"] != "optimal":
        return None, []
    return ([_fraction(row["weight"]) for row in result["weights"]],
            [row["id"] for row in result["constraintReport"] if row["binding"]])


def attribute_weight_change(config):
    fields(config, "before after requestedAssurance", "attribution")
    meta = metadata(config, "GF-M02", VERSION)
    if config["requestedAssurance"] == "proof_required":
        return blocked(meta)
    before, after = config["before"], config["after"]
    for name in ("before", "after"):
        if not isinstance(config[name], dict) or config[name].get("requestedAssurance") != "none":
            raise NumericalError("ASSURANCE_POLICY", name + ".requestedAssurance")
    base = {frozenset(): _solve(before), frozenset(GROUPS): _solve(after)}  # validates both inputs
    old, new = before["market"], after["market"]
    for key in SHARED:
        if old[key] != new[key]:
            raise NumericalError("INCOMPARABLE_INPUTS", key)
    if day(old["asOfDate"], "asOfDate") > day(new["asOfDate"], "asOfDate"):
        raise NumericalError("CHANGE_ORDER", "asOfDate")

    changed = [group for group in GROUPS
               if any(old[k] != new[k] for k in MARKET.get(group, ()))
               or any(before[k] != after[k] for k in TOP.get(group, ()))]

    def mixed(chosen):
        market, top = dict(new), dict(after)
        for group in GROUPS:
            if group not in chosen:
                market.update({k: old[k] for k in MARKET.get(group, ())})
                top.update({k: before[k] for k in TOP.get(group, ())})
        return {**top, "market": market}

    infeasible = [name for name, key in (("before", frozenset()), ("after", frozenset(GROUPS))) if base[key][0] is None]
    solved = {}
    for size in range(len(changed) + 1) if not infeasible else ():
        for subset in combinations(changed, size):
            chosen = frozenset(subset)
            solved[chosen] = (base[frozenset()] if not chosen else base[frozenset(GROUPS)] if size == len(changed)
                              else _solve(mixed(chosen)))
    first, last = base[frozenset()], base[frozenset(GROUPS)]
    common = {**meta, "comparedModelVersion": "portfolio-optimiser-1.0.0", "currency": new["currency"],
              "period": dict(new["period"]), "changedInputGroups": changed, "portfoliosSolved": len(solved) or len(base),
              "method": "shapley_average_over_all_orders_of_input_change",
              "bindingBefore": first[1], "bindingAfter": last[1],
              "bindingAdded": sorted(set(last[1]) - set(first[1])), "bindingRemoved": sorted(set(first[1]) - set(last[1])),
              "limitations": ["an investor view is not a separate input; its effect appears under forecast or covariance",
                              "current weights and the turnover limit belong to the constraints group",
                              "tied optima follow the optimiser's lexicographic weight policy",
                              "describes this optimiser's response to its inputs, not market causes"]}
    if infeasible:
        return {**common, "computationStatus": "unavailable", "reason": "infeasible_constraints",
                "infeasibleInputs": infeasible, "assets": None}

    n = len(changed)
    rows = []
    for i, asset in enumerate(new["assetIds"]):
        effects, alone = {}, {}
        for group in changed:
            others = [g for g in changed if g != group]
            effects[group] = sum((F(factorial(size) * factorial(n - size - 1), factorial(n))
                                  * (solved[frozenset(s) | {group}][0][i] - solved[frozenset(s)][0][i])
                                  for size in range(n) for s in combinations(others, size)), F(0))
            alone[group] = solved[frozenset({group})][0][i] - first[0][i]
        change = last[0][i] - first[0][i]
        if sum(effects.values(), F(0)) != change:
            raise NumericalError("ATTRIBUTION_RECONCILIATION", asset)
        rows.append({"assetId": asset, "weightBefore": ratio(first[0][i]), "weightAfter": ratio(last[0][i]),
                     "weightChange": ratio(change),
                     "contributions": {group: ratio(value) for group, value in effects.items()},
                     "changeIfOnlyThisInputMoved": {group: ratio(value) for group, value in alone.items()},
                     "residual": ratio(0)})
    return {**common, "computationStatus": "computed_provisional", "assets": rows}
