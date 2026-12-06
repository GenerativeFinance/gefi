# Discrete Gaussian component and durable composition — Refs #64

This implements an actual randomized **trusted-curator component**, separately
from the existing numerical accountant and S01's durable ledger. It is not
activated on the ordinary round route. No production privacy approval follows.

## Supported component profile

`gefi.central-discrete-gaussian.zero-out.v1`, OpenDP **0.16.0** Rust-backed
`make_gaussian` over integer vectors / L2 distance. OpenDP currently requires
explicit `contrib` opt-in for this constructor. Its proof document and limitations
must be reviewed before production adoption; this component requires
`allowContrib:true` and never reports production approval.

- Fixed public roster of 1–64 slots and 1–64 coordinates. A protected neighbor
  zeroes one participant slot; arbitrary replacement/personhood is unsupported.
- Sampling rate is exactly 1. No amplification or data-dependent cohort shrink.
- Joint L2 clip bound C, at most 1024, must be an exact multiple of 1/65536.
  Finite coordinates are bounded by 1e100. Exact rational arithmetic clips and
  quantizes each coordinate toward zero; the resulting integer norm is at most
  C * 65536. No floating reduction or square-root rounding can exceed that radius.
- Independent discrete Gaussian noise is added to the integer sum through OpenDP.
  Public scale is rounded upward until its privacy map at the clipping radius is
  no greater than rho = 1/(2 sigma²). Optional fixed-n mean is postprocessing.
- The output is integer aggregate units, units-per-value and a fixed public
  denominator. Individual/clipped updates, actual noise, seeds and keys are not
  exported. The curator sees all inputs; this is not secure aggregation.

The existing Gaussian RDP accountant has the same alpha/(2 sigma²) upper curve.
Using that curve as a conservative projection for this separately versioned
mechanism requires owner approval. It is **not** a silent substitution of a
new mechanism under the old version. The public conformance fixture explicitly
sets that projection; no protected-data enrollment is involved.

[PROJECTION-REVIEW.md](PROJECTION-REVIEW.md) supplies the actual separately
executed OpenDP/accountant comparison, supported parameter cases, meaningful
negatives and exact remaining approval obligations. It authorizes no release.

## Run

Use CPython 3.11.14 and wheel-only hash-locked dependencies:

```sh
python -m pip install --require-hashes --only-binary=:all: -r platform/services/privacy-accountant/mechanism/requirements.lock
python -m unittest discover -s platform/services/privacy-accountant/mechanism/tests -v
python -I platform/services/privacy-accountant/mechanism/mechanism.py < private-request.json
```

The component request has exactly `policy`, `vectors`, `allowContrib`. Policy
uses the existing `GaussianPolicy` fields. Input is capped at 1 MiB. Errors return
exit 2 with a fixed unavailable/invalid envelope and no exception or input echo.
No seed or caller `verified` field is accepted. This is a private pipe boundary;
its calling owner must impose process deadlines and authenticate/approve the
configuration. A returned metadata flag is not cryptographic attestation.

`ledger.mts` uses S01's existing `privacyExposureLedger`, actual Python accountant
and PostgreSQL repository from an explicit owner checkout. It stages actual
randomized public fixture bytes, then tests two identical concurrent
reservations, changed randomized output, two possible-disclosure racers,
non-refundable disclosure and a fresh repository retry. It does not implement
another ledger or replace migrations. Run with an isolated loopback database
named `gefi_mechanism_test`; the script recreates its schemas:

```sh
TEST_MECHANISM_DATABASE_URL=postgres://gefi@127.0.0.1:57404/gefi_mechanism_test \
node --import /owner/platform/node_modules/tsx/dist/loader.mjs \
  platform/services/privacy-accountant/mechanism/ledger.mts \
  /owner/platform /mechanism-venv/bin/python /accountant-venv/bin/python /new/output
```

The tsx loader may be resolved from the owner's installed package tree; it is a
locked test dependency. The owner checkout and accountant source must be clean.
The accountant needs its own existing `requirements.lock` environment.

## Activation handoff

- Numerical accountant: conditional accounting, unchanged.
- Randomized component: actual sampling exercised, `contrib` review explicit.
- Durable enforcement: S01, observed through the existing ledger with public data.
- Protected-unit enrollment and policy approval: S01, still required.
- Ordinary round's legacy counter: S01, not replaced here.
- Production release: **blocked_sampler_unavailable** remains, until the component
  review, exact runtime configuration, protected-unit policy and durable owner
  path are approved and composed. Library availability alone is insufficient.

### Required owner sequence

1. Resolve the effective protected scope and immutable round policy from the
   enrolled roster. The supported adjacency protects one enrolled slot across
   its releases. The owner must verify that a protected unit cannot obtain
   multiple slots in the same round or reset its history through another model.
   Do not infer that mapping from submitted vectors, account IDs or a DP flag.
2. Stage one sampled artifact privately with its SHA-256. Call
   `privacyExposureLedger.reserve(principal, {roundId, operationKey, artifactDigest})`
   with the durable operation key. Same-key concurrent retries must return one
   release ID and the original artifact. Changed bytes under the same key are a
   conflict. Resampling is a new release even if its bytes happen to coincide.
3. Persist `markPossible(principal, releaseId)` before external delivery. Concurrent
   callers can record that transition once. After confirmed delivery, record
   `markDisclosed(principal, releaseId)`. A crash or failed response after possible
   disclosure retains expenditure. `cancelBeforeDispatch` is only applicable
   before possible disclosure.

S02 owns canonical collection. S03 can display component execution,
conditional accounting, and release approval separately. The synthetic run
establishes neither protected-data deployment nor application acceptance.

Sources: [OpenDP Gaussian API and proof](https://docs.opendp.org/en/v0.16.0/api/python/opendp.measurements.html#opendp.measurements.make_gaussian),
[OpenDP limitations](https://docs.opendp.org/en/v0.16.0/api/user-guide/limitations.html).
OpenDP's software license does not grant dataset/model redistribution rights.

The retained eight-reservation stress attempt failed closed with accountant_unavailable under the owner adapter, and was not counted as a pass. The qualified bounded schedule uses two concurrent operations; it does not claim arbitrary concurrency support.
