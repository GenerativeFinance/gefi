"""Verify the same-run source recovery drill before release assessment."""

import re

from native_profiles import Rejected, digest, read_report
from run import ROOT, counts, postgres_counts, postgres_phase, valid_counts

REQUIREMENT = "Requires the seven PostgreSQL drill phases and same-candidate evidence."
CASH, DRILL = "tests/cash-runs.test.ts", "tests/release-recovery-drill.integration.ts"
# Receipt -> the DRILL_PHASE its invocation runs under, in the order scripts/test-release-recovery-drill.sh runs them.
PROCEDURE = {"2-rollout-and-recovery": "rollout", "3b-prior-read-effects": "prior-read",
             "4-rollforward": "rollforward", "6-audit-continuity": "final"}


def procedure_steps():
    """{DRILL_PHASE: the one test it runs}, read from the drill suite so its titles have a single home."""
    suite = (ROOT / "packages/db" / DRILL).read_text(encoding="utf-8")
    group = re.search(r'^describe\.runIf\([^\n]*?\)\("([^"]+)"', suite, re.MULTILINE)
    steps = dict(re.findall(r'^\s*it\.runIf\(phase === "([\w-]+)"\)\("([^"]+)"', suite, re.MULTILINE))
    if not group or set(steps) != set(PROCEDURE.values()) or len(set(steps.values())) != len(steps):
        raise Rejected("procedure_steps_unreadable")
    return {phase: f"{group.group(1)} {title}" for phase, title in steps.items()}


def state(record):
    summary = {key: record[key] for key in ("stateDigest", "auditDigest")}
    if not all(digest(value) for value in summary.values()):
        raise Rejected("state_digest_invalid")
    return summary


def require(facts):
    """The producer asserts these while it runs. A saved record that contradicts one of them is refused by name."""
    for name, holds in facts:
        if holds is not True:
            raise Rejected(name)


def measured_recovery(path, revision):
    transcript = (path / "execution.txt").read_text().splitlines()
    prior = [line for line in transcript if re.fullmatch("prior [0-9a-f]{40}", line)]
    require((
        ("candidate_revision_mismatch",
         [line for line in transcript if line.startswith("candidate ")] == [f"candidate {revision}"]),
        ("prior_revision_missing", len(prior) == 1 and prior != [f"prior {revision}"]),
        # The prior release's startup gate runs after its seed and again after the recovery it must accept.
        ("prior_startup_gate_unconfirmed", transcript.count("prior startup gate: passed") == 2),
    ))
    report = read_report(path / "drill.json")
    before, recovery, rollforward = report["preRollout"], report["recovery"], report["rollforward"]
    procedure, read, snapshot = recovery["procedure"], rollforward["read"], state(before["snapshot"])
    kept = before["snapshot"]["reconciliation"]["auditRowDigests"]
    require((
        ("rollout_not_failed", report["rollout"]["status"] == "failed"),
        ("rollout_fault_not_observed", type(report["rollout"]["smoke"]["runStatus"]) is int
         and report["rollout"]["smoke"]["runStatus"] != 200),
        ("recovery_not_restored", recovery["recovery"] == "restored"),
        ("restored_state_mismatch", state(recovery["recovered"]) == snapshot),
        ("procedure_not_actual_persistence", procedure["status"] == "passed"
         and procedure["executionScope"] == "actual_persistence"
         and procedure["events"] == ["backup", "restore", "reconcile", "rollback", "rollback-reconcile"]),
        ("procedure_snapshot_mismatch", state(procedure["snapshot"]) == snapshot),
        ("audit_continuity_lost:afterPriorReads", report["afterPriorReads"]["audit"]["continuous"] is True
         and isinstance(kept, list) and report["afterPriorReads"]["auditRowDigests"][:len(kept)] == kept),
        ("rollforward_not_passed", rollforward["status"] == "passed"),
        ("migration_changed_prior_rows", rollforward["preExistingRowsChangedByMigration"] == []),
        ("candidate_read_failed", read["runStatus"] == read["artifactStatus"] == read["reviewExportStatus"] == 200),
        ("artifact_digest_mismatch", digest(read["artifactSha256"])
         and read["artifactSha256"] == read["receiptArtifactSha256"] == read["artifactHeaderSha256"]),
        ("review_export_digest_mismatch", read["reviewExportSha256"] == before["accepted"]["reviewArtifactSha256"]),
        ("anonymous_read_allowed", read["unauthenticated"] == 401),
        ("foreign_organization_read_allowed", read["foreignOrganization"] in (403, 404)),
        ("audit_continuity_lost:rollforward", rollforward["sincePreRollout"]["audit"]["continuous"] is True),
        ("audit_continuity_lost:final", report["final"]["audit"]["continuous"] is True),
        ("final_tables_changed", report["final"]["changedTables"] == []),
    ))

    def phase(name, suite):
        try:
            outcomes = postgres_phase(path / f"drill-{name}.json", suite)
        except OSError:
            outcomes = None
        if not outcomes:
            raise Rejected(f"phase_missing_or_invalid:{name}")
        return outcomes

    prior_reads = phase("3-prior-read", CASH)
    prior = postgres_counts([phase("1-prior-seed", CASH), prior_reads])
    steps = procedure_steps()
    procedure_phases = [phase(name, DRILL) for name in PROCEDURE]
    # The four invocations discover the same tests, so only the one that ran tells a rollout receipt from an
    # audit receipt. Without this, exchanged receipts still summed to the same 15 of 15.
    for name, outcomes in zip(PROCEDURE, procedure_phases):
        if [test for test, outcome in outcomes.items() if outcome == "passed"] != [steps[PROCEDURE[name]]]:
            raise Rejected(f"phase_step_mismatch:{name}")
    procedure_counts = postgres_counts(procedure_phases)
    candidate_reads = phase("5-candidate-read", CASH)
    if not valid_counts(prior) or not valid_counts(procedure_counts):
        raise Rejected("phase_counts_invalid")
    passed_prior_reads = {name for name, outcome in prior_reads.items() if outcome == "passed"}
    passed_candidate_reads = {name for name, outcome in candidate_reads.items() if outcome == "passed"}
    if "failed" in candidate_reads.values() or passed_candidate_reads != passed_prior_reads:
        raise Rejected("candidate_reads_differ_from_prior_reads")
    total = prior["passed"] + procedure_counts["passed"] + len(passed_candidate_reads)
    return counts(total, total)


def assess_recovery(path, job, revision):
    observed, refusal = None, "job_not_successful"
    if isinstance(job, dict) and job.get("result") == "success":
        try:
            observed, refusal = measured_recovery(path, revision), "counts_invalid"
        except Rejected as error:
            refusal = str(error)
        except (OSError, ValueError, KeyError, TypeError) as error:
            refusal = f"evidence_unreadable:{type(error).__name__}"
    passed = valid_counts(observed)
    return {"name": "release-recovery-source-drill", "status": "passed" if passed else "failed",
            "counts": observed, "reason": REQUIREMENT if passed else refusal}
