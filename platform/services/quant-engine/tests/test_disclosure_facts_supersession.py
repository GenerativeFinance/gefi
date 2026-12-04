"""#192: disclosure-facts-1.1.0 resolves supersession transitively through drafts.

Independent of the frozen studies: the reported chain is built here by hand, and the 1.0.0 head rule
is kept verbatim below as the historical reference for the equivalence check.
"""
import copy
import json
import random
import unittest
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.disclosure_facts import VERSION, _head, _versions, disclosure_facts
from reference_study import replay

BASE = json.loads(Path(__file__).with_name("disclosure-facts-fixtures.json").read_text())["cases"][0]["input"]
FY25 = {"start": "2025-01-01", "end": "2025-12-31"}
FY26 = {"start": "2026-01-01", "end": "2026-12-31"}


def version(vid, period, status, supersedes, net_income):
    return {"versionId": vid, "period": period, "status": status, "supersedes": supersedes,
            "lines": [{"metric": "revenue", "amountMinor": "500000" if period == FY25 else "560000"},
                      {"metric": "net_income", "amountMinor": net_income},
                      {"metric": "impairment", "amountMinor": "0" if period == FY25 else "12000"}]}


def reported_chain():
    """approved v1 <- draft v2 <- approved v3 in FY2025, as reported on #192."""
    c = copy.deepcopy(BASE)
    c["financials"] = [version("fy2025-v1", FY25, "approved", None, "40000"),
                       version("fy2025-v2", FY25, "draft", "fy2025-v1", "99999"),
                       version("fy2025-v3", FY25, "approved", "fy2025-v2", "39000"),
                       version("fy2026-v1", FY26, "approved", None, "50000")]
    return c


def head_1_0_0(versions, wanted):
    """The disclosure-facts-1.0.0 rule, verbatim: superseded only by direct approved links."""
    approved = [v for v in versions.values() if v["period"] == wanted and v["status"] == "approved"]
    superseded = {v["supersedes"] for v in approved if v["supersedes"] is not None}
    heads = [v for v in approved if v["versionId"] not in superseded]
    if len(heads) != 1:
        raise NumericalError("APPROVED_HEAD_REQUIRED", f"{wanted['start']}/{wanted['end']}")
    head = heads[0]
    prior, cursor = None, head["supersedes"]
    seen = {head["versionId"]}
    while cursor is not None and prior is None:
        if cursor in seen:
            raise NumericalError("SUPERSESSION_CYCLE", cursor)
        seen.add(cursor)
        node = versions[cursor]
        prior = node if node["status"] == "approved" else None
        cursor = node["supersedes"]
    return head, prior


def outcome(rule, versions, wanted):
    try:
        head, prior = rule(versions, wanted)
    except NumericalError as error:
        return error.code
    return head["versionId"], None if prior is None else prior["versionId"]


