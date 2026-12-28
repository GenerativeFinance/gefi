"""Reference rules for a comparable-cohort rating (#1234), standard library only.

Executable form of `docs/decision-packets/1234-comparable-cohort-contract.md`. It is a test
reference, not a rating component: nothing imports it, no developer or data vendor is rated
in this repository, and no result of it is evidence about a real party.

The owner's policy values (`n_min`, the interval, the metric and its direction) are required
arguments without defaults, so running this reference never chooses one.

An outcome record has exactly these fields:

    id          the independent outcome (block) it describes; a retried delivery repeats it
    revision    1, 2, ...; the highest revision of an id is the current one
    party       the rated party's id
    partyKind   "developer" or "data_vendor"
    subject     what was evaluated, a non-empty name
    metric      what `value` measures
    direction   "higher" or "lower": which end of the metric is better
    outcomeAt   the outcome's time, ISO 8601 with an offset
    status      "admitted", "withdrawn", "missing" or "unadmitted" (sample, demo or fixture data)
    value       an exact number as a string for an admitted outcome, otherwise None
    admissionRef  where it was admitted; required for an admitted outcome, otherwise None

Readings the contract leaves open, fixed here:
- Developers and data vendors share one window, metric and policy, but are ranked in separate
  lists. A rank between a developer and a data vendor has no stated meaning.
- `window_mismatch` means that a party has admitted outcomes and none is in the window. A party
  with some outcomes in the window is rated on those alone.
- A party whose outcomes are all under another metric is `not_comparable` with reason `metric_mismatch`.
  A metric that no outcome in the log has is refused, because it is more likely mistyped.
- An outcome under the rated metric that states the other direction is refused, not reordered.
"""
from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, localcontext
from fractions import Fraction
import math
import random

KINDS = ("data_vendor", "developer")
DIRECTIONS = ("higher", "lower")
STATUSES = ("admitted", "withdrawn", "missing", "unadmitted")
FIELDS = {"id", "revision", "party", "partyKind", "subject", "metric", "direction", "outcomeAt", "status",
          "value", "admissionRef"}
OWNED = ("party", "partyKind", "subject", "metric", "direction")  # no revision may change these
INTERVALS = {"wilson": {"method", "z"}, "bootstrap_percentile": {"method", "level", "replicates", "seed"}}


class CohortError(ValueError):
    """A refusal: a stable code and the names (parties, outcome ids or fields) it concerns."""

    def __init__(self, code, names=()):
        self.code, self.names = code, tuple(sorted(names))
        super().__init__(f"{code}: {', '.join(self.names)}" if self.names else code)


def _instant(text):
    try:
        at = datetime.fromisoformat(text)
    except (TypeError, ValueError):
        raise CohortError("bad_time", [str(text)]) from None
    if at.tzinfo is None:
        raise CohortError("time_without_offset", [text])
    return at.astimezone(timezone.utc)


def _iso(at):
    return at.isoformat().replace("+00:00", "Z")


def _number(text, name):
    try:
        if not isinstance(text, str):
            raise ValueError
        return Fraction(text)
    except (ValueError, ZeroDivisionError):
        raise CohortError("bad_value", [name]) from None


def _policy(window_start, window_end, metric, direction, n_min, interval):
    start, end = _instant(window_start), _instant(window_end)
    if not start < end:
        raise CohortError("empty_window")
    if direction not in DIRECTIONS:
        raise CohortError("bad_direction", [str(direction)])
    if type(n_min) is not int or n_min < 1:
        raise CohortError("bad_n_min")
    if not isinstance(interval, dict) or INTERVALS.get(interval.get("method")) != set(interval):
        raise CohortError("bad_interval")
    if interval["method"] == "wilson":
        if _number(interval["z"], "z") <= 0:
            raise CohortError("bad_interval")
    elif not (0 < _number(interval["level"], "level") < 1 and type(interval["seed"]) is int
              and type(interval["replicates"]) is int and interval["replicates"] >= 1):
        raise CohortError("bad_interval")
    return {"windowStart": _iso(start), "windowEnd": _iso(end), "metric": metric, "direction": direction,
            "nMin": n_min, "interval": dict(interval)}, start, end


