"""#1538: the Python selection rule against the hand-written decisions the TypeScript rule is also held to."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from dated_input_view import DatedInputError, dated_input_view

FILE = json.loads((Path(__file__).resolve().parents[2] / "packages/schemas/src/domain/dated-input-view-vectors.v1.json").read_text())


def summary(view):
    return {"selected": [x["revisionId"] for x in view["selected"]], "excluded": {x["deliveryId"]: x["reason"] for x in view["excluded"]},
            "missing": {f"{x['entityId']} {x['period']}": x["reason"] for x in view["missing"]}, "stale": [x["entityId"] for x in view["stale"]],
            "rowSha256": [x["rowSha256"] for x in view["selected"]], "viewSha256": view["viewSha256"]}


class DatedInputView(unittest.TestCase):
    def test_every_vector(self):
        self.assertEqual((len(FILE["vectors"]), len(FILE["refusals"])), (22, 17))
        for vector in FILE["vectors"]:
            with self.subTest(vector["id"]):
                view = dated_input_view(deepcopy(vector["request"]))
                self.assertEqual(summary(view), vector["expected"])
                self.assertEqual(len(view["selected"]) + len(view["excluded"]), len(vector["request"]["rows"]))
                self.assertEqual(dated_input_view({**vector["request"], "rows": vector["request"]["rows"][::-1]}), view)

    def test_every_refusal(self):
        for vector in FILE["refusals"]:
            with self.subTest(vector["id"]), self.assertRaises(DatedInputError) as caught:
                dated_input_view(vector["request"])
            self.assertEqual(caught.exception.code, vector["code"])

    def test_collections_require_json_arrays(self):
        for field in ("calendar.closed", "periods", "universe", "rows"):
            for invalid in ({}, "", None, 42, True, {"2026-03-31": True}):
                with self.subTest(field=field, invalid=invalid):
                    request = deepcopy(FILE["vectors"][0]["request"])
                    if field == "calendar.closed":
                        request["calendar"]["closed"] = invalid
                    else:
                        request[field] = invalid
                    with self.assertRaises(DatedInputError) as caught:
                        dated_input_view(request)
                    self.assertEqual((caught.exception.code, caught.exception.field), ("INVALID_ARRAY", field))

    def test_empty_arrays_are_distinct_from_malformed_collections(self):
        request = deepcopy(FILE["vectors"][0]["request"])
        request["calendar"]["closed"] = []
        request.update(rows=[], universe=[])
        self.assertEqual(dated_input_view(request)["selected"], [])
        with self.assertRaises(DatedInputError) as caught:
            dated_input_view({**request, "periods": []})
        self.assertEqual((caught.exception.code, caught.exception.field), ("DUPLICATE_OR_EMPTY", "periods"))

    def test_rows_that_arrive_later_never_change_an_earlier_view(self):
        for vector in FILE["vectors"]:
            view = dated_input_view(vector["request"])
            hidden = {x["deliveryId"] for x in view["excluded"] if x["reason"] in ("published_after_cutoff", "retrieved_after_cutoff")}
            trimmed = {**vector["request"], "rows": [r for r in vector["request"]["rows"] if r["deliveryId"] not in hidden]}
            self.assertEqual(dated_input_view(trimmed)["selected"], view["selected"], vector["id"])

    def test_target_vintage_reverses_a_ranking_without_changing_the_first_score(self):
        # Two synthetic entities: b leads on first release; a correction published later puts a ahead.
        base = next(v for v in FILE["vectors"] if v["id"] == "one-known-row")["request"]
        row = base["rows"][0]
        rows = [{**row, "deliveryId": "a1", "entityId": "a", "revisionId": "a-r1", "value": "10"},
                {**row, "deliveryId": "b1", "entityId": "b", "revisionId": "b-r1", "value": "11"}]
        revision = {**rows[0], "deliveryId": "a2", "revisionId": "a-r2", "correctionOf": "a-r1", "value": "12",
                    "publishedAt": "2026-04-02T09:00:00+02:00", "retrievedAt": "2026-04-02T07:10:00Z"}
        universe = [{**base["universe"][0], "entityId": e} for e in "ab"]

        def ranked(cutoff, tape):
            view = dated_input_view({**base, "purpose": "target", "cutoff": cutoff, "universe": universe, "rows": tape})
            return [x["revisionId"] for x in sorted(view["selected"], key=lambda x: -int(x["value"]))], view["viewSha256"]

        first = ranked("2026-03-31T00:00:00Z", rows)
        self.assertEqual(first[0], ["b-r1", "a-r1"])
        after = ranked("2026-04-03T00:00:00Z", rows + [revision])
        self.assertEqual(after[0], ["a-r2", "b-r1"])
        self.assertNotEqual(first[1], after[1])
        self.assertEqual(ranked("2026-03-31T00:00:00Z", rows + [revision])[0], first[0])  # still reproducible after the revision


if __name__ == "__main__":
    unittest.main()
