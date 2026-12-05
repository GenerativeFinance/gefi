"""GF-M49 forecast-accuracy study (#161): known answers, knowability, gates and reproduction."""
import copy
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent / "services" / "quant-engine")]

import synthetic_invoice_dgp as dgp  # noqa: E402
import working_capital_forecast_experiment as x  # noqa: E402

D = lambda s: date.fromisoformat(s).toordinal()  # noqa: E731
PROTOCOL = json.loads(x.PROTOCOL.read_text())


def tiny_data(invoices=(), bills=()):
    cal = dgp.Calendar(date(2025, 1, 1), date(2025, 12, 31), ["01-01", "07-04", "12-25"])
    entity = {"id": "w999", "params": {"collectionEpisodeAffected": [], "paymentDisruptionAffected": []},
              "invoices": list(invoices), "bills": list(bills)}
    return {"calendar": cal, "lag": 3, "entities": [entity], "collectionEpisodes": [], "paymentDisruptions": []}, entity


class Calendar(unittest.TestCase):
    def test_business_days_holidays_and_lag(self):
        cal = dgp.Calendar(date(2025, 1, 1), date(2025, 12, 31), ["01-01", "07-04", "12-25"])
        self.assertFalse(cal.is_business(D("2025-01-01")))  # holiday on a Wednesday
        self.assertEqual(cal.roll_forward(D("2025-07-04")), D("2025-07-07"))  # Friday holiday -> Monday
        # Friday 2025-03-07 + 3 business days -> Wednesday 2025-03-12.
        self.assertEqual(dgp.reported(cal, 3, D("2025-03-07")), D("2025-03-12"))
        self.assertEqual(x.origins_for(cal, ["2025-01", "2025-06"]), [D("2025-01-02"), D("2025-06-02")])


class Knowability(unittest.TestCase):
    def test_open_items_and_lateness_follow_the_reporting_lag(self):
        origin = D("2025-03-12")  # Wednesday
        data, e = tiny_data(invoices=[
            (0, D("2025-02-03"), D("2025-03-05"), 100, D("2025-03-06")),  # paid Thu, reported Tue 03-11: known
            (1, D("2025-02-03"), D("2025-03-05"), 200, D("2025-03-10")),  # paid Mon, reported Thu 03-13: open
            (2, D("2025-03-07"), D("2025-04-07"), 300, None),               # issued Fri, reported Wed 03-12: open
            (3, D("2025-03-10"), D("2025-04-10"), 400, None),               # issued Mon, reported 03-13: unknown
        ])
        open_items, lateness, paid = x.known_state(data, e, origin, "receivables")
        self.assertEqual([i["index"] for i in open_items], [1, 2])
        self.assertEqual(lateness, [(D("2025-03-06"), 1)])
        self.assertEqual(paid, [(D("2025-03-06"), 100)])
        self.assertEqual(x.cutoff_violations(data, [{"origin": origin, "arOpen": open_items, "apOpen": []}]), 0)

    def test_trailing_median_low_floor_and_minimum(self):
        o = D("2025-06-02")
        late = [(o - 10, 9), (o - 20, 3), (o - 30, -4), (o - 40, 5), (o - 300, 50)]
        self.assertEqual(x.trailing_median_delay(late, o, 182, 4), (3, 4))  # median_low of -4, 3, 5, 9
        self.assertEqual(x.trailing_median_delay([(o - 1, -6), (o - 2, -2)], o, 182, 2), (0, 2))
        self.assertEqual(x.trailing_median_delay(late, o, 182, 5), (None, 4))

    def test_canary_is_flagged(self):
        data, _ = tiny_data()
        unit = {"origin": D("2025-03-12"), "arOpen": [], "apOpen": []}
        self.assertTrue(x.canary_refused(data, [unit]))


