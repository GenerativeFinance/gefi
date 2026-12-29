import copy
from decimal import Decimal as D
import math
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.yield_curve_error_split import split_curve_errors


def vintage(as_of, rates, construction="zero-v1", compounding="annual", period="2024-02", unit="percent"):
    return dict(curveId="ust-zero", geography="US", asOf=as_of + "T21:00:00Z", period=period, constructionVersion=construction,
                compounding=compounding, unit=unit, regime="calm",
                points=[dict(tenorMonths=t, rate=r) for t, r in zip((12, 60), rates)])


def config(*vintages, cutoff="2024-06-30"):
    return dict(evaluationCutoff=cutoff + "T00:00:00Z", curveId="ust-zero", geography="US", compounding="annual", unit="percent",
                forecasts=[dict(id="f1", madeAt="2024-01-31T21:00:00Z", targetPeriod="2024-02",
                                points=[dict(tenorMonths=12, rate="4.10"), dict(tenorMonths=60, rate="5.00")])],
                vintages=list(vintages), requestedAssurance="none")


FIRST = vintage("2024-02-29", ["4.00", "5.10"])
REVISED = vintage("2024-03-15", ["4.03", "5.10"])
REBUILT = vintage("2024-04-15", ["4.01", "5.20"], construction="zero-v2")


def tenor(result, months=12):
    return next(t for t in result["forecasts"][0]["tenors"] if t["tenorMonths"] == months)


def bps(row):
    return [D(row[k]) for k in ("totalErrorBp", "forecastErrorBp", "quoteRevisionBp", "constructionChangeBp")]


class YieldCurveErrorSplitTests(unittest.TestCase):
    def test_hand_split_into_forecast_quote_and_construction_parts(self):
        r = split_curve_errors(config(REBUILT, FIRST, REVISED))  # input order does not matter
        self.assertEqual(bps(tenor(r)), [9, 10, -3, 2])        # 4.10 - 4.01 = (4.10-4.00) + (4.00-4.03) + (4.03-4.01)
        self.assertEqual(bps(tenor(r, 60)), [-20, -10, 0, -10])
        self.assertEqual(D(r["byTenor"]["12"]["rmseAgainstLatestBp"]), 9)
        self.assertEqual(D(r["byTenor"]["12"]["rmseAgainstFirstPublishedBp"]), 10)

    def test_cutoff_withholds_later_vintages(self):
        r = split_curve_errors(config(FIRST, REVISED, REBUILT, cutoff="2024-03-31"))
        self.assertEqual(r["vintagesAfterCutoffWithheld"], 1)
        self.assertEqual(bps(tenor(r)), [7, 10, -3, 0])
        r = split_curve_errors(config(FIRST, cutoff="2024-02-01"))
        self.assertEqual((r["forecasts"], r["pending"][0]["reason"]), ([], "no_target_curve_published_by_cutoff"))

    def test_compounding_change_with_identical_discount_factors_is_not_an_error(self):
        # 4% annual equals ln(1.04) continuous: the quote moves about 8 bp, the curve does not.
        continuous = [format(D(100) * (D(1) + D(x)).ln(), ".18f") for x in ("0.04", "0.051")]
        self.assertAlmostEqual(float(continuous[0]), 100 * math.log(1.04), places=12)
        r = split_curve_errors(config(FIRST, vintage("2024-03-15", continuous, compounding="continuous")))
        self.assertLess(abs(D(tenor(r)["constructionChangeBp"])), D("1e-11"))
        self.assertAlmostEqual(float(tenor(r)["totalErrorBp"]), 10, places=10)

    def test_basis_point_vintage_and_negative_yields(self):
        r = split_curve_errors(config(FIRST, vintage("2024-03-15", ["-25", "510"], unit="bp")))
        self.assertEqual(bps(tenor(r)), [435, 10, 425, 0])

    def test_missing_tenor_is_reported(self):
        c = config(FIRST)
        c["forecasts"][0]["points"].append(dict(tenorMonths=24, rate="4.5"))
        self.assertEqual(tenor(split_curve_errors(c), 24)["status"], "tenor_missing_from_a_vintage")

    def test_refusals_proof_and_immutability(self):
        late = config(FIRST)
        late["forecasts"][0]["madeAt"] = "2024-02-29T21:00:00Z"
        other = config(dict(FIRST, curveId="ois"))
        twice = config(FIRST)
        twice["forecasts"] *= 2
        for c, code in ((late, "FORECAST_AFTER_TARGET"), (other, "CURVE_SERIES_MISMATCH"), (twice, "DUPLICATE_FORECAST"),
                        (config(FIRST, FIRST), "AMBIGUOUS_VINTAGE_ORDER")):
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                split_curve_errors(c)
            self.assertEqual(raised.exception.code, code)
        c = config(FIRST, REVISED)
        original = copy.deepcopy(c)
        split_curve_errors(c)
        self.assertEqual(c, original)
        self.assertEqual(split_curve_errors({**c, "requestedAssurance": "proof_required"})["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
