"""Independent point-in-time backtest oracle for GEFI-INT-08.06 (#1644).

Reference implementations written from the documented contracts of
``ranking_walk_forward``, ``momentum_screener``, ``multifactor_ranking`` and
``momentum_point_in_time.prepare``. Nothing here imports or copies producer
arithmetic; the producers are only ever called by the tests.

Contents
--------
* ``walk_forward_schedule`` / ``split_diagnostics``: a rebalance schedule
  generator and an exact description of every split (decision date, outcome
  window, overlap with the next decision, intersection with the next outcome
  window, gap to the next decision).
* ``evaluate_period``: one walk-forward period in exact ``Fraction``: bucket
  membership, bucket means, gross spread, bucket turnover, linear cost
  deduction and active sector shares. Spearman is computed from exact rank
  sums; only the final square root is floating point.
* ``select_as_of``: vintage selection over records with UTC publication and
  availability instants (latest revision known at the cutoff, per key).
* ``evaluate_period_frozen``: the same period with buckets fixed at the decision
  date from every scored name, and missing outcomes reported separately. This
  is NOT the producer's contract; it measures how far the producer's
  outcome-conditional membership departs from it.
* ``compare_row`` / ``compare_series``: field-by-field comparison, including
  the shape of every list, the field set, and the period ids and count.
* ``split_adjusted_momentum`` / ``rank_percentiles``: exact price momentum
  with split effective dates, and average-rank percentiles.
* ``momentum_reference``: exact price, earnings-surprise and combined scores
  recomputed from the raw screen input.
* ``visible_rows``: the part of a config known on its decision date, used to
  prove that a "future" mutation touched nothing else.
* Deterministic synthetic fixtures (``momentum_fixture``,
  ``multifactor_fixture``, ``walk_forward_fixture``) and future-row mutators
  (``momentum_future_mutations``, ``multifactor_future_mutations``).
* ``decision_bytes`` / ``classify``: canonical comparison used for the
  future-mutation invariance property.

This is mathematical verification of a harness against synthetic data. It
says nothing about empirical model performance; no fixture is market data.
Standard library only.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from fractions import Fraction as F
import json
import math
import random
import re

DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
INSTANT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")


# --------------------------------------------------------------------------- dates
def parse_day(text):
    if not isinstance(text, str) or not DAY.fullmatch(text):
        raise ValueError(f"not a YYYY-MM-DD day: {text!r}")
    return date(int(text[:4]), int(text[5:7]), int(text[8:10]))


def parse_instant(text):
    if not isinstance(text, str) or not INSTANT.fullmatch(text):
        raise ValueError(f"not a UTC instant: {text!r}")
    return datetime(int(text[:4]), int(text[5:7]), int(text[8:10]), int(text[11:13]), int(text[14:16]),
                     int(text[17:19]), tzinfo=timezone.utc)


def iso(d):
    return d.isoformat()


def clone(value):
    """A copy of plain JSON data. Several times faster than ``copy.deepcopy``."""
    if type(value) is dict:
        return {k: clone(v) for k, v in value.items()}
    if type(value) is list:
        return [clone(v) for v in value]
    if value is None or type(value) in (str, int, float, bool):
        return value
    raise TypeError(f"not plain JSON data: {type(value).__name__}")


# --------------------------------------------------------------------------- splits
def walk_forward_schedule(first_as_of, periods, step_days, gap_days, horizon_days):
    """Rebalance every ``step_days``; outcome starts ``gap_days`` after the decision
    (gap 1 = next day) and lasts ``horizon_days`` calendar days inclusive."""
    if periods < 1 or step_days < 1 or gap_days < 0 or horizon_days < 1:
        raise ValueError("invalid schedule")
    d0 = parse_day(first_as_of)
    out = []
    for i in range(periods):
        a = d0 + timedelta(days=i * step_days)
        s = a + timedelta(days=gap_days)
        out.append({"asOf": iso(a), "outcomeStart": iso(s), "outcomeEnd": iso(s + timedelta(days=horizon_days - 1))})
    return out


def schedule_violation(schedule):
    """First contract violation of a schedule, in input order, or None.

    Contract (module docstring of ranking_walk_forward): decision dates strictly
    increase; each outcome window starts strictly after its own decision date;
    a window cannot end before it starts. Overlap with later periods is allowed
    and only reported."""
    last = None
    for p in schedule:
        a, s, e = parse_day(p["asOf"]), parse_day(p["outcomeStart"]), parse_day(p["outcomeEnd"])
        if last is not None and not a > last:
            return "PERIOD_ORDER"
        last = a
        if not s > a:
            return "OUTCOME_NOT_AFTER_AS_OF"
        if e < s:
            return "OUTCOME_WINDOW"
    return None


def split_diagnostics(schedule):
    rows = []
    for i, p in enumerate(schedule):
        a, s, e = parse_day(p["asOf"]), parse_day(p["outcomeStart"]), parse_day(p["outcomeEnd"])
        nxt = schedule[i + 1] if i + 1 < len(schedule) else None
        na = parse_day(nxt["asOf"]) if nxt else None
        ns = parse_day(nxt["outcomeStart"]) if nxt else None
        rows.append({
            "asOf": iso(a), "outcomeEnd": iso(e),
            # label still accruing when the next decision is taken
            "endsAfterNextDecision": na is not None and e > na,
            # the two outcome (label) windows share at least one calendar day
            "intersectsNextOutcome": ns is not None and e >= ns,
            # days strictly between this label's end and the next decision (negative = overlap)
            "gapToNextDecisionDays": None if na is None else (na - e).days,
            "outcomeStrictlyAfterDecision": s > a,
        })
    return rows


# --------------------------------------------------------------------------- exact evaluation
def _avg_ranks(values):
    """1-based ascending ranks as Fractions; ties share the mean rank."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [None] * len(values)
    pos = 0
    while pos < len(order):
        end = pos
        while end + 1 < len(order) and values[order[end + 1]] == values[order[pos]]:
            end += 1
        shared = F(pos + end + 2, 2)
        for j in range(pos, end + 1):
            ranks[order[j]] = shared
        pos = end + 1
    return ranks


