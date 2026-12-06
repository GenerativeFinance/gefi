# Bounded numeric service acceptance — #74 / #75 / #80

This refresh judges the implemented **public numeric research profile**, rather
than treating full application-round acceptance (#76) as a numeric proof claim.
The fixture is three ordered clients, one feature/sample per client, one SGD step,
scale 16, no bias, public aggregation weights 1..4. All values are public.

Main base was `76d858b9`; subsequent main was `8962b56b` (including `7fdbb951`).
Test/metadata candidate is `46d9d7a3049533487d3fba9a747c7dc947dd3426`.
The freshly built normal Rust binary is from `76d858b9`; Rust source, Cargo.lock,
service contracts and the numeric serializer are unchanged across that merge.
Its SHA-256 and source-file hashes are in `report.json`. It uses Rust 1.91.1,
`cargo build --offline --locked --release`, pinned FZKML
`1a8192fb1552ae4e124ef305841e81f540079d43`, relation `fzknum-1.0.0`.

## Actual execution

- `genuine-verifier-live.test.ts`: **23/23**, zero skips, over actual HTTP against
  the Rust binary and the normal TS admission/service route with PostgreSQL.
  `TEST_NATIVE_VERIFIER_REQUIRED=1` makes absence a failure. Every forged
  request in the new matrix is paired with the untouched admission still passing.
- Broker/state suite: **13 primary + 1 restore** distinct tests passed, using
  actual PostgreSQL restart and dump/restore. The complementary filters omit
  cases in each phase; those omissions are not counted as passing tests.
  These use a controlled provider for state/authorization checks, separately
  from the 23 real native cases.
- Integration TypeScript check passed.
- Fresh native PyO3 wheel built under Python 3.11.14, Rust 1.85.1 and maturin 1.8.3.
  Wheel license/notice verification passed. The adapter's required native gate
  passed **23/23**, zero skips. A genuinely absent native module makes that
  required gate fail; the module was restored afterwards.

The supplementary local environment is macOS 26.5.2 arm64, Node 24.22.3,
pnpm 10.33.3 and PostgreSQL 18.6 (`embedded-postgres` 18.6.3).
This differs from hosted Linux/PostgreSQL 17 and does not replace its gate.

## Rejecting boundaries

| Changed input | Observed tested boundary |
| --- | --- |
| Tenant/model/version/round/parent/roster/policy/admission/request/key context | Native admission against independently broker-authorized context, `context_mismatch` |
| Another proof with original authorized digest | Native artifact digest, `artifact_mismatch` |
| Changed bytes with a rewritten caller digest | Native admission, `context_mismatch` |
| Output/count/weight without rebinding statement digest | Native statement check, `statement_mismatch` |
| Output/count/weight with recomputed statement digest | Actual native proof verification, `proof_rejected` |
| Caller verified flag; malformed/truncated/base64/non-JSON/oversized body | Strict request/body validation, `validation_failed` |
| Unsupported relation | Explicit `unsupported_relation` |
| Suspended enrolled participant after admission | TS service recheck before any provider/native call |
| Bad enrolled signature despite a real numeric proof | Authenticated contribution validation; no contribution acceptance |
| Broker outage, deadline or key-context restart | Blocked/expired result; only fresh authorized recovery passes |

A numeric pass is persisted once across a repository reconnect and never creates
an application proof artifact or completes the round. The actual receipt says
`verificationScope:numeric_statement_only`, `applicationBinding:not_proven`.
The broker binds authorized metadata; the arithmetic proof does not cryptographically
prove the application round, participant enrollment, privacy or financial utility.

## Measured scope and retained artifacts

`proof.bin`, `statement.bin`, `request.json` and `receipt.json` are from the actual
service run, not a recreated proof. The 92 statement bytes use the accepted
`canonicalStatementBytes` function. The proof is 128 bytes. Request/receipt JSON
lengths are logical lengths recomputed from retained records; headers, TCP and
broker traffic are unmeasured. Key/parameter serialized sizes, per-job CPU and
cost remain unavailable. Session keys are intentionally not published and old
proofs cannot be reverified after the fixture key context is destroyed.

The independently executed adapter fixture and wheel provenance are retained at
`zk-prover/fzkml/evidence/current-main-refresh`: genuine output 9, exact digests,
ten positive/tamper outcomes, setup/prove and verification timings, and observed
RSS. It is one repetition, not a scalability result. Its 300-second CPU and wall
ceilings are distinct from the observed RSS, which is not a memory cap.

Linux `research_linux_process` enforcement remains separately identified:
[run 47507397396](https://github.com/GenerativeFinance/gefi/actions/runs/47507397396)
at `e032c159` passed its real enforcement profile. RLIMIT_AS is per-process virtual
address space; CPU limits apply to the resident worker's lifetime including setup.
This PR's new hosted Linux gates must qualify the candidate independently.

The fresh adapter environment initially lacked the contract validator and failed;
that report is preserved beside the corrected gate. A supplementary offline
`cargo test` could not reconstruct the Git cache after the successful normal
build; it is not reported as a passing Rust unit suite. Existing exact-distribution
rights gates remain distinct from numerical verification, and dataset/model
redistribution permissions cannot be inferred from software notices.

The executable capability registry and local fixture no longer claim that
verifier-v2 integration is merely pending. Production application acceptance,
private aggregation, approved DP, hardware attestation and financial evaluation
remain separate capabilities. #80 still needs the candidate's required hosted
Linux results; no blocked label is treated as proof that a bounded profile fails.
