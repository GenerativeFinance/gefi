"""#1234: the comparable-cohort contract's cases C1 to C9, on synthetic parties.

Policy values here (minimum 10, the intervals, the metric) are test inputs, not owner decisions.
Expected ratings and Wilson bounds are worked out in the test or stated as literals, not read back
from the reference.
"""
from copy import deepcopy
from decimal import Decimal
import inspect
import json
from pathlib import Path
import random
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import cohort_rating_reference as c  # noqa: E402

JAN = {"window_start": "2026-01-01T00:00:00Z", "window_end": "2026-02-01T00:00:00Z"}
FEB = {"window_start": "2026-02-01T00:00:00Z", "window_end": "2026-03-01T00:00:00Z"}
WILSON = {"method": "wilson", "z": "1.96"}
BOOTSTRAP = {"method": "bootstrap_percentile", "level": "0.95", "replicates": 200, "seed": 7}
RULES = {"metric": "check_pass_rate", "direction": "higher", "n_min": 10, "interval": WILSON}
POLICY = {**JAN, **RULES}


def outcome(party, i, value="1", month=1, kind="developer", status="admitted", revision=1):
    admitted = status == "admitted"
    return {"id": f"{party}-{month}-{i:02d}", "revision": revision, "party": party, "partyKind": kind,
            "subject": f"check-{i:02d}", "metric": "check_pass_rate", "direction": "higher",
            "outcomeAt": f"2026-{month:02d}-{1 + i % 28:02d}T12:00:00Z", "status": status,
            "value": value if admitted else None, "admissionRef": f"synthetic:{party}-{i}" if admitted else None}


def party(name, passes, n, **kw):
    return [outcome(name, i, "1" if i < passes else "0", **kw) for i in range(n)]


def cohort():
    """C1 to C7 in one log: A and C tie, D is tiny, E is a month late, F never reported; X and Y are vendors."""
    return (party("A", 24, 30) + party("B", 27, 30) + party("C", 24, 30) + party("D", 2, 2)
            + party("E", 30, 30, month=2) + [outcome("F", i, status="missing") for i in range(12)]
            + party("X", 15, 30, kind="data_vendor") + party("Y", 28, 30, kind="data_vendor"))


def by_party(listing):
    return {e["party"]: e for side in listing.values() for part in side.values() for e in part}


def replace(records, name, **change):
    """The same log with one later revision of one outcome."""
    old = max((r for r in records if r["id"] == name), key=lambda r: r["revision"])
    return records + [{**old, "revision": old["revision"] + 1, **change}]


def withdraw(records, name):
    return replace(records, name, status="withdrawn", value=None, admissionRef=None)


