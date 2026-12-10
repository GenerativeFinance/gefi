"""The GF-M14 (#127) quote recovery fixture is an exact projection of retained attempt-1 cases."""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gfm14_quote_recovery_fixture as recovery  # noqa: E402

WEB = Path(__file__).resolve().parents[2] / "apps" / "web" / "src" / "lib" / "m8"


class QuoteRecoveryFixtureTest(unittest.TestCase):
    def test_committed_fixtures_are_the_projection_of_the_retained_result(self):
        selection, replies = recovery.build_fixture()
        self.assertEqual(json.loads((WEB / recovery.SELECTION_FILE).read_text()), selection)
        self.assertEqual(json.loads((WEB / recovery.REPLIES_FILE).read_text()), replies)

    def test_start_is_the_expired_direct_quote_and_replies_keep_the_same_payment(self):
        selection, replies = recovery.build_fixture()
        start = selection["selection"]
        self.assertEqual(start["result"], "no_feasible_route")
        self.assertEqual(start["rejectedRoutes"][0]["hops"][0]["expiresAt"], start["decisionAt"])
        kinds = {reply["id"]: (reply["kind"], reply.get("result") or reply["code"]) for reply in replies["replies"]}
        self.assertEqual(kinds, {
            "fresh-quote": ("decision", "route_recommended"),
            "fallback-route": ("decision", "route_recommended"),
            "refused-direction": ("refused", "QUOTE_CURRENCY_MISMATCH"),
            "refused-tier-table": ("refused", "INPUT_FIELDS"),
        })
        for reply in replies["replies"]:
            if reply["kind"] == "decision":
                self.assertEqual(reply["paymentInitiation"], "not_supported_recommendation_only")
                self.assertEqual(reply["executionStatus"], "not_requested")
                self.assertTrue(all(hop["expiresAt"] > reply["decisionAt"] for hop in reply["recommendedRoute"]["hops"]))
        self.assertEqual([r["id"] for r in selection["replies"]], [r["id"] for r in replies["replies"]])

    def test_changed_retained_bytes_are_refused(self):
        for name in ("result.json", "receipt.json"):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as directory:
                attempt = Path(directory) / "attempt-1"
                shutil.copytree(recovery.ATTEMPT, attempt)
                path = attempt / name
                path.write_bytes(path.read_bytes() + b" ")
                with self.assertRaisesRegex(recovery.RetainedEvidenceMismatch, "pinned digest"):
                    recovery.build_fixture(attempt)

    def test_a_reply_for_another_payment_is_refused(self):
        original = recovery._decision

        def other_payment(case_id, row):
            decision = original(case_id, row)
            if case_id == "stale-expired-fx":
                decision["amountMinor"] = "20000"
            return decision

        with mock.patch.object(recovery, "_decision", other_payment):
            with self.assertRaisesRegex(recovery.RetainedEvidenceMismatch, "same synthetic payment"):
                recovery.build_fixture()

    def test_a_decision_that_could_initiate_payment_is_refused(self):
        original = recovery.load_retained

        def executable(attempt=recovery.ATTEMPT):
            result, receipt = original(attempt)
            for row in result["rows"]:
                if row["caseId"] == "quote-valid-one-second":
                    row["observed"]["paymentInitiation"] = "initiated"
            return result, receipt

        with mock.patch.object(recovery, "load_retained", executable):
            with self.assertRaisesRegex(recovery.RetainedEvidenceMismatch, "recommendation only"):
                recovery.build_fixture()


if __name__ == "__main__":
    unittest.main()
