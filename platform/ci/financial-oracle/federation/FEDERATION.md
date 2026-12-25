# Federated computation verification fixtures (#1645, GEFI-INT-08.07)

> **Prototype cryptography: no production privacy or security guarantee.**
> The group is 67 bits, the HMAC enrolment keys are published fixture values,
> no noise is sampled, all parties run in one process, and proof outcomes are
> fixture inputs, not verified proofs. Read every result here as a check that
> a *specification* refuses the right inputs, not as evidence that GeFi
> federated learning is private.

## What this is

`secagg_oracle.py` is a stdlib-only reference oracle for one synthetic
federated round (contract `gefi.oracle.federation-fixture.v1`, result
`gefi.oracle.federation-result.v1`). It is independent of
`services/fl-coordinator`, `services/fl-client`, `services/secure-aggregation`
and the privacy ledger, and it imports none of them. The oracle:

- takes three synthetic participants, each with an integer update and weight,
  and their degree-1 Shamir shares of `weight * update`, sent to three
  recipients with Pedersen commitments. The reference round is `[10, 10, 6]`
  with weights `[1, 2, 1]`, giving `36 / 4 = 9`, the same numbers as the FZKML
  research candidate;
- verifies each share against its commitments, an HMAC enrolment tag, the
  round binding, the nonce (replay) and the proof status;
- checks the roster first: at least 3 distinct participants with positive
  weights. With 2, each one can subtract its own update and read the other's;
- keeps the sum inside the field. Updates are at most 10^12 in absolute value,
  and a round whose weight total could still wrap is refused;
- requires every enrolled participant: participant dropout is refused, not
  silently down-weighted;
- reserves the release against a synthetic privacy ledger before any value is
  reconstructed. The bound is RDP over the accountant's order grid (`ORDERS` in
  `services/privacy-accountant`; a test checks it has not drifted). An
  over-budget release is refused, a replayed release is not charged again, and
  a conflicting operation key is refused. The noise is part of the operation's
  input, and a cancelled key can never be used again: a retry takes a new key
  and is charged. A ledger with an unknown state, an invalid noise or limit, or
  a repeated key is refused, because its spent budget is not known;
- reconstructs the sum from at least 2 verified release shares. Lying or
  missing recipients are tolerated down to that threshold and refused below
  it. The released value rounds with ties to even.

Every refusal is typed (`outcome: refused`, `reason`, `detail`). It carries
`accepted_cohort: 0` and `aggregate: null`, and reports the privacy state as
`not_charged` or `cancelled_before_dispatch`. Missing evidence is never
success.

## Files

| File | Role |
| --- | --- |
| `secagg_oracle.py` | Oracle; module docstring lists the limitations |
| `build_fixtures.py` | Deterministic generator; `--check` reproduces `fixtures/rounds.json` byte for byte |
| `fixtures/rounds.json` | 37 synthetic rounds (`data_scope: public_synthetic`, `prototype_cryptography: true`) |
| `fixtures/expected.json` | Hand-written expectations, derived before the oracle ran |
| `rust_boundary.py` | Opt-in loopback harness against the real `gefi-secagg` binary |
| `../../tests/test_oracle_federation.py` | Unit suite, run by the Python CI lane (no skips, under 0.1 s) |

## Cases

Positive cases: reference round; one recipient dropped; one recipient lying
with two honest; replayed release (not recharged).

Refusals:

- malformed shares: non-numeric, outside the field;
- a share that fails commitment verification: signed by the participant, or
  tampered in transit;
- a commitment outside the subgroup;
- a round id rewritten in transit;
- replay of a previous round's submission, and of a previously seen nonce;
- a duplicate submission;
- participant dropout;
- an unknown participant;
- proofs that are rejected, unavailable, bound to another round's statement,
  or carry an unknown status;
- an exhausted privacy budget;
- an operation-key conflict, a replay with less noise, and a replay of a
  cancelled release;
