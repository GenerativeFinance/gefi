"""GF-M83 deposit behaviour baselines: pass-through beta, retention, balances.

Three targets are kept distinct:

* pricing beta per segment: OLS of the change in deposit rate on the change in
  policy rate (with intercept) over consecutive observations, plus the
  cumulative beta (total deposit move / total policy move). Coefficients are
  exact rationals; the standard error is a float (square root).
* account retention: Kaplan-Meier survival from account opening. A customer
  closure/withdrawal is the event; an internal product migration is censored by
  default and is reported separately, with a migration-as-exit sensitivity.
* aggregate balances: balance growth from a reference date to the cutoff, with
  and without balances flagged by the supplied transient (surge) definition.
  Surge-flagged accounts are never dropped from any denominator.

Nothing after the information cutoff is used: later observations, events and
balance snapshots are counted as excluded and treated as unknown.
"""

from __future__ import annotations

from fractions import Fraction
import math

from .cash import NumericalError, amount, day, format_money, integer
from .grounding import gid
from .reference_common import blocked, fields, metadata, ratio

VERSION = "deposit-behavior-1.0.0"


def _ols(xs, ys):
    n = len(xs)
    if n < 3:
        return {"status": "unavailable", "reason": "fewer_than_three_rate_changes", "observations": n}
    mx, my = Fraction(sum(xs), n), Fraction(sum(ys), n)
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return {"status": "unavailable", "reason": "no_policy_rate_variation", "observations": n}
    beta = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    alpha = my - beta * mx
    rss = sum((y - alpha - beta * x) ** 2 for x, y in zip(xs, ys))
    se = math.sqrt(float(rss / (n - 2) / sxx))
    return {"status": "estimated", "observations": n, "beta": ratio(beta), "interceptPpm": ratio(alpha),
            "betaStandardError": se, "residualSumSquaresPpm2": ratio(rss)}


def _km(rows, horizons):
    """rows: (duration_days, event_bool). Exact Kaplan-Meier with risk sets."""
    times = sorted({d for d, e in rows if e})
    survival, steps = Fraction(1), []
    for t in times:
        at_risk = sum(1 for d, _ in rows if d >= t)
        events = sum(1 for d, e in rows if e and d == t)
        survival *= Fraction(at_risk - events, at_risk)
        steps.append({"day": t, "atRisk": at_risk, "events": events, "survival": ratio(survival)})
    out = []
    for h in horizons:
        s = Fraction(1)
        for step in steps:
            if step["day"] <= h:
                s = Fraction(int(step["survival"]["numerator"]), int(step["survival"]["denominator"]))
        at_risk = sum(1 for d, _ in rows if d >= h)
        out.append({"day": h, "survival": ratio(s), "atRisk": at_risk,
                    "status": "estimated" if at_risk else "beyond_follow_up"})
    return steps, out