def _current(records):
    """The latest revision of each outcome, plus the superseded ones. An identical repeat counts once."""
    revisions = {}
    for record in records:
        if set(record) != FIELDS:
            raise CohortError("bad_fields", set(record) ^ FIELDS)
        name = record["id"]
        if record["partyKind"] not in KINDS or record["status"] not in STATUSES:
            raise CohortError("bad_record", [name])
        if not isinstance(record["subject"], str) or not record["subject"] or record["direction"] not in DIRECTIONS:
            raise CohortError("bad_record", [name])
        if type(record["revision"]) is not int or record["revision"] < 1:
            raise CohortError("bad_revision", [name])
        given = (record["value"] is not None, bool(record["admissionRef"]))
        if given != ((True, True) if record["status"] == "admitted" else (False, False)):
            raise CohortError("bad_admission", [name])
        seen = revisions.setdefault(name, {})
        if seen.setdefault(record["revision"], record) != record:
            raise CohortError("conflicting_revision", [name])
    current, superseded = {}, {}
    for name, seen in revisions.items():
        if len({tuple(r[k] for k in OWNED) for r in seen.values()}) != 1:
            raise CohortError("outcome_changed_owner", [name])
        *old, latest = sorted(seen)
        current[name] = seen[latest]
        superseded[name] = [seen[r] for r in old]
    kinds = {}
    for record in current.values():
        if kinds.setdefault(record["party"], record["partyKind"]) != record["partyKind"]:
            raise CohortError("party_changed_kind", [record["party"]])
    return current, superseded


def _interval(values, policy, party):
    """(low, high) as decimal strings, from values in a fixed order."""
    n, mean = len(values), sum(values, Fraction(0)) / len(values)
    if policy["method"] == "wilson":
        if any(v not in (0, 1) for v in values):
            raise CohortError("wilson_needs_pass_fail", [party])
        with localcontext() as context:
            context.prec = 50
            z = Decimal(Fraction(policy["z"]).numerator) / Decimal(Fraction(policy["z"]).denominator)
            p = Decimal(mean.numerator) / Decimal(mean.denominator)
            centre, scale = p + z * z / (2 * n), 1 + z * z / n
            half = z * (p * (1 - p) / n + z * z / (4 * n * n)).sqrt()
            low, high = max(Decimal(0), (centre - half) / scale), min(Decimal(1), (centre + half) / scale)
            return f"{low:.12f}", f"{high:.12f}"
    draw = random.Random(f"{policy['seed']}:{party}")
    means = sorted(sum(draw.choices(values, k=n), Fraction(0)) / n for _ in range(policy["replicates"]))
    tail = (1 - Fraction(policy["level"])) / 2
    low = means[max(0, math.ceil(tail * len(means)) - 1)]
    high = means[math.ceil((1 - tail) * len(means)) - 1]
    return f"{float(low):.12f}", f"{float(high):.12f}"


def rate_parties(records, *, window_start, window_end, metric, direction, n_min, interval):
    """One entry per party, unranked. A party without a publishable rating says why."""
    policy, start, end = _policy(window_start, window_end, metric, direction, n_min, interval)
    current, superseded = _current(records)
    measured = [name for name in current if current[name]["metric"] == metric]
    if current and not measured:
        raise CohortError("unknown_metric", [str(metric)])
    opposite = [name for name in measured if current[name]["direction"] != direction]
    if opposite:
        raise CohortError("direction_mismatch", opposite)
    parties, kinds = {}, {}
    for name in sorted(current):
        record = current[name]
        kinds[record["party"]] = record["partyKind"]
        mine = parties.setdefault(record["party"], [])
        if record["metric"] == metric:
            mine.append(record)
    entries = []
    for party in sorted(parties):
        mine = parties[party]
        inside = [r for r in mine if start <= _instant(r["outcomeAt"]) < end]
        counted = [r for r in inside if r["status"] == "admitted"]
        n = len(counted)
        entry = {"party": party, "partyKind": kinds[party], "n": n, "policy": policy,
                 "missing": sum(r["status"] == "missing" for r in inside),
                 "withdrawn": sum(r["status"] == "withdrawn" for r in inside),
                 "counted": {r["id"]: r["revision"] for r in counted},
                 "history": [{k: old[k] for k in ("id", "revision", "status", "value")}
                             for r in mine for old in superseded[r["id"]]],
                 "rating": None, "interval": None}
        if n >= n_min:
            values = [_number(r["value"], r["id"]) for r in counted]
            entry["status"] = "rated"
            entry["rating"] = str(sum(values, Fraction(0)) / n)
            entry["interval"] = list(_interval(values, interval, party))
        elif n:
            entry["status"] = "insufficient_sample"
        elif not mine:
            entry["status"], entry["reason"] = "not_comparable", "metric_mismatch"
        elif any(r["status"] == "admitted" for r in mine):
            entry["status"], entry["reason"] = "not_comparable", "window_mismatch"
        else:
            entry["status"] = "no_admitted_outcomes"
        entries.append(entry)
    return entries


