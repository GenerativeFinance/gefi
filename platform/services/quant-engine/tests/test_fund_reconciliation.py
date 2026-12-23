"""#1563: expectations are worked out by hand in the comments, and the wrong alternatives are shown to fail."""
from copy import deepcopy
import unittest

from gefi_quant.cap_table import cap_table
from gefi_quant.cash import NumericalError
from gefi_quant.dated_returns import dated_irr
from gefi_quant.fund_performance import fund_performance
from gefi_quant.fund_reconciliation import (check_rate, convert_note, facility_comparison, ownership_by_effective_order,
                                            perspective_bridge, reconcile_installments, roll_value_forward)

DAY = "2026-06-30"


def table(events, positions=(("a", "100"), ("b", "0"))):
    return {"currency": "USD", "minorDigits": 2, "openingDate": "2026-01-01", "asOfDate": "2026-12-31",
            "securityPolicy": "single_common_class_whole_shares_no_treasury", "positions": [{"holder": h, "shares": s} for h, s in positions],
            "awards": [], "unallocatedPoolShares": "0", "unresolvedInstruments": [], "events": events}


def split(identity, numerator=2, denominator=1, date=DAY):
    return {"id": identity, "date": date, "type": "split", "payload": {"numerator": numerator, "denominator": denominator}}


def transfer(identity, shares, sender="a", to="b", date=DAY):
    return {"id": identity, "date": date, "type": "transfer", "payload": {"from": sender, "to": to, "shares": shares}}


class Refuses(unittest.TestCase):
    def refuses(self, code, call, *args):
        with self.assertRaises(NumericalError) as caught:
            call(*args)
        self.assertEqual(caught.exception.code, code)


class EffectiveOrder(Refuses):
    def test_declared_order_decides_and_names_and_list_order_do_not(self):
        # Split first: 200 then move 10 -> 190/10. Transfer first: 90/10 then doubled -> 180/20.
        for one, two in (("e1", "e2"), ("z9", "a1")):
            for events in ([split(one), transfer(two, "10")], [transfer(two, "10"), split(one)]):
                first = ownership_by_effective_order(table(events), {one: 1, two: 2})
                self.assertEqual((first["status"], first["holdings"]), ("established", {"a": "190", "b": "10"}))
                second = ownership_by_effective_order(table(events), {one: 2, two: 1})
                self.assertEqual(second["holdings"], {"a": "180", "b": "20"})

    def test_unknown_order_withholds_only_what_it_changes(self):
        rows = table([split("s"), transfer("t", "10")], (("a", "100"), ("b", "0"), ("c", "7")))
        result = ownership_by_effective_order(rows, {"s": None, "t": None})
        self.assertEqual((result["status"], result["holdings"], result["sequencesTried"]), ("withheld", {"c": "14"}, 2))
        self.assertEqual([w["id"] for w in result["withheld"]], ["a", "b"])
        # The producer alone returns one answer per list order and flags nothing.
        self.assertNotEqual(cap_table(table([split("s"), transfer("t", "10")]))["positions"],
                            cap_table(table([transfer("t", "10"), split("s")]))["positions"])

    def test_unknown_order_that_changes_nothing_is_established(self):
        result = ownership_by_effective_order(table([transfer("t", "10"), transfer("u", "5")]), {"t": None, "u": None})
        self.assertEqual((result["status"], result["holdings"]), ("established", {"a": "85", "b": "15"}))

    def test_an_order_the_ledger_refuses_withholds_everything(self):
        # b can pass on 10 shares only after receiving them.
        result = ownership_by_effective_order(table([transfer("t", "10"), transfer("u", "10", "b", "c")]), {"t": None, "u": None})
        self.assertEqual((result["status"], result["holdings"], result["refusedOrders"]), ("withheld", {}, ["INSUFFICIENT_SHARES"]))

    def test_partly_known_order_and_separate_days(self):
        events = [split("s"), transfer("t", "10"), transfer("u", "5")]
        result = ownership_by_effective_order(table(events), {"s": 1, "t": 2, "u": None})
        self.assertEqual((result["sequencesTried"], result["status"]), (3, "withheld"))
        apart = [split("s"), transfer("t", "10", date="2026-07-01")]
        self.assertEqual(ownership_by_effective_order(table(apart), {"s": None, "t": None})["holdings"], {"a": "190", "b": "10"})

    def test_refusals(self):
        events = [split("s"), transfer("t", "10")]
        self.refuses("EFFECTIVE_ORDER_COVERAGE", ownership_by_effective_order, table(events), {"s": 1})
        for order in ({"s": 1, "t": 1}, {"s": True, "t": 2}, {"s": -1, "t": 2}):
            self.refuses("EFFECTIVE_ORDER", ownership_by_effective_order, table(events), order)
        self.refuses("EVENT_ID_CONFLICT", ownership_by_effective_order, table([split("s"), split("s", 3)]), {"s": 1})
        many = [transfer(f"t{i}", "1") for i in range(7)]
        self.refuses("TOO_MANY_UNORDERED_EVENTS", ownership_by_effective_order, table(many), {f"t{i}": None for i in range(7)})
        # Four days with three unordered events each: 6^4 = 1,296 sequences.
        spread = [transfer(f"t{i}", "1", date=f"2026-07-0{1 + i // 3}") for i in range(12)]
        self.refuses("TOO_MANY_UNORDERED_EVENTS", ownership_by_effective_order, table(spread), {f"t{i}": None for i in range(12)})


