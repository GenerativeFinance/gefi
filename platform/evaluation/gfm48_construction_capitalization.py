"""Score the preregistered GF-M48 construction-capitalization v1 synthetic protocol.

Usage (from platform/): python3 evaluation/gfm48_construction_capitalization.py [--write N]
Without --write it prints the attempt; --write N stores results/.../attempt-N.json and refuses to overwrite.
The protocol and fixtures were committed before this scorer; see the protocol's registrationNote.
"""
import copy
from datetime import date
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import platform as host
import sys

ROOT = Path(__file__).resolve().parents[1]
QUANT = ROOT / "services/quant-engine"
sys.path.insert(0, str(QUANT))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.debt_construction import VERSION, construction_capitalization  # noqa: E402

PROTOCOL_PATH = "evaluation/protocols/gfm48-construction-capitalization-v1.json"
RESULTS = ROOT / "evaluation/results/gfm48-construction-capitalization"
MONEY_FIELDS = ("openingCashMinor", "sponsorFundingMinor", "constructionCapexMinor", "drawMinor", "deniedDrawMinor",
                "closingCashMinor", "openingPrincipalMinor", "accruedInterestMinor", "capitalizedInterestMinor",
                "cashInterestDueMinor", "cashInterestPaidMinor", "unpaidInterestMinor", "closingPrincipalMinor",
                "undrawnCapacityMinor", "fundingShortfallMinor")


def sha(rel):
    return hashlib.sha256((ROOT / rel).read_bytes()).hexdigest()


def canonical_digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def half_even(value):
    value = Fraction(value)
    floor = value.numerator // value.denominator
    rest = value - floor
    return floor + (1 if rest > Fraction(1, 2) or (rest == Fraction(1, 2) and floor % 2) else 0)


def recompute(config):
    """Independent recomputation from the stated contract (ACT/365F and ACT/360 only)."""
    basis = {"ACT/365F": 365, "ACT/360": 360}[config["dayCount"]]
    cash, principal = int(config["openingCashMinor"]), int(config["openingPrincipalMinor"])
    commitment, coupon = int(config["commitmentMinor"]), config["annualCouponPpm"]
    rows = []
    for p in config["periods"]:
        days = (date.fromisoformat(p["endExclusive"]) - date.fromisoformat(p["startDate"])).days
        requested = int(p["requestedDrawMinor"])
        draw = min(requested, commitment - principal)
        base = principal + draw
        accrual = half_even(Fraction(base * coupon * days, 1_000_000 * basis))
        capitalized = min(accrual, commitment - base)
        due = accrual - capitalized
        available = cash + int(p["sponsorFundingMinor"]) + draw - int(p["constructionCapexMinor"])
        paid = min(max(0, available), due)
        closing_cash = available - paid
        unpaid = due - paid
        shortfall = max(0, -closing_cash) + unpaid
        rows.append({"openingCashMinor": cash, "sponsorFundingMinor": int(p["sponsorFundingMinor"]),
                     "constructionCapexMinor": int(p["constructionCapexMinor"]), "drawMinor": draw,
                     "deniedDrawMinor": requested - draw, "closingCashMinor": closing_cash,
                     "openingPrincipalMinor": principal, "accruedInterestMinor": accrual,
                     "capitalizedInterestMinor": capitalized, "cashInterestDueMinor": due,
                     "cashInterestPaidMinor": paid, "unpaidInterestMinor": unpaid,
                     "closingPrincipalMinor": base + capitalized, "undrawnCapacityMinor": commitment - base - capitalized,
                     "fundingShortfallMinor": shortfall})
        cash, principal = closing_cash, base + capitalized
        if shortfall:
            break
    return [{k: str(v) for k, v in r.items()} for r in rows]


def mutate(base, path, value):
    config = copy.deepcopy(base)
    target = config
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    return config