def spearman_exact(x, y):
    """(sxy, sxx, syy) of average ranks, exact; rho = sxy / sqrt(sxx*syy)."""
    rx, ry = _avg_ranks([F(v) for v in x]), _avg_ranks([F(v) for v in y])
    n = len(rx)
    mx, my = sum(rx, F(0)) / n, sum(ry, F(0)) / n
    sxy = sum(((a - mx) * (b - my) for a, b in zip(rx, ry)), F(0))
    sxx = sum(((a - mx) ** 2 for a in rx), F(0))
    syy = sum(((b - my) ** 2 for b in ry), F(0))
    return sxy, sxx, syy


def spearman_value(x, y):
    sxy, sxx, syy = spearman_exact(x, y)
    if sxx == 0 or syy == 0:
        return None
    sign = 1 if sxy >= 0 else -1
    # rho^2 exact, one rounding in sqrt
    return sign * math.sqrt(float(sxy * sxy / (sxx * syy)))


def bucket_sizes(n, k):
    """Sizes differ by at most one; earlier (higher-score) buckets take the remainder."""
    base, extra = n // k, n % k
    return [base + 1 if b < extra else base for b in range(k)]


def evaluate_period(scored, outcomes, k, cost, previous=None, next_as_of=None, as_of=None, outcome_end=None):
    """One period, exact.

    scored: {id: (score, sector)}; outcomes: {id: decimal str or Fraction};
    cost: round-trip cost per unit of bucket turnover; previous: (top, bottom)
    sets from the previous evaluated period, or None for a first build.
    Scores may be floats (converted exactly); ties order by id ascending.
    """
    cost = F(cost)
    ids = sorted(set(scored) & set(outcomes))
    order = sorted(ids, key=lambda i: (-F(scored[i][0]), i))
    sizes = bucket_sizes(len(order), k)
    groups, start = [], 0
    for w in sizes:
        groups.append(order[start:start + w])
        start += w
    ret = {i: F(outcomes[i]) for i in ids}
    means = [sum((ret[i] for i in g), F(0)) / len(g) for g in groups]
    top, bottom = set(groups[0]), set(groups[-1])
    if previous is None:
        tt = bt = F(1)
    else:
        tt = F(len(top - previous[0]), len(top))
        bt = F(len(bottom - previous[1]), len(bottom))
    gross = means[0] - means[-1]
    universe, in_top = {}, {}
    for i in ids:
        universe[scored[i][1]] = universe.get(scored[i][1], 0) + 1
    for i in top:
        in_top[scored[i][1]] = in_top.get(scored[i][1], 0) + 1
    active = {s: F(in_top.get(s, 0), len(top)) - F(universe[s], len(ids)) for s in sorted(universe)}
    result = {
        "scored": len(scored), "evaluated": len(ids), "order": order, "bucketSizes": sizes, "bucketMeans": means,
        "top": top, "bottom": bottom, "topTurnover": tt, "bottomTurnover": bt,
        "topMinusBottom": gross, "costDeduction": cost * (tt + bt), "topMinusBottomNet": gross - cost * (tt + bt),
        "activeSectorShare": active, "maxAbsActiveSectorShare": max(abs(v) for v in active.values()),
        "rankInformationCoefficient": spearman_value([scored[i][0] for i in ids], [ret[i] for i in ids]),
    }
    if as_of is not None:
        result["asOfDate"] = as_of
    if outcome_end is not None:
        result["outcomeEndDate"] = outcome_end
        result["endsAfterNextDecision"] = next_as_of is not None and parse_day(outcome_end) > parse_day(next_as_of)
    return result


def evaluate_series(series, k, cost):
    """series: list of dicts {id, asOf, outcomeEnd, scored, outcomes}; returns exact rows."""
    rows, previous = [], None
    for i, p in enumerate(series):
        nxt = series[i + 1]["asOf"] if i + 1 < len(series) else None
        r = evaluate_period(p["scored"], p["outcomes"], k, cost, previous, nxt, p["asOf"], p["outcomeEnd"])
        r["periodId"] = p["id"]
        rows.append(r)
        previous = (r["top"], r["bottom"])
    return rows


