"""ENG-28 (#87) generator and baseline: hand-checkable known answers and explicit outcomes."""
import copy
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cashflow_generator import VERSION, generate_cash_flow_scenarios as generate

STRESS = {"2021-03", "2021-04", "2021-05", "2021-06", "2021-07", "2021-08"}


def label(index):
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def noise_free(start=2020 * 12, months=60):
    """log R = log 1e6 + 0.01 t + 0.1 sin(2 pi m / 12) + log 0.8 [stress]; P = 200000 + 0.5 R."""
    rows = []
    for i in range(start, start + months):
        stressed = label(i) in STRESS
        r = round(1e6 * math.exp(0.01 * (i - start) + 0.1 * math.sin(2 * math.pi * (i % 12) / 12)) * (0.8 if stressed else 1))
        rows.append({"month": label(i), "receiptsMinor": str(r), "paymentsMinor": str(200000 + r // 2), "stress": stressed})
    return rows


def config(method="seasonal_ar_bootstrap", **kw):
    c = {"requestedAssurance": "none", "method": method, "currency": "USD", "minorDigits": 2, "origin": "2025-01",
         "history": noise_free(), "openingCashMinor": "5000000", "condition": [False] * 6, "paths": 40, "seed": 7,
         "minHistoryMonths": 24}
    c.update(kw)
    return c


class Generator(unittest.TestCase):
    def test_version_and_proof_required_is_blocked(self):
        self.assertEqual(VERSION, "cashflow-generator-1.3.1")
        out = generate(config(requestedAssurance="proof_required"))
        self.assertEqual((out["computationStatus"], out["code"], out["assurance"]),
                         ("blocked", "UNSUPPORTED_CAPABILITY", "unsupported_complete_workload"))

    def test_noise_free_history_recovers_the_stress_effect_and_extrapolates(self):
        c = config()
        before = copy.deepcopy(c)
        out = generate(c)
        self.assertEqual(c, before)
        self.assertEqual(out["computationStatus"], "computed")
        self.assertAlmostEqual(out["fit"]["stressLogEffect"], math.log(0.8), places=5)
        # t = 60 at 2025-01 (calendar index 0): 1e6 * e^0.6 = 1822118.8 minor units, up to rounding noise.
        for path in out["paths"]:
            self.assertLessEqual(abs(int(path["receiptsMinor"][0]) - 1822119), 2)
        stressed = generate(config(condition=[True] * 6))
        ratio = (sum(int(p["receiptsMinor"][0]) for p in stressed["paths"])
                 / sum(int(p["receiptsMinor"][0]) for p in out["paths"]))
        self.assertAlmostEqual(ratio, 0.8, places=4)

    def test_accounting_identity_and_labels(self):
        for method in ("seasonal_ar_bootstrap", "seasonal_naive_bootstrap"):
            out = generate(config(method))
            self.assertEqual(out["pathLabel"], "generated_synthetic_scenario")
            self.assertEqual(out["horizonMonths"], ["2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06"])
            for path in out["paths"]:
                balance = 5000000
                for r, p, cl in zip(path["receiptsMinor"], path["paymentsMinor"], path["closingCashMinor"]):
                    balance += int(r) - int(p)
                    self.assertEqual(int(cl), balance)
                    self.assertGreaterEqual(min(int(r), int(p)), 0)

    def test_baseline_repeats_last_year_when_every_year_is_identical(self):
        rows = [{"month": label(i), "receiptsMinor": str(100000 + 1000 * (i % 12)), "paymentsMinor": "60000", "stress": False}
                for i in range(2022 * 12, 2025 * 12)]
        out = generate(config("seasonal_naive_bootstrap", history=rows, condition=[True] * 3, openingCashMinor="0"))
        # Year-over-year log changes are all 0, so every path repeats 2024-01..03; the condition is ignored.
        for path in out["paths"]:
            self.assertEqual(path["receiptsMinor"], ["100000", "101000", "102000"])
            self.assertEqual(path["closingCashMinor"], ["40000", "81000", "123000"])
        self.assertEqual(out["projectedZeroCash"]["pathsCrossing"], 0)

    def test_zero_cash_crossing_is_inclusive_and_distinct_from_static_runway(self):
        rows = [{"month": label(i), "receiptsMinor": "100000", "paymentsMinor": "130000", "stress": False}
                for i in range(2022 * 12, 2025 * 12)]
        out = generate(config("seasonal_naive_bootstrap", history=rows, openingCashMinor="90000"))
        # Burn 30000 per month: closing 60000, 30000, 0 -> crossing at the third month (closing <= 0).
        self.assertEqual(out["projectedZeroCash"]["firstCrossingMonthCounts"], {"2025-03": 40})
        self.assertEqual(out["staticRunway"], {"status": "finite", "numerator": "3", "denominator": "1", "unit": "months"})

    def test_static_runway_outcomes(self):
        rows = noise_free()
        self.assertEqual(generate(config())["staticRunway"]["status"], "unbounded")  # receipts exceed payments
        rows[-1].update(receiptsMinor=None, paymentsMinor=None)
        self.assertEqual(generate(config(history=rows))["staticRunway"]["status"], "missing")
        self.assertEqual(generate(config(openingCashMinor="-1"))["staticRunway"]["status"], "nonpositive_opening_cash")

    def test_explicit_non_computed_outcomes(self):
        short = generate(config(history=noise_free(2023 * 12, 24), minHistoryMonths=30))
        self.assertEqual((short["computationStatus"], short["paths"]), ("insufficient_history", []))
        rows = [dict(r, stress=False) for r in noise_free()]
        self.assertEqual(generate(config(history=rows))["reason"], "stress_condition_not_identified")
        rows = noise_free()
        rows[10]["receiptsMinor"] = "0"
        self.assertEqual(generate(config(history=rows))["computationStatus"], "infeasible")

    def test_information_cutoff_and_input_terms(self):
        def fails(code, **kw):
            with self.assertRaises(NumericalError) as raised:
                generate(config(**kw))
            self.assertEqual(raised.exception.code, code)

        rows = noise_free() + [{"month": "2025-01", "receiptsMinor": "1", "paymentsMinor": "1", "stress": False}]
        fails("HISTORY_CUTOFF", history=rows)  # a month at the origin is future information
        fails("HISTORY_CUTOFF", history=noise_free()[:-1])  # history must reach the month before the origin
        rows = noise_free()
        del rows[5]
        fails("HISTORY_NOT_CONSECUTIVE", history=rows)
        fails("CONDITION_TERMS", condition=[])
        fails("CONDITION_TERMS", condition=[1, 0])
        fails("UNKNOWN_METHOD", method="gan")
        fails("INVALID_INTEGER", paths=0)

    def test_amount_and_date_ranges(self):
        def fails(code, field, **kw):
            with self.assertRaises(NumericalError) as raised:
                generate(config(**kw))
            self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

        # Receipts near 3.7e18 minor units are valid inputs, but 24 months of them push closing cash
        # past 2**63 - 1; 1.3.0 emitted '92716512270246819776' here.
        big = [dict(r, receiptsMinor=str(int(r["receiptsMinor"]) * 2_000_000_000_000),
                    paymentsMinor=str(int(r["paymentsMinor"]) * 2_000_000_000_000)) for r in noise_free()]
        fails("AMOUNT_RANGE", "closingCashMinor", history=big, openingCashMinor="9000000000000000000", condition=[False] * 24)
        rows = [{"month": label(i), "receiptsMinor": "100000", "paymentsMinor": "1", "stress": False}
                for i in range(2022 * 12, 2025 * 12)]
        fails("AMOUNT_RANGE", "closingCashMinor", method="seasonal_naive_bootstrap", history=rows,
              openingCashMinor="9223372036854700000")
        # The last horizon month may be 9999-12 but not later.
        late = noise_free(9999 * 12 + 11 - 60)
        fails("DATE_RANGE", "condition", history=late, origin="9999-12", condition=[False] * 2)
        out = generate(config("seasonal_naive_bootstrap", history=late, origin="9999-12", condition=[False]))
        self.assertEqual((out["computationStatus"], out["horizonMonths"]), ("computed", ["9999-12"]))

    def test_same_seed_reproduces_and_seeds_differ(self):
        a, b, c = generate(config(seed=11)), generate(config(seed=11)), generate(config(seed=12))
        self.assertEqual(a, b)
        noisy = [dict(r) for r in noise_free()]
        for k, r in enumerate(noisy):
            r["receiptsMinor"] = str(int(r["receiptsMinor"]) + (k * 7919) % 40000 - 20000)
        x, y = generate(config(history=noisy, seed=11)), generate(config(history=noisy, seed=12))
        self.assertNotEqual(x["paths"], y["paths"])
        self.assertEqual(a["configurationSha256"], b["configurationSha256"])
        self.assertNotEqual(a["configurationSha256"], c["configurationSha256"])


if __name__ == "__main__":
    unittest.main()
