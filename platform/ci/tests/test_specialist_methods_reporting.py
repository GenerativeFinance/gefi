"""Data and reporting specialist methods (#1654), against hand workings and the #1641 ledger oracle."""
from fractions import Fraction as F
import random
import unittest

from intelligence.financial_oracle.ledger import Ledger
from intelligence.financial_oracle.money import Money, OracleError
from intelligence.local_runtime.common import Refusal, canonical
from intelligence.specialist_methods import reporting as r

CHART = {"cash": "asset", "loan": "liability", "capital": "equity", "sales": "income", "rent": "expense", "clearing": "asset"}
SHA = {letter: letter * 64 for letter in "abcd"}


def value(raw):
    return F(int(raw["numerator"]), int(raw["denominator"]))


class Case(unittest.TestCase):
    def refuses(self, reason, method, args, evidence):
        with self.assertRaises(Refusal) as caught:
            method(args, evidence)
        self.assertEqual(caught.exception.reason, reason)


class SchemaTests(Case):
    SCHEMA = {"schema_id": "cash-ledger", "version": "2.0.0", "columns": [
        {"column": "booked_on", "type": "date", "nullable": False}, {"column": "amount", "type": "minor", "nullable": False},
        {"column": "rate", "type": "decimal", "nullable": True}, {"column": "currency", "type": "currency", "nullable": False},
        {"column": "memo", "type": "text", "nullable": True}]}
    ROW = {"booked_on": "2025-02-28", "amount": "-1200", "rate": "0.035", "currency": "USD", "memo": "rent"}

    def check(self, *table, **changes):
        return r.schema_check({"schema_id": "cash-ledger", "version": "2.0.0", "rows": list(table), **changes}, self.SCHEMA)

    def test_conforming_rows_and_allowed_nulls(self):
        got = self.check(self.ROW, {**self.ROW, "rate": None, "memo": None})
        canonical(got)
        self.assertEqual((got["state"], got["rows"], got["findings"]), ("conforms", 2, []))

    def test_every_violation_is_reported_where_it_is(self):
        for change, column, reason in (({"booked_on": "2025-02-29"}, "booked_on", "type_mismatch"), ({"booked_on": "20250228"}, "booked_on", "type_mismatch"),
                                       ({"amount": "12.5"}, "amount", "type_mismatch"), ({"amount": 1200}, "amount", "type_mismatch"),
                                       ({"amount": None}, "amount", "null_not_allowed"), ({"rate": "NaN"}, "rate", "type_mismatch"),
                                       ({"currency": "usd"}, "currency", "type_mismatch"), ({"memo": ""}, "memo", "type_mismatch"),
                                       ({"amount_usd": "1"}, "amount_usd", "column_not_declared")):
            with self.subTest(change):
                got = self.check(self.ROW, {**self.ROW, **change})
                self.assertEqual((got["state"], got["findings"]), ("violates_schema", [{"row": 1, "column": column, "reason": reason}]))
        renamed = {("amt" if key == "amount" else key): cell for key, cell in self.ROW.items()}
        self.assertEqual([(f["column"], f["reason"]) for f in self.check(renamed)["findings"]], [("amount", "column_missing"), ("amt", "column_not_declared")])

    def test_another_version_or_an_empty_table_is_not_checked(self):
        with self.assertRaisesRegex(Refusal, "schema_version_mismatch"):
            self.check(self.ROW, version="1.0.0")
        with self.assertRaisesRegex(Refusal, "population_size_invalid"):
            self.check()
        broken = {**self.SCHEMA, "columns": self.SCHEMA["columns"] + self.SCHEMA["columns"][:1]}
        self.refuses("declared_schema_invalid", r.schema_check, {"schema_id": "cash-ledger", "version": "2.0.0", "rows": [self.ROW]}, broken)


