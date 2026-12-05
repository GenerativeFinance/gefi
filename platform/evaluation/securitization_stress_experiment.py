"""GF-M50 stress conservation and payment-priority study (#162): `protocols/gfm50-stress-conservation-v1.json`.

For each declared deal and scenario (base and the declared severe shock) the producer
(`gefi_quant.securitization`, unchanged) is run; the evaluator then
  * recomputes cash conservation and pool identity from the reported fields only,
  * checks the documented payment priority on every date,
  * compares every amount with the independent reference (`securitization_reference.py`), and
  * checks that `stress_securitization` agrees with `model_securitization` on the shocked pool.
Ten declared canary mutations must each be flagged. The final stage runs once per attempt from a clean
committed tree with a registered protocol and appends `{stage}-attempt-N.json`.

  cd platform/evaluation && PYTHONPATH=../services/quant-engine \
      python3 securitization_stress_experiment.py --stage final
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import platform
import random
import re
import resource
import subprocess
import sys
import time
from fractions import Fraction
from pathlib import Path

import securitization_reference as ref

from gefi_quant.cash import NumericalError
from gefi_quant.securitization import VERSION as PRODUCER_VERSION, model_securitization, stress_securitization

HERE = Path(__file__).resolve().parent
PROTOCOL = HERE / "protocols" / "gfm50-stress-conservation-v1.json"
RESULTS = HERE / "results" / "gfm50-stress-conservation"
PPM = 1_000_000
TRANCHE_IDS = "ABCD"


def digest(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


# ---------------------------------------------------------------- deal process (protocol `dealProcess`)

def generate_deal(rng: random.Random, spec: dict, index: int) -> dict:
    ri = lambda pair: rng.randint(*pair)  # noqa: E731
    ppm = lambda lo, hi: round(rng.uniform(lo, hi) * PPM)  # noqa: E731
    lo, hi = spec["poolOpeningMinor"]
    pool_opening = round(math.exp(rng.uniform(math.log(lo), math.log(hi))))
    pool = {"kind": "constant_rate_projection", "openingBalanceMinor": pool_opening,
            "periodCount": ri(spec["periodCount"]), "periodDays": rng.choice(spec["periodDays"]["choice"]),
            "couponPpmAnnual": ri(spec["poolCouponPpmAnnual"]),
            "scheduledAmortisationPpm": ri(spec["scheduledAmortisationPpm"]),
            "prepaymentPpm": ri(spec["prepaymentPpm"]), "defaultPpm": ri(spec["defaultPpm"]),
            "recoveryRatePpm": ri(spec["recoveryRatePpm"]), "recoveryLagPeriods": ri(spec["recoveryLagPeriods"])}
    n = ri(spec["trancheCount"])
    notes = ref.rhe(Fraction(pool_opening * ri(spec["notesToPool"]), PPM))
    senior = ref.rhe(notes * Fraction(ppm(0.55, 0.85), PPM))
    weights = {TRANCHE_IDS[k]: rng.uniform(0.2, 1.0) for k in range(1, n)}
    split = ref.apportion({k: Fraction(v) for k, v in weights.items()}, notes - senior)
    coupons, c = [], ri((20000, 60000))
    for k in range(n):
        if k:
            c += ri((5000, 40000))
        coupons.append(c)
    tranches = [{"id": TRANCHE_IDS[k], "priority": k + 1,
                 "openingBalanceMinor": senior if k == 0 else split[TRANCHE_IDS[k]], "couponPpmAnnual": coupons[k]}
                for k in range(n)]
    target = ref.rhe(Fraction(pool_opening * ri(spec["reserveTargetToPoolPpm"]), PPM))
    opening = ref.rhe(Fraction(target * ri(spec["reserveOpeningToTargetPpm"]), PPM))
    fees = {"servicingFeePpmAnnual": ri(spec["servicingFeePpmAnnual"]),
            "trusteeFeeMinorPerPeriod": ri(spec["trusteeFeeMinorPerPeriod"])}
    triggers = []
    for gid, kind, tid, (a, b) in (("ic-senior", "interest_coverage", "A", (1.0, 1.5)),
                                    ("oc-t2", "overcollateralization", "B", (1.0, 1.15)),
                                    ("cnl-junior", "cumulative_net_loss", TRANCHE_IDS[n - 1], (0.02, 0.15))):
        threshold = ppm(a, b)
        if rng.random() < 0.8:
            triggers.append({"id": gid, "kind": kind, "trancheId": tid, "thresholdPpm": threshold})
    return {"currency": spec["currency"], "minorDigits": spec["minorDigits"], "closingDate": spec["closingDate"],
            "waterfallVersion": spec["waterfallVersions"][index % 2], "dayCountConvention": "actual_365_fixed",
            "fees": fees, "reserve": {"openingMinor": opening, "targetMinor": target}, "tranches": tranches,
            "triggers": triggers, "requestedAssurance": "none", "pool": pool}


def deals(protocol: dict, stage: str) -> list[dict]:
    part = protocol["partitions"][stage]
    rng = random.Random(part["seed"])
    return [generate_deal(rng, protocol["dealProcess"], k) for k in range(part["deals"])]


def shocked_pool(pool: dict, shock: dict | None) -> dict:
    if shock is None:
        return dict(pool)
    out = dict(pool)
    out["defaultPpm"] = min(PPM, ref.rhe(Fraction(pool["defaultPpm"] * shock["defaultMultiplierPpm"], PPM)))
    out["prepaymentPpm"] = min(PPM, ref.rhe(Fraction(pool["prepaymentPpm"] * shock["prepaymentMultiplierPpm"], PPM)))
    out["recoveryRatePpm"] = shock["recoveryRatePpm"]
    return out


def to_producer(deal: dict) -> dict:
    """The producer's wire format: money as int64 minor-unit strings (the reference works on integers)."""
    c = copy.deepcopy(deal)
    c["pool"]["openingBalanceMinor"] = str(c["pool"]["openingBalanceMinor"])
    for t in c["tranches"]:
        t["openingBalanceMinor"] = str(t["openingBalanceMinor"])
    c["reserve"] = {k: str(v) for k, v in c["reserve"].items()}
    c["fees"]["trusteeFeeMinorPerPeriod"] = str(c["fees"]["trusteeFeeMinorPerPeriod"])
    return c