def deposit_behavior(c: dict) -> dict:
    fields(c, "requestedAssurance currency minorDigits informationCutoff balanceReferenceDate surgeDefinitionId retentionHorizonsDays segments rateObservations accounts", "depositBehavior")
    meta = metadata(c, "GF-M83", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    format_money("0", c["currency"], c["minorDigits"])
    cutoff = day(c["informationCutoff"], "informationCutoff")
    reference = day(c["balanceReferenceDate"], "balanceReferenceDate")
    if reference >= cutoff:
        raise NumericalError("REFERENCE_AFTER_CUTOFF", "balanceReferenceDate")
    gid(c["surgeDefinitionId"], "surgeDefinitionId")
    horizons = c["retentionHorizonsDays"]
    if not isinstance(horizons, list) or not 1 <= len(horizons) <= 16 or horizons != sorted(set(horizons)):
        raise NumericalError("HORIZONS", "retentionHorizonsDays")
    horizons = [integer(h, 1, 36500, "retentionHorizonsDays") for h in horizons]
    if not isinstance(c["segments"], list) or not 1 <= len(c["segments"]) <= 32 or len(set(c["segments"])) != len(c["segments"]):
        raise NumericalError("SEGMENTS", "segments")
    segments = [gid(s, "segment") for s in c["segments"]]
    excluded = {"rateObservations": 0, "accountEvents": 0, "balanceSnapshots": 0, "accountsOpenedAfterCutoff": 0}

    # Pricing beta.
    series = {s: {} for s in segments}
    if not isinstance(c["rateObservations"], list) or len(c["rateObservations"]) > 20000:
        raise NumericalError("OBSERVATION_LIMIT", "rateObservations")
    for o in c["rateObservations"]:
        fields(o, "segment date depositRatePpm policyRatePpm", "rateObservation")
        if o["segment"] not in series:
            raise NumericalError("UNKNOWN_SEGMENT", "rateObservation.segment")
        when = day(o["date"], "rateObservation.date")
        dep = integer(o["depositRatePpm"], -100_000, 500_000, "depositRatePpm")
        pol = integer(o["policyRatePpm"], -100_000, 500_000, "policyRatePpm")
        if when in series[o["segment"]]:
            raise NumericalError("DUPLICATE_OBSERVATION", o["segment"])
        if when > cutoff:
            excluded["rateObservations"] += 1
            continue
        series[o["segment"]][when] = (dep, pol)
    betas = {}
    for s in segments:
        pts = [series[s][d] for d in sorted(series[s])]
        dx = [b[1] - a[1] for a, b in zip(pts, pts[1:])]
        dy = [b[0] - a[0] for a, b in zip(pts, pts[1:])]
        est = _ols(dx, dy)
        total_policy = sum(dx)
        est["cumulativeBeta"] = ratio(Fraction(sum(dy), total_policy)) if total_policy else None
        betas[s] = est

    # Accounts: retention and balances.
    if not isinstance(c["accounts"], list) or len(c["accounts"]) > 50000:
        raise NumericalError("ACCOUNT_LIMIT", "accounts")
    by_segment = {s: [] for s in segments}
    seen = set()
    for a in c["accounts"]:
        fields(a, "id segment openDate exit snapshots", "account")
        aid = gid(a["id"], "account.id")
        if aid in seen or a["segment"] not in by_segment:
            raise NumericalError("ACCOUNT_TERMS", aid)
        seen.add(aid)
        opened = day(a["openDate"], f"{aid}.openDate")
        if opened > cutoff:
            excluded["accountsOpenedAfterCutoff"] += 1
            continue
        exit_kind, exit_day = None, None
        if a["exit"] is not None:
            fields(a["exit"], "date kind", "exit")
            exit_day = day(a["exit"]["date"], f"{aid}.exit.date")
            if a["exit"]["kind"] not in ("customer_closure", "internal_migration") or exit_day < opened:
                raise NumericalError("EXIT_TERMS", aid)
            if exit_day > cutoff:  # future status is unknown at the cutoff
                excluded["accountEvents"] += 1
                exit_day = None
            else:
                exit_kind = a["exit"]["kind"]
        if not isinstance(a["snapshots"], list) or len(a["snapshots"]) > 400:
            raise NumericalError("SNAPSHOT_LIMIT", aid)
        snaps, dates = [], set()
        for sn in a["snapshots"]:
            fields(sn, "date balanceMinor surgeMinor", "snapshot")
            when = day(sn["date"], f"{aid}.snapshot.date")
            bal, surge = amount(sn["balanceMinor"], aid), amount(sn["surgeMinor"], aid)
            if when in dates or bal < 0 or not 0 <= surge <= bal:
                raise NumericalError("SNAPSHOT_TERMS", aid)
            dates.add(when)
            if when > cutoff:
                excluded["balanceSnapshots"] += 1
                continue
            snaps.append((when, bal, surge))
        snaps.sort()
        end = exit_day or cutoff
        by_segment[a["segment"]].append({"id": aid, "duration": (end - opened).days,
                                         "exit": exit_kind, "snaps": snaps, "exitDay": exit_day})

    def balance_at(acct, when):
        if acct["exitDay"] is not None and acct["exitDay"] <= when:
            return 0, 0
        last = (0, 0)
        for d, b, s in acct["snaps"]:
            if d <= when:
                last = (b, s)
        return last

    seg_out = []
    for s in segments:
        accts = by_segment[s]
        rows = [(x["duration"], x["exit"] == "customer_closure") for x in accts]
        rows_alt = [(x["duration"], x["exit"] is not None) for x in accts]
        steps, retention = _km(rows, horizons) if rows else ([], [])
        _, alt = _km(rows_alt, horizons) if rows else ([], [])
        b_ref = sum(balance_at(x, reference)[0] for x in accts)
        b_cut = sum(balance_at(x, cutoff)[0] for x in accts)
        s_ref = sum(balance_at(x, reference)[1] for x in accts)
        s_cut = sum(balance_at(x, cutoff)[1] for x in accts)

        def growth(a, b):
            return ratio(Fraction(b, a) - 1) if a else None

        surge_accounts = sum(1 for x in accts if any(sn[2] for sn in x["snaps"]))
        seg_out.append({
            "segment": s,
            "pricingBeta": betas[s],
            "accounts": {"inCohort": len(accts),
                         "customerClosures": sum(1 for x in accts if x["exit"] == "customer_closure"),
                         "internalMigrations": sum(1 for x in accts if x["exit"] == "internal_migration"),
                         "openAtCutoff": sum(1 for x in accts if x["exit"] is None),
                         "withSurgeFlag": surge_accounts},
            "retention": {"event": "customer_closure", "migration": "censored", "steps": steps, "atHorizons": retention},
            "retentionMigrationAsExit": alt,
            "balances": {
                "referenceDate": reference.isoformat(), "cutoffDate": cutoff.isoformat(),
                "allBalancesMinor": {"reference": str(b_ref), "cutoff": str(b_cut), "growth": growth(b_ref, b_cut)},
                "excludingSurgeMinor": {"reference": str(b_ref - s_ref), "cutoff": str(b_cut - s_cut),
                                        "growth": growth(b_ref - s_ref, b_cut - s_cut)},
                "surgeDefinitionId": c["surgeDefinitionId"],
                "denominatorAccounts": len(accts),
            },
        })
    return {
        **meta,
        "computationStatus": "computed",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "informationCutoff": cutoff.isoformat(),
        "excludedAfterCutoff": excluded,
        "segments": seg_out,
        "targets": ["pricing_beta", "account_retention", "aggregate_balance_growth"],
        "forecastAccuracy": "not_evaluated_no_holdout",
        "surgeDefinitionValidation": "supplied_not_validated",
    }
