"""Synthetic interface conformance; no observational forecast or final scoring."""
import copy
from fractions import Fraction
import hashlib
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.commodity_flow_interface import VERSION, estimate_observed_flows
from gefi_quant.commodity_flows import estimate_flows, estimate_flows_v1_1


def config():
    path = Path(__file__).resolve().parents[1] / "declarations" / (VERSION + "-example.json")
    return json.loads(path.read_bytes())["input"]


class CommodityFlowInterface(unittest.TestCase):
    def test_exact_unit_conversion_interval_json_and_legacy_parity(self):
        c = config()
        result = estimate_observed_flows(c)
        self.assertEqual(json.loads(json.dumps(result, allow_nan=False)), result)
        cell = result["cells"][0]
        # 158.987294928 m3 /0.158987294928 m3 per barrel =1000 barrels.
        self.assertEqual((cell["week"], cell["observedQuantity"], cell["estimate"]),
                         ("2020-W53", "1000.000000000000", "1000.000000000000"))
        self.assertEqual((cell["interval"]["lower"], cell["interval"]["upper"]),
                         ("900.000000000000", "1100.000000000000"))
        self.assertEqual(result["voyages"][0]["quantity"], {"numerator": "1000", "denominator": "1"})
        self.assertEqual(result["voyages"][0]["relativeError"], {"numerator": "1", "denominator": "10"})
        self.assertEqual(result["counts"]["mergedDuplicates"], 1)
        legacy = estimate_flows_v1_1(c)
        restored = copy.deepcopy(result)
        restored["modelVersion"] = "commodity-flows-1.1.0"
        for voyage in restored["voyages"]:
            for key in ("quantity", "relativeError"):
                ratio = voyage[key]
                voyage[key] = Fraction(int(ratio["numerator"]), int(ratio["denominator"]))
        self.assertEqual(restored, legacy)

    def test_nonterminating_conversion_retains_exact_rational_not_float(self):
        c = config()
        c["observations"][1]["quantity"] = "1"
        ratio = estimate_observed_flows(c)["voyages"][0]["quantity"]
        self.assertEqual(int(ratio["numerator"]) * 158987294928,
                         int(ratio["denominator"]) * 10**12)
        self.assertIsInstance(ratio["numerator"], str)
        self.assertIsInstance(ratio["denominator"], str)

    def test_invalid_iso_weeks_and_duplicate_requests_fail_explicitly(self):
        for week in ("2021-W53", "2019-W53", "0000-W01", "2020-W00", "2020-W54", None):
            c = config()
            c["weeks"] = [week]
            with self.assertRaises(NumericalError) as error:
                estimate_observed_flows(c)
            self.assertEqual(error.exception.code, "INVALID_WEEK")
        c = config()
        c["weeks"] *= 2
        with self.assertRaises(NumericalError) as error:
            estimate_observed_flows(c)
        self.assertEqual(error.exception.code, "DUPLICATE_WEEK")
        # Legacy entry points preserve historical behavior and are not rewritten.
        self.assertEqual(len(estimate_flows_v1_1(c)["cells"]), 2)

    def test_coverage_week_validation_and_unavailable_are_distinct_from_zero(self):
        c = config()
        c["coverage"][0]["week"] = "2021-W53"
        with self.assertRaises(NumericalError) as error:
            estimate_observed_flows(c)
        self.assertEqual(error.exception.code, "INVALID_WEEK")
        c = config()
        c["coverage"] = []
        c["minCoverage"] = "0"
        cell = estimate_observed_flows(c)["cells"][0]
        self.assertEqual((cell["coverage"], cell["coverageFlag"], cell["estimate"], cell["interval"]),
                         (None, "coverage_unavailable", None, None))
        self.assertEqual(cell["observedQuantity"], "1000.000000000000")
        c["coverage"] = [{"corridorId": "lane", "week": "2020-W53", "fraction": "0"}]
        self.assertEqual(estimate_observed_flows(c)["cells"][0]["coverage"], "0.000000000000")

    def test_receipt_cutoff_and_provisional_arrival_preserve_observed_semantics(self):
        c = config()
        c["asOf"] = "2021-01-01T11:59:59Z"
        early = estimate_observed_flows(c)
        self.assertEqual(early["counts"]["notYetReceived"], 2)
        self.assertEqual(early["cells"][0]["observedQuantity"], "0.000000000000")
        c["asOf"] = "2021-01-01T12:00:00Z"
        self.assertEqual(estimate_observed_flows(c)["cells"][0]["observedQuantity"], "1000.000000000000")
        c["asOf"] = "2020-12-31T18:00:00Z"
        c["observations"][0]["receivedAt"] = "2020-12-31T12:00:00Z"
        result = estimate_observed_flows(c)
        self.assertEqual(result["counts"]["provisionalArrival"], 1)
        self.assertEqual(result["cells"][0]["observedQuantity"], "0.000000000000")
        self.assertEqual(estimate_flows(c)["cells"][0]["observedQuantity"], "500.000000000000")

    def test_negative_zero_units_missing_and_proof_refusal(self):
        for key, value, code in [("quantity", "-1", "DECIMAL_RANGE"),
                                 ("relativeError", "1.1", "DECIMAL_RANGE"),
                                 ("unit", "MWh", "CROSS_DIMENSION_CONVERSION_UNDECLARED")]:
            c = config()
            c["observations"][1][key] = value
            with self.assertRaises(NumericalError) as error:
                estimate_observed_flows(c)
            self.assertEqual(error.exception.code, code)
        c = config()
        c["observations"][1]["quantity"] = "0"
        self.assertEqual(estimate_observed_flows(c)["cells"][0]["estimate"], "0.000000000000")
        c.pop("weeks")
        with self.assertRaises(NumericalError) as error:
            estimate_observed_flows(c)
        self.assertEqual(error.exception.code, "INPUT_FIELDS")
        c = config()
        c["requestedAssurance"] = "proof_required"
        result = estimate_observed_flows(c)
        self.assertEqual((result["modelVersion"], result["computationStatus"], result["code"]),
                         (VERSION, "blocked", "UNSUPPORTED_CAPABILITY"))

    def test_immutability_and_full_input_configuration_identity(self):
        c = config()
        before = copy.deepcopy(c)
        result = estimate_observed_flows(c)
        self.assertEqual(c, before)
        canonical = json.dumps(c, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
        self.assertEqual(result["configurationSha256"], hashlib.sha256(canonical).hexdigest())
        self.assertEqual(result["experimentStatus"], "not_run")
        self.assertEqual(result["priceImpact"], {"status": "unavailable", "reason": "SEPARATE_VERSIONED_MODEL_REQUIRED"})


if __name__ == "__main__":
    unittest.main()
