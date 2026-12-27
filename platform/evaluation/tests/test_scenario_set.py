"""Synthetic scenario set (#1544): three kinds of scenario against the same obligations."""
from copy import deepcopy
from fractions import Fraction
import json
import math
import unittest

from gefi_quant.cash import NumericalError
from scenario_set import PPM, RNG, VERSION, _simulate, cash_path, digest, replay, run, seal

PERIODS = ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"]
FLAT = [0] * 6
SPEC = {
    "version": VERSION, "id": "synthetic-treasury", "currency": "USD", "minorDigits": 2, "periods": PERIODS, "openingCashMinor": "100000", "reserveMinor": "50000",
    "receiptsMinor": ["100000"] * 6, "factorUnit": "ppm",
    "obligations": [{"id": f"payroll-{p}", "period": p, "amountMinor": "80000"} for p in PERIODS] + [{"id": "loan", "period": "2027-03", "amountMinor": "60000"}],
    "scenarios": [
        {"id": "reference", "kind": "management_assumption", "probabilityPpm": 500_000, "delayPeriods": 1, "rationale": "Plan", "values": {"revenue_change": FLAT, "late_share": FLAT}},
        {"id": "decline-and-delay", "kind": "management_assumption", "probabilityPpm": 200_000, "delayPeriods": 2, "rationale": "Sales fall 20% and half is paid late",
         "values": {"revenue_change": [-200_000] * 6, "late_share": [500_000] * 6}},
        {"id": "past-stress", "kind": "observed_history", "probabilityPpm": 100_000, "delayPeriods": 1, "sourceId": "synthetic-history", "sourceSha256": "a" * 64,
         "observedPeriods": ["2020-02", "2020-03", "2020-04", "2020-05", "2020-06", "2020-07"], "values": {"revenue_change": [0, -100_000, -400_000, -300_000, -100_000, 0], "late_share": [0, 200_000, 500_000, 300_000, 0, 0]}},
        {"id": "simulated", "kind": "simulated", "probabilityPpm": 200_000, "delayPeriods": 1, "rng": RNG, "seed": "1544", "paths": 1000, "meanPpm": {"revenue_change": 0, "late_share": 300_000},
         "volatilityPpm": {"revenue_change": 100_000, "late_share": 50_000}, "correlationPpm": [[PPM, -600_000], [-600_000, PPM]], "dependenceAssumption": "Late payment rises as revenue falls; months are independent."}]}


def changed(*changes):
    spec = deepcopy(SPEC)
    for path, value in changes:
        target = spec
        for key in path[:-1]:
            target = target[key]
        target[path[-1]] = value
    return spec


