"""Test targets the Rust lane must have run, per crate.

`cargo test` exits 0 for a target that ran nothing: a target compiled out on another OS, behind a feature the
command did not enable, or emptied by an edit. The lane used to add every `test result` line into one crate
total, so the 15 unit tests of the verifier kept `zk-verifier-tests` passing whether or not its observation
sequence target ran a case. Each target named here must report at least one passing case in the lane's own
`cargo test` output; `bounded_checks.cargo_counts` reads the output per target.

`tests/test_evidence_names.py` keeps this table equal to the crates: every `tests/*.rs` file is either a
mandatory target or a feature target, and a crate without a unit target has no unit tests.
"""
import bounded_checks

CRATES = {
    "secure-aggregation": {
        "manifest": "services/secure-aggregation/Cargo.toml",
        "targets": ("unittests src/main.rs",),
    },
    "zk-verifier": {
        "manifest": "services/zk-verifier/Cargo.toml",
        "targets": ("unittests src/lib.rs", "unittests src/main.rs", "tests/linux_observation_sequence.rs"),
        # Compiled to nothing without its feature, which this lane's default-feature run never enables. Its ten
        # cases are counted by services/zk-verifier/resource-conformance/run.py, which builds with the feature.
        "feature_targets": {"tests/linux_native_limits.rs": "resource-conformance"},
    },
    "service-contracts": {
        "manifest": "packages/service-contracts/Cargo.toml",
        "targets": ("tests/conformance.rs",),
    },
}


def passed_by_target(service, output):
    """Passing cases of each mandatory target in one `cargo test` output; 0 for a target that is absent."""
    found = bounded_checks.cargo_counts(output)
    return {target: found.get(target, {}).get("passed", 0) for target in CRATES[service]["targets"]}
