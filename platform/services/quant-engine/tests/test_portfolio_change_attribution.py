import copy
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.portfolio_change_attribution import attribute_weight_change
from gefi_quant.portfolio_optimiser import portfolio_optimiser
from test_portfolio_optimiser import base, weights


def fr(value):
    return F(int(value["numerator"]), int(value["denominator"]))


def run(before, after):
    return attribute_weight_change({"before": before, "after": after, "requestedAssurance": "none"})


def effects(result, asset=0):
    return {k: fr(v) for k, v in result["assets"][asset]["contributions"].items()}


class PortfolioChangeAttributionTests(unittest.TestCase):
    def test_one_changed_input_receives_the_whole_change(self):
        # Diagonal minimum variance: w_a = q_b / (q_a + q_b), 9/13 before and 1/2 after.
        after = base()
        after["market"]["covariance"] = [["0.09", "0"], ["0", "0.09"]]
        r = run(base(), after)
        self.assertEqual(r["changedInputGroups"], ["covariance"])
        self.assertEqual(effects(r), {"covariance": F(1, 2) - F(9, 13)})

    def test_binding_cap_and_covariance_split_by_hand(self):
        # Mixes for w_a: neither 9/13, covariance only 1/2, cap only 2/5, both 2/5.
        after = base()
        after["market"]["covariance"] = [["0.09", "0"], ["0", "0.09"]]
        after["limits"]["upper"] = ["0.4", "1"]
        r = run(base(), after)
        n, v, c, b = F(9, 13), F(1, 2), F(2, 5), F(2, 5)
        self.assertEqual(effects(r), {"covariance": ((v - n) + (b - c)) / 2, "constraints": ((c - n) + (b - v)) / 2})
        self.assertEqual(r["bindingAdded"], ["upper:a"])
        alone = r["assets"][0]["changeIfOnlyThisInputMoved"]
        self.assertEqual((fr(alone["covariance"]), fr(alone["constraints"])), (v - n, c - n))

    def test_forecast_has_no_effect_under_minimum_variance(self):
        after = base()
        after["market"]["expectedReturns"] = ["0.3", "0.1"]
        r = run(base(), after)
        self.assertEqual(r["changedInputGroups"], ["forecast"])
        self.assertEqual(effects(r), {"forecast": 0})

    def test_all_groups_reconcile_for_every_asset_and_the_budget(self):
        before, after = base(), base()
        after["market"].update(expectedReturns=["0.14", "0.12"], covariance=[["0.05", "0.01"], ["0.01", "0.08"]])
        after.update(objective="mean_variance", riskAversion="3")
        after["limits"].update(currentWeights=["0.7", "0.3"], maxTurnover="0.05")
        r = run(before, after)
        self.assertEqual((len(r["changedInputGroups"]), r["portfoliosSolved"]), (4, 16))
        old, new = weights(portfolio_optimiser(before)), weights(portfolio_optimiser(after))
        for i in range(2):
            self.assertEqual(sum(effects(r, i).values()), new[i] - old[i])
        for group in r["changedInputGroups"]:
            self.assertEqual(sum(effects(r, i)[group] for i in range(2)), 0)
        back = run(after, before)  # reversing the change reverses every contribution
        self.assertEqual(effects(back), {k: -v for k, v in effects(r).items()})

    def test_infeasible_endpoint_is_unavailable_not_approximated(self):
        after = base()
        after["limits"]["upper"] = ["0.4", "0.4"]
        r = run(base(), after)
        self.assertEqual((r["computationStatus"], r["assets"]), ("unavailable", None))
        self.assertEqual(r["infeasibleInputs"], ["after"])

    def test_refusals_proof_and_immutability(self):
        other = base()
        other["market"]["assetIds"] = other["market"]["covarianceAssetIds"] = ["a", "c"]
        earlier = base()
        earlier["market"].update(asOfDate="2025-12-31")
        for before, after, code in ((base(), other, "INCOMPARABLE_INPUTS"), (base(), earlier, "CHANGE_ORDER"),
                                    (base(), {**base(), "requestedAssurance": "proof_required"}, "ASSURANCE_POLICY")):
            with self.subTest(code=code), self.assertRaises(NumericalError) as raised:
                run(before, after)
            self.assertEqual(raised.exception.code, code)
        c = {"before": base(), "after": base(), "requestedAssurance": "none"}
        original = copy.deepcopy(c)
        r = attribute_weight_change(c)
        self.assertEqual((c, r["changedInputGroups"], effects(r)), (original, [], {}))
        self.assertEqual(attribute_weight_change({**c, "requestedAssurance": "proof_required"})["code"], "UNSUPPORTED_CAPABILITY")


if __name__ == "__main__":
    unittest.main()
