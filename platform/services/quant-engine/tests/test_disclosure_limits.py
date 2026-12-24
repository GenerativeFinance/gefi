"""GF-M80 added and removed figures, signs, directions and limits, worked out by hand."""
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.disclosure_facts import disclosure_facts

FY25, FY26 = ({"start": f"{y}-01-01", "end": f"{y}-12-31"} for y in (2025, 2026))


def version(name, period, supersedes=None, status="approved", **lines):
    return {"versionId": name, "period": dict(period), "status": status, "supersedes": supersedes,
            "lines": [{"metric": k, "amountMinor": str(v)} for k, v in lines.items()]}


def paragraph(name="p", text="Revenue was 1.00.", **stated):
    return {"id": name, "text": text, "statedQuantities": [{"metric": k, "amountMinor": str(v)} for k, v in stated.items()]}


def request(prior=None, current=None, extra=(), paragraphs=None, **change):
    return {"requestedAssurance": "none", "currency": "USD", "minorDigits": 2, "currentPeriod": dict(FY26), "priorPeriod": dict(FY25),
            "financials": [version("old", FY25, **(prior or {"sales": 100})), version("new", FY26, **(current or {"sales": 150})), *extra],
            "priorFiling": {"id": "filing", "period": dict(FY25), "paragraphs": paragraphs or [paragraph()]}, "places": 2, **change}


def by_id(result, key="financialsPayload"):
    return {f["id"]: f for f in result[key]["facts"]}


class DisclosureLimitTests(unittest.TestCase):
    def refused(self, code, body):
        with self.assertRaises(NumericalError) as raised:
            disclosure_facts(body)
        self.assertEqual(raised.exception.code, code)

    def test_versions(self):
        drafts = [version(f"d{i}", FY26, status="draft", sales=1) for i in range(31)]
        self.assertEqual(len(disclosure_facts(request(extra=drafts[:30]))["ignoredDraftVersionIds"]), 30)
        self.refused("VERSION_LIMIT", request(extra=drafts))
        self.refused("VERSION_TERMS", request(extra=[version("new", FY26, sales=1)]))
        self.refused("VERSION_TERMS", request(extra=[version("x", FY26, status="final", sales=1)]))
        self.refused("LINE_LIMIT", request(current={f"m{i}": 1 for i in range(65)}))
        twice = request()
        twice["financials"][1]["lines"] *= 2
        self.refused("DUPLICATE_LINE", twice)
        with self.assertRaises(NumericalError):
            disclosure_facts(request(minorDigits=7))

    def test_periods(self):
        self.refused("PRIOR_PERIOD_ORDER", request(currentPeriod={"start": "2025-12-31", "end": "2026-12-31"}))
        self.refused("FINANCIAL_PERIOD_MISMATCH",
                     request(extra=[version("older", {"start": "2024-01-01", "end": "2024-12-31"}, sales=1)]))

    def test_restatement_adds_and_removes_figures(self):
        c = request()
        c["financials"][1:2] = [version("new", FY26, sales=150, fees=7), version("newer", FY26, "new", sales=150, tax=9)]
        r = disclosure_facts(c)
        self.assertEqual([(x["metric"], x["supersededMinor"], x["currentMinor"]) for x in r["restatements"]],
                         [("fees", "7", None), ("tax", None, "9")])
        f = by_id(r)
        self.assertEqual((f["restated-current-fees"]["missingReason"], f["restated-current-tax"]["missingReason"]),
                         ("line_removed", "line_added"))

    def test_figures_in_only_one_period(self):
        r = disclosure_facts(request({"sales": 100, "rent": 5}, {"sales": 150, "tax": 9}))
        self.assertEqual({x["metric"]: x.get("reason") for x in r["changes"]},
                         {"sales": None, "rent": "metric_absent_in_current_period", "tax": "metric_absent_in_prior_period"})

    def test_directions_and_percentages(self):
        r = disclosure_facts(request({"flat": 100, "fall": 200, "loss": -100, "turn": 100},
                                     {"flat": 100, "fall": 150, "loss": 50, "turn": -50}))
        rows = {x["metric"]: x for x in r["changes"]}
        self.assertEqual({k: (v["deltaMinor"], v["direction"]) for k, v in rows.items()},
                         {"flat": ("0", "unchanged"), "fall": ("-50", "decrease"), "loss": ("150", "increase"), "turn": ("-150", "decrease")})
        self.assertEqual(rows["fall"]["relativePercent"], {"numerator": "-25", "denominator": "1"})
        f = by_id(r)
        for name in ("loss", "turn"):
            self.assertIsNone(rows[name]["relativePercent"])
            self.assertEqual(f[f"change-pct-{name}"]["missingReason"], "sign_change_or_negative_baseline")

    def test_paragraphs(self):
        self.assertEqual(len(disclosure_facts(request(paragraphs=[paragraph(f"p{i}") for i in range(128)]))["paragraphs"]), 128)
        self.refused("PARAGRAPH_LIMIT", request(paragraphs=[paragraph(f"p{i}") for i in range(129)]))
        self.refused("PARAGRAPH_TERMS", request(paragraphs=[paragraph(), paragraph()]))
        self.assertEqual(len(disclosure_facts(request(paragraphs=[paragraph(text="x" * 8192)]))["paragraphs"]), 1)
        self.refused("PARAGRAPH_TERMS", request(paragraphs=[paragraph(text="x" * 8193)]))
        self.refused("QUANTITY_LIMIT", request(paragraphs=[paragraph(**{f"m{i}": 1 for i in range(17)})]))
        twice = paragraph(sales=100)
        twice["statedQuantities"] *= 2
        self.refused("DUPLICATE_QUANTITY", request(paragraphs=[twice]))

    def test_stated_figure_that_no_longer_exists(self):
        r = disclosure_facts(request(paragraphs=[paragraph(sales=100, grants=4)]))
        self.assertEqual([(q["metric"], q["status"]) for q in r["paragraphs"][0]["quantities"]],
                         [("sales", "agrees"), ("grants", "metric_unavailable")])
        self.assertEqual(by_id(r, "priorFilingPayload")["p-grants"]["severity"], "critical")


if __name__ == "__main__":
    unittest.main()
