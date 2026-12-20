"""Independent exact reference for the GF-M67 multifactor ranking producer (S10-T11).

Recomputes, from the raw input only, what ``multifactor-ranking-1.0.0`` should
report for composite scores, effective weights, competition ranks and tie
groups. It shares no helper with the producer: weights and factor values are
exact ``Fraction``s, winsorisation quantiles are exact, and every z-score is a
rational multiple of a square root. A composite score is therefore an exact
element of Q(sqrt(k1), sqrt(k2), ...): a mapping from radicands ``k`` to
rational coefficients, with no two radicands in a rational-square ratio. Such
square roots are linearly independent over Q, so two scores tie exactly iff their mappings
are equal; ordering of unequal scores uses 80-digit decimals.

The producer's declared contract is binary64 (``rounding.binary64``: "Ties are
exact binary64 equality"). ``compare`` reports every place where the producer
departs from the exact reference; callers decide which departures are the
documented binary64 behaviour.

Scope: valid inputs only (the producer's refusals are characterised by tests,
not re-implemented here) and no evaluation block.
"""
from datetime import date
from decimal import Decimal, localcontext
from fractions import Fraction
import math

PRECISION = 80
TRIAL_PRIMES_BELOW = 1000


def _day(text):
    return date.fromisoformat(text)