NOTE = {"id": "note", "principalMinor": "100000", "priceMinorPerShare": "10", "fractionPolicy": "cash_in_lieu"}


def request(identity, *shares, note="note"):
    return {"id": identity, "noteId": note, "allocations": [{"holder": f"h{i}", "shares": s} for i, s in enumerate(shares)]}


class Conversion(Refuses):
    def test_two_halves_fit_and_two_wholes_do_not(self):
        # 100,000 / 10 = 10,000 shares.
        good = convert_note(NOTE, [request("r", "5000", "5000")])
        self.assertEqual((good["status"], good["issuedShares"], good["cashInLieuMinor"]), ("retired", "10000", "0"))
        bad = convert_note(NOTE, [request("r", "10000", "10000")])
        self.assertEqual((bad["status"], bad["issuedShares"], bad["requests"][0]["status"]), ("open", "0", "refused_exceeds_entitlement"))
        apart = convert_note(NOTE, [request("r", "10000"), request("s", "10000")])
        self.assertEqual((apart["issuedShares"], [r["status"] for r in apart["requests"]]), ("10000", ["accepted", "refused_exceeds_entitlement"]))

    def test_a_retry_retires_the_entitlement_once(self):
        result = convert_note(NOTE, [request("r", "5000"), request("r", "5000"), request("s", "5000"), request("r", "5000")])
        self.assertEqual((result["issuedShares"], result["status"]), ("10000", "retired"))
        self.assertEqual([r["delivery"] for r in result["requests"]], ["first", "repeated", "first", "repeated"])

    def test_fraction_is_paid_once_and_only_when_agreed(self):
        # 100,007 / 10 = 10,000 shares and 7 left over.
        note = {**NOTE, "principalMinor": "100007"}
        part = convert_note(note, [request("r", "9999")])
        self.assertEqual((part["cashInLieuMinor"], part["remainingShares"]), ("0", "1"))
        whole = convert_note(note, [request("r", "9999"), request("s", "1"), request("s", "1")])
        self.assertEqual((whole["cashInLieuMinor"], whole["unresolvedFractionMinor"]), ("7", "0"))
        silent = convert_note({**note, "fractionPolicy": "not_agreed"}, [request("r", "10000")])
        self.assertEqual((silent["cashInLieuMinor"], silent["unresolvedFractionMinor"]), ("0", "7"))

    def test_refusals(self):
        self.refuses("REQUEST_ID_CONFLICT", convert_note, NOTE, [request("r", "1"), request("r", "2")])
        self.refuses("OTHER_NOTE", convert_note, NOTE, [request("r", "1", note="other")])
        self.refuses("POSITIVE_ALLOCATION", convert_note, NOTE, [request("r", "0")])
        self.refuses("POSITIVE_ALLOCATION", convert_note, NOTE, [request("r")])
        self.refuses("POSITIVE_CONVERSION_TERMS", convert_note, {**NOTE, "priceMinorPerShare": "0"}, [])
        self.refuses("FRACTION_POLICY", convert_note, {**NOTE, "fractionPolicy": "round_up"}, [])


