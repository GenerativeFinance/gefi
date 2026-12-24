"""Boundaries and refusals of the regulatory change and ESG models (#1236).

The example inputs come from the fixture files of both models. Expected values
follow from the changes made here.
"""

import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.esg_materiality import esg_materiality
from gefi_quant.regulatory_change import regulatory_change, score_change_summary
from test_esg_materiality import BASE as ESG
from test_regulatory_change import BASE as RULE


class Limits(unittest.TestCase):
    def refused(self, code, run, c):
        with self.assertRaises(NumericalError) as caught:
            run(c)
        self.assertEqual(caught.exception.code, code)


class RegulatoryChangeLimits(Limits):
    def rule(self, before=None, **now):
        c = copy.deepcopy(RULE)
        c["predecessor"].update(before or {})
        c["current"].update(now)
        return c

    def test_documents_that_are_refused(self):
        same = RULE["current"]["snapshotId"]
        for c, code in (
            (self.rule(status="draft"), "DOCUMENT_STATUS"),
            (self.rule({"publicationDate": "2026-03-03"}), "PUBLICATION_AFTER_RETRIEVAL"),
            (self.rule({"snapshotId": same}), "SNAPSHOT_ORDER"),
            (
                self.rule({"status": "superseded"}, status="consultation", adoptionDate=None),
                "STATUS_REGRESSION",
            ),
            ({**self.rule(), "emittedEventKeys": ["a", "a"]}, "EMITTED_KEYS"),
        ):
            with self.subTest(code):
                self.refused(code, regulatory_change, c)

    def test_dates_that_fall_on_one_day(self):
        day = "2026-09-20"
        dates = {"publicationDate": day, "adoptionDate": day, "effectiveDate": day}
        c = self.rule({"retrievedAt": day}, **dates)
        self.assertEqual(regulatory_change(c)["dateFindings"], [])

    def test_date_findings(self):
        c = self.rule(status="withdrawn")
        self.assertEqual(regulatory_change(c)["dateFindings"], ["withdrawn_with_effective_date"])
        c = self.rule(effectiveDate=None)
        self.assertEqual(regulatory_change(c)["dateFindings"], ["adopted_without_effective_date"])

    def test_first_document(self):
        result = regulatory_change({**self.rule(), "predecessor": None})
        self.assertEqual({e["kind"] for e in result["events"]}, {"passage_added"})

    def test_removed_passage(self):
        c = self.rule()
        del c["current"]["passages"][1]
        events = regulatory_change(c)["events"]
        removed = [e["passageId"] for e in events if e["kind"] == "passage_removed"]
        self.assertEqual(removed, ["p2"])

    def test_two_passages_with_the_same_text(self):
        c = self.rule()
        c["predecessor"]["passages"].append({"id": "p3b", "text": "Annex A applies to all branches."})
        c["current"]["passages"].append({"id": "p6", "text": "Annex A applies to all branches."})
        events = regulatory_change(c)["events"]
        moved = [e["previousPassageId"] for e in events if e["kind"] == "passage_renumbered"]
        self.assertEqual(moved, ["p3", "p3b"])

    def test_two_obligations_for_one_passage(self):
        c = self.rule()
        entry = c["obligationCatalogue"]["entries"][0]
        c["obligationCatalogue"]["entries"].append({**entry, "obligationId": "ob-second"})
        tasks = regulatory_change(c)["reviewTasks"]
        found = [t["obligationId"] for t in tasks if t["passageId"] == "p1"]
        self.assertEqual(found, ["ob-reporting", "ob-second"])

    def score(self, c, *claims):
        empty = {"quote": None, "impactPolicyIds": [], "effectiveDate": None}
        candidate = {"summarizerId": "candidate-a", "claims": [{**empty, **k} for k in claims]}
        return score_change_summary({"comparison": c, "candidate": candidate})

    def test_scores(self):
        # Passage p3 is only in the earlier document, and nobody can check an empty quote.
        score = self.score(self.rule(), {"passageId": "p3", "quote": "Annex A applies"})
        self.assertEqual(score["citationPrecision"], {"numerator": "1", "denominator": "1"})
        score = self.score(self.rule(), {"passageId": "p1", "quote": ""})
        self.assertEqual(score["citationPrecision"], {"numerator": "0", "denominator": "1"})
        policies = ["policy-reporting", "policy-capital"]
        score = self.score(self.rule(), {"passageId": "p1", "impactPolicyIds": policies})
        self.assertEqual(score["unsupportedImpactClaimRate"], {"numerator": "1", "denominator": "2"})

    def test_a_removed_start_date_is_not_missed(self):
        before = {**RULE["current"], "snapshotId": "snap-1", "effectiveDate": "2027-01-01"}
        score = self.score(self.rule(before, effectiveDate=None))
        self.assertEqual(score["missedEffectiveDateEvents"], [])

    def test_number_of_claims(self):
        self.score(self.rule(), *[{"passageId": "p1"}] * 2000)
        with self.assertRaises(NumericalError) as caught:
            self.score(self.rule(), *[{"passageId": "p1"}] * 2001)
        self.assertEqual(caught.exception.code, "CLAIM_LIMIT")