def evaluate_period_frozen(scored, outcomes, k, previous=None):
    """Buckets fixed at the decision date from every scored name.

    Membership and turnover use nothing dated after the decision. Bucket means
    use the outcomes that exist (None if a bucket has none) and ``missing``
    names the members of each bucket whose outcome is absent. This is a
    reference point for the outcome-availability finding, not a claim about how
    a missing return should be treated."""
    order = sorted(scored, key=lambda i: (-F(scored[i][0]), i))
    groups, start = [], 0
    for w in bucket_sizes(len(order), k):
        groups.append(order[start:start + w])
        start += w
    means = []
    for g in groups:
        have = [F(outcomes[i]) for i in g if i in outcomes]
        means.append(sum(have, F(0)) / len(have) if have else None)
    top, bottom = set(groups[0]), set(groups[-1])
    return {"groups": groups, "top": top, "bottom": bottom, "bucketMeans": means,
            "missing": [[i for i in g if i not in outcomes] for g in groups],
            "topMinusBottom": None if None in (means[0], means[-1]) else means[0] - means[-1],
            "topTurnover": F(1) if previous is None else F(len(top - previous[0]), len(top)),
            "bottomTurnover": F(1) if previous is None else F(len(bottom - previous[1]), len(bottom))}


# --------------------------------------------------------------------------- comparator
ROW_FIELDS = frozenset((
    "periodId", "asOfDate", "outcomeEndDate", "evaluated", "rankInformationCoefficient", "bucketMeans", "bucketSizes",
    "topMinusBottom", "topTurnover", "bottomTurnover", "topMinusBottomNet", "topBucketActiveSectorShare",
    "maxAbsActiveSectorShare", "outcomeOverlapsNextRebalance", "producerConfigurationSha256"))


def compare_series(producer_rows, oracle_rows, extra_fields=(), tol=F(1, 10**12)):
    """Mismatches over a whole walk-forward: the period ids, their order and their
    count first, then every row. ``extra_fields`` are the producer-specific row
    fields the caller checks itself; any other unknown or absent field is a
    mismatch, so nothing is skipped silently."""
    got, want = [r.get("periodId") for r in producer_rows], [r["periodId"] for r in oracle_rows]
    if not want:
        return ["periods: the oracle has no rows to compare"]
    if got != want:
        return [f"periods: {got!r} != {want!r}"]
    bad = []
    for p, w in zip(producer_rows, oracle_rows):
        fields = ROW_FIELDS | set(extra_fields)
        if set(p) != fields:
            bad.append(f"{w['periodId']}: fields {sorted(set(p) ^ fields)}")
            continue
        bad += [f"{w['periodId']}: {m}" for m in compare_row(p, w, tol)]
    return bad


def compare_row(producer_row, oracle_row, tol=F(1, 10**12)):
    """Return a list of mismatch strings (empty = agreement).

    Exact: period id, evaluated count, bucket sizes, number of bucket means,
    turnover (a single int/int float division is correctly rounded, so
    float(Fraction) must be equal), dates and the overlap flag. Absolute tolerance ``tol`` (1e-12): bucket means, gross and
    net spreads, active sector shares and the rank IC, which the producer forms
    by summing floats."""
    bad = []

    def near(name, got, want):
        if want is None or got is None:
            if want is not got and not (want is None and got is None):
                bad.append(f"{name}: {got!r} != {want!r}")
            return
        if abs(F(got) - F(want)) > tol:
            bad.append(f"{name}: {got!r} vs exact {float(want)!r}")

    if "periodId" in oracle_row and producer_row["periodId"] != oracle_row["periodId"]:
        bad.append("periodId")
    if producer_row["evaluated"] != oracle_row["evaluated"]:
        bad.append("evaluated")
    if producer_row["bucketSizes"] != oracle_row["bucketSizes"]:
        bad.append("bucketSizes")
    for name in ("topTurnover", "bottomTurnover"):
        if producer_row[name] != float(oracle_row[name]):
            bad.append(f"{name}: {producer_row[name]!r} != {float(oracle_row[name])!r}")
    if len(producer_row["bucketMeans"]) != len(oracle_row["bucketMeans"]):
        bad.append(f"bucketMeans: {len(producer_row['bucketMeans'])} values, expected {len(oracle_row['bucketMeans'])}")
    else:
        for j, (g, w) in enumerate(zip(producer_row["bucketMeans"], oracle_row["bucketMeans"])):
            near(f"bucketMeans.{j}", g, w)
    near("topMinusBottom", producer_row["topMinusBottom"], oracle_row["topMinusBottom"])
    near("topMinusBottomNet", producer_row["topMinusBottomNet"], oracle_row["topMinusBottomNet"])
    near("rankInformationCoefficient", producer_row["rankInformationCoefficient"], oracle_row["rankInformationCoefficient"])
    if set(producer_row["topBucketActiveSectorShare"]) != set(oracle_row["activeSectorShare"]):
        bad.append("activeSectorShare.keys")
    else:
        for s, v in oracle_row["activeSectorShare"].items():
            near(f"activeSectorShare.{s}", producer_row["topBucketActiveSectorShare"][s], v)
    near("maxAbsActiveSectorShare", producer_row["maxAbsActiveSectorShare"], oracle_row["maxAbsActiveSectorShare"])
    for name, key in (("asOfDate", "asOfDate"), ("outcomeEndDate", "outcomeEndDate"),
                      ("outcomeOverlapsNextRebalance", "endsAfterNextDecision")):
        if key in oracle_row and producer_row[name] != oracle_row[key]:
            bad.append(name)
    return bad


