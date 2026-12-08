# Shared-discovery correction

PR #834's initial canonical financial job failed at registered-study discovery:
`study_protocol_invalid:stat-arb-selection-synthetic-v1.json:experimentId`.
Run47953986983/job147099103221. Financial calculation and admission-bundle
generation were blocked, causing the later summary upload to have no files.
This was a model protocol identity error, not an upload-service failure.

The shared contract discovers every JSON file in `evaluation/protocols`; it
expects `experimentId` or an experiment-derived filename. Its existing result
discovery looks for `attempt-N.json` files and binds their protocol identity.
The original protocol had `id`, and the raw attempts were nested directories.

Preserve the original protocol bytes/hash and raw attempts. The existing shared
discovery now reads a metadata projection with explicit experiment identity,
the original pre-scoring registration commit/path/hash, current raw artifact
path, mechanical scope and explicit post-execution projection timing. Two
small attempt wrappers bind that metadata to the exact raw failure and report
bytes. Source protocol SHA-256 remains
`61f259dfc35f6f240d08069e7cb2572f1efad42839b66edd45c90659c8e0ed99`.

No discovery exception, test relaxation, shared schema/CI edit, experiment
rescore, new hypothesis, performance-status rewrite or result admission is
introduced. The retained failed attempt stays failed, mechanical attempt002
stays passed, and full-model GF-M57 stays not_run. Local model-specific tests
verify those identities and original statuses; the normal shared-discovery
test is the integration gate.
