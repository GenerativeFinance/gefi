"""GF-M82 exact repricing quotas and explicitly selected minor-unit allocation.

Reuses the accepted IRRBB principal schedule. This is a research gap ledger,
not EVE/NII, a regulatory rule pack or an approved posting instruction.
"""
from bisect import bisect_left
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json

from .cash import amount, day, format_money, integer, round_even
from .irrbb import _principal
from .reference_common import NumericalError, decimal, fields, identity, ratio

VERSION = "irrbb-gap-ledger-1.0.0"
METHODS = ("half_even_sides_then_net", "largest_remainder_sides_then_net")
MAX_INPUT_BYTES = 2_000_000
MAX_OUTPUT_BYTES = 8_000_000


def _post(values, opening, method):
    if min(values) < 0 or sum(values) != opening:
        raise NumericalError("EXACT_PRINCIPAL_RECONCILIATION", "bucketQuotas")
    if method == METHODS[0]:
        return [round_even(v.numerator, v.denominator) for v in values]
    posted = [v.numerator // v.denominator for v in values]
    count = opening - sum(posted)
    if not 0 <= count < len(values):
        raise NumericalError("ALLOCATION_REMAINDER_INVARIANT", "bucketQuotas")
    priority = sorted(range(len(values)), key=lambda i: (-(values[i]-posted[i]), i))
    for i in priority[:count]:
        if values[i] == posted[i]:
            raise NumericalError("ALLOCATION_REMAINDER_INVARIANT", "bucketQuotas")
        posted[i] += 1
    if sum(posted) != opening:
        raise NumericalError("POSTED_PRINCIPAL_RECONCILIATION", "bucketQuotas")
    return posted


def irrbb_gap_ledger(c):
    fields(c, "currency minorDigits reportingDate periodsPerYear maximumPeriod bucketEnds postingPolicy instruments", "irrbbGapLedger")
    format_money("0", c["currency"], c["minorDigits"])
    reporting = day(c["reportingDate"], "reportingDate")
    m = c["periodsPerYear"]
    if type(m) is not int or m not in (1, 2, 4, 12):
        raise NumericalError("PERIODS_PER_YEAR", "periodsPerYear")
    maximum = integer(c["maximumPeriod"], 1, 120, "maximumPeriod")
    edges = c["bucketEnds"]
    if not isinstance(edges, list) or not 1 <= len(edges) <= 32:
        raise NumericalError("GAP_BUCKETS", "bucketEnds")
    edges = [integer(e, 1, maximum, "bucketEnds") for e in edges]
    if edges != sorted(set(edges)):
        raise NumericalError("GAP_BUCKET_ORDER", "bucketEnds")
    policy = c["postingPolicy"]
    fields(policy, "id version method ownerId sourceId jurisdiction effectiveFrom effectiveUntil", "postingPolicy")
    for key in ("id", "version", "ownerId", "sourceId", "jurisdiction"):
        identity(policy[key], "postingPolicy."+key)
    if policy["method"] not in METHODS:
        raise NumericalError("POSTING_POLICY", "postingPolicy.method")
    start = day(policy["effectiveFrom"], "postingPolicy.effectiveFrom")
    end = None if policy["effectiveUntil"] is None else day(policy["effectiveUntil"], "postingPolicy.effectiveUntil")
    if start > reporting or (end is not None and (end < start or reporting > end)):
        raise NumericalError("POLICY_DATE", "postingPolicy")
    if not isinstance(c["instruments"], list) or len(c["instruments"]) > 500:
        raise NumericalError("INSTRUMENT_LIMIT", "instruments")

    size = len(edges)+1  # the final open-ended bucket always remains visible
    quotas = {side: [Fraction(0)]*size for side in ("asset", "liability")}
    opening = {"asset": 0, "liability": 0}
    seen, details = set(), []
    for i in c["instruments"]:
        fields(i, "id sourceId side kind notionalMinor maturityPeriods amortisation runOffProfile", "instrument")
        iid = identity(i["id"], "instrument.id")
        identity(i["sourceId"], "instrument.sourceId")
        if iid in seen or i["side"] not in ("asset", "liability") or i["kind"] not in ("fixed", "floating", "nmd"):
            raise NumericalError("INSTRUMENT_TERMS", iid)
        seen.add(iid)
        n = amount(i["notionalMinor"], iid+".notionalMinor")
        if n <= 0:
            raise NumericalError("NOTIONAL", iid)
        t = integer(i["maturityPeriods"], 1, maximum, iid+".maturityPeriods")
        profile = i["runOffProfile"]
        if i["kind"] == "nmd":
            if i["amortisation"] is not None or not isinstance(profile, list) or len(profile) != t:
                raise NumericalError("NMD_TERMS", iid)
            profile = [decimal(v, iid+".runOffProfile") for v in profile]
            if min(profile) < 0 or sum(profile) > 1:
                raise NumericalError("RUN_OFF_PROFILE", iid)
        elif profile is not None or i["amortisation"] not in ("bullet", "linear"):
            raise NumericalError("INSTRUMENT_TERMS", iid)
        flows = [(1, Fraction(n))] if i["kind"] == "floating" else list(enumerate(
            _principal(i["kind"], n, t, i["amortisation"], profile, True), 1))
        allocations = [Fraction(0)]*size
        for period, principal in flows:
            allocations[bisect_left(edges, period)] += principal
        if sum(allocations) != n:
            raise NumericalError("EXACT_PRINCIPAL_RECONCILIATION", iid)
        opening[i["side"]] += n
        quotas[i["side"]] = [a+b for a,b in zip(quotas[i["side"]], allocations)]
        details.append({"id": iid, "sourceId": i["sourceId"], "side": i["side"],
            "notionalMinor": str(n), "exactBuckets": [ratio(v) for v in allocations]})

    posted = {s: _post(quotas[s], opening[s], policy["method"]) for s in quotas}
    rows, cumulative, posted_cumulative = [], Fraction(0), 0
    for index, end in enumerate([*edges, None]):
        a,l = quotas["asset"][index], quotas["liability"][index]
        pa,pl = posted["asset"][index], posted["liability"][index]
        gap = a-l
        cumulative += gap
        posted_gap = pa-pl
        posted_cumulative += posted_gap
        rows.append({"index": index, "afterPeriod": 0 if index == 0 else edges[index-1], "upToPeriod": end,
            "exact": {"assetsMinor": ratio(a), "liabilitiesMinor": ratio(l), "gapMinor": ratio(gap), "cumulativeGapMinor": ratio(cumulative)},
            "posted": {"assetsMinor": str(pa), "liabilitiesMinor": str(pl), "gapMinor": str(posted_gap), "cumulativeGapMinor": str(posted_cumulative)},
            "roundingDelta": {"assetsMinor": ratio(pa-a), "liabilitiesMinor": ratio(pl-l),
                "gapMinor": ratio(posted_gap-gap), "cumulativeGapMinor": ratio(posted_cumulative-cumulative)}})
    total_a,total_l = sum(posted["asset"]),sum(posted["liability"])
    original_net = opening["asset"]-opening["liability"]
    if cumulative != original_net or posted_cumulative != total_a-total_l:
        raise NumericalError("GAP_LEDGER_RECONCILIATION", "buckets")
    digest = sha256(json.dumps(c, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()
    return {"model": "GF-M82", "modelVersion": VERSION, "configurationSha256": digest,
        "computationStatus": "computed_research", "experimentStatus": "not_run",
        "experimentScope": "unregistered_gap_ledger_supplement", "currency": c["currency"],
        "minorDigits": c["minorDigits"], "reportingDate": c["reportingDate"], "periodsPerYear": m,
        "postingPolicy": deepcopy(policy), "policyStatus": "caller_supplied_not_approved",
        "sourceIdentityStatus": "caller_declared_not_registry_verified", "coverage": "supplied_positions_only",
        "repricingConvention": "fixed_runoff_floating_next_period_nmd_supplied_profile_terminal_residual",
        "allocationLevel": "portfolio_side_bucket_not_instrument_postings",
        "largestRemainderTieBreak": "earlier_bucket_first_including_overflow_last",
        "opening": {"assetsMinor": str(opening["asset"]), "liabilitiesMinor": str(opening["liability"]), "netMinor": str(original_net)},
        "postedTotals": {"assetsMinor": str(total_a), "liabilitiesMinor": str(total_l), "netMinor": str(total_a-total_l)},
        "totalRoundingDeltaMinor": {"assets": str(total_a-opening["asset"]), "liabilities": str(total_l-opening["liability"]),
            "net": str(total_a-total_l-original_net)},
        "exactPrincipalResidualMinor": {s: ratio(sum(quotas[s])-opening[s]) for s in quotas},
        "buckets": rows, "instruments": details, "input": deepcopy(c),
        "limitations": ["Analytical repricing principal only; not EVE, NII, contractual cash or a supervisory outlier test",
            "Policy, source, jurisdiction and behavioural schedules are caller supplied, not verified or approved",
            "No calendar-day mapping, reset lags, embedded optionality, basis-risk or automatic off-balance-sheet classification",
            "Half-even side posting may leave visible portfolio rounding differences; no balancing adjustment is applied",
            "Largest remainder apportions known whole minor units over exact quotas; no missing economic amount is inferred",
            "No authorized service activation, empirical validation or regulatory certification is established"]}


def main():
    """Bounded research JSON worker; authorization remains with the control API."""
    import argparse
    import sys
    from pathlib import Path
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Create a new artifact exclusively; default writes stdout")
    args = parser.parse_args()

    def unique(pairs):
        result = {}
        for key,value in pairs:
            if key in result:
                raise NumericalError("DUPLICATE_JSON_KEY", "input")
            result[key] = value
        return result

    def nonfinite(_):
        raise NumericalError("NONFINITE_JSON", "input")

    try:
        raw = sys.stdin.buffer.read(MAX_INPUT_BYTES+1)
        if len(raw) > MAX_INPUT_BYTES:
            raise NumericalError("INPUT_BYTES_LIMIT", "input")
        config = json.loads(raw, object_pairs_hook=unique, parse_constant=nonfinite)
        result = irrbb_gap_ledger(config)
        output = (json.dumps(result, indent=2, sort_keys=True, allow_nan=False)+"\n").encode()
        if len(output) > MAX_OUTPUT_BYTES:
            raise NumericalError("OUTPUT_BYTES_LIMIT", "output")
        if args.output is None:
            sys.stdout.buffer.write(output)
        else:
            with args.output.open("xb") as artifact:
                artifact.write(output)
        return 0
    except NumericalError as error:
        code,field = error.code,error.field
    except (ValueError, UnicodeError, RecursionError):
        code,field = "INVALID_JSON","input"
    except FileExistsError:
        code,field = "OUTPUT_EXISTS","output"
    except OSError:
        code,field = "FILE_IO","input/output"
    print(json.dumps({"status":"refused","code":code,"field":field}, sort_keys=True), file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