# --------------------------------------------------------------------------- vintages
def select_as_of(records, cutoff, key):
    """Latest revision per key among records both published and available at or
    before ``cutoff`` (inclusive). Revision order: publishedAt, then availableAt,
    then recordId. Returns {key: record}."""
    c = parse_instant(cutoff)
    chosen = {}
    for r in records:
        p, a = parse_instant(r["publishedAt"]), parse_instant(r["availableAt"])
        if p > c or a > c:
            continue
        k = key(r["payload"])
        rank = (p, a, r["recordId"])
        if k not in chosen or rank > chosen[k][0]:
            chosen[k] = (rank, r)
    return {k: v[1] for k, v in chosen.items()}


def latest_observation(observations, as_of, max_age_days):
    """Day-level vintage rule for factor observations: visible iff published on or
    before as_of and no older than max_age_days; latest (publishedDate, periodEnd)
    wins per (securityId, factor). Exact duplicate stamps are reported as ambiguous."""
    a = parse_day(as_of)
    best, ambiguous = {}, set()
    for o in observations:
        pub, per = parse_day(o["publishedDate"]), parse_day(o["periodEnd"])
        if pub > a or (a - pub).days > max_age_days:
            continue
        k = (o["securityId"], o["factor"])
        stamp = (pub, per)
        if k not in best or stamp > best[k][0]:
            best[k] = (stamp, o)
            ambiguous.discard(k)
        elif stamp == best[k][0]:
            ambiguous.add(k)
    return {k: v[1] for k, v in best.items()}, ambiguous


# --------------------------------------------------------------------------- momentum
def _close_at_or_before(series, when, tolerance):
    best = None
    for d, p in series:
        if d <= when and (best is None or d > best[0]):
            best = (d, p)
    if best is None or (when - best[0]).days > tolerance:
        return None
    return best


def split_adjusted_momentum(prices, splits, as_of, lookback, skip, tolerance):
    """Exact simple return between the last closes on or before as_of-lookback and
    as_of-skip. A split with ex-date e and ratio r divides every close dated
    strictly before e by r; only splits effective on or before as_of are known.
    Returns (Fraction, start_date, end_date) or None if a boundary is missing."""
    a = parse_day(as_of)
    lo, hi = a - timedelta(days=lookback), a - timedelta(days=skip)
    series = [(parse_day(p["date"]), F(p["close"])) for p in prices if parse_day(p["date"]) <= a]
    known = [(parse_day(s["exDate"]), F(s["splitRatio"])) for s in splits if parse_day(s["exDate"]) <= a]
    first, last = _close_at_or_before(series, lo, tolerance), _close_at_or_before(series, hi, tolerance)
    if first is None or last is None:
        return None

    def adjusted(d, px):
        for ex, r in known:
            if d < ex:
                px = px / r
        return px
    return adjusted(*last) / adjusted(*first) - 1, first[0], last[0]


def rank_percentiles(values):
    """(average rank - 1)/(n - 1) in [0, 1], exact; None for n < 2."""
    ids = sorted(values)
    if len(ids) < 2:
        return {i: None for i in ids}
    ranks = _avg_ranks([F(values[i]) for i in ids])
    return {i: (r - 1) / (len(ids) - 1) for i, r in zip(ids, ranks)}


