import copy
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.securitization import model_securitization, stress_securitization
from record_model_evidence import assert_subset

CASES = json.loads(Path(__file__).with_name("securitization-fixtures.json").read_text())["cases"]


def _int(row, key):
    return int(row.get(key, "0"))


class SecuritizationTests(unittest.TestCase):
    def test_hand_solvable_deals(self):
        for case in CASES:
            with self.subTest(case=case["id"]):
                assert_subset(case["expected"], model_securitization(case["input"]), 0)

    def test_trigger_boundary_equal_passes_one_minor_over_fails(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["tranches"][0]["openingBalanceMinor"] = "750"  # 900 / 750 == 1.2 exactly
        config["tranches"][1]["openingBalanceMinor"] = "150"
        first = model_securitization(config)["periods"][0]
        self.assertEqual(first["triggerTests"][0]["state"], "passed")
        self.assertIsNone(first["diversion"])
        config["tranches"][0]["openingBalanceMinor"] = "751"
        config["tranches"][1]["openingBalanceMinor"] = "149"
        first = model_securitization(config)["periods"][0]
        self.assertEqual(first["triggerTests"][0]["state"], "failed")
        self.assertEqual(first["diversion"]["cause"], "A_OC")

    def test_interest_coverage_diverts_junior_interest(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["triggers"] = [{"id": "B_IC", "kind": "interest_coverage", "trancheId": "B", "thresholdPpm": 2_000_000}]
        first = model_securitization(config)["periods"][0]
        # after fees 85 / (35 + 20) < 2.0: the test fails at B, so A and B are paid, then turbo.
        self.assertEqual(first["triggerTests"][0]["state"], "failed")
        self.assertEqual(first["diversion"]["divertedToPrincipalMinor"], "30")
        self.assertEqual(first["reserve"]["depositMinor"], "0")

    def test_invalid_pool_and_contract_terms_fail(self):
        mutations = [
            lambda c: c["pool"]["periods"][2]["recoveries"].append({"defaultPeriodIndex": 1, "amountMinor": "151"}),
            lambda c: c["pool"]["periods"][1]["recoveries"].append({"defaultPeriodIndex": 1, "amountMinor": "1"}),
            lambda c: c["pool"]["periods"][0].update(scheduledPrincipalMinor="1001"),
            lambda c: c["pool"]["periods"][1].update(date="2028-01-01"),
            lambda c: c["tranches"][1].update(priority=1),
            lambda c: c["tranches"][1].update(openingBalanceMinor="301"),
            lambda c: c.update(waterfallVersion="pro_rata"),
            lambda c: c["reserve"].update(openingMinor="21"),
            lambda c: c["triggers"][0].update(trancheId="Z"),
            lambda c: c.pop("fees"),
        ]
        for i, mutate in enumerate(mutations):
            config = copy.deepcopy(CASES[0]["input"])
            mutate(config)
            with self.subTest(mutation=i), self.assertRaises(NumericalError):
                model_securitization(config)

    def test_proof_required_is_blocked(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["requestedAssurance"] = "proof_required"
        result = model_securitization(config)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_seeded_conservation_priority_reserve_and_recovery_invariants(self):
        rng = random.Random(50)
        for trial in range(100):
            opening = rng.randint(1_000, 100_000)
            balance, periods, defaults = opening, [], []
            months = rng.randint(1, 8)
            for i in range(months):
                d = rng.randint(0, balance // 5)
                s = rng.randint(0, (balance - d) // 3)
                p = rng.randint(0, (balance - d - s) // 4)
                if i == months - 1:
                    s = balance - d - p
                recs = []
                for j, amount in enumerate(defaults):
                    if amount and rng.random() < 0.5:
                        take = rng.randint(0, amount)
                        defaults[j] -= take
                        recs.append({"defaultPeriodIndex": j, "amountMinor": str(take)})
                periods.append({"date": f"{2028 + i}-01-01", "interestMinor": str(rng.randint(0, balance // 8)),
                                "scheduledPrincipalMinor": str(s), "prepaymentMinor": str(p), "defaultMinor": str(d),
                                "recoveries": recs})
                defaults.append(d)
                balance -= d + s + p
            notes = rng.randint(opening // 2, opening)
            senior = rng.randint(0, notes)
            config = {"currency": "EUR", "minorDigits": 2, "closingDate": "2027-01-01",
                      "waterfallVersion": "sequential_pay_oc_ic_turbo_v1", "dayCountConvention": "actual_365_fixed",
                      "fees": {"servicingFeePpmAnnual": rng.randint(0, 20_000), "trusteeFeeMinorPerPeriod": str(rng.randint(0, 50))},
                      "reserve": {"openingMinor": "0", "targetMinor": str(rng.randint(0, 500))},
                      "tranches": [{"id": "A", "priority": 1, "openingBalanceMinor": str(senior), "couponPpmAnnual": rng.randint(0, 90_000)},
                                   {"id": "B", "priority": 2, "openingBalanceMinor": str(notes - senior), "couponPpmAnnual": rng.randint(0, 150_000)}],
                      "triggers": [{"id": "OC", "kind": "overcollateralization", "trancheId": "A", "thresholdPpm": rng.randint(900_000, 1_400_000)}],
                      "requestedAssurance": "none",
                      "pool": {"kind": "explicit_schedule", "openingBalanceMinor": str(opening), "periods": periods}}
            result = model_securitization(config)
            target = int(config["reserve"]["targetMinor"])
            for period in result["periods"]:
                self.assertEqual(period["conservationResidualMinor"], "0")
                self.assertLessEqual(int(period["reserve"]["closingMinor"]), target)
                a, b = period["tranches"]
                if _int(b, "principalPaidMinor"):
                    self.assertEqual(a["closingBalanceMinor"], "0", trial)
                notes_left = int(a["closingBalanceMinor"]) + int(b["closingBalanceMinor"])
                self.assertLessEqual(notes_left, int(period["pool"]["endingBalanceMinor"]))
            for row, opening_note in zip(result["tranches"], (senior, notes - senior)):
                self.assertEqual(int(row["principalPaidMinor"]) + int(row["closingBalanceMinor"])
                                 + int(row["writedownMinor"]), opening_note)
                self.assertLessEqual(int(row["writedownReimbursedMinor"]), int(row["writedownMinor"]))

    def test_stress_scenarios_are_deterministic_and_monotone_in_defaults(self):
        config = copy.deepcopy(CASES[0]["input"])
        config["pool"] = {"kind": "constant_rate_projection", "openingBalanceMinor": "1000000", "periodCount": 12,
                          "periodDays": 30, "couponPpmAnnual": 80_000, "scheduledAmortisationPpm": 50_000,
                          "prepaymentPpm": 10_000, "defaultPpm": 5_000, "recoveryRatePpm": 400_000, "recoveryLagPeriods": 3}
        config["tranches"] = [{"id": "A", "priority": 1, "openingBalanceMinor": "800000", "couponPpmAnnual": 40_000},
                              {"id": "B", "priority": 2, "openingBalanceMinor": "150000", "couponPpmAnnual": 90_000}]
        config["reserve"] = {"openingMinor": "0", "targetMinor": "5000"}
        config["scenarios"] = [{"id": f"x{m}", "defaultMultiplierPpm": m * 1_000_000, "prepaymentMultiplierPpm": 1_000_000,
                                "recoveryRatePpm": 400_000} for m in (1, 4, 10)]
        first = stress_securitization(config)
        self.assertEqual(first, stress_securitization(copy.deepcopy(config)))
        losses = [int(s["tranches"][1]["writedownMinor"]) for s in first["scenarios"]]
        self.assertEqual(losses, sorted(losses))
        self.assertGreater(losses[-1], losses[0])
        self.assertEqual(first["stressInterpretation"], "caller_declared_joint_shock_not_estimated_correlation")

    def test_stressed_default_rate_rounds_half_to_even(self):
        # 3 ppm x 0.5 = 1.5 -> 2 ppm and 3 ppm x 1.5 = 4.5 -> 4 ppm of a 1,000,000 pool that repays nothing.
        config = copy.deepcopy(CASES[0]["input"])
        config["pool"] = {"kind": "constant_rate_projection", "openingBalanceMinor": "1000000", "periodCount": 1,
                          "periodDays": 30, "couponPpmAnnual": 0, "scheduledAmortisationPpm": 0, "prepaymentPpm": 0,
                          "defaultPpm": 3, "recoveryRatePpm": 0, "recoveryLagPeriods": 1}
        config["tranches"] = [{"id": "A", "priority": 1, "openingBalanceMinor": "1000000", "couponPpmAnnual": 0}]
        config["reserve"], config["triggers"] = {"openingMinor": "0", "targetMinor": "0"}, []
        config["scenarios"] = [{"id": f"x{m}", "defaultMultiplierPpm": m, "prepaymentMultiplierPpm": 1_000_000,
                                "recoveryRatePpm": 0} for m in (500_000, 1_500_000)]
        self.assertEqual([s["tranches"][0]["writedownMinor"] for s in stress_securitization(config)["scenarios"]], ["2", "4"])

    def test_pro_rata_shares_then_permanent_sequential_lock(self):
        rng = random.Random(162)
        for trial in range(60):
            config = copy.deepcopy(CASES[3]["input"])
            config.pop("investorPricing")
            a, b = rng.randint(100, 5000), rng.randint(100, 5000)
            opening = a + b + rng.randint(0, 2000)
            balance, periods = opening, []
            for i in range(6):
                d = rng.randint(0, balance // 6)
                s_ = balance - d if i == 5 else rng.randint(0, (balance - d) // 3)
                periods.append({"date": f"{2028 + i}-01-01", "interestMinor": "0", "scheduledPrincipalMinor": str(s_),
                                "prepaymentMinor": "0", "defaultMinor": str(d), "recoveries": []})
                balance -= d + s_
            config["tranches"][0]["openingBalanceMinor"], config["tranches"][1]["openingBalanceMinor"] = str(a), str(b)
            config["triggers"][0]["thresholdPpm"] = rng.randint(1, 300_000)
            config["pool"] = {"kind": "explicit_schedule", "openingBalanceMinor": str(opening), "periods": periods}
            result = model_securitization(config)
            locked = False
            for period in result["periods"]:
                locked = locked or period["triggerTests"][0]["state"] == "failed"
                self.assertEqual(period["principalMode"], "sequential" if locked else "pro_rata", trial)
                ta, tb = period["tranches"]
                pa, pb = int(ta["principalPaidMinor"]), int(tb["principalPaidMinor"])
                oa, ob = int(ta["openingBalanceMinor"]), int(tb["openingBalanceMinor"])
                if period["principalMode"] == "pro_rata" and oa + ob:
                    paid = pa + pb
                    self.assertLessEqual(abs(pa * (oa + ob) - paid * oa), oa + ob, trial)
                elif pb:
                    self.assertEqual(ta["closingBalanceMinor"], "0", trial)
                self.assertEqual(period["conservationResidualMinor"], "0")

    def test_cumulative_loss_boundary_and_v1_unchanged(self):
        config = copy.deepcopy(CASES[3]["input"])
        config["triggers"][0]["thresholdPpm"] = 150_000  # 150 / 1000 exactly: a loss trigger fails only above
        result = model_securitization(config)
        self.assertEqual(result["periods"][1]["triggerTests"][0]["state"], "passed")
        self.assertEqual(result["periods"][1]["principalMode"], "pro_rata")
        v1 = copy.deepcopy(CASES[0]["input"])
        self.assertEqual(model_securitization(v1)["tranches"][0]["realisedYield"]["status"], "unavailable")

    def test_realised_yield_closed_form_outstanding_and_bad_prices(self):
        config = copy.deepcopy(CASES[3]["input"])
        config["waterfallVersion"] = "sequential_pay_oc_ic_turbo_v1"
        config["triggers"] = []
        config["tranches"] = [{"id": "A", "priority": 1, "openingBalanceMinor": "1000", "couponPpmAnnual": 0}]
        config["pool"] = {"kind": "explicit_schedule", "openingBalanceMinor": "1000", "periods": [
            {"date": "2028-01-01", "interestMinor": "0", "scheduledPrincipalMinor": "1000", "prepaymentMinor": "0",
             "defaultMinor": "0", "recoveries": []}]}
        config["investorPricing"] = {"settlementDate": "2027-01-01", "purchasePricesMinor": {"A": "900"}}
        y = model_securitization(config)["tranches"][0]["realisedYield"]
        self.assertEqual(y["status"], "unique")
        self.assertAlmostEqual(y["annualRate"], 1 / 9, places=11)  # 1000 / 900 - 1 over 365 days
        partial = copy.deepcopy(config)
        partial["pool"]["periods"][0]["scheduledPrincipalMinor"] = "400"
        y = model_securitization(partial)["tranches"][0]["realisedYield"]
        self.assertEqual((y["status"], y["reason"]), ("unavailable", "OUTSTANDING_CLAIM_AT_HORIZON"))
        for mutate in (lambda c: c["investorPricing"]["purchasePricesMinor"].update(Z="1"),
                       lambda c: c["investorPricing"]["purchasePricesMinor"].update(A="0"),
                       lambda c: c["investorPricing"].update(settlementDate="2028-01-01"),
                       lambda c: c["investorPricing"].update(settlementDate="2026-12-31")):
            bad = copy.deepcopy(config)
            mutate(bad)
            with self.assertRaises(NumericalError):
                model_securitization(bad)


if __name__ == "__main__":
    unittest.main()
