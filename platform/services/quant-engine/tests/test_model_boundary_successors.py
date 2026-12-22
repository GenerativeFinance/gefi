"""Independent public numerical regressions for the three proposed successor versions."""

from decimal import Decimal, localcontext
from fractions import Fraction as F
from hashlib import sha256
import json
from pathlib import Path
import unittest

from gefi_quant import dated_returns
from gefi_quant.capital_budgeting import capital_budget as legacy_capital
from gefi_quant.capital_budgeting_101 import _capital_residual, capital_budget
from gefi_quant.cash import NumericalError
from gefi_quant.fund_performance import fund_performance as legacy_fund
from gefi_quant.fund_performance_101 import fund_performance
from gefi_quant.risk_parity_realised import risk_parity_realised as legacy_risk
from gefi_quant.risk_parity_realised_110 import _evaluate_until_breach, risk_parity_realised
from reference_study import replay
from test_capital_budgeting import CASES as CAPITAL_CASES
from test_capital_budgeting_integrity import config as budget_config, project
import test_fund_performance as fund_fixtures
from test_risk_parity_realised import config, fr, returns
import test_risk_parity_realised_exhaustion as risk_fixtures


STUDIES = Path(__file__).with_name("reference_studies")
CAPITAL_STUDY = "capital-budgeting-s04-2026-12-04"


class CapitalIntegrity(unittest.TestCase):
    def test_request_and_result_dependencies_are_independent(self):
        request = budget_config([
            project("addon", 10, [-10, 22], requires=["base"]),
            project("base", 5, [-5, 11]),
        ], 20)
        result = capital_budget(request)
        self.assertEqual(result["selectedProjectIds"], ["addon", "base"])
        self.assertEqual(result["capitalResidualMinor"], "0")
        observed = result["projects"][0]["requires"]
        request["projects"][0]["requires"].append("different")
        self.assertEqual(observed, ["base"])
        observed.clear()
        self.assertEqual(request["projects"][0]["requires"], ["base", "different"])

    def test_residual_reports_a_corrupted_commitment(self):
        request = budget_config([project("a", 10, [-10, 22])], 20)
        result = capital_budget(request)
        self.assertEqual(_capital_residual(request, result), 0)
        result["committedCapitalMinor"] = "11"
        self.assertEqual(_capital_residual(request, result), 1)
        result["committedCapitalMinor"] = "10"
        result["unusedCapitalMinor"] = "9"
        self.assertEqual(_capital_residual(request, result), -1)

    def test_original_fixtures_and_archived_study_rows_agree(self):
        archived_inputs = json.loads((STUDIES / f"{CAPITAL_STUDY}-inputs.json").read_text())["cases"]
        self.assertEqual(len(archived_inputs), 7)
        self.assertEqual(len(CAPITAL_CASES), 5)
        for case in [*CAPITAL_CASES, *archived_inputs]:
            with self.subTest(case=case["id"]):
                try:
                    expected = {**legacy_capital(case["input"]), "modelVersion": "capital-budgeting-1.0.1"}
                except NumericalError as original:
                    with self.assertRaises(NumericalError) as revised:
                        capital_budget(case["input"])
                    self.assertEqual((revised.exception.code, revised.exception.field), (original.code, original.field))
                else:
                    self.assertEqual(capital_budget(case["input"]), expected)
        for name, count in ((CAPITAL_STUDY, 7), ("capital-budgeting-sensitivity-2026-12-04", 8),
                            ("capital-budgeting-dates-2026-12-04", 8)):
            self.assertEqual(len(replay(name)), count)


class DecimalFundRate(unittest.TestCase):
    def test_exported_decimal_reprices_inside_its_bracket(self):
        for label, contributed, distributed, days, *_ in fund_fixtures.ExportedAnnualRateTests.CASES:
            with self.subTest(case=label):
                result = json.loads(json.dumps(fund_performance(fund_fixtures._single_flow_config(contributed, distributed, days))))
                self.assertEqual(result["modelVersion"], "fund-performance-1.0.1")
                irr = result["gross"]["irr"]
                self.assertEqual(irr, result["net"]["irr"])
                self.assertEqual(irr["status"], "unique")
                self.assertIsInstance(irr["annualRate"], str)
                with localcontext() as context:
                    context.prec = 90
                    rate = Decimal(irr["annualRate"])
                    lower, upper = Decimal(irr["lowerAnnualRate"]), Decimal(irr["upperAnnualRate"])
                    residual = Decimal(distributed) / (1 + rate) ** (Decimal(days) / 365) - contributed
                    closed = (Decimal(distributed) / contributed) ** (Decimal(365) / days) - 1
                    self.assertTrue(lower <= rate <= upper)
                    self.assertLessEqual(abs(rate - closed), Decimal(irr["rateAbsoluteTolerance"]))
                    self.assertLessEqual(abs(residual), Decimal(irr["npvAbsoluteToleranceMinor"]))
                    self.assertLessEqual(abs(residual - Decimal(irr["npvResidualMinor"])), Decimal("1e-8"))

    def test_non_rate_fields_and_unavailable_irr_cases_are_preserved(self):
        for case in fund_fixtures.CASES:
            with self.subTest(case=case["id"]):
                old = legacy_fund(case["input"])
                new = fund_performance(case["input"])
                self.assertEqual(new.pop("modelVersion"), "fund-performance-1.0.1")
                old.pop("modelVersion")
                for name in ("gross", "net"):
                    before = old[name].pop("irr")
                    after = new[name].pop("irr")
                    if before["status"] != "unique":
                        self.assertEqual(after, before)
                self.assertEqual(new, old)

    def test_pinned_solver_and_every_declaration_dependency_still_match(self):
        digest = sha256(Path(dated_returns.__file__).read_bytes()).hexdigest()
        self.assertEqual(digest, "ed4222f26d63663e59233d06acee2043d3f18e55de2c1f6f855a6830db85e661")
        checked = set()
        for path in (STUDIES.parent.parent / "declarations").glob("*.json"):
            declaration = json.loads(path.read_bytes())
            if not isinstance(declaration, dict) or declaration.get("declaration") != "model-version-declaration":
                continue
            for pin in declaration["producer"].get("dependencies", []):
                if pin["path"].endswith("/gefi_quant/dated_returns.py"):
                    self.assertEqual(pin["sha256"], digest, path.name)
                    checked.add(path.stem)
        self.assertGreaterEqual(len(checked), 18)
        self.assertIn("project-finance-1.0.0", checked)


