"""Independent, NMD-only cash-flow reference; never imports the producer.

Policy under test: supplied runoff fractions, residual principal at maturity,
raw first-tenor beta pass-through, a separate zero deposit-rate floor, and
annual nominal rates with periodic compounding. This is not a BCBS calibration.
Opening exposure is a closed survival function; constant-balance NII is a
closed notional x rate x horizon calculation (no replacement simulation).
"""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path

PROFILE = "irrbb-nmd-stress-2026-12-05"
FORMULAS = (
    "p[t<T]=N*q[t]; p[T]=N*(1-sum(q[:T-1])); "
    "B[t]=N*(1-sum(q[:t-1])); "
    "r=max(0,ratePpm+100*rawShockBps[0]*beta)/(1000000*m); "
    "DF[t]=(1+scenarioZeroPpm[t]/(1000000*m))**(-t); "
    "PV=sum((p[t]+B[t]*r)*DF[t]); "
    "NII_runoff=r*sum(B[t] for t<=min(T,H)); NII_constant=N*r*H; "
    "contractual: p[1]=N, r=ratePpm/(1000000*m); "
    "book=sum(asset values)-sum(liability values); "
    "post=exact half-even round; delta=post(exact_scenario-exact_base)."
)


def ratio(x):
    return {"numerator": str(x.numerator), "denominator": str(x.denominator)}


def schedule(i):
    n = F(i["notionalMinor"])
    q = list(map(F, i["nmd"]["runOffProfile"]))
    principal = [n * x for x in q[:-1]] + [n * (1 - sum(q[:-1]))]
    opening = [n * (1 - sum(q[:t])) for t in range(len(q))]
    assert sum(principal) == n and min(principal) >= 0
    return principal, opening


def numerical_reference(c):
    """Return numeric output checks for valid NMD-only configurations."""
    m, h = c["periodsPerYear"], c["niiHorizonPeriods"]
    scenarios = [("base", [0] * len(c["baseCurvePpm"]))] + [
        (s["id"], [s["bps"]] * len(c["baseCurvePpm"])) if s["kind"] == "parallel" else (s["id"], s["bps"])
        for s in c["shocks"]
    ]
    # Discount every dated cash flow directly; do not use producer forwards.
    values = []
    for sid, shock in scenarios:
        zeros = [z + 100 * b for z, b in zip(c["baseCurvePpm"], shock)]
        if sid != "base" and c["floorPpm"] is not None:
            zeros = [max(z, c["floorPpm"]) for z in zeros]
        discounts = [(1 + F(z, 1_000_000 * m)) ** -t for t, z in enumerate(zeros, 1)]
        eve = nii = contractual_eve = contractual_nii = F(0)
        details = []
        for i in c["instruments"]:
            assert i["kind"] == "nmd"
            n = F(i["notionalMinor"])
            p, opening = schedule(i)
            sign = 1 if i["side"] == "asset" else -1
            terms = i["nmd"]
            rate = max(F(0), F(terms["ratePpm"]) + 100 * shock[0] * F(terms["passThroughBeta"])) / (1_000_000 * m)
            contractual_rate = F(terms["ratePpm"], 1_000_000 * m)
            pv = sign * sum((principal + balance * rate) * df for principal, balance, df in zip(p, opening, discounts))
            exposure = n * h if c["balanceSheetTreatment"] == "constant_balance_sheet" else sum(opening[:h])
            income = sign * rate * exposure
            eve += pv
            nii += income
            contractual_eve += sign * n * (1 + contractual_rate) * discounts[0]
            contractual_nii += sign * n * contractual_rate * (h if c["balanceSheetTreatment"] == "constant_balance_sheet" else 1)
            details.append({"id": i["id"], "presentValue": ratio(pv), "horizonInterest": ratio(income)})
        values.append((sid, zeros, eve, nii, contractual_eve, contractual_nii, details))
    results, sensitivity = [], []
    base = values[0]
    for sid, zeros, eve, nii, ce, cn, details in values:
        results.append({"shockId": sid, "shockedCurvePpm": zeros,
                        "eveMinor": str(round(eve)), "niiMinor": str(round(nii)),
                        "deltaEveMinor": str(round(eve - base[2])), "deltaNiiMinor": str(round(nii - base[3])),
                        "eve": ratio(eve), "nii": ratio(nii), "instruments": details,
                        "principalReconciliationResidualMinor": "0"})
        sensitivity.append({"shockId": sid, "deltaEveBehaviouralMinor": str(round(eve - base[2])),
                            "deltaEveContractualMinor": str(round(ce - base[4])),
                            "deltaNiiBehaviouralMinor": str(round(nii - base[3])),
                            "deltaNiiContractualMinor": str(round(cn - base[5]))})
    edges = c["gapBucketsPeriods"] + [None]
    gap, previous, cumulative = [], 0, F(0)
    for edge in edges:
        side = {}
        for name in ("asset", "liability"):
            side[name] = sum((sum(p for t, p in enumerate(schedule(i)[0], 1)
                                  if t > previous and (edge is None or t <= edge))
                              for i in c["instruments"] if i["side"] == name), F(0))
        net = side["asset"] - side["liability"]
        cumulative += net
        gap.append({"upToPeriod": edge, "assetsMinor": str(round(side["asset"])),
                    "liabilitiesMinor": str(round(side["liability"])), "gapMinor": str(round(net)),
                    "cumulativeGapMinor": str(round(cumulative))})
        previous = edge
    return {"results": results, "behaviouralSensitivity": sensitivity, "repricingGap": gap}