def rank(entries):
    """Rank rated parties of each kind. Entries made under different windows or policies are refused by name."""
    if len({e["party"] for e in entries}) != len(entries):
        raise CohortError("duplicate_party")
    policies = {repr(sorted(e["policy"].items(), key=lambda kv: kv[0])) for e in entries}
    if len(policies) > 1:
        windows = {(e["policy"]["windowStart"], e["policy"]["windowEnd"]) for e in entries}
        raise CohortError("mixed_window" if len(windows) > 1 else "mixed_policy", [e["party"] for e in entries])
    listing = {}
    for kind in KINDS:
        rated = [e for e in entries if e["partyKind"] == kind and e["status"] == "rated"]
        sign = -1 if rated and rated[0]["policy"]["direction"] == "higher" else 1
        rated.sort(key=lambda e: (sign * Fraction(e["rating"]), e["party"]))
        ranked = []
        for e in rated:
            better = sum(sign * Fraction(o["rating"]) < sign * Fraction(e["rating"]) for o in rated)
            low, high = map(Decimal, e["interval"])
            overlaps = sorted(o["party"] for o in rated if o is not e
                              and Decimal(o["interval"][0]) <= high and low <= Decimal(o["interval"][1]))
            ranked.append({**e, "rank": better + 1, "notDistinguishableFrom": overlaps})
        listing[kind] = {"ranked": ranked,
                         "unranked": sorted((e for e in entries if e["partyKind"] == kind and e["status"] != "rated"),
                                            key=lambda e: e["party"])}
    return listing


def rate_cohort(records, **policy):
    return rank(rate_parties(records, **policy))


def _causes(before, after, current, windows):
    """Why one party's counted outcomes differ between two runs."""
    old, new, causes = (before or {}).get("counted", {}), (after or {}).get("counted", {}), set()
    for name in set(old) | set(new):
        if old.get(name) == new.get(name):
            continue
        latest = current.get(name)
        if latest is None:
            raise CohortError("outcome_removed_from_history", [name])
        if name in old and latest["status"] == "withdrawn":
            causes.add("withdrawal")
        elif name in old and latest["revision"] != old[name]:
            causes.add("revision")
        else:
            at = _instant(latest["outcomeAt"])
            in_both = all(_instant(p["windowStart"]) <= at < _instant(p["windowEnd"]) for p in windows)
            causes.add("new_outcomes" if in_both else "window_shift")
    was, now = (before or {}).get("status") == "rated", (after or {}).get("status") == "rated"
    if was != now:
        causes.add("entered_cohort" if now else "left_cohort")
    return sorted(causes)


def rank_changes(records_before, policy_before, records_after, policy_after):
    """Every rank that differs between two runs, with the party and cause behind it.

    `records_after` is the later state of the same log. Only the window may differ between the policies:
    ranks made under different metrics, minimums or intervals are not a change over time.
    """
    runs = []
    for records, policy in ((records_before, policy_before), (records_after, policy_after)):
        entries = rate_parties(records, **policy)
        ranks = {e["party"]: e["rank"] for side in rank(entries).values() for e in side["ranked"]}
        runs.append(({e["party"]: e for e in entries}, ranks, _policy(**policy)[0]))
    (before, old_ranks, p1), (after, new_ranks, p2) = runs
    windows = ("windowStart", "windowEnd")
    if any(p1[k] != p2[k] for k in p1 if k not in windows):
        raise CohortError("mixed_policy")
    current, _ = _current(records_after)
    causes = {p: _causes(before.get(p), after.get(p), current, (p1, p2)) for p in set(before) | set(after)}
    kind = {p: e["partyKind"] for p, e in {**before, **after}.items()}
    changes = []
    for party in sorted(set(old_ranks) | set(new_ranks)):
        if old_ranks.get(party) == new_ranks.get(party):
            continue
        because = [{"party": p, "cause": c} for p in sorted(causes) if kind[p] == kind[party] for c in causes[p]]
        if not because:
            raise CohortError("unexplained_rank_change", [party])
        changes.append({"party": party, "from": old_ranks.get(party), "to": new_ranks.get(party), "because": because})
    return changes
