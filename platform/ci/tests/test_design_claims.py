"""#1290: the design-source claim lint and the shared phrase list.

Reads ci/claim-phrases.json, ci/design-claims-exceptions.json and platform/docs/design as text; builds nothing
and makes no network calls. A pass means no new phrase match outside the listed historical exceptions; it is
not a review of the boards, and prompt text that quotes the must-not-show list stays checked by hand.
"""
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import design_claims as d

ALL = json.loads(d.PHRASES.read_text(encoding="utf-8"))["phrases"]
EXCEPTIONS = d.load_exceptions()
# Merged counts (14 Dec 2026). They may only fall: lower them when a board is revised.
PINNED_LINES = 1644
PINNED_PHRASE_HITS = 1728


class PhraseList(unittest.TestCase):
    def test_every_pattern_compiles_under_python_re(self):
        for entry in ALL:
            flags = re.IGNORECASE if "i" in entry["flags"] else 0
            re.compile(entry["pattern"], flags)
            if entry.get("unless"):
                re.compile(entry["unless"], flags)

    def test_one_list_read_by_both_lints(self):
        web_test = (d.PLATFORM / "apps/web/src/lib/site/claims-register.test.mjs").read_text(encoding="utf-8")
        scanner = (d.PLATFORM / "apps/web/scripts/claims-scan.mjs").read_text(encoding="utf-8")
        self.assertIn("ci/claim-phrases.json", scanner)
        self.assertIn("PHRASES_PATH", web_test)
        self.assertEqual(d.PHRASES, d.PLATFORM / "ci/claim-phrases.json")
        self.assertEqual(sorted(p.name for p in (d.PLATFORM / "ci").glob("*phrase*.json")), ["claim-phrases.json"])


EXAMPLES = json.loads((Path(__file__).resolve().parent / "fixtures/claim-phrase-examples.json").read_text(encoding="utf-8"))["examples"]


def single(entry):
    flags = re.IGNORECASE if "i" in entry["flags"] else 0
    unless = re.compile(entry["unless"], flags) if entry.get("unless") else None
    return [d.Phrase(entry["id"], entry["category"], re.compile(entry["pattern"], flags), unless)]


class PhraseExamples(unittest.TestCase):
    """Every entry, whatever its scope, flags its example and lets its near-miss through (same file as the JS test)."""

    def test_every_entry_has_an_example_and_a_near_miss(self):
        self.assertEqual(sorted(EXAMPLES), sorted(e["id"] for e in ALL))
        for entry in ALL:
            ex = EXAMPLES[entry["id"]]
            self.assertTrue(ex["match"] and ex["nearMiss"], entry["id"])

    def test_each_example_matches_and_each_near_miss_does_not(self):
        for entry in ALL:
            phrases, ex = single(entry), EXAMPLES[entry["id"]]
            for text in ex["match"]:
                self.assertTrue(d.scan_text(text, "x.md", phrases), f"{entry['id']} must flag: {text}")
            for text in ex["nearMiss"]:
                self.assertEqual(d.scan_text(text, "x.md", phrases), [], f"{entry['id']} must not flag: {text}")

    def test_an_unless_pattern_is_exercised_by_a_near_miss(self):
        for entry in ALL:
            if not entry.get("unless"):
                continue
            flags = re.IGNORECASE if "i" in entry["flags"] else 0
            raw = re.compile(entry["pattern"], flags)
            self.assertTrue(any(raw.search(t) for t in EXAMPLES[entry["id"]]["nearMiss"]),
                            f"{entry['id']}: no near-miss reaches its unless pattern")


