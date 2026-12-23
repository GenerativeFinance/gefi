"""GF-M14 payment-tier-route-eval-1.0.0 (#127). Synthetic quotes, fees and observations."""
import copy
from fractions import Fraction
import unittest

from gefi_quant import payment_router
from gefi_quant.cash import NumericalError
from gefi_quant.payment_router_tiers import recommend_route
from gefi_quant.payment_tier_eval import VERSION, evaluate_tier_routes
from test_payment_router import config, fr, hop, hops, quote


def tiered(flat, schedule=None):
    """The same request for the tier router: each flat fee becomes a one-tier schedule."""
    c = copy.deepcopy(flat)
    for h in c["hops"]:
        fixed, pct = h.pop("fixedFeeMinor"), h.pop("percentageFee")
        h["feeSchedule"] = {"scheduleId": "s-" + h["hopId"], "scheduleVersion": "v1", "sourceId": "synthetic",
                            "effectiveFrom": "2026-01-01T00:00:00Z", "effectiveTo": "2027-01-01T00:00:00Z",
                            "tiers": [{"lowerMinor": "1", "upperMinor": None, "fixedFeeMinor": fixed, "percentageFee": pct}]}
        if schedule and h["hopId"] in schedule:
            h["feeSchedule"]["tiers"] = schedule[h["hopId"]]
    return c


def case(case_id, router, observed=None):
    return {"caseId": case_id, "router": router, "observed": observed}


def evaluate(*cases, baseline="cheapest_direct"):
    return evaluate_tier_routes({"cases": list(cases), "baseline": baseline, "requestedAssurance": "none"})


def late_direct():
    """The direct hop sorts last, so a two-path search ends before reaching it."""
    graph = [h for h in hops() if h["hopId"] in ("H2", "H3")]
    graph += [{**copy.deepcopy(graph[0]), "hopId": "H2B", "fixedFeeMinor": "900"}, {**hops()[0], "hopId": "Z1"}]
    return graph