class CohortCases(unittest.TestCase):
    def setUp(self):
        self.listing = c.rate_cohort(cohort(), **POLICY)
        self.party = by_party(self.listing)

    def refuses(self, code, names, call, *args, **kw):
        with self.assertRaises(c.CohortError) as caught:
            call(*args, **kw)
        self.assertEqual((caught.exception.code, caught.exception.names), (code, tuple(names)))

    def test_c1_one_window_with_sample_range_and_interval(self):
        for name, rating in (("A", "4/5"), ("B", "9/10"), ("C", "4/5"), ("X", "1/2"), ("Y", "14/15")):
            entry = self.party[name]
            self.assertEqual((entry["status"], entry["n"], entry["rating"]), ("rated", 30, rating), name)
            self.assertEqual((entry["policy"]["windowStart"], entry["policy"]["windowEnd"]), ("2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"))
            self.assertEqual(entry["policy"]["interval"], WILSON)
        self.assertEqual([(e["party"], e["rank"]) for e in self.listing["developer"]["ranked"]], [("B", 1), ("A", 2), ("C", 2)])
        self.assertEqual([(e["party"], e["rank"]) for e in self.listing["data_vendor"]["ranked"]], [("Y", 1), ("X", 2)])

    def test_wilson_bounds_solve_their_defining_equation(self):
        # Each bound b satisfies (p - b)^2 = z^2 b (1 - b) / n; X is symmetric around one half.
        for name, p in (("A", Decimal("0.8")), ("B", Decimal("0.9")), ("X", Decimal("0.5"))):
            low, high = map(Decimal, self.party[name]["interval"])
            self.assertTrue(low < p < high, name)
            for b in (low, high):
                self.assertLess(abs((p - b) ** 2 - Decimal("1.96") ** 2 * b * (1 - b) / 30), Decimal("1e-11"), name)
        self.assertEqual(sum(map(Decimal, self.party["X"]["interval"])), 1)

    def test_c2_tiny_sample_is_not_rated_even_when_perfect(self):
        d = self.party["D"]
        self.assertEqual((d["status"], d["n"], d["rating"], d["interval"]), ("insufficient_sample", 2, None, None))
        self.assertNotIn("rank", d)
        for n, status in ((9, "insufficient_sample"), (10, "rated")):
            self.assertEqual(by_party(c.rate_cohort(party("G", n, n), **POLICY))["G"]["status"], status)

    def test_c3_other_month_is_not_comparable(self):
        e = self.party["E"]
        self.assertEqual((e["status"], e["reason"], e["n"], e["rating"]), ("not_comparable", "window_mismatch", 0, None))

    def test_window_is_half_open_in_utc(self):
        def at(text):
            return by_party(c.rate_cohort([{**outcome("G", 0), "outcomeAt": text}], **{**POLICY, "n_min": 1}))["G"]["n"]
        self.assertEqual([at("2026-01-01T00:00:00Z"), at("2026-02-01T00:00:00Z"), at("2025-12-31T23:59:59Z")], [1, 0, 0])
        self.assertEqual([at("2026-02-01T01:00:00+02:00"), at("2026-01-31T23:00:00-02:00")], [1, 0])  # 23:00Z, 01:00Z
        self.refuses("time_without_offset", ["2026-01-05T00:00:00"], at, "2026-01-05T00:00:00")

    def test_c4_withdrawal_lowers_n_and_is_named_as_the_cause(self):
        after = withdraw(cohort(), "A-1-29")  # a failed check withdrawn: 24/29 now beats C's 24/30
        a = by_party(c.rate_cohort(after, **POLICY))["A"]
        self.assertEqual((a["n"], a["withdrawn"], a["rating"]), (29, 1, "24/29"))
        self.assertEqual(c.rank_changes(cohort(), POLICY, after, POLICY),
                         [{"party": "C", "from": 2, "to": 3, "because": [{"party": "A", "cause": "withdrawal"}]}])

    def test_c5_only_the_latest_revision_counts_and_the_old_value_is_kept(self):
        after = cohort()
        for i in range(4):
            after = replace(after, f"B-1-{i:02d}", value="0")
        b = by_party(c.rate_cohort(after, **POLICY))["B"]
        self.assertEqual((b["n"], b["rating"]), (30, "23/30"))
        self.assertEqual(b["history"][0], {"id": "B-1-00", "revision": 1, "status": "admitted", "value": "1"})
        changes = c.rank_changes(cohort(), POLICY, after, POLICY)
        self.assertEqual([(x["party"], x["from"], x["to"]) for x in changes], [("A", 2, 1), ("B", 1, 3), ("C", 2, 1)])
        self.assertEqual({(y["party"], y["cause"]) for x in changes for y in x["because"]}, {("B", "revision")})

    def test_c6_ties_share_a_rank_and_list_by_party_id(self):
        ranked = {e["party"]: e["rank"] for e in self.listing["developer"]["ranked"]}
        self.assertEqual(ranked["A"], ranked["C"])
        self.assertEqual([e["party"] for e in self.listing["developer"]["ranked"]][1:], ["A", "C"])
        self.assertEqual(c.rank(c.rate_parties(cohort(), **POLICY)[::-1]), self.listing)

    def test_c7_missing_outcomes_give_no_rating(self):
        f = self.party["F"]
        self.assertEqual((f["status"], f["n"], f["missing"], f["rating"]), ("no_admitted_outcomes", 0, 12, None))
        mixed = party("G", 12, 12) + [outcome("G", i, status="missing") for i in range(12, 24)]
        g = by_party(c.rate_cohort(mixed, **POLICY))["G"]
        self.assertEqual((g["n"], g["missing"], g["rating"]), (12, 12, "1"))  # not 12/24

    def test_c8_input_order_never_changes_the_output(self):
        for interval in (WILSON, BOOTSTRAP):
            records = withdraw(replace(cohort(), "B-1-00", value="0"), "A-1-29")
            policy, shuffle = {**POLICY, "interval": interval}, random.Random(1234)
            expected = json.dumps(c.rate_cohort(records, **policy))
            for _ in range(50 if interval is WILSON else 5):
                shuffle.shuffle(records)
                self.assertEqual(json.dumps(c.rate_cohort(records, **policy)), expected)

    def test_c9_deliberately_mixed_windows_are_refused_by_name(self):
        january = c.rate_parties(party("A", 24, 30), **POLICY)
        february = c.rate_parties(party("B", 27, 30, month=2), **{**POLICY, **FEB})
        self.assertEqual([e["status"] for e in january + february], ["rated", "rated"])  # each is fine alone
        self.refuses("mixed_window", ["A", "B"], c.rank, january + february)
        other = c.rate_parties(party("B", 27, 30), **{**POLICY, "n_min": 11})
        self.refuses("mixed_policy", ["A", "B"], c.rank, january + other)