def momentum_reference(c):
    """Exact scores of a valid momentum screen, from its raw input only.

    Returns {"priceOnly"|"surpriseOnly"|"combined": {id: (Fraction, sector)},
    "crashRegimeFlag": str or None}.

    Rules (documented contract of momentum-screener-1.0.0): a name needs a
    listing on or before the window start and no delisting by the decision date;
    price momentum is split adjusted; the announcement is the latest one at
    least ``announcementLagDays`` old and at most ``maxAnnouncementAgeDays`` old;
    its surprise uses the latest consensus dated strictly before it. Equal-date
    announcements or snapshots have no documented order, so they raise here."""
    a = parse_day(c["asOfDate"])
    lookback, skip, tolerance = c["lookbackDays"], c["skipDays"], c["priceToleranceDays"]
    sector = {s["id"]: s["sector"] for s in c["securities"]
              if parse_day(s["listedFrom"]) <= a - timedelta(days=lookback)
              and (s["delistDate"] is None or parse_day(s["delistDate"]) > a)}

    def latest(rows, field):
        newest = max(parse_day(r[field]) for r in rows)
        rows = [r for r in rows if parse_day(r[field]) == newest]
        if len(rows) > 1:
            raise ValueError(f"no documented order for equal {field}")
        return rows[0]

    price, surprise = {}, {}
    for s in sector:
        found = split_adjusted_momentum([p for p in c["prices"] if p["securityId"] == s],
                                        [x for x in c["corporateActions"] if x["securityId"] == s],
                                        c["asOfDate"], lookback, skip, tolerance)
        if found is not None:
            price[s] = found[0]
        usable = [e for e in c["earnings"] if e["securityId"] == s and
                  c["announcementLagDays"] <= (a - parse_day(e["announcementDate"])).days <= c["maxAnnouncementAgeDays"]]
        if not usable:
            continue
        ann = latest(usable, "announcementDate")
        prior = [x for x in c["expectations"] if (x["securityId"], x["fiscalPeriod"]) == (s, ann["fiscalPeriod"])
                 and parse_day(x["snapshotDate"]) < parse_day(ann["announcementDate"])]
        if not prior:
            continue
        snap = latest(prior, "snapshotDate")
        scale = F(snap["dispersion"]) if c["surpriseConvention"] == "standardised_by_dispersion" else abs(F(snap["consensusEps"]))
        if scale:
            surprise[s] = (F(ann["actualEps"]) - F(snap["consensusEps"])) / scale
    pp, sp = rank_percentiles(price), rank_percentiles(surprise)
    combined = {s: (pp[s] + sp[s]) / 2 for s in pp if pp[s] is not None and sp.get(s) is not None}
    flag = None
    if c["market"] is not None:
        index = [(parse_day(p["date"]), p["close"]) for p in c["market"]["prices"] if parse_day(p["date"]) <= a]
        first = _close_at_or_before(index, a - timedelta(days=lookback), tolerance)
        last = _close_at_or_before(index, a - timedelta(days=skip), tolerance)
        if first is not None and last is not None:
            bear = F(last[1]) / F(first[1]) - 1 < F(c["market"]["bearThreshold"])
            flag = "elevated_momentum_crash_exposure_post_bear_market" if bear else "no_bear_market_lookback_flag"
    return {**{name: {s: (v, sector[s]) for s, v in scores.items() if v is not None}
               for name, scores in (("priceOnly", pp), ("surpriseOnly", sp), ("combined", combined))},
            "crashRegimeFlag": flag}


# --------------------------------------------------------------------------- fixtures
SECTORS = ("energy", "tech", "health")


def _cents(rng, lo, hi):
    v = rng.randint(lo * 100, hi * 100)
    return f"{v // 100}.{v % 100:02d}"


def momentum_fixture(seed, first="2026-09-01", last="2027-08-31", names=7):
    """Synthetic master data for momentum_screener: every row carries its own date,
    so later rows can be mutated without touching earlier ones."""
    rng = random.Random(seed)
    d0, d1 = parse_day(first), parse_day(last)
    ids = [f"S{j}" for j in range(names)]
    secs = [{"id": s, "sector": SECTORS[j % 3], "listedFrom": "2020-01-01", "delistDate": None} for j, s in enumerate(ids)]
    prices, market = [], []
    level = {s: rng.randint(2000, 9000) for s in ids}
    idx = 100000
    d = d0
    while d <= d1:
        if d.weekday() < 5:
            for s in ids:
                level[s] = max(100, level[s] + rng.randint(-150, 160))
                prices.append({"securityId": s, "date": iso(d), "close": f"{level[s] // 100}.{level[s] % 100:02d}"})
            idx = max(1000, idx + rng.randint(-900, 850))
            market.append({"date": iso(d), "close": f"{idx // 100}.{idx % 100:02d}"})
        d += timedelta(days=1)
    actions = []
    for j in rng.sample(range(names), 2):
        ex = d0 + timedelta(days=rng.randint(30, (d1 - d0).days - 30))
        while ex.weekday() >= 5:
            ex += timedelta(days=1)
        actions.append({"securityId": ids[j], "exDate": iso(ex), "splitRatio": rng.choice(["2", "3", "0.5"]),
                        "sourceId": f"split-{ids[j]}-{iso(ex)}"})
    earnings, expectations = [], []
    for s in ids:
        for q, anchor in enumerate(("2026-10-20", "2027-01-20", "2027-04-20", "2027-07-20")):
            ann = parse_day(anchor) + timedelta(days=rng.randint(0, 20))
            fp = f"FQ{q}"
            earnings.append({"securityId": s, "fiscalPeriod": fp, "announcementDate": iso(ann),
                             "actualEps": _cents(rng, 0, 3), "sourceId": f"earn-{s}-{fp}"})
            for lagdays in (25, 8, -3):  # two pre-announcement snapshots, one after
                snap = ann - timedelta(days=lagdays)
                expectations.append({"securityId": s, "fiscalPeriod": fp, "snapshotDate": iso(snap),
                                     "consensusEps": _cents(rng, 0, 3), "dispersion": _cents(rng, 0, 1).replace("0.00", "0.05"),
                                     "sourceId": f"cons-{s}-{fp}-{lagdays}"})
    return {"lookbackDays": 63, "skipDays": 7, "priceToleranceDays": 4, "announcementLagDays": 1,
            "maxAnnouncementAgeDays": 120, "surpriseConvention": "standardised_by_dispersion",
            "securities": secs, "prices": prices, "corporateActions": actions, "earnings": earnings,
            "expectations": expectations,
            "market": {"indexId": "synthetic-index", "prices": market, "bearThreshold": "-0.05"},
            "topFraction": "0.5", "evaluation": None, "requestedAssurance": "none"}


