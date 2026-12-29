"""The frozen hand study of payment-router-1.0.0, and two rules that hold for any network (#127)."""
import copy
import json
import random
import unittest
from fractions import Fraction
from pathlib import Path

from gefi_quant.payment_router import recommend_route
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/payment-router-hand-2026-12-28-inputs.json").read_text())


def network(rng):
    """A made-up network of five places and one currency."""
    data = copy.deepcopy(SPEC["cases"][0]["input"])
    data["payment"].update(destinationCurrency="USD", referenceRate="1")
    data["search"] = {"maxHops": 4, "maxPaths": 500}
    data["hops"] = []
    for k in range(14):
        start, end = rng.sample(["US", "DE", "UK", "SG", "BR"], 2)
        data["hops"].append({**copy.deepcopy(SPEC["cases"][0]["input"]["hops"][0]), "hopId": f"h{k:02d}", "fromNode": start, "toNode": end, "toCurrency": "USD", "fxQuote": None,
                             "fixedFeeMinor": str(rng.randint(0, 900)), "settlementMinutes": rng.randint(0, 200), "available": rng.random() > .2})
    return data


class PaymentRouterHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 16)

    def test_no_possible_route_is_cheaper_or_faster_than_the_first_one(self):
        rng, seen = random.Random(127), 0
        for _ in range(60):
            data = network(rng)
            for objective, value in (("min_cost", lambda r: Fraction(int(r["totalCostDestinationMinor"]["numerator"]), int(r["totalCostDestinationMinor"]["denominator"]))), ("earliest_arrival", lambda r: r["arrivalTime"])):
                result = recommend_route({**data, "objective": objective})
                self.assertTrue(result["search"]["searchExhaustive"])
                if result["recommendedRoute"]:
                    self.assertEqual(value(result["recommendedRoute"]), min(map(value, result["feasibleRoutes"])))
                    seen += 1
        self.assertGreater(seen, 60)

    def test_the_order_of_the_steps_changes_nothing(self):
        rng = random.Random(7)
        for _ in range(20):
            data = network(rng)
            other = {**data, "hops": data["hops"][::-1]}
            self.assertEqual(*({k: v for k, v in recommend_route(x).items() if k != "configurationSha256"} for x in (data, other)))


if __name__ == "__main__":
    unittest.main()