class ScenarioSet(unittest.TestCase):
    def refused(self, code, *changes):
        with self.assertRaises(NumericalError) as caught:
            run(changed(*changes))
        self.assertEqual(caught.exception.code, code)

    def test_worked_paths_against_the_same_obligations(self):
        reference, stressed, history, _ = run(SPEC)["scenarios"]
        # Plan: 100,000 + 20,000 a month, less the 60,000 loan in March.
        self.assertEqual([row["closingMinor"] for row in reference["path"]["periods"]], ["120000", "140000", "100000", "120000", "140000", "160000"])
        self.assertIsNone(reference["path"]["firstReserveBreach"])
        # 80,000 billed a month: 40,000 now and 40,000 two months later. The last two late halves are still owed.
        self.assertEqual([row["collectedMinor"] for row in stressed["path"]["periods"]], ["40000", "40000", "80000", "80000", "80000", "80000"])
        self.assertEqual([row["closingMinor"] for row in stressed["path"]["periods"]], ["60000", "20000", "-40000", "-40000", "-40000", "-40000"])
        self.assertEqual((stressed["path"]["firstReserveBreach"], stressed["path"]["billedMinor"], stressed["path"]["owedAtEndMinor"]), ("2027-02", "480000", "80000"))
        self.assertEqual([row["collectedMinor"] for row in history["path"]["periods"]], ["100000", "72000", "48000", "79000", "111000", "100000"])
        paid = {tuple(row["obligationsMinor"] for row in item["path"]["periods"]) for item in (reference, stressed, history)}
        self.assertEqual(paid, {("80000", "80000", "140000", "80000", "80000", "80000")})

    def test_every_simulated_path_reconciles_to_the_same_obligations(self):
        row, due = SPEC["scenarios"][3], sum(int(o["amountMinor"]) for o in SPEC["obligations"])
        closings = run(SPEC)["scenarios"][3]["closingsMinor"]
        for number, (values, _) in enumerate(_simulate(SPEC, row), 1):
            # Counted by invoice, not by month: each month's bill, split once, with only the final late part unpaid.
            billed = [round(Fraction(100000 * (PPM + change), PPM)) for change in values["revenue_change"]]
            unpaid = round(Fraction(billed[-1] * values["late_share"][-1], PPM))
            self.assertEqual(int(closings[str(number)]), 100000 + sum(billed) - unpaid - due)
        self.assertEqual(number, 1000)

    def test_simulated_factors_have_the_declared_moments(self):
        rows = [(a, b) for values, _ in _simulate(SPEC, SPEC["scenarios"][3]) for a, b in zip(values["revenue_change"], values["late_share"])]
        n = len(rows)
        means = [sum(row[i] for row in rows) / n for i in (0, 1)]
        spread = [math.sqrt(sum((row[i] - means[i]) ** 2 for row in rows) / n) for i in (0, 1)]
        correlation = sum((a - means[0]) * (b - means[1]) for a, b in rows) / n / spread[0] / spread[1]
        # Four standard errors for 6,000 independent draws.
        self.assertLess(abs(means[0]), 4 * 100_000 / math.sqrt(n))
        self.assertLess(abs(means[1] - 300_000), 4 * 50_000 / math.sqrt(n))
        self.assertLess(abs(spread[0] / 100_000 - 1), 4 / math.sqrt(2 * n))
        self.assertLess(abs(correlation + 0.6), 4 * (1 - 0.36) / math.sqrt(n))

    def test_weighted_expectation_is_computed_or_withheld(self):
        result = run(SPEC)
        simulated = [int(v) for v in result["scenarios"][3]["closingsMinor"].values()]
        plain = [int(row["path"]["closingMinor"]) for row in result["scenarios"][:3]]
        expected = Fraction(5 * plain[0] + 2 * plain[1] + plain[2], 10) + Fraction(2 * sum(simulated), 10 * len(simulated))
        self.assertEqual(result["weightedClosing"], {"status": "computed", "closingMinor": str(round(expected))})
        probability = ("scenarios", 0, "probabilityPpm")
        self.assertEqual(run(changed((probability, None)))["weightedClosing"], {"status": "withheld", "reason": "probability_missing"})
        for value in (499_999, 500_001):
            self.assertEqual(run(changed((probability, value)))["weightedClosing"]["reason"], "probabilities_do_not_total_one")
        self.refused("INVALID_INTEGER", (probability, -1))

    def test_unfinished_paths_withhold_the_tail_and_the_expectation(self):
        missing = {"simulated": {number: "worker stopped" for number in range(613, 1001)}}
        row = run(SPEC, missing)["scenarios"][3]
        self.assertEqual((row["paths"], row["completed"], len(row["excluded"]), row["pathsBelowReserve"]), (1000, 612, 388, None))
        self.assertEqual(row["sampleTail"], {"status": "unavailable", "reason": "INCOMPLETE_PATH_POPULATION"})
        self.assertEqual(run(SPEC, missing)["weightedClosing"], {"status": "withheld", "reason": "simulation_incomplete"})
        # The paths that did finish are the same ones the full run produced.
        full = run(SPEC)["scenarios"][3]
        self.assertEqual(row["closingsMinor"], {k: v for k, v in full["closingsMinor"].items() if int(k) <= 612})
        self.assertEqual((full["sampleTail"]["kind"], full["sampleTail"]["rank"]), ("unweighted_sample_quantile", 50))
        for bad in ({"reference": {1: "x"}}, {"simulated": {1001: "x"}}, {"simulated": {1: " "}}):
            with self.assertRaises(NumericalError):
                run(SPEC, bad)

    def test_incompatible_inputs_are_refused(self):
        simulated, history = ("scenarios", 3), ("scenarios", 2)
        self.refused("INVALID_PERIODS", (("periods", 1), "2027-03"))
        self.refused("INCOMPATIBLE_PERIODS", (("receiptsMinor",), ["1"] * 5))
        self.refused("INCOMPATIBLE_PERIODS", (("obligations", 0, "period"), "2027-07"))
        self.refused("INCOMPATIBLE_PERIODS", (("scenarios", 1, "values", "late_share"), [0] * 5))
        self.refused("INCOMPATIBLE_PERIODS", ((*history, "observedPeriods"), ["2020-02"]))
        self.refused("HISTORY_NOT_PAST", ((*history, "observedPeriods"), PERIODS))
        self.refused("INVALID_UNIT", (("factorUnit",), "percent"))
        self.refused("INVALID_INTEGER", (("scenarios", 1, "values", "revenue_change", 0), -PPM - 1))
        self.refused("UNSUPPORTED_RNG", ((*simulated, "rng"), "numpy"))
        self.refused("INPUT_FIELDS", ((*simulated, "rationale"), "A simulation is not an assumption"))
        self.refused("INVALID_CORRELATION", ((*simulated, "correlationPpm"), [[PPM, 100], [200, PPM]]))
        self.refused("INVALID_CORRELATION", ((*simulated, "correlationPpm"), [[PPM, PPM + 1], [PPM + 1, PPM]]))
        self.refused("INVALID_CORRELATION", ((*simulated, "correlationPpm"), [[1.0, 0.5], [0.5, 1.0]]))
        self.refused("CORRELATION_SHAPE", ((*simulated, "correlationPpm"), [[PPM]]))

    def test_a_scenario_cannot_change_the_obligations(self):
        self.refused("INPUT_FIELDS", (("scenarios", 1, "obligations"), []))
        for change in ("revenue_change", "late_share"):
            values = {"revenue_change": FLAT, "late_share": FLAT} | {change: [100_000] * 6}
            self.assertEqual([r["obligationsMinor"] for r in cash_path(SPEC, values, 1)["periods"]], ["80000", "80000", "140000", "80000", "80000", "80000"])

    def test_a_sealed_record_reproduces_after_storage(self):
        missing = {"simulated": {1000: "worker stopped"}}
        for record in (seal(SPEC), seal(SPEC, missing)):
            stored = json.loads(json.dumps(record))
            self.assertEqual(replay(stored), {"status": "reproduced", "scenario": None, "largestDifferenceMinor": "0"})
        self.assertEqual(run(SPEC)["resultSha256"], run(deepcopy(SPEC))["resultSha256"])
        self.assertNotEqual(run(SPEC)["specSha256"], run(changed((("scenarios", 3, "seed"), "1545")))["specSha256"])

        def resealed(edit):
            stored = json.loads(json.dumps(seal(SPEC)))
            edit(stored)
            return stored | {"sealSha256": digest({"spec": stored["spec"], "result": stored["result"]})}

        def move(by):
            def edit(stored):
                paths = stored["result"]["scenarios"][3]["closingsMinor"]
                paths["7"] = str(int(paths["7"]) + by)
            return resealed(edit)
        self.assertEqual(replay(move(3))["status"], "not_reproduced")
        self.assertEqual(replay(move(3), 3)["status"], "reproduced")
        self.assertEqual(replay(move(4), 3), {"status": "not_reproduced", "scenario": None, "largestDifferenceMinor": "4"})
        exact = resealed(lambda stored: stored["result"]["scenarios"][0]["path"].update(closingMinor="160001"))
        self.assertEqual(replay(exact, 1_000)["scenario"], "reference")
        with self.assertRaises(NumericalError) as caught:
            replay(seal(SPEC) | {"spec": changed((("reserveMinor",), "1"))})
        self.assertEqual(caught.exception.code, "RECORD_ALTERED")


if __name__ == "__main__":
    unittest.main()
