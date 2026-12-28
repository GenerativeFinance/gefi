"""GF-M67 multifactor-ranking-1.1.0: equal factor values in a group always score zero (#179).

In 1.0.0 the mean of equal values could differ from the value in its last binary digit. The spread was then not exactly
zero, and every score in the group became -1 or +1. Only `normalise` differs from 1.0.0, which stays unchanged.

Normalisation and weighted aggregation of caller-supplied factor observations.
Only observations published on or before the as-of date are visible. Scores
are dimensionless weighted z-score sums; ranks are ordinal positions and are
never labelled as probabilities.
"""
from copy import deepcopy
from fractions import Fraction
import math

from .ranking_eval import competition_ranks, quantile_spread, spearman
from .reference_common import NumericalError, blocked, day, decimal, fields, identity, integer, metadata, ratio

VERSION = "multifactor-ranking-1.1.0"
LIMITATIONS = [
    "scores are relative to the supplied universe, normalisation policy and approved weights; they are not return probabilities",
    "point-in-time correctness depends on caller-declared publication dates; their authenticity is not verified",
    "evaluation metrics use supplied realised outcomes and are research diagnostics, not investment-utility evidence",
]


def _quantile(sorted_values, q):
    """Linear interpolation between order statistics (Hyndman-Fan type 7)."""
    if len(sorted_values) == 1:
        return sorted_values[0]
    h = (len(sorted_values) - 1) * q
    lo = math.floor(h)
    hi = min(lo + 1, len(sorted_values) - 1)
    return sorted_values[lo] + (h - lo) * (sorted_values[hi] - sorted_values[lo])


def normalise(values, lower_q, upper_q):
    """Winsorise at the policy quantiles, then population z-score."""
    ordered = sorted(values.values())
    lo, hi = _quantile(ordered, lower_q), _quantile(ordered, upper_q)
    clipped = {k: min(max(v, lo), hi) for k, v in values.items()}
    smallest, largest = min(clipped.values()), max(clipped.values())
    equal = smallest == largest
    mean = smallest if equal else math.fsum(clipped.values()) / len(clipped)
    sd = 0.0 if equal else math.sqrt(math.fsum((v - mean) ** 2 for v in clipped.values()) / len(clipped))
    z = {k: 0.0 if equal else (v - mean) / sd for k, v in clipped.items()}
    return z, {"lowerClip": lo, "upperClip": hi, "mean": mean, "standardDeviation": sd, "degenerate": equal,
               "clippedCount": sum(clipped[k] != values[k] for k in values)}