def _reduce(n):
    """Return (s, k) with n == s*s*k, removing square factors of primes below TRIAL_PRIMES_BELOW
    and a perfect-square remainder. k need not be square-free; ``Surds`` merges rationally related keys."""
    if n <= 0:
        raise ValueError("surd radicand must be positive")
    s, k, p = 1, 1, 2
    while p < TRIAL_PRIMES_BELOW and p * p <= n:
        e = 0
        while n % p == 0:
            n //= p
            e += 1
        s *= p ** (e // 2)
        k *= p ** (e % 2)
        p += 1 if p == 2 else 2
    root = math.isqrt(n)
    if root * root == n:
        return s * root, k
    return s, k * n


class Surds:
    """Canonical radicands for one reference run: sqrt(a) and sqrt(b) share a key iff a*b is a perfect square,
    so values over distinct keys are linearly independent over Q and exact equality is mapping equality."""

    def __init__(self):
        self.keys = []

    def inverse_sqrt(self, variance):
        """1/sqrt(variance) as {key: rational coefficient}, variance a positive Fraction."""
        p, q = variance.numerator, variance.denominator
        s, n = _reduce(p * q)  # sqrt(q/p) = sqrt(p*q)/p = s*sqrt(n)/p
        if n == 1:
            return {1: Fraction(s, p)}
        for j in self.keys:
            root = math.isqrt(n * j)
            if root * root == n * j:  # sqrt(n) = (root/j) * sqrt(j)
                return {j: Fraction(s, p) * Fraction(root, j)}
        self.keys.append(n)
        return {n: Fraction(s, p)}


def surd_add(a, b, scale=Fraction(1)):
    out = dict(a)
    for k, c in b.items():
        out[k] = out.get(k, Fraction(0)) + scale * c
        if out[k] == 0:
            del out[k]
    return out


def surd_value(x):
    with localcontext() as ctx:
        ctx.prec = PRECISION
        total = Decimal(0)
        for k, c in sorted(x.items()):
            total += Decimal(c.numerator) / Decimal(c.denominator) * Decimal(k).sqrt()
        return total


def quantile(sorted_values, q):
    """Exact Hyndman-Fan type 7 quantile."""
    if len(sorted_values) == 1:
        return sorted_values[0]
    h = (len(sorted_values) - 1) * q
    lo = math.floor(h)
    hi = min(lo + 1, len(sorted_values) - 1)
    return sorted_values[lo] + (h - lo) * (sorted_values[hi] - sorted_values[lo])


def exact_zscores(values, lower_q, upper_q, surds):
    """Winsorise exactly, then population z-score as surds {security: {k: coefficient}}."""
    ordered = sorted(values.values())
    lo, hi = quantile(ordered, lower_q), quantile(ordered, upper_q)
    clipped = {s: min(max(v, lo), hi) for s, v in values.items()}
    n = len(clipped)
    mean = sum(clipped.values(), Fraction(0)) / n
    variance = sum(((v - mean) ** 2 for v in clipped.values()), Fraction(0)) / n
    if variance == 0:
        return {s: {} for s in clipped}
    ((k, coefficient),) = surds.inverse_sqrt(variance).items()
    return {s: ({k: (v - mean) * coefficient} if v != mean else {}) for s, v in clipped.items()}


def reference(c):
    """Exact expected ranking for a valid producer input (``evaluation`` must be None)."""
    as_of = _day(c["asOfDate"])
    pol = c["policy"]
    lower_q, upper_q = Fraction(pol["winsorizeLowerQuantile"]), Fraction(pol["winsorizeUpperQuantile"])
    weights, signs = {}, {}
    for f in c["factors"]:
        weights[f["id"]] = Fraction(f["weight"])
        signs[f["id"]] = 1 if f["direction"] == "higher_better" else -1
    if any(w < 0 for w in weights.values()) or sum(weights.values(), Fraction(0)) != 1:
        raise ValueError("reference weight policy: non-negative weights summing exactly to 1")
    universe, excluded = {}, []
    for s in c["universe"]:
        start = _day(s["eligibleFrom"])
        end = None if s["eligibleTo"] is None else _day(s["eligibleTo"])
        if start <= as_of and (end is None or as_of < end):
            universe[s["id"]] = s["sector"]
        else:
            excluded.append({"id": s["id"], "reason": "not_in_point_in_time_universe"})
    latest, look_ahead, stale = {}, 0, 0
    for o in c["observations"]:
        if o["securityId"] not in universe:
            continue
        published, period = _day(o["publishedDate"]), _day(o["periodEnd"])
        if published > as_of:
            look_ahead += 1
            continue
        if (as_of - published).days > int(pol["maxObservationAgeDays"]):
            stale += 1
            continue
        key = (o["securityId"], o["factor"])
        if key not in latest or (published, period) > latest[key][0]:
            latest[key] = ((published, period), Fraction(o["value"]))
    groups = {}
    for sec, sector in universe.items():
        groups.setdefault(sector if pol["sectorNeutral"] else "__all__", []).append(sec)
    z, surds = {}, Surds()
    for members in groups.values():
        for f in weights:
            values = {s: latest[(s, f)][1] for s in members if (s, f) in latest}
            if values:
                for s, surd in exact_zscores(values, lower_q, upper_q, surds).items():
                    z[(s, f)] = {k: signs[f] * v for k, v in surd.items()}
    rows = {}
    for sec in sorted(universe):
        available = [f for f in weights if (sec, f) in z]
        if len(available) < int(pol["minimumFactorCoverage"]) or (
                pol["missingPolicy"] == "exclude_security" and len(available) < len(weights)):
            excluded.append({"id": sec, "reason": "insufficient_factor_coverage", "availableFactors": available})
            continue
        total = sum((weights[f] for f in available), Fraction(0))
        if total == 0:
            excluded.append({"id": sec, "reason": "zero_weight_on_available_factors"})
            continue
        effective = {f: weights[f] / total for f in available}
        exact = {}
        contributions = {}
        for f in available:
            term = {k: effective[f] * v for k, v in z[(sec, f)].items()}
            contributions[f] = term
            exact = surd_add(exact, term)
        rows[sec] = {"exact": exact, "value": surd_value(exact), "effectiveWeights": effective,
                     "contributions": {f: surd_value(t) for f, t in contributions.items()},
                     "coverage": {"available": len(available), "required": len(weights)}}
    order = sorted(rows, key=lambda s: (-rows[s]["value"], s))
    for a, b in zip(order, order[1:]):
        if rows[a]["exact"] != rows[b]["exact"] and rows[a]["value"] == rows[b]["value"]:
            raise ValueError("unequal exact scores indistinguishable at reference precision")
    ranks, previous = {}, None
    for position, sec in enumerate(order, 1):
        if previous is None or rows[sec]["exact"] != rows[previous]["exact"]:
            current = position
        ranks[sec] = current
        previous = sec
    tie_groups = []
    for rank in sorted(set(ranks.values())):
        members = sorted(s for s in ranks if ranks[s] == rank)
        if len(members) > 1:
            tie_groups.append(members)
    return {"rankedOrder": order, "ranks": ranks, "tieGroups": tie_groups, "rows": rows, "excluded": excluded,
            "coverage": {"ranked": len(rows), "universe": len(universe),
                         "lookAheadObservationsExcluded": look_ahead, "staleObservationsExcluded": stale}}


def compare(output, ref, tolerance=1e-12):
    """List every departure of a producer output from the exact reference (empty list: agreement)."""
    problems = []
    if output.get("rankedOrder") != ref["rankedOrder"]:
        problems.append(f"rankedOrder {output.get('rankedOrder')} != {ref['rankedOrder']}")
    if output.get("tieGroups") != ref["tieGroups"]:
        problems.append(f"tieGroups {output.get('tieGroups')} != {ref['tieGroups']}")
    if output.get("coverage") != ref["coverage"]:
        problems.append(f"coverage {output.get('coverage')} != {ref['coverage']}")
    if output.get("excluded") != ref["excluded"]:
        problems.append(f"excluded {output.get('excluded')} != {ref['excluded']}")
    seen = set()
    ranking = output.get("ranking", [])
    if [r["id"] for r in ranking] != sorted(ref["rows"], key=lambda s: (ref["ranks"][s], s)):
        problems.append("ranking rows not ordered by (rank, id) over the reference ranked set")
    for row in ranking:
        sec = row["id"]
        seen.add(sec)
        if sec not in ref["rows"]:
            problems.append(f"{sec}: ranked by producer, not by reference")
            continue
        exp = ref["rows"][sec]
        if row["rank"] != ref["ranks"][sec]:
            problems.append(f"{sec}: rank {row['rank']} != {ref['ranks'][sec]}")
        weights = {f: Fraction(int(w["numerator"]), int(w["denominator"])) for f, w in row["effectiveWeights"].items()}
        if weights != exp["effectiveWeights"] or any(
                w["denominator"] != str(Fraction(int(w["numerator"]), int(w["denominator"])).denominator)
                for w in row["effectiveWeights"].values()):
            problems.append(f"{sec}: effectiveWeights {row['effectiveWeights']} != {exp['effectiveWeights']}")
        if abs(Decimal(repr(row["score"])) - exp["value"]) > Decimal(tolerance):
            problems.append(f"{sec}: score {row['score']!r} != {exp['value']:.20f}")
        if set(row["contributions"]) != set(exp["contributions"]):
            problems.append(f"{sec}: contribution factors {sorted(row['contributions'])} != {sorted(exp['contributions'])}")
        else:
            for f, v in row["contributions"].items():
                if abs(Decimal(repr(v)) - exp["contributions"][f]) > Decimal(tolerance):
                    problems.append(f"{sec}: contribution {f} {v!r} != {exp['contributions'][f]:.20f}")
        if row["coverage"] != exp["coverage"]:
            problems.append(f"{sec}: coverage {row['coverage']} != {exp['coverage']}")
    for sec in sorted(set(ref["rows"]) - seen):
        problems.append(f"{sec}: ranked by reference, missing from producer")
    return problems