class RealisedBreach(unittest.TestCase):
    def test_200_exact_leveraged_paths_stop_at_first_nonpositive_equity(self):
        counts = {"solvent": 0, "breached": 0}
        dates = ["2026-01-13", "2026-01-14"]
        for weight in (1, 2):
            for loss_pct in range(100):
                value = F(-loss_pct, 100)
                equity = 1 + 2 * weight * value
                report = _evaluate_until_breach([F(weight)] * 2, [[value] * 2] * 2, risk_fixtures.ZERO, dates)
                if equity > 0:
                    counts["solvent"] += 1
                    self.assertEqual(fr(report["cumulativeReturn"]), equity ** 2 - 1)
                    self.assertEqual(fr(report["maxDrawdown"]), 1 - equity ** 2)
                else:
                    counts["breached"] += 1
                    self.assertEqual((report["status"], report["periods"]), ("capital_exhausted", 1))
                    self.assertEqual(fr(report["cumulativeReturn"]), equity - 1)
                    self.assertEqual(report["capitalExhaustion"]["date"], dates[0])
                    self.assertEqual(fr(report["capitalExhaustion"]["equityFractionOfInitialCapital"]), equity)
                    self.assertEqual(fr(report["capitalExhaustion"]["shortfallFractionOfInitialCapital"]), -equity)
                    self.assertIsNone(report["realisedVolatility"])
        self.assertEqual(counts, {"solvent": 75, "breached": 125})

    def test_m33_leveraged_shortfall_and_exact_zero_followed_by_gain(self):
        request = config(maxLeverage="4", targetVolatility="0.5656854249")
        request["allocation"]["market"]["covariance"] = [["0.04", "0"], ["0", "0.04"]]
        dates = ("2026-01-31", "2026-02-28")
        request["realisedReturns"] = returns(rows=(("-0.6", "-0.6"), ("-0.6", "-0.6")), dates=dates)
        result = risk_parity_realised(request)
        report = result["proposal"]
        self.assertEqual(result["computationStatus"], "capital_exhausted")
        self.assertEqual(report["periods"], 1)
        self.assertAlmostEqual(float(fr(report["capitalExhaustion"]["equityFractionOfInitialCapital"])), -1.4, places=8)
        self.assertEqual(report["capitalExhaustion"]["date"], dates[0])
        exact_zero = _evaluate_until_breach([F(2), F(2)], [[F(-1, 4)] * 2, [F(1, 2)] * 2], risk_fixtures.ZERO, dates)
        self.assertEqual([fr(value) for value in exact_zero["portfolioReturns"]], [-1])
        self.assertEqual(fr(exact_zero["capitalExhaustion"]["equityFractionOfInitialCapital"]), 0)
        # A -100% return in both assets exhausts both unlevered baselines.
        request["realisedReturns"] = returns(rows=(("-1", "-1"), ("0.5", "0.5")), dates=dates)
        baselines = risk_parity_realised(request)["baselines"]
        for report in (baselines["equalWeight"], baselines["constrainedMinimumVariance"]["evaluation"]):
            self.assertEqual((report["status"], report["periods"]), ("capital_exhausted", 1))

    def test_allocation_date_cutoff_and_retained_solvent_results(self):
        for first_day in range(2, 13):
            fixture = risk_fixtures.EvaluationDateCharacterisation().m28(first_day)
            with self.subTest(first_day=first_day), self.assertRaises(NumericalError) as error:
                risk_parity_realised(fixture)
            self.assertEqual(error.exception.code, "EVALUATION_NOT_AFTER_ALLOCATION")
        fixture = risk_fixtures.EvaluationDateCharacterisation().m28(13)
        old, new = legacy_risk(fixture), risk_parity_realised(fixture)
        self.assertEqual(new["proposal"], old["proposal"])
        self.assertEqual(new["baselines"], old["baselines"])
        self.assertEqual(len(replay("risk-parity-realised-2026-12-04")), 6)
