"""reversal-detector-1.1.0: bars without a full outcome window are not scored (#166)."""

import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.reversal_detector import reversal_detector as detector_100
from gefi_quant.reversal_detector_110 import reversal_detector
from test_reversal_detector import config, zigzag


def cut(bars, start=36, end=None):
    """The first bars of a zigzag that turns every 6 bars; the signals are right at every turn (0.9)."""
    c = config(zigzag())
    for key in ("prices", "regimes", "signals"):
        c[key] = c[key][:bars]
    c["partitions"] = [{"id": "train", "role": "train", "start": 0, "end": 24},
                       {"id": "test", "role": "test", "start": start, "end": end or bars}]
    return c


def scores(result):
    overall = result["evaluation"]["overall"]
    return overall["precision"], overall["recall"], round(result["evaluation"]["brierScore"], 12)


class FullWindowTests(unittest.TestCase):
    def test_an_open_outcome_is_not_a_wrong_signal(self):
        # 44 bars end one bar after the peak at 42. Its fall of 3% is still to come.
        self.assertEqual(detector_100(cut(44))["evaluation"]["overall"]["precision"], 0.5)
        found = reversal_detector(cut(44))
        # Bars 36 and 37 have all 6 later bars: the right signal at 36 (0.9) and "no turn" at 37 (0.1).
        self.assertEqual(scores(found), (1, 1, 0.01))
        self.assertEqual((found["modelVersion"], found["scoredBars"]), ("reversal-detector-1.1.0", 2))
        self.assertEqual(found["resolvedWindow"],
                         {"firstBar": 3, "lastBar": 37, "unresolvedBarsByPartition": {"train": 3, "test": 6}})
        test = found["partitions"][1]
        self.assertEqual((test["start"], test["end"], test["usableBars"], test["unresolvedBars"]), (36, 44, 2, 6))

    def test_an_early_answer_is_left_out_too(self):
        # 47 bars: the peak at 42 is confirmed at 46, but its window ends at 48.
        self.assertIn(42, [label["bar"] for label in detector_100(cut(47))["labels"]])
        self.assertEqual(reversal_detector(cut(47))["evaluation"]["overall"]["turningPoints"], 1)
        # With 49 bars the window is complete.
        self.assertEqual(reversal_detector(cut(49))["evaluation"]["overall"]["turningPoints"], 2)

    def test_full_windows_change_nothing(self):
        c = cut(72, end=60)
        c["partitions"][0]["start"] = 3
        old, new = detector_100(c), reversal_detector(c)
        self.assertEqual(new["resolvedWindow"]["unresolvedBarsByPartition"], {"train": 0, "test": 0})
        for p in new["partitions"]:
            self.assertEqual(p.pop("unresolvedBars"), 0)
        for key in set(old) - {"modelVersion", "configurationSha256"}:
            self.assertEqual(new[key], old[key], key)

    def test_the_first_bars_do_not_lower_the_base_rate(self):
        # Of the training bars 0 to 23, 3 to 23 have 3 earlier bars; test windows (from 33) purge 27 and later.
        # Features need 4 earlier bars, so 20 bars count, with turns at 6, 12 and 18.
        self.assertEqual(reversal_detector(cut(72))["trainingBaseRate"], 3 / 20)
        c = cut(72)
        c["features"]["lookbackBars"] = 2
        self.assertEqual((detector_100(c)["trainingBaseRate"], reversal_detector(c)["trainingBaseRate"]), (3 / 22, 3 / 21))

    def test_nothing_left_to_score(self):
        found = reversal_detector(cut(44, start=38))
        self.assertEqual((found["computationStatus"], found["evaluation"]), ("unavailable_no_resolved_bars", None))
        self.assertEqual(found["resolvedWindow"]["unresolvedBarsByPartition"]["test"], 6)
        self.assertNotIn("scoredBars", found)

    def test_a_partition_without_a_full_window_is_still_listed(self):
        c = cut(72, end=60)
        c["partitions"].append({"id": "late", "role": "test", "start": 66, "end": 72})
        late = reversal_detector(c)["partitions"][2]
        self.assertEqual(late, {"id": "late", "role": "test", "start": 66, "end": 72, "usableBars": 0, "purgedBars": 0,
                                "embargoedBars": 0, "unresolvedBars": 6})

    def test_requests(self):
        c = cut(72)
        before = copy.deepcopy(c)
        reversal_detector(c)
        self.assertEqual(c, before)
        found = reversal_detector({**c, "requestedAssurance": "proof_required"})
        self.assertEqual((found["code"], found["modelVersion"]), ("UNSUPPORTED_CAPABILITY", "reversal-detector-1.1.0"))
        c["partitions"][0]["end"] = 40
        with self.assertRaises(NumericalError) as caught:
            reversal_detector(c)
        self.assertEqual(caught.exception.code, "PARTITION_OVERLAP")


if __name__ == "__main__":
    unittest.main()
