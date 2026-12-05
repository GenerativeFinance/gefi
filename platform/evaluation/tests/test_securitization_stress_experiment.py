"""GF-M50 stress study (#162): the independent reference against hand-reconciled deals, checks, canaries and gates."""
import copy
import json
import sys
import tempfile
import unittest
from datetime import date
from fractions import Fraction
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parents[1]
QUANT = HERE.parent / "services" / "quant-engine"
sys.path[:0] = [str(HERE), str(QUANT)]

import securitization_reference as ref  # noqa: E402
import securitization_stress_experiment as x  # noqa: E402

PROTOCOL = json.loads(x.PROTOCOL.read_text())
HAND = json.loads((QUANT / "tests" / "securitization-fixtures.json").read_text())["cases"]
PERIOD_FIELDS = {"feesPaidMinor": "feePaid", "residualMinor": "residual"}
RESERVE_FIELDS = {"depositMinor": "deposit", "closingMinor": "closing", "drawMinor": "draw", "releaseMinor": "release"}
TRANCHE_FIELDS = {"interestPaidMinor": "interest", "principalPaidMinor": "principal", "closingBalanceMinor": "closing",
                  "writedownMinor": "writedown", "arrearsPaidMinor": "arrearsPaid", "interestArrearsMinor": "arrears",
                  "writedownReimbursedMinor": "reimbursed", "interestDueMinor": "interestDue"}
SUMMARY_FIELDS = {"interestPaidMinor": "interestPaid", "principalPaidMinor": "principalPaid", "writedownMinor": "writedown",
                  "writedownReimbursedMinor": "reimbursed", "principalShortfallMinor": "principalShortfall",
                  "interestShortfallMinor": "interestShortfall", "closingBalanceMinor": "closing"}


def explicit_path(pool, closing):
    """Pool rows from an explicit schedule (the reference's own projection is not used here)."""
    balance, prev, rows, recovered = int(pool["openingBalanceMinor"]), date.fromisoformat(closing), [], {}
    for k, r in enumerate(pool["periods"]):
        d = date.fromisoformat(r["date"])
        s, pre, dft = int(r["scheduledPrincipalMinor"]), int(r["prepaymentMinor"]), int(r["defaultMinor"])
        rows.append({"date": r["date"], "days": (d - prev).days, "opening": balance, "ending": balance - s - pre - dft,
                     "interest": int(r["interestMinor"]), "scheduled": s, "prepayment": pre, "default": dft,
                     "recovery": sum(int(x["amountMinor"]) for x in r["recoveries"])})
        balance, prev = balance - s - pre - dft, d
    return {"opening": int(pool["openingBalanceMinor"]), "rows": rows, "beyond": 0}


def as_reference_deal(c):
    deal = copy.deepcopy(c)
    for t in deal["tranches"]:
        t["openingBalanceMinor"] = int(t["openingBalanceMinor"])
    deal["reserve"] = {k: int(v) for k, v in deal["reserve"].items()}
    deal["fees"]["trusteeFeeMinorPerPeriod"] = int(deal["fees"]["trusteeFeeMinorPerPeriod"])
    return deal