def momentum_config(master, as_of):
    c = clone(master)
    c["asOfDate"] = as_of
    return c


def multifactor_fixture(seed, names=8):
    rng = random.Random(seed)
    ids = [f"M{j}" for j in range(names)]
    obs = []
    for s in ids:
        for f in ("value", "quality"):
            for q, (period_end, publish) in enumerate((("2026-09-30", "2026-11-05"), ("2026-12-31", "2027-02-05"),
                                                      ("2027-03-31", "2027-05-05"), ("2027-06-30", "2027-08-05"))):
                pub = parse_day(publish) + timedelta(days=rng.randint(0, 20))
                obs.append({"securityId": s, "factor": f, "value": _cents(rng, -5, 5), "periodEnd": period_end,
                            "publishedDate": iso(pub), "sourceId": f"filing-{s}-{f}-{q}"})
    return {"universe": [{"id": s, "sector": SECTORS[j % 3], "eligibleFrom": "2020-01-01", "eligibleTo": None} for j, s in enumerate(ids)],
            "factors": [{"id": "value", "direction": "higher_better", "weight": "0.6"},
                        {"id": "quality", "direction": "lower_better", "weight": "0.4"}],
            "weightsApprovedBy": "synthetic-committee",
            "policy": {"winsorizeLowerQuantile": "0", "winsorizeUpperQuantile": "1", "standardization": "population_zscore",
                       "sectorNeutral": False, "minimumFactorCoverage": 1, "missingPolicy": "renormalize_available_weights",
                       "maxObservationAgeDays": 200},
            "observations": obs, "evaluation": None, "requestedAssurance": "none"}


def walk_forward_fixture(master, as_ofs, horizon_days, seed, cost="0.0015", buckets=3):
    """Walk-forward request whose every period config holds the full master data
    (including rows dated after that period's decision)."""
    rng = random.Random(seed)
    ids = [s.get("id") for s in master.get("securities", master.get("universe", []))]
    periods = []
    for j, a in enumerate(as_ofs):
        d = parse_day(a)
        cfg = clone(master)
        cfg["asOfDate"] = a
        periods.append({"id": f"p{j}", "config": cfg,
                        "forwardReturns": {i: f"{rng.randint(-900, 900) / 10000:.4f}" for i in ids},
                        "outcomeStartDate": iso(d + timedelta(days=1)),
                        "outcomeEndDate": iso(d + timedelta(days=horizon_days))})
    return {"periods": periods, "buckets": buckets, "roundTripCost": cost, "requestedAssurance": "none"}


# --------------------------------------------------------------------------- mutations
def _after(rows, field, d):
    return [j for j, r in enumerate(rows) if parse_day(r[field]) > d]


