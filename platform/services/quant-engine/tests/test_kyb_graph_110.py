"""kyb-graph-1.1.0 (#128): equal-score name merges to conflicting identifier clusters go to review.

In 1.0.0 (gefi_quant.kyb_graph, unchanged and still pinned by its declaration and the GF-M15 study), a
record that name-matches two records holding different identifiers in one registry, with the same score,
joins whichever comes first in record-id order; renaming a record flips the result. 1.1.0 routes both
candidates to review instead. Every input without such a tie resolves exactly as in 1.0.0.

Fictional names and identifiers only.
"""
import copy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from gefi_quant import kyb_graph as v100
from gefi_quant import kyb_graph_110 as v110

ENGINE = Path(__file__).resolve().parents[1]
EXAMPLE = json.loads((ENGINE / "declarations/kyb-graph-1.0.0-example.json").read_text())["input"]
PINNED_100 = json.loads((ENGINE / "declarations/kyb-graph-1.0.0.json").read_text())["producer"]["sha256"]
TIE_RULE = "tied_name_match_conflicting_identifiers"


def org(rid, name, registry=None, reg_id=None):
    return {"id": rid, "type": "organisation", "name": name, "jurisdiction": "XA", "registry": registry,
            "registryId": reg_id, "sourceId": "src-reg", "observedDate": "2026-01-10"}


def graph(records, subject):
    config = copy.deepcopy(EXAMPLE)  # its matchRules: merge 0.8, review 0.5, legal forms ltd/limited
    config.update(records=records, ownershipEdges=[], subject=subject)
    return config


def resolved(module, config):
    out = module.analyse_kyb_graph(copy.deepcopy(config))
    return (sorted((e["entityId"], tuple(e["memberRecordIds"])) for e in out["entities"]),
            sorted((c["recordA"], c["recordB"], c["decision"], c["rule"], c["mergeOutcome"]) for c in out["matchCandidates"]))


def same_apart_from_version(test, config):
    a = v100.analyse_kyb_graph(copy.deepcopy(config))
    b = v110.analyse_kyb_graph(copy.deepcopy(config))
    test.assertEqual((a["modelVersion"], b["modelVersion"]), ("kyb-graph-1.0.0", "kyb-graph-1.1.0"))
    strip = lambda r: {k: v for k, v in r.items() if k not in ("modelVersion", "rules")}
    test.assertEqual(strip(a), strip(b))
    test.assertEqual({k: v for k, v in a["rules"].items() if k != "pairDecision"},
                     {k: v for k, v in b["rules"].items() if k != "pairDecision"})
    return b


