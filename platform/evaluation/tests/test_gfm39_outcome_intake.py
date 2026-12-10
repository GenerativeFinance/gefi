"""Synthetic contract examples for intake, independent of forecast scoring."""

from dataclasses import replace
from hashlib import sha256
import json
import unittest

from gfm39_outcome_intake import (
    VERSION, ForecastOrigin, ForecastWindow, OutcomeAdmission, _match_outcomes, intake_outcomes, project_forecast_windows,
)


ORIGIN = ForecastOrigin(
    "tenant-fixture", "project-fixture", "fund-fixture", "run-fixture", "attempt-fixture",
    "fund-cash-model-1_0_0", "fund-cash-model-1.0.0", "1" * 64, "2" * 64, "3" * 64,
    "2026-12-31T12:00:00Z", "USD", 2,
)
ADMISSION = OutcomeAdmission(
    "tenant-fixture", "project-fixture", "fund-fixture", frozenset({"LP-A", "LP-B"}),
    "provider-fixture", "dataset-fixture", "snapshot-fixture", "4" * 64, "5" * 64, "6" * 64,
    "0" * 64, "2027-04-15T00:00:00Z", "synthetic", "permitted", "evaluation", "aggregate_metrics",
    "participant_local", "participant_local",
)
JAN_CALL = ForecastWindow("LP-A", "capital_call", "2027-01-01", "2027-02-01", "2027-01-15", "6300")
JAN_DIST = replace(JAN_CALL, kind="distribution", forecast_minor="5700")
FEB_DIST = replace(JAN_DIST, start="2027-02-01", end_exclusive="2027-03-01", posting_date="2027-02-15")
JAN_CLOSE = "2027-02-01T00:00:00Z"


def settlement(event, day, available_at, amount, window=JAN_CALL, revision=1):
    return {
        "eventId": event, "revision": revision, "lpId": window.lp_id, "kind": window.kind,
        "scheduledDate": window.posting_date, "settledDate": day, "availableAt": available_at,
        "amountMinor": amount,
    }


def coverage(window, available_at, status="complete"):
    return {
        "lpId": window.lp_id, "kind": window.kind, "start": window.start,
        "endExclusive": window.end_exclusive, "availableAt": available_at, "status": status,
    }


def snapshot(settlements=(), declarations=(), admission=ADMISSION, **patch):
    return json.dumps({
        "version": VERSION, "providerId": admission.provider_id, "datasetId": admission.dataset_id,
        "snapshotId": admission.snapshot_id, "fundId": admission.fund_id, "currency": "USD", "minorDigits": 2,
        "settlements": list(settlements), "coverage": list(declarations), **patch,
    }).encode()


def intake(records, cutoff, windows=(JAN_CALL,), origin=ORIGIN, admission=ADMISSION):
    bound = replace(admission, records_digest=sha256(records).hexdigest())
    return _match_outcomes(origin, list(windows), bound, records, cutoff)


