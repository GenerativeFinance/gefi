"""Rules of GF-M03 and GF-M05 that no quant-engine test checked before (#1236).

The faults are in ci/financial-faults, in the file for each model. Expected values are worked out by hand.
"""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.commodity_flows import estimate_flows, estimate_flows_v1_1, evaluate_flows
from gefi_quant.filing_sentiment import analyse_filing, evaluate_spans
from test_commodity_flows import cell, config as flows, evaluation as flow_evaluation, obs
from test_filing_sentiment import config as sentiment, evaluation as span_evaluation, filing


class Base(unittest.TestCase):
    def refused(self, code, change):
        c = self.build(); change(c)
        with self.assertRaises(NumericalError) as raised:
            self.run_model(c)
        self.assertEqual(raised.exception.code, code)

    def result(self, change=lambda c: None):
        c = self.build(); change(c)
        return self.run_model(c)


class Flows(Base):
    """Voyages from Ras Tanura to Ningbo. They leave on 1 February and arrive on 20 February, in week 8, unless stated."""
    run_model, build = staticmethod(estimate_flows), staticmethod(flows)

    def observed(self, *records, **changes):
        return self.result(lambda c: c.update(observations=list(records), **changes))

    def quantity(self, *records, cargo="crude", **changes):
        return float(cell(self.observed(*records, **changes), "2024-W08", cargo)["observedQuantity"])

    def test_unit_factors(self):
        units = {"coal": "tonnes", "lng": "MWh", "crude": "barrels"}
        self.assertEqual(self.quantity(obs("a", "V", "ais", 5000, "kg", cargo="coal"), cargo="coal", canonicalUnits=units), 5)
        self.assertEqual(self.quantity(obs("a", "V", "ais", 2, "GWh", cargo="lng"), cargo="lng", canonicalUnits=units), 2000)
        declared = [{"cargoClass": "crude", "fromUnit": "m3", "toUnit": "barrels", "factor": "6", "sourceId": "contract"}]
        self.assertEqual(self.quantity(obs("a", "V", "ais", 10, "m3"), conversions=declared), 60)  # not 62.9

    def test_declarations_are_checked(self):
        twice = lambda key, **values: lambda c: c[key].append({**c[key][0], **values})
        self.refused("UNSUPPORTED_UNIT", lambda c: c["conversions"][0].update(toUnit="tonnes"))
        self.refused("DUPLICATE_CONVERSION", twice("conversions"))
        self.refused("DUPLICATE_CORRIDOR", twice("corridors", loadPorts=["fujairah"]))
        self.refused("COVERAGE_KEY", twice("coverage"))
        self.refused("COVERAGE_KEY", twice("coverage", corridorId="unknown"))
        self.refused("INPUT_FIELDS", lambda c: c["canonicalUnits"].update({f"x{i}": "tonnes" for i in range(19)}))
        self.refused("INPUT_FIELDS", lambda c: c.update(canonicalUnits={}, conversions=[], observations=[]))

    def test_records_are_checked(self):
        def records(*items):
            return lambda c: c.update(observations=list(items))
        first, later = obs("a", "V", "ais", 1), "2024-02-22T00:00:00Z"
        self.refused("UNDECLARED_CARGO_CLASS", records(obs("a", "V", "ais", 1, cargo="grain")))
        self.refused("VOYAGE_ORDER", records(obs("a", "V", "ais", 1, arr="2024-01-31T00:00:00Z")))
        self.refused("REVISION_CHAIN", records(first, obs("b", "V", "ais", 1, received=later, revision="unknown")))
        self.refused("REVISION_CHAIN", records(first, obs("b", "V", "ais", 1, revision="a")))                  # received at the same moment
        self.refused("REVISION_CHAIN", records(first, obs("b", "OTHER", "ais", 1, received=later, revision="a")))
        self.observed(obs("a", "V", "ais", 1, arr="2024-02-01T00:00:00Z"))                                      # arrives as it leaves
        self.assertEqual(self.quantity(obs("a", "V", "customs", 7, received="2024-02-20T00:00:00Z")), 7)        # recorded on arrival

    def test_a_record_made_on_arrival_confirms_it(self):
        c = self.build(); c["observations"] = [obs("a", "V", "ais", 7, received="2024-02-20T00:00:00Z")]
        r = estimate_flows_v1_1(c)
        self.assertEqual((len(r["voyages"]), r["counts"]["provisionalArrival"]), (1, 0))

    def test_a_replaced_record_takes_no_further_part(self):
        r = self.result(lambda c: c.update(asOf="2024-03-20T00:00:00Z"))
        self.assertEqual(r["counts"]["mergedDuplicates"], 1)  # the AIS record and the new customs record
        self.assertIn(["ais-1", "cus-1r"], [v["mergedRecordIds"] for v in r["voyages"]])

    def test_corridors_and_cargoes_stay_apart(self):
        corridors = [{"id": i, "loadPorts": [p], "dischargePorts": ["ningbo"]} for i, p in (("gulf-asia", "ras-tanura"), ("gulf-asia-2", "fujairah"))]
        r = self.observed(obs("a", "V", "ais", 1), obs("b", "V", "ais", 2, load="fujairah"), corridors=corridors)
        self.assertEqual(len(r["voyages"]), 2)
        self.assertEqual(len(self.observed(obs("a", "V", "ais", 1), obs("b", "V", "ais", 2, "MWh", cargo="lng"))["voyages"]), 2)

    def test_the_gap_between_voyages(self):
        def voyages(departed):  # the tolerance is 24 hours
            second = {**obs("b", "V", "ais", 1, arr="2024-02-23T00:00:00Z", received="2024-02-24T00:00:00Z"), "departedAt": departed}
            return len(self.observed(obs("a", "V", "ais", 1), second)["voyages"])
        self.assertEqual((voyages("2024-02-21T00:00:00Z"), voyages("2024-02-21T00:00:01Z")), (1, 2))

    def test_a_merged_voyage_lasts_until_its_latest_arrival(self):
        short = {**obs("b", "V", "ais", 1, arr="2024-02-10T00:00:00Z"), "departedAt": "2024-02-02T00:00:00Z"}
        third = {**obs("c", "V", "ais", 1), "departedAt": "2024-02-15T00:00:00Z"}  # before the first record's arrival
        self.assertEqual(len(self.observed(obs("a", "V", "ais", 1), short, third)["voyages"]), 1)

    def test_which_record_is_used(self):
        late = "2024-02-25T00:00:00Z"
        self.assertEqual(self.quantity(obs("a", "V", "ais", 100), obs("b", "V", "ais", 120, received=late)), 120)
        self.assertEqual(self.quantity(obs("a", "V", "customs", 100), obs("b", "V", "ais", 120, received=late)), 100)

    def test_coverage(self):
        missing = cell(self.result(lambda c: c.update(coverage=[])), "2024-W08")
        self.assertEqual((missing["coverageFlag"], float(missing["coverage"]), missing["estimate"]), ("insufficient_coverage", 0, None))
        self.assertEqual(cell(self.result(lambda c: c.update(minCoverage="0.9")), "2024-W08")["coverageFlag"], "sufficient")