class KybGraph110Tests(unittest.TestCase):
    def test_historical_version_is_untouched(self):
        self.assertEqual(sha256((ENGINE / "gefi_quant/kyb_graph.py").read_bytes()).hexdigest(), PINNED_100)
        self.assertIn(TIE_RULE, v110.RULES["pairDecision"])

    def test_tie_goes_to_review_whatever_the_record_ids(self):
        # A registry-less record scores 1 against two records with ids 500 and 501 in one registry.
        for first in ("d-a", "d-z"):
            with self.subTest(first=first):
                config = graph([org(first, "Delta Trading Ltd", "reg-xa", "500"), org("d-b", "Delta Trading Ltd"),
                                org("d-c", "Delta Trading Ltd", "reg-xa", "501")], first)
                entities, candidates = resolved(v110, config)
                self.assertEqual(entities, sorted([(first, (first,)), ("d-b", ("d-b",)), ("d-c", ("d-c",))]))
                self.assertEqual(candidates, sorted([
                    tuple(sorted((first, "d-b"))) + ("review", TIE_RULE, "not_merged"),
                    ("d-b", "d-c", "review", TIE_RULE, "not_merged"),
                    tuple(sorted((first, "d-c"))) + ("refused", "registry_identifier_conflict", "not_merged")]))
                # 1.0.0 lets the smaller record id decide: d-b joins d-a, but joins d-c once d-a is renamed d-z.
                old, _ = resolved(v100, config)
                self.assertIn(("d-a", ("d-a", "d-b")) if first == "d-a" else ("d-b", ("d-b", "d-c")), old)

    def test_a_higher_score_still_decides_without_review(self):
        # r scores 1 against x and 4/5 against y (both >= 0.8); x and y conflict. The score decides in both versions.
        config = graph([org("r", "Alpha Beta Gamma Delta"), org("x", "Alpha Beta Gamma Delta", "reg-xa", "1"),
                        org("y", "Alpha Beta Gamma Delta Epsilon", "reg-xa", "2")], "r")
        out = same_apart_from_version(self, config)
        self.assertEqual(sorted(e["memberRecordIds"] for e in out["entities"]), [["r", "x"], ["y"]])
        self.assertNotIn(TIE_RULE, [c["rule"] for c in out["matchCandidates"]])

    def test_a_record_already_joined_by_identifier_is_not_demoted(self):
        # r and x share reg-xb id 9, so they are one entity before any name merge; the tie with y cannot split them.
        config = graph([org("r", "Delta Trading Ltd", "reg-xb", "9"), org("x", "Delta Trading Ltd", "reg-xb", "9"),
                        org("x2", "Delta Trading Ltd", "reg-xa", "500"), org("y", "Delta Trading Ltd", "reg-xa", "501")], "r")
        entities_old, _ = resolved(v100, config)
        entities_new, candidates = resolved(v110, config)
        self.assertIn(("r", ("r", "x")), [(e, m[:2]) for e, m in entities_new])
        self.assertTrue(all(c[2] in ("merge", "refused", "review") for c in candidates))
        # x2 and y are tied from r's cluster and conflict, so neither joins; 1.0.0 joins x2 by id order.
        self.assertEqual(entities_new, [("r", ("r", "x")), ("x2", ("x2",)), ("y", ("y",))])
        self.assertEqual(entities_old, [("r", ("r", "x", "x2")), ("y", ("y",))])

    def test_inputs_without_a_tie_match_the_historical_version(self):
        same_apart_from_version(self, EXAMPLE)
        distinct = graph([org("p", "North Star Holdings"), org("q", "South Gate Partners", "reg-xa", "7"),
                          org("s", "North Star Holdings Ltd", "reg-xa", "8")], "p")
        same_apart_from_version(self, distinct)

    def test_review_tie_keeps_every_record_source_and_candidate_score(self):
        # Routing a tie to review drops no evidence: every record stays in exactly one entity with its source
        # and identifiers, and 1.1.0 lists the same candidate pairs with the same scores as 1.0.0; only the
        # tied pairs change decision. A downstream reader that blocks on decision == "review" sees both.
        records = [org("d-a", "Delta Trading Ltd", "reg-xa", "500"), org("d-b", "Delta Trading Ltd"),
                   org("d-c", "Delta Trading Ltd", "reg-xa", "501")]
        config = graph(records, "d-a")
        old, new = v100.analyse_kyb_graph(copy.deepcopy(config)), v110.analyse_kyb_graph(copy.deepcopy(config))
        members = sorted(m for e in new["entities"] for m in e["memberRecordIds"])
        self.assertEqual(members, sorted(r["id"] for r in records))
        self.assertEqual({e["entityId"]: (e["sourceIds"], e["identifiers"]) for e in new["entities"]},
                         {"d-a": (["src-reg"], [{"registry": "reg-xa", "registryId": "500"}]),
                          "d-b": (["src-reg"], []),
                          "d-c": (["src-reg"], [{"registry": "reg-xa", "registryId": "501"}])})
        pairs = lambda out: {(c["recordA"], c["recordB"]): c["score"] for c in out["matchCandidates"]}
        self.assertEqual(pairs(old), pairs(new))
        self.assertEqual(sorted((c["recordA"], c["recordB"]) for c in new["matchCandidates"] if c["decision"] == "review"),
                         [("d-a", "d-b"), ("d-b", "d-c")])
        self.assertTrue(all(e["mergeEvidence"] == [] for e in new["entities"]))

    def test_matching_evaluation_counts_a_review_tie_as_unmerged(self):
        records = [org("d-a", "Delta Trading Ltd", "reg-xa", "500"), org("d-b", "Delta Trading Ltd"),
                   org("d-c", "Delta Trading Ltd", "reg-xa", "501")]
        config = {"informationCutoff": EXAMPLE["informationCutoff"], "matchRules": EXAMPLE["matchRules"],
                  "records": records, "requestedAssurance": "none",
                  "labels": [{"recordId": r, "entityLabel": lab, "labelledDate": "2026-01-10"}
                             for r, lab in (("d-a", "E1"), ("d-b", "E1"), ("d-c", "E2"))]}
        old, new = v100.evaluate_entity_matching(copy.deepcopy(config)), v110.evaluate_entity_matching(copy.deepcopy(config))
        # Truth {d-a, d-b}. 1.0.0 merges exactly that pair (TP 1); 1.1.0 sends it to review (FN 1, recall 0).
        self.assertEqual((old["model"]["truePositivePairs"], old["model"]["falseNegativePairs"]), (1, 0))
        self.assertEqual((new["model"]["truePositivePairs"], new["model"]["falseNegativePairs"],
                          new["model"]["precision"]), (0, 1, None))


if __name__ == "__main__":
    unittest.main()
