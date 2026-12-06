# PostgreSQL job and integrated control-plane evidence

The Session 01 stack has migrations 0000–0014. Job and attempt admission,
capacity reservation, current worker fencing and the stage journal commit
in a tenant transaction. A worker consumes a pre-admitted attempt. Recovery
requires an expired lease and confirmed worker stop. A completed job requires
a committed output receipt for its active attempt. Measurements accumulate
across retries, including exact integer cost strings and null unavailable
observations. Exposure references come from the trusted owner resolver.

The local fixture started a separate Node process, waited until it had
reserved a lease and saved observations, and sent SIGKILL. An independent
client read the persisted reservation, rejected recovery while stop was
unconfirmed, and retried after the actual process exit. The tests rejected
a stale fence and another worker subject. They covered resource rejection,
capacity retention, cancellation acknowledgement, earlier exposure reference
retention and restored-state equality. The measurements and job-to-ledger
reference are declared fixture values. The actual accountant and disclosure
process are exercised independently in the #64 evidence.

The PostgreSQL privacy suite also runs a worker crash with a real ledger
receipt from the pinned conditional accountant. The owner binds one exact
job, run and manifest to a scope, model, round, operation and artifact.
Recovery requires the expired lease and observed process exit. The fresh
attempt retains the selected possible-exposure receipt, excludes an unrelated
receipt, and rejects the old fence. The retry also retains the 17 micros
recorded by the fixture worker, rejects a lower cumulative cost, and leaves
CPU, memory and artifact measurements null. The ledger refuses a refund and
retains the same charge history. The database dump/restore comparison includes
both the ledger and job rows. Run this check with
`scripts/test-privacy-ledger.sh`.

| Verification | Actual scope and outcome |
|---|---|
| API, DB and schema typechecks and tests | 280 passing tests, including the actual fail-closed Rust v1 HTTP check. Environment-gated database tests run separately below. [Transcript](issue-84-integrated-typescript.txt) |
| Canonical PostgreSQL regression | 114 passing checks at `7a95a49208a51e0b07ea1e690dcdaeeab32a1e90`, including all 15 ordered migration hashes, six restored-state comparisons and five JSON reports with zero pending tests. [Transcript](issue-84-persistence-reported.txt) |
| Domain PostgreSQL suite | 10 passing tests over the manifest, evidence, version and job repositories. Two independent clients, SIGKILL, database restart, dump and restore. [Transcript](issue-84-domain-postgres.txt) |
| Native verifier v2 | 11 real Rust HTTP/PostgreSQL cases with Session 04 source `fde18d3af6104908b679e84e83a5e03d26f21662`, zero skips. [Transcript](issue-84-integrated-native.txt) |
| Conditional Gaussian exposure ledger | 12 checks with PostgreSQL 17.12 and pinned CPython 3.11.14 and Session 04 accountant. Actual process-crash and failed-response retention. [Transcript](issue-64-canonical-live.txt) |

Production wiring requires trusted project and dataset grants, a provisioned
artifact store, authenticated workers, process supervision with enforced OS
limits, and a trusted lookup from run/job identities to owner-ledger exposure
receipts. The fixture does not measure production peak memory or throughput.