def common(identity, shares):
    return {"id": identity, "kind": "common", "seniority": 0, "asConvertedShares": shares, "investedMinor": "0",
            "preferenceMultiplePpm": 0, "participationCapMultiplePpm": None, "conversionRight": "already_common"}


def terms(*classes):
    return {"currency": "USD", "minorDigits": 2, "electionPolicy": "class_best_response_preference_on_tie",
            "roundingPolicy": "largest_remainder_id_tie", "classes": list(classes)}


class Installments(Refuses):
    def test_tiers_reconcile_across_installments(self):
        # Preferred is owed 100 first and never converts; common takes everything above 100.
        preferred = {**common("pref", "1"), "kind": "non_participating", "seniority": 1, "investedMinor": "100",
                     "preferenceMultiplePpm": 1_000_000, "conversionRight": "never"}
        result = reconcile_installments(terms(common("com", "1"), preferred), ["60", "70", "0", "20"])
        self.assertEqual([r["changeMinor"] for r in result["installments"]],
                         [{"com": "0", "pref": "60"}, {"com": "30", "pref": "40"}, {"com": "0", "pref": "0"}, {"com": "20", "pref": "0"}])
        self.assertEqual((result["status"], result["cumulativePayoutMinor"]), ("reconciled", {"com": "50", "pref": "100"}))

    def test_a_rounding_fall_is_shown_and_withheld(self):
        # Weights 6:6:2. At 10: 30/7, 30/7, 10/7 -> 4, 4, 2. At 11: 33/7, 33/7, 11/7 -> 5, 5, 1.
        result = reconcile_installments(terms(common("a", "6"), common("b", "6"), common("c", "2")), ["10", "1"])
        last = result["installments"][1]
        self.assertEqual((last["changeMinor"], last["status"]), ({"a": "1", "b": "1", "c": "-1"}, "withheld_rounding_policy"))
        self.assertEqual((result["status"], last["fallingClasses"]), ("withheld", ["c"]))
        self.assertEqual(last["roundingResidual"]["c"], {"numerator": "-4", "denominator": "7"})

    def test_refusals_and_perspectives(self):
        self.refuses("INSTALLMENTS_REQUIRED", reconcile_installments, terms(common("a", "1")), [])
        self.assertEqual(perspective_bridge("1000", "20", "80", "900")["netMinor"], "900")
        self.refuses("PERSPECTIVE_BRIDGE", perspective_bridge, "1000", "20", "80", "1000")


MARK = {"date": "2026-03-31", "valueMinor": "100000", "paidInMinor": "100000", "distributedMinor": "0"}


def move(identity, value, kind="payout_from_marked_assets", date="2026-04-15", evidence=None):
    return {"id": identity, "date": date, "kind": kind, "amountMinor": value, "evidenceId": evidence}


class ValueAfterPayout(Refuses):
    def test_payout_from_marked_assets_leaves_total_value_unchanged(self):
        good = roll_value_forward(MARK, [move("p", "20000")], "2026-04-30", "80000")
        self.assertEqual((good["status"], good["expectedResidualMinor"], good["tvpi"]), ("explained", "80000", {"numerator": "1", "denominator": "1"}))
        bad = roll_value_forward(MARK, [move("p", "20000")], "2026-04-30", "100000")
        self.assertEqual((bad["status"], bad["unexplainedMinor"], bad["tvpi"]), ("blocked_unexplained_residual", "20000", None))

    def test_the_producer_accepts_the_same_stale_value_because_its_mark_is_young_enough(self):
        flows = [{"id": "c", "date": "2025-01-01", "contributionMinor": "100000", "distributionMinor": "0", "currency": "USD"},
                 {"id": "d", "date": "2026-04-15", "contributionMinor": "0", "distributionMinor": "20000", "currency": "USD"}]
        side = {"residualValueMinor": "100000", "markDate": "2026-03-31", "flows": flows}
        out = fund_performance({"currency": "USD", "minorDigits": 2, "asOfDate": "2026-04-30", "maxMarkAgeDays": 90, "stalePolicy": "block",
                                "markPolicy": "carry_mark_to_asof_with_age", "gross": {**side, "basis": "portfolio_before_fund_fees_expenses_carry"},
                                "net": {**side, "basis": "investor_after_all_fees_expenses_carry"}})
        self.assertEqual((out["net"]["markFreshness"]["status"], out["net"]["tvpi"]["numerator"], out["net"]["tvpi"]["denominator"]), ("fresh", "6", "5"))

    def test_an_evidenced_revaluation_and_a_new_contribution_explain_a_change(self):
        rows = [move("p", "20000"), move("r", "5000", "revaluation", evidence="mark-memo-1"), move("c", "10000", "contribution_invested")]
        out = roll_value_forward(MARK, rows, "2026-04-30", "95000")
        self.assertEqual((out["status"], out["paidInMinor"], out["tvpi"]), ("explained", "110000", {"numerator": "23", "denominator": "22"}))

    def test_refusals(self):
        run = lambda *rows: roll_value_forward(MARK, list(rows), "2026-04-30", "0")
        self.refuses("REVALUATION_EVIDENCE", run, move("r", "1", "revaluation"))
        self.refuses("PAYOUT_EXCEEDS_MARK", run, move("p", "100001"))
        self.refuses("MOVEMENT_ON_MARK_DATE", run, move("p", "1", date="2026-03-31"))
        self.refuses("MOVEMENT_DATE", run, move("p", "1", date="2026-05-01"))
        self.refuses("DUPLICATE_MOVEMENT", run, move("p", "1"), move("p", "1"))
        self.refuses("MOVEMENT_KIND", run, move("p", "-1"))


