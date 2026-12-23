"""Hand arithmetic for the dated funding requirement (#1560). Amounts are USD cents."""
from copy import deepcopy
from datetime import date
from fractions import Fraction
import json
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.project_funding_requirement import draft_brief, project_funding_requirement

K = 100_000  # one thousand dollars in cents


def event(identifier, when, amount, kind="payment", order=1, **changes):
    return {"id": identifier, "date": when, "order": order, "kind": kind, "amountMinor": str(amount),
            "state": "due" if kind == "payment" else "scheduled", "restriction": "unrestricted",
            "instrument": "operating", "sourceRef": f"src-{identifier}", **changes}


def facility(**changes):
    return {"id": "loan", "termsEvidenceId": "terms-v1", "effectiveDate": "2026-01-01", "maturityDate": "2028-01-01",
            "drawPolicy": "redrawable", "commitmentMinor": str(500 * K), "outstandingPrincipalMinor": "0",
            "cumulativeDrawsMinor": "0", "conditionsEvidenceId": "conditions-v1", "collateral": None, "fixedDrawFeeMinor": "0", **changes}


def draw(**changes):
    return {"facility": facility(), "requestDate": "2026-03-02", "settlementDelayDays": 0, "settlementOrder": 1,
            "annualRatePpm": 0, "interestPayments": [], "repayment": None, **changes}


def config(events, **changes):
    return {"projectId": "PRJ-1", "scenarioId": "base", "currency": "USD", "minorDigits": 2, "asOfDate": "2026-03-01",
            "endExclusive": "2027-03-01", "openingSettledCashMinor": "0", "openingCashEvidenceId": "bank-1", "floorMinor": "0",
            "events": events, "proposedDraw": draw(), "covenantTests": [], "indications": [], **changes}


def codes(result):
    return [row["code"] for row in result["unresolvedConditions"]]


FLAT = [event("a", "2026-04-01", 60 * K), event("b-in", "2026-05-01", 10 * K, "receipt"),
        event("b-out", "2026-05-01", 10 * K, order=2), event("c-in", "2026-06-01", 5 * K, "receipt"),
        event("c-out", "2026-06-01", 5 * K, order=2)]
DEEPENING = [event("a", "2026-04-01", 60 * K), event("b", "2026-05-01", 50 * K), event("c", "2026-06-01", 40 * K)]


