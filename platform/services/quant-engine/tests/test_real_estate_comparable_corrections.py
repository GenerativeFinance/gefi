"""GF-M46 re-underwriting-comparables-1.1.0: dated corrections retain the superseded original (#158)."""

from copy import deepcopy
from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.real_estate_comparable_corrections import underwrite_acquisition_comparable_corrections as corrected
from gefi_quant.real_estate_comparables import underwrite_acquisition_comparables
from test_real_estate_comparables import worked_inputs


def hand_case():
    """1.0.0's worked inputs plus one correction known at the cutoff and one published after it."""
    data = worked_inputs()
    rows = data["market"]["comparables"]
    c = next(r for r in rows if r["id"] == "C")
    b = next(r for r in rows if r["id"] == "B")
    rows.append({**c, "id": "C-corrected", "availableDate": "2025-12-10", "forwardNoiMinor": "110", "supersedes": "C"})
    rows.append({**b, "id": "B-late-correction", "availableDate": "2026-01-01", "forwardNoiMinor": "90",
                 "supersedes": "B"})
    return data


def half_even(value):
    q, r = divmod(value.numerator, value.denominator)
    return q + int(2 * r > value.denominator or (2 * r == value.denominator and q % 2))


class ComparableCorrectionsTests(unittest.TestCase):
    def test_hand_case_supersedes_c_keeps_b_and_retains_the_original_record(self):
        data = hand_case()
        original = deepcopy(data)
        result = corrected(data)
        self.assertEqual(data, original)
        self.assertEqual((result["model"], result["modelVersion"], result["computationStatus"]),
                         ("GF-M46", "re-underwriting-comparables-1.1.0", "computed"))
        self.assertEqual(result["corrections"], [
            {"id": "C-corrected", "supersedes": "C", "availableDate": "2025-12-10", "status": "applied"},
            {"id": "B-late-correction", "supersedes": "B", "availableDate": "2026-01-01",
             "status": "not_available_at_cutoff"},
        ])
        c = next(r for r in original["market"]["comparables"] if r["id"] == "C")
        self.assertEqual(result["supersededComparables"],
                         [{"id": "C", "supersededBy": "C-corrected", "correctionAvailableDate": "2025-12-10",
                           "original": c}])
        coverage = {r["id"]: r for r in result["comparables"]["comparableCoverage"]["comparables"]}
        self.assertNotIn("C", coverage)
        self.assertEqual((coverage["C-corrected"]["status"], coverage["B"]["status"]), ("included", "included"))
        self.assertEqual((coverage["B-late-correction"]["status"], coverage["B-late-correction"]["reason"]),
                         ("excluded", "published_after_cutoff"))
        # Rates 80/1000, 100/1000, 110/1000; exit NOI 100 and payoff 600 as in 1.0.0's worked case.
        scenarios = {s["name"]: s for s in result["comparables"]["exitScenarios"]}
        for name, rate in (("downside", Fraction(11, 100)), ("base", Fraction(1, 10)), ("upside", Fraction(2, 25))):
            with self.subTest(name=name):
                gross = half_even(Fraction(100) / rate)
                self.assertEqual(scenarios[name]["capitalizationRateExact"],
                                 {"numerator": str(rate.numerator), "denominator": str(rate.denominator)})
                self.assertEqual(scenarios[name]["exitCapRatePpm"], half_even(rate * 1_000_000))
                self.assertEqual(scenarios[name]["exit"]["grossSaleMinor"], str(gross))
                self.assertEqual(scenarios[name]["exit"]["equityExitAfterPayoffRequirementMinor"], str(gross - 600))

    def test_without_corrections_the_1_0_0_result_is_embedded_unchanged(self):
        data = worked_inputs()
        result = corrected(deepcopy(data))
        self.assertEqual(result["comparables"], underwrite_acquisition_comparables(deepcopy(data)))
        self.assertEqual((result["corrections"], result["supersededComparables"]), ([], []))

    def test_correction_after_cutoff_leaves_the_original_in_use(self):
        data = hand_case()
        for row in data["market"]["comparables"]:
            if row["id"] == "C-corrected":
                row["availableDate"] = "2026-01-02"
        result = corrected(data)
        coverage = {r["id"]: r["status"] for r in result["comparables"]["comparableCoverage"]["comparables"]}
        self.assertEqual((coverage["C"], coverage["C-corrected"]), ("included", "excluded"))
        self.assertEqual(result["supersededComparables"], [])

    def test_superseded_original_is_retained_even_if_it_was_ineligible(self):
        data = hand_case()
        for row in data["market"]["comparables"]:
            if row["id"] == "restricted":
                row_restricted = row
        data["market"]["comparables"].append({**row_restricted, "id": "restricted-fix", "availableDate": "2025-12-01",
                                              "supersedes": "restricted"})
        result = corrected(data)
        self.assertIn("restricted", [s["id"] for s in result["supersededComparables"]])
        coverage = {r["id"]: r["reason"] for r in result["comparables"]["comparableCoverage"]["comparables"]}
        self.assertEqual(coverage["restricted-fix"], "source_use_not_permitted")

    def test_correction_chain(self):
        data = hand_case()
        c2 = next(r for r in data["market"]["comparables"] if r["id"] == "C-corrected")
        data["market"]["comparables"].append({**c2, "id": "C-second", "availableDate": "2025-12-20",
                                              "forwardNoiMinor": "120", "supersedes": "C-corrected"})
        result = corrected(data)
        self.assertEqual([(s["id"], s["supersededBy"]) for s in result["supersededComparables"]],
                         [("C", "C-corrected"), ("C-corrected", "C-second")])
        self.assertEqual(result["supersededComparables"][1]["original"]["supersedes"], "C")

    def test_refusals(self):
        def refuse(mutate, code):
            data = hand_case()
            mutate(data["market"]["comparables"])
            with self.assertRaises(NumericalError) as raised:
                corrected(data)
            self.assertEqual(raised.exception.code, code)

        def row(rows, name):
            return next(r for r in rows if r["id"] == name)

        cases = {
            "unknown target": (lambda rows: row(rows, "C-corrected").update(supersedes="missing"),
                               "RE_COMPARABLE_CORRECTION_TARGET"),
            "self target": (lambda rows: row(rows, "C-corrected").update(supersedes="C-corrected"),
                            "RE_COMPARABLE_CORRECTION_TARGET"),
            "two corrections": (lambda rows: row(rows, "B-late-correction").update(supersedes="C"),
                                "RE_COMPARABLE_CORRECTION_CONFLICT"),
            "same-day correction": (lambda rows: row(rows, "C-corrected").update(availableDate="2025-11-22"),
                                    "RE_COMPARABLE_CORRECTION_ORDER"),
            "invalid target id": (lambda rows: row(rows, "C-corrected").update(supersedes="bad id"), "INVALID_ID"),
            "duplicate id": (lambda rows: row(rows, "C-corrected").update(id="C"), "DUPLICATE_ID"),
            "unknown field": (lambda rows: row(rows, "C").update(note="x"), "INPUT_FIELDS"),
        }
        for name, (mutate, code) in cases.items():
            with self.subTest(name=name):
                refuse(mutate, code)

    def test_proof_required_is_blocked_before_any_computation(self):
        data = hand_case()
        data["requestedAssurance"] = "proof_required"
        result = corrected(data)
        self.assertEqual((result["computationStatus"], result["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
