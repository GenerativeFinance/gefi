"""#968 scope 7: observed coverage from saved runs (missing, duplicate and superseded runs) and the policy model."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest

import cancellation_alternatives as alt

REQUIRED = "Platform / Required"


def stamp(minute):
    return f"2026-12-08T{10 + minute // 60:02d}:{minute % 60:02d}:00Z"


def run(run_id, head, created, conclusion, required_at=None, job_min=0):
    jobs = []
    if job_min:
        jobs.append({"name": "Platform / Python", "conclusion": conclusion, "started_at": stamp(created), "completed_at": stamp(created + job_min)})
    if required_at is not None:
        jobs.append({"name": REQUIRED, "conclusion": conclusion, "started_at": stamp(required_at), "completed_at": stamp(required_at)})
    return {"id": run_id, "head_sha": head, "created_at": stamp(created), "updated_at": stamp(required_at or created),
            "conclusion": conclusion, "run_attempt": 1, "jobs": jobs}


def data(runs):
    return {"repo": "o/r", "workflows": {"platform-ci.yml": {"push": runs}}}


class ObservedTests(unittest.TestCase):
    def test_duplicate_run_ids_and_reruns_of_a_head_count_once(self):
        runs = [run(1, "a", 0, "cancelled", job_min=1),
                run(1, "a", 0, "cancelled", job_min=1),  # the same run listed twice (page drift)
                run(2, "a", 3, "success", required_at=13, job_min=10),  # a rerun of head a
                run(3, "b", 20, "success", required_at=30, job_min=10)]
        listed = alt.push_runs(data(runs))
        self.assertEqual([r["id"] for r in listed], [1, 2, 3])
        seen = alt.observed(listed)
        self.assertEqual((seen["runs"], seen["heads"], seen["covered"], seen["superseded"]), (3, 2, 2, 1))
        self.assertEqual((seen["concluded_job_min"], seen["cancelled_job_min"]), (20.0, 1.0))
        self.assertEqual(seen["waits"], [])

    def test_superseded_heads_wait_for_the_next_covering_required(self):
        runs = [run(1, "a", 0, "cancelled", job_min=1), run(2, "b", 1, "cancelled", job_min=2),
                run(3, "c", 4, "failure", required_at=16, job_min=12), run(4, "d", 20, "cancelled", job_min=1)]
        seen = alt.observed(alt.push_runs(data(runs)))
        self.assertEqual((seen["heads"], seen["covered"], seen["superseded"]), (4, 1, 3))
        self.assertEqual(seen["waits"], [16.0, 15.0])  # a: 0 -> 16, b: 1 -> 16; a failure still covers
        self.assertEqual(seen["trailing_uncovered"], 1)  # d has no later covering run in the window

    def test_first_parent_commits_without_a_run_are_missing_and_uncovered(self):
        runs = [run(1, "a", 0, "cancelled"), run(2, "b", 2, "cancelled"), run(3, "d", 5, "success", required_at=15)]
        seen = alt.observed(alt.push_runs(data(runs)), first_parent=["z", "a", "b", "c", "d", "e"])
        self.assertEqual(seen["missing"], ["c"])  # inside the sampled range; z and e are outside it
        self.assertEqual((seen["heads"], seen["covered"]), (4, 1))
        self.assertEqual(seen["waits"], [15.0, 13.0])  # c has no run time, so no wait

    def test_heads_without_a_retained_run_have_no_time_and_are_counted(self):
        runs = [run(1, "a", 0, "cancelled"), run(2, "c", 4, "success", required_at=14)]
        seen = alt.observed(alt.push_runs(data(runs)), first_parent=["a", "b", "c", "d"])
        # b sits between retained runs (no run kept); d is outside the sampled range and not a head.
        self.assertEqual((seen["heads"], seen["covered"], seen["missing"]), (3, 1, ["b"]))
        self.assertEqual(seen["to_required"], [14.0, 10.0])  # a and c; b has no creation time
        self.assertEqual(seen["unknown"], {"no_retained_run": 1, "no_required_completion": 0})

    def test_a_concluded_run_without_a_required_completion_covers_but_has_no_time(self):
        skipped = run(2, "b", 3, "success", required_at=9)
        skipped["jobs"][0]["conclusion"] = "skipped"
        runs = [run(1, "a", 0, "cancelled"), skipped, run(3, "c", 10, "cancelled"), run(4, "d", 12, "failure", job_min=5)]
        seen = alt.observed(alt.push_runs(data(runs)))
        self.assertEqual((seen["heads"], seen["covered"]), (4, 2))
        self.assertEqual((seen["to_required"], seen["waits"]), ([], []))
        self.assertEqual(seen["unknown"], {"no_retained_run": 0, "no_required_completion": 4})

    def test_runs_without_a_concluded_result_do_not_cover(self):
        runs = [run(1, "a", 0, None), run(2, "b", 1, "startup_failure"), run(3, "c", 2, "skipped"),
                run(4, "d", 3, "success", required_at=13)]
        seen = alt.observed(alt.push_runs(data(runs)))
        self.assertEqual((seen["covered"], seen["waits"]), (1, [13.0, 12.0, 11.0]))

    def test_a_window_that_ends_before_the_covering_run_leaves_trailing_heads(self):
        runs = [run(1, "a", 0, "success", required_at=10), run(2, "b", 20, "cancelled"), run(3, "c", 21, "cancelled"),
                run(4, "d", 40, "success", required_at=50)]
        full = alt.observed(alt.push_runs(data(runs)))
        cut = alt.observed(alt.push_runs(data(runs), until=stamp(30)))
        self.assertEqual((full["trailing_uncovered"], full["waits"]), (0, [30.0, 29.0]))
        self.assertEqual((cut["heads"], cut["trailing_uncovered"], cut["waits"], cut["to_required"]), (3, 2, [], [10.0]))

    def test_window_filters(self):
        runs = [run(1, "a", 0, "cancelled"), run(2, "b", 10, "success", required_at=20), run(3, "c", 30, "success", required_at=40)]
        self.assertEqual([r["id"] for r in alt.push_runs(data(runs), since=stamp(10), until=stamp(30))], [2])


class SimulationTests(unittest.TestCase):
    def test_cancel_in_progress(self):
        out = alt.simulate([0, 5, 20], [(10, 20), (10, 20), (10, 20)], "cancel-in-progress")
        # push 0 is cancelled at 5 (half its duration: 10 job-min); 1 ends at 15 before push 2; 2 ends at 30.
        self.assertEqual((out["covered"], out["job_min"], out["waits"], out["own_waits"]), (2, 50.0, [15], [10, 10]))

    def test_supersede_pending_keeps_one_running_and_the_newest_pending(self):
        out = alt.simulate([0, 2, 4, 30], [(10, 5)] * 4, "supersede-pending")
        # 0 runs 0-10; 1 waits, then 2 replaces it and runs 10-20; 3 runs 30-40.
        self.assertEqual((out["covered"], out["job_min"]), (3, 15))
        self.assertEqual(out["waits"], [18])  # push 1 is first covered when push 2 finishes at 20
        self.assertEqual(sorted(out["own_waits"]), [10, 10, 16])
        self.assertEqual(out["trailing_uncovered"], 0)

    def test_run_all_covers_every_push(self):
        out = alt.simulate([0, 1, 2], [(10, 3), (12, 4), (8, 5)], "run-all")
        self.assertEqual((out["covered"], out["job_min"], out["waits"], sorted(out["own_waits"])), (3, 12, [], [8, 10, 12]))

    def test_sparse_pushes_are_all_covered_under_every_policy(self):
        for policy in alt.POLICIES:
            out = alt.simulate([0, 30, 60], [(10, 7)] * 3, policy)
            self.assertEqual((out["covered"], out["job_min"]), (3, 21), policy)

    def test_unknown_policy(self):
        with self.assertRaises(ValueError):
            alt.simulate([0], [(1, 1)], "queue-everything")


class CompareTests(unittest.TestCase):
    RUNS = [run(1, "a", 0, "cancelled", job_min=1), run(2, "b", 1, "success", required_at=11, job_min=10),
            run(3, "c", 40, "failure", required_at=52, job_min=12)]

    def test_compare_is_deterministic_and_reports_observed_and_policies(self):
        first = alt.compare(data(self.RUNS), seeds=5)
        self.assertEqual(first, alt.compare(data(self.RUNS), seeds=5))
        self.assertEqual(first["observed"]["covered"], 2)
        self.assertEqual(first["observed"]["wait_p50"], 11.0)
        self.assertEqual(first["draw_pool"]["runs"], 2)
        self.assertEqual(set(first["simulated"]), set(alt.POLICIES))
        self.assertEqual(first["simulated"]["run-all"]["covered"], [3, 3, 3])

    def test_no_concluded_run_to_draw_from(self):
        with self.assertRaises(ValueError):
            alt.compare(data([run(1, "a", 0, "cancelled")]), seeds=1)

    def test_cli_reads_a_saved_file(self):
        with tempfile.TemporaryDirectory() as directory:
            saved = Path(directory) / "runs.json"
            saved.write_text(json.dumps(data(self.RUNS)))
            parents = Path(directory) / "fp.txt"
            parents.write_text("a\nb\nx\nc\n")
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(alt.main([str(saved), "--seeds", "3", "--first-parent", str(parents), "--json"]), 0)
            result = json.loads(output.getvalue())
            self.assertEqual(result["observed"]["missing_heads"], ["x"])
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                self.assertEqual(alt.main([str(saved), "--seeds", "3"]), 0)
            self.assertIn("| supersede-pending |", output.getvalue())


FIXTURE = Path(__file__).resolve().parent.parent / "fixtures" / "968-cancellation"


def _picked(result):
    observed = result["observed"]
    keys = ("runs", "heads", "covered", "superseded_runs", "wait_p50", "wait_p95", "wait_n", "result_p50", "result_p95", "result_n",
            "time_unknown", "trailing_uncovered", "job_min", "cancelled_job_min")
    return {"window": result["window"], "run_ids": result["run_ids"],
            "observed": {key: observed[key] for key in keys} | {"missing_heads": len(observed["missing_heads"])},
            "simulated_median_seed": {policy: {key: value[1] for key, value in row.items() if key != "heads"} | {"heads": row["heads"]}
                                      for policy, row in result["simulated"].items()}}


class CompactInputTests(unittest.TestCase):
    RUNS = [run(1, "a", 0, "cancelled", job_min=1), run(2, "b", 1, "success", required_at=11, job_min=10),
            run(3, "c", 40, "failure", required_at=52, job_min=12)]

    def test_compact_round_trip_gives_the_same_comparison(self):
        source = data(self.RUNS)
        small = alt.compact(source, first_parent=["z", "a", "b", "x", "c", "y"])
        self.assertEqual(small["first_parent"], ["a", "b", "x", "c"])
        self.assertEqual(set(small["runs"][0]), {"id", "head_sha", "created_at", "conclusion", "required_completed_at", "job_min"})
        self.assertEqual(json.loads(alt.dump(small)), small)
        self.assertEqual(alt.compare(alt.expand(small), 5, small["first_parent"]), alt.compare(source, 5, small["first_parent"]))
        with self.assertRaises(ValueError):
            alt.expand(source)

    def test_cli_writes_and_reads_the_compact_input(self):
        with tempfile.TemporaryDirectory() as directory:
            saved, small = Path(directory) / "runs.json", Path(directory) / "small.json"
            saved.write_text(json.dumps(data(self.RUNS)))
            parents = Path(directory) / "fp.txt"
            parents.write_text("a\nb\nx\nc\n")
            self.assertEqual(alt.main([str(saved), "--first-parent", str(parents), "--write-input", str(small)]), 0)
            outputs = []
            for argv in ([str(saved), "--first-parent", str(parents)], [str(small)]):  # the compact file carries its span
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    alt.main(argv + ["--seeds", "3", "--json"])
                outputs.append(json.loads(output.getvalue()))
            self.assertEqual(outputs[0], outputs[1])
            self.assertEqual(outputs[1]["observed"]["missing_heads"], ["x"])


class Committed968EvidenceTests(unittest.TestCase):
    """The committed #968 input reproduces every number its index records, with no network and no git history."""

    def test_input_digest_and_denominators(self):
        index = json.loads((FIXTURE / "index.json").read_text())
        raw = (FIXTURE / index["input"]["file"]).read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), index["input"]["sha256"])
        source = json.loads(raw)
        self.assertEqual((len(source["runs"]), len(source["first_parent"])), (index["input"]["runs"], index["input"]["first_parent_span"]))
        self.assertEqual(len({run["id"] for run in source["runs"]}), len(source["runs"]))
        added = index["provenance"]["confirmed_additions"]["push"]
        self.assertTrue(set(added) <= {run["id"] for run in source["runs"]})

    def test_index_windows_are_reproduced(self):
        index = json.loads((FIXTURE / "index.json").read_text())
        source = json.loads((FIXTURE / index["input"]["file"]).read_text())
        runs = alt.expand(source)["workflows"]["platform-ci.yml"]["push"]
        for name, window in index["windows"].items():
            excluded = set(window.get("excluded_run_ids", []))
            subset = {"workflows": {"platform-ci.yml": {"push": [r for r in runs if r["id"] not in excluded]}}}
            result = alt.compare(subset, 100, source["first_parent"], until=window["until"])
            expected = {key: window[key] for key in ("window", "run_ids", "observed", "simulated_median_seed")}
            self.assertEqual(json.loads(json.dumps(_picked(result))), expected, name)

    def test_allocated_input_reproduces_its_windows_and_differs_only_in_job_min(self):
        index = json.loads((FIXTURE / "index.json").read_text())
        section = index["allocated_input"]
        raw = (FIXTURE / section["file"]).read_bytes()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), section["sha256"])
        fixed, legacy = json.loads(raw), json.loads((FIXTURE / index["input"]["file"]).read_text())
        self.assertEqual((fixed.get("job_min_basis"), legacy.get("job_min_basis")), ("allocated", None))
        self.assertEqual(fixed["first_parent"], legacy["first_parent"])
        strip = lambda runs: [{key: value for key, value in run.items() if key != "job_min"} for run in runs]
        self.assertEqual(strip(fixed["runs"]), strip(legacy["runs"]))  # same runs, heads, times and conclusions
        old = {run["id"]: run["job_min"] for run in legacy["runs"]}
        for run in fixed["runs"]:
            # Removing unallocated jobs can only lower a run's minutes, and only a cancelled run has any.
            self.assertLessEqual(run["job_min"], old[run["id"]] + 1e-9)
            if run["conclusion"] != "cancelled":
                self.assertAlmostEqual(run["job_min"], old[run["id"]], places=9)
        data = alt.expand(fixed)
        for name, window in section["windows"].items():
            result = alt.compare(data, 100, fixed["first_parent"], until=window["until"])
            expected = {key: window[key] for key in ("window", "run_ids", "observed", "simulated_median_seed")}
            self.assertEqual(json.loads(json.dumps(_picked(result))), expected, name)
            removed = sum(old[run["id"]] - run["job_min"] for run in fixed["runs"] if window["until"] is None or run["created_at"] < window["until"])
            self.assertEqual(round(removed, 1), section["unallocated_wall_min_removed"][name])
            legacy_window = index["windows"][name]
            self.assertEqual(window["simulated_median_seed"], legacy_window["simulated_median_seed"])  # the model draws concluded runs only
            self.assertEqual({k: v for k, v in window["observed"].items() if "job_min" not in k},
                             {k: v for k, v in legacy_window["observed"].items() if "job_min" not in k})


if __name__ == "__main__":
    unittest.main()