class ProjectFundingRequirementTests(unittest.TestCase):
    def test_one_sixty_thousand_injection_clears_successive_deficits(self):
        result = project_funding_requirement(config(FLAT))
        standing = {row["eventId"]: int(row["outstandingMinor"]) for row in result["unfunded"]["deficits"]}
        self.assertEqual([standing[k] for k in ("a", "b-out", "c-out")], [60 * K] * 3)
        # The three balances describe one deficit. Their sum, 180,000, is not a requirement.
        self.assertEqual(result["unfunded"]["peakOutstandingMinor"], str(60 * K))
        self.assertEqual(result["unfunded"]["episodes"], [{"from": "2026-04-01", "curedOn": None, "peakMinor": str(60 * K), "observations": 5}])
        self.assertEqual(result["leastDraw"], {"principalMinor": str(60 * K), "unavailableReason": None})
        self.assertEqual(result["hypotheticalFundedSchedule"]["deficits"], [])

    def test_a_deepening_deficit_needs_its_peak(self):
        result = project_funding_requirement(config(DEEPENING))
        self.assertEqual([row["outstandingMinor"] for row in result["unfunded"]["deficits"]], [str(n * K) for n in (60, 110, 150)])
        self.assertEqual(result["leastDraw"]["principalMinor"], str(150 * K))

    def test_one_cent_below_the_minimum_leaves_one_cent(self):
        for events, last in ((FLAT, "a"), (DEEPENING, "c")):
            below = project_funding_requirement(config(events))["hypotheticalFundedSchedule"]["oneUnitLess"]
            self.assertEqual((below["firstDeficit"]["eventId"], below["firstDeficit"]["outstandingMinor"]), (last, "1"))

    def test_financing_costs_raise_the_requirement(self):
        # 60,000 due, 250 fee, 12% ACT/360 paid after 30 days (1%): P - 250 - 0.01 P >= 60,000 gives P >= 60,858.585...
        # In cents: 6,085,859 - 25,000 - ceil(60,858.59) = 6,000,000 exactly; 6,085,858 leaves 5,999,999.
        proposed = draw(facility=facility(fixedDrawFeeMinor="25000"), annualRatePpm=120_000,
                        interestPayments=[{"date": "2026-04-01", "order": 2}])
        result = project_funding_requirement(config([event("a", "2026-04-01", 60 * K)], proposedDraw=proposed))
        self.assertEqual(result["leastDraw"]["principalMinor"], "6085859")
        funded = result["hypotheticalFundedSchedule"]
        self.assertEqual((funded["financingCostsMinor"], funded["minimumBalanceMinor"]), ("85859", "0"))
        self.assertEqual(funded["oneUnitLess"]["firstDeficit"]["outstandingMinor"], "1")

    def test_settlement_delay_past_the_deficit_cannot_be_sized_away(self):
        for delay, reason in ((29, None), (30, None), (31, "deficit_before_draw_settles")):
            with self.subTest(delay=delay):
                # 2026-03-02 + 30 days is 2026-04-01, the payment date; the draw is ordered before the payment.
                result = project_funding_requirement(config([event("a", "2026-04-01", 60 * K, order=2)],
                                                            proposedDraw=draw(settlementDelayDays=delay)))
                self.assertEqual(result["leastDraw"]["unavailableReason"], reason)
        late = project_funding_requirement(config([event("a", "2026-04-01", 60 * K)],
                                                  proposedDraw=draw(settlementDelayDays=30, settlementOrder=2)))
        self.assertEqual(late["leastDraw"], {"principalMinor": None, "unavailableReason": "deficit_before_draw_settles"})
        self.assertIsNone(late["hypotheticalFundedSchedule"])
        self.assertEqual(late["status"], "requirement_unresolved")

    def test_draw_limit_is_compared_with_the_recalculated_requirement(self):
        for commitment, short in ((60 * K, "0"), (60 * K - 1, "1")):
            result = project_funding_requirement(config(FLAT, proposedDraw=draw(facility=facility(commitmentMinor=str(commitment)))))
            self.assertEqual(result["conditionalBorrowing"]["requestedDrawShortfallMinor"], short)
            self.assertEqual(codes(result), [] if short == "0" else ["draw_limit"])
            self.assertEqual(result["status"], "requirement_conditional" if short == "0" else "requirement_unresolved")

    def test_repaid_term_loan_and_expired_certificate_lend_nothing(self):
        repaid = facility(drawPolicy="non_redrawable", commitmentMinor=str(100 * K), cumulativeDrawsMinor=str(100 * K))
        expired = facility(collateral={"poolId": "p", "certificateEvidenceId": "cert", "effectiveDate": "2026-01-01",
                                       "expiresExclusive": "2026-03-02", "eligibleCollateralMinor": str(800 * K),
                                       "advanceRatePpm": 700_000, "reserveMinor": "0"})
        for loan, code in ((repaid, "draw_limit"), (expired, "collateral_certificate_not_current")):
            result = project_funding_requirement(config(FLAT, proposedDraw=draw(facility=loan)))
            self.assertEqual(result["conditionalBorrowing"]["drawablePrincipalMinor"], "0")
            self.assertIn(code, codes(result))

    def test_covenant_counts_the_draws_own_interest_and_its_date(self):
        # 60,000 at 12% for 30 days adds 600 (plus its own gross-up) of interest to 100,000 of service.
        proposed = draw(annualRatePpm=120_000, interestPayments=[{"date": "2026-04-01", "order": 2}])
        test = {"id": "q2", "testDate": "2026-06-30", "cfadsMinor": str(125 * K), "scheduledDebtServiceMinor": str(100 * K),
                "minimumPpm": 1_250_000, "termsEvidenceId": "covenant-v1"}
        events = [event("a", "2026-04-01", 60 * K)]
        without = project_funding_requirement(config(events, covenantTests=[test]))
        self.assertEqual(without["covenantTests"][0]["coverage"], {"numerator": "5", "denominator": "4"})
        self.assertEqual(without["covenantTests"][0]["status"], "met")
        with_interest = project_funding_requirement(config(events, proposedDraw=proposed, covenantTests=[test]))
        self.assertEqual(with_interest["leastDraw"]["principalMinor"], "6060607")  # ceil(6,000,000 / 0.99)
        self.assertEqual(with_interest["covenantTests"][0]["drawInterestMinor"], "60607")
        # The loan stays out after its one interest payment, so what accrues from there is also unresolved.
        self.assertEqual(codes(with_interest), ["interest_unpaid_at_horizon_end", "covenant_breach_after_draw"])
        # Interest paid on the test date belongs to that test, and only to that one.
        pair = [{**test, "id": "same-day", "testDate": "2026-04-01"}, test]
        rows = project_funding_requirement(config(events, proposedDraw=proposed, covenantTests=pair))["covenantTests"]
        self.assertEqual([row["drawInterestMinor"] for row in rows], ["60607", "0"])
        for when, code in (("2026-03-02", "covenant_breach_blocks_draw"), ("2026-03-03", "covenant_breach_after_draw")):
            early = {**test, "testDate": when, "cfadsMinor": str(125 * K - 1)}
            self.assertEqual(codes(project_funding_requirement(config(events, covenantTests=[early]))), [code])

    def test_repayment_inside_the_horizon_reopens_the_deficit(self):
        proposed = draw(repayment={"date": "2026-07-01", "order": 1})
        bridge = [event("a", "2026-04-01", 60 * K), event("in", "2026-06-01", 60 * K, "receipt")]
        self.assertEqual(project_funding_requirement(config(bridge, proposedDraw=proposed))["leastDraw"]["principalMinor"], str(60 * K))
        bridge[1]["amountMinor"] = str(60 * K - 1)
        self.assertEqual(project_funding_requirement(config(bridge, proposedDraw=proposed))["leastDraw"]["unavailableReason"],
                         "deficit_after_repayment")

    def test_covenant_counts_principal_repaid_in_its_window(self):
        # 60,000 of cash flow against 40,000 of other service is 1.5. With the 60,000 repayment it is 60/100 = 0.6.
        bridge = [event("a", "2026-04-01", 60 * K), event("in", "2026-06-01", 60 * K, "receipt")]
        tests = [{"id": f"t{when}", "testDate": when, "cfadsMinor": str(60 * K), "scheduledDebtServiceMinor": str(40 * K),
                  "minimumPpm": 1_250_000, "termsEvidenceId": "covenant-v1"} for when in ("2026-06-30", "2026-07-01", "2026-12-31")]
        proposed = draw(repayment={"date": "2026-07-01", "order": 1})
        result = project_funding_requirement(config(bridge, proposedDraw=proposed, covenantTests=tests))
        self.assertEqual([(row["coverage"], row["drawPrincipalMinor"], row["debtServiceMinor"], row["status"]) for row in result["covenantTests"]],
                         [({"numerator": "3", "denominator": "2"}, "0", str(40 * K), "met"),
                          ({"numerator": "3", "denominator": "5"}, str(60 * K), str(100 * K), "breach"),
                          ({"numerator": "3", "denominator": "2"}, "0", str(40 * K), "met")])
        self.assertEqual(codes(result), ["covenant_breach_after_draw"])
        self.assertFalse(draft_brief(result)["coverage"]["decisionReady"])

    def test_draw_outstanding_past_maturity_is_unresolved(self):
        # Left out until the horizon ends on 2027-03-01, or repaid on 2026-07-01. Maturity on that same day is in time.
        bridge = [event("a", "2026-04-01", 60 * K), event("in", "2026-06-01", 60 * K, "receipt")]
        repaid = {"date": "2026-07-01", "order": 1}
        for events, repayment, maturity, late in ((FLAT, None, "2027-02-28", True), (FLAT, None, "2027-03-01", False),
                                                  (bridge, repaid, "2026-06-30", True), (bridge, repaid, "2026-07-01", False)):
            with self.subTest(maturity=maturity):
                result = project_funding_requirement(config(events, proposedDraw=draw(facility=facility(maturityDate=maturity), repayment=repayment)))
                self.assertEqual(result["leastDraw"]["principalMinor"], str(60 * K))
                self.assertEqual(result["unresolvedConditions"], [{"code": "draw_outstanding_past_maturity", "evidenceId": "terms-v1"}] if late else [])
                self.assertEqual(result["status"], "requirement_unresolved" if late else "requirement_conditional")
        solvent = config(FLAT, openingSettledCashMinor=str(60 * K), proposedDraw=draw(facility=facility(maturityDate="2026-06-30")))
        self.assertEqual(codes(project_funding_requirement(solvent)), [])

    def test_interest_left_unpaid_at_the_horizon_end_is_reported(self):
        # 2026-03-02 to 2027-03-01 is 364 days. Never paid: 6,000,000 x 12% x 364/360 = 728,000 cents.
        # Paid once on 2026-04-01: 6,060,607 accrues ceil(735,353.65) = 735,354, less the 60,607 paid, is 674,747.
        events = [event("a", "2026-04-01", 60 * K)]
        paid = [{"date": "2026-04-01", "order": 2}]
        for rate, payments, owed in ((120_000, [], "728000"), (120_000, paid, "674747"), (0, [], "0"), (0, paid, "0")):
            with self.subTest(rate=rate, payments=len(payments)):
                result = project_funding_requirement(config(events, proposedDraw=draw(annualRatePpm=rate, interestPayments=payments)))
                self.assertEqual(result["hypotheticalFundedSchedule"]["accruedUnpaidInterestMinor"], owed)
                self.assertEqual(codes(result), ["interest_unpaid_at_horizon_end"] if rate else [])
        # Interest settled with the repayment leaves nothing owed.
        final = {"date": "2026-07-01", "order": 1}
        cleared = draw(annualRatePpm=120_000, interestPayments=[final], repayment={**final, "order": 2})
        result = project_funding_requirement(config([*events, event("in", "2026-06-01", 70 * K, "receipt")], proposedDraw=cleared))
        self.assertEqual((result["hypotheticalFundedSchedule"]["accruedUnpaidInterestMinor"], codes(result)), ("0", []))

    def test_brief_leads_with_the_deficit_and_withholds_coverage(self):
        passing = {"id": "q2", "testDate": "2026-06-30", "cfadsMinor": str(125 * K), "scheduledDebtServiceMinor": str(100 * K),
                   "minimumPpm": 1_250_000, "termsEvidenceId": "covenant-v1"}
        indications = [{"id": f"i{n}", "kind": kind, "indicatedMinor": str(900 * K), "evidenceId": f"note-{n}"}
                       for n, kind in enumerate(("saved_opportunity", "introduction", "conditional_indication"))]
        result = project_funding_requirement(config(FLAT, covenantTests=[passing], indications=indications))
        brief = draft_brief(result)
        self.assertEqual((brief["state"], brief["submitted"]), ("draft", False))
        keys = list(brief)
        self.assertLess(keys.index("firstDeficit"), keys.index("coverage"))
        self.assertEqual((brief["firstDeficit"]["date"], brief["firstDeficit"]["outstandingMinor"]), ("2026-04-01", str(60 * K)))
        self.assertEqual(brief["coverage"]["tests"][0]["status"], "met")
        self.assertFalse(brief["coverage"]["decisionReady"])
        self.assertEqual(brief["cash"]["indicativeSettledMinor"], "0")
        self.assertEqual({row["settledCashMinor"] for row in brief["cash"]["indications"]}, {"0"})
        self.assertLessEqual({"bank-1", "terms-v1", "conditions-v1", "covenant-v1", "note-0", "note-1", "note-2", "src-a"}, set(brief["evidenceIds"]))
        # Indications change what is listed and nothing in the arithmetic.
        plain = project_funding_requirement(config(FLAT, covenantTests=[passing]))
        for key in ("unfunded", "leastDraw", "hypotheticalFundedSchedule", "conditionalBorrowing"):
            self.assertEqual(plain[key], result[key])
        solvent = project_funding_requirement(config(FLAT, openingSettledCashMinor=str(60 * K), covenantTests=[passing]))
        self.assertEqual((solvent["status"], solvent["leastDraw"]["principalMinor"]), ("no_requirement", "0"))
        self.assertTrue(draft_brief(solvent)["coverage"]["decisionReady"])
        altered = deepcopy(result)
        altered["unfunded"]["firstDeficit"] = None
        with self.assertRaisesRegex(NumericalError, "REQUIREMENT_DIGEST_MISMATCH"):
            draft_brief(altered)

    def test_conditional_receipts_do_not_reduce_the_requirement(self):
        for state in ("conditional", "hypothetical", "unawarded"):
            grant = event("grant", "2026-03-15", 60 * K, "receipt", state=state, instrument="grant")
            self.assertEqual(project_funding_requirement(config([*FLAT, grant]))["leastDraw"]["principalMinor"], str(60 * K))

    def test_refusals(self):
        slot = {"date": "2026-04-01", "order": 2}
        whole = event("x", "2026-04-01", 1)
        for changes, code in (
            ({"proposedDraw": draw(requestDate="2026-02-28")}, "DRAW_OUTSIDE_HORIZON"),
            ({"proposedDraw": draw(settlementDelayDays=364)}, "DRAW_OUTSIDE_HORIZON"),
            ({"proposedDraw": draw(requestDate="9999-12-31", settlementDelayDays=1)}, "DRAW_OUTSIDE_HORIZON"),
            ({"events": [{}]}, "INPUT_FIELDS"), ({"events": ["x"]}, "INPUT_FIELDS"),
            ({"events": [{key: value for key, value in whole.items() if key != "state"}]}, "INPUT_FIELDS"),
            ({"events": [{**whole, "instrument": []}]}, "INVALID_EVENT_CLASSIFICATION"),
            ({"events": [{**whole, "kind": "receipt", "state": {}}]}, "INVALID_EVENT_CLASSIFICATION"),
            ({"proposedDraw": draw(annualRatePpm=1_000_000, interestPayments=[{"date": "2027-02-28", "order": 1}],
                                   requestDate="2026-03-01")}, "INTEREST_EXCEEDS_PRINCIPAL"),
            ({"proposedDraw": draw(annualRatePpm=1, repayment=slot)}, "REPAYMENT_WITHOUT_FINAL_INTEREST"),
            ({"proposedDraw": draw(interestPayments=[slot, slot])}, "DRAW_PAYMENT_ORDER"),
            ({"proposedDraw": draw(facility=[])}, "INPUT_FIELDS"),
            ({"events": [event("draw:fee", "2026-04-01", 1)]}, "RESERVED_EVENT_ID"),
            ({"events": [event("x", "2026-04-01", 1, "receipt", state="settled")]}, "SETTLED_RECEIPT_AFTER_SNAPSHOT"),
            ({"events": [event("x", "2026-04-01", 1), event("y", "2026-04-01", 1)]}, "AMBIGUOUS_INTRADAY_ORDER"),
            ({"indications": [{"id": "i", "kind": "settled_cash", "indicatedMinor": "1", "evidenceId": "e"}]}, "INVALID_INDICATION"),
            ({"endExclusive": "2026-03-01"}, "DATE_RANGE"), ({"extra": 1}, "INPUT_FIELDS"),
        ):
            with self.subTest(code=code), self.assertRaisesRegex(NumericalError, code):
                project_funding_requirement({**config(FLAT), **changes})

    def test_least_principal_against_an_independent_search(self):
        """Every principal in a small range, on a separately written ledger with Fraction interest."""
        rng = random.Random(1560)
        outcomes = set()
        for _ in range(300):
            days = sorted(rng.sample(range(2, 60), 5))
            when = [date.fromordinal(date(2026, 3, 1).toordinal() + d).isoformat() for d in range(80)]
            flows = [(d, rng.choice([-1, -1, 1]) * rng.randint(1, 30)) for d in days]
            settle, first, last = sorted(rng.sample(range(1, 70), 3))
            rate, fee, repaid = rng.choice([0, 90_000, 700_000]), rng.choice([0, 0, 3]), rng.random() < 0.4
            events = [event(f"e{d}", when[d], abs(a), "payment" if a < 0 else "receipt", order=5) for d, a in flows]
            proposed = draw(facility=facility(fixedDrawFeeMinor=str(fee)), requestDate=when[settle], annualRatePpm=rate, settlementOrder=1,
                            interestPayments=[{"date": when[first], "order": 2}, {"date": when[last], "order": 2}],
                            repayment={"date": when[last], "order": 3} if repaid else None)

            def clears(principal):
                balance, paid = 0, 0
                book = [(d, 5, a) for d, a in flows]
                if principal:
                    book += [(settle, 1, principal), (settle, 1.5, -fee)]
                    for d in (first, last):
                        owed = Fraction(principal * rate * (d - settle), 360_000_000)
                        owed = owed.numerator // owed.denominator + (owed.denominator != 1)
                        book.append((d, 2, paid - owed))
                        paid = owed
                    if repaid:
                        book.append((last, 3, -principal))
                for _, _, amount in sorted(book):
                    balance += amount
                    if balance < 0:
                        return False
                return True

            expected = next((p for p in range(400) if clears(p)), None)
            least = project_funding_requirement(config(events, proposedDraw=proposed))["leastDraw"]
            self.assertEqual(least["principalMinor"], None if expected is None else str(expected), json.dumps(proposed))
            outcomes.add(least["unavailableReason"] or ("none" if expected == 0 else "sized"))
        self.assertEqual(outcomes, {"none", "sized", "deficit_before_draw_settles", "deficit_after_repayment"})


if __name__ == "__main__":
    unittest.main()