def multifactor_ranking(c):
    if not isinstance(c, dict):
        raise NumericalError("INPUT_FIELDS", "multifactor_ranking")
    meta = metadata(c, "GF-M67", VERSION)
    if c.get("requestedAssurance") == "proof_required":
        return blocked(meta)
    fields(c, "asOfDate universe factors weightsApprovedBy policy observations evaluation requestedAssurance", "multifactor_ranking")
    as_of = day(c["asOfDate"], "asOfDate")
    identity(c["weightsApprovedBy"], "weightsApprovedBy")
    pol = c["policy"]
    fields(pol, "winsorizeLowerQuantile winsorizeUpperQuantile standardization sectorNeutral minimumFactorCoverage missingPolicy maxObservationAgeDays", "policy")
    lower_q, upper_q = float(decimal(pol["winsorizeLowerQuantile"], "winsorizeLowerQuantile")), float(decimal(pol["winsorizeUpperQuantile"], "winsorizeUpperQuantile"))
    if not 0 <= lower_q < upper_q <= 1 or pol["standardization"] != "population_zscore" or type(pol["sectorNeutral"]) is not bool:
        raise NumericalError("POLICY_DOMAIN", "policy")
    if pol["missingPolicy"] not in ("renormalize_available_weights", "exclude_security"):
        raise NumericalError("POLICY_DOMAIN", "policy.missingPolicy")
    max_age = integer(pol["maxObservationAgeDays"], 1, 3660, "maxObservationAgeDays")
    if not isinstance(c["factors"], list) or not 1 <= len(c["factors"]) <= 16:
        raise NumericalError("FACTOR_LIMIT", "factors")
    factors, total = {}, Fraction(0)
    for f in c["factors"]:
        fields(f, "id direction weight", "factors")
        identity(f["id"], "factors.id")
        if f["id"] in factors or f["direction"] not in ("higher_better", "lower_better"):
            raise NumericalError("FACTOR_DOMAIN", "factors")
        w = decimal(f["weight"], "factors.weight")
        if w < 0:
            raise NumericalError("FACTOR_DOMAIN", "factors.weight")
        factors[f["id"]] = {"sign": 1 if f["direction"] == "higher_better" else -1, "weight": w}
        total += w
    if total != 1:
        raise NumericalError("WEIGHTS_NOT_NORMALISED", "factors.weight")
    coverage_min = integer(pol["minimumFactorCoverage"], 1, len(factors), "minimumFactorCoverage")
    if not isinstance(c["universe"], list) or not 2 <= len(c["universe"]) <= 5_000:
        raise NumericalError("UNIVERSE_LIMIT", "universe")
    universe, excluded = {}, []
    for s in c["universe"]:
        fields(s, "id sector eligibleFrom eligibleTo", "universe")
        identity(s["id"], "universe.id"); identity(s["sector"], "universe.sector")
        if s["id"] in universe or any(e["id"] == s["id"] for e in excluded):
            raise NumericalError("DUPLICATE_ID", "universe.id")
        start = day(s["eligibleFrom"], "universe.eligibleFrom")
        end = None if s["eligibleTo"] is None else day(s["eligibleTo"], "universe.eligibleTo")
        if start <= as_of and (end is None or as_of < end):
            universe[s["id"]] = s["sector"]
        else:
            excluded.append({"id": s["id"], "reason": "not_in_point_in_time_universe"})
    if not isinstance(c["observations"], list) or len(c["observations"]) > 100_000:
        raise NumericalError("OBSERVATION_LIMIT", "observations")
    latest, look_ahead, stale = {}, 0, 0
    for o in c["observations"]:
        fields(o, "securityId factor value periodEnd publishedDate sourceId", "observations")
        identity(o["sourceId"], "observations.sourceId")
        if o["factor"] not in factors:
            raise NumericalError("UNKNOWN_FACTOR", "observations.factor")
        period, published = day(o["periodEnd"], "observations.periodEnd"), day(o["publishedDate"], "observations.publishedDate")
        if published < period:
            raise NumericalError("PUBLISHED_BEFORE_PERIOD_END", "observations.publishedDate")
        value = decimal(o["value"], "observations.value")
        if o["securityId"] not in universe:
            continue
        if published > as_of:
            look_ahead += 1; continue
        if (as_of - published).days > max_age:
            stale += 1; continue
        key = (o["securityId"], o["factor"])
        if key not in latest or (published, period) > latest[key][0]:
            latest[key] = ((published, period), float(value), o["sourceId"])
        elif (published, period) == latest[key][0]:
            raise NumericalError("AMBIGUOUS_OBSERVATION", "observations")

    groups = {}
    for sec, sector in universe.items():
        groups.setdefault(sector if pol["sectorNeutral"] else "__all__", []).append(sec)
    z, norm = {}, []
    for group, members in sorted(groups.items()):
        for f, spec in factors.items():
            values = {s: latest[(s, f)][1] for s in members if (s, f) in latest}
            if not values:
                continue
            scores, info = normalise(values, lower_q, upper_q)
            for s, v in scores.items():
                z[(s, f)] = spec["sign"] * v
            norm.append({"group": group, "factor": f, "count": len(values), **info})
    rows, ids, scores = [], [], []
    for sec in sorted(universe):
        available = [f for f in factors if (sec, f) in z]
        if len(available) < coverage_min or (pol["missingPolicy"] == "exclude_security" and len(available) < len(factors)):
            excluded.append({"id": sec, "reason": "insufficient_factor_coverage", "availableFactors": available}); continue
        weight_sum = sum(factors[f]["weight"] for f in available)
        if weight_sum == 0:
            excluded.append({"id": sec, "reason": "zero_weight_on_available_factors"}); continue
        contributions = {f: float(factors[f]["weight"] / weight_sum) * z[(sec, f)] for f in available}
        score = math.fsum(contributions.values())
        rows.append({"id": sec, "sector": universe[sec], "score": score, "contributions": contributions,
                     "effectiveWeights": {f: ratio(factors[f]["weight"] / weight_sum) for f in available},
                     "coverage": {"available": len(available), "required": len(factors)}, "sources": {f: latest[(sec, f)][2] for f in available}})
        ids.append(sec); scores.append(score)
    if len(rows) < 2:
        raise NumericalError("INSUFFICIENT_RANKED_SECURITIES", "universe")
    ranks, order = competition_ranks(scores, ids)
    for row, rank in zip(rows, ranks):
        row["rank"] = rank
    tie_groups = [sorted(r["id"] for r in rows if r["rank"] == k) for k in sorted({r["rank"] for r in rows})]
    exposures = {f: math.fsum(r["contributions"].get(f, 0.0) for r in rows) / len(rows) for f in factors}
    sectors = {}
    for r in rows:
        sectors.setdefault(r["sector"], []).append(r["score"])
    result = {**meta, "artifactType": "multifactor_ranking", "artifactVersion": 1, "asOfDate": c["asOfDate"],
              "scoreUnit": "dimensionless_weighted_zscore_sum", "rankUnit": "ordinal_1_is_highest_score_competition_ties",
              "probabilityInterpretation": "none", "computationStatus": "computed_provisional",
              "ranking": sorted(rows, key=lambda r: (r["rank"], r["id"])), "rankedOrder": order,
              "tieGroups": [g for g in tie_groups if len(g) > 1], "excluded": excluded,
              "coverage": {"ranked": len(rows), "universe": len(universe), "lookAheadObservationsExcluded": look_ahead, "staleObservationsExcluded": stale},
              "normalisation": norm, "meanFactorContribution": exposures,
              "sectorMeanScore": {k: math.fsum(v) / len(v) for k, v in sorted(sectors.items())},
              "permittedUse": "research_screen_only", "limitations": LIMITATIONS, "input": deepcopy(c)}
    e = c["evaluation"]
    if e is not None:
        fields(e, "forwardReturns buckets roundTripCost outcomeStartDate", "evaluation")
        if day(e["outcomeStartDate"], "evaluation.outcomeStartDate") <= as_of:
            raise NumericalError("OUTCOME_NOT_AFTER_AS_OF", "evaluation.outcomeStartDate")
        returns = e["forwardReturns"]
        if not isinstance(returns, dict):
            raise NumericalError("EVALUATION_DOMAIN", "forwardReturns")
        paired = [(r["score"], float(decimal(returns[r["id"]], "forwardReturns"))) for r in rows if r["id"] in returns]
        x, y = [p[0] for p in paired], [p[1] for p in paired]
        result["evaluation"] = {"outcomeCoverage": len(paired), "rankInformationCoefficient": spearman(x, y),
                                "quantiles": quantile_spread(x, y, integer(e["buckets"], 2, 10, "buckets"), float(decimal(e["roundTripCost"], "roundTripCost"))),
                                "status": "diagnostic_single_cross_section_not_walk_forward_study"}
    else:
        result["evaluation"] = None
    return result