# ---------------------------------------------------------------- producer output -> evaluator view

def view(out: dict) -> dict:
    periods = []
    for p in out["periods"]:
        periods.append({
            "date": p["date"], "mode": p["principalMode"],
            "pool": {k: int(p["pool"][f]) for k, f in (("opening", "openingBalanceMinor"), ("ending", "endingBalanceMinor"),
                     ("interest", "interestMinor"), ("scheduled", "scheduledPrincipalMinor"),
                     ("prepayment", "prepaymentMinor"), ("default", "defaultMinor"), ("recovery", "recoveryMinor"))},
            "feeDue": int(p["feesDueMinor"]), "feePaid": int(p["feesPaidMinor"]), "feeArrears": int(p["feeArrearsMinor"]),
            "tests": [{"id": g["id"], "state": g["state"], "num": int(g["numeratorMinor"]), "den": int(g["denominatorMinor"])}
                      for g in p["triggerTests"]],
            "diversion": None if p["diversion"] is None else {"cause": p["diversion"]["cause"],
                                                              "amount": int(p["diversion"]["divertedToPrincipalMinor"])},
            "reserve": {k: int(p["reserve"][f]) for k, f in (("draw", "drawMinor"), ("deposit", "depositMinor"),
                        ("release", "releaseMinor"), ("closing", "closingMinor"))},
            "tranches": {t["trancheId"]: {k: int(t[f]) for k, f in (
                ("opening", "openingBalanceMinor"), ("interestDue", "interestDueMinor"), ("interest", "interestPaidMinor"),
                ("principal", "principalPaidMinor"), ("arrearsPaid", "arrearsPaidMinor"),
                ("reimbursed", "writedownReimbursedMinor"), ("writedown", "writedownMinor"),
                ("closing", "closingBalanceMinor"), ("arrears", "interestArrearsMinor"))} for t in p["tranches"]},
            "residual": int(p["residualMinor"])})
    summary = {t["trancheId"]: {"interestPaid": int(t["interestPaidMinor"]), "principalPaid": int(t["principalPaidMinor"]),
                                "writedown": int(t["writedownMinor"]), "reimbursed": int(t["writedownReimbursedMinor"]),
                                "closing": int(t["closingBalanceMinor"]), "interestShortfall": int(t["interestShortfallMinor"]),
                                "principalShortfall": int(t["principalShortfallMinor"])} for t in out["tranches"]}
    return {"periods": periods, "summary": summary, "residualTotal": int(out["residualTotalMinor"]),
            "feeArrears": int(out["feeArrearsMinor"]), "beyond": int(out["poolSummary"]["recoveriesBeyondHorizonMinor"])}


