from copy import deepcopy
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.project_funding_gap import project_funding_gap

FIXTURE = json.loads((Path(__file__).parent / "fixtures/project-funding-gap.json").read_text())


class ProjectFundingGapTest(unittest.TestCase):
    def test_the_committed_output_is_reproduced_exactly(self):
        # The TypeScript funding workflow reads this file, so both sides use one calculation.
        expected = json.loads((Path(__file__).parent / "fixtures/project-funding-gap.expected.json").read_text())
        self.assertEqual(project_funding_gap(FIXTURE), expected)

    def test_same_closing_amount_conceals_the_earlier_reserve_breach(self):
        result = project_funding_gap(FIXTURE)
        base = result["base"]
        opening, payroll, later_receipt, reserve = map(Decimal, ("15000", "50000", "120000", "10000"))
        after_payroll = opening - payroll
        ending = after_payroll + later_receipt
        self.assertEqual(Decimal(base["closingMinor"]) / 100, ending)
        self.assertEqual(ending, Decimal("85000"))
        self.assertEqual(Decimal(base["minimum"]["balanceMinor"]) / 100, after_payroll)
        self.assertEqual(Decimal(base["minimumTimelyContributionMinor"]) / 100, reserve - after_payroll)
        self.assertEqual(base["firstReserveBreach"], {
            "date": "2027-02-01", "order": 2, "eventId": "payroll", "shortfallMinor": "4500000",
        })
        self.assertEqual(sum(int(row["netMinor"]) for row in result["monthlyOverlap"]), 7_000_000)
        self.assertEqual(int(base["closingMinor"]) - int(result["openingSpendableMinor"]), 7_000_000)

    def test_one_cent_short_and_late_funding_are_distinct(self):
        result = project_funding_gap(FIXTURE)
        outcomes = result["hypotheticalScenarios"]
        self.assertIsNone(outcomes["timely-credit"]["firstReserveBreach"])
        self.assertEqual(outcomes["timely-credit"]["minimum"]["balanceMinor"], "1000000")
        self.assertEqual(outcomes["cent-short-equity"]["minimumTimelyContributionMinor"], "1")
        self.assertEqual(outcomes["cent-short-equity"]["firstReserveBreach"]["eventId"], "payroll")
        late = outcomes["late-grant"]
        self.assertEqual(late["closingMinor"], outcomes["timely-credit"]["closingMinor"])
        self.assertEqual(late["firstReserveBreach"], result["base"]["firstReserveBreach"])
        self.assertEqual(late["minimumTimelyContributionMinor"], "4500000")

    def test_unawarded_restricted_and_conditional_receipts_do_not_fund_payroll(self):
        base = project_funding_gap(FIXTURE)["base"]
        by_id = {row["id"]: row for row in base["eventReconciliation"]}
        for excluded in ("unawarded-grant", "restricted-grant", "conditional-credit"):
            self.assertEqual(by_id[excluded]["cashDeltaMinor"], "0")
            self.assertGreater(int(by_id[excluded]["amountMinor"]), 0)

    def test_gross_overlap_mismatch_is_refused_even_when_net_is_equal(self):
        altered = deepcopy(FIXTURE)
        altered["monthlySlices"][0].update(receiptsMinor="12000001", paymentsMinor="5000001")
        with self.assertRaisesRegex(NumericalError, "MONTHLY_OVERLAP_MISMATCH"):
            project_funding_gap(altered)
        altered = deepcopy(FIXTURE)
        altered["monthlySlices"][-1]["endExclusive"] = "2027-06-01"
        with self.assertRaisesRegex(NumericalError, "MONTHLY_OVERLAP_COVERAGE"):
            project_funding_gap(altered)

    def test_rejects_mismatched_run_scope_cutoff_and_unbound_artifact(self):
        for field, value in [
            ("projectId", "other-project"), ("entityId", "other-entity"),
            ("scenarioId", "other-scenario"), ("currency", "EUR"), ("minorDigits", 3),
            ("cutoff", "2027-02-01"),
        ]:
            altered = deepcopy(FIXTURE)
            altered["monthlySource"][field] = value
            with self.subTest(field=field), self.assertRaisesRegex(NumericalError, "SOURCE_CONTEXT_MISMATCH"):
                project_funding_gap(altered)
        altered = deepcopy(FIXTURE)
        altered["monthlySource"]["artifactSha256"] = "fake"
        with self.assertRaisesRegex(NumericalError, "INVALID_SOURCE_DIGEST"):
            project_funding_gap(altered)
        for scope in ("datedSource", "monthlySource"):
            altered[scope].update(cutoff="2027-02-02", artifactSha256="a" * 64)
        with self.assertRaisesRegex(NumericalError, "LOOK_AHEAD_CUTOFF"):
            project_funding_gap(altered)

    def test_duplicate_events_and_unspecified_intra_day_priority_are_refused(self):
        altered = deepcopy(FIXTURE)
        altered["events"].append(altered["events"][0].copy())
        with self.assertRaisesRegex(NumericalError, "DUPLICATE_EVENT_ID"):
            project_funding_gap(altered)
        altered["events"][-1]["id"] = "other"
        with self.assertRaisesRegex(NumericalError, "AMBIGUOUS_INTRADAY_ORDER"):
            project_funding_gap(altered)

    def test_digest_reproduces_and_changes_when_a_run_artifact_changes(self):
        first = project_funding_gap(FIXTURE)
        digest = first.pop("calculationSha256")
        canonical = json.dumps(first, sort_keys=True, separators=(",", ":")).encode()
        self.assertEqual(digest, hashlib.sha256(canonical).hexdigest())
        altered = deepcopy(FIXTURE)
        altered["events"].reverse()
        self.assertEqual(project_funding_gap(altered)["calculationSha256"], digest)
        altered["datedSource"]["artifactSha256"] = "c" * 64
        self.assertNotEqual(project_funding_gap(altered)["calculationSha256"], digest)

    def test_rejects_overflow_and_models_a_breach_at_open(self):
        altered = deepcopy(FIXTURE)
        altered["openingSpendableMinor"] = "999999"
        self.assertEqual(project_funding_gap(altered)["base"]["firstReserveBreach"], {
            "date": "2027-02-01", "order": 0, "eventId": None, "shortfallMinor": "1",
        })
        altered["openingSpendableMinor"] = str(2**63 - 1)
        with self.assertRaisesRegex(NumericalError, "AMOUNT_RANGE"):
            project_funding_gap(altered)
