"""Exercise the preferred-round reserve binding with retained GF-M37 inputs."""

from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
sys.path.insert(0, str(ENGINE))

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.follow_on_portfolio import portfolio_follow_on  # noqa: E402
from gefi_quant.follow_on_preferred import preferred_follow_on, record_reserve_decision  # noqa: E402
from gefi_quant.follow_on_reserve_binding import (  # noqa: E402
    portfolio_follow_on_bound, preferred_follow_on_bound, record_bound_reserve_decision,
)

STUDY = ENGINE / "tests/reference_studies/follow-on-preferred-2026-12-04-inputs.json"


def analysis_input(reserve):
    cfg = json.loads(STUDY.read_text())["cases"][0]["input"]
    cfg["fund"]["reservesMinor"] = reserve
    return cfg


def decision(digest, option, reserves="100", commitments=()):
    return {
        "currency": "USD", "minorDigits": 2, "requestedAssurance": "none",
        "analysisDigest": digest,
        "decision": {"optionId": option, "decidedBy": "fixture-team", "decidedAt": "2026-01-05",
                     "rationale": "Record the team's decision."},
        "ledger": {"fundId": "fixture-fund", "reservesMinor": reserves, "commitments": list(commitments)},
    }


class FollowOnReserveBindingTests(unittest.TestCase):
    def test_same_opening_reserve_keeps_exact_economics_and_binds_record(self):
        cfg = analysis_input("100")
        legacy = preferred_follow_on(cfg)
        analyzed = preferred_follow_on_bound(cfg)
        digest = analyzed["decisionDigest"]
        self.assertEqual(digest["reservesMinor"], "100")
        self.assertEqual(digest["legacyDecisionDigest"], legacy["decisionDigest"])
        self.assertEqual(analyzed["options"], legacy["options"])
        self.assertEqual(analyzed["rankings"], legacy["rankings"])
        request = decision(digest, "half")
        before = deepcopy(request)
        recorded = record_bound_reserve_decision(request)
        self.assertEqual(request, before)
        self.assertEqual(recorded["modelVersion"], "follow-on-preferred-1.1.0")
        self.assertEqual(recorded["entry"]["status"], "recorded_team_decision")
        self.assertEqual(recorded["entry"]["amountMinor"], "50")
        self.assertEqual(recorded["entry"]["analysisDigestSha256"], digest["digestSha256"])
        self.assertEqual(recorded["entry"], recorded["ledger"]["commitments"][0])
        self.assertEqual(recorded["ledger"]["remainingReservesMinor"], "50")

    def test_stale_opening_reserve_cannot_be_replaced_by_a_larger_ledger(self):
        cfg = analysis_input("60")
        legacy = preferred_follow_on(cfg)
        self.assertIn("exceeds_reserves", legacy["options"][2]["reasons"])
        old_decision = record_reserve_decision(decision(legacy["decisionDigest"], "full"))
        self.assertEqual(old_decision["status"], "recorded_team_decision")

        digest = preferred_follow_on_bound(cfg)["decisionDigest"]
        for different_reserve in ("59", "100"):
            with self.subTest(reserves=different_reserve), self.assertRaisesRegex(
                NumericalError, "ANALYSIS_RESERVE_MISMATCH"
            ):
                record_bound_reserve_decision(decision(digest, "full", different_reserve))
        fresh = preferred_follow_on_bound(analysis_input("100"))["decisionDigest"]
        self.assertNotEqual(digest["digestSha256"], fresh["digestSha256"])
        self.assertEqual(record_bound_reserve_decision(decision(fresh, "full"))["status"],
                         "recorded_team_decision")

    def test_tampering_is_rejected_and_legacy_commitments_stay_attributable(self):
        analyzed = preferred_follow_on_bound(analysis_input("100"))
        digest = analyzed["decisionDigest"]
        with self.assertRaisesRegex(NumericalError, "DIGEST_INTEGRITY"):
            record_bound_reserve_decision(decision({**digest, "reservesMinor": "99"}, "half", "99"))
        legacy = record_reserve_decision(decision(digest["legacyDecisionDigest"], "half"))
        history = legacy["ledger"]["commitments"]
        rejected = record_bound_reserve_decision(decision(digest, "full", commitments=history))
        self.assertEqual(rejected["status"], "rejected_insufficient_reserves")
        self.assertEqual(rejected["ledger"]["commitments"][0], history[0])
        self.assertEqual(rejected["entry"]["analysisDigestSha256"], digest["digestSha256"])
        self.assertEqual(rejected["ledger"]["remainingReservesMinor"], "50")

    def test_proof_requests_remain_blocked(self):
        cfg = {**analysis_input("100"), "requestedAssurance": "proof_required"}
        request = {**decision({}, "half"), "requestedAssurance": "proof_required"}
        for result in (preferred_follow_on_bound(cfg), record_bound_reserve_decision(request)):
            self.assertEqual(result["modelVersion"], "follow-on-preferred-1.1.0")
            self.assertEqual(result["code"], "UNSUPPORTED_CAPABILITY")

    def test_portfolio_options_supply_bound_decision_digests(self):
        fixture = STUDY.with_name("follow-on-portfolio-2026-12-04-inputs.json")
        cfg = json.loads(fixture.read_text())["cases"][0]["input"]
        legacy = portfolio_follow_on(cfg)
        result = portfolio_follow_on_bound(cfg)
        self.assertEqual(result["modelVersion"], "follow-on-portfolio-1.1.0")
        self.assertEqual(result["allocations"], legacy["allocations"])
        self.assertEqual(result["rankings"], legacy["rankings"])
        for company, original in zip(result["companies"], legacy["companies"], strict=True):
            digest = company["decisionDigest"]
            self.assertEqual(digest["legacyDecisionDigest"], original["decisionDigest"])
            self.assertEqual(digest["reservesMinor"], "200")
            self.assertEqual(company["analysisModelVersion"], "follow-on-preferred-1.1.0")

        company = next(row for row in result["companies"] if row["companyId"] == "B")
        digest = company["decisionDigest"]
        with self.assertRaisesRegex(NumericalError, "ANALYSIS_RESERVE_MISMATCH"):
            record_bound_reserve_decision(decision(digest, "half", reserves="300"))
        recorded = record_bound_reserve_decision(decision(digest, "half", reserves="200"))
        self.assertEqual(recorded["entry"]["amountMinor"], "100")
        self.assertEqual(recorded["ledger"]["remainingReservesMinor"], "100")