def flatten(value, prefix=""):
    if isinstance(value, dict):
        for k in sorted(value):
            yield from flatten(value[k], f"{prefix}/{k}")
    elif isinstance(value, list):
        for k, v in enumerate(value):
            yield from flatten(v, f"{prefix}/{k}")
    else:
        yield prefix, value


def compare(a: dict, b: dict) -> tuple[int, int, list]:
    fa, fb = dict(flatten(a)), dict(flatten(b))
    keys = sorted(set(fa) | set(fb))
    bad = [k for k in keys if fa.get(k, "<missing>") != fb.get(k, "<missing>")]
    return len(keys), len(bad), [{"field": k, "producer": fa.get(k), "reference": fb.get(k)} for k in bad[:5]]


# ---------------------------------------------------------------- checks on a view (reported fields only)

PRIORITY_CHECKS = ("interest", "diversion", "sequential", "pro_rata_share", "lock", "arrears", "reimbursement",
                   "writedown", "residual", "reserve")


def conservation(v: dict, deal: dict) -> int:
    bad = 0
    life_in, life_out = deal["reserve"]["openingMinor"], 0
    for p in v["periods"]:
        inflow = p["pool"]["interest"] + p["pool"]["scheduled"] + p["pool"]["prepayment"] + p["pool"]["recovery"]
        out = p["feePaid"] + p["reserve"]["deposit"] + p["residual"] + sum(
            t["interest"] + t["principal"] + t["arrearsPaid"] + t["reimbursed"] for t in p["tranches"].values())
        bad += inflow + p["reserve"]["draw"] + p["reserve"]["release"] != out
        life_in += inflow
        life_out += out - p["reserve"]["deposit"]  # deposits, draws and releases net inside the reserve
    end_reserve = v["periods"][-1]["reserve"]["closing"]
    bad += life_in != life_out + end_reserve  # opening reserve + pool cash == paid out + closing reserve
    return bad


def pool_identity(v: dict, deal: dict) -> int:
    bad, expected = 0, deal["pool"]["openingBalanceMinor"]
    for p in v["periods"]:
        q = p["pool"]
        bad += q["opening"] != expected or q["opening"] - q["scheduled"] - q["prepayment"] - q["default"] != q["ending"]
        expected = q["ending"]
    return bad


