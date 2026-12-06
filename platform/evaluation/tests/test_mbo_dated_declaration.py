"""Verify the dated-award MBO declaration and retain the earlier study."""

from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

from frozen_owner_study import replay
from gfm_experiments import run_experiment
from gefi_quant.cash import NumericalError
from gefi_quant.mbo import mbo_dated_vesting

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATION = json.loads((ENGINE / "declarations/mbo-1.1.0.json").read_text())
HISTORICAL = DECLARATION["evidence"]["historical"]


def archived_awards(config):
    transaction = config["transaction"]
    periods = transaction["debt"]["periods"]
    opening = periods[0]["startDate"]
    exit_date = date.fromisoformat(periods[transaction["exitPeriodCount"] - 1]["endExclusive"])
    late = (exit_date + timedelta(days=1)).isoformat()
    new = dict(config)
    vested = new.pop("vestedPpm")
    new["vestingSchedule"] = [
        {"vestDate": when, "awardPpm": ppm} for when, ppm in ((opening, vested), (late, 1_000_000 - vested)) if ppm
    ]
    return new


class DatedMboDeclarationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs, cls.outputs = (
            Draft202012Validator(DECLARATION[key], format_checker=FormatChecker())
            for key in ("inputSchema", "outputSchema")
        )
        cls.inputs.check_schema(cls.inputs.schema)
        cls.outputs.check_schema(cls.outputs.schema)
        cls.rows = replay(HISTORICAL["profile"])

    def test_binds_historical_population_and_revised_source(self):
        producer = DECLARATION["producer"]
        self.assertEqual(producer["entry"], f"{mbo_dated_vesting.__module__}.{mbo_dated_vesting.__name__}")
        for item in (producer, *producer["dependencies"], HISTORICAL["inputs"],
                     HISTORICAL["observations"], HISTORICAL["protocol"]):
            self.assertEqual(sha256((PLATFORM / item["path"]).read_bytes()).hexdigest(), item["sha256"])
        report = run_experiment("GF-M24")
        self.assertEqual(report["protocolSha256"], HISTORICAL["protocol"]["sha256"])
        self.assertEqual((report["population"]["referenceCases"], report["population"]["modelExecutions"],
                          report["status"], report["proof"], report["privacy"]),
                         (9, 12, "passed", "not_run", "not_run"))

    def test_equivalent_award_schedules_preserve_archived_economics(self):
        self.assertEqual(len(self.rows), 9)
        for row in self.rows:
            supplied = archived_awards(row["input"])
            before = row["observed"]
            with self.subTest(case=row["id"]):
                if "errorCode" in before:
                    with self.assertRaises(NumericalError) as error:
                        mbo_dated_vesting(supplied)
                    self.assertEqual(error.exception.code, before["errorCode"])
                else:
                    self.inputs.validate(supplied)
                    current = mbo_dated_vesting(supplied)
                    self.outputs.validate(current)
                    self.assertEqual(current.pop("modelVersion"), DECLARATION["producer"]["version"])
                    transaction = supplied["transaction"]
                    last_period = transaction["debt"]["periods"][transaction["exitPeriodCount"] - 1]
                    self.assertEqual(current.pop("vestingAsOfDate"), last_period["endExclusive"])
                    current.pop("vestingSchedule")
                    self.assertEqual(before["modelVersion"], HISTORICAL["version"])
                    self.assertEqual(current, {key: val for key, val in before.items() if key != "modelVersion"})

    def test_exit_day_cliff_is_earned_and_later_award_is_not(self):
        row = next(row for row in self.rows if row["id"] == "half-vested-incentive")
        supplied = archived_awards(row["input"])
        supplied["vestingSchedule"] = [
            {"vestDate": "2026-06-30", "awardPpm": 250_000},
            {"vestDate": "2027-01-01", "awardPpm": 250_000},
            {"vestDate": "2027-01-02", "awardPpm": 500_000},
        ]
        self.inputs.validate(supplied)
        current = mbo_dated_vesting(supplied)
        self.outputs.validate(current)
        self.assertEqual(current["experimentStatus"], DECLARATION["evidence"]["revised"]["experimentStatus"])
        self.assertEqual(current["vestedPpm"], 500_000)
        self.assertEqual([row["vestedAtExit"] for row in current["vestingSchedule"]], [True, True, False])
        self.assertEqual(current["stakeholderPayouts"], {"sponsor": "179", "managementCommon": "45", "managementIncentive": "6"})
        with self.assertRaises(ValidationError):
            self.inputs.validate({**supplied, "managementRolloverMinor": 10})
