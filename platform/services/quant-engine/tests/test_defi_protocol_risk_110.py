"""defi-protocol-risk-1.1.0: a known finding is not hidden by missing evidence (#1236)."""

import copy
import unittest

from defi_protocol_risk_cases import A1, A2, H1, H2, H3, assessment, config, upgraded
from gefi_quant.cash import NumericalError
from gefi_quant.defi_protocol_risk import defi_protocol_risk as version_100
from gefi_quant.defi_protocol_risk_110 import defi_protocol_risk


def quiet(*assessments):
    """Every dimension except the smart contracts is low."""
    c = config()
    c.update(assessments=list(assessments), incidents=[], dependencies=[])
    c["oracle"]["design"] = "none"
    c["stress"]["scenarios"] = [{"scenarioId": "flat", "priceShockPpm": 0}]
    return c


def audit(name, scope, completed="2026-10-01", **findings):
    return assessment(name, "external_audit", completed, scope, **findings)


class KnownFindingTests(unittest.TestCase):
    def overall(self, *assessments, run=defi_protocol_risk):
        result = run(quiet(*assessments))
        self.assertEqual(result["unresolvedDimensions"], ["smart_contract"])
        self.assertEqual(result["computationStatus"], "computed_partial_unresolved_evidence")
        return result["composite"]["tier"], result["composite"]["criticalFloorApplied"]

    def test_critical_finding_with_an_unassessed_contract(self):
        found = audit("A", [(A1, H2)], critical=1)
        self.assertEqual(self.overall(found, run=version_100), ("low", False))
        self.assertEqual(self.overall(found), ("critical", True))

    def test_other_findings_and_old_assessments(self):
        self.assertEqual(self.overall(audit("A", [(A1, H2)], high=1)), ("high", False))
        self.assertEqual(self.overall(audit("A", [(A1, H2)], medium=1)), ("elevated", False))
        old = audit("A", [(A1, H2)], completed="2025-01-01", critical=1)
        self.assertEqual(self.overall(old), ("critical", True))

    def test_nothing_known_adds_nothing(self):
        self.assertEqual(self.overall(), ("low", False))
        self.assertEqual(self.overall(audit("A", [(A1, H2)])), ("low", False))
        # Findings about code that was replaced, or from after the date, do not count.
        self.assertEqual(self.overall(audit("A", [(A1, H1)], critical=1)), ("low", False))
        later = audit("A", [(A1, H2)], completed="2026-12-02", critical=1)
        self.assertEqual(self.overall(later), ("low", False))

    def test_a_worse_dimension_still_decides(self):
        c = quiet(audit("A", [(A1, H2)], medium=1))
        c["oracle"]["design"] = "single_dex_spot"
        self.assertEqual(defi_protocol_risk(c)["composite"]["tier"], "critical")

    def test_a_finding_is_the_only_evidence(self):
        c = quiet(audit("A", [(A1, H2)], high=1))
        c.update(governance=None, oracle=None, incidents=None, dependencies=None, stress=None)
        composite = defi_protocol_risk(c)["composite"]
        self.assertEqual((composite["tier"], composite["score0To100"]), ("high", None))

    def test_everything_else_is_version_100(self):
        assessed = quiet(audit("A", [(A1, H2), (A2, H3)], critical=1))
        for c in (config(), upgraded(), assessed, quiet(audit("A", [(A1, H2)], critical=1))):
            before = copy.deepcopy(c)
            old, new = version_100(c), defi_protocol_risk(c)
            self.assertEqual(c, before)
            self.assertEqual(new.pop("modelVersion"), "defi-protocol-risk-1.1.0")
            old.pop("modelVersion")
            known = new["dimensions"]["smart_contract"].pop("knownFindingTier")
            for result in (old, new):
                result["composite"].pop("policy")
            if known:
                for result in (old, new):
                    result["composite"].pop("tier")
                    result["composite"].pop("criticalFloorApplied")
            self.assertEqual(new, old)
        c = config()
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(defi_protocol_risk(c), {**version_100(c), "modelVersion": "defi-protocol-risk-1.1.0"})
        c = config()
        c["contracts"][1]["codeHash"] = "x"
        with self.assertRaises(NumericalError):
            defi_protocol_risk(c)


if __name__ == "__main__":
    unittest.main()