def priority(v: dict, deal: dict) -> dict:
    order = [t["id"] for t in sorted(deal["tranches"], key=lambda t: t["priority"])]
    trig = {g["id"]: g["trancheId"] for g in deal["triggers"]}
    target = deal["reserve"]["targetMinor"]
    counts = dict.fromkeys(PRIORITY_CHECKS, 0)
    unreimbursed = dict.fromkeys(order, 0)
    locked = deal["waterfallVersion"] == "sequential_pay_oc_ic_turbo_v1"
    for p in v["periods"]:
        t = p["tranches"]
        cut = None if p["diversion"] is None else order.index(trig[p["diversion"]["cause"]])
        failed = any(g["state"] == "failed" for g in p["tests"])
        for j, tid in enumerate(order):
            seniors = order[:j]
            if cut is not None and j > cut:
                counts["diversion"] += t[tid]["interest"] != 0
            elif t[tid]["interest"] > 0 and any(t[s]["interest"] != t[s]["interestDue"] for s in seniors):
                counts["interest"] += 1
            if p["mode"] == "sequential" and t[tid]["principal"] > 0 and any(
                    t[s]["opening"] - t[s]["principal"] != 0 for s in seniors):
                counts["sequential"] += 1
            if t[tid]["arrearsPaid"] > 0 and any(t[s]["arrears"] != 0 for s in seniors):
                counts["arrears"] += 1
            if t[tid]["reimbursed"] > unreimbursed[tid] or (t[tid]["reimbursed"] > 0 and any(
                    unreimbursed[s] - t[s]["reimbursed"] != 0 for s in seniors)):
                counts["reimbursement"] += 1
            if t[tid]["writedown"] > 0 and any(t[jr]["closing"] != 0 for jr in order[j + 1:]):
                counts["writedown"] += 1
        if p["mode"] == "pro_rata":
            live = {tid: t[tid]["opening"] for tid in order if t[tid]["opening"] > 0}
            paid = sum(t[tid]["principal"] for tid in order)
            total = sum(live.values())
            for tid in order:
                share = Fraction(paid * live.get(tid, 0), total) if total else Fraction(0)
                counts["pro_rata_share"] += abs(t[tid]["principal"] - share) >= 1
        if locked and p["mode"] != "sequential":
            counts["lock"] += 1
        if not locked and p["mode"] == "sequential":
            locked = True
            counts["lock"] += not failed
        if p["residual"] > 0 and any(t[tid]["arrears"] != 0 or unreimbursed[tid] - t[tid]["reimbursed"] != 0 for tid in order):
            counts["residual"] += 1
        r = p["reserve"]
        counts["reserve"] += not 0 <= r["closing"] <= target or (p["diversion"] is not None and r["deposit"] != 0)
        for tid in order:
            unreimbursed[tid] += t[tid]["writedown"] - t[tid]["reimbursed"]
    return counts


def fee_arrears_with_residual(v: dict) -> int:
    return sum(p["residual"] > 0 and p["feeArrears"] > 0 for p in v["periods"])


def all_checks(v: dict, deal: dict) -> dict:
    return {"conservation": conservation(v, deal), "poolIdentity": pool_identity(v, deal), "priority": priority(v, deal)}


# ---------------------------------------------------------------- canaries

def _first(cases, cond):
    for case in cases:
        for k, p in enumerate(case["view"]["periods"]):
            if cond(case, p, k):
                return case, k
    return None, None