class FundOutcomeIntakeTests(unittest.TestCase):
    def test_forecast_artifact_projects_paid_calls_instead_of_notices(self):
        artifact = {
            "runId": ORIGIN.run_id, "attemptId": ORIGIN.attempt_id, "manifestId": ORIGIN.manifest_digest,
            "modelVersionId": ORIGIN.model_version_id,
            "output": {
                "model": "GF-M39", "modelVersion": ORIGIN.model_version, "computationStatus": "computed",
                "configurationSha256": ORIGIN.configuration_digest, "currency": "USD", "minorDigits": 2,
                "cashFlowTable": [{
                    "periodIndex": 0, "startDate": JAN_CALL.start, "endExclusive": JAN_CALL.end_exclusive,
                    "postingDate": JAN_CALL.posting_date,
                }],
                "lpPlan": {"periods": [{
                    "startDate": JAN_CALL.start, "endExclusive": JAN_CALL.end_exclusive,
                    "lps": [{"lpId": "LP-A", "ordinaryCallMinor": "7300", "actualContributionMinor": "6300",
                             "distributionMinor": "5700"}],
                }]},
            },
        }
        recorded = json.dumps(artifact).encode()
        origin = replace(ORIGIN, artifact_digest=sha256(recorded).hexdigest())
        self.assertEqual(project_forecast_windows(origin, recorded), [JAN_CALL, JAN_DIST])
        records = snapshot(
            [settlement("payment", "2027-01-16", "2027-01-17T00:00:00Z", "6200")],
            [coverage(JAN_CALL, JAN_CLOSE), coverage(JAN_DIST, JAN_CLOSE)],
        )
        admission = replace(ADMISSION, records_digest=sha256(records).hexdigest())
        output = intake_outcomes(origin, recorded, admission, records, JAN_CLOSE)
        self.assertEqual(
            [(row["forecastMinor"], row["actualMinor"]) for row in output["matches"]],
            [("6300", "6200"), ("5700", "0")],
        )
        with self.assertRaisesRegex(ValueError, "receipt digest"):
            project_forecast_windows(origin, recorded + b" ")
        for field, value, error in [
            ("run_id", "another", "artifact identity"), ("model_version_id", "older", "artifact identity"),
            ("configuration_digest", "b" * 64, "producer, configuration or currency"),
            ("model_version", "fund-cash-1.0.0", "producer, configuration or currency"),
        ]:
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, error):
                project_forecast_windows(replace(origin, **{field: value}), recorded)
        artifact["output"]["lpPlan"]["periods"][0]["endExclusive"] = "2027-02-02"
        misaligned = json.dumps(artifact).encode()
        with self.assertRaisesRegex(ValueError, "periods do not align"):
            project_forecast_windows(replace(origin, artifact_digest=sha256(misaligned).hexdigest()), misaligned)

    def test_exact_magnitudes_and_separate_lp_and_flow_keys(self):
        large = "9007199254740993"
        lp_b = replace(JAN_CALL, lp_id="LP-B", forecast_minor="4200")
        windows = (JAN_DIST, lp_b, JAN_CALL)
        records = snapshot([
            settlement("first", "2027-01-16", "2027-01-17T12:00:00Z", large),
            settlement("partial", "2027-01-17", "2027-01-17T13:00:00Z", "2"),
            settlement("other-lp", "2027-01-16", "2027-01-17T13:00:00Z", "4200", lp_b),
            settlement("distribution", "2027-01-16", "2027-01-17T13:00:00Z", "5700", JAN_DIST),
        ], [coverage(window, JAN_CLOSE) for window in windows])
        output = intake(records, JAN_CLOSE, windows)
        self.assertEqual(
            [(row["lpId"], row["kind"], row["forecastMinor"], row["actualMinor"]) for row in output["matches"]],
            [("LP-A", "capital_call", "6300", "9007199254740995"),
             ("LP-A", "distribution", "5700", "5700"), ("LP-B", "capital_call", "4200", "4200")],
        )
        self.assertEqual(output["matches"][0]["settlementRevisions"], [
            {"eventId": "first", "revision": 1, "settledDate": "2027-01-16", "scheduledDate": "2027-01-15"},
            {"eventId": "partial", "revision": 1, "settledDate": "2027-01-17", "scheduledDate": "2027-01-15"},
        ])
        self.assertEqual(output["version"], VERSION)
        self.assertEqual(output["forecastOrigin"]["run_id"], ORIGIN.run_id)
        self.assertEqual(output["forecastOrigin"]["attempt_id"], ORIGIN.attempt_id)
        self.assertEqual(output["forecastOrigin"]["artifact_digest"], ORIGIN.artifact_digest)
        self.assertEqual(output["observationCutoff"], JAN_CLOSE)
        self.assertEqual(output["snapshot"]["recordsDigest"], sha256(records).hexdigest())
        self.assertEqual(output["snapshot"]["snapshotDigest"], ADMISSION.snapshot_digest)
        self.assertEqual(output["snapshot"]["population"], "synthetic")

    def test_open_missing_incomplete_and_certified_empty_are_distinct(self):
        records = snapshot(declarations=[
            coverage(JAN_CALL, "2027-02-02T00:00:00Z", "incomplete"),
            coverage(JAN_CALL, "2027-02-03T00:00:00Z"),
        ])
        for cutoff, status, amount in [
            ("2027-01-31T23:59:59.999999Z", "window_open", None),
            (JAN_CLOSE, "coverage_missing_or_incomplete", None),
            ("2027-02-02T10:00:00Z", "coverage_missing_or_incomplete", None),
            ("2027-02-03T00:00:00Z", "observed", "0"),
        ]:
            with self.subTest(cutoff=cutoff):
                row = intake(records, cutoff)["matches"][0]
                self.assertEqual((row["status"], row["actualMinor"], row["settlementRevisions"]), (status, amount, []))

    def test_delayed_report_and_late_settlement_use_different_dates(self):
        delayed = settlement("settlement", "2027-02-01", "2027-03-04T10:00:00Z", "5700", JAN_DIST)
        records = snapshot([delayed], [
            coverage(JAN_DIST, JAN_CLOSE),
            coverage(FEB_DIST, "2027-03-04T09:00:00Z", "incomplete"),
            coverage(FEB_DIST, "2027-03-04T11:00:00Z"),
        ])
        before = intake(records, "2027-03-04T09:00:00Z", (JAN_DIST, FEB_DIST))["matches"]
        self.assertEqual([row["actualMinor"] for row in before], ["0", None])
        self.assertEqual(before[1]["settlementRevisions"], [])
        after = intake(records, "2027-03-04T11:00:00Z", (JAN_DIST, FEB_DIST))["matches"]
        self.assertEqual([row["actualMinor"] for row in after], ["0", "5700"])
        self.assertEqual(after[1]["settlementRevisions"], [
            {"eventId": "settlement", "revision": 1, "settledDate": "2027-02-01", "scheduledDate": "2027-01-15"},
        ])

    def test_revision_rematches_both_windows_and_retains_old_snapshot(self):
        base = settlement("exit", "2027-01-28", "2027-01-30T00:00:00Z", "5300", JAN_DIST)
        correction = settlement("exit", "2027-02-04", "2027-03-05T00:00:00Z", "5800", JAN_DIST, revision=2)
        complete = [coverage(JAN_DIST, JAN_CLOSE), coverage(FEB_DIST, "2027-03-01T00:00:00Z")]
        new = replace(ADMISSION, snapshot_id="snapshot-corrected", snapshot_digest="a" * 64)
        corrected = snapshot([correction, base], complete + [
            coverage(JAN_DIST, "2027-03-06T00:00:00Z"), coverage(FEB_DIST, "2027-03-06T00:00:00Z"),
        ], admission=new)
        original = snapshot([base], complete)
        windows = (JAN_DIST, FEB_DIST)
        before = intake(original, "2027-03-02T00:00:00Z", windows)
        replay = intake(corrected, "2027-03-02T00:00:00Z", windows, admission=new)
        self.assertEqual(before["matches"], replay["matches"])
        self.assertNotEqual(before["snapshot"]["snapshotDigest"], replay["snapshot"]["snapshotDigest"])
        unsettled = intake(corrected, "2027-03-05T00:00:00Z", windows, admission=new)
        self.assertEqual(
            [(row["status"], row["actualMinor"]) for row in unsettled["matches"]],
            [("coverage_needs_refresh", None), ("coverage_needs_refresh", None)],
        )
        refreshed = intake(corrected, "2027-03-06T00:00:00Z", windows, admission=new)["matches"]
        self.assertEqual([row["actualMinor"] for row in refreshed], ["0", "5800"])
        self.assertEqual(refreshed[1]["settlementRevisions"][0]["revision"], 2)
        self.assertEqual(intake(original, "2027-03-02T00:00:00Z", windows), before)

    def test_void_is_append_only_and_requires_updated_coverage(self):
        original = settlement("call", "2027-01-15", "2027-01-17T00:00:00Z", "6300")
        voided = settlement("call", None, "2027-02-05T00:00:00Z", None, revision=2)
        records = snapshot([original, voided], [
            coverage(JAN_CALL, JAN_CLOSE), coverage(JAN_CALL, "2027-02-06T00:00:00Z"),
        ])
        for cutoff, expected in [(JAN_CLOSE, "6300"), ("2027-02-05T00:00:00Z", None),
                                 ("2027-02-06T00:00:00Z", "0")]:
            with self.subTest(cutoff=cutoff):
                self.assertEqual(intake(records, cutoff)["matches"][0]["actualMinor"], expected)

    def test_wrong_grant_project_fund_and_execution_boundary_fail_closed(self):
        records = snapshot()
        for field, value in [
            ("status", "blocked"), ("use", "training"), ("output", "raw_records"),
            ("project_id", "other"), ("tenant_id", "other"), ("fund_id", "other"),
            ("lp_ids", frozenset({"LP-B"})), ("execution_boundary", "tenant"),
        ]:
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "authorized|admitted LP"):
                intake(records, JAN_CLOSE, admission=replace(ADMISSION, **{field: value}))
        foreign = snapshot([settlement("other-lp", "2027-01-10", "2027-01-11T00:00:00Z", "1",
                                       replace(JAN_CALL, lp_id="LP-C"))])
        with self.assertRaisesRegex(ValueError, "admitted LP"):
            intake(foreign, JAN_CLOSE)

    def test_exact_bytes_source_and_currency_are_required(self):
        records = snapshot()
        admission = replace(ADMISSION, records_digest=sha256(records).hexdigest())
        with self.assertRaisesRegex(ValueError, "record bytes"):
            _match_outcomes(ORIGIN, [JAN_CALL], admission, records + b" ", JAN_CLOSE)
        for field, value in [("fundId", "other"), ("datasetId", "other"), ("providerId", "other"),
                             ("snapshotId", "other"), ("currency", "EUR"), ("minorDigits", 3), ("version", "v2")]:
            with self.subTest(field=field), self.assertRaisesRegex(ValueError, "identity, contract or currency"):
                intake(snapshot(**{field: value}), JAN_CLOSE)
        with self.assertRaisesRegex(ValueError, "duplicate JSON fields"):
            intake(b'{"version": "first", "version": "second"}', JAN_CLOSE)

    def test_cutoff_window_and_publication_order_are_enforced(self):
        records = snapshot()
        for cutoff in ["2026-12-31T11:59:59Z", "2027-04-15T00:00:01Z"]:
            with self.subTest(cutoff=cutoff), self.assertRaisesRegex(ValueError, "cutoff outside"):
                intake(records, cutoff)
        with self.assertRaisesRegex(ValueError, "window is not forward"):
            intake(records, JAN_CLOSE, origin=replace(ORIGIN, issued_at="2027-01-01T00:00:00.000001Z"))
        with self.assertRaisesRegex(ValueError, "window is not forward"):
            intake(records, JAN_CLOSE, windows=(replace(JAN_CALL, posting_date="2027-02-01"),))
        with self.assertRaisesRegex(ValueError, "overlapping"):
            intake(records, JAN_CLOSE, windows=(JAN_CALL, JAN_CALL))
        for instant in ["2027-01-14T23:59:59Z", "2027-04-15T00:00:00.000001Z"]:
            with self.subTest(instant=instant), self.assertRaisesRegex(ValueError, "invalid settled"):
                intake(snapshot([settlement("call", "2027-01-15", instant, "1")]), JAN_CLOSE)
        with self.assertRaisesRegex(ValueError, "invalid coverage"):
            intake(snapshot(declarations=[coverage(JAN_CALL, "2027-01-31T23:59:59Z")]), JAN_CLOSE)

    def test_visible_duplicate_or_moved_lp_revision_is_refused(self):
        original = settlement("call", "2027-01-15", "2027-01-17T00:00:00Z", "1")
        for invalid in [
            [original, original], [dict(original, revision=2)],
            [original, dict(original, revision=3, availableAt="2027-01-18T00:00:00Z")],
            [original, dict(original, revision=2)],
            [original, dict(original, lpId="LP-B", revision=2, availableAt="2027-01-18T00:00:00Z")],
        ]:
            with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError, "revision lineage"):
                intake(snapshot(invalid), JAN_CLOSE)
        declaration = coverage(JAN_CALL, JAN_CLOSE)
        with self.assertRaisesRegex(ValueError, "duplicate coverage"):
            intake(snapshot(declarations=[declaration, declaration]), JAN_CLOSE)

    def test_incompatible_amounts_and_aggregate_overflow_are_rejected(self):
        original = settlement("call", "2027-01-15", "2027-01-16T00:00:00Z", "9223372036854775807")
        for amount in [None, 100, "1.00", "01", "-1", "0", "9223372036854775808"]:
            with self.subTest(amount=amount), self.assertRaisesRegex(ValueError, "cash magnitude|invalid settled"):
                intake(snapshot([dict(original, amountMinor=amount)]), JAN_CLOSE)
        records = snapshot([original, dict(original, eventId="another", amountMinor="1")], [
            coverage(JAN_CALL, JAN_CLOSE),
        ])
        with self.assertRaisesRegex(ValueError, "signed 64-bit"):
            intake(records, JAN_CLOSE)