- a ledger with an unknown state, zero noise or δ above 1;
- a cohort of two, a repeated participant, a zero weight, and a weight that
  could wrap the field;
- a nonce shared by two participants, and a non-ASCII digit;
- a fixture without a release;
- two recipients dropped;
- one recipient lying and one dropped;
- a malformed release share;
- an unsupported contract.

Budget arithmetic: the scope has δ = 1e-5, a maximum ε of 4.0, and one prior
release at σ = 2.0. The new release is σ = 2.0, so each release adds 1/8 to
the RDP order-α term. With two releases the order sum is α/4, and the
minimum over the grid is at α = 8: 8/4 + ln(1e5)/7 = 3.6447 ≤ 4.0, so the
release is reserved. The exhaustion case adds a second prior release. Three
releases give 3α/8, minimised at α = 8: 3 + ln(1e5)/7 = 4.6447 > 4.0, so the
release is refused before any share is released. The exact figures are in
`expected.json`.

## Reproduce

From the repository root, at the PR head:

```bash
python3 platform/ci/financial-oracle/federation/build_fixtures.py --check
(cd platform/ci && python3 -m unittest tests.test_oracle_federation -v)
```

Optionally, against the real Rust boundary (local only, binds 127.0.0.1):

```bash
CARGO_TARGET_DIR=/tmp/secagg-target cargo build --locked --release --manifest-path platform/services/secure-aggregation/Cargo.toml
python3 platform/ci/financial-oracle/federation/rust_boundary.py --binary /tmp/secagg-target/release/gefi-secagg --out /tmp/secagg-boundary.json
```

The harness sends the following and expects the service's exact typed codes:
non-hex, odd-length, empty, oversized and dimension-mismatched shares; a
cohort below its minimum (dropout); a zero cohort; a bad round id; an
uppercase model hash; an unknown `proof_verified` field; duplicate entries;
and a well-formed request. Every code is a 422, the 503
`authorized_numerical_aggregation_unavailable`, or the 410 central-masking
refusal. Each response must also have `ok:false`, `cohort_size:0` and no
aggregate commitment. That shows only failure-envelope behaviour; the service
has no numerical backend to exercise.

## Findings (reported, not fixed here)

1. `services/fl-coordinator/coordinator.py` `run_round` does not enforce
   `min_cohort`, so participant dropout is not modelled. Draft #1506 (S06-T03,
   `Refs #78`) edits that file, so this PR leaves it alone.
2. The Rust boundary cannot tell duplicate or replayed entries from fresh
   ones: there is no participant identity in the request. It never accepts
   them either (503, cohort 0), so replay rejection lives in the oracle
   contract until an authorised backend exists.
3. The legacy `apps/api/src/privacy-budget.ts` `canSpend` allows a 1e-12
   tolerance above the limit. The protected-scope ledger
   (`privacy-ledger.ts`) has no tolerance. Draft #1505 (S06-T02) touches the
   ledger tests.
4. A `zk-verifier` v1 result of "unavailable" must map to
   `proof_unavailable`, a refusal. It is never a pass.

## Limitations

- The update bound is checked where a contribution is made and on the final
  sum. An enrolled participant that shares a larger value, chosen so that the
  sum looks normal, is not detected: that needs a real range proof.
- The oracle checks itself and the fixtures. It cannot show that the
  production services behave the same way, except for the failure envelopes
  observed by `rust_boundary.py`.
- Isolation is checked as information flow inside one process: the
  coordinator view holds no individual share, and a single share is
  consistent with any contribution. Two colluding recipients do recover a
  contribution. This is a documented threat bound, tested as such.
- Privacy accounting covers the mechanism's bound only. No sampler and no
  sensitivity analysis are in scope.

## Rollback

Delete `platform/ci/financial-oracle/federation/` and
`platform/ci/tests/test_oracle_federation.py`. No other file references them,
and no service, schema, migration or workflow changes.
