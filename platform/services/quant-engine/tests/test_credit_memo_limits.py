"""GF-M77 input limits, limits met exactly, and gaps between figures, worked out by hand."""
import copy
from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.credit_memo_facts import credit_memo_facts
from gefi_quant.credit_memo_thresholds import LIMITATION, credit_memo_thresholds

YEAR = {"start": "2025-01-01", "end": "2025-12-31"}


def document(name="fs", **lines):
    return {"id": name, "version": "v1", "role": "financials", "period": dict(YEAR), "basis": "historical",
            "lines": [{"metric": k, "amountMinor": str(v)} for k, v in lines.items()]}


def check(name="sum", total="total", parts=(("a", 1), ("b", -1)), basis="historical"):
    return {"id": name, "basis": basis, "total": total, "components": [{"metric": m, "sign": s} for m, s in parts]}


def covenant(name="limit", comparison="max", threshold="3", **change):
    return {"id": name, "basis": "historical", "numerator": "debt", "denominator": "ebitda",
            "comparison": comparison, "threshold": threshold, **change}


def request(**change):
    return {"requestedAssurance": "none", "currency": "USD", "minorDigits": 2, "reportingPeriod": dict(YEAR),
            "documents": [document(total=700, a=1000, b=300, debt=600, ebitda=200)], "identities": [], "covenants": [],
            "ratioPlaces": 2, **change}


def by_id(result):
    return {f["id"]: f for f in result["groundingPayload"]["facts"]}


class CreditMemoLimitTests(unittest.TestCase):
    def refused(self, code, **change):
        with self.assertRaises(NumericalError) as raised:
            credit_memo_facts(request(**change))
        self.assertEqual(raised.exception.code, code)

    def test_documents(self):
        self.assertEqual(len(credit_memo_facts(request(documents=[document(f"d{i}", x=1) for i in range(32)]))["documents"]), 32)
        self.refused("DOCUMENT_LIMIT", documents=[document(f"d{i}", x=1) for i in range(33)])
        self.refused("DUPLICATE_DOCUMENT", documents=[document(x=1), document(y=2)])
        self.refused("DOCUMENT_ROLE", documents=[{**document(x=1), "role": "email"}])
        self.refused("LINE_LIMIT", documents=[document(**{f"m{i}": 1 for i in range(65)})])
        self.refused("DUPLICATE_LINE", documents=[{**document(), "lines": [{"metric": "x", "amountMinor": v} for v in "12"]}])
        with self.assertRaises(NumericalError):
            credit_memo_facts(request(minorDigits=7))

    def test_checks(self):
        self.refused("IDENTITY_LIMIT", identities=[check(f"c{i}") for i in range(33)])
        self.refused("IDENTITY_TERMS", identities=[check(), check()])
        self.refused("IDENTITY_TERMS", identities=[check(basis="budget")])
        self.refused("IDENTITY_COMPONENTS", identities=[check(parts=[("a", 1)] * 33)])
        self.assertEqual(len(credit_memo_facts(request(identities=[check(f"c{i}") for i in range(32)]))["identities"]), 32)

    def test_missing_part_makes_the_check_unavailable(self):
        # Without its missing part the check would look right: 700 = 700.
        r = credit_memo_facts(request(identities=[check(parts=[("total", 1), ("tax", 1)])]))
        self.assertEqual(r["identities"], [{"id": "sum", "status": "unavailable",
                                            "missing": [{"metric": "tax", "reason": "metric_unavailable"}]}])
        self.assertEqual(r["reconciliationStatus"], "unavailable")

    def test_opposite_gaps_do_not_cancel(self):
        # 700 - 600 = 100 and 200 - 300 = -100, so the total gap is 200, which is 2.00.
        r = credit_memo_facts(request(identities=[check("over", "total", [("debt", 1)]), check("under", "ebitda", [("b", 1)])]))
        self.assertEqual([x["residualMinor"] for x in r["identities"]], ["100", "-100"])
        self.assertEqual((r["reconciliationStatus"], by_id(r)["reconciliation-residual"]["value"]), ("failed", "2"))

    def test_nothing_is_reconciled_without_checks(self):
        self.assertEqual(credit_memo_facts(request())["reconciliationStatus"], "unavailable")

    def test_covenant_terms(self):
        self.assertEqual(len(credit_memo_facts(request(covenants=[covenant(f"c{i}") for i in range(32)]))["covenants"]), 32)
        self.refused("COVENANT_LIMIT", covenants=[covenant(f"c{i}") for i in range(33)])
        for rows in ([covenant(), covenant()], [covenant(comparison="about")], [covenant(basis="budget")]):
            self.refused("COVENANT_TERMS", covenants=rows)

    def test_ratio_exactly_at_the_limit_passes(self):
        # 600 / 200 = 3.
        r = credit_memo_facts(request(covenants=[covenant("top"), covenant("bottom", "min")]))
        self.assertEqual([x["status"] for x in r["covenants"]], ["passed", "passed"])
        r = credit_memo_facts(request(covenants=[covenant("top", threshold="2.99"), covenant("bottom", "min", "3.01")]))
        self.assertEqual([x["status"] for x in r["covenants"]], ["breached", "breached"])

    def test_zero_denominator(self):
        r = credit_memo_facts(request(documents=[document(debt=600, ebitda=0)], covenants=[covenant()]))
        self.assertEqual(r["covenants"], [{"id": "limit", "status": "undetermined", "reason": "nonpositive_denominator"}])

    def test_headroom_says_when_it_is_rounded(self):
        # The ratio is exactly 3. The room under 3.125 is 0.125, which becomes 0.12 with two decimals.
        fact = by_id(credit_memo_facts(request(covenants=[covenant(threshold="3.125")])))["covenant-limit-headroom"]
        self.assertEqual((fact["value"], fact["qualifiers"]), ("0.12", ["rounded_half_even_2dp"]))

    def test_added_limits_keep_their_terms(self):
        c = request(documents=[{**document(debt=600, ebitda=200), "basis": "forecast"}], covenants=[covenant(basis="forecast")])
        r = credit_memo_thresholds(c)
        self.assertIn("test_basis_forecast", by_id(r)["covenant-limit-limit"]["qualifiers"])
        self.assertIn(LIMITATION, r["groundingPayload"]["limitations"])
        before = copy.deepcopy(r["suppliedCovenantDefinitions"])
        c["covenants"][0]["threshold"] = "9"
        self.assertEqual(r["suppliedCovenantDefinitions"], before)
        self.assertEqual(Fraction(before[0]["threshold"]), 3)


if __name__ == "__main__":
    unittest.main()
