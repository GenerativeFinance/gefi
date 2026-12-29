"""The frozen hand study of filing-sentiment-1.1.0, and rules that hold for any text (#116)."""
import copy
import json
import random
import time
import unittest
from pathlib import Path

from gefi_quant.filing_sentiment import analyse_filing as analyse_filing_100
from gefi_quant.filing_sentiment_110 import analyse_filing
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/filing-language-110-2026-12-28-inputs.json").read_text())
BASE = SPEC["cases"][0]["input"]


def said(text):
    data = copy.deepcopy(BASE)
    data["filing"]["sections"][0]["text"] = text
    return data


class FilingLanguageHandStudy(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 27)

    def test_every_counted_term_lies_in_one_sentence(self):
        rng = random.Random(116)
        parts = ["gains", "loss", "may", "we", "expect", "not", "claim", "$3.5", "U.S.", ".", "!", "\n\n", "\n", "\u201d", "record", "profit", "warning", "\u00e9t\u00e9"]
        for _ in range(300):
            text = " ".join(rng.choices(parts, k=rng.randint(1, 40)))
            result = analyse_filing(said(text))
            evidence = {(hit["start"], hit["end"], hit["category"]) for span in result["spans"] for hit in span["evidence"]}
            with self.subTest(text=text):
                self.assertTrue(all(text[item["start"]:item["end"]] == item["quote"] for span in result["spans"] for item in (span, *span["evidence"])))
                self.assertTrue(all(span["start"] <= hit["start"] < hit["end"] <= span["end"] for span in result["spans"] for hit in span["evidence"]))
                counts = result["aggregates"]["termCounts"]
                for key in ("uncertainty", "litigious", "forward_looking"):
                    self.assertEqual(sum(category == key for _, _, category in evidence), counts[key])

    def test_one_plain_sentence_gives_the_counts_of_1_0_0(self):
        rng = random.Random(3)
        for _ in range(200):
            text = " ".join(rng.choices(["gains", "loss", "may", "we", "expect", "not", "claim", "sales", "record", "profit", "warning"], k=rng.randint(1, 30))) + "."
            old, new = analyse_filing_100(said(text)), analyse_filing(said(text))
            with self.subTest(text=text):
                self.assertEqual({key for key in old if old[key] != new[key]}, {"modelVersion"})

    def test_the_longest_texts_take_little_time(self):
        for text in ("." * 32768, "\n " * 16384, ".\"" * 16384, "loss. " * 5461, "we " * 10922):
            started = time.monotonic()
            analyse_filing(said(text))
            with self.subTest(text=text[:6]):
                self.assertLess(time.monotonic() - started, 5)

    def test_an_empty_section_is_left_out(self):
        for text in ("", " \n "):
            self.assertEqual(analyse_filing(said(text))["sections"][0]["reason"], "EMPTY_TEXT")


if __name__ == "__main__":
    unittest.main()
