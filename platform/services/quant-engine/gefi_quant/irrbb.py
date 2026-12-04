"""GF-M82 banking-book interest-rate risk: EVE and NII as separate measures.

Periodic grid with m periods per year. The supplied zero curve z_t (annual
nominal, periodic compounding) gives DF_t = (1 + z_t/m)^-t and one-period
forwards f_t = DF_{t-1}/DF_t - 1, all exact rationals. A shock adds basis points
to every tenor (parallel) or per tenor (supplied), optionally floored.

* fixed: coupon/m on the opening balance; bullet or linear amortisation.
* floating: resets every period to f_t + spread/m; period 1 pays the supplied
  current coupon. A zero-spread bullet floater that resets at f_1 is worth par.
* nmd (non-maturity deposit): behavioural treatment runs the balance off per
  the supplied profile and reprices by beta x shock; contractual treatment
  repays everything in period 1 at the unshocked deposit rate.

EVE is the discounted value of run-off cash flows (assets minus liabilities).
NII is interest over the horizon under the declared balance-sheet treatment:
``run_off`` (no replacement) or ``constant_balance_sheet`` (repaid principal
is replaced at f_t + replacement spread, or the shocked deposit rate for nmd).
"""

from __future__ import annotations

from fractions import Fraction

from .cash import NumericalError, amount, format_money, integer
from .grounding import gid
from .reference_common import blocked, decimal, fields, metadata, posted, ratio

VERSION = "irrbb-1.0.0"
PPM = 1_000_000


def _principal(kind, notional, maturity, amortisation, profile, behavioural):
    """Principal repayments per period 1..maturity (exactly summing to notional)."""
    flows = [Fraction(0)] * maturity
    if kind == "nmd":
        if not behavioural:
            flows[0] = Fraction(notional)
            return flows
        for t, share in enumerate(profile):
            flows[t] = share * notional
        flows[len(profile) - 1] += notional - sum(flows)
        return flows
    if amortisation == "bullet":
        flows[-1] = Fraction(notional)
    else:
        flows = [Fraction(notional, maturity)] * maturity
    return flows


