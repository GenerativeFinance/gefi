"""GF-M75 limits met exactly, each step of the weights and input limits, worked out by hand."""
from fractions import Fraction as F
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.strategy_construction import construct_strategy
from test_strategy_construction import config, fr


def codes(result):
    return [e["code"] for e in result["stages"]["constraints"]["explanations"]]


class StrategyConstructionLimitTests(unittest.TestCase):
    def build(self, **constraints):
        c = config()
        for key, value in constraints.items():
            c["constraints"][key] = {**c["constraints"][key], **value} if isinstance(value, dict) else value
        return construct_strategy(c)

    def refused(self, code, mutate):
        c = config()
        mutate(c)
        with self.assertRaises(NumericalError) as raised:
            construct_strategy(c)
        self.assertEqual(raised.exception.code, code)

    def test_limits_that_just_fit(self):
        # A must be 0.5 and B -0.5, so the size is exactly 1 and the net exactly 0.
        r = self.build(lower={"A": "0.5"}, upper={"B": "-0.5"}, minNet="0", maxNet="0")
        self.assertEqual((r["stages"]["constraints"]["status"], codes(r)), ("feasible", []))

    def test_net_above_the_band(self):
        # B is raised from -0.4 to its lower limit of -0.1, so the net is 0.5 - 0.1.
        r = self.build(lower={"B": "-0.1"})
        self.assertEqual((codes(r), fr(r["stages"]["constraints"]["residuals"]["net"])), (["net_exposure_outside_band"], F(2, 5)))
        r = self.build(lower={"A": "0.4", "B": "-0.1"})
        self.assertEqual(codes(r), ["bounds_force_net_outside_band", "net_exposure_outside_band"])

    def test_asset_without_a_valid_signal_gets_nothing(self):
        r = self.build(lower={"D": "-0.1"})
        d = r["stages"]["constraints"]["assets"][3]
        self.assertEqual((d["assetId"], d["fixedAtZeroByExclusion"], fr(d["constrainedWeight"])), ("D", True, 0))

    def test_room_left(self):
        # The weights are 0.5 and -0.4, with a size limit of 1 and a net band of 0.2 either way.
        r = self.build()["stages"]["constraints"]["residuals"]
        self.assertEqual([fr(r[k]) for k in ("grossSlack", "netLowerSlack", "netUpperSlack")], [F(1, 10), F(3, 10), F(1, 10)])

    def test_each_step_of_the_weight(self):
        # A: 0.6, cut to 0.5, then scaled by 2/3 to a third.
        a = self.build(maxGross="0.6")["positionChanges"][0]
        self.assertEqual((fr(a["rawWeight"]), fr(a["clipDelta"]), fr(a["grossScaleDelta"])), (F(3, 5), F(-1, 10), F(-1, 6)))

    def test_rounding_can_leave_the_net_band(self):
        # Before rounding the net is 0.1. Whole lots give 0.48 - 0.399 = 0.081.
        r = self.build(minNet="0.09")
        self.assertEqual((r["computationStatus"], r["stages"]["sizing"]["roundingBreaches"]),
                         ("computed_provisional_rounding_breach", ["netExposure"]))

    def test_target_size_and_trades(self):
        c = config()
        c["targetGross"] = "0.5"
        rows = construct_strategy(c)["stages"]["riskScaling"]["assets"]
        self.assertEqual([fr(x["rawWeight"]) for x in rows[:2]], [F(3, 10), F(-1, 5)])
        trades = {x["assetId"]: x["tradeShares"] for x in construct_strategy(config())["stages"]["costs"]["assets"]}
        self.assertEqual(trades, {"A": 100, "B": -57, "C": 0, "D": -25})

    def test_risk_weight(self):
        c = config()
        c["objective"]["riskAversion"] = "2"
        # Twice (0.48 x 0.2) squared plus (0.399 x 0.1) squared.
        self.assertEqual(fr(construct_strategy(c)["objective"]["riskTerm"]), F("0.02161602"))

    def test_signal_age_and_horizon(self):
        c = config()
        c["signalPolicy"]["maxSignalAgeDays"] = 11
        c["signals"][2]["horizonDays"] = 30
        status = [x["status"] for x in construct_strategy(c)["stages"]["signalValidation"]["assets"]]
        self.assertEqual(status, ["valid", "valid", "incompatible_horizon", "valid"])

    def test_input_limits(self):
        position = config()["portfolio"]["positions"][0]
        many = [{**position, "assetId": f"a{i}"} for i in range(501)]
        self.refused("INPUT_FIELDS", lambda c: c["portfolio"].update(positions=many))
        self.refused("UNKNOWN_ASSET", lambda c: c["portfolio"].update(positions=many[:500]))
        self.refused("INPUT_FIELDS", lambda c: c.update(signals=c["signals"][:1] * 501))
        self.refused("DUPLICATE_SIGNAL", lambda c: c.update(signals=c["signals"][:1] * 500))
        self.refused("DUPLICATE_ASSET", lambda c: c["portfolio"]["positions"].append(dict(position)))
        self.refused("INVALID_CURRENCY", lambda c: c["portfolio"].update(currency="usd"))
        self.refused("GROSS_DOMAIN", lambda c: c.update(targetGross="0"))
        self.refused("GROSS_DOMAIN", lambda c: c["constraints"].update(maxGross="0"))
        for name, key in (("costModel", "proportionalRate"), ("costModel", "impactCoefficient"),
                          ("objective", "alphaScale"), ("objective", "riskAversion")):
            self.refused("NEGATIVE_DOMAIN", lambda c: c[name].update({key: "-0.1"}))


if __name__ == "__main__":
    unittest.main()