class VintageTests(Case):
    SOURCES = [{"input_id": "gdp", "vintage": "advance", "available_at": "2025-01-30T00:00:00Z", "sha256": SHA["a"]},
               {"input_id": "gdp", "vintage": "second", "available_at": "2025-02-27T00:00:00Z", "sha256": SHA["b"]},
               {"input_id": "gdp", "vintage": "third", "available_at": "2025-03-27T00:00:00Z", "sha256": SHA["c"]}]

    def match(self, vintage, letter, cutoff="2025-03-01T00:00:00Z", sources=None):
        got = r.vintage_match({"cutoff": cutoff, "inputs": [{"input_id": "gdp", "vintage": vintage, "sha256": SHA[letter]}]}, {"sources": sources or self.SOURCES})
        canonical(got)
        return got["state"], got["inputs"][0]["state"]

    def test_each_kind_of_vintage_mismatch(self):
        self.assertEqual(self.match("second", "b"), ("matched", "current"))
        self.assertEqual(self.match("advance", "a"), ("mismatched", "superseded"))
        self.assertEqual(self.match("third", "c"), ("mismatched", "look_ahead"))
        self.assertEqual(self.match("second", "d"), ("mismatched", "digest_mismatch"))
        self.assertEqual(self.match("fourth", "d"), ("mismatched", "unknown_vintage"))
        # The cutoff is inclusive, and the same citation changes state as the source moves on.
        self.assertEqual(self.match("third", "c", "2025-03-27T00:00:00Z"), ("matched", "current"))
        self.assertEqual(self.match("second", "b", "2025-03-27T00:00:00Z"), ("mismatched", "superseded"))

    def test_a_later_vintage_cannot_change_an_earlier_answer(self):
        for vintage, letter in (("advance", "a"), ("second", "b")):
            self.assertEqual(self.match(vintage, letter), self.match(vintage, letter, sources=self.SOURCES[:2]))

    def test_duplicate_and_ambiguous_sources_refuse(self):
        cited = {"cutoff": "2025-03-01T00:00:00Z", "inputs": [{"input_id": "gdp", "vintage": "second", "sha256": SHA["b"]}]}
        self.refuses("source_vintage_duplicate", r.vintage_match, cited, {"sources": self.SOURCES + self.SOURCES[:1]})
        tie = {**self.SOURCES[1], "vintage": "second-b"}
        self.refuses("source_vintage_ambiguous", r.vintage_match, cited, {"sources": [*self.SOURCES, tie]})
        self.refuses("cited_input_duplicate", r.vintage_match, {**cited, "inputs": cited["inputs"] * 2}, {"sources": self.SOURCES})


def line(account, side, amount, unit="USD"):
    return {"account": account, "currency": unit, "side": side, "minor": str(amount)}


def entry(entry_id, *lines):
    return {"entry_id": entry_id, "lines": list(lines)}


class JournalTests(Case):
    def check(self, *entries):
        got = r.journal_check({"entries": list(entries)}, {"chart": CHART})
        canonical(got)
        return got

    def test_hand_worked_books(self):
        got = self.check(entry("e1", line("cash", "debit", 1000), line("capital", "credit", 1000)),
                         entry("e2", line("cash", "debit", 300), line("sales", "credit", 300)),
                         entry("e3", line("rent", "debit", 120), line("cash", "credit", 120)))
        usd = got["currencies"][0]
        self.assertEqual((got["state"], got["findings"]), ("balanced", []))
        self.assertEqual([value(usd[k]) for k in ("asset", "liability", "equity", "income", "expense", "equation_gap")], [1180, 0, 1000, 300, 120, 0])

    def test_errors_that_offset_across_entries_are_still_imbalances(self):
        got = self.check(entry("e1", line("cash", "debit", 100), line("sales", "credit", 90)),
                         entry("e2", line("rent", "debit", 40), line("cash", "credit", 50)))
        self.assertEqual([(f["entry_id"], value(f["net_debit"])) for f in got["findings"]], [("e1", 10), ("e2", -10)])
        self.assertEqual((got["state"], value(got["currencies"][0]["equation_gap"])), ("imbalanced", 0))  # the total alone would hide both

    def test_currencies_never_net_against_each_other(self):
        got = self.check(entry("fx", line("cash", "debit", 100, "EUR"), line("cash", "credit", 100, "USD")))
        self.assertEqual([(f["currency"], value(f["net_debit"])) for f in got["findings"]], [("EUR", 100), ("USD", -100)])
        got = self.check(entry("fx", line("cash", "debit", 100, "EUR"), line("clearing", "credit", 100, "EUR"),
                               line("clearing", "debit", 108), line("cash", "credit", 108)))
        self.assertEqual(got["state"], "balanced")

    def test_journal_matches_the_independent_ledger(self):
        rng, unbalanced = random.Random(1654), 0
        for _ in range(200):
            entries, ledger, bad = [], Ledger(CHART, set(), "capital"), set()
            for number in range(rng.randrange(1, 5)):
                lines = []
                for unit in rng.sample(("USD", "EUR"), rng.randrange(1, 3)):
                    amount = rng.randrange(1, 50)
                    other = amount if rng.random() < 0.8 else amount + 1
                    debit, credit = rng.sample(sorted(CHART), 2)
                    lines += [line(debit, "debit", amount, unit), line(credit, "credit", other, unit)]
                entries.append(entry(f"e{number}", *lines))
                try:
                    ledger.post([(x["account"], Money(x["currency"], 2, int(x["minor"])), x["side"]) for x in lines])
                except OracleError as error:
                    self.assertEqual(error.code, "UNBALANCED")
                    bad.add(f"e{number}")
            got = self.check(*entries)
            self.assertEqual({f["entry_id"] for f in got["findings"]}, bad)
            unbalanced += bool(bad)
            if not bad:
                for row in got["currencies"]:
                    self.assertEqual({kind: value(row[kind]) for kind in r.ACCOUNT_TYPES}, ledger.by_type(row["currency"], 2))
                    self.assertEqual(value(row["equation_gap"]), 0)
        self.assertTrue(20 < unbalanced < 180)

    def test_lines_that_cannot_be_checked_refuse(self):
        good = line("cash", "debit", 1)
        for bad, reason in ((line("suspense", "credit", 1), "account_not_in_chart"), (line("cash", "credit", -1), "journal_line_invalid"),
                            (line("cash", "credit", 0), "journal_line_invalid"), (line("cash", "both", 1), "journal_line_invalid"),
                            (line("cash", "credit", "1.5"), "whole_minor_units_required"), ({**good, "note": "x"}, "input_shape_invalid")):
            self.refuses(reason, r.journal_check, {"entries": [entry("e", good, bad)]}, {"chart": CHART})
        self.refuses("chart_of_accounts_invalid", r.journal_check, {"entries": [entry("e", good)]}, {"chart": {"cash": "money"}})
        self.refuses("entry_duplicate", r.journal_check, {"entries": [entry("e", good)] * 2}, {"chart": CHART})