def irrbb(c: dict) -> dict:
    fields(c, "requestedAssurance currency minorDigits periodsPerYear niiHorizonPeriods balanceSheetTreatment baseCurvePpm floorPpm shocks gapBucketsPeriods instruments", "irrbb")
    meta = metadata(c, "GF-M82", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    format_money("0", c["currency"], c["minorDigits"])
    m = c["periodsPerYear"]
    if m not in (1, 2, 4, 12):
        raise NumericalError("PERIODS_PER_YEAR", "periodsPerYear")
    if not isinstance(c["baseCurvePpm"], list) or not 1 <= len(c["baseCurvePpm"]) <= 120:
        raise NumericalError("CURVE_LENGTH", "baseCurvePpm")
    n = len(c["baseCurvePpm"])
    base = [integer(z, -50_000, 500_000, "baseCurvePpm") for z in c["baseCurvePpm"]]
    floor = None if c["floorPpm"] is None else integer(c["floorPpm"], -50_000, 500_000, "floorPpm")
    horizon = integer(c["niiHorizonPeriods"], 1, n, "niiHorizonPeriods")
    treatment = c["balanceSheetTreatment"]
    if treatment not in ("run_off", "constant_balance_sheet"):
        raise NumericalError("BALANCE_SHEET_TREATMENT", "balanceSheetTreatment")

    shocks = [{"id": "base", "bps": [0] * n}]
    if not isinstance(c["shocks"], list) or len(c["shocks"]) > 16:
        raise NumericalError("SHOCK_LIMIT", "shocks")
    for s in c["shocks"]:
        fields(s, "id kind bps", "shock")
        sid = gid(s["id"], "shock.id")
        if sid in {x["id"] for x in shocks}:
            raise NumericalError("DUPLICATE_SHOCK", sid)
        if s["kind"] == "parallel":
            bps = [integer(s["bps"], -1000, 1000, f"{sid}.bps")] * n
        elif s["kind"] == "tenor":
            if not isinstance(s["bps"], list) or len(s["bps"]) != n:
                raise NumericalError("SHOCK_LENGTH", sid)
            bps = [integer(b, -1000, 1000, f"{sid}.bps") for b in s["bps"]]
        else:
            raise NumericalError("SHOCK_KIND", sid)
        shocks.append({"id": sid, "bps": bps, "kind": s["kind"]})

    buckets = c["gapBucketsPeriods"]
    if not isinstance(buckets, list) or not 1 <= len(buckets) <= 32 or buckets != sorted(set(buckets)):
        raise NumericalError("GAP_BUCKETS", "gapBucketsPeriods")
    buckets = [integer(b, 1, n, "gapBucketsPeriods") for b in buckets]

    if not isinstance(c["instruments"], list) or not 1 <= len(c["instruments"]) <= 500:
        raise NumericalError("INSTRUMENT_LIMIT", "instruments")
    book, ids = [], set()
    for i in c["instruments"]:
        fields(i, "id side kind notionalMinor maturityPeriods amortisation couponPpm spreadPpm replacementSpreadPpm nmd", "instrument")
        iid = gid(i["id"], "instrument.id")
        if iid in ids or i["side"] not in ("asset", "liability") or i["kind"] not in ("fixed", "floating", "nmd"):
            raise NumericalError("INSTRUMENT_TERMS", iid)
        ids.add(iid)
        notional = amount(i["notionalMinor"], iid)
        if notional <= 0:
            raise NumericalError("NOTIONAL", iid)
        maturity = integer(i["maturityPeriods"], 1, n, f"{iid}.maturityPeriods")
        row = {"id": iid, "sign": 1 if i["side"] == "asset" else -1, "kind": i["kind"], "notional": notional,
               "maturity": maturity, "amortisation": i["amortisation"], "profile": None}
        if i["kind"] == "nmd":
            if i["couponPpm"] is not None or i["spreadPpm"] is not None or i["amortisation"] is not None or i["replacementSpreadPpm"] is not None:
                raise NumericalError("NMD_TERMS", iid)
            fields(i["nmd"], "ratePpm passThroughBeta runOffProfile", "nmd")
            row["rate"] = integer(i["nmd"]["ratePpm"], 0, 500_000, f"{iid}.ratePpm")
            row["beta"] = decimal(i["nmd"]["passThroughBeta"], f"{iid}.beta")
            prof = i["nmd"]["runOffProfile"]
            if not 0 <= row["beta"] <= 1 or not isinstance(prof, list) or len(prof) != maturity:
                raise NumericalError("NMD_TERMS", iid)
            row["profile"] = [decimal(x, f"{iid}.runOff") for x in prof]
            if min(row["profile"]) < 0 or sum(row["profile"]) > 1:
                raise NumericalError("RUN_OFF_PROFILE", iid)
        else:
            if i["nmd"] is not None or i["amortisation"] not in ("bullet", "linear"):
                raise NumericalError("INSTRUMENT_TERMS", iid)
            row["coupon"] = integer(i["couponPpm"], -50_000, 500_000, f"{iid}.couponPpm")
            if i["kind"] == "floating":
                row["spread"] = integer(i["spreadPpm"], -50_000, 500_000, f"{iid}.spreadPpm")
            elif i["spreadPpm"] is not None:
                raise NumericalError("FIXED_HAS_NO_SPREAD", iid)
            if treatment == "constant_balance_sheet" and i["kind"] == "fixed":
                row["replacement"] = integer(i["replacementSpreadPpm"], -50_000, 500_000, f"{iid}.replacementSpreadPpm")
            elif i["replacementSpreadPpm"] is not None and i["kind"] == "floating":
                raise NumericalError("FLOATING_REPLACES_AT_OWN_SPREAD", iid)
        book.append(row)

    def curve(shock):
        rates = []
        for z, b in zip(base, shock["bps"]):
            r = z + 100 * b
            rates.append(max(r, floor) if floor is not None and shock["id"] != "base" else r)
        df = [Fraction(1)]
        for t, r in enumerate(rates, 1):
            df.append(Fraction(PPM * m, PPM * m + r) ** t)
        fwd = [None] + [df[t - 1] / df[t] - 1 for t in range(1, n + 1)]
        return rates, df, fwd

    def run(shock, behavioural):
        rates, df, fwd = curve(shock)
        eve, nii, reconciliation = Fraction(0), Fraction(0), 0
        detail = []
        for b in book:
            T = b["maturity"]
            principal = _principal(b["kind"], b["notional"], T, b["amortisation"], b["profile"], behavioural)
            reconciliation += abs(sum(principal) - b["notional"])
            if b["kind"] == "nmd":
                shift = Fraction(shock["bps"][0] * 100) * b["beta"] if behavioural else 0
                deposit = (Fraction(b["rate"]) + shift) / (PPM * m)
                if deposit < 0:
                    deposit = Fraction(0)
            balance, pv, income = Fraction(b["notional"]), Fraction(0), Fraction(0)
            for t in range(1, T + 1):
                if b["kind"] == "fixed":
                    rate = Fraction(b["coupon"], PPM * m)
                elif b["kind"] == "floating":
                    rate = Fraction(b["coupon"], PPM * m) if t == 1 else fwd[t] + Fraction(b["spread"], PPM * m)
                else:
                    rate = deposit
                interest = balance * rate
                pv += (interest + principal[t - 1]) * df[t]
                if t <= horizon:
                    income += interest
                balance -= principal[t - 1]
            if treatment == "constant_balance_sheet":
                # Repaid principal is replaced and held, earning the replacement rate each horizon period.
                repaid = Fraction(0)
                for t in range(1, horizon + 1):
                    if b["kind"] == "nmd":
                        rate = deposit
                    elif b["kind"] == "floating":
                        rate = fwd[t] + Fraction(b["spread"], PPM * m)
                    else:
                        rate = fwd[t] + Fraction(b["replacement"], PPM * m)
                    income += repaid * rate
                    repaid += principal[t - 1] if t <= T else 0
            eve += b["sign"] * pv
            nii += b["sign"] * income
            detail.append({"id": b["id"], "presentValue": ratio(b["sign"] * pv), "horizonInterest": ratio(b["sign"] * income)})
        return {"eve": eve, "nii": nii, "rates": rates, "instruments": detail, "principalResidual": reconciliation}

    out, behaviour_sensitivity = [], []
    base_b, base_c = run(shocks[0], True), run(shocks[0], False)
    for s in shocks:
        b = base_b if s["id"] == "base" else run(s, True)
        k = base_c if s["id"] == "base" else run(s, False)
        out.append({
            "shockId": s["id"],
            "shockedCurvePpm": b["rates"],
            "eveMinor": str(posted(b["eve"])),
            "deltaEveMinor": str(posted(b["eve"] - base_b["eve"])),
            "niiMinor": str(posted(b["nii"])),
            "deltaNiiMinor": str(posted(b["nii"] - base_b["nii"])),
            "eve": ratio(b["eve"]),
            "nii": ratio(b["nii"]),
            "instruments": b["instruments"],
            "principalReconciliationResidualMinor": str(b["principalResidual"]),
        })
        behaviour_sensitivity.append({
            "shockId": s["id"],
            "deltaEveBehaviouralMinor": str(posted(b["eve"] - base_b["eve"])),
            "deltaEveContractualMinor": str(posted(k["eve"] - base_c["eve"])),
            "deltaNiiBehaviouralMinor": str(posted(b["nii"] - base_b["nii"])),
            "deltaNiiContractualMinor": str(posted(k["nii"] - base_c["nii"])),
        })

    # Repricing gap (base, behavioural): floating balances reprice at the next period.
    edges = buckets + [None]
    gap = [{"upToPeriod": e, "assetsMinor": Fraction(0), "liabilitiesMinor": Fraction(0)} for e in edges]

    def bucket(t):
        for g in gap:
            if g["upToPeriod"] is None or t <= g["upToPeriod"]:
                return g

    for b in book:
        principal = _principal(b["kind"], b["notional"], b["maturity"], b["amortisation"], b["profile"], True)
        flows = [(1, Fraction(b["notional"]))] if b["kind"] == "floating" else [(t + 1, p) for t, p in enumerate(principal) if p]
        for t, p in flows:
            g = bucket(t)
            g["assetsMinor" if b["sign"] > 0 else "liabilitiesMinor"] += p
    cumulative = Fraction(0)
    for g in gap:
        g["gapMinor"] = g["assetsMinor"] - g["liabilitiesMinor"]
        cumulative += g["gapMinor"]
        g["cumulativeGapMinor"] = cumulative
        for k in ("assetsMinor", "liabilitiesMinor", "gapMinor", "cumulativeGapMinor"):
            g[k] = str(posted(g[k]))

    return {
        **meta,
        "computationStatus": "computed",
        "currency": c["currency"],
        "minorDigits": c["minorDigits"],
        "measures": {
            "eve": "discounted_run_off_cash_flows_assets_minus_liabilities",
            "nii": f"interest_over_{horizon}_periods_{treatment}",
        },
        "balanceSheetTreatment": {"eve": "run_off", "nii": treatment},
        "nmdTreatment": "behavioural_profile_with_beta",
        "results": out,
        "behaviouralSensitivity": behaviour_sensitivity,
        "repricingGap": gap,
        "supervisoryOutlierTest": "not_evaluated",
        "behaviouralAssumptions": "supplied_not_estimated",
    }
