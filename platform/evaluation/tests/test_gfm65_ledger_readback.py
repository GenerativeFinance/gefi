"""GF-M65 read-only ledger readback of the retained #817 paired paper-quoting report (Refs #177)."""

import ast
from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import gfm65_ledger_readback as readback


def exact(value):
    return {"exact": {"numerator": str(value.numerator), "denominator": str(value.denominator)}, "value": float(value)}


def observed(result, case, variant="touch"):
    return result["runs"][case][variant]["observed"]


def quote(result, case, quote_id, variant="touch"):
    return next(q for q in observed(result, case, variant)["quotes"] if q["id"] == quote_id)


def cross_live_quote(result):
    # Re-label the self-cross refusal at t=1 as a live quote: its bid 103.9 then sits above the live ask 101.15.
    row = observed(result, "delayed-price-jump")
    quote(result, "delayed-price-jump", "touch-q3").update(state="unfilled_at_end", endedAt=None)
    row["quoteStateCounts"].update(rejected_self_cross=0, unfilled_at_end=row["quoteStateCounts"]["unfilled_at_end"] + 1)


def shift_cash(result):
    row = observed(result, "delayed-price-jump")
    row["finalCash"] = exact(readback.exact(row["finalCash"], "finalCash") + Fraction(1, 20))


# (label, mutation of the parsed retained result, expected refusal reason)
NEGATIVE_CONTROLS = (
    ("mutated fill price", lambda r: observed(r, "delayed-price-jump")["fills"][0].update(price=exact(Fraction(2024, 20))),
     "FILL_PRICE"),
    ("dropped fill", lambda r: observed(r, "one-sided-saturation")["fills"].pop(), "QUOTE_FILLED_QUANTITY"),
    ("final cash changed by 1/20", shift_cash, "CASH_LEDGER"),
    ("crossed live-quote interval", cross_live_quote, "LIVE_QUOTES_CROSSED"),
    ("broken paired-tape identity",
     lambda r: observed(r, "delayed-price-jump", "through").update(cancelLatencySeconds=exact(Fraction(1))),
     "PAIRED_TAPE_IDENTITY"),
    ("swapped fill policies", lambda r: observed(r, "one-sided-saturation", "through").update(fillPolicy="touch"),
     "PAIRED_TAPE_IDENTITY"),
    ("fill after the quote was cancelled",
     lambda r: quote(r, "one-sided-saturation", "touch-q1").update(state="cancelled", endedAt=exact(Fraction(1))),
     "FILL_OUTSIDE_LIVE_INTERVAL"),
    ("fill on a through boundary", lambda r: observed(r, "delayed-price-jump", "through")["fills"].append(
        deepcopy(observed(r, "delayed-price-jump")["fills"][0]) | {"quoteId": "through-q2"}), "FILL_ELIGIBILITY"),
    ("mid at fill from the future",
     lambda r: observed(r, "delayed-price-jump")["fills"][0].update(midAtFill=exact(Fraction(107))), "FILL_MID"),
    ("trade outcome relabelled", lambda r: r["runs"]["delayed-price-jump"]["through"]["tradeOutcomes"][0].update(
        outcome="price_not_eligible"), "TRADE_OUTCOME"),
    ("trade quantity not conserved", lambda r: r["runs"]["one-sided-saturation"]["touch"]["tradeOutcomes"][1].update(
        unfilled=0), "TRADE_QUANTITY"),
    ("expired quote omitted", lambda r: r["runs"]["delayed-price-jump"]["touch"]["tradeOutcomes"][1].update(
        quotesExpiredBeforeTrade=[]), "TRADE_EXPIRIES"),
    ("non-zero cash residual", lambda r: observed(r, "one-sided-saturation").update(
        cashConservationResidual=exact(Fraction(1, 100))), "CASH_RESIDUAL"),
    ("spread capture changed", lambda r: observed(r, "one-sided-saturation")["pnl"].update(
        spreadCapture=exact(Fraction(0))), "SPREAD_CAPTURE"),
    ("fill-rate denominator widened", lambda r: observed(r, "delayed-price-jump")["fillRate"].update(
        exact={"numerator": "1", "denominator": "7"}), "FILL_RATE"),
    ("all-refused fill rate given a denominator", lambda r: observed(r, "all-quotes-refused").update(
        fillRate=exact(Fraction(0))), "FILL_RATE"),
    ("drawdown changed", lambda r: observed(r, "delayed-price-jump")["tail"].update(
        maxMarkToMidDrawdown=exact(Fraction(0))), "TAIL_DRAWDOWN"),
    ("self-cross refusal without a crossed quote", lambda r: quote(r, "delayed-price-jump", "touch-q3").update(
        price=exact(Fraction(9000, 100))), "SELF_CROSS_REFUSAL"),
    ("quote posted at the horizon", lambda r: quote(r, "post-horizon-stale-fill", "touch-q4").update(
        postedAt=exact(Fraction(2))), "QUOTE_SCHEDULE"),
    ("float-only amount", lambda r: observed(r, "delayed-price-jump")["finalCash"].pop("exact"), "NON_EXACT_VALUE"),
    ("unreduced exact amount", lambda r: observed(r, "delayed-price-jump")["finalCash"].update(
        exact={"numerator": "4046", "denominator": "40"}), "NON_EXACT_VALUE"),
)


