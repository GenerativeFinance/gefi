import copy
from decimal import Decimal as D
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.commodity_price_impact_eval import evaluate_flow_and_price
from test_commodity_flows import evaluation


def price_row(day, predicted, target, origin="80", corridor="gulf-asia"):
    return dict(corridorId=corridor, originAt=f"2024-03-{day:02d}T00:00:00Z",
                predictedAt=None if predicted is None else f"2024-03-{day:02d}T00:00:00Z",
                targetAt=f"2024-03-{day + 7:02d}T00:00:00Z", targetPublishedAt=f"2024-03-{day + 7:02d}T12:00:00Z",
                originPrice=origin, targetPrice=target, predictedChange=predicted)


def config(rows=None, flow_mae="15", flow_coverage="0.5", ratio="0.9", price_coverage="1"):
    flow = evaluation()  # hand case: holdout volume MAE 10 over two of three cells
    flow["registration"].update(informationCutoff="2024-02-01T00:00:00Z",
                                thresholds=dict(volumeMaeMax=flow_mae, coverageShareMin=flow_coverage))
    registration = dict(flow["registration"], id="m05-price", baselineId="no-change",
                        thresholds=dict(maeRatioToNoChangeMax=ratio, coverageShareMin=price_coverage))
    # Actual changes +2 and -4; predictions +1 and -1 give MAE 2 against a no-change MAE of 3.
    return dict(flow=flow, price=dict(registration=registration, targetVersion="front-month-v1", horizonDays=7, currency="USD",
                                      unit="barrels", rows=rows or [price_row(4, "1", "82"), price_row(12, "-1", "76")]))


class CommodityPriceImpactTests(unittest.TestCase):
    def test_hand_price_errors_and_units(self):
        r = evaluate_flow_and_price(config())
        p = r["price"]
        self.assertEqual((p["unit"], p["status"]), ("USD_per_barrels", "met"))
        self.assertEqual([D(p["overall"]["error"][k]) for k in ("bias", "mae", "mse")], [1, 2, 5])
        self.assertEqual((D(p["overall"]["noChangeMae"]), p["overall"]["maeRatioToNoChange"]), (3, "0.666666666667"))
        self.assertEqual((r["allComponentsMet"], r["componentsNotMet"], r["combinedScore"]), (True, [], None))

    def test_good_flow_does_not_mask_weak_price_or_the_reverse(self):
        weak = config([price_row(4, "-5", "82"), price_row(12, "5", "76")])
        r = evaluate_flow_and_price(weak)
        self.assertEqual((r["flow"]["status"], r["price"]["status"]), ("met", "not_met"))
        self.assertEqual((r["allComponentsMet"], r["componentsNotMet"]), (False, ["price"]))
        r = evaluate_flow_and_price(config(flow_mae="9"))
        self.assertEqual((r["allComponentsMet"], r["componentsNotMet"]), (False, ["flow"]))

    def test_missing_predictions_lower_coverage_instead_of_disappearing(self):
        rows = [price_row(4, "2", "82"), price_row(12, None, "76")]
        r = evaluate_flow_and_price(config(rows))
        self.assertEqual((r["price"]["status"], r["price"]["overall"]["coverageShare"]), ("coverage_below_threshold", "0.500000000000"))
        self.assertEqual(evaluate_flow_and_price(config(flow_coverage="0.7"))["flow"]["status"], "coverage_below_threshold")

    def test_unmoved_prices_have_no_ratio_and_negative_prices_are_valid(self):
        self.assertEqual(evaluate_flow_and_price(config([price_row(4, "1", "80")]))["price"]["status"], "not_measurable")
        r = evaluate_flow_and_price(config([price_row(4, "-55", "-37", origin="18")]))
        self.assertEqual((D(r["price"]["overall"]["error"]["mae"]), r["price"]["status"]), (0, "met"))

    def test_time_order_horizon_and_registration_refusals(self):
        def changed(**values):
            return config([dict(price_row(4, "1", "82"), **values)])

        cutoff = config()
        cutoff["price"]["registration"]["informationCutoff"] = "2024-03-04T00:00:00Z"
        names = config()
        names["price"]["registration"]["thresholds"] = {"anything": "1"}
        late = config()
        late["price"]["registration"]["registeredAt"] = "2024-04-01T00:00:00Z"
        for c, code in ((changed(predictedAt="2024-03-04T00:00:01Z"), "PREDICTION_AFTER_ORIGIN"),
                        (changed(targetAt="2024-03-12T00:00:00Z"), "PRICE_HORIZON"),
                        (changed(targetPublishedAt="2024-03-10T00:00:00Z"), "PRICE_PUBLISHED_EARLY"),
                        (changed(predictedAt=None), "PREDICTION_FIELDS"),
                        (config([price_row(4, "1", "82")] * 2), "DUPLICATE_PRICE_ROW"),
                        (cutoff, "ORIGIN_BEFORE_CUTOFF"), (names, "THRESHOLD_NAMES"), (late, "THRESHOLD_AFTER_OUTCOME")):
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                evaluate_flow_and_price(c)
            self.assertEqual(raised.exception.code, code)

    def test_inputs_are_not_mutated(self):
        c = config()
        original = copy.deepcopy(c)
        evaluate_flow_and_price(c)
        self.assertEqual(c, original)


if __name__ == "__main__":
    unittest.main()
