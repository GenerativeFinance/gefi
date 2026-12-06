# Reference assurance boundaries — #77

The Cloudflare federation/node-agent packages implement **public-fixture
simulations**, not private-production protocols. This slice removes the implicit
selection and hardware labels that previously made placeholders look operational.
It does not implement a new proof system, secure aggregation or vendor attestation.

## Available reference behavior

| Operation | Explicit fixture entry point | Security state |
| --- | --- | --- |
| Public-context masking | `simulateMaskUpdate` | simulated; `private: false` |
| Fixture summation/averaging | `simulateAggregateMaskedUpdates`, `simulateAggregateAndAverage` | simulated; not secure aggregation |
| Public-mask dropout arithmetic | `simulateUnmaskWithRecovery` | simulated; no secret sharing/recovery protocol |
| Seeded numerical perturbations | `simulateGaussianNoise`, `simulateDpSgd` | deterministic simulation; no DP guarantee |
| Legacy epsilon heuristic | `simulateEpsilonHeuristic` | not a validated bound or admission cost |
| Numerical training | `simulateTrainOneRound` | `simulation: true`, independent assurance states |
| Stub quote | `StubAttestation.generate` | simulated, no measurement, `hardwareVerified: false` |

The old `maskUpdate`, `aggregateMaskedUpdates`, `unmaskWithRecovery`,
`aggregateAndAverage`, `addGaussianNoise`, `applyDpSgd`, `estimateEpsilon` and
`trainOneRound` entry points fail with `SecurityCapabilityUnavailable`, carrying
an explicit unavailable code and status 503. Injecting a purported secure mask
source or passing a deterministic seed cannot make them succeed. Private training
fails before reading an adapter. Existing numerical fixtures now opt into the
`simulate*` names; no default selects them for private operations.

Simulation entry points must only process public/synthetic fixture data. The
reference implementation is not a generic confidential execution environment and
cannot stop a caller deliberately misusing a simulation function on private data.
The public-seed reconstruction test demonstrates recovery of a fixture update
from its mask and public context. A public-context fingerprint is a checksum, not
a proof that masks, randomness or privacy mechanisms were correctly applied.

Mechanism identifiers exported as `REFERENCE_MECHANISMS`:

- `gefi.public-seed-mask.fixture.v1` — public ID-derived mulberry32 masks.
- `gefi.mulberry32-gaussian.fixture.v1` — seeded numerical perturbations.
- `gefi.stub-quote-shape.v1` — fixture encoding check only.
- Hardware quote verifier: **none**.

`REFERENCE_ASSURANCE` independently reports protocol `simulated`, numerical
verification `not_run`, differential
privacy `unavailable`, hardware attestation `unavailable`, and financial evaluation
`not_evaluated`. A lower synthetic loss, valid checksum or proof of an unrelated
relation does not promote any of the other states. The #64 accountant reference
(PR #217) is conditional on a different explicitly declared mechanism; it does
not validate these public seeds or trainer outputs.

## Hardware attestation

`SgxAttestation.generate` and `NitroAttestation.generate` now throw unavailable;
configured MRENCLAVE/PCR values do not supply drivers, vendor quotes, certificate
chains, revocation checks, trusted freshness or policy/nonce binding. No hash is
minted with an SGX/Nitro success label.

`verifyQuoteShape` checks only an explicitly simulated stub, returns
`hardwareVerified: false`, and rejects hardware kinds and caller verification
flags. `verifyHardwareAttestation` always returns `verified: false` and
`status: unavailable`. A shape-valid or real-looking vendor document cannot be
verified in this package while the vendor verifier is absent. Actual hardware
verification is not implemented or claimed by these negative tests.

## Consumed integration on current main

The original handoff below is historical. PR #459 wired the guard into create,
submit and aggregate before artifact collection, retained side-effect refusal
checks, and separated numerical verification from the other capability states.
PR #465 removed the legacy dashboard's hardware/feature-flag success claims.
Their combined-main follow-up is recorded in
`apps/dashboard/evidence/issue-77-main`: the dashboard mirrors all five states
and labels its privacy counters as illustrative, without a noise or reset promise.
The current Worker remains a public reference path; it is not a pinned private
aggregation service. The supported platform proof-profile view separately reports
its bounded numeric evidence, privacy and hardware limitations.

## Original required integration — Session 01 / Session 02

This PR deliberately changes **only federation/node-agent reference packages and
their tests/docs**. It does not edit the active Cloudflare identity PR's Worker
handlers, DB migrations, shared v1 schemas, common CI or UI.

Session 01 must wire `requireReferenceAssurance(requirements)` into admission,
participant/update and aggregate paths before side effects, using trusted persisted
policy rather than caller downgrade flags. The guard rejects required private
aggregation, DP, hardware attestation or financial evaluation. Catch
`SecurityCapabilityUnavailable` and return a typed 503/unavailable result; do not
translate it into accepted or completed state.

At the original reference-package stage, the remaining Worker work was:

1. Reject a required private capability before fetching R2 vectors or changing
   state. Do not allow the existing private-round plaintext fallback when mask
   metadata is absent.
2. Never trust participant `attestation_kind`, quote shape, `dpApplied`, mask
   checksums or injected `verified` fields as verified assurance. Existing caller
   labels must not be upgraded into hardware/privacy success by presentation.
3. Persist independent capability/evidence statuses and apply atomic acceptance
   with expected context and approved verifier policy. Unavailable private
   operations must not publish an aggregate or spend/release a privacy exposure.
4. Route only actually supported requests through the pinned FZKML adapter when
   that integration exists. This reference package has no such route, and a
   genuine arithmetic proof would not establish DP or hardware attestation.

Session 02 owns common result contracts and shared CI mapping. These internal
reference metadata fields do not alter `gefi.contracts.v1` or its canonical
statement bytes. The fresh branch contains no changes to #74's native adapter,
#69's runtime controls or #70's architecture inventory. Full #77 integration
remains open until these owner handoffs are implemented and tested.

## Reproduce and limits

From `infrastructure/cloudflare` with pinned pnpm 10.26.1:

```sh
pnpm install --frozen-lockfile
pnpm --filter @gefi/federation --filter @gefi/node-agent typecheck
pnpm exec vitest run packages/federation/src packages/node-agent/src
pnpm test
pnpm typecheck
pnpm --filter @gefi/worker-api build
```

Tests cover required-capability failure, injected-source/downgrade flags,
public-seed reconstruction, seeded repeatability, forged SGX/Nitro labels,
caller verification fields, malformed/oversized quote/vector inputs and refusal
to read private training data. Numerical fixtures remain simulations. There is
no live vendor verification, transport pilot, privacy sampler, financial model
validation or genuine FZKML execution in these results.
