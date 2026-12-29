"""GF-M55 1.2.0: the frozen hand study, the latest period, and agreement with 1.1.0 where numbers come out in order (#167)."""
import copy
from datetime import date, timedelta
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.macro_signal_110 import macro_signal as macro_110
from gefi_quant.macro_signal_120 import macro_signal
from reference_study import execute

SPEC = json.loads((Path(__file__).parent / "reference_studies/macro-signal-120-2026-12-28-inputs.json").read_text())
CASES = {case["id"]: case["input"] for case in SPEC["cases"]}


def history(seed, months=18):
    """Three series, each number published in order, with later changes."""
    rng, data = random.Random(seed), copy.deepcopy(CASES["two_numbers_in_one_theme"])
    data["releases"], data["consensus"], data["events"] = [], [], []
    number = lambda low, high: str(rng.randint(low, high) / 10)
    for month in range(months):
        start = date(2020 + month // 12, month % 12 + 1, 1)
        for place, row in enumerate(data["series"]):
            out, period = start + timedelta(35 + 5 * place + rng.randint(0, 4)), f"{start:%Y-%m}"
            data["consensus"].append({"series": row["id"], "period": period, "value": number(-30, 30), "snapshotOn": str(out - timedelta(1))})
            data["releases"] += [{"series": row["id"], "period": period, "value": number(-30, 30), "publishedOn": str(out + timedelta(20 * k))} for k in range(rng.randint(1, 3))]
        signal = start + timedelta(rng.randint(0, 27))
        data["events"].append({"id": f"e{month}", "signalOn": str(signal), "tradeOn": str(signal + timedelta(1)), "forwardReturns": {k: str(rng.randint(-50, 50) / 1000) for k in ("dollar", "bonds", "shares")}})
    rng.shuffle(data["releases"])
    return data


class MacroSignal120(unittest.TestCase):
    def close(self, a, b, path=""):
        if isinstance(a, dict):
            self.assertEqual(set(a), set(b), path)
            for key in a:
                self.close(a[key], b[key], f"{path}.{key}")
        elif isinstance(a, list):
            self.assertEqual(len(a), len(b), path)
            for i, (x, y) in enumerate(zip(a, b)):
                self.close(x, y, f"{path}.{i}")
        elif isinstance(a, float):
            self.assertAlmostEqual(a, b, delta=1e-12, msg=path)
        elif path != ".modelVersion":
            self.assertEqual(a, b, path)

    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(SPEC)), 17)

    def test_agrees_with_1_1_0_when_numbers_come_out_in_order(self):
        for seed in range(25):
            self.close(macro_110(history(seed)), macro_signal(history(seed)))

    def test_1_1_0_follows_a_late_old_number_and_1_2_0_does_not(self):
        data = CASES["a_late_number_for_an_older_month"]
        used = [run(copy.deepcopy(data))["events"][0]["inputsUsed"][0] for run in (macro_110, macro_signal)]
        self.assertEqual([(row["period"], round(row["standardisedSurprise"], 9)) for row in used], [("2025-01", 2.0), ("2025-02", -2.0)])

    def test_numbers_from_after_a_signal_change_nothing_before(self):
        for seed in range(10):
            data = history(seed)
            last = data["events"][8]["signalOn"]
            short = {**data, "events": data["events"][:9], "releases": [row for row in data["releases"] if row["publishedOn"] <= last]}
            self.assertEqual(macro_signal(short)["events"], macro_signal(data)["events"][:9])

    def test_the_order_of_the_lists_changes_nothing(self):
        data, other = history(3), history(3)
        other["releases"].reverse()
        other["consensus"].reverse()
        self.assertEqual(macro_signal(data)["events"], macro_signal(other)["events"])

    def test_an_expected_number_in_another_format_is_refused(self):
        data = copy.deepcopy(CASES["two_surprises"])
        data["consensus"].append({**data["consensus"][0], "period": "Jan-2025"})
        with self.assertRaisesRegex(NumericalError, "PERIOD_FORMAT"):
            macro_signal(data)


if __name__ == "__main__":
    unittest.main()
