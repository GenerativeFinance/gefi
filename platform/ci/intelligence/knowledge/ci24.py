"""Run the fixed CI24 control fixtures and emit source-bound local receipts."""

import argparse
import contextlib
import hashlib
import inspect
import io
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from .. import canonical
from .admission import HEX, REVISION, Refused, matches

ROOT = Path(__file__).resolve().parents[4]
MAX_PATCH_BYTES = 1024 * 1024
SOURCE_PATHS = (":(top)platform/ci", ":(top).github/workflows", ":(top)infrastructure/cloudflare/intelligence")

# One independent hand-declared positive and negative fixture per control.
CONTROLS = {
    "redirect_credentials": ("intelligence_collector.CredentialIsolation.test_token_only_on_first_request_to_api",
                             "intelligence_collector.CredentialIsolation.test_redirect_back_to_api_host_does_not_get_token"),
    "digest": ("intelligence_collector.Positive.test_collects_bound_artifact_and_summarises_members",
               "intelligence_collector.Digest.test_mismatch_is_quarantined_and_not_opened"),
    "streaming": ("intelligence_collector.Digest.test_stream_collects_a_body_at_the_byte_limit",
                  "intelligence_collector.Digest.test_body_over_limit_while_streaming"),
    "decompression": ("intelligence_bounded_archive.Extraction.test_valid_archive_extracts_inside_a_fresh_private_directory",
                      "intelligence_bounded_archive.Extraction.test_zip_bomb_surrogate_is_stopped_by_ratio_while_decompressing"),
    "redaction": ("intelligence_redaction.Leakage.test_zero_canary_leakage_in_every_sink",
                  "intelligence_redaction.FailClosed.test_residual_secret_is_refused_not_returned"),
    "checkpoints": ("intelligence_backfill.Resume.test_crash_mid_run_resumes_without_reprocessing",
                    "intelligence_backfill.Integrity.test_tampered_checkpoint_is_refused_before_processing"),
    "jsonl": ("intelligence_bounded_archive.StrictJsonl.test_valid_document",
              "intelligence_bounded_archive.StrictJsonl.test_duplicate_keys_top_level_and_nested"),
    "attribution": ("intelligence_integration.OneJob.test_everything_binds_and_keeps_its_own_outcome",
                    "intelligence_integration.OneJob.test_a_document_from_another_attempt_is_rejected"),
    "sidecar_isolation": ("intelligence_publish.WorkflowSidecar.test_required_download_excludes_every_intelligence_sidecar",
                          "intelligence_publish.WorkflowSidecar.test_wildcard_required_download_is_refused_by_the_isolation_check"),
    "assertion_conflicts": ("intelligence_assertions.Compare.test_verdicts",
                            "intelligence_assertions.Compare.test_conflicting_outcomes_never_overwrite_the_same_assertion"),
    "fixture_semantics": ("intelligence_integration.FinancialCoverage.test_the_unchanged_fixture_still_passes",
                          "intelligence_integration.FinancialCoverage.test_a_replay_of_an_experiment_not_admitted_is_rejected"),
    "patch_binding": ("intelligence_knowledge_ci24.PatchBinding.test_exact_git_patch_matches_independent_receipt",
                      "intelligence_knowledge_ci24.PatchBinding.test_wrong_revision_and_changed_patch_refuse"),
}


def verify_patch(base: str, head: str, patch: bytes, expectation: dict) -> dict:
    """Verify caller-observed patch bytes and revisions against an independently retained receipt."""
    if (not isinstance(expectation, dict) or set(expectation) != {"base", "head", "patch_sha256"}
            or not all(matches(REVISION, expectation[field]) for field in ("base", "head"))
            or expectation["base"] == expectation["head"] or not matches(HEX, expectation["patch_sha256"])):
        raise Refused("patch_expectation_invalid")
    if (base, head) != (expectation["base"], expectation["head"]):
        raise Refused("patch_revision_mismatch")
    if not isinstance(patch, bytes) or not 1 <= len(patch) <= MAX_PATCH_BYTES:
        raise Refused("patch_size_invalid")
    digest = hashlib.sha256(patch).hexdigest()
    if digest != expectation["patch_sha256"]:
        raise Refused("patch_digest_mismatch")
    return {"base": base, "head": head, "patch_sha256": digest, "patch_bytes": len(patch)}


