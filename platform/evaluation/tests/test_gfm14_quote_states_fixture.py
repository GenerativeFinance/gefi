"""#127: the workspace quote-state fixture is an exact projection of retained evidence."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

import gfm14_quote_states_fixture as fixture

COMMITTED = Path(__file__).resolve().parents[2] / "apps/web/src/lib/m8/payment-quote-states-fixture.json"


class QuoteStatesFixtureTest(unittest.TestCase):
    def test_committed_fixture_matches_retained_result(self):
        self.assertEqual(json.loads(COMMITTED.read_text()), fixture.build_fixture())

    def test_states_cover_expired_unavailable_and_truncated(self):
        states = {s["id"]: s for s in fixture.build_fixture()["states"]}
        self.assertEqual(states["expired-fallback"]["result"], "route_recommended")
        self.assertEqual(states["expired-fallback"]["rejectedRoutes"][0]["rejections"][0]["reason"], "expired_quote")
        self.assertEqual(states["expired-at-request"]["result"], "no_feasible_route")
        self.assertIsNone(states["expired-at-request"]["recommendedRoute"])
        self.assertEqual(
            {r["reason"] for route in states["all-unavailable"]["rejectedRoutes"] for r in route["rejections"]},
            {"declared_outage"},
        )
        truncated = states["search-truncated"]
        self.assertEqual(truncated["result"], "undetermined_search_truncated")
        self.assertFalse(truncated["search"]["searchExhaustive"])
        for state in states.values():
            self.assertEqual(state["paymentInitiation"], "not_supported_recommendation_only")

    def test_source_pins_qualifying_commit(self):
        source = fixture.build_fixture()["source"]
        self.assertEqual(source["revision"], "b95e13346ea72ddfff326a00c03911298be273d8")
        self.assertEqual(source["modelVersion"], "payment-quote-decision-1.0.0")

    def _copy(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        for name in ("result.json", "receipt.json"):
            shutil.copy(fixture.ATTEMPT / name, tmp / name)
        return tmp

    def test_refuses_changed_result_bytes(self):
        attempt = self._copy()
        data = json.loads((attempt / "result.json").read_text())
        data["rows"][7]["observed"]["result"] = "no_feasible_route"
        (attempt / "result.json").write_text(json.dumps(data, indent=2))
        with self.assertRaisesRegex(fixture.RetainedEvidenceMismatch, "result bytes"):
            fixture.build_fixture(attempt)

    def test_refuses_changed_receipt(self):
        attempt = self._copy()
        (attempt / "receipt.json").write_bytes((attempt / "receipt.json").read_bytes() + b"\n")
        with self.assertRaisesRegex(fixture.RetainedEvidenceMismatch, "receipt bytes"):
            fixture.build_fixture(attempt)


if __name__ == "__main__":
    unittest.main()
