"""The frozen hand study of sentiment-signal-1.1.0, and what is true of every signal (#184)."""
import copy
import json
import random
import unittest
from pathlib import Path

from gefi_quant import sentiment_signal as old
from gefi_quant.sentiment_signal_110 import comparable, sentiment_signal
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/news-signal-110-2026-12-28-inputs.json").read_text())
CASES = {case["id"]: case["input"] for case in SPEC["cases"]}
BASE = CASES["six_documents_and_three_companies"]


class NewsSignal110(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 27)

    def test_version_100_loses_the_opposite_report(self):
        case = CASES["opposite_signs"]
        self.assertEqual(len(old.sentiment_signal(case)["clusters"]), 1)
        self.assertEqual(len(sentiment_signal(case)["clusters"]), 2)

    def test_a_text_that_was_prepared_twice_stays_the_same(self):
        rng = random.Random(184)
        for _ in range(3000):
            text = "".join(rng.choice("aB5 0.,-+%()!–−“é\u0301\u200b/:$▲\n") for _ in range(rng.randint(1, 14)))
            with self.subTest(text=text):
                self.assertEqual(comparable(comparable(text)), comparable(text))

    def test_both_versions_agree_when_texts_have_words_only(self):
        rng, words = random.Random(72), ["alfa wins", "Alfa wins.", "beta loses", "gamma holds", "alfa, wins"]
        for _ in range(60):
            data = copy.deepcopy(BASE)
            for document in data["documents"]:
                for version in document["versions"]:
                    version["text"] = rng.choice(words)
            before, after = old.sentiment_signal(data), sentiment_signal(data)
            self.assertEqual([row["signalExact"] for row in before["signals"]], [row["signal"] for row in after["signals"]])
            self.assertEqual(before["labelAudit"], after["labelAudit"])

    def test_what_comes_later_never_changes_the_signal(self):
        data = copy.deepcopy(BASE)
        data["documents"][3]["versions"][1]["text"] = "Alfa wins a large order"
        data["documents"][5]["versions"][0]["text"] = "Something else"
        data["labels"][4].update(label="positive", score="1")
        self.assertEqual(sentiment_signal(data)["signals"], sentiment_signal(BASE)["signals"])

    def test_the_day_of_the_decision_comes_back_as_it_was_given(self):
        for day in ("0001-01-01T00:00:00Z", "0999-12-31T23:59:59Z", "2026-03-10T12:00:00Z", "9999-12-31T23:59:59Z"):
            self.assertEqual(sentiment_signal({**BASE, "decisionTime": day})["decisionTime"], day)


if __name__ == "__main__":
    unittest.main()