class ReferenceKnownAnswers(unittest.TestCase):
    def test_rounding_and_apportionment(self):
        self.assertEqual([ref.rhe(Fraction(n, 2)) for n in (1, 3, 5, -1)], [0, 2, 2, 0])
        self.assertEqual(ref.rhe(Fraction(7, 3)), 2)
        self.assertEqual(ref.apportion({"A": 2, "B": 1}, 100), {"A": 67, "B": 33})
        self.assertEqual(ref.apportion({"A": 1, "B": 1}, 3), {"A": 2, "B": 1})  # tie broken by id

    def test_reference_reproduces_every_hand_reconciled_deal(self):
        checked = 0
        for case in HAND:
            c = case["input"]
            deal = as_reference_deal(c)
            out = ref.waterfall(deal, explicit_path(c["pool"], c["closingDate"]))
            order = [t["id"] for t in sorted(deal["tranches"], key=lambda t: t["priority"])]
            exp = case["expected"]
            for k, (e, r) in enumerate(zip(exp["periods"], out["periods"])):
                where = f"{case['id']} period {k}"
                for src, dst in PERIOD_FIELDS.items():
                    if src in e:
                        self.assertEqual(int(e[src]), r[dst], f"{where} {src}")
                        checked += 1
                for src, dst in RESERVE_FIELDS.items():
                    if src in e.get("reserve", {}):
                        self.assertEqual(int(e["reserve"][src]), r["reserve"][dst], f"{where} reserve {src}")
                        checked += 1
                if "diversion" in e:
                    self.assertEqual(e["diversion"] is None, r["diversion"] is None, where)
                    if e["diversion"] and "divertedToPrincipalMinor" in e["diversion"]:
                        self.assertEqual(int(e["diversion"]["divertedToPrincipalMinor"]), r["diversion"]["amount"], where)
                        checked += 1
                for g_e, g_r in zip(e.get("triggerTests", []), r["tests"]):
                    self.assertEqual(g_e["state"], g_r["state"], where)
                    for src, dst in (("numeratorMinor", "num"), ("denominatorMinor", "den")):
                        if src in g_e:
                            self.assertEqual(int(g_e[src]), g_r[dst], f"{where} {src}")
                            checked += 1
                for tid, t_e in zip(order, e.get("tranches", [])):
                    for src, dst in TRANCHE_FIELDS.items():
                        if src in t_e:
                            self.assertEqual(int(t_e[src]), r["tranches"][tid][dst], f"{where} {tid} {src}")
                            checked += 1
                if "principalMode" in e:
                    self.assertEqual(e["principalMode"], r["mode"], where)
            for tid, t_e in zip(order, exp["tranches"]):
                self.assertEqual(t_e.get("trancheId", tid), tid)
                for src, dst in SUMMARY_FIELDS.items():
                    if src in t_e:
                        self.assertEqual(int(t_e[src]), out["summary"][tid][dst], f"{case['id']} {src}")
                        checked += 1
            if "residualTotalMinor" in exp:
                self.assertEqual(int(exp["residualTotalMinor"]), out["residualTotal"])
        self.assertGreater(checked, 80)

    def test_reference_does_not_import_the_producer(self):
        source = (HERE / "securitization_reference.py").read_text()
        self.assertNotIn("gefi_quant", source.replace("imports nothing from `gefi_quant`", ""))


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rng = __import__("random").Random(7)
        cls.deal = x.generate_deal(rng, PROTOCOL["dealProcess"], 1)
        cls.view = x.view(x.model_securitization(x.to_producer(cls.deal)))

    def test_clean_output_has_no_violations_and_matches_reference(self):
        checks = x.all_checks(self.view, self.deal)
        self.assertEqual((checks["conservation"], checks["poolIdentity"], sum(checks["priority"].values())), (0, 0, 0))
        self.assertEqual(x.compare(self.view, ref.reference(self.deal))[1], 0)

    def test_life_conservation_uses_reserve_movements_net(self):
        v = copy.deepcopy(self.view)
        v["periods"][0]["reserve"]["deposit"] += 5  # unbalances the date; nets out inside the reserve over the life
        self.assertEqual(x.conservation(v, self.deal), 1)
        v = copy.deepcopy(self.view)
        v["periods"][0]["residual"] += 5  # cash leaves the deal: flagged on the date and over the life
        self.assertEqual(x.conservation(v, self.deal), 2)

    def test_shock_rule(self):
        pool = {"defaultPpm": 300000, "prepaymentPpm": 3, "recoveryRatePpm": 500000}
        out = x.shocked_pool(pool, {"defaultMultiplierPpm": 4000000, "prepaymentMultiplierPpm": 500000, "recoveryRatePpm": 250000})
        self.assertEqual((out["defaultPpm"], out["prepaymentPpm"], out["recoveryRatePpm"]), (1000000, 2, 250000))

    def test_decision_rule(self):
        metrics = {c["metricId"]: {"value": 0} for c in PROTOCOL["criteria"]}
        metrics["severe-share-with-failed-test"] = {"value": 0.5}
        self.assertEqual(x.decide(PROTOCOL, {"metrics": metrics})["status"], "passed")
        self.assertEqual(x.decide(PROTOCOL, {"metrics": {**metrics, "priority-violation-count": {"value": 1}}})["status"], "failed")
        self.assertEqual(x.decide(PROTOCOL, {"metrics": {**metrics, "severe-share-with-failed-test": {"value": 0.05}}})["status"], "failed")
        self.assertEqual(x.decide(PROTOCOL, {"metrics": {**metrics, "missing-output-count": {"value": 1}}})["status"], "incomplete")


class Gates(unittest.TestCase):
    def test_deal_process_is_reproducible(self):
        self.assertEqual(x.digest(x.deals(PROTOCOL, "development")), x.digest(x.deals(PROTOCOL, "development")))
        self.assertNotEqual(PROTOCOL["partitions"]["development"]["seed"], PROTOCOL["partitions"]["final"]["seed"])

    def test_final_stage_refuses_a_draft_protocol(self):
        with tempfile.TemporaryDirectory() as tmp:
            draft = Path(tmp) / "p.json"
            draft.write_text(json.dumps({**PROTOCOL, "registration": "draft"}))
            with mock.patch.object(x, "PROTOCOL", draft), mock.patch.object(x, "RESULTS", Path(tmp) / "r"):
                with self.assertRaisesRegex(SystemExit, "registered protocol"):
                    x.main(["--stage", "final"])
            self.assertFalse((Path(tmp) / "r").exists())


if __name__ == "__main__":
    unittest.main()
