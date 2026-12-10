"""Exercise the actual isolated GF-M38 process and the frozen hand reference."""

from copy import deepcopy
import json
from pathlib import Path
import subprocess
import sys
import unittest

from gefi_quant.runway_worker import MAX_INPUT_BYTES


ROOT = Path(__file__).resolve().parents[1]
STUDY = ROOT / "tests/reference_studies/runway-2026-12-04-observed.json"
COMMAND = [
    sys.executable, "-I", "-S", "-B", "-c",
    "import sys; sys.path.insert(0, sys.argv[1]); from gefi_quant.runway_worker import main; raise SystemExit(main())",
    str(ROOT),
]


def invoke(raw):
    return subprocess.run(COMMAND, input=raw, capture_output=True, timeout=10, check=False)


def encode(value):
    return json.dumps(value, allow_nan=False).encode("utf-8")


class RunwayWorkerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = json.loads(STUDY.read_text())["cases"]
        cls.worked = next(row for row in cls.cases if row["id"] == "collection-delay-15-days")

    def assert_refused(self, process, code):
        self.assertEqual(process.returncode, 2)
        self.assertEqual(process.stdout, b"")
        self.assertEqual(process.stderr, code.encode("ascii") + b"\n")

    def test_all_frozen_cases_through_the_runtime_boundary(self):
        self.assertEqual(len(self.cases), 7)
        for case in self.cases:
            with self.subTest(case=case["id"]):
                process = invoke(encode(case["input"]))
                observed = case["observed"]
                if "errorCode" in observed:
                    self.assert_refused(process, observed["errorCode"])
                else:
                    self.assertEqual(process.returncode, 0, process.stderr)
                    self.assertEqual(process.stderr, b"")
                    self.assertEqual(json.loads(process.stdout), observed)

    def test_worked_artifact_is_exact_and_repeatable(self):
        config = self.worked["input"]
        first = invoke(encode(config))
        second = invoke(encode(dict(reversed(list(config.items())))))
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertTrue(first.stdout)
        self.assertEqual(first.stdout, second.stdout)
        result = json.loads(first.stdout)
        self.assertEqual(result["modelVersion"], "runway-1.0.0")
        self.assertEqual(result["experimentStatus"], "not_run")
        self.assertEqual(result["alertDeliveryStatus"], "not_measured")
        self.assertEqual(result["projection"]["reconciliationResidualMinor"], "0")

    def test_stale_refusal_and_warning_use_the_actual_producer(self):
        config = deepcopy(self.worked["input"])
        config["sourceObservedOn"] = "2025-01-01"
        self.assert_refused(invoke(encode(config)), "STALE_INPUT")
        config["stalePolicy"] = "allow_with_warning"
        process = invoke(encode(config))
        self.assertEqual(process.returncode, 0, process.stderr)
        output = json.loads(process.stdout)
        self.assertEqual(output["warnings"], ["stale_source_observation"])
        self.assertEqual(output["dataFreshness"]["ageDays"], 365)
        self.assertEqual(output["projection"], self.worked["observed"]["projection"])

    def test_invalid_json_and_body_budget_emit_no_artifact(self):
        for raw in (b"", b"{}", b'{"cash":{"currency":"USD","currency":"EUR"}}',
                    b'{"cash":NaN}', b"\xff", b"{}{}", b"[" * 2000):
            with self.subTest(raw=raw[:60]):
                code = "INPUT_FIELDS" if raw == b"{}" else "RUNWAY_INPUT_JSON"
                self.assert_refused(invoke(raw), code)
        self.assert_refused(invoke(b" " * (MAX_INPUT_BYTES + 1)), "RUNWAY_INPUT_LIMIT")

    def test_currency_mismatch_does_not_echo_caller_fields(self):
        config = deepcopy(self.worked["input"])
        config["cash"]["events"] = [{
            "id": "private_event_identifier", "date": "2026-02-01",
            "amountMinor": "100", "currency": "EUR",
        }]
        self.assert_refused(invoke(encode(config)), "CURRENCY_MISMATCH")

    def test_unexpected_producer_failure_does_not_emit_input_or_partial_output(self):
        invocation = COMMAND.copy()
        invocation[5] = (
            "import sys; from unittest.mock import patch; sys.path.insert(0, sys.argv[1]); "
            "from gefi_quant.runway_worker import main; "
            "patch('gefi_quant.runway_worker.plan_runway', side_effect=ValueError('private')).start(); "
            "raise SystemExit(main())"
        )
        process = subprocess.run(invocation, input=encode(self.worked["input"]), capture_output=True, timeout=10)
        self.assertEqual(process.returncode, 1)
        self.assertEqual(process.stdout, b"")
        self.assertEqual(process.stderr, b"RUNWAY_WORKER_FAILED\n")
