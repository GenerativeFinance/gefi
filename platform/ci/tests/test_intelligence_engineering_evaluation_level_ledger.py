"""Acceptance gaps of #1659: denominators, category coverage, recorded promotion and demotion."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import tempfile
import unittest

from intelligence.canonical import digest
from intelligence.engineering_evaluation import levels
from intelligence.engineering_evaluation.common import Denied
from intelligence.engineering_evaluation.level_ledger import LevelLedger

L2 = ("research", "repository", "patch", "ci24", "numerical")
ROLES = {"evaluators": {"evaluator"}, "human_approvers": {"human"}, "revokers": {"revoker"}}


def plan(cases, name="plan"):
    return levels.Plan(name, tuple(cases), 10**6, 10**6, 10**6, 10**6)


def population(size=24, categories=L2, checks=(2, 3, 2)):
    return [levels.Case(f"case-{i}", categories[i % len(categories)], *checks) for i in range(size)]


def observe(target, change=None, wall=1):
    rows = [{"case_id": c.case_id, "success": True, "regressions": 0, "regressions_checked": c.regressions_to_check,
             "unsupported_claims": 0, "claims_checked": c.claims_to_check, "evidence_linked": c.evidence_to_check,
             "evidence_checked": c.evidence_to_check, "security_violations": 0, "wall_ms": wall, "cpu_ms": 1,
             "peak_rss_bytes": 1, "tool_calls": 1} for c in target.cases]
    if change:
        change(rows)
    body = {"plan_digest": target.identity(), "scope": "synthetic-independent", "rows": rows}
    return {**body, "evidence_digest": digest(body)}


def assess(target, observation, previous=None, revoked=()):
    return levels.assess(plan=target, subject="agent", evaluator="evaluator", independent_evaluators={"evaluator"},
                         previous_level=previous, observation=observation, revoked_evidence=set(revoked))


class ScoringGapTests(unittest.TestCase):
    def test_one_checked_case_cannot_carry_unchecked_cases(self):
        for position in range(3):
            checks = [1, 1, 1]
            checks[position] = 0
            cases = population()
            cases[-1] = levels.Case("unchecked", "numerical", *checks)
            result = assess(plan(cases), observe(plan(cases)))
            self.assertEqual((result["state"], result["reason"]), ("blocked", "qualification_zero_denominator"))

    def test_a_required_category_that_never_succeeds_blocks_the_level(self):
        cases = [levels.Case(f"ci-{i}", "ci24", 1, 1, 1) for i in range(3)]
        cases += [levels.Case(f"other-{i}", L2[(0, 1, 2, 4)[i % 4]], 1, 1, 1) for i in range(32)]
        target = plan(cases)

        def fail(count):
            return lambda rows: [row.update(success=False) for row in rows[:count]]

        # 32/35 = 91.4% clears the 90% overall criterion in both cases.
        result = assess(target, observe(target, fail(3)))
        self.assertEqual(result["highest_meeting_criteria"], 1)
        self.assertEqual(result["levels"][2]["findings"], ["required_task_category_without_success:ci24"])
        self.assertEqual(assess(target, observe(target, fail(2)))["highest_meeting_criteria"], 2)

    def test_a_revoked_plan_suspends(self):
        target = plan(population())
        result = assess(target, observe(target), 2, {target.identity()})
        self.assertEqual((result["state"], result["reason"], result["effective_level_ceiling"]),
                         ("suspended", "qualification_plan_revoked", None))

    def test_tampered_or_malformed_observations_block(self):
        target = plan(population())
        mismatch, invalid = "qualification_check_population_mismatch", "qualification_observation_invalid"
        for name, reason, change in (
            ("extra field", invalid, lambda rows: rows[0].update(note="x")),
            ("not an object", invalid, lambda rows: rows.__setitem__(0, [])),
            ("repeated case", invalid, lambda rows: rows.append(dict(rows[0]))),
            ("unknown case", invalid, lambda rows: rows[0].update(case_id="other")),
            ("truthy success", invalid, lambda rows: rows[0].update(success=1)),
            ("boolean count", "invalid_count", lambda rows: rows[0].update(wall_ms=True)),
            ("negative count", "invalid_count", lambda rows: rows[0].update(tool_calls=-1)),
            ("fewer checks", mismatch, lambda rows: rows[0].update(claims_checked=2)),
            ("too many rows", invalid, lambda rows: rows.extend(dict(rows[0]) for _ in range(512))),
        ):
            with self.subTest(name=name):
                result = assess(target, observe(target, change))
                self.assertEqual((result["state"], result["reason"]), ("blocked", reason))
        good = observe(target)

        def sealed(**changes):
            body = {**{k: v for k, v in good.items() if k != "evidence_digest"}, **changes}
            return {**body, "evidence_digest": digest(body)}

        for reason, value in (
            ("qualification_observation_missing", None), ("qualification_observation_missing", sealed(note="x")),
            ("qualification_observation_scope_mismatch", sealed(plan_digest="0" * 64)),
            ("qualification_observation_scope_mismatch", sealed(scope="self-reported")),
            (invalid, sealed(rows={})),
            ("qualification_observation_digest_mismatch", {**good, "evidence_digest": "0" * 64}),
        ):
            with self.subTest(reason=reason):
                self.assertEqual(assess(target, value)["reason"], reason)

    def test_a_required_category_below_its_minimum_blocks_the_level(self):
        cases = [levels.Case(f"n-{i}", "numerical", 1, 1, 1) for i in range(2)]
        cases += [levels.Case(f"o-{i}", L2[i % 4], 1, 1, 1) for i in range(24)]
        result = assess(plan(cases), observe(plan(cases)))
        self.assertEqual(result["levels"][2]["findings"], ["required_task_category_too_small"])


class LedgerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "levels.sqlite"
        self.ledger = LevelLedger(self.path, **ROLES)
        self.runs = 0

    def record(self, change=None, *, subject="agent", cases=None, name="plan"):
        self.runs += 1
        target = plan(cases or population(), name)
        return self.ledger.record(evaluator="evaluator", subject=subject, plan=target,
                                  observation=observe(target, change, wall=self.runs))

    def promote(self, body, level=2, **changes):
        return self.ledger.promote(**{"human": "human", "subject": body["subject"],
                                      "assessment": body["assessment_digest"], "level": level, **changes})

    def test_scoring_alone_never_grants_a_level(self):
        body = self.record()
        self.assertEqual(body["highest_meeting_criteria"], 2)
        self.assertIsNone(self.ledger.current("agent"))
        event = self.promote(body)
        self.assertEqual((event["from_level"], event["level"], event["production_authorized"]), (None, 2, False))
        self.assertEqual(self.ledger.current("agent"), 2)

    def test_promotion_needs_a_separate_human_and_met_criteria(self):
        body = self.record()
        for name in ("evaluator", "revoker", "agent"):
            with self.subTest(name=name), self.assertRaisesRegex(Denied, "independent_human_required"):
                self.promote(body, human=name)
        with self.assertRaisesRegex(Denied, "independent_human_required"):
            self.promote(self.record(subject="human"))
        with self.assertRaisesRegex(Denied, "level_criteria_not_met"):
            self.promote(body, 3)
        with self.assertRaisesRegex(Denied, "level_assessment_subject_mismatch"):
            self.promote(body, subject="someone-else")
        with self.assertRaisesRegex(Denied, "level_assessment_unknown"):
            self.promote(body, assessment="0" * 64)
        self.promote(body)
        with self.assertRaisesRegex(Denied, "level_not_a_promotion"):
            self.promote(body)
        with self.assertRaisesRegex(Denied, "authority_roles_must_be_distinct"):
            LevelLedger(self.path, **{**ROLES, "human_approvers": {"evaluator"}})
        with self.assertRaisesRegex(Denied, "independent_evaluator_required"):
            self.ledger.record(evaluator="agent", subject="agent", plan=plan(population()), observation={})

    def test_a_worse_later_run_cannot_be_left_out(self):
        good = self.record()
        self.record(lambda rows: rows[0].update(security_violations=1))
        with self.assertRaisesRegex(Denied, "level_assessment_superseded"):
            self.promote(good)

    def test_evidence_counts_once_even_for_another_subject(self):
        target = plan(population())
        observation = observe(target)
        self.ledger.record(evaluator="evaluator", subject="agent", plan=target, observation=observation)
        with self.assertRaisesRegex(Denied, "level_evidence_already_recorded"):
            self.ledger.record(evaluator="evaluator", subject="other", plan=target, observation=observation)

    def test_the_same_results_in_another_order_are_not_new_evidence(self):
        target = plan(population())
        first = observe(target)
        body = {**{k: v for k, v in first.items() if k != "evidence_digest"}, "rows": first["rows"][::-1]}
        reordered = {**body, "evidence_digest": digest(body)}
        self.assertEqual(assess(target, first)["state"], "criteria_met_for_review")
        self.assertEqual((assess(target, reordered)["state"], assess(target, reordered)["reason"]),
                         ("blocked", "qualification_observation_order_invalid"))

    def test_regression_demotes_and_missing_evidence_suspends_without_a_human(self):
        self.promote(self.record())

        def regress(rows):
            for row, value in zip(rows, (2, 2, 1)):
                row["regressions"] = value

        self.record(regress)  # 5 of 48 checks = 10.4%, above the L1 limit of 10%
        self.assertEqual(self.ledger.current("agent"), 0)
        self.record(list.clear)
        self.assertIsNone(self.ledger.current("agent"))
        # A clean run afterwards does not restore the level by itself.
        self.record()
        self.assertIsNone(self.ledger.current("agent"))

    def test_revoked_evidence_restores_the_last_supported_level(self):
        first = self.record(cases=population(16, L2[:2]), name="first")
        self.promote(first, 1)
        second = self.record()
        self.promote(second)
        other = self.record(subject="other")
        self.promote(other)
        changes = self.ledger.withdraw(actor="revoker", identity=second["evidence_digest"])
        self.assertEqual([(row["subject"], row["from_level"], row["level"]) for row in changes], [("agent", 2, 1)])
        self.assertEqual(self.ledger.current("other"), 2)
        self.ledger.withdraw(actor="revoker", identity=first["plan_digest"])
        self.assertIsNone(self.ledger.current("agent"))
        with self.assertRaisesRegex(Denied, "qualification_evidence_revoked"):
            self.promote(second)
        with self.assertRaisesRegex(Denied, "independent_revoker_required"):
            self.ledger.withdraw(actor="human", identity="0" * 64)

    def test_revocation_never_undoes_an_earlier_demotion(self):
        self.promote(self.record(cases=population(16, L2[:2]), name="first"), 1)
        self.record(lambda rows: rows[0].update(security_violations=1))
        self.assertIsNone(self.ledger.current("agent"))
        top = self.record()
        self.promote(top)
        self.ledger.withdraw(actor="revoker", identity=top["assessment_digest"])
        self.assertIsNone(self.ledger.current("agent"))

    def test_state_survives_reopen_and_the_event_chain_is_checked(self):
        self.promote(self.record())
        reopened = LevelLedger(self.path, **ROLES)
        self.assertEqual(reopened.current("agent"), 2)
        self.assertEqual([row["action"] for row in reopened.events()], ["promote"])
        with self.assertRaisesRegex(Denied, "level_authority_changed"):
            LevelLedger(self.path, **{**ROLES, "human_approvers": {"replacement"}})
        with reopened._transaction() as conn:
            conn.execute("UPDATE events SET body=replace(CAST(body AS TEXT), 'human', 'other')")
        with self.assertRaisesRegex(Denied, "level_event_chain_broken"):
            reopened.events()

    def test_only_one_concurrent_promotion_succeeds(self):
        body = self.record()

        def attempt(_):
            try:
                return self.promote(body)["action"]
            except Denied as error:
                return str(error)

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(sorted(pool.map(attempt, range(2))), ["level_not_a_promotion", "promote"])


    def test_only_real_changes_are_recorded(self):
        self.record(lambda rows: rows[0].update(security_violations=1))
        self.assertEqual(self.ledger.events(), [])
        self.promote(self.record())
        self.record()
        self.assertEqual(len(self.ledger.events()), 1)

    def test_blocked_evidence_cannot_be_promoted(self):
        with self.assertRaisesRegex(Denied, "level_criteria_not_met"):
            self.promote(self.record(list.clear), 0)

    def test_a_partial_demotion_survives_an_unrelated_revocation(self):
        self.promote(self.record())
        lowered = self.record(cases=population(16, L2[:2]), name="small")
        self.assertEqual((lowered["state"], self.ledger.current("agent")), ("demotion_required", 1))
        self.assertEqual(self.ledger.withdraw(actor="revoker", identity="0" * 64), [])
        self.assertEqual(self.ledger.current("agent"), 1)

    def test_a_changed_assessment_or_a_broken_link_is_refused(self):
        body = self.record()
        with self.ledger._transaction() as conn:
            conn.execute("""UPDATE assessments SET body=CAST(replace(CAST(body AS TEXT),
                '"highest_meeting_criteria":2', '"highest_meeting_criteria":5') AS BLOB)""")
        with self.assertRaisesRegex(Denied, "level_assessment_integrity_failed"):
            self.promote(body, 5)
        for subject in ("one", "two"):
            self.promote(self.record(subject=subject))
        with self.ledger._transaction() as conn:
            conn.execute("DELETE FROM events WHERE seq=1")
        with self.assertRaisesRegex(Denied, "level_event_chain_broken"):
            self.ledger.events()

    def test_every_role_needs_a_member(self):
        for role in ROLES:
            with self.subTest(role=role), self.assertRaisesRegex(Denied, "authority_roles_must_be_distinct"):
                LevelLedger(self.path, **{**ROLES, role: set()})


if __name__ == "__main__":
    unittest.main()