def run_case(name: str, root: Path = ROOT) -> dict:
    target = f"tests.test_{name}"
    suite = unittest.defaultTestLoader.loadTestsFromName(target)
    if suite.countTestCases() != 1:
        return {"test": target, "outcome": "blocked", "collected": suite.countTestCases(), "executed": 0}
    test = suite
    while isinstance(test, unittest.TestSuite):
        test = next(iter(test))
    source = inspect.getsourcefile(type(test))
    expected = root / "platform" / "ci" / "tests" / f"test_{name.split('.')[0]}.py"
    if test.id() != target or source is None or Path(source).resolve() != expected.resolve():
        return {"test": target, "outcome": "blocked", "collected": 0, "executed": 0}
    result = unittest.TestResult()
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        suite.run(result)
    counts = {"errors": len(result.errors), "failures": len(result.failures), "skipped": len(result.skipped),
              "expected_failures": len(result.expectedFailures), "unexpected_successes": len(result.unexpectedSuccesses)}
    passed = result.testsRun == 1 and not any(counts.values())
    return {"test": target, "outcome": "passed" if passed else "failed", "collected": 1,
            "executed": result.testsRun, **counts}


def git(root: Path, *args: str, index: str | None = None, check: bool = True) -> str:
    try:
        return subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, timeout=60, check=check,
                              env={**os.environ, "GIT_INDEX_FILE": index} if index else None).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        raise Refused("candidate_git_unavailable") from None


def verify_source(expected_sha: str, root: Path) -> None:
    """The working tree must hold exactly the named commit.

    `git status` trusts per-file flags such as `assume-unchanged`, which hide an edit. A new index has no flags and no
    cached file times, so Git reads and hashes every file again.
    """
    if (not matches(REVISION, expected_sha) or git(root, "rev-parse", "HEAD") != expected_sha
            or git(root, "status", "--porcelain")):
        raise Refused("qualification_source_unverified")
    with tempfile.TemporaryDirectory() as directory:
        index = str(Path(directory) / "index")
        git(root, "read-tree", expected_sha, index=index)
        git(root, "update-index", "-q", "--refresh", index=index, check=False)  # exits 1 when a file differs
        if git(root, "diff-files", "--name-only", "--", *SOURCE_PATHS, index=index):
            raise Refused("qualification_source_unverified")
    # An ignored module could still be imported in place of a tracked one.
    if any(name.endswith((".py", ".so", ".ts")) for name in git(root, "ls-files", "--others", "--", *SOURCE_PATHS).splitlines()):
        raise Refused("qualification_source_unverified")


def qualify(expected_sha: str, root: Path = ROOT) -> dict:
    verify_source(expected_sha, root)
    cases = {}
    receipts = []
    for control, (positive, negative) in CONTROLS.items():
        for name in (positive, negative):
            if name not in cases:
                cases[name] = run_case(name, root)
        body = {"control": control, "source_sha": expected_sha, "positive": cases[positive], "negative": cases[negative],
                "outcome": "passed" if cases[positive]["outcome"] == cases[negative]["outcome"] == "passed" else "blocked"}
        receipts.append({**body, "receipt_sha256": canonical.digest(body)})
    verify_source(expected_sha, root)
    return {"contract": "gefi.intel-ci24.local-evidence.v1", "source_sha": expected_sha, "controls": receipts,
            "unique_test_cases": len(cases), "executed_test_cases": sum(case["executed"] for case in cases.values()),
            "all_controls_passed": all(receipt["outcome"] == "passed" for receipt in receipts),
            "independent_review": "pending"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-sha", required=True)
    args = parser.parse_args()
    try:
        receipt = qualify(args.source_sha)
    except Refused as refusal:
        print(json.dumps({"outcome": "blocked", "reason": str(refusal)}))
        return 1
    print(json.dumps(receipt, sort_keys=True, indent=2))
    return 0 if receipt["all_controls_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