def canaries(cases: list) -> list:
    """Each declared mutation of one producer output must be flagged by its check."""
    def order(case):
        return [t["id"] for t in sorted(case["deal"]["tranches"], key=lambda t: t["priority"])]

    def run(name, check, cond, mutate):
        case, k = _first(cases, cond)
        if case is None:
            return {"id": name, "exercised": False, "detected": False}
        v = copy.deepcopy(case["view"])
        mutate(case, v["periods"][k], v, k)
        res = all_checks(v, case["deal"])
        if check == "reference":
            detected = compare(v, case["reference"])[1] > 0
        elif check in ("conservation", "poolIdentity"):
            detected = res[check] > 0
        else:
            detected = res["priority"][check] > 0
        return {"id": name, "case": case["id"], "date": v["periods"][k]["date"], "check": check,
                "exercised": True, "detected": bool(detected)}

    def senior_junior(case, p):
        o = order(case)
        return o[0], o[1]

    out = []

    def m1(case, p, v, k):
        s, j = senior_junior(case, p)
        p["tranches"][s]["interest"] -= 1
        p["tranches"][j]["interest"] += 1
    out.append(run("interest-senior-to-junior", "interest",
                   lambda c, p, k: p["diversion"] is None and p["tranches"][order(c)[0]]["interest"] > 0, m1))

    def m2(case, p, v, k):
        s, j = senior_junior(case, p)
        p["tranches"][s]["principal"] -= 1
        p["tranches"][j]["principal"] += 1
    out.append(run("junior-principal-ahead-of-senior", "sequential",
                   lambda c, p, k: p["mode"] == "sequential" and p["tranches"][order(c)[0]]["principal"] > 0, m2))

    def m3(case, p, v, k):
        p["residual"] -= 1
    out.append(run("residual-minus-one", "conservation", lambda c, p, k: p["residual"] > 0, m3))

    def m4(case, p, v, k):
        s, _ = senior_junior(case, p)
        p["tranches"][s]["writedown"] += 1
    out.append(run("senior-writedown-before-junior", "writedown",
                   lambda c, p, k: p["tranches"][order(c)[-1]]["closing"] > 0, m4))

    def m5(case, p, v, k):
        p["residual"] += 1
    out.append(run("residual-with-arrears", "residual",
                   lambda c, p, k: any(t["arrears"] > 0 for t in p["tranches"].values()), m5))

    def m6(case, p, v, k):
        v["periods"][k + 1]["mode"] = "pro_rata"
    out.append(run("unlock-after-lock", "lock",
                   lambda c, p, k: c["deal"]["waterfallVersion"] == "pro_rata_until_trigger_v1" and p["mode"] == "sequential"
                   and k + 1 < len(c["view"]["periods"]), m6))

    def m7(case, p, v, k):
        p["reserve"]["deposit"] += 1
    out.append(run("deposit-on-diverted-date", "reserve", lambda c, p, k: p["diversion"] is not None, m7))

    def m8(case, p, v, k):
        p["reserve"]["closing"] = case["deal"]["reserve"]["targetMinor"] + 1
    out.append(run("reserve-above-target", "reserve", lambda c, p, k: True, m8))

    def m9(case, p, v, k):
        p["pool"]["ending"] += 1
    out.append(run("pool-identity-broken", "poolIdentity", lambda c, p, k: True, m9))

    def m10(case, p, v, k):
        p["tranches"][order(case)[0]]["closing"] += 1
    out.append(run("closing-balance-changed", "reference", lambda c, p, k: True, m10))
    return out


# ---------------------------------------------------------------- run

