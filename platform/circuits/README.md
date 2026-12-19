# Circuit placeholders (empty)

`client-update/` and `aggregate/` hold only `.gitignore` files; no circuit exists in this
repository. The original plan named EZKL/Halo2 circuits for client-update binding,
cohort aggregation and optional metric integrity; none was built (Refs #1291).

The one defined proof relation is `fzknum-1.0.0` on FZKML BN254 Groth16, produced by the
operator-local commands in `services/zk-prover/` and listed as a `research_candidate` in
`apps/web/src/lib/m8/public-proof-records.json`. It is not integrated with GeFi runs.
