import copy, json, unittest
from pathlib import Path
from fractions import Fraction
from gefi_quant.accretion_forecast import (
    accretion_dilution_forecast,
    accretion_dilution_sensitivity,
)
from gefi_quant.cash import NumericalError
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(
    Path(__file__).with_name("accretion-forecast-fixtures.json").read_text()
)["cases"]
GRIDS = json.loads(
    Path(__file__).with_name("accretion-sensitivity-fixtures.json").read_text()
)["cases"]


class AccretionForecastTests(unittest.TestCase):
    def test_hand_multi_period_eps_splits_and_zero_baseline(self):
        for c in CASES:
            before = copy.deepcopy(c["input"])
            r = accretion_dilution_forecast(c["input"])
            assert_subset(c["expected"], r, 0)
            self.assertEqual(before, c["input"])
            self.assertTrue(
                all(
                    p["breakEvenEpsResidual"] == {"numerator": "0", "denominator": "1"}
                    for p in r["periods"]
                )
            )

    def test_independent_grid_cells_and_funding_blocks(self):
        for c in GRIDS:
            assert_subset(c["expected"], accretion_dilution_sensitivity(c["input"]), 0)
        cells = accretion_dilution_sensitivity(GRIDS[0]["input"])["cells"]
        self.assertEqual(
            cells[0]["periods"][0]["proFormaEps"],
            {"numerator": "-8", "denominator": "115"},
        )
        # At original price/all-cash/plus10 synergy: income=10+4+12-13-1-10=2; shares100.
        self.assertEqual(
            cells[3]["periods"][0]["proFormaEps"],
            {"numerator": "1", "denominator": "50"},
        )
        # Double stock price halves new shares: all-stock150/20=7.5; NI stays-8.
        self.assertEqual(
            cells[4]["periods"][0]["proFormaEps"],
            {"numerator": "-16", "denominator": "215"},
        )
        blocked = accretion_dilution_sensitivity(GRIDS[1]["input"])["cells"]
        self.assertTrue(
            all(
                c["periods"] is None
                for c in blocked
                if c["computationStatus"] != "computed_provisional"
            )
        )

    def test_negative_baseline_and_posted_break_even(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["forecast"]["periods"][0].update(
            buyerFullPeriodNetIncomeMinor="-10", buyerPostCloseNetIncomeMinor="-10"
        )
        r = accretion_dilution_forecast(c)
        self.assertEqual(
            r["periods"][0]["relativeChangeStatus"], "undefined_negative_baseline"
        )
        self.assertIsNone(r["periods"][0]["relativeChange"])
        c = copy.deepcopy(CASES[0]["input"])
        c["forecast"]["periods"][0]["fullPeriodAfterTaxSynergyMinor"] = "21"
        r = accretion_dilution_forecast(c)
        self.assertEqual(
            r["periods"][0]["proFormaEps"], {"numerator": "11", "denominator": "105"}
        )

    def test_split_boundary_axis_and_resource_rejections(self):
        c = copy.deepcopy(CASES[0]["input"])
        c["splitEvents"] = [{"date": "2026-01-02", "numerator": 2, "denominator": 1}]
        with self.assertRaises(NumericalError):
            accretion_dilution_forecast(c)
        for axis, value in [
            ("priceMultipliersPpm", [0]),
            ("cashMixPpm", [True]),
            ("synergyChangesMinor", ["01"]),
            ("cashMixPpm", [1000000, 0]),
        ]:
            c = copy.deepcopy(GRIDS[0]["input"])
            c[axis] = value
            with self.assertRaises(NumericalError):
                accretion_dilution_sensitivity(c)
        c = copy.deepcopy(GRIDS[0]["input"])
        c["priceMultipliersPpm"] = [1, 2, 3, 4, 5, 6]
        with self.assertRaises(NumericalError):
            accretion_dilution_sensitivity(c)

    def test_large_cartesian_workload_rejected_before_grid_execution(self):
        c = copy.deepcopy(GRIDS[0]["input"])
        f = c["baseForecast"]
        a = f["transaction"]["allocation"]
        prototype = copy.deepcopy(a["assets"][0])
        a["assets"] = [{**prototype, "id": "technology" + str(i)} for i in range(10)]
        a["horizonMonths"] = 600
        a["stockFairValueMinor"] = "1600"
        f["stepup"]["allocation"] = copy.deepcopy(a)
        book = copy.deepcopy(f["stepup"]["bookAssets"][0])
        f["stepup"]["bookAssets"] = [
            {**book, "id": "technology" + str(i)} for i in range(10)
        ]
        f["stepup"]["bookEquityMinor"] = "580"
        f["transaction"]["target"].update(bookAssetsMinor="600", bookEquityMinor="580")
        for period in f["periods"]:
            period["targetBookAmortizationIncludedMinor"] = "200"
        c.update(
            priceMultipliersPpm=[500000, 750000, 1000000, 1250000, 1500000],
            cashMixPpm=[0, 250000, 500000, 750000, 1000000],
            synergyChangesMinor=["-2", "-1", "0", "1", "2"],
        )
        with self.assertRaisesRegex(NumericalError, "SENSITIVITY_RESOURCE_LIMIT"):
            accretion_dilution_sensitivity(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('accretion-forecast-2026-12-04')), 7)

    def test_versioned_sensitivity_reference_study_replays(self):
        self.assertEqual(len(replay('accretion-sensitivity-2026-12-04')), 6)