class FlowEvaluation(Base):
    run_model, build = staticmethod(evaluate_flows), staticmethod(flow_evaluation)

    def test_a_downward_revision_counts(self):
        def two(c):  # from 110 down to 100, and from 190 up to 200
            c["rows"][0]["previousEstimate"], c["rows"][2]["previousEstimate"] = "110", "190"
        self.assertEqual(float(self.result(two)["overall"]["meanRevisionMagnitude"]), 10)


class Sentiment(Base):
    run_model, build = staticmethod(analyse_filing), staticmethod(sentiment)

    def text(self, body, fmt="text", change=lambda c: None):
        def with_text(c):
            c.update(filing=filing(text=body, fmt=fmt), previousFilings=[]); change(c)
        return self.result(with_text)

    def counts(self, body, change=lambda c: None):
        return {k: v for k, v in self.text(body, change=change)["aggregates"]["termCounts"].items() if v}

    def labels(self, body):
        return [s["label"] for s in self.text(body)["spans"]]

    def test_lexicon_and_text_are_checked(self):
        for term in ("improved ", "went  up"):
            self.refused("INVALID_TERM", lambda c: c["lexicon"]["categories"]["positive"].append(term))
        self.refused("INPUT_FIELDS", lambda c: c["lexicon"]["categories"].pop("litigious"))
        self.refused("INVALID_TEXT", lambda c: c.update(filing=filing(text="a" * 2_000_001)))

    def test_text_quality_limits(self):
        status = lambda *a: self.text(*a)["sections"][0].get("reason", "measured")
        bad = chr(0xFFFD)
        self.assertEqual((status("a" * 99 + bad), status("a" * 98 + bad * 2)), ("measured", "MALFORMED_TEXT"))  # 1% and 2%
        self.assertEqual(status("improved\t\t"), "measured")
        # 8 of 12, 8 of 16 and 8 of 17 characters are letters. Only a scan is held to one half.
        self.assertEqual([status("improved " + "1" * n, "ocr_text") for n in (4, 8, 9)], ["measured", "measured", "LOW_QUALITY_SCAN"])
        self.assertEqual(status("improved 111111111"), "measured")

    def test_terms(self):
        def concern(c):
            c["lexicon"]["categories"]["negative"].append("going"); c["lexicon"]["categories"]["uncertainty"].append("going concern")
        self.assertEqual(self.counts("Going concern.", concern), {"uncertainty": 1})   # the longer term
        self.assertEqual(self.counts("We expect growth."), {"forward_looking": 1})     # not "expect" a second time
        self.assertEqual(float(self.text("Revenue improved.")["aggregates"]["per1000Words"]["positive"]), 500)

    def test_the_negation_window_is_three_words(self):
        self.assertEqual(self.counts("Not one two improved."), {"negative": 1})
        self.assertEqual(self.counts("Not one two three improved."), {"positive": 1})

    def test_labels(self):
        self.assertEqual([self.labels(t) for t in ("Improved adversely.", "Litigation.", "May.")], [[], ["risk"], ["risk"]])
        self.assertEqual(self.text("Revenue improved  \n")["spans"][0]["quote"], "Revenue improved")

    def test_which_earlier_filing_is_compared(self):
        prior = lambda name, date, issuer="acme": filing(name, issuer, published=date + "T12:00:00Z")
        r = self.result(lambda c: c.update(previousFilings=[prior("new", "2023-05-01"), prior("old", "2022-05-01"), prior("beta", "2023-09-01", "beta")]))
        self.assertEqual(r["previousComparison"]["filingId"], "new")
        r = self.result(lambda c: c.update(previousFilings=[prior("same-moment", "2024-03-01")]))
        self.assertEqual((r["previousComparison"], r["previousExcluded"]["futureOrSimultaneous"]), (None, 1))