def momentum_future_mutations(config, rng):
    """Yield (kind, mutated config) where only rows dated strictly after the config's
    asOfDate are touched. Each kind is applied to a randomly chosen row. A kind with
    no future row to act on is not yielded, so every yielded config differs."""
    d = parse_day(config["asOfDate"])

    def pick(rows, field):
        js = _after(rows, field, d)
        return rng.choice(js) if js else None

    def m(kind, fn):
        c = clone(config)
        if fn(c) is not False:
            yield kind, c

    def price_value(c):
        j = pick(c["prices"], "date")
        if j is None: return False
        c["prices"][j]["close"] = "999.99"

    def price_add(c):
        c["prices"].append({"securityId": c["securities"][0]["id"], "date": iso(d + timedelta(days=rng.randint(1, 40))), "close": "1.23"})
        c["prices"].append({"securityId": "NEWCO", "date": iso(d + timedelta(days=1)), "close": "5"})

    def price_delete_all(c):
        c["prices"] = [p for p in c["prices"] if parse_day(p["date"]) <= d]

    def price_duplicate(c):
        j = pick(c["prices"], "date")
        if j is None: return False
        c["prices"].append(dict(c["prices"][j], close="7.00"))

    def price_corrupt(c):
        j = pick(c["prices"], "date")
        if j is None: return False
        c["prices"][j]["close"] = "-1"

    def split_add(c):
        c["corporateActions"].append({"securityId": c["securities"][1]["id"], "exDate": iso(d + timedelta(days=1)),
                                      "splitRatio": "4", "sourceId": "future-split"})

    def split_delete(c):
        if not _after(c["corporateActions"], "exDate", d): return False
        c["corporateActions"] = [a for a in c["corporateActions"] if parse_day(a["exDate"]) <= d]

    def split_corrupt(c):
        c["corporateActions"].append({"securityId": c["securities"][1]["id"], "exDate": iso(d + timedelta(days=5)),
                                      "splitRatio": "0", "sourceId": "future-bad-split"})

    def earnings_value(c):
        j = pick(c["earnings"], "announcementDate")
        if j is None: return False
        c["earnings"][j]["actualEps"] = "77"

    def earnings_add(c):
        c["earnings"].append({"securityId": c["securities"][0]["id"], "fiscalPeriod": "FQ9",
                              "announcementDate": iso(d + timedelta(days=1)), "actualEps": "50", "sourceId": "future-earn"})

    def earnings_bad_eps(c):
        j = pick(c["earnings"], "announcementDate")
        if j is None: return False
        c["earnings"][j]["actualEps"] = "n/a"

    def expectation_value(c):
        j = pick(c["expectations"], "snapshotDate")
        if j is None: return False
        c["expectations"][j]["consensusEps"] = "-40"

    def expectation_add_unrelated(c):
        c["expectations"].append({"securityId": c["securities"][0]["id"], "fiscalPeriod": "FQ9",
                                  "snapshotDate": iso(d + timedelta(days=2)), "consensusEps": "1", "dispersion": "0.1",
                                  "sourceId": "future-cons-unrelated"})

    def expectation_add_current_period(c):
        # a snapshot dated after d for every (security, fiscal period) that has an announcement on or before d
        seen = set()
        for e in c["earnings"]:
            if parse_day(e["announcementDate"]) <= d:
                seen.add((e["securityId"], e["fiscalPeriod"]))
        for n, (s, fp) in enumerate(sorted(seen)):
            c["expectations"].append({"securityId": s, "fiscalPeriod": fp, "snapshotDate": iso(d + timedelta(days=3)),
                                      "consensusEps": "9", "dispersion": "0.01", "sourceId": f"future-cons-{n}"})

    def expectation_corrupt(c):
        j = pick(c["expectations"], "snapshotDate")
        if j is None: return False
        c["expectations"][j]["dispersion"] = "-0.5"

    def market_value(c):
        for p in c["market"]["prices"]:
            if parse_day(p["date"]) > d:
                p["close"] = "1.00"

    def market_bad_close(c):
        for p in c["market"]["prices"]:
            if parse_day(p["date"]) > d:
                p["close"] = "oops"
                return

    def market_delete(c):
        c["market"]["prices"] = [p for p in c["market"]["prices"] if parse_day(p["date"]) <= d]

    def listed_after(c):
        c["securities"].append({"id": "IPO1", "sector": "tech", "listedFrom": iso(d + timedelta(days=10)), "delistDate": None})

    def delist_after(c):
        c["securities"][2]["delistDate"] = iso(d + timedelta(days=rng.randint(1, 90)))

    for kind, fn in (("price_value", price_value), ("price_add", price_add), ("price_delete_all", price_delete_all),
                     ("price_duplicate", price_duplicate), ("price_corrupt", price_corrupt),
                     ("split_add", split_add), ("split_delete", split_delete), ("split_corrupt", split_corrupt),
                     ("earnings_value", earnings_value), ("earnings_add", earnings_add), ("earnings_bad_eps", earnings_bad_eps),
                     ("expectation_value", expectation_value), ("expectation_add_unrelated", expectation_add_unrelated),
                     ("expectation_add_current_period", expectation_add_current_period),
                     ("expectation_corrupt", expectation_corrupt), ("market_value", market_value),
                     ("market_bad_close", market_bad_close), ("market_delete", market_delete),
                     ("listed_after", listed_after), ("delist_after", delist_after)):
        yield from m(kind, fn)


def multifactor_future_mutations(config, rng):
    d = parse_day(config["asOfDate"])
    future = _after(config["observations"], "publishedDate", d)

    def m(kind, fn):
        c = clone(config)
        if fn(c) is not False:
            yield kind, c

    def value(c):
        if not future: return False
        c["observations"][rng.choice(future)]["value"] = "123.45"

    def add(c):
        c["observations"].append({"securityId": c["universe"][0]["id"], "factor": "value", "value": "99",
                                  "periodEnd": iso(d), "publishedDate": iso(d + timedelta(days=1)), "sourceId": "future-restatement"})

    def delete_all(c):
        c["observations"] = [o for o in c["observations"] if parse_day(o["publishedDate"]) <= d]

    def duplicate_stamp(c):
        if not future: return False
        c["observations"].append(dict(c["observations"][rng.choice(future)], value="1", sourceId="future-dup"))

    def bad_value(c):
        if not future: return False
        c["observations"][rng.choice(future)]["value"] = "1e3"

    def published_before_period(c):
        c["observations"].append({"securityId": c["universe"][0]["id"], "factor": "value", "value": "1",
                                  "periodEnd": iso(d + timedelta(days=30)), "publishedDate": iso(d + timedelta(days=2)),
                                  "sourceId": "future-bad-chronology"})

    def unknown_factor(c):
        c["observations"].append({"securityId": c["universe"][0]["id"], "factor": "sentiment", "value": "1",
                                  "periodEnd": iso(d), "publishedDate": iso(d + timedelta(days=2)), "sourceId": "future-unknown"})

    def eligible_after(c):
        c["universe"].append({"id": "IPO1", "sector": "tech", "eligibleFrom": iso(d + timedelta(days=5)), "eligibleTo": None})

    def eligible_to_after(c):
        c["universe"][1]["eligibleTo"] = iso(d + timedelta(days=rng.randint(1, 60)))

    for kind, fn in (("obs_value", value), ("obs_add", add), ("obs_delete_all", delete_all),
                     ("obs_duplicate_stamp", duplicate_stamp), ("obs_bad_value", bad_value),
                     ("obs_published_before_period", published_before_period), ("obs_unknown_factor", unknown_factor),
                     ("universe_eligible_after", eligible_after), ("universe_eligible_to_after", eligible_to_after)):
        yield from m(kind, fn)


