"""One receipt for the intelligence foundation, INT-01 to INT-05 (#1593 to #1597), that another person can reproduce.

    PYTHONPATH=platform/ci python3 -m intelligence.knowledge.foundation --source-sha "$(git rev-parse HEAD)"

It runs, once each, every test module that stands behind an issue, then reads from those results a case that must work and
the cases that must be refused for each threat. The source must be exactly the named commit, before and after.

An issue or a threat passes only if every one of its tests ran and passed. A skipped, missing or renamed test blocks it.
`open` lists what no test here can show. The receipt is the author's evidence: it is not a review, and it closes nothing.
"""
from __future__ import annotations

import argparse
import contextlib
import io
import json
import sys
import unittest
from pathlib import Path

from .. import canonical
from .admission import Refused
from .ci24 import CONTROLS, ROOT, verify_source

CONTRACT = "gefi.intel-foundation.local-evidence.v1"
NOT_PROVISIONED = "nothing is provisioned, so no live Cloudflare setting is tested"

# Issue -> the test modules behind it, and what they cannot show.
ISSUES = {
    1605: (("infra_isolation", "workers"), (NOT_PROVISIONED,)),
    1606: (("infra_identities", "workers"), (NOT_PROVISIONED, "identity provider and role holders are not chosen")),
    1607: (("infra_plan", "workers"), ("no deployment was rehearsed against an account",)),
    1608: (("infra_limits", "workers"), ("no budget, cap or retention age is approved", "nothing reports usage yet")),
    1610: (("assertions", "assertion_streams", "lane_assertions"), ()),
    1611: (("adapters", "integration"), ("no CI job writes browser journey evidence",)),
    1612: (("fingerprints", "pipeline"), ()),
    1613: (("backfill", "built_commit", "intake_hardening"),
           ("the owner has not said whether the read-only run over 85 real records (BACKFILL.md) is enough",)),
    1614: (("collector", "built_commit", "pipeline", "workers"), ("no artifact was collected through the Worker",)),
    1616: (("bounded_archive", "integration"), ("where the parser runs is not decided",)),
    1617: (("redaction", "intake"), ("where redaction runs is not decided",)),
    1618: (("ingest_auth", "intake", "intake_hardening", "workers"), ("who holds the ingestion key is not decided",)),
    1619: (("ingest_queue", "workers"), (NOT_PROVISIONED,)),
    1620: (("store_schema", "store_local_engine"), (NOT_PROVISIONED,)),
    1621: (("store_blobs", "store_local_engine"), (NOT_PROVISIONED,)),
    1622: (("store_register",), ("the live register was not imported",)),
    1623: (("store_rights", "knowledge_status"), ("no person has decided rights for real material",)),
    1624: (("store_backup",), ("recovery targets and where restore records live are not approved",)),
    1625: (("knowledge_admission", "knowledge_transitions", "knowledge_status"), ()),
    1626: (("knowledge_admission", "knowledge_transitions"), ("no real reviewer is named",)),
    1627: (("knowledge_release", "knowledge_rotation"), ("no production signing key exists",)),
    1628: (("knowledge_release", "knowledge_rotation"), ("no other machine was synchronized",)),
    1629: (("knowledge_ci24", "knowledge_ci24_removal"), ("the independent review is not done",)),
}