class SupersessionThroughDrafts(unittest.TestCase):
    def test_version_is_revised(self):
        self.assertEqual(VERSION, "disclosure-facts-1.1.0")

    def test_reported_chain_selects_v3_and_restates_against_v1(self):
        c = reported_chain()
        before = copy.deepcopy(c)
        r = disclosure_facts(c)
        self.assertEqual(c, before)
        self.assertEqual((r["modelVersion"], r["priorVersionId"], r["currentVersionId"]),
                         ("disclosure-facts-1.1.0", "fy2025-v3", "fy2026-v1"))
        self.assertEqual(r["ignoredDraftVersionIds"], ["fy2025-v2"])
        self.assertEqual(r["restatements"], [{
            "period": "prior", "metric": "net_income", "supersededVersionId": "fy2025-v1", "versionId": "fy2025-v3",
            "supersededMinor": "40000", "currentMinor": "39000"}])
        facts = {f["id"]: f for f in r["financialsPayload"]["facts"]}
        # 39000 - 40000 = -1000 minor = -10.00 USD, flagged critical.
        self.assertEqual((facts["restated-prior-net_income"]["value"], facts["restated-prior-net_income"]["severity"]),
                         ("-10", "critical"))
        # Source references: comparatives cite the approved head v3; the draft is cited nowhere.
        self.assertIn("version_fy2025-v3", facts["comparative-net_income"]["qualifiers"])
        self.assertEqual(facts["comparative-net_income"]["value"], "390")
        text = json.dumps(r)
        self.assertNotIn("version_fy2025-v2", text)
        self.assertNotIn("999.99", text)
        self.assertEqual(r["paragraphs"][0]["quantities"][1]["status"], "restated_since_filing")

    def test_the_reported_chain_was_rejected_by_1_0_0(self):
        versions = _versions(reported_chain()["financials"], 2)
        self.assertEqual(outcome(head_1_0_0, versions, FY25), "APPROVED_HEAD_REQUIRED")
        self.assertEqual(outcome(_head, versions, FY25), ("fy2025-v3", "fy2025-v1"))

    def test_longer_draft_runs_and_drafts_above_a_head(self):
        c = reported_chain()
        c["financials"][2:3] = [version("fy2025-v3", FY25, "draft", "fy2025-v2", "1"),
                                version("fy2025-v4", FY25, "approved", "fy2025-v3", "38500")]
        r = disclosure_facts(c)
        self.assertEqual((r["priorVersionId"], r["restatements"][0]["supersededVersionId"]), ("fy2025-v4", "fy2025-v1"))
        c = reported_chain()
        c["financials"].append(version("fy2025-v4", FY25, "draft", "fy2025-v3", "1"))
        r = disclosure_facts(c)  # a draft above the head supersedes nothing
        self.assertEqual((r["priorVersionId"], r["ignoredDraftVersionIds"]), ("fy2025-v3", ["fy2025-v2", "fy2025-v4"]))

    def test_ambiguous_heads_broken_links_and_cycles_fail_closed(self):
        def fails(mutate, code, field):
            c = reported_chain()
            mutate(c["financials"])
            with self.assertRaises(NumericalError) as raised:
                disclosure_facts(c)
            self.assertEqual((raised.exception.code, raised.exception.field), (code, field))

        fails(lambda f: f.append(version("fy2025-v4", FY25, "approved", "fy2025-v1", "1")),
              "APPROVED_HEAD_REQUIRED", "2025-01-01/2025-12-31")  # fork: v3 and v4 both heads
        fails(lambda f: f[2].update(supersedes=None), "APPROVED_HEAD_REQUIRED", "2025-01-01/2025-12-31")
        fails(lambda f: f[2].update(supersedes="fy2025-missing"), "SUPERSESSION_CHAIN", "fy2025-v3")
        fails(lambda f: f[2].update(supersedes="fy2026-v1"), "SUPERSESSION_CHAIN", "fy2025-v3")  # cross-period
        fails(lambda f: f[2].update(supersedes="fy2025-v3"), "SUPERSESSION_CHAIN", "fy2025-v3")  # self
        fails(lambda f: f[0].update(supersedes="fy2025-v3"), "SUPERSESSION_CYCLE", "fy2025-v1")  # approved cycle
        fails(lambda f: f.extend([version("fy2026-d1", FY26, "draft", "fy2026-d2", "1"),
                                  version("fy2026-d2", FY26, "draft", "fy2026-d1", "2")]),
              "SUPERSESSION_CYCLE", "fy2026-d1")  # cycle among drafts only
        c = reported_chain()
        c["requestedAssurance"] = "proof_required"
        r = disclosure_facts(c)
        self.assertEqual((r["computationStatus"], r["code"]), ("blocked", "UNSUPPORTED_CAPABILITY"))

    def test_identical_to_1_0_0_wherever_1_0_0_selected_a_head(self):
        # Seeded random acyclic version forests in one period: 1.1.0 only widens what is accepted.
        rng = random.Random(192)
        agreed = widened = 0
        for _ in range(4000):
            n = rng.randint(1, 7)
            rows = []
            for i in range(n):
                parent = rng.choice([None] + [f"v{j}" for j in range(i)])
                rows.append(version(f"v{i}", FY25, rng.choice(["approved", "draft"]), parent, str(i)))
            rng.shuffle(rows)
            versions = _versions(rows, 2)
            old, new = outcome(head_1_0_0, versions, FY25), outcome(_head, versions, FY25)
            if isinstance(old, tuple):
                self.assertEqual(new, old, rows)
                agreed += 1
            elif isinstance(new, tuple):
                self.assertEqual(old, "APPROVED_HEAD_REQUIRED")
                widened += 1
        self.assertGreater(agreed, 1000)
        self.assertGreater(widened, 50)  # coverage guard: seed 192 gives 86 previously rejected chains

    def test_frozen_1_0_0_study_replays_with_only_the_version_revised(self):
        self.assertEqual(len(replay("disclosure-facts-2026-12-04",
                                    ("disclosure-facts-1.0.0", "disclosure-facts-1.1.0"))), 5)

    def test_correction_study_replays(self):
        self.assertEqual(len(replay("disclosure-facts-supersession-2026-12-04")), 7)

    def test_revision_must_match_the_archive(self):
        # A revision naming a version the archive never recorded is refused by the guard itself,
        # before the complete-observation comparison.
        with self.assertRaisesRegex(AssertionError, "matches no archived observation"):
            replay("disclosure-facts-2026-12-04", ("disclosure-facts-0.9.0", "disclosure-facts-1.1.0"))
        # A stale revision on a study already recorded at the current version is refused too, even
        # though its complete observations would otherwise match.
        with self.assertRaisesRegex(AssertionError, "matches no archived observation"):
            replay("disclosure-facts-supersession-2026-12-04", ("disclosure-facts-1.0.0", "disclosure-facts-1.1.0"))


if __name__ == "__main__":
    unittest.main()