class TierRouteEvaluationTests(unittest.TestCase):
    def refuse(self, code, *cases, **options):
        with self.assertRaises(NumericalError) as caught:
            evaluate(*cases, **options)
        self.assertEqual(caught.exception.code, code)

    def test_hand_computed_savings_and_observation(self):
        # From the flat-fee router's hand case: H2>H3 lands 1,498,500 JPY at 12:00; direct H1 lands 1,489,767 at 09:30.
        observed = {"routeId": "H2>H3", "landedAmountMinor": "1498000", "arrivedAt": "2026-03-02T12:30:00Z"}
        result = evaluate(case("A", tiered(config()), observed))
        row = result["cases"][0]
        self.assertEqual((row["chosenRouteId"], row["baselineRouteId"], row["search"]), ("H2>H3", "H1", "complete"))
        self.assertEqual((row["savingsDestinationMinor"], row["arrivalAdvanceMinutes"]), ("8733", -150))
        self.assertEqual((row["landedErrorMinor"], row["settlementErrorMinutes"]), ("500", 30))
        group = result["byDestinationCurrency"]["JPY"]
        self.assertIsNone(group["truncated"])
        self.assertEqual((fr(group["complete"]["meanSavingsDestinationMinor"]), fr(group["complete"]["meanLatenessMinutes"])),
                         (8733, 30))

    def test_one_tier_schedules_agree_with_the_flat_fee_evaluator(self):
        flats = [config(), config(objective="earliest_arrival"), config(max_hops=1), config(deadline="2026-03-02T10:00:00Z"),
                 config(graph=hops()[1:3])]
        for baseline in payment_router.BASELINES:
            old = payment_router.evaluate_routes({"cases": [case(f"C{i}", c) for i, c in enumerate(flats)],
                                                  "baseline": baseline, "requestedAssurance": "none"})
            new = evaluate(*[case(f"C{i}", tiered(c)) for i, c in enumerate(flats)], baseline=baseline)
            for a, b in zip(old["cases"], new["cases"], strict=True):
                self.assertEqual(a, {k: b[k] for k in a})

    def test_a_tier_changes_the_choice(self):
        # Above 5,000.00 USD the direct hop is free: floor(1,000,000 x 1.495) = 1,495,000.
        # A 1% top tier on H2 leaves 990,000 -> 792,000 EUR - 396 -> floor(791,604 x 1.875) = 1,484,257, so direct wins.
        router = tiered(config(), {
            "H1": [{"lowerMinor": "1", "upperMinor": "500000", "fixedFeeMinor": "2500", "percentageFee": "0.001"},
                   {"lowerMinor": "500001", "upperMinor": None, "fixedFeeMinor": "0", "percentageFee": "0"}],
            "H2": [{"lowerMinor": "1", "upperMinor": "500000", "fixedFeeMinor": "500", "percentageFee": "0"},
                   {"lowerMinor": "500001", "upperMinor": None, "fixedFeeMinor": "0", "percentageFee": "0.01"}]})
        large = evaluate(case("L", router))["cases"][0]
        self.assertEqual((large["chosenRouteId"], large["savingsDestinationMinor"]), ("H1", "0"))
        landed = {r["routeId"]: r["landedAmountMinor"] for r in recommend_route(router)["feasibleRoutes"]}
        self.assertEqual(landed, {"H1": "1495000", "H2>H3": "1484257"})
        small = copy.deepcopy(router)
        small["payment"]["amountMinor"] = "500000"
        self.assertEqual(evaluate(case("S", small))["cases"][0]["chosenRouteId"], "H2>H3")

    def test_truncation_no_longer_hides_the_direct_baseline(self):
        flat = config(graph=late_direct(), max_paths=2)
        old = payment_router.evaluate_routes({"cases": [case("T", flat)], "baseline": "cheapest_direct",
                                              "requestedAssurance": "none"})
        self.assertIsNone(old["cases"][0]["baselineRouteId"])
        result = evaluate(case("T", tiered(flat)), case("F", tiered(config(graph=late_direct()))))
        cut, full = result["cases"]
        self.assertEqual((cut["search"], cut["baselineRouteId"], cut["directRouteMissedBySearch"]), ("truncated", "Z1", True))
        self.assertEqual((full["search"], full["baselineRouteId"], full["directRouteMissedBySearch"]), ("complete", "Z1", False))
        group = result["byDestinationCurrency"]["JPY"]
        self.assertEqual((group["complete"]["cases"], group["truncated"]["cases"]), (1, 1))

    def test_a_truncated_search_can_choose_worse_than_the_baseline_and_says_so(self):
        graph = late_direct()
        for h in graph:
            if h["hopId"].startswith("H2"):
                h["fixedFeeMinor"] = "500000"
        row = evaluate(case("W", tiered(config(graph=graph, max_paths=2))))["cases"][0]
        self.assertEqual((row["routeStatus"], row["search"]), ("recommended", "truncated"))
        self.assertLess(int(row["savingsDestinationMinor"]), 0)

    def test_no_route_is_undetermined_only_when_truncated(self):
        graph = late_direct()
        for h in graph:
            if h["hopId"].startswith("H2"):
                h["sanctionsCleared"] = False
        cut = evaluate(case("U", tiered(config(graph=graph, max_paths=2))))["cases"][0]
        self.assertEqual((cut["routeStatus"], cut["chosenRouteId"], cut["baselineRouteId"]),
                         ("undetermined_search_truncated", None, "Z1"))
        none = evaluate(case("N", tiered(config(graph=graph[:-1]))))["cases"][0]
        self.assertEqual((none["routeStatus"], none["baselineRouteId"]), ("no_feasible_route", None))

    def test_the_chosen_route_is_the_routers_recommendation(self):
        for objective in payment_router.OBJECTIVES:
            for paths in (1, 2, 50):
                router = tiered(config(objective=objective, graph=late_direct(), max_paths=paths))
                recommended = recommend_route(router)
                row = evaluate(case("R", router))["cases"][0]
                self.assertEqual(row["chosenRouteId"], recommended["recommendedRoute"]["routeId"])
                self.assertEqual(row["search"] == "complete", recommended["search"]["searchExhaustive"])

    def test_direct_search_covers_the_hop_limit(self):
        graph = [hop(f"D{i:03}", "US-BANK", "JP-BANK", "USD", "JPY", fixed=str(1000 - i),
                     fx=quote(f"Q{i}", "USD", "JPY", "149.5")) for i in range(500)]
        row = evaluate(case("M", tiered(config(graph=graph, max_paths=1))))["cases"][0]
        self.assertEqual((row["chosenRouteId"], row["baselineRouteId"]), ("D000", "D499"))

    def test_currencies_are_not_pooled(self):
        usd = config(graph=[hop("U1", "US-BANK", "JP-BANK", "USD", "USD", fixed="100")])
        usd["payment"].update(destinationCurrency="USD", referenceRate="1")
        result = evaluate(case("J", tiered(config())), case("U", tiered(usd)))
        self.assertEqual({k: v["complete"]["cases"] for k, v in result["byDestinationCurrency"].items()}, {"JPY": 1, "USD": 1})

    def test_an_observation_of_another_route_is_excluded(self):
        observed = {"routeId": "H1", "landedAmountMinor": "1", "arrivedAt": "2026-03-02T12:00:00Z"}
        result = evaluate(case("O", tiered(config()), observed))
        self.assertEqual(result["cases"][0]["observation"], "observation_route_mismatch_excluded")
        self.assertEqual(result["byDestinationCurrency"]["JPY"]["complete"]["observedCases"], 0)

    def test_settlement_error_is_exact_in_seconds_and_symmetric_in_minutes(self):
        # The predicted arrival is 12:00:00Z.
        for arrived, seconds, minutes in [("11:59:59", -1, 0), ("12:00:01", 1, 0), ("11:59:30", -30, 0), ("12:00:30", 30, 0),
                                          ("11:59:00", -60, -1), ("12:01:00", 60, 1), ("11:58:59", -61, -1), ("12:01:01", 61, 1)]:
            observed = {"routeId": "H2>H3", "landedAmountMinor": "1498500", "arrivedAt": f"2026-03-02T{arrived}Z"}
            row = evaluate(case("A", tiered(config()), observed))["cases"][0]
            with self.subTest(arrived=arrived):
                self.assertEqual((row["settlementErrorSeconds"], row["settlementErrorMinutes"]), (seconds, minutes))
        # 30 s late, 60 s late and 45 s early: (1/2 + 1 + 0) / 3 = 1/2 minute.
        late = [case(f"C{i}", tiered(config()), {"routeId": "H2>H3", "landedAmountMinor": "1498500",
                                               "arrivedAt": f"2026-03-02T{t}Z"})
                for i, t in enumerate(("12:00:30", "12:01:00", "11:59:15"))]
        self.assertEqual(fr(evaluate(*late)["byDestinationCurrency"]["JPY"]["complete"]["meanLatenessMinutes"]), Fraction(1, 2))

    def test_an_arrival_after_the_last_calendar_day_is_refused(self):
        def refused(router):
            with self.assertRaises(NumericalError) as caught:
                evaluate(case("OK", tiered(config())), case("LATE", router))
            self.assertEqual((caught.exception.code, caught.exception.field),
                             ("DATE_RANGE", "cases[1].router.payment.requestTime"))

        late = tiered(config())
        late["payment"].update(requestTime="9999-12-31T23:59:59Z", deadline=None)
        refused(late)
        # The two searched routes arrive the same day; only the direct route, which the search never reaches, is too late.
        graph = late_direct()
        graph[-1]["settlementMinutes"] = 43200
        direct = tiered(config(graph=graph, max_paths=2))
        direct["payment"].update(requestTime="9999-12-31T09:00:00Z", deadline=None)
        refused(direct)

    def test_invalid_inputs_are_typed(self):
        good = case("A", tiered(config()))
        self.refuse("DUPLICATE_CASE_ID", good, good)
        self.refuse("BASELINE_POLICY", good, baseline="best")
        self.refuse("CASE_COUNT")
        self.refuse("INPUT_FIELDS", case("A", config()))
        self.refuse("ASSURANCE_POLICY", case("A", {**tiered(config()), "requestedAssurance": "proof_required"}))
        observed = {"routeId": "H2>H3", "landedAmountMinor": "1", "arrivedAt": "2026-03-02T08:59:59Z"}
        self.refuse("ARRIVAL_BEFORE_REQUEST", case("A", tiered(config()), observed))
        self.refuse("NEGATIVE_DOMAIN", case("A", tiered(config()), {**observed, "landedAmountMinor": "-1"}))
        self.refuse("INVALID_ID", case("A", tiered(config()), {**observed, "routeId": 1}))

    def test_proof_request_is_blocked_and_input_unchanged(self):
        c = {"cases": [case("A", tiered(config()))], "baseline": "fastest_direct", "requestedAssurance": "none"}
        before = copy.deepcopy(c)
        evaluate_tier_routes(c)
        self.assertEqual(c, before)
        r = evaluate_tier_routes({**c, "requestedAssurance": "proof_required"})
        self.assertEqual((r["modelVersion"], r["code"]), (VERSION, "UNSUPPORTED_CAPABILITY"))


if __name__ == "__main__":
    unittest.main()