# Threat -> cases that must work, then cases that must be refused.
THREATS = {
    "unauthorized_access": (("ingest_auth.Accepts.test_valid_envelope_returns_exact_attribution",),
                            ("ingest_auth.Scope.test_cross_project_access_is_refused", "intake.Refusals.test_another_projects_key_cannot_write_here",
                             "store_blobs.Reads.test_cross_project_reads_fail_even_for_identical_bytes",
                             "knowledge_admission.Admission.test_revoked_right_or_role_prevents_signer_preflight",
                             "workers.Workers.test_the_worker_tests_pass_and_none_is_skipped")),
    "bad_signatures": (("knowledge_release.ReleaseTests.test_generation_is_deterministic_and_verifies_original_bytes",),
                       ("ingest_auth.Forgery.test_forged_and_wrong_key_signatures", "ingest_auth.Forgery.test_every_signed_field_is_bound",
                        "knowledge_release.ReleaseTests.test_changed_bytes_missing_members_and_wrong_key_fail",
                        "knowledge_rotation.Rotation.test_the_old_trust_never_accepts_new_data",
                        "workers.Workers.test_python_gives_every_shared_envelope_the_same_result")),
    "malformed_artifacts": (("bounded_archive.Extraction.test_valid_archive_extracts_inside_a_fresh_private_directory",
                             "bounded_archive.StrictJsonl.test_valid_document"),
                            ("bounded_archive.Extraction.test_traversal_and_unsafe_names_are_refused",
                             "bounded_archive.Extraction.test_zip_bomb_surrogate_is_stopped_by_ratio_while_decompressing",
                             "bounded_archive.StrictJsonl.test_duplicate_keys_top_level_and_nested",
                             "collector.Digest.test_mismatch_is_quarantined_and_not_opened")),
    "poisoned_metadata": (("store_register.CleanImport.test_counts_records_and_crosswalk",),
                          ("collector.Binding.test_malformed_metadata", "collector.CredentialIsolation.test_refusal_excludes_untrusted_metadata_redirect_and_member_labels",
                           "store_register.Staging.test_formula_injection_is_rejected_in_any_column_and_kept_verbatim",
                           "store_register.Staging.test_a_historical_id_can_never_move_to_another_record",
                           "knowledge_status.Facts.test_a_register_row_is_only_discovered_whatever_it_says_about_itself")),
    "duplicate_delivery": (("intake.Accept.test_another_run_or_revision_is_another_message",),
                           ("ingest_auth.Replay.test_concurrent_duplicate_nonce_is_accepted_exactly_once",
                            "ingest_queue.Idempotency.test_duplicate_delivery_of_one_message_gives_one_record",
                            "intake.Atomicity.test_of_many_concurrent_deliveries_exactly_one_is_stored",
                            "store_schema.HistoryCannotBeReplaced.test_replacing_any_row_is_refused_and_leaves_every_row_as_it_was")),
    "revoked_material": (("knowledge_release.ReleaseTests.test_rollback_is_explicit_and_cannot_replay_highest_or_a_nonce",),
                         ("knowledge_release.ReleaseTests.test_revoked_generation_cannot_be_read_reactivated_or_restored",
                          "knowledge_release.ReleaseTests.test_revoked_candidate_blocks_future_releases_and_old_feed_expires",
                          "knowledge_admission.Admission.test_revoked_content_does_not_return_under_another_revision_or_id",
                          "knowledge_status.Facts.test_revoked_text_is_revoked_in_every_revision_that_carries_it")),
    # A stolen ingestion key can still submit false evidence about its own repository. It stays in quarantine, under its key's
    # name, and nothing in quarantine can be reviewed or released.
    "compromised_collector": (("intake.Accept.test_a_delivery_is_redacted_then_stored_with_its_nonce",),
                              ("intake.Refusals.test_a_valid_key_cannot_submit_records_about_something_else",
                               "ingest_auth.Scope.test_key_lifecycle",
                               "ingest_queue.Idempotency.test_same_id_with_different_payload_is_refused_not_overwritten",
                               "store_rights.RightsPolicy.test_a_withdrawn_or_quarantined_artifact_is_denied_whatever_its_rights",
                               "knowledge_admission.Admission.test_missing_fabricated_and_unlicensed_evidence_are_refused",
                               "infra_isolation.CollectorEgress.test_only_the_collector_calls_out")),
}
MODULES = tuple(sorted({module for modules, _ in ISSUES.values() for module in modules}))