def visible_rows(config):
    """Everything in a screen config that is known on its decision date: rows dated
    on or before it, names listed or eligible by then, and every undated field.
    An end date after the decision date reads as open-ended, which is how it looks
    on that day. Row order is kept."""
    d = config["asOfDate"]
    parse_day(d)
    dated = {"prices": "date", "corporateActions": "exDate", "earnings": "announcementDate",
             "expectations": "snapshotDate", "observations": "publishedDate"}
    spans = {"securities": ("listedFrom", "delistDate"), "universe": ("eligibleFrom", "eligibleTo")}
    view = {}
    for key, value in config.items():  # ISO days sort as text
        if key in dated:
            view[key] = [r for r in value if r[dated[key]] <= d]
        elif key in spans:
            start, end = spans[key]
            view[key] = [{**r, end: r[end] if r[end] is not None and r[end] <= d else None} for r in value if r[start] <= d]
        elif key == "market" and value is not None:
            view[key] = {**value, "prices": [p for p in value["prices"] if p["date"] <= d]}
        else:
            view[key] = value
    return view


# --------------------------------------------------------------------------- canonical comparison
# Exact locations of the input echo and the input digests ("*" is any list item or key).
# A field with one of these names anywhere else is compared like any other.
INPUT_ECHO = ("input", "configurationSha256", "periods.*.producerConfigurationSha256",
              "rankings.*.periods.*.producerConfigurationSha256")


def strip(obj, drop=INPUT_ECHO):
    """Copy of ``obj`` without the exact dotted paths in ``drop``."""
    rules = [path.split(".") if isinstance(path, str) else path for path in drop]

    def inner(name):
        return [rule[1:] for rule in rules if len(rule) > 1 and rule[0] in ("*", name)]
    if isinstance(obj, dict):
        gone = {rule[0] for rule in rules if len(rule) == 1}
        return {k: strip(v, inner(k)) for k, v in obj.items() if k not in gone}
    if isinstance(obj, list):
        return [strip(v, inner(None)) for v in obj]
    return obj


def decision_bytes(obj, drop=INPUT_ECHO):
    """Canonical JSON bytes of an output with the input echo and input digests removed
    (those necessarily change when any input byte changes)."""
    return json.dumps(strip(obj, drop), sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def changed_paths(a, b, prefix=""):
    """Dotted paths at which two JSON-like values differ (top-level-first)."""
    if type(a) is not type(b):
        return [prefix or "."]
    if isinstance(a, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            p = f"{prefix}.{k}" if prefix else k
            if k not in a or k not in b:
                out.append(p)
            else:
                out.extend(changed_paths(a[k], b[k], p))
        return out
    if isinstance(a, list):
        if len(a) != len(b):
            return [prefix or "."]
        out = []
        for j, (x, y) in enumerate(zip(a, b)):
            out.extend(changed_paths(x, y, f"{prefix}.{j}" if prefix else str(j)))
        return out
    return [] if a == b else [prefix or "."]


def run_view(run, config, drop=INPUT_ECHO):
    """(None, stripped output) on success, or ('refused:<code>', None) if the run raised."""
    try:
        return None, strip(run(clone(config)), drop)
    except Exception as error:  # noqa: BLE001 - any refusal is recorded by code
        return f"refused:{getattr(error, 'code', type(error).__name__)}", None


def classify(run, base_config, mutated_config, drop=INPUT_ECHO, base_view=None, sink=None):
    """'identical', 'refused:<code>' (mutated run raised: liveness leak) or
    'changed:<top-level keys>' (value leak). The base run must succeed.
    ``base_view`` may carry a precomputed stripped base output; ``sink`` (a list)
    receives the stripped mutated output when there is one."""
    base = base_view if base_view is not None else strip(run(clone(base_config)), drop)
    refused, out = run_view(run, mutated_config, drop)
    if refused:
        return refused
    if sink is not None:
        sink.append(out)
    if decision_bytes(base, ()) == decision_bytes(out, ()):  # refuses NaN and infinity
        return "identical"
    tops = sorted({p.split(".")[0] if not p.startswith("coverage.") else p for p in changed_paths(base, out)})
    return "changed:" + ",".join(tops)