class SpanEvaluation(Base):
    run_model, build = staticmethod(evaluate_spans), staticmethod(span_evaluation)

    def test_training_filings_are_older(self):
        self.refused("FUTURE_FILING_IN_TRAINING", lambda c: c["documents"][2].update(publishedAt="2024-02-01T00:00:00Z"))

    def test_a_skipped_document_predicts_nothing(self):
        r = self.result(lambda c: c["documents"][1].update(predicted=c["documents"][1]["gold"]))
        self.assertEqual(float(r["spanF1"]), 0.4)  # as without those predictions: 2 / (2 + 1 + 2)

    def test_a_match_is_in_the_same_section(self):
        def move(c):
            d = c["documents"][0]; d["sectionLengths"] = {"s": 100, "s2": 100}; d["gold"] = [{**g, "sectionId": "s2"} for g in d["gold"]]
        self.assertEqual(float(self.result(move)["spanF1"]), 0)

    def test_a_label_without_cases_is_left_out_of_the_average(self):
        r = self.result(lambda c: c["documents"][1].update(gold=[]))  # scores of 1, 0 and 0; no risk span anywhere
        self.assertEqual((r["macroF1"], r["perLabelF1"]["risk"]), ("0.333333333333", None))


if __name__ == "__main__":
    unittest.main()