def run(protocol: dict, stage: str) -> dict:
    t0 = time.perf_counter()
    scenarios = protocol["scenarios"]
    all_deals = deals(protocol, stage)
    cases, missing, stress_mismatch, compared, mismatches, examples = [], [], [], 0, 0, []
    for k, deal in enumerate(all_deals):
        did = f"d{k:03d}"
        stress_cfg = {**to_producer(deal), "scenarios": [
            {"id": s["id"], **(s["shock"] or {"defaultMultiplierPpm": PPM, "prepaymentMultiplierPpm": PPM,
                                               "recoveryRatePpm": deal["pool"]["recoveryRatePpm"]})} for s in scenarios]}
        try:
            stress = {row["id"]: row for row in stress_securitization(stress_cfg)["scenarios"]}
        except NumericalError as exc:
            stress = {}
            missing.append({"id": did, "scenario": "stress_securitization", "reason": str(exc)})
        for s in scenarios:
            cfg = to_producer({**deal, "pool": shocked_pool(deal["pool"], s["shock"])})
            try:
                out = model_securitization(cfg)
            except NumericalError as exc:
                missing.append({"id": did, "scenario": s["id"], "reason": str(exc)})
                continue
            v = view(out)
            r = ref.reference(deal, s["shock"])
            n, bad, ex = compare(v, r)
            compared, mismatches = compared + n, mismatches + bad
            if ex:
                examples.append({"id": f"{did}/{s['id']}", "fields": ex})
            row = stress.get(s["id"])
            first = next((p for p in r["periods"] if p["diversion"]), None)
            expected = {"firstDiversion": None if first is None else {"date": first["date"], "cause": first["diversion"]["cause"]},
                        "tranches": [{"trancheId": tid, "writedownMinor": str(x["writedown"]),
                                      "interestShortfallMinor": str(x["interestShortfall"]),
                                      "principalShortfallMinor": str(x["principalShortfall"])} for tid, x in r["summary"].items()]}
            got = None if row is None else {"firstDiversion": row["firstDiversion"], "tranches": [
                {k2: t[k2] for k2 in ("trancheId", "writedownMinor", "interestShortfallMinor", "principalShortfallMinor")}
                for t in row["tranches"]]}
            model_first = out["firstDiversion"]
            if got != expected or model_first != expected["firstDiversion"]:
                stress_mismatch.append({"id": did, "scenario": s["id"]})
            cases.append({"id": f"{did}/{s['id']}", "deal": deal, "scenario": s["id"], "view": v, "reference": r,
                          "checks": all_checks(v, deal), "feeArrearsWithResidual": fee_arrears_with_residual(v)})
    dates = sum(len(c["view"]["periods"]) for c in cases)
    prio = {k: sum(c["checks"]["priority"][k] for c in cases) for k in PRIORITY_CHECKS}
    canary = canaries(cases)
    wall = time.perf_counter() - t0
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * (1 if sys.platform == "darwin" else 1024)

    def failed_any(c):
        return any(g["state"] == "failed" for p in c["view"]["periods"] for g in p["tests"])

    by = {}
    for c in cases:
        key = f"{c['scenario']}/{c['deal']['waterfallVersion']}"
        b = by.setdefault(key, {"cases": 0, "withFailedTest": 0, "withDiversion": 0})
        b["cases"] += 1
        b["withFailedTest"] += failed_any(c)
        b["withDiversion"] += any(p["diversion"] for p in c["view"]["periods"])
    rank = {}
    for c in cases:
        order = [t["id"] for t in sorted(c["deal"]["tranches"], key=lambda t: t["priority"])]
        for pos, tid in enumerate(order):
            label = "senior" if pos == 0 else "most_junior" if pos == len(order) - 1 else "mezzanine"
            x = rank.setdefault(f"{c['scenario']}/{label}", {"tranches": 0, "openingMinor": 0, "principalShortfallMinor": 0,
                                                             "interestShortfallMinor": 0, "withLoss": 0})
            s = c["view"]["summary"][tid]
            x["tranches"] += 1
            x["openingMinor"] += next(t["openingBalanceMinor"] for t in c["deal"]["tranches"] if t["id"] == tid)
            x["principalShortfallMinor"] += s["principalShortfall"]
            x["interestShortfallMinor"] += s["interestShortfall"]
            x["withLoss"] += s["principalShortfall"] > 0
    lower_under_stress = 0
    index = {c["id"]: c for c in cases}
    for k in range(len(all_deals)):
        base, sev = index.get(f"d{k:03d}/base"), index.get(f"d{k:03d}/severe")
        if base and sev:
            lower_under_stress += any(sev["view"]["summary"][t]["principalShortfall"] < base["view"]["summary"][t]["principalShortfall"]
                                      for t in base["view"]["summary"])
    severe_failed = sum(failed_any(c) for c in cases if c["scenario"] == "severe")
    metrics = {
        "missing-output-count": {"value": len(missing), "denominator": len(all_deals) * len(scenarios) + len(all_deals),
                                 "unit": "model and stress calls"},
        "conservation-violation-count": {"value": sum(c["checks"]["conservation"] for c in cases),
                                         "denominator": dates + len(cases), "unit": "payment dates plus deal lives"},
        "pool-identity-violation-count": {"value": sum(c["checks"]["poolIdentity"] for c in cases), "denominator": dates,
                                          "unit": "payment dates"},
        "priority-violation-count": {"value": sum(prio.values()), "denominator": dates * len(PRIORITY_CHECKS),
                                     "unit": "payment dates x checks", "byCheck": prio},
        "reference-mismatch-count": {"value": mismatches, "denominator": compared, "unit": "compared values"},
        "stress-consistency-mismatch-count": {"value": len(stress_mismatch), "denominator": len(all_deals) * len(scenarios),
                                              "unit": "deals x scenarios"},
        "undetected-canary-count": {"value": sum(not c["detected"] for c in canary), "denominator": len(canary),
                                    "unit": "canaries"},
        "severe-share-with-failed-test": {"value": severe_failed / len(all_deals), "count": severe_failed,
                                          "denominator": len(all_deals), "unit": "share of deals"},
        "wall-seconds": {"value": wall, "unit": "seconds"},
        "peak-rss-bytes": {"value": rss, "unit": "bytes"},
    }
    result = {
        "experimentId": protocol["experimentId"], "protocolId": protocol["id"], "protocolVersion": protocol["version"],
        "protocolDigest": digest(protocol), "issue": protocol["issue"], "stage": stage,
        "producer": {"module": "gefi_quant.securitization", "version": PRODUCER_VERSION},
        "population": {"deals": len(all_deals), "scenarios": [s["id"] for s in scenarios], "cases": len(cases),
                       "paymentDates": dates, "byWaterfallVersion": {w: sum(d["waterfallVersion"] == w for d in all_deals)
                                                                    for w in protocol["dealProcess"]["waterfallVersions"]},
                       "dealsDigest": digest(all_deals)},
        "metrics": metrics,
        "descriptive": {
            "triggers-by-scenario-and-version": by, "loss-by-tranche-rank": rank,
            "deals-where-severe-lowers-a-tranche-principal-shortfall": lower_under_stress,
            "dates-with-residual-while-fee-arrears": sum(c["feeArrearsWithResidual"] for c in cases)},
        "canaries": canary, "missing": missing, "stressMismatches": stress_mismatch[:20],
        "referenceMismatchExamples": examples[:10],
        "artifacts": {"producerViewsSha256": digest([c["view"] for c in cases]),
                      "referenceSha256": digest([c["reference"] for c in cases])},
        "proofStatus": {"status": "blocked", "code": "UNSUPPORTED_CAPABILITY",
                        "note": "numerical evidence on the declared deal process only"},
    }
    result["decision"] = decide(protocol, result)
    return result