START, YEAR = "2025-01-01", "2026-01-01"  # 365 days apart


class Rates(Refuses):
    def test_exported_rate_must_satisfy_its_own_cash_flows(self):
        flows = [(START, "-100000"), (YEAR, "110000")]
        good = check_rate(flows, 0.1, "1")
        self.assertEqual((good["status"], good["cashGainMinor"], good["annualRate"]), ("verified", "10000", "0.1"))
        # At 9% the later flow is worth 110000/1.09 = 100917.43, so 917.43 is left over.
        bad = check_rate(flows, "0.09", "1")
        self.assertEqual((bad["status"], bad["annualRate"], bad["residualMinor"][:6]), ("failed_residual", None, "917.43"))

    def test_missing_or_ambiguous_rate_is_never_zero(self):
        # +100, -230, +132 has two roots, 10% and 20%.
        double = [(START, "100"), (YEAR, "-230"), ("2027-01-01", "132")]
        for flows, rate, reason in ((double, 0.1, "nonconventional_cashflows_require_all_root_method"),
                                    ([(START, "-100")], 0.0, "no_opposite_sign_cashflows"),
                                    ([(START, "-100"), (YEAR, "110")], None, "rate_not_exported")):
            out = check_rate(flows, rate, "1")
            self.assertEqual((out["status"], out["reason"], out["annualRate"]), ("unavailable", reason, None))
        for rate in (float("nan"), "abc", "-1", 1, True):
            self.refuses("EXPORTED_RATE", check_rate, [(START, "-100"), (YEAR, "110")], rate, "1")

    def test_facility_raises_the_rate_and_lowers_the_gain(self):
        # The investor pays 102,000 only 73 days before receiving 110,000: (110/102)^5 - 1 is about 45.9%.
        flows = [("2025-10-20", "-102000"), (YEAR, "110000")]
        rate = (110 / 102) ** 5 - 1
        out = facility_comparison({"flows": [(START, "-100000"), (YEAR, "110000")], "annualRate": 0.1}, {"flows": flows, "annualRate": rate}, "1")
        self.assertEqual((out["gainChangeMinor"], out["ratesComparable"]), ("-2000", True))
        self.assertGreater(float(out["withFacility"]["annualRate"]), 0.45)
        broken = facility_comparison({"flows": flows, "annualRate": None}, {"flows": flows, "annualRate": rate}, "1")
        self.assertFalse(broken["ratesComparable"])

    def test_agrees_with_the_solver_it_checks(self):
        from datetime import date
        flows = [(START, "-90000"), ("2025-07-01", "-10000"), (YEAR, "30000"), ("2027-03-01", "95000")]
        solved = dated_irr({date.fromisoformat(d): int(v) for d, v in flows})
        self.assertEqual(check_rate(flows, solved["annualRate"], "1")["status"], "verified")


if __name__ == "__main__":
    unittest.main()