class Forecasts(unittest.TestCase):
    origin = D("2025-03-03")  # Monday
    items = [{"index": 0, "issued": D("2025-02-01"), "due": D("2025-02-24"), "amount": 1000, "paid": D("2025-03-11")},
             {"index": 1, "issued": D("2025-02-10"), "due": D("2025-03-05"), "amount": 2000, "paid": D("2025-03-24")},
             {"index": 2, "issued": D("2025-02-20"), "due": D("2025-05-30"), "amount": 4000, "paid": D("2025-06-10")},
             {"index": 3, "issued": D("2025-02-20"), "due": D("2025-03-20"), "amount": 8000, "paid": D("2025-02-28")}]

    def test_model_buckets_by_due_plus_delay_and_leaves_overdue_unscheduled(self):
        _, out, buckets = x.model_forecast(self.items, self.origin, 10, 13, "receivables", "w999")
        # item 0: due 02-24 + 10 = 03-06 (week 1); item 1: 03-15 (week 2); item 2: 06-09, beyond 13 weeks
        # (06-02) -> deferred; item 3: 03-30 (week 4).
        self.assertEqual(buckets[:5], [1000, 2000, 0, 8000, 0])
        self.assertEqual(out["amountByStatusMinor"]["deferred"], "4000")
        _, out, buckets = x.model_forecast(self.items, self.origin, 3, 13, "receivables", "w999")
        self.assertEqual(out["amountByStatusMinor"]["overdue_unresolved"], "1000")  # 02-27 < origin
        self.assertEqual(sum(buckets), 10000)

    def test_baseline_actual_and_cash_gap(self):
        self.assertEqual(x.baseline_forecast(self.items, self.origin, 13)[:3], [3000, 0, 8000])
        self.assertEqual(x.actual(self.items, self.origin, 13)[:4], [0, 1000, 0, 2000])  # item 3 paid before origin
        self.assertEqual(x.cash_gap(500, [0, 100, 0], [300, 400, 0]), 100)  # 500 -> 200 -> -100 -> -100
        self.assertEqual(x.cash_gap(500, [100], [50]), 0)

    def test_cluster_interval_of_a_constant_is_that_constant(self):
        iv = x.cluster_interval({f"e{k}": [2.0, 2.0] for k in range(25)}, 200, 1, 0.95)
        self.assertEqual((iv["estimate"], iv["lower"], iv["upper"], iv["clusters"]), (2.0, 2.0, 2.0, 25))


class Decision(unittest.TestCase):
    def _result(self, upper, lower=-5.0, missing=0):
        metrics = {c["metricId"]: {"value": 0} for c in PROTOCOL["criteria"]}
        for key in ("collection-weekly-mae-difference", "payment-weekly-mae-difference", "cash-gap-abs-error-difference"):
            metrics[key] = {"value": -1.0, "interval": {"lower": lower, "upper": upper}}
        metrics["model-output-missing-count"] = {"value": missing}
        return {"metrics": metrics}

    def test_status_rule(self):
        self.assertEqual(x.decide(PROTOCOL, self._result(-1.0))["status"], "passed")
        self.assertEqual(x.decide(PROTOCOL, self._result(1.0))["status"], "inconclusive")
        self.assertEqual(x.decide(PROTOCOL, self._result(3.0, lower=1.0))["status"], "failed")
        self.assertEqual(x.decide(PROTOCOL, self._result(-1.0, missing=1))["status"], "incomplete")
        broken = self._result(-1.0)
        broken["metrics"]["ageing-reconciliation-violation-count"] = {"value": 1}
        self.assertEqual(x.decide(PROTOCOL, broken)["status"], "failed")


class Pipeline(unittest.TestCase):
    def test_dgp_reproducible_and_strict(self):
        spec = copy.deepcopy(PROTOCOL["dgp"])
        spec.update(entities=3, firstDay="2023-01-02", lastDay="2023-06-30")
        self.assertEqual(dgp.generate(spec)["digest"], dgp.generate(copy.deepcopy(spec))["digest"])
        with self.assertRaises(ValueError):
            dgp.generate({**spec, "extra": 1})

    def test_development_never_reads_holdout_entities_or_2025(self):
        dev, final = PROTOCOL["partitions"]["development"], PROTOCOL["partitions"]["final"]
        self.assertLessEqual(dev["entityRange"][1], final["entityRange"][0])
        cal = dgp.Calendar(date(2023, 1, 2), date(2026, 12, 31), PROTOCOL["dgp"]["holidays"])
        last = max(x.origins_for(cal, dev["originMonths"])) + 7 * PROTOCOL["horizon"]["weeks"]
        self.assertLess(last, D(final["originMonths"][0] + "-01"))

    def test_final_stage_refuses_a_draft_protocol(self):
        with tempfile.TemporaryDirectory() as tmp:
            draft = Path(tmp) / "p.json"
            draft.write_text(json.dumps({**PROTOCOL, "registration": "draft"}))
            with mock.patch.object(x, "PROTOCOL", draft), mock.patch.object(x, "RESULTS", Path(tmp) / "r"):
                with self.assertRaisesRegex(SystemExit, "registered protocol"):
                    x.main(["--stage", "final"])
            self.assertFalse((Path(tmp) / "r").exists())


if __name__ == "__main__":
    unittest.main()