def score():
    protocol = json.loads((ROOT / PROTOCOL_PATH).read_bytes())
    pins_ok = all(sha(p["path"]) == p["sha256"] for p in [protocol["producer"], *protocol["dependencies"],
                                                         protocol["fixtures"]])
    fixture = json.loads((ROOT / protocol["fixtures"]["path"]).read_bytes())
    checks = {c["id"]: [] for c in protocol["criteria"]}
    cases = []
    for case in fixture["cases"]:
        result = construction_capitalization(copy.deepcopy(case["input"]))
        expected = case["expected"]
        rows = result["periods"]
        exact = (result["computationStatus"], result["code"], result["operatingHandoff"]) == (
            expected["computationStatus"], expected["code"], expected["operatingHandoff"]) and rows == expected["periods"]
        checks["exact-rows"].append(exact)
        independent = [{k: r[k] for k in MONEY_FIELDS} for r in rows] == recompute(case["input"])
        checks["independent-recomputation"].append(independent)
        residuals = all(r[k] == "0" for r in rows for k in ("cashResidualMinor", "principalResidualMinor",
                                                           "interestResidualMinor"))
        handoff = result["operatingHandoff"]
        if result["computationStatus"] == "computed":
            last = rows[-1]
            handoff_ok = handoff == {"startDate": last["endExclusive"], "openingCashMinor": last["closingCashMinor"],
                                     "openingPrincipalMinor": last["closingPrincipalMinor"],
                                     "openingUnpaidInterestMinor": "0", "openingUnpaidFeesMinor": "0"}
        else:
            handoff_ok = handoff is None
        checks["closure"].append(residuals and handoff_ok)
        commitment = int(case["input"]["commitmentMinor"])
        checks["commitment-bound"].append(all(
            int(r["closingPrincipalMinor"]) <= commitment
            and int(r["undrawnCapacityMinor"]) == commitment - int(r["closingPrincipalMinor"]) for r in rows))
        if "capitalization-timing" in case["criteria"]:
            coupon, timing = case["input"]["annualCouponPpm"], True
            for k, r in enumerate(rows):
                base = int(r["openingPrincipalMinor"]) + int(r["drawMinor"])
                timing &= int(r["accruedInterestMinor"]) == half_even(Fraction(base * coupon, 5_000_000))
                if k + 1 < len(rows):
                    timing &= rows[k + 1]["openingPrincipalMinor"] == r["closingPrincipalMinor"]
                    timing &= int(r["closingPrincipalMinor"]) == base + int(r["capitalizedInterestMinor"])
            checks["capitalization-timing"].append(timing)
        if "denied-draw" in case["criteria"]:
            checks["denied-draw"].append(any(r["deniedDrawMinor"] != "0" for r in rows) and all(
                int(r["drawMinor"]) + int(r["deniedDrawMinor"]) == int(p["requestedDrawMinor"])
                for r, p in zip(rows, case["input"]["periods"])))
        if "half-even" in case["criteria"]:
            # 1.5 -> 2 and 2.5 -> 2 on the stated bases.
            checks["half-even"].append([r["accruedInterestMinor"] for r in rows] == ["2", "2"] and [
                Fraction((int(r["openingPrincipalMinor"]) + int(r["drawMinor"])) * 2, 100) for r in rows] == [
                Fraction(3, 2), Fraction(5, 2)])
        if "blocked-prefix" in case["criteria"]:
            checks["blocked-prefix"].append(
                result["computationStatus"] == "blocked" and result["code"] == "CONSTRUCTION_FUNDING_REQUIRED"
                and handoff is None and rows[-1]["fundingShortfallMinor"] != "0"
                and all(r["fundingShortfallMinor"] == "0" for r in rows[:-1])
                and len(rows) < len(case["input"]["periods"]))
        cases.append({"id": case["id"], "inputSha256": canonical_digest(case["input"]),
                      "outputSha256": canonical_digest(result), "computationStatus": result["computationStatus"],
                      "rows": len(rows), "exactRows": exact, "independentRecomputation": independent})
    base = next(c["input"] for c in fixture["cases"] if c["id"] == fixture["baseCase"])
    refusals = []
    for refusal in fixture["refusals"]:
        config = mutate(base, *refusal["set"])
        try:
            result = construction_capitalization(config)
            observed = {"returns": {k: result.get(k) for k in ("computationStatus", "code")}}
            ok = observed == refusal["expected"] and "periods" not in result
        except NumericalError as error:
            observed = {"raises": str(error)}
            ok = observed == refusal["expected"]
        checks["explicit-refusal"].append(ok)
        refusals.append({"id": refusal["id"], "observed": observed, "matches": ok})
    preserved = protocol["preserved"]
    observation = json.loads((ROOT / preserved["constructionObservation"]["path"]).read_bytes())
    replays = all(construction_capitalization(copy.deepcopy(c["input"])) == c["observed"] for c in observation["cases"])
    checks["v1-preserved"].append(
        sha("services/quant-engine/gefi_quant/debt.py") == preserved["v1DebtProducerSha256"]
        and sha(preserved["gfM48Protocol"]["path"]) == preserved["gfM48Protocol"]["sha256"]
        and sha(preserved["constructionObservation"]["path"]) == preserved["constructionObservation"]["sha256"]
        and replays)
    criteria = []
    for c in protocol["criteria"]:
        values = checks[c["id"]]
        status = "inconclusive" if not values else "passed" if all(values) else "failed"
        criteria.append({"id": c["id"], "status": status, "passed": sum(values), "measured": len(values)})
    statuses = {c["status"] for c in criteria}
    status = "failed" if "failed" in statuses or not pins_ok else "inconclusive" if "inconclusive" in statuses else "passed"
    return {
        "protocol": {"path": PROTOCOL_PATH, "sha256": sha(PROTOCOL_PATH), "id": protocol["id"]},
        "experimentId": "GF-M48", "producerVersion": VERSION, "producerSha256": protocol["producer"]["sha256"],
        "pinsVerified": pins_ok, "status": status, "criteria": criteria, "cases": cases, "refusals": refusals,
        "admission": "not_admitted", "experimentStatusPerCall": "not_run",
        "environment": {"python": host.python_version(), "implementation": host.python_implementation()},
        "limitations": protocol["limitations"],
    }


def main(argv):
    attempt = score()
    if len(argv) == 2 and argv[0] == "--write":
        RESULTS.mkdir(parents=True, exist_ok=True)
        path = RESULTS / f"attempt-{int(argv[1])}.json"
        if path.exists():
            raise SystemExit(f"refusing to overwrite {path}")
        path.write_text(json.dumps({"attempt": int(argv[1]), **attempt}, indent=2) + "\n")
    print(json.dumps({k: attempt[k] for k in ("status", "criteria")}, indent=1))
    return 0 if attempt["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
