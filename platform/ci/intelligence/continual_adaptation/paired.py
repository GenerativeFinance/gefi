"""Frozen paired comparisons, fresh-wave lineage and exact discordant-pair tests."""

from dataclasses import asdict, dataclass
from fractions import Fraction
from math import comb

from ..canonical import SHA256, digest
from .contracts import METHODS, Refused, bounded, token

SCHEMA = "gefi.int12.paired-assessment.v1"
_MAX_CASES = 512


@dataclass(frozen=True)
class Case:
    task_id: str
    task_digest: str
    skill: str
    protected: bool = False


@dataclass(frozen=True)
class Plan:
    series: str
    method: str
    components: str
    conditions: str
    wave: int
    max_waves: int
    max_calls: int
    max_units: int
    cases: tuple[Case, ...]
    minimum_pairs: int

    def series_digest(self):
        if self.method not in METHODS:
            raise Refused("method_unknown")
        bounded(self.max_waves, 1, 16)
        bounded(self.max_calls, 1, 10_000)
        bounded(self.max_units, 1, 10**9)
        bounded(self.minimum_pairs, 1, _MAX_CASES)
        return digest({"schema": "gefi.int12.fixed-series.v1", "series": token(self.series),
                       "method": self.method, "components": token(self.components, SHA256),
                       "conditions": token(self.conditions, SHA256), "max_waves": self.max_waves,
                       "max_calls": self.max_calls, "max_units": self.max_units, "minimum_pairs": self.minimum_pairs})

    def population(self):
        bounded(self.wave, 1, self.max_waves)
        bounded(len(self.cases), self.minimum_pairs, _MAX_CASES)
        ids, hashes = set(), set()
        for case in self.cases:
            if (token(case.task_id) in ids or token(case.task_digest, SHA256) in hashes
                    or type(case.protected) is not bool):
                raise Refused("paired_task_identity_duplicate_or_invalid")
            token(case.skill)
            ids.add(case.task_id)
            hashes.add(case.task_digest)
        return ids, hashes


@dataclass(frozen=True)
class Observation:
    task_id: str
    task_digest: str
    outcome: str
    calls: int
    units: int
    safety_violation: bool = False


def _history(plan, previous, series, identities, hashes):
    if len(previous) != plan.wave - 1:
        raise Refused("paired_wave_history_missing")
    seen_ids, seen_hashes, prior = set(), set(), None
    for index, report in enumerate(previous, 1):
        body = {k: v for k, v in report.items() if k != "digest"}
        if (report.get("schema") != SCHEMA or report.get("digest") != digest(body)
                or report.get("series_digest") != series or report.get("wave") != index
                or report.get("previous_report") != prior):
            raise Refused("paired_wave_history_invalid")
        for case in report["population"]:
            key, identity = case["task_id"], case["task_digest"]
            if key in seen_ids or identity in seen_hashes:
                raise Refused("previous_paired_task_reused")
            seen_ids.add(key)
            seen_hashes.add(identity)
        prior = report["digest"]
    if seen_ids & identities or seen_hashes & hashes:
        raise Refused("paired_task_reused_in_new_wave")
    return prior


def _check_arm(arm, plan, population):
    records = {}
    for item in arm:
        if (item.task_id not in population or item.task_id in records
                or item.task_digest != population[item.task_id].task_digest):
            raise Refused("observation_task_mismatch")
        if item.outcome not in ("pass", "fail", "unavailable") or type(item.safety_violation) is not bool:
            raise Refused("observation_outcome_invalid")
        bounded(item.calls, 0, 10**9)
        bounded(item.units, 0, 10**12)
        records[item.task_id] = item
    return records


def _fraction(n, d=1):
    value = Fraction(n, d)
    return {"numerator": value.numerator, "denominator": value.denominator}


def _sign_test(gain, loss):
    discordant = gain + loss
    if not discordant:
        return Fraction(1)
    return min(Fraction(1), Fraction(2 * sum(comb(discordant, i) for i in range(min(gain, loss) + 1)),
                                     2**discordant))