def decide(protocol: dict, result: dict) -> dict:
    ops = {"eq": lambda a, b: a == b, "ge": lambda a, b: a >= b}
    crit = {c["id"]: "passed" if ops[c["operator"]](result["metrics"][c["metricId"]]["value"], c["threshold"]) else "failed"
            for c in protocol["criteria"]}
    if crit["completeness"] == "failed":
        status = "incomplete"
    elif "failed" in crit.values():
        status = "failed"
    else:
        status = "passed"
    return {"criteria": crit, "status": status}


def git(*args):
    done = subprocess.run(["git", *args], cwd=HERE, capture_output=True, text=True)
    return done.stdout.strip() if done.returncode == 0 else ""


def next_attempt(folder, stage):
    pattern = re.compile(rf"{stage}-attempt-(\d+)\.json")
    numbers = [int(m.group(1)) for f in folder.iterdir() if (m := pattern.fullmatch(f.name))] if folder.exists() else []
    return max(numbers, default=0) + 1


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("development", "final"), required=True)
    args = parser.parse_args(argv)
    protocol = json.loads(PROTOCOL.read_text())
    dirty = git("status", "--porcelain", "--", ".", "../services/quant-engine")
    registered = git("log", "-1", "--format=%H", "--", str(PROTOCOL))
    if args.stage == "final":
        if protocol.get("registration") != "registered":
            raise SystemExit("final stage needs a registered protocol")
        if not registered:
            raise SystemExit("final stage needs a committed protocol")
        if dirty:
            raise SystemExit("final stage needs a clean tree")
    result = run(protocol, args.stage)
    RESULTS.mkdir(parents=True, exist_ok=True)
    attempt = next_attempt(RESULTS, args.stage)
    path = RESULTS / f"{args.stage}-attempt-{attempt}.json"
    result.update({"attempt": attempt, "sourceRevision": git("rev-parse", "HEAD"), "treeDirty": bool(dirty),
                   "protocolCommit": registered or None,
                   "environment": {"python": sys.version, "platform": platform.platform()}})
    with path.open("x") as handle:
        handle.write(json.dumps(result, indent=1, sort_keys=True, allow_nan=False) + "\n")
    print(json.dumps({"path": str(path.relative_to(HERE.parent)), "decision": result["decision"],
                      "population": {k: v for k, v in result["population"].items() if k != "dealsDigest"},
                      "metrics": {k: v["value"] for k, v in result["metrics"].items()}}, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