class EsgLimits(Limits):
    def test_refusals(self):
        def framework(**changes):
            return lambda c: c["framework"].update(changes)

        def evidence(row, **changes):
            return lambda c: c["evidence"][row].update(changes)

        def again(*path):
            def change(c):
                rows = c
                for key in path:
                    rows = rows[key]
                rows.append(copy.deepcopy(rows[0]))

            return change

        negative = {"financial": "-0.5", "impact": "1.5"}
        for change, code in (
            (lambda c: c["boundary"].update(periodEnd="2025-12-31"), "INVALID_PERIOD"),
            (again("taxonomy", "topics"), "DUPLICATE_TOPIC"),
            (again("taxonomy", "metrics"), "METRIC_TERMS"),
            (framework(combination="average"), "COMBINATION_RULE"),
            (framework(weights=negative), "WEIGHTS_SUM"),
            (framework(sensitivityDelta="0"), "SENSITIVITY_DELTA"),
            (framework(weights=None), "SENSITIVITY_WITHOUT_WEIGHTS"),
            (lambda c: c["unitConversions"][0].update(factor="0"), "CONVERSION_FACTOR"),
            (again("evidence"), "EVIDENCE_TERMS"),
            (evidence(0, axis="social"), "EVIDENCE_TERMS"),
            (evidence(0, value="1"), "STATEMENT_TERMS"),
            (evidence(3, claimDirection="better"), "CLAIM_TERMS"),
            (evidence(1, claimDirection="increase"), "MEASUREMENT_TERMS"),
            (lambda c: c["assessments"][0].update(topic="biodiversity"), "ASSESSMENT_SCOPE"),
            # Governance evidence for a climate score.
            (lambda c: c["assessments"][0].update(evidenceIds=["e10"]), "ASSESSMENT_EVIDENCE_MISMATCH"),
            (again("assessments"), "DUPLICATE_ASSESSMENT"),
        ):
            c = copy.deepcopy(ESG)
            change(c)
            with self.subTest(code):
                self.refused(code, esg_materiality, c)

    def test_first_day_and_one_day(self):
        day = "2026-01-01"
        c = copy.deepcopy(ESG)
        c["boundary"].update(periodStart=day, periodEnd=day)
        c["evidence"] = [{**c["evidence"][0], "date": day}]
        c["assessments"] = c["assessments"][:1]
        result = esg_materiality(c)
        self.assertEqual(result["excludedEvidence"], [])
        # One side is material and the other unknown, so the topic is material.
        climate = next(t for t in result["topics"] if t["topic"] == "climate")
        self.assertEqual(climate["impact"]["status"], "insufficient_evidence")
        self.assertEqual(climate["determination"], "material")

    def test_reaching_the_limit(self):
        c = copy.deepcopy(ESG)
        c["framework"]["combination"] = "financial_only"
        c["assessments"][6]["score"] = 3  # governance, and the limit is 3
        topics = {t["topic"]: t["determination"] for t in esg_materiality(c)["topics"]}
        self.assertEqual(topics["governance"], "material")

    def test_agreement_that_chance_explains(self):
        c = copy.deepcopy(ESG)
        c["assessments"] = c["assessments"][:2]  # both reviewers give one score of 4
        row = esg_materiality(c)["interReviewerAgreement"][0]
        self.assertEqual(row["exactAgreement"], {"numerator": "1", "denominator": "1"})
        self.assertIsNone(row["cohenKappa"])

    def flags(self, *rows, conversions=(), **changes):
        """Flags for some climate evidence: e2 and later e3 and e5, and claim e4."""
        c = copy.deepcopy(ESG)
        c["assessments"] = []
        c["unitConversions"] += conversions
        c["evidence"] = [{**e, **changes.get(e["id"], {})} for e in c["evidence"] if e["id"] in rows]
        return [(f["kind"], f["evidenceIds"], f.get("measured")) for f in esg_materiality(c)["flags"]]

    def test_conflicting_measurements(self):
        # The same amount in two units, and one source that states two amounts.
        same = {"value": "1500", "unit": "tCO2e"}
        self.assertEqual(self.flags("e3", "e5", e5=same), [])
        self.assertEqual(self.flags("e3", "e5", e5={"sourceId": "annual-report"}), [])
        self.assertEqual(self.flags("e3", "e5"), [("conflicting_measurements", ["e3", "e5"], None)])

    def test_claims_and_trends(self):
        missing = ("claim_without_measurement_trend", ["e4"], None)
        self.assertEqual(self.flags("e3", "e4", "e5")[-1], missing)  # one date only
        level = {"value": "1.2"}
        kind = "claim_measurement_inconsistency"
        self.assertEqual(self.flags("e2", "e3", "e4", e3=level), [(kind, ["e4", "e2", "e3"], "unchanged")])
        # An earlier water measurement says nothing about emissions.
        water = {"date": "2026-01-15"}
        litres = [{"from": "m3", "to": "megalitre", "factor": "0.001"}]
        found = self.flags("e2", "e3", "e4", "e6", conversions=litres, e6=water)
        self.assertEqual(found, [(kind, ["e4", "e2", "e3"], "increase")])

    def composite(self, financial, scores):
        c = copy.deepcopy(ESG)
        impact = f"{1 - float(financial):.2f}"
        c["framework"]["weights"] = {"financial": financial, "impact": impact}
        statement = c["evidence"][0]
        c["evidence"], c["assessments"] = [], []
        for topic, pair in scores.items():
            for axis, score in zip(("financial", "impact"), pair):
                name = f"{topic}-{axis}"
                c["evidence"].append({**statement, "id": name, "topic": topic, "axis": axis})
                row = {"topic": topic, "axis": axis, "reviewer": "ana", "score": score}
                c["assessments"].append({**row, "evidenceIds": [name]})
        return esg_materiality(c)["compositeScore"]

    def test_weight_sensitivity(self):
        def weights(financial):
            rows = self.composite(financial, {"climate": (1, 1)})["sensitivity"]
            return [r["financialWeight"] for r in rows]

        quarter, half = ({"numerator": "1", "denominator": d} for d in "42")
        zero, more = {"numerator": "0", "denominator": "1"}, {"numerator": "7", "denominator": "20"}
        self.assertEqual(weights("0.25"), [zero, half])  # the change is 0.25
        self.assertEqual(weights("0.10"), [more])
        # Climate scores 2.5, governance 3 and water 3.5. With less weight on the
        # financial side they score 3.75, 2.5 and 2.75, so climate moves up two places.
        scores = {"climate": (0, 5), "governance": (4, 2), "water": (5, 2)}
        lower = self.composite("0.50", scores)["sensitivity"][0]
        self.assertEqual(lower["financialWeight"], quarter)
        self.assertEqual(lower["rankChanges"], {"climate": -2, "governance": 1, "water": 1})
        self.assertEqual(lower["maxAbsoluteRankShift"], 2)


if __name__ == "__main__":
    unittest.main()
