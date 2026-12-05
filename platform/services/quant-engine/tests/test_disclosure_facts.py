import copy, json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.disclosure_facts import disclosure_facts
from gefi_quant.grounding import text_digest
from record_model_evidence import assert_subset
from reference_study import replay

CASES = json.loads(Path(__file__).with_name("disclosure-facts-fixtures.json").read_text())["cases"]


def facts(p):
    return {f["id"]: f for f in p["facts"]}


class DisclosureFactsTests(unittest.TestCase):
    def test_fixture_cases(self):
        self.assertEqual(len(CASES), 2)
        for case in CASES:
            assert_subset(case["expected"], disclosure_facts(case["input"]), 0)

    def test_numeric_agreement_and_restatement_facts(self):
        r = disclosure_facts(CASES[0]["input"])
        f = facts(r["financialsPayload"])
        self.assertEqual(f["current-revenue"]["value"], "5600")
        self.assertEqual(f["comparative-net_income"]["value"], "380")  # restated, not the superseded 400
        self.assertEqual(f["change-revenue"]["value"], "600")
        self.assertEqual(f["change-pct-revenue"]["value"], "12")
        self.assertEqual(f["change-pct-net_income"]["value"], "31.578947")
        self.assertEqual(f["change-pct-impairment"]["missingReason"], "zero_baseline")
        rs = f["restated-prior-net_income"]
        self.assertEqual((rs["value"], rs["severity"]), ("-20", "critical"))
        self.assertNotIn("9999.99", {x["value"] for x in f.values()})  # draft never cited

    def test_prior_filing_paragraphs_are_digested_untrusted_data(self):
        r = disclosure_facts(CASES[0]["input"])
        paras = {p["id"]: p for p in r["paragraphs"]}
        src = {p["id"]: p["text"] for p in CASES[0]["input"]["priorFiling"]["paragraphs"]}
        for pid, p in paras.items():
            self.assertEqual(p["sha256"], text_digest(src[pid]))
            self.assertEqual(p["trust"], "untrusted_prior_filing_data")
        self.assertEqual(r["priorFilingPayload"]["paragraphs"][1]["text"], src["injected"])  # retained verbatim, not obeyed
        pf = facts(r["priorFilingPayload"])
        self.assertEqual(pf["mdna-results-net_income"]["severity"], "critical")
        self.assertEqual(r["priorFilingPayload"]["period"], CASES[0]["input"]["priorPeriod"])

    def test_obsolete_versions_periods_and_invalid_inputs(self):
        for mutate in (
            lambda c: c["financials"][1].update(supersedes="missing-version"),
            lambda c: c["financials"][1].update(supersedes=None),  # two approved heads for 2025
            lambda c: c["financials"][2].update(status="draft"),  # no approved current
            lambda c: c.update(priorPeriod={"start": "2026-01-01", "end": "2026-06-30"}),
            lambda c: c["priorFiling"].update(period={"start": "2024-01-01", "end": "2024-12-31"}),
            lambda c: c["priorFiling"]["paragraphs"].append(copy.deepcopy(c["priorFiling"]["paragraphs"][0])),
            lambda c: c["financials"][0]["lines"][0].update(amountMinor="1e5"),
        ):
            c = copy.deepcopy(CASES[0]["input"])
            mutate(c)
            with self.assertRaises(NumericalError):
                disclosure_facts(c)
        c = copy.deepcopy(CASES[0]["input"])
        c["requestedAssurance"] = "proof_required"
        self.assertEqual(disclosure_facts(c)["code"], "UNSUPPORTED_CAPABILITY")

    def test_versioned_reference_study_replays(self):
        # Frozen at 1.0.0; 1.1.0 (#192) changes no archived observation other than the model version.
        self.assertEqual(len(replay('disclosure-facts-2026-12-04', ('disclosure-facts-1.0.0', 'disclosure-facts-1.1.0'))), 5)
