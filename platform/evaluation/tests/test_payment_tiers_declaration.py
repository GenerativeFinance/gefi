"""GF-M14 payment-router-fee-tiers-1.0.0 declaration held to its producer (#127)."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.payment_router_tiers import recommend_route

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"


def read(name):
    return json.loads((QUANT / "declarations" / name).read_text())


def pins(value):
    """Every {path, sha256} object anywhere in the producer and evidence blocks."""
    if isinstance(value, dict):
        if {"path", "sha256"} <= set(value):
            yield value
        value = list(value.values())
    if isinstance(value, list):
        for item in value:
            yield from pins(item)


class PaymentTiersDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.declaration, cls.example = read("payment-router-fee-tiers-1.0.0.json"), read("payment-router-fee-tiers-1.0.0-example.json")
        cls.inputs, cls.outputs = (Draft202012Validator(cls.declaration[key], format_checker=FormatChecker())
                                   for key in ("inputSchema", "outputSchema"))

    def test_every_pin_and_the_import_closure_are_current(self):
        producer = self.declaration["producer"]
        for pin in pins([producer, self.declaration["evidence"]]):
            with self.subTest(path=pin["path"]):
                self.assertEqual(sha256((PLATFORM / pin["path"]).read_bytes()).hexdigest(), pin["sha256"])
        relative = producer["path"].removeprefix("services/quant-engine/")
        report = subprocess.run([sys.executable, str(PLATFORM / "ci/import_closure.py"), str(QUANT), relative],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual({d["path"] for d in producer["dependencies"]},
                         {f"services/quant-engine/{p}" for p in json.loads(report)[relative]})

    def test_the_example_replays_and_conforms(self):
        self.inputs.validate(self.example["input"])
        self.outputs.validate(self.example["output"])
        self.assertEqual(recommend_route(deepcopy(self.example["input"])), self.example["output"])

    def test_forged_outputs_fail_the_schema(self):
        for change in (lambda o: o.update(modelVersion="payment-router-1.0.0"),
                       lambda o: o.update(paymentInitiation="initiated"),
                       lambda o: o["recommendedRoute"]["hops"][0].pop("feeTier"),
                       lambda o: o["rules"].update(fee="flat")):
            forged = deepcopy(self.example["output"])
            change(forged)
            self.assertFalse(self.outputs.is_valid(forged))

    def test_the_input_schema_refuses_every_time_the_producer_cannot_represent(self):
        def times(request, **quote):
            case = deepcopy(self.example["input"])
            case["payment"].update(requestTime=request, deadline=None)
            for hop in case["hops"]:
                if hop["fxQuote"]:
                    hop["fxQuote"].update(quote)
            return case

        late = times("9999-12-31T23:59:59Z")
        self.assertFalse(self.inputs.is_valid(late))
        with self.assertRaises(OverflowError):  # the merged producer's limit, which the declaration states
            recommend_route(late)
        self.assertFalse(self.inputs.is_valid(times("9999-01-01T00:00:00Z")))
        self.assertFalse(self.inputs.is_valid(times("0999-12-31T00:00:00Z")))
        self.assertFalse(self.inputs.is_valid(times("2026-03-02T09:00:00Z", quotedAt="0999-12-31T00:00:00Z")))
        for request in ("9998-12-31T23:59:59Z", "9989-01-01T00:00:00Z", "1000-01-01T00:00:00Z"):
            with self.subTest(request=request):
                case = times(request)
                self.inputs.validate(case)
                self.outputs.validate(recommend_route(case))
        # The longest route a request can take: 6 hops of 43200 minutes are 180 days, 9998-12-31 to 9999-06-29.
        case = times("9998-12-31T23:59:59Z")
        case["search"]["maxHops"] = 6
        hop = {**case["hops"][0], "fxQuote": None, "settlementMinutes": 43200, "toCurrency": case["hops"][0]["fromCurrency"]}
        case["payment"].update(sourceNode="N0", destinationNode="N6", destinationCurrency=hop["toCurrency"], referenceRate="1")
        case["hops"] = [{**hop, "hopId": f"L{i}", "fromNode": f"N{i}", "toNode": f"N{i + 1}"} for i in range(6)]
        self.inputs.validate(case)
        output = recommend_route(case)
        self.outputs.validate(output)
        self.assertEqual(output["rejectedRoutes"][0]["arrivalTime"], "9999-06-29T23:59:59Z")

    def test_a_converted_amount_beyond_64_bits_is_returned_exactly_and_conforms(self):
        case = deepcopy(self.example["input"])
        hop = next(h for h in case["hops"] if h["hopId"] == "H1")
        hop["maxAmountMinor"] = None
        hop["feeSchedule"]["tiers"] = [{"lowerMinor": "1", "upperMinor": None, "fixedFeeMinor": "0", "percentageFee": "0"}]
        hop["fxQuote"]["rate"] = "150"  # USD (2 digits) to JPY (0 digits): 1.5 JPY per cent
        case["hops"], case["payment"]["amountMinor"] = [hop], "9223372036854775807"
        self.inputs.validate(case)
        output = recommend_route(case)
        self.outputs.validate(output)
        self.assertEqual(output["recommendedRoute"]["landedAmountMinor"], "13835058055282163710")
        self.assertIn("13835058055282163710", self.declaration["refusals"]["notRefused"])
        # A fee of the largest fixed amount plus half the payment: 9223372036854775807 + 4611686018427387904.
        hop["feeSchedule"]["tiers"][0].update(fixedFeeMinor="9223372036854775807", percentageFee="0.5")
        output = recommend_route(case)
        self.outputs.validate(output)
        self.assertEqual(output["rejectedRoutes"][0]["hops"][0]["feeMinor"], "13835058055282163711")

    def test_a_missing_schedule_rejects_the_hop_and_no_fee_is_assumed(self):
        legs = [leg for route in self.example["output"]["rejectedRoutes"] for leg in route["hops"] if leg["hopId"] == "H4"]
        self.assertTrue(legs)
        for leg in legs:
            self.assertIn("no_fee_schedule", leg["rejectionReasons"])
            self.assertIsNone(leg["feeMinor"])


if __name__ == "__main__":
    unittest.main()