class DesignLint(unittest.TestCase):
    def lint(self, text, file="docs/design/g11-workbench/fixture.md", traced=None):
        return d.scan_text(text, file, d.load_phrases(), traced, skip_prohibitions=True)

    def test_the_tree_passes_with_only_listed_exceptions(self):
        new, stale = d.check([d.DESIGN], d.load_phrases(), EXCEPTIONS, d.traced_cells())
        self.assertEqual([f"{h.file}:{h.line} [{h.phrase}] {h.match}" for h in new], [])
        self.assertEqual(stale, [])

    def test_exceptions_only_shrink_and_stay_in_their_folder(self):
        lines = EXCEPTIONS["lines"]
        self.assertLessEqual(len(lines), PINNED_LINES)
        self.assertLessEqual(sum(len(e["phrases"]) for e in lines), PINNED_PHRASE_HITS)
        self.assertEqual(EXCEPTIONS["folders"], ["docs/design/g01-g10/"])
        for e in lines:
            self.assertTrue(e["file"].startswith("docs/design/g01-g10/"), e["file"])
            self.assertIn(e["reason"], EXCEPTIONS["reasons"])
            self.assertTrue(e["phrases"])
        self.assertEqual(len({(e["file"], e["sha256"]) for e in lines}), len(lines))

    def test_a_new_board_folder_has_no_exceptions(self):
        line = "SOC 2 Compliant"
        rel = "docs/design/g11-workbench/g11-status.md"
        fake = {**EXCEPTIONS, "lines": [{"file": rel, "sha256": d.line_digest(line), "phrases": ["cert-compliant", "cert-soc"], "reason": "historical-export"}]}
        new, _ = d.check_texts({rel: line}, d.load_phrases(), fake, set())
        self.assertEqual(sorted(h.phrase for h in new), ["cert-compliant", "cert-soc"])

    def test_the_pdf_badge_row_fails_naming_each_phrase(self):
        hits = self.lint("SSL Secured / SOC 2 Compliant / GDPR Ready / ISO 27001 / 99.9% SLA")
        self.assertEqual(sorted({h.phrase for h in hits}),
                         ["cert-compliant", "cert-gdpr-ready", "cert-iso", "cert-soc", "cert-ssl-secured", "percentage-design", "sla-uptime"])

    def test_pdf_categories_fail(self):
        cases = {
            "Trusted by 10,000+ users": {"count-trusted-by", "count-users"},
            "Sharpe 1.8 over the backtest": {"perf-metric"},
            "Your data never leaves your perimeter": {"perimeter"},
            "Every run is anchored audit with a Merkle root": {"audit-merkle"},
            "Result written to audit log for RUN-2291": {"audit-written"},
            "Pro plan $99/mo": {"price"},
            "Real-time portfolio view": {"realtime"},
            "Most popular model": {"popularity"},
            "Verified": {"verified-badge"},
            "Proof verified": {"proof-wording", "verified-badge"},
            "Status: BETA": {"ga-beta"},
            "Credit risk: high-risk": {"risk-chip"},
            "AI confidence score 0.92": {"ai-confidence"},
        }
        for text, expected in cases.items():
            self.assertTrue(expected <= {h.phrase for h in self.lint(text)}, text)

    def test_differential_privacy_figures_fail_in_a_secondary_panel(self):
        panel = "| Secondary panel · Privacy | ε = 1.2 · 14 participants · federated round FED-03 |"
        self.assertEqual(sorted({h.phrase for h in self.lint(panel)}), ["dp-epsilon", "dp-participants", "federation"])

    def test_a_prohibition_list_is_not_a_claim(self):
        line = ("- Must not show: fabricated verification; SLA, uptime or latency figures; "
                "\"real-time\" or \"live\"; federation or FZKML on a board.")
        self.assertEqual([h.phrase for h in self.lint(line)], [])
        wrapped = "- Must not show: fabricated verification;\n  SLA, uptime or latency figures; \"real-time\" or \"live\"."
        self.assertEqual([h.phrase for h in self.lint(wrapped)], [])
        self.assertEqual(sorted(h.phrase for h in self.lint("Boards must not show a live SLA.")), ["live", "sla-uptime"])

    def test_negating_and_bounded_lines_pass(self):
        for text in [
            "Federation search finds nothing: no federated network exists.",
            "Written to audit log RUN-2291 · EVT-0042",
            "No live feed; real-time data is unavailable.",
            "Verification reads Not integrated or Simulated pass.",
            "GeFi is not certified.",
        ]:
            self.assertEqual([h.phrase for h in self.lint(text)], [], text)

    def test_a_generated_data_file_figure_is_the_record_not_a_board_claim(self):
        hits = self.lint('{"rule": "Ownership above 100%"}', file="docs/design/g11-workbench/data/northwind-vc.inputs.json")
        self.assertEqual([h.phrase for h in hits], [])
        self.assertEqual([h.phrase for h in self.lint("Ownership above 100%")], ["percentage-design"])

    def test_only_a_whole_listed_table_cell_on_its_own_board_is_traced(self):
        board = "docs/design/g11-workbench/fixture.md"
        figures = ["percentage-design"]
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            data = folder / "fixture.figures.json"
            data.write_text(json.dumps({"board": board, "cells": ["33.7% (100/297)", "USD 1,200.00", "More than 100% ownership"]}), encoding="utf-8")
            (folder / "DIGESTS.sha256").write_text(f"{hashlib.sha256(data.read_bytes()).hexdigest()}  fixture.figures.json\n", encoding="utf-8")
            traced = d.traced_cells(folder)
            row = "| Needed at exit | 33.7% (100/297) | USD 1,200.00 | More than 100% ownership |"
            self.assertEqual([h.phrase for h in self.lint(row, board, traced)], [])
            self.assertEqual(sorted({h.phrase for h in self.lint(row, "docs/design/g11-workbench/other.md", traced)}), ["percentage-design", "price"])
            for text in ("| Growth | 33.7% uplift |", "33.7% (100/297)", "33.7% uplift", "| Model | 100% accurate results |", "GeFi is 100% secure."):
                self.assertEqual([h.phrase for h in self.lint(text, board, traced)], figures, text)
            for text in ("| Plan | $1,200 per month |", "USD 1,200.00 per month", "| Plan | USD 1,200.00 per month |"):
                self.assertEqual({h.phrase for h in self.lint(text, board, traced)}, {"price"}, text)
            data.write_text(data.read_text(encoding="utf-8") + "\n", encoding="utf-8")
            self.assertEqual(d.traced_cells(folder), {}, "a changed file no longer traces anything")

    def test_figures_on_the_real_boards_do_not_excuse_claims(self):
        script = str(d.PLATFORM / "ci/design_claims.py")
        board = "docs/design/g11-workbench/g11-venture-round-pack.md"
        self.assertIn("33.7% (100/297)", d.traced_cells()[board])
        for text in ("100% accurate results", "GeFi is 100% secure.", "$20 per month", "33.7% uplift"):
            self.assertTrue(self.lint(text, board, d.traced_cells()), text)
            self.assertEqual(subprocess.run([sys.executable, script, "--stdin"], input=text, capture_output=True, text=True).returncode, 1, text)

    def test_stdin_reports_prompt_quotations_and_says_they_are_checked_by_hand(self):
        script = str(d.PLATFORM / "ci/design_claims.py")
        prompt = "Must not appear: certification badges such as SOC 2, ISO 27001; SLA or uptime figures; real-time or live."
        bad = subprocess.run([sys.executable, script, "--stdin"], input=prompt, capture_output=True, text=True)
        self.assertEqual(bad.returncode, 1)
        for phrase in ("cert-soc", "cert-iso", "sla-uptime", "realtime"):
            self.assertIn(f"[{phrase}]", bad.stdout)
        self.assertIn("checked by hand", bad.stdout)
        ok = subprocess.run([sys.executable, script, "--stdin"], input="Outcome chip: Experiment failed.", capture_output=True, text=True)
        self.assertEqual(ok.returncode, 0, ok.stdout)


if __name__ == "__main__":
    unittest.main()