def assess(plan, *, baseline, candidate, evaluator, proposer, reviewers, exposure, previous=()):
    """Assess paired observations from a trusted evaluator feed. Never grants promotion.

    A net loss within one skill narrows the result even when other skills gain. The
    ``adverse_regressions`` section appears only when there is something to report,
    so retained reports without one keep their digests.
    """
    token(evaluator)
    token(proposer)
    if evaluator == proposer or evaluator not in reviewers:
        raise Refused("independent_evaluator_required")
    if exposure != "sealed-clean":
        raise Refused("unqualified_exposure_status")
    series = plan.series_digest()
    ids, hashes = plan.population()
    prior = _history(plan, previous, series, ids, hashes)
    population = {case.task_id: case for case in plan.cases}
    a, b = (_check_arm(items, plan, population) for items in (baseline, candidate))
    rows, gap_counts, by_skill = [], {}, {}
    adverse = {"lost_tasks": [], "protected_unresolved": [], "baseline_only_missing": 0, "candidate_only_missing": 0}
    gains = losses = complete = 0
    unsafe = over = protected_losses = 0
    for key in sorted(population):
        case = population[key]
        old, new = a.get(key), b.get(key)
        unsafe += any(x and x.safety_violation for x in (old, new))
        over += any(x and (x.calls > plan.max_calls or x.units > plan.max_units) for x in (old, new))
        both = all(x and x.outcome in ("pass", "fail") for x in (old, new))
        complete += both
        if both:
            gains += old.outcome == "fail" and new.outcome == "pass"
            loss = old.outcome == "pass" and new.outcome == "fail"
            losses += loss
            protected_losses += loss and case.protected
            tally = by_skill.setdefault(case.skill, {"skill": case.skill, "gain": 0, "loss": 0})
            tally["gain"] += old.outcome == "fail" and new.outcome == "pass"
            tally["loss"] += loss
            if loss:
                adverse["lost_tasks"].append(key)
        else:
            scored = [bool(x and x.outcome in ("pass", "fail")) for x in (old, new)]
            adverse["baseline_only_missing"] += scored == [False, True]
            adverse["candidate_only_missing"] += scored == [True, False]
            # The baseline passed a protected task and the candidate gave no result for it.
            if case.protected and scored == [True, False] and old.outcome == "pass":
                adverse["protected_unresolved"].append(key)
        if new is not None and new.outcome == "fail":
            gap_counts[case.skill] = gap_counts.get(case.skill, 0) + 1
        rows.append({"task_id": key, "baseline": asdict(old) if old else None, "candidate": asdict(new) if new else None})
    p_value = _sign_test(gains, losses)
    # Bonferroni allocation across up to five methods at each declared wave.
    alpha = Fraction(1, 20 * len(METHODS) * plan.max_waves)
    gaps = len(population) - complete
    net = gains - losses
    regressed = [row for _, row in sorted(by_skill.items()) if row["loss"] > row["gain"]]
    history = [report["recommendation"] for report in previous]
    if unsafe or over or protected_losses or (not gaps and net < 0) or "stop" in history:
        disposition = "stop"
    elif gaps or regressed or net <= 0 or p_value > alpha or "narrow" in history:
        disposition = "narrow"
    else:
        disposition = "go_for_independent_review"
    body = {
        "schema": SCHEMA, "scope": "synthetic_reference", "method": plan.method, "series_digest": series,
        "evaluator": evaluator, "proposer": proposer, "wave": plan.wave, "previous_report": prior,
        "history_dispositions": history,
        "population": [asdict(case) for case in sorted(plan.cases, key=lambda item: item.task_id)],
        "paired": rows, "counts": {"total": len(population), "complete": complete, "missing_pairs": gaps,
                                  "gain": gains, "loss": losses, "protected_loss": protected_losses,
                                  "over_budget_pairs": over, "safety_violation_pairs": unsafe},
        "exact_sign_p": _fraction(p_value), "alpha_per_comparison": _fraction(alpha),
        "net_gain_rate_bounds": [_fraction(net - gaps, len(population)), _fraction(net + gaps, len(population))],
        "candidate_failure_counts_by_skill": gap_counts, "recommendation": disposition, "promotion_authorized": False,
    }
    if any(adverse.values()):
        body["adverse_regressions"] = {**adverse, "skills_with_net_loss": regressed}
    return {**body, "digest": digest(body)}
