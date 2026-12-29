"""#1538: the recorded dated-input cases shown on /workspace/datasets are a fresh replay of the unchanged rule."""
from hashlib import sha256
import json
import unittest

import dated_input_cases_view as recorded
from dated_input_cases_view import CASES, PLATFORM, PRODUCERS, STORED, VECTORS, build, encode, observe, pinned
from dated_input_view import canonical

FILE = json.loads((PLATFORM / VECTORS["path"]).read_text())
EXCLUSIONS = {"duplicate_delivery", "outside_universe", "period_not_requested", "published_after_cutoff", "retrieved_after_cutoff",
              "retracted", "retraction_notice", "superseded"}
MISSING = {"market_closed", "retracted", "available_after_cutoff", "not_delivered"}


def part(case, name):
    return json.loads(case[name]["json"])


class DatedInputCasesViewTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = build()
        cls.cases = {case["id"]: case for case in cls.report["cases"]}

    def test_the_stored_file_is_a_fresh_replay(self):
        self.assertEqual(STORED.read_text(), encode(self.report))

    def test_each_record_matches_its_digest(self):
        for case in self.report["cases"]:
            for name in ("request", "outcome"):
                self.assertEqual(case[name]["sha256"], sha256(case[name]["json"].encode()).hexdigest())

    def test_a_digest_that_is_not_the_running_code_is_refused(self):
        self.assertEqual([producer["path"] for producer in PRODUCERS], ["evaluation/dated_input_view.py"])
        for entry in (*PRODUCERS, VECTORS):
            self.assertEqual(pinned(entry), entry)
            self.assertEqual(sha256((PLATFORM / entry["path"]).read_bytes()).hexdigest(), entry["sha256"])
            with self.assertRaisesRegex(ValueError, "Update sourceRevision and sha256"):
                pinned({**entry, "sha256": "0" * 64})
        # The rule imports only the standard library, so one pinned file is the whole producer.
        source = (PLATFORM / PRODUCERS[0]["path"]).read_text()
        imports = {line.split()[1].split(".")[0] for line in source.splitlines() if line.startswith(("import ", "from "))}
        self.assertEqual(imports, {"__future__", "datetime", "hashlib", "json", "re", "zoneinfo"})

    def test_the_cases_are_the_committed_vectors_unchanged(self):
        self.assertEqual((self.report["vectors"]["vectorCount"], self.report["vectors"]["refusalCount"]), (22, 17))
        self.assertEqual([case["id"] for case in self.report["cases"]], [vector_id for _, vector_id, _ in CASES])
        self.assertEqual(len(self.cases), 10)
        vectors = {v["id"]: v for v in FILE["vectors"]}
        refusals = {v["id"]: v for v in FILE["refusals"]}
        for case in self.report["cases"]:
            source = (vectors if case["kind"] == "view" else refusals)[case["id"]]
            self.assertEqual(part(case, "request"), source["request"])

    def test_observed_digests_equal_the_committed_expectations(self):
        # The same expected values are held by packages/schemas/src/domain/dated-input-view.test.ts for the TypeScript rule.
        vectors = {v["id"]: v for v in FILE["vectors"]}
        for case in self.report["cases"]:
            if case["kind"] != "view":
                continue
            view = part(case, "outcome")["view"]
            expected = vectors[case["id"]]["expected"]
            self.assertEqual(view["viewSha256"], expected["viewSha256"])
            self.assertEqual([row["rowSha256"] for row in view["selected"]], expected["rowSha256"])
            self.assertEqual(case["expected"], {"viewSha256": expected["viewSha256"], "rowSha256": expected["rowSha256"]})
            body = {key: value for key, value in view.items() if key != "viewSha256"}
            self.assertEqual(sha256(canonical(body).encode()).hexdigest(), view["viewSha256"])

    def test_every_delivery_is_used_or_left_out_with_a_reason(self):
        for case in self.report["cases"]:
            if case["kind"] != "view":
                continue
            request, view = part(case, "request"), part(case, "outcome")["view"]
            used = {row["revisionId"] for row in view["selected"]}
            left_out = {row["deliveryId"]: row["reason"] for row in view["excluded"]}
            self.assertEqual(len(left_out), len(view["excluded"]))
            for row in request["rows"]:
                if row["deliveryId"] in left_out:
                    self.assertIn(left_out[row["deliveryId"]], EXCLUSIONS)
                else:
                    self.assertIn(row["revisionId"], used, case["id"])
            self.assertEqual(len(view["selected"]) + len(view["excluded"]), len(request["rows"]))
            for row in view["missing"]:
                self.assertIn(row["reason"], MISSING)

    def test_the_issue_cases_decide_as_written(self):
        def decided(case_id):
            view = part(self.cases[case_id], "outcome")["view"]
            return ([row["revisionId"] for row in view["selected"]], {row["deliveryId"]: row["reason"] for row in view["excluded"]},
                    {f"{row['entityId']} {row['period']}": row["reason"] for row in view["missing"]})

        self.assertEqual(decided("published-late-for-an-earlier-period"), ([], {"d1": "published_after_cutoff"}, {"acme 2026-03-27": "available_after_cutoff"}))
        self.assertEqual(decided("published-in-time-but-held-here-late"), ([], {"d1": "retrieved_after_cutoff"}, {"acme 2026-03-27": "available_after_cutoff"}))
        self.assertEqual(decided("corrected-record-delivered-twice"), (["r2"], {"d1": "superseded", "d3": "duplicate_delivery"}, {}))
        self.assertEqual(decided("retraction-arrives-before-its-target"), ([], {"d1": "retracted", "d2": "retraction_notice"}, {"acme 2026-03-27": "retracted"}))
        self.assertEqual(decided("spring-clock-change-orders-by-instant"), (["r2"], {"d1": "superseded"}, {}))
        self.assertEqual(decided("holiday-is-not-a-late-delivery"), (["r1"], {}, {"acme 2026-04-03": "market_closed"}))

    def test_the_original_view_stays_reproducible_beside_the_later_one(self):
        first, later = self.cases["correction-after-the-cutoff-keeps-the-original"], self.cases["later-view-of-the-same-tape-takes-the-correction"]
        self.assertEqual(part(first, "request")["rows"], part(later, "request")["rows"])
        self.assertLess(part(first, "request")["cutoff"], part(later, "request")["cutoff"])
        views = [part(case, "outcome")["view"] for case in (first, later)]
        self.assertEqual([[row["revisionId"] for row in view["selected"]] for view in views], [["r1"], ["r2"]])
        self.assertNotEqual(views[0]["viewSha256"], views[1]["viewSha256"])

    def test_refusals_keep_their_code_and_field(self):
        self.assertEqual(part(self.cases["skipped-local-hour"], "outcome"), {"status": "refused", "code": "OFFSET_ZONE_MISMATCH", "field": "publishedAt"})
        self.assertEqual(part(self.cases["same-revision-different-content"], "outcome"), {"status": "refused", "code": "REVISION_CONFLICT", "field": "revisionId"})

    def test_a_result_that_differs_from_the_expectation_stops_the_recording(self):
        vector = next(v for v in FILE["vectors"] if v["id"] == "one-known-row")
        changed = {**vector, "expected": {**vector["expected"], "viewSha256": "0" * 64}}
        with self.assertRaisesRegex(ValueError, "differs from the committed expectation"):
            observe("view", changed)
        with self.assertRaisesRegex(ValueError, "differs from the committed expectation"):
            observe("refusal", vector)
        refusal = next(v for v in FILE["refusals"] if v["id"] == "skipped-local-hour")
        with self.assertRaisesRegex(ValueError, "unexpected refusal"):
            observe("view", refusal)
        self.assertEqual(recorded.dated_input_view.__module__, "dated_input_view")


if __name__ == "__main__":
    unittest.main()
