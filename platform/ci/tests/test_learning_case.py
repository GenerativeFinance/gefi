"""The cash-timing lesson's answers, checked by the cash model and not by the page's own arithmetic (Refs #1532)."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services/quant-engine"))
from gefi_quant.cash import project_cash  # noqa: E402

LESSON = json.loads((ROOT / "apps/web/src/lib/m8/learning-case.json").read_text())


def project(case, bridge=None):
    dated = [(event["id"], event["date"], int(event["amountMinor"]) * (-1 if event["kind"] == "payment" else 1)) for event in case["events"]]
    if bridge:
        dated.append(("bridge", case["openingDate"], int(bridge)))
    events = [{"id": name, "date": date, "amountMinor": str(amount), "currency": LESSON["currency"]} for name, date, amount in dated]
    return project_cash({"currency": LESSON["currency"], "minorDigits": LESSON["minorDigits"], "startDate": case["openingDate"], "horizonMonths": 3,
                         "openingCashMinor": case["openingMinor"], "thresholdMinor": "0", "monthlyReceiptsMinor": "0", "monthlyPaymentsMinor": "0",
                         "growthPpm": 0, "collectionDelayDays": 0, "events": events})


class LearningCaseTests(unittest.TestCase):
    def test_the_model_finds_the_same_lowest_and_last_balance(self):
        for case in LESSON["cases"]:
            points = project(case)["points"]
            lowest = min(points, key=lambda point: int(point["closingMinor"]))
            self.assertEqual((lowest["closingMinor"], lowest["date"]), (case["expected"]["lowestMinor"], case["expected"]["lowestDate"]), case["id"])
            self.assertEqual(points[-1]["closingMinor"], case["expected"]["closingMinor"], case["id"])

    def test_the_needed_amount_is_enough_and_one_cent_less_is_not(self):
        for case in LESSON["cases"]:
            needed = int(case["expected"]["neededMinor"])
            for amount, short in ((needed, False), (needed - 1, True)):
                low = min(int(point["closingMinor"]) for point in project(case, str(amount) if amount else None)["points"])
                self.assertEqual(low < 0, short, f"{case['id']} with {amount}")


if __name__ == "__main__":
    unittest.main()