def bound(input_id, amount, unit="USD", vintage="v1"):
    return {"input_id": input_id, "vintage": vintage, "currency": unit, "value_minor": amount, "sha256": r.input_digest(input_id, vintage, unit, amount)}


def term(input_id, sign="plus"):
    return {"input_id": input_id, "sign": sign}


class ProvenanceTests(Case):
    INPUTS = [bound("revenue", "900"), bound("costs", "350"), bound("eu-revenue", "80", "EUR")]

    def check(self, *lines, inputs=None):
        got = r.report_provenance({"report_id": "q1", "lines": [dict(zip(("line", "currency", "value_minor", "terms"), row)) for row in lines]},
                                  {"report_id": "q1", "inputs": inputs or self.INPUTS})
        canonical(got)
        return got

    def test_reproduced_line_names_its_sources(self):
        got = self.check(("margin", "USD", "550", [term("revenue"), term("costs", "minus")]))
        self.assertEqual((got["state"], got["publication"], value(got["lines"][0]["recomputed"])), ("reproduced", "not_authorized", 550))
        self.assertEqual(got["lines"][0]["sources"], [{"input_id": "revenue", "vintage": "v1"}, {"input_id": "costs", "vintage": "v1"}])

    def test_each_broken_line_is_named_and_one_is_enough_to_fail(self):
        good = ("margin", "USD", "550", [term("revenue"), term("costs", "minus")])
        for row, reason, recomputed in ((("x", "USD", "551", good[3]), "value_mismatch", 550), (("x", "USD", "0", []), "line_without_source", None),
                                        (("x", "USD", "900", [term("revenue"), term("grants")]), "input_not_bound", None),
                                        (("x", "USD", "980", [term("revenue"), term("eu-revenue")]), "currency_mismatch", None)):
            with self.subTest(reason):
                got = self.check(good, row)
                self.assertEqual((got["state"], got["lines"][0]["reason"], got["lines"][1]["reason"]), ("not_reproduced", None, reason))
                again = got["lines"][1]["recomputed"]
                self.assertEqual(None if again is None else value(again), recomputed)

    def test_altered_inputs_and_double_counting_refuse(self):
        evidence = {"report_id": "q1", "inputs": self.INPUTS}
        report = {"report_id": "q1", "lines": [{"line": "r", "currency": "USD", "value_minor": "900", "terms": [term("revenue")]}]}
        for change in ({"value_minor": "901"}, {"vintage": "v2"}, {"currency": "EUR"}):
            self.refuses("report_input_digest_mismatch", r.report_provenance, report, {**evidence, "inputs": [{**self.INPUTS[0], **change}]})
        self.refuses("report_identity_mismatch", r.report_provenance, {**report, "report_id": "q2"}, evidence)
        twice = [{**report["lines"][0], "value_minor": "1800", "terms": [term("revenue")] * 2}]
        self.refuses("report_term_counted_twice", r.report_provenance, {**report, "lines": twice}, evidence)
        self.refuses("report_line_duplicate", r.report_provenance, {**report, "lines": report["lines"] * 2}, evidence)


if __name__ == "__main__":
    unittest.main()