def book():
    return {"requestedAssurance": "none", "currency": "USD", "minorDigits": 2,
            "periodsPerYear": 1, "niiHorizonPeriods": 3, "balanceSheetTreatment": "run_off",
            "baseCurvePpm": [0, 0, 0], "floorPpm": None,
            "shocks": [{"id": "long", "kind": "tenor", "bps": [0, 200, 400]},
                       {"id": "short", "kind": "tenor", "bps": [200, 0, 0]}],
            "gapBucketsPeriods": [1, 2], "instruments": [
                {"id": "deposit", "side": "liability", "kind": "nmd", "notionalMinor": "10000",
                 "maturityPeriods": 3, "amortisation": None, "couponPpm": None,
                 "spreadPpm": None, "replacementSpreadPpm": None,
                 "nmd": {"ratePpm": 10000, "passThroughBeta": "0.5", "runOffProfile": ["0.25", "0.25", "0.5"]}}]}


def build():
    cases = []

    def add(name, c, error=None):
        if error:
            expected = {"errorCode": error[0], "field": error[1]}
        else:
            expected = numerical_reference(c)
            expected.update(computationStatus="computed", balanceSheetTreatment={"eve": "run_off", "nii": c["balanceSheetTreatment"]},
                            behaviouralAssumptions="supplied_not_estimated", supervisoryOutlierTest="not_evaluated")
        cases.append({"id": name, "input": deepcopy(c), "reference": FORMULAS if not error else "Declared input-domain rejection, no valuation",
                      "checks": [{"path": k, "expected": v} for k, v in expected.items()]})

    c = book()
    add("nonparallel-runoff", c)
    c["balanceSheetTreatment"] = "constant_balance_sheet"
    add("nonparallel-constant", c)
    for beta in ("0", "1"):
        c = book()
        c["instruments"][0]["nmd"]["passThroughBeta"] = beta
        add("beta-" + beta, c)
    c = book()
    c.update(baseCurvePpm=[10000] * 3, floorPpm=0, shocks=[{"id": "down", "kind": "parallel", "bps": -200}])
    c["instruments"][0]["nmd"]["ratePpm"] = 5000
    c["instruments"][0]["nmd"]["passThroughBeta"] = "1"
    add("discount-and-deposit-floors", c)
    c["instruments"][0]["nmd"]["passThroughBeta"] = "0.1"
    add("raw-shock-before-discount-floor", c)
    c = book()
    c.update(baseCurvePpm=[10000] * 3, floorPpm=20000, shocks=[{"id": "zero", "kind": "parallel", "bps": 0}])
    add("base-not-floored-named-scenario-floored", c)
    for name, profile in (("terminal-remainder", ["0.1"] * 3), ("bullet-profile", ["0"] * 3), ("immediate-runoff", ["1", "0", "0"])):
        c = book()
        c["instruments"][0]["nmd"]["runOffProfile"] = profile
        add(name, c)
    for treatment in ("run_off", "constant_balance_sheet"):
        c = book()
        c["balanceSheetTreatment"] = treatment
        c["instruments"][0]["maturityPeriods"] = 1
        c["instruments"][0]["nmd"]["runOffProfile"] = ["0"]
        add("horizon-beyond-maturity-" + treatment, c)
    for m in (2, 4, 12):
        for treatment in ("run_off", "constant_balance_sheet"):
            c = book()
            c.update(periodsPerYear=m, niiHorizonPeriods=2, balanceSheetTreatment=treatment,
                     shocks=[{"id": "twist", "kind": "tenor", "bps": [100, 0, -100]}])
            add(f"periodic-{m}-" + treatment, c)
    for n in ("100", "300"):
        c = book()
        c["niiHorizonPeriods"] = 1
        c["instruments"][0]["notionalMinor"] = n
        c["instruments"][0]["nmd"].update(ratePpm=5000, runOffProfile=["0.5", "0", "0.5"])
        add("half-even-" + n, c)
    c = book()
    asset = deepcopy(c["instruments"][0])
    asset.update(id="offset", side="asset")
    c["instruments"].append(asset)
    add("offsetting-book", c)
    for name, changes, error in (
        ("zero-notional", {"notionalMinor": "0"}, ("NOTIONAL", "deposit")),
        ("negative-notional", {"notionalMinor": "-1"}, ("NOTIONAL", "deposit")),
    ):
        c = book()
        c["instruments"][0].update(changes)
        add(name, c, error)
    for name, changes, error in (
        ("negative-beta", {"passThroughBeta": "-0.01"}, ("NMD_TERMS", "deposit")),
        ("beta-over-one", {"passThroughBeta": "1.01"}, ("NMD_TERMS", "deposit")),
        ("negative-runoff", {"runOffProfile": ["-0.1", "0.5", "0.5"]}, ("RUN_OFF_PROFILE", "deposit")),
        ("excess-runoff", {"runOffProfile": ["0.6", "0.5", "0"]}, ("RUN_OFF_PROFILE", "deposit")),
        ("short-runoff", {"runOffProfile": ["0.5", "0.5"]}, ("NMD_TERMS", "deposit")),
        ("negative-rate", {"ratePpm": -1}, ("INVALID_INTEGER", "deposit.ratePpm")),
    ):
        c = book()
        c["instruments"][0]["nmd"].update(changes)
        add(name, c, error)
    c = book()
    del c["instruments"][0]["nmd"]["ratePpm"]
    add("missing-rate", c, ("INPUT_FIELDS", "nmd"))
    c = book()
    c["shocks"] = [{"id": "fraction", "kind": "parallel", "bps": 0.02}]
    add("invalid-shock-unit", c, ("INVALID_INTEGER", "fraction.bps"))
    c = book()
    c["balanceSheetTreatment"] = "dynamic"
    add("unspecified-replacement-policy", c, ("BALANCE_SHEET_TREATMENT", "balanceSheetTreatment"))
    c = book()
    c["requestedAssurance"] = "proof_required"
    cases.append({"id": "proof-unavailable", "input": c, "reference": "Complete-workload proof unsupported",
                  "checks": [{"path": "computationStatus", "expected": "blocked"}, {"path": "code", "expected": "UNSUPPORTED_CAPABILITY"}]})
    return {"profile": PROFILE, "module": "irrbb", "entry": "irrbb", "cases": cases}


if __name__ == "__main__":
    target = Path(__file__).with_name("reference_studies") / (PROFILE + "-inputs.json")
    with target.open("x") as output:
        output.write(json.dumps(build(), indent=2, allow_nan=False) + "\n")
    print(target)
