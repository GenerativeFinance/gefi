"""Verify the same-run source recovery drill before release assessment."""

from native_profiles import read_report
from run import counts, postgres_counts, postgres_phase, valid_counts


def measured_recovery(path, revision):
    transcript = (path / "execution.txt").read_text().splitlines()
    if [line for line in transcript if line.startswith("candidate ")] != [f"candidate {revision}"]:
        return None
    report = read_report(path / "drill.json")
    recovery = report["recovery"]
    procedure = recovery["procedure"]
    rollforward = report["rollforward"]
    if (report["rollout"]["status"] != "failed" or recovery["recovery"] != "restored"
            or procedure["status"] != "passed" or procedure["executionScope"] != "actual_persistence"
            or procedure["events"] != ["backup", "restore", "reconcile", "rollback", "rollback-reconcile"]
            or rollforward["status"] != "passed" or rollforward["preExistingRowsChangedByMigration"] != []
            or report["final"]["changedTables"] != []):
        return None

    def phase(name, suite):
        return postgres_phase(path / f"drill-{name}.json", suite)

    prior_reads = phase("3-prior-read", "tests/cash-runs.test.ts")
    prior = postgres_counts([phase("1-prior-seed", "tests/cash-runs.test.ts"), prior_reads])
    procedure_phases = [phase(name, "tests/release-recovery-drill.integration.ts") for name in
                        ("2-rollout-and-recovery", "3b-prior-read-effects", "4-rollforward", "6-audit-continuity")]
    procedure_counts = postgres_counts(procedure_phases)
    candidate_reads = phase("5-candidate-read", "tests/cash-runs.test.ts")
    if not valid_counts(prior) or not valid_counts(procedure_counts) or not candidate_reads:
        return None
    passed_prior_reads = {name for name, outcome in prior_reads.items() if outcome == "passed"}
    passed_candidate_reads = {name for name, outcome in candidate_reads.items() if outcome == "passed"}
    if "failed" in candidate_reads.values() or passed_candidate_reads != passed_prior_reads:
        return None
    total = prior["passed"] + procedure_counts["passed"] + len(passed_candidate_reads)
    return counts(total, total)


def assess_recovery(path, job, revision):
    observed = None
    if isinstance(job, dict) and job.get("result") == "success":
        try:
            observed = measured_recovery(path, revision)
        except (OSError, ValueError, KeyError, TypeError):
            pass
    return {"name": "release-recovery-source-drill", "status": "passed" if valid_counts(observed) else "failed",
            "counts": observed, "reason": "Requires the seven PostgreSQL drill phases and same-candidate evidence."}