class GFM65LedgerReadbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protocol, cls.result = readback.load_sources()
        cls.report = readback.readback(cls.protocol, cls.result)

    def test_readback_matches_committed_output(self):
        self.assertEqual(readback.render(self.report), readback.OUTPUT.read_text())
        self.assertEqual(readback.main([]), 0)

    def test_all_ten_runs_reconcile_exactly(self):
        totals = self.report["totals"]
        self.assertEqual((totals["runs"], totals["cases"], totals["mismatches"]), (10, 5, 0))
        self.assertEqual((totals["fills"], totals["trades"], totals["quotes"]), (7, 22, 62))
        for run in self.report["runs"]:
            with self.subTest(case=run["caseId"], variant=run["variant"]):
                recomputed, retained = run["recomputed"], run["retained"]
                for key in retained:
                    self.assertEqual(recomputed[key], retained[key], key)
                self.assertEqual(recomputed["cashConservationResidual"], {"numerator": "0", "denominator": "1"})
                self.assertEqual(recomputed["inventoryConservationResidual"], 0)
                self.assertEqual(len(run["checks"]), 20)

    def test_independent_values_for_the_jump_touch_run(self):
        run = next(r for r in self.report["runs"] if (r["caseId"], r["variant"]) == ("delayed-price-jump", "touch"))
        values = run["recomputed"]
        # One ask fill of 1 at 101.15 with mid 105: cash +101.15, inventory -1, capture -3.85, final mark at 107.
        self.assertEqual(values["finalCash"], {"numerator": "2023", "denominator": "20"})
        self.assertEqual(values["finalInventory"], -1)
        self.assertEqual(values["spreadCapture"], {"numerator": "-77", "denominator": "20"})
        self.assertEqual(values["total"], {"numerator": "-117", "denominator": "20"})
        self.assertEqual(values["inventoryPnl"], {"numerator": "-2", "denominator": "1"})
        self.assertEqual(values["fillRateTerms"], {"filledQuantity": 1, "acceptedQuoteSize": 6})
        self.assertEqual([t["outcome"] for t in values["trades"]], ["filled", "price_not_eligible"])

    def test_fill_rate_terms_and_null_denominator_are_preserved(self):
        for run in self.report["runs"]:
            with self.subTest(case=run["caseId"], variant=run["variant"]):
                if run["caseId"] == "all-quotes-refused":
                    self.assertIsNone(run["retained"]["fillRate"])
                    self.assertIsNone(run["recomputed"]["fillRate"])
                    self.assertEqual(run["recomputed"]["fillRateTerms"]["acceptedQuoteSize"], 0)
                else:
                    terms = run["recomputed"]["fillRateTerms"]
                    rate = Fraction(terms["filledQuantity"], terms["acceptedQuoteSize"])
                    self.assertEqual(run["retained"]["fillRate"], {"numerator": str(rate.numerator),
                                                                   "denominator": str(rate.denominator)})

    def test_archived_diagnostics_are_carried_not_recomputed(self):
        for run in self.report["runs"]:
            source = observed(self.result, run["caseId"], run["variant"])["pnl"]
            self.assertEqual(run["carriedAsRecorded"]["adverseSelectionCost"], source["adverseSelectionCost"]["exact"])
            self.assertEqual(run["carriedAsRecorded"]["markoutsUnavailable"], source["markoutsUnavailable"])
        self.assertEqual(self.report["empiricalStatus"], "not_run")
        self.assertEqual(self.report["dataClass"], "synthetic")
        self.assertEqual((self.report["producerCalls"], self.report["auditCalls"], self.report["studyRunnerCalls"]), (0, 0, 0))
        self.assertEqual(self.report["unmeasured"], self.result["unmeasured"])

    def test_float_value_fields_are_never_read(self):
        scrambled = deepcopy(self.result)

        def scramble(node):
            if isinstance(node, dict):
                if "exact" in node and "value" in node:
                    node["value"] = -12345.0
                for child in node.values():
                    scramble(child)
            elif isinstance(node, list):
                for child in node:
                    scramble(child)

        scramble(scrambled)
        self.assertEqual(readback.readback(self.protocol, scrambled), self.report)

    def test_negative_controls_are_refused_with_named_reasons(self):
        for label, mutate, reason in NEGATIVE_CONTROLS:
            with self.subTest(label):
                altered = deepcopy(self.result)
                mutate(altered)
                with self.assertRaises(readback.ReadbackRefusal) as refusal:
                    readback.readback(self.protocol, altered)
                self.assertEqual(refusal.exception.reason, reason, str(refusal.exception))

    def test_digest_pin_mismatch_is_refused_before_parsing(self):
        data = readback.RESULT.read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            for name, content in (("result.json", data.replace(b'"2023"', b'"2024"', 1)), ("short.json", data + b" ")):
                with self.subTest(name):
                    path = Path(directory) / name
                    path.write_bytes(content)
                    with self.assertRaises(readback.ReadbackRefusal) as refusal:
                        readback.load_sources(readback.PROTOCOL, path)
                    self.assertEqual(refusal.exception.reason, "DIGEST_PIN_MISMATCH")
            protocol = Path(directory) / "protocol.json"
            protocol.write_bytes(readback.PROTOCOL.read_bytes().replace(b'"0.01"', b'"0.02"', 1))
            with self.assertRaises(readback.ReadbackRefusal) as refusal:
                readback.load_sources(protocol, readback.RESULT)
            self.assertEqual(refusal.exception.reason, "DIGEST_PIN_MISMATCH")

    def test_no_producer_audit_or_runner_import(self):
        tree = ast.parse(Path(readback.__file__).read_text())
        imported = {alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
        imported |= {node.module.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
        self.assertEqual(imported, {"argparse", "fractions", "hashlib", "json", "pathlib", "re", "sys"})
        script = ("import sys; sys.path.insert(0, sys.argv[1]); import gfm65_ledger_readback as m; "
                  "m.readback(*m.load_sources()); "
                  "print(sorted(k for k in sys.modules if k.startswith('gefi_quant') or k == 'market_making_paper_quoting'))")
        output = subprocess.run([sys.executable, "-I", "-c", script, str(Path(readback.__file__).parent)],
                                check=True, capture_output=True, text=True).stdout
        self.assertEqual(output.strip(), "[]")

    def test_retained_sources_are_unchanged(self):
        protocol, result = readback.load_sources()
        self.assertEqual(json.dumps(result, sort_keys=True), json.dumps(self.result, sort_keys=True))
        self.assertEqual(protocol["studyId"], self.report["sources"]["studyId"])


if __name__ == "__main__":
    unittest.main()
