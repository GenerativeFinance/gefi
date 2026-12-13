"""Frozen GF-M04 source and zero-coupon conformance; no empirical scoring."""

import csv
from datetime import date, datetime, timezone
from decimal import Decimal, localcontext
from fractions import Fraction
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(EVALUATION), str(EVALUATION.parent / "services/quant-engine")]

from gefi_quant.yield_curve import curve_snapshot, discount, rate_from_discount
from gfm04_ecb_curve_inputs import build_curve_inputs

PROTOCOL = EVALUATION / "protocols/gfm04-publication-qualification-v1.json"
ARCHIVE_RECEIPT = EVALUATION / "results/point-in-time-source-qualification/ecb-yc-2015-2025.json"


def synthetic_csv(population):
    stream = StringIO(newline="")
    fields = "KEY TIME_PERIOD OBS_VALUE UNIT UNIT_MULT ACTION VALID_FROM VALID_TO".split()
    writer = csv.DictWriter(stream, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    for group in population["curveRows"]:
        for months, rate in zip(population["tenorMonths"], group["rates"], strict=True):
            if rate is not None:
                writer.writerow({
                    "KEY": f"YC.B.U2.EUR.4F.G_N_A.SV_C_YM.SR_{months // 12}Y",
                    "TIME_PERIOD": group["date"], "OBS_VALUE": rate, "UNIT": "PCPA",
                    "UNIT_MULT": "0", "ACTION": "Replace", "VALID_FROM": group["from"],
                    "VALID_TO": group.get("to", ""),
                })
    return stream.getvalue().encode()


class PublicationQualificationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol = json.loads(PROTOCOL.read_text(encoding="utf-8"))
        cls.population = cls.protocol["population"]
        cls.reference = cls.protocol["reference"]
        cls.raw = synthetic_csv(cls.population)
        cls.result = build_curve_inputs(
            cls.raw, cls.population["firstMonth"], cls.population["lastMonth"],
        )

    def test_three_months_obey_the_frozen_publication_cutoffs(self):
        self.assertEqual(self.result["source"]["sourceSha256"], sha256(self.raw).hexdigest())
        self.assertEqual(self.result["adapterVersion"], self.protocol["bridgeVersion"])
        self.assertEqual(self.result["unavailableMonths"], self.reference["unavailable"])
        self.assertEqual(self.result["forecastExecution"], "not_run")
        self.assertEqual(self.result["datasetAdmission"], "not_executed")
        curves, provenance = self.result["curves"], self.result["provenance"]
        for curve, source, expected in zip(curves, provenance, self.reference["selected"], strict=True):
            with self.subTest(period=expected["period"]):
                self.assertEqual(curve["period"], expected["period"])
                self.assertEqual((curve["unit"], curve["compounding"]), ("percent", "continuous"))
                self.assertEqual(curve["asOf"], expected["cutoff"])
                self.assertEqual(source["curveId"], curve["curveId"])
                self.assertEqual(source["decisionCutoff"], expected["cutoff"])
                self.assertEqual(source["completeCurveVisibleAt"], expected["availableAt"])
                self.assertEqual([p["tenorMonths"] for p in curve["points"]], self.population["tenorMonths"])
                self.assertEqual([p["rate"] for p in curve["points"]], expected["rates"])
                for row, expected_rate in zip(source["vintages"], expected["rates"], strict=True):
                    self.assertEqual(row["observationDate"], expected["date"])
                    self.assertEqual(row["rateToken"], expected_rate)
                    self.assertLessEqual(row["validFrom"], expected["cutoff"])
                    if row["validTo"] is not None:
                        self.assertLess(expected["cutoff"], row["validTo"])

    def test_selected_curve_repricings_and_forward_boundary(self):
        limit = Decimal(self.protocol["thresholds"]["curveDiscountAbsoluteErrorMaximum"])
        for curve, expected in zip(self.result["curves"], self.reference["selected"], strict=True):
            snapshot = curve_snapshot({
                "curve": curve, "horizonMonths": 12, "lambdaPerMonth": "0.0609",
                "requestedAssurance": "none",
            })
            self.assertEqual(snapshot["modelVersion"], self.protocol["producerVersion"])
            self.assertEqual(snapshot["experimentStatus"], "not_run")
            forwards = snapshot["forwardImplied"]
            self.assertEqual(forwards["label"], "forward_implied_comparison_not_a_forecast")
            self.assertIsNotNone(forwards["ratesPercent"]["240"])
            self.assertIsNone(forwards["ratesPercent"]["360"])
            for months, token, point in zip(
                self.population["tenorMonths"], expected["rates"], snapshot["points"], strict=True,
            ):
                with self.subTest(period=expected["period"], tenor=months), localcontext() as ctx:
                    ctx.prec = 80
                    actual = Decimal(point["discountFactor"])
                    rate = Decimal(token)
                    self.assertEqual(point["tenorMonths"], months)
                    self.assertEqual(Decimal(point["ratePercent"]), rate)
                    expected_discount = (-rate * months / 1200).exp()
                    self.assertLessEqual(abs(actual - expected_discount), limit)
                    self.assertEqual((actual > 1) - (actual < 1), (rate < 0) - (rate > 0))

    def test_one_year_zero_coupon_price_discount_identities(self):
        limit = Fraction(self.protocol["thresholds"]["discountYieldDiscountAbsoluteErrorMaximum"])
        for case in self.population["oneYearPrices"]:
            with self.subTest(price=case["price"]):
                face, price, expected = (Fraction(case[field]) for field in ("face", "price", "discount"))
                self.assertEqual(price / face, expected)
                self.assertEqual(face * expected, price)
                implied_yield = Fraction(rate_from_discount(expected, 12, "continuous"))
                self.assertEqual((implied_yield > 0) - (implied_yield < 0), case["yieldSign"])
                recovered = Fraction(discount(implied_yield, 12, "continuous"))
                self.assertLessEqual(abs(recovered - expected), limit)

    def test_retained_public_archive_receipt_contains_only_availability(self):
        receipt = json.loads(ARCHIVE_RECEIPT.read_text(encoding="utf-8"))
        self.assertEqual(receipt["scope"], "availability_metadata_only")
        self.assertEqual(len(receipt["series"]), 6)
        self.assertEqual(receipt["monthsWithCompleteCutoffCurve"], 132)
        expected_periods = [f"{year}-{month:02}" for year in range(2015, 2026) for month in range(1, 13)]
        self.assertEqual([row["month"] for row in receipt["months"]], expected_periods)
        for row in receipt["months"]:
            with self.subTest(period=row["month"]):
                self.assertEqual(set(row), {"month", "cutoff", "observationDate", "completeCurveVisibleAt"})
                observed = date.fromisoformat(row["observationDate"])
                visible = datetime.fromisoformat(row["completeCurveVisibleAt"])
                cutoff = datetime.fromisoformat(row["cutoff"])
                self.assertEqual(observed.isoformat()[:7], row["month"])
                self.assertLessEqual(observed, visible.date())
                self.assertLessEqual(visible, cutoff)
                next_year, next_month = divmod(observed.year * 12 + observed.month, 12)
                self.assertEqual(cutoff, datetime(next_year, next_month + 1, 6, tzinfo=timezone.utc))
