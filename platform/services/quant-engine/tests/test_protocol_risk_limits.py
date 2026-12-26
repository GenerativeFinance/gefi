"""Boundaries and refusals of the DeFi protocol risk model (#1236).

The example inputs are in `defi_protocol_risk_cases.py`. Expected tiers follow
from the policy limits there, as explained in the comments.
"""

import unittest

from defi_protocol_risk_cases import A1, A2, H1, H2, H3, H4, assessment, config
from gefi_quant.cash import NumericalError
from gefi_quant.defi_protocol_risk import defi_protocol_risk


class ProtocolRiskLimits(unittest.TestCase):
    def tier(self, dimension, c):
        return defi_protocol_risk(c)["dimensions"][dimension]["tier"]

    def refused(self, code, c):
        with self.assertRaises(NumericalError) as caught:
            defi_protocol_risk(c)
        self.assertEqual(caught.exception.code, code)

    def test_unknown_or_repeated_items(self):
        for change, code in (
            (lambda c: c["contracts"].append(c["contracts"][0]), "DUPLICATE_CONTRACT"),
            (lambda c: c["assessments"][0].update(kind="blog"), "ASSESSMENT_KIND"),
            (lambda c: c["governance"].update(upgradeability="dao"), "GOVERNANCE_POLICY"),
            (lambda c: c["governance"].update(multisigThreshold=0), "GOVERNANCE_POLICY"),
            (lambda c: c["oracle"].update(design="pyth"), "ORACLE_POLICY"),
            (lambda c: c["incidents"][0].update(kind="rumour"), "INCIDENT_POLICY"),
            (lambda c: c["dependencies"].append(c["dependencies"][0]), "DEPENDENCY_CONTEXT"),
            (lambda c: c["dependencies"][0].update(exposureMinor="-1"), "NEGATIVE_DOMAIN"),
            (lambda c: c["stress"].update(tvlMinor="0"), "TVL_DOMAIN"),
            (lambda c: c["stress"]["positions"][0].update(debtMinor="-1"), "NEGATIVE_DOMAIN"),
            (lambda c: c["stress"]["scenarios"].append(c["stress"]["scenarios"][0]), "DUPLICATE_ID"),
        ):
            c = config()
            change(c)
            with self.subTest(code):
                self.refused(code, c)

    def test_upgrade_history(self):
        c = config()
        c["upgrades"][0]["executedOn"] = c["asOfDate"]
        defi_protocol_risk(c)
        # The first upgrade ends at H2, so the next one cannot start from H4.
        c = config()
        c["upgrades"].insert(
            0, {**c["upgrades"][0], "toCodeHash": H4, "executedOn": "2026-05-01"}
        )
        c["upgrades"][1]["fromCodeHash"] = H1
        self.refused("UPGRADE_HISTORY_MISMATCH", c)

    def test_assessments(self):
        def review(completed, **findings):
            c = config()  # as of 2026-12-01, an assessment lasts 365 days
            scope = [(A1, H2), (A2, H3)]
            c["assessments"] = [assessment("A", "external_audit", completed, scope, **findings)]
            return self.tier("smart_contract", c)

        self.assertEqual(review("2025-12-01"), "low")
        self.assertEqual(review("2025-11-30"), "elevated")
        self.assertEqual(review("2026-12-02"), "unresolved")
        self.assertEqual(review("2026-10-01", medium=1), "elevated")
        self.assertEqual(review("2026-10-01", high=1), "high")
        self.assertEqual(review("2026-10-01", critical=1), "critical")

    def test_governance(self):
        def rule(**changes):
            c = config()  # at least 3 signatures and a delay of 86,400 seconds
            c["governance"].update(changes)
            return self.tier("governance", c)

        self.assertEqual(rule(timelockSeconds=86400), "low")
        self.assertEqual(rule(timelockSeconds=86399), "elevated")
        self.assertEqual(rule(multisigSigners=6), "elevated")  # 3 of 6 is only half
        self.assertEqual(rule(upgradeability="multisig"), "elevated")
        self.assertEqual(rule(upgradeability="single_key"), "high")
        self.assertEqual(rule(upgradeability="immutable"), "low")

    def test_oracle(self):
        def source(**changes):
            c = config()  # an average of 1,800 seconds, or 3 sources
            c["oracle"].update(changes)
            return self.tier("oracle", c)

        self.assertEqual(source(twapSeconds=1800), "elevated")
        self.assertEqual(source(twapSeconds=1799), "high")
        feed = {"design": "decentralized_feed", "independentSources": 3}
        self.assertEqual(source(**feed), "low")
        self.assertEqual(source(**feed, stalenessGuard=False), "elevated")
        self.assertEqual(source(design="centralized_signer"), "high")

    def test_incidents(self):
        def incident(**changes):
            c = config()
            c["incidents"] = [{**c["incidents"][0], **changes}]
            return self.tier("incidents", c)

        self.assertEqual(incident(date="2025-12-01"), "high")  # 365 days ago
        self.assertEqual(incident(date="2025-11-30"), "low")
        self.assertEqual(incident(date="2026-12-02"), "low")
        self.assertEqual(incident(kind="governance_attack"), "high")
        self.assertEqual(incident(lossMinor="0", recoveredMinor="0"), "elevated")

    def test_dependencies(self):
        def equal(n):
            c = config()  # concentration is high from 0.25
            c["dependencies"] = [
                {"dependencyId": f"d{i}", "kind": "protocol", "exposureMinor": "1"}
                for i in range(n)
            ]
            return self.tier("dependencies", c)

        # n equal exposures have a concentration of 1 / n.
        self.assertEqual([equal(n) for n in (4, 5, 8, 9)], ["high", "elevated", "elevated", "low"])

    def test_stress(self):
        def stress(tvl, *shocks):
            c = config()
            c["stress"]["tvlMinor"] = tvl
            c["stress"]["scenarios"] = [
                {"scenarioId": f"s{s}", "priceShockPpm": s} for s in shocks
            ]
            return defi_protocol_risk(c)["dimensions"]["economic"]

        # A 20% drop leaves 10,000 unpaid. Bad debt is high from 0.5% and critical
        # from 5%.
        self.assertEqual(stress("200000", 200000)["tier"], "critical")
        self.assertEqual(stress("200001", 200000)["tier"], "high")
        self.assertEqual(stress("2000000", 200000)["tier"], "high")
        self.assertEqual(stress("2000001", 200000)["tier"], "elevated")
        # The worst scenario counts, wherever it is in the list.
        self.assertEqual(stress("200000", 200000, 0)["tier"], "critical")
        # At 6.25% down, P1 is worth 187,500 and 80% of that is its debt of 150,000.
        # P2 is worth 93,750, and 85% of that is below its debt of 90,000.
        row = stress("10000000", 62500)["scenarios"][0]
        self.assertEqual(row["liquidatablePositions"], ["P2"])


if __name__ == "__main__":
    unittest.main()