class CohortRules(unittest.TestCase):
    refuses = CohortCases.refuses

    def test_policy_values_have_no_defaults(self):
        for name, parameter in inspect.signature(c.rate_parties).parameters.items():
            self.assertIs(parameter.default, inspect.Parameter.empty, name)
        for bad in ({"n_min": 0}, {"n_min": True}):
            self.refuses("bad_n_min", [], c.rate_cohort, [], **{**POLICY, **bad})
        for bad in ({}, {"method": "wilson"}, {"method": "normal", "z": "2"}, {**BOOTSTRAP, "level": "1"}):
            self.refuses("bad_interval", [], c.rate_cohort, [], **{**POLICY, "interval": bad})
        self.refuses("bad_direction", ["up"], c.rate_cohort, [], **{**POLICY, "direction": "up"})
        self.refuses("empty_window", [], c.rate_cohort, [], **{**POLICY, "window_end": JAN["window_start"]})

    def test_a_retried_delivery_counts_once_and_a_conflict_is_refused(self):
        records = party("G", 29, 29)
        self.assertEqual(by_party(c.rate_cohort(records + [deepcopy(records[0])], **POLICY))["G"]["n"], 29)
        self.refuses("conflicting_revision", ["G-1-00"], c.rate_cohort, records + [{**records[0], "value": "0"}], **POLICY)

    def test_sample_data_is_never_counted(self):
        records = party("G", 5, 10) + [outcome("G", i, status="unadmitted") for i in range(10, 20)]
        g = by_party(c.rate_cohort(records, **POLICY))["G"]
        self.assertEqual((g["n"], g["rating"]), (10, "1/2"))
        self.refuses("bad_admission", ["G-1-00"], c.rate_cohort, [{**records[0], "admissionRef": None}], **POLICY)
        self.refuses("bad_admission", ["G-1-10"], c.rate_cohort, [{**records[10], "value": "1"}], **POLICY)

    def test_lower_is_better_reverses_the_order(self):
        records = [{**r, "direction": "lower"} for r in party("A", 24, 30) + party("B", 27, 30)]
        ranked = c.rate_cohort(records, **{**POLICY, "direction": "lower"})["developer"]["ranked"]
        self.assertEqual([(e["party"], e["rank"]) for e in ranked], [("A", 1), ("B", 2)])

    def test_outcomes_that_state_the_other_direction_are_refused_by_name(self):
        records = party("A", 24, 30) + party("B", 27, 30)
        self.refuses("direction_mismatch", [r["id"] for r in records], c.rate_cohort, records, **{**POLICY, "direction": "lower"})
        records[0]["direction"] = "lower"
        self.refuses("direction_mismatch", ["A-1-00"], c.rate_cohort, records, **POLICY)

    def test_a_party_measured_only_by_another_metric_is_listed(self):
        other = [{**r, "metric": "latency_ms", "direction": "lower"} for r in party("G", 12, 12)]
        listing = c.rate_cohort(party("A", 24, 30) + other, **POLICY)["developer"]
        self.assertEqual([e["party"] for e in listing["ranked"]], ["A"])
        self.assertEqual([(e["party"], e["status"], e["reason"], e["n"], e["rating"]) for e in listing["unranked"]],
                         [("G", "not_comparable", "metric_mismatch", 0, None)])
        both = by_party(c.rate_cohort(party("G", 12, 12) + [{**r, "id": "x" + r["id"]} for r in other], **POLICY))["G"]
        self.assertEqual((both["status"], both["n"]), ("rated", 12))

    def test_a_metric_that_no_outcome_has_is_refused(self):
        self.refuses("unknown_metric", ["check_pas_rate"], c.rate_parties, cohort(), **{**POLICY, "metric": "check_pas_rate"})
        self.assertEqual(c.rate_parties([], **POLICY), [])  # an empty log has nothing to leave out

    def test_overlapping_intervals_are_marked_and_separate_ones_are_not(self):
        listing = by_party(c.rate_cohort(cohort(), **POLICY))
        self.assertEqual(listing["B"]["notDistinguishableFrom"], ["A", "C"])
        self.assertEqual((listing["X"]["notDistinguishableFrom"], listing["Y"]["notDistinguishableFrom"]), ([], []))

    def test_bootstrap_rates_a_mean_and_is_reproducible(self):
        values = [str(v) for v in range(1, 13)]
        records = [{**outcome("G", i, v)} for i, v in enumerate(values)]
        g = by_party(c.rate_cohort(records, **{**POLICY, "interval": BOOTSTRAP}))["G"]
        low, high = map(float, g["interval"])
        self.assertEqual(g["rating"], "13/2")
        # The mean of 12 draws from 1..12 has standard error sqrt(143/12/12) = 0.9965, so 95% is about 6.5 +/- 1.95.
        many = by_party(c.rate_cohort(records, **{**POLICY, "interval": {**BOOTSTRAP, "replicates": 4000}}))["G"]
        for bound, expected in zip(map(float, many["interval"]), (4.55, 8.45)):
            self.assertAlmostEqual(bound, expected, delta=0.15)
        self.assertTrue(1 <= low < 6.5 < high <= 12)
        constant = [outcome("G", i, "3") for i in range(12)]
        self.assertEqual(by_party(c.rate_cohort(constant, **{**POLICY, "interval": BOOTSTRAP}))["G"]["interval"], ["3.000000000000"] * 2)
        self.refuses("wilson_needs_pass_fail", ["G"], c.rate_cohort, records, **POLICY)

    def test_every_other_cause_is_named(self):
        base = party("A", 24, 30) + party("B", 27, 30)
        def because(after, p1=POLICY, p2=POLICY, before=base):
            return {(b["party"], b["cause"]) for x in c.rank_changes(before, p1, after, p2) for b in x["because"]}
        late = [outcome("A", i, "1") for i in range(30, 90)]
        self.assertEqual(because(base + late), {("A", "new_outcomes")})
        self.assertEqual(because(base + party("G", 30, 30)), {("G", "entered_cohort"), ("G", "new_outcomes")})
        vendors = party("X", 15, 30, kind="data_vendor") + party("Y", 14, 30, kind="data_vendor")
        both = withdraw(replace(base + vendors, "Y-1-20", value="1"), "B-1-29")  # each kind changes for its own reason
        both = replace(replace(both, "Y-1-21", value="1"), "Y-1-22", value="1")
        self.assertEqual(because(both, before=base + vendors), {("Y", "revision")})
        gone = base
        for i in range(21):
            gone = withdraw(gone, f"B-1-{i:02d}")
        self.assertEqual(because(gone), {("B", "left_cohort"), ("B", "withdrawal")})
        both = base + party("A", 30, 30, month=2) + party("B", 15, 30, month=2)
        self.assertEqual(because(both, p2={**POLICY, **FEB}, before=both), {("A", "window_shift"), ("B", "window_shift")})
        # The window grows by a month. January outcomes that arrive late lie inside both windows; February's only in one.
        wide = {**POLICY, "window_end": FEB["window_end"]}
        self.assertEqual(because(base + late, p2=wide), {("A", "new_outcomes")})
        self.assertEqual(because(base + late + party("A", 30, 30, month=2), p2=wide), {("A", "new_outcomes"), ("A", "window_shift")})
        self.assertEqual(c.rank_changes(base, POLICY, base, POLICY), [])

    def test_history_cannot_be_deleted_or_compared_across_policies(self):
        base = party("A", 24, 30) + party("B", 27, 30)
        self.refuses("outcome_removed_from_history", ["B-1-00"], c.rank_changes, base, POLICY,
                     [r for r in base if r["id"] != "B-1-00"], POLICY)
        self.refuses("mixed_policy", [], c.rank_changes, base, POLICY, base, {**POLICY, "n_min": 11})

    def test_malformed_records_are_refused(self):
        good = outcome("G", 0)
        for change, code, names in (({"partyKind": "sponsor"}, "bad_record", ["G-1-00"]), ({"revision": 0}, "bad_revision", ["G-1-00"]),
                                    ({"extra": 1}, "bad_fields", ["extra"]),
                                    ({"subject": ""}, "bad_record", ["G-1-00"]), ({"direction": "up"}, "bad_record", ["G-1-00"]),
                                    ({"value": "high"}, "bad_value", ["G-1-00"])):
            self.refuses(code, names, c.rate_cohort, [{**good, **change}], **{**POLICY, "n_min": 1})
        for name in ("subject", "direction"):
            self.refuses("bad_fields", [name], c.rate_cohort, [{k: v for k, v in good.items() if k != name}], **POLICY)
        for change in ({"party": "H"}, {"subject": "check-99"}, {"direction": "lower"}):
            self.refuses("outcome_changed_owner", ["G-1-00"], c.rate_cohort, [good, {**good, "revision": 2, **change}], **POLICY)
        self.refuses("party_changed_kind", ["G"], c.rate_cohort, [good, outcome("G", 1, kind="data_vendor")], **POLICY)


if __name__ == "__main__":
    unittest.main()