class _Outcomes(unittest.TestResult):
    """The worst outcome of every test, including its subtests and its class setup."""

    def __init__(self):
        super().__init__()
        self.outcomes: dict[str, str] = {}

    def _worse(self, test, outcome):
        self.outcomes[getattr(test, "test_case", test).id()] = outcome

    def startTest(self, test):
        super().startTest(test)
        self.outcomes[test.id()] = "missing"

    def addSuccess(self, test):
        if self.outcomes[test.id()] == "missing":
            self.outcomes[test.id()] = "passed"

    def addSubTest(self, test, subtest, err):
        if err is not None:
            self._worse(test, "failed")

    def addError(self, test, err):
        self._worse(test, "failed")

    def addFailure(self, test, err):
        self._worse(test, "failed")

    def addUnexpectedSuccess(self, test):
        self._worse(test, "failed")

    def addSkip(self, test, reason):
        self._worse(test, "skipped")

    def addExpectedFailure(self, test, err):
        self._worse(test, "skipped")


def _cases(suite):
    for item in suite:
        yield from _cases(item) if isinstance(item, unittest.TestSuite) else (item.id(),)


def run_module(name: str) -> dict[str, str]:
    """`{test id: outcome}`. A module that cannot be imported is one failed test, never an empty result."""
    suite = unittest.defaultTestLoader.loadTestsFromName(name)
    collected = list(_cases(suite))  # before the run, which empties the suite
    result = _Outcomes()
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        suite.run(result)
    return {**dict.fromkeys(collected or [name], "missing"), **result.outcomes}


def _summary(outcomes: dict[str, str]) -> dict:
    return {"outcome": "passed" if outcomes and set(outcomes.values()) == {"passed"} else "blocked", "tests": len(outcomes),
            "not_passed": {name: outcome for name, outcome in sorted(outcomes.items()) if outcome != "passed"}}


def evidence(results: dict[str, dict[str, str]], source_sha: str) -> dict:
    """The receipt for results that were already collected, by module name."""
    def case(name):
        module, rest = name.split(".", 1)
        return results.get(module, {}).get(f"tests.test_intelligence_{module}.{rest}", "missing")

    issues = {str(number): {**_summary({test: outcome for module in modules for test, outcome in
                                        (results.get(module) or {module: "missing"}).items()}),
                            "modules": list(modules), "open": list(gaps), "independent_review": "pending"}
              for number, (modules, gaps) in ISSUES.items()}
    threats = {name: {**_summary({test: case(test) for test in (*works, *refused)}), "works": list(works), "refused": list(refused)}
               for name, (works, refused) in THREATS.items()}
    distinct = {test: outcome for module in results.values() for test, outcome in module.items()}
    body = {"contract": CONTRACT, "source_sha": source_sha, "issues": issues, "threats": threats, "ci24_controls": sorted(CONTROLS),
            "tests": len(distinct), "tests_passed": sum(outcome == "passed" for outcome in distinct.values()),
            "all_passed": all(item["outcome"] == "passed" for item in (*issues.values(), *threats.values())),
            "independent_review": "pending"}
    return {**body, "receipt_sha256": canonical.digest(body)}


def qualify(source_sha: str, root: Path = ROOT) -> dict:
    verify_source(source_sha, root)
    for folder in (root / "platform" / "ci", root / "platform" / "ci" / "tests"):  # some tests import a helper by its bare name
        if str(folder) not in sys.path:
            sys.path.append(str(folder))
    results = {module: run_module(f"tests.test_intelligence_{module}") for module in MODULES}
    verify_source(source_sha, root)
    return evidence(results, source_sha)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--source-sha", required=True)
    try:
        receipt = qualify(parser.parse_args().source_sha)
    except Refused as refusal:
        print(json.dumps({"outcome": "blocked", "reason": str(refusal)}))
        return 1
    print(json.dumps(receipt, sort_keys=True, indent=1))
    return 0 if receipt["all_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
