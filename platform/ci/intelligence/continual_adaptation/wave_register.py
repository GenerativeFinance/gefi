"""Preregister paired waves, spend each task once, and summarise a series over time.

``paired.assess`` sees only the history its caller supplies. This register keeps
every registered wave, so a stopped or unfavourable series cannot be renamed and
scored again on the same tasks, and an unreported wave stays visible.
"""

from contextlib import contextmanager
from dataclasses import asdict
from fractions import Fraction
import sqlite3

from ..canonical import SHA256, digest, dumps, strict_loads
from .contracts import Refused, bounded, token
from .paired import SCHEMA as REPORT, assess

SCHEMA = "gefi.int12.longitudinal-summary.v1"
_COUNTS = ("total", "complete", "missing_pairs", "gain", "loss", "protected_loss", "over_budget_pairs",
           "safety_violation_pairs")


def _rate(value, total):
    value = Fraction(value, total)
    return {"numerator": value.numerator, "denominator": value.denominator}


class WaveRegister:
    """An evaluator-owned SQLite file, outside the proposer's access."""

    def __init__(self, path, *, evaluators):
        self._path = path
        self._evaluators = frozenset(token(name) for name in evaluators)
        if not self._evaluators:
            raise Refused("independent_evaluator_required")
        with self._transaction() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS waves (
                series TEXT NOT NULL, wave INTEGER NOT NULL, population TEXT NOT NULL, evaluator TEXT NOT NULL,
                proposer TEXT NOT NULL, max_waves INTEGER NOT NULL, report BLOB, PRIMARY KEY(series, wave))""")
            conn.execute("""CREATE TABLE IF NOT EXISTS tasks (
                method TEXT NOT NULL, task TEXT NOT NULL, series TEXT NOT NULL, PRIMARY KEY(method, task))""")

    @contextmanager
    def _transaction(self):
        conn = sqlite3.connect(self._path, isolation_level=None)
        try:
            conn.execute("BEGIN IMMEDIATE")
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    @staticmethod
    def _population(plan):
        plan.population()
        return digest([asdict(case) for case in sorted(plan.cases, key=lambda item: item.task_id)])

    @staticmethod
    def _reports(conn, series):
        rows = conn.execute("SELECT report FROM waves WHERE series=? ORDER BY wave", (series,)).fetchall()
        return [strict_loads(row[0]) if row[0] is not None else None for row in rows]

    def register(self, plan, *, evaluator, proposer):
        """Freeze a wave before any arm runs. A task can serve one series per method, whatever its outcome."""
        token(proposer)
        if evaluator not in self._evaluators or evaluator == proposer:
            raise Refused("independent_evaluator_required")
        series, population = plan.series_digest(), self._population(plan)
        with self._transaction() as conn:
            earlier = self._reports(conn, series)
            if len(earlier) != plan.wave - 1:
                raise Refused("wave_registration_out_of_order")
            if None in earlier:
                raise Refused("previous_wave_not_reported")
            if any(report["recommendation"] == "stop" for report in earlier):
                raise Refused("series_already_stopped")
            conn.execute("INSERT INTO waves VALUES (?, ?, ?, ?, ?, ?, NULL)",
                         (series, plan.wave, population, evaluator, proposer, plan.max_waves))
            try:
                conn.executemany("INSERT INTO tasks VALUES (?, ?, ?)",
                                 [(plan.method, case.task_digest, series) for case in plan.cases])
            except sqlite3.IntegrityError:
                raise Refused("paired_task_already_spent") from None
        return {"series_digest": series, "wave": plan.wave, "population_digest": population}

    def report(self, plan, *, evaluator, baseline, candidate, exposure):
        """Score a registered wave once, against the register's own history."""
        series, population = plan.series_digest(), self._population(plan)
        with self._transaction() as conn:
            row = conn.execute("SELECT population, evaluator, proposer, report FROM waves WHERE series=? AND wave=?",
                               (series, plan.wave)).fetchone()
            if row is None or row[0] != population:
                raise Refused("wave_not_registered")
            if row[1] != evaluator:
                raise Refused("independent_evaluator_required")
            if row[3] is not None:
                raise Refused("wave_already_reported")
            result = assess(plan, baseline=baseline, candidate=candidate, evaluator=evaluator, proposer=row[2],
                            reviewers=self._evaluators, exposure=exposure,
                            previous=self._reports(conn, series)[:plan.wave - 1])
            conn.execute("UPDATE waves SET report=? WHERE series=? AND wave=?", (dumps(result), series, plan.wave))
        return result

    def summary(self, series):
        """Totals over the series with every wave accounted for. Missing pairs widen the bounds."""
        token(series, SHA256)
        with self._transaction() as conn:
            reports = self._reports(conn, series)
            if not reports:
                raise Refused("series_unknown")
            planned = conn.execute("SELECT max_waves FROM waves WHERE series=?", (series,)).fetchone()[0]
        bounded(planned, 1, 16)
        done = [report for report in reports if report is not None]
        if any(report["schema"] != REPORT or report["digest"] != digest(
                {k: v for k, v in report.items() if k != "digest"}) for report in done):
            raise Refused("wave_report_integrity_failed")
        counts = {key: sum(report["counts"][key] for report in done) for key in _COUNTS}
        net, gaps = counts["gain"] - counts["loss"], counts["missing_pairs"]
        dispositions = [report["recommendation"] for report in done]
        if "stop" in dispositions:
            disposition = "stop"
        elif len(done) < planned:
            disposition = "incomplete"
        else:
            disposition = "narrow" if "narrow" in dispositions else "go_for_independent_review"
        body = {"schema": SCHEMA, "scope": "synthetic_reference", "series_digest": series, "planned_waves": planned,
                "reported_waves": len(done), "registered_without_report": len(reports) - len(done),
                "reports": [report["digest"] for report in done],
                "net_gain_by_wave": [report["counts"]["gain"] - report["counts"]["loss"] for report in done],
                "counts": counts,
                "net_gain_rate_bounds": ([_rate(net - gaps, counts["total"]), _rate(net + gaps, counts["total"])]
                                         if done else None),
                "adverse_waves": [report["wave"] for report in done if "adverse_regressions" in report],
                "recommendation": disposition, "promotion_authorized": False}
        return {**body, "digest": digest(body)}
