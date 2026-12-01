# Conditional Gaussian accountant reference — #64

This slice implements an executable **accounting profile**, not a DP training or
release service. It calls Google's pinned `dp-accounting==0.6.0` RDP implementation,
checks it against independent mathematical references, and returns the existing
`gefi.contracts.v1` Evidence envelope. `require_production_release()` always fails:
there is no integrated production sampler, participant boundary or durable ledger.

## Exact supported mechanism assumptions

Profile: `gefi.central-gaussian.zero-out.v1`. The protected unit is **one fixed
public participant slot's entire clipped contribution**. Neighboring inputs zero
that contribution, with roster size, identities, vector dimensions and schedule
unchanged. This is zero-out / `REPLACE_SPECIAL` adjacency. It does **not** hide the
roster or participant presence, and it is not arbitrary replacement of one vector
with another. Arbitrary replacement can have sensitivity `2C`; accepting that
adjacency with this profile's `C` calibration would understate privacy loss.

For public clipping bound `C`, each participant contributes one vector `v_i` with
L2 norm at most `C`. The ideal mechanism releases:

```text
sum:  Σ clip_C(v_i) + Z,  Z ~ N(0, (sigma*C)^2 I)
mean: (Σ clip_C(v_i) + Z) / n, with fixed public roster size n
```

Zero-out L2 sensitivity is `C` for the sum and `C/n` for the mean. Noise standard
deviation is respectively `sigma*C` and `sigma*C/n`; the accountant uses their
ratio `sigma`. Sampling rate is exactly 1: there is no subsampling amplification.
No weights, changing denominator, dropout-dependent averaging, alternative
adjacency, other noise mechanism or dataset-dependent public parameter selection
is accepted. Across releases, noise must be fresh and independent, conditional on
the prior transcript. A participant-supplied `dpApplied` flag proves none of this.

The guarantee is conditional on an enforced mechanism and the observer seeing
only its authorized post-noise output. A trusted central noiser can see inputs;
this profile offers it no privacy. The control plane must not receive pre-noise
vectors. Secure aggregation, private witnesses, proof validity, confidential
transport, financial accuracy and hardware attestation are separate capabilities.
The deterministic clipping helper consumes **public synthetic test vectors only**;
it is not a participant-upload or coordinator masking endpoint.

## Accountant and independent references

For each order `alpha` in the fixed published order set, a Gaussian release has
RDP `alpha/(2*sigma^2)`. Compose by adding those RDP curves across every actual
release on the protected scope, then convert **once** at the scope's target delta.
The library performs the epsilon conversion; the finite order grid can produce a
looser bound than a denser grid. Epsilon is derived, never a hardcoded per-round
spend. Delta is not silently reset per model or round.

`reference.py` independently checks the curve using 60-digit decimal arithmetic.
It also inverts the Gaussian privacy-loss expression with 60-digit mpmath and
checks that the reported upper bound is at least the exact fixed-parameter
Gaussian epsilon and no greater than the classical RDP upper bound. The exact
Gaussian oracle is a test for these named cases, not an adaptive-training theorem.

Sources:

- [Mironov, Rényi Differential Privacy (2017)](https://arxiv.org/abs/1702.07476).
- [Google dp-accounting 0.6.0 release and wheel hashes](https://pypi.org/project/dp-accounting/0.6.0/).
- [Google accounting library](https://github.com/google/differential-privacy/tree/main/python/dp_accounting).
- [Balle and Wang, Analytical Gaussian Mechanism (2018)](https://arxiv.org/abs/1805.06530).

The executed implementation is the immutable PyPI wheel, not a mutable main
checkout. Its exact SHA-256 and installed source-file hashes are in `evidence/`.
The dependency is Apache-2.0 licensed; upstream code is not vendored here.
The FZKML candidate remains `1a8192fb1552ae4e124ef305841e81f540079d43`, inspected
for scope only. This accountant does not invoke it, generate proofs or alter its
numeric contract or any existing GeFi wire/conformance vector.

## Python interface and Session 01 handoff

```python
policy = GaussianPolicy(clip_norm=1.0, noise_multiplier=2.0,
                        dimensions=2, roster_size=3, query="mean")
exposure = Exposure(exposure_id="release-1", protected_scope_id="protected-a",
                    model_id="model-a", artifact_digest="a" * 64, policy=policy)
result = account("protected-a", [exposure], delta=1e-5)
```

`account` is a pure recomputation over the complete history, including other
models and aborted-after-disclosure runs. Mixed protected scopes reject instead
of being filtered. Re-delivery of an identical immutable exposure ID is
idempotent. Reusing that ID with a changed artifact, policy or model rejects.
A newly randomized retry is another exposure, even when the logical job/round is
the same. A repeat download of the exact same already-released bits can reuse the
same immutable record. Model IDs never partition or reset the protected scope.

**Session 01 must supply and enforce:** authenticated immutable scope/data-unit
identity; complete persisted history; fixed scope delta/policy; atomic concurrent
reservations; disclosure-time settlement; retries and abort-after-disclosure
semantics; artifact binding; restart-safe admission. A caller can omit records
from this pure function, so its output cannot establish completeness, durable
state, concurrency safety or release authorization. Restored-record tests verify
deterministic recomputation only. No ledger persistence is implemented here.

**Session 02 handoff:** keep common result/CI ownership. Evidence emitted by the
reference runner conforms to v1. The detailed `reference-results.json` is a local
analysis report, not a new public service DTO or proof encoding. A future network
policy/accountant API requires a coordinated versioned common contract. Suggested
CI commands are below; this PR does not edit shared workflow files.

## Supported bounds and unavailable behavior

| Parameter | Supported range |
| --- | --- |
| CPython | 3.11 reference environment |
| clip norm | finite 1e-9..1e9 |
| noise multiplier | finite 0.01..1000 |
| sampling rate | exactly 1 |
| dimensions | integer 1..4096 |
| fixed roster size | integer 1..10000 |
| input history | materialized list/tuple, at most 10000 records before deduplication |
| target delta | finite 1e-12..0.01 |
| public clipping fixture coordinate | finite absolute value at most 1e100 |

Booleans, coercible strings, NaN/infinity, malformed IDs/digests, unsupported
mechanisms/adjacency and oversized/generator histories reject. Missing or mismatched
accountant versions fail explicitly, including for an empty history. There is no
fallback estimate, zero-cost unavailable response, seed parameter or noise sampler.

## Reproduce

From repository root with CPython 3.11:

```sh
python3.11 -m venv .venv-accountant
.venv-accountant/bin/pip install -r platform/services/privacy-accountant/requirements.txt
PYTHONPATH=platform/services/privacy-accountant .venv-accountant/bin/python -m unittest discover -s platform/services/privacy-accountant/tests -v
PYTHONPATH=platform/services/privacy-accountant .venv-accountant/bin/python -m gefi_privacy_accountant --source-revision <tested-40-character-sha> --out /tmp/accountant-evidence
.venv-accountant/bin/pip check
```

Reference measurements use three warm calls per named public fixture. Python
traced allocations exclude native memory, and host load is uncontrolled. They are
not end-to-end training, transport, proof or platform scalability measurements.

Refs #64: the issue stays open for the sampler, persistence/admission integration,
concurrency/restart validation and truthful UI/API capability enforcement.

## Current durable service handoff

See [INTEGRATION.md](INTEGRATION.md) for the accepted Session01 whole-scope
reservation/disclosure mapping and inspected actual process-crash/PostgreSQL
evidence. Production sampling remains unavailable; this package has no ledger.

## Distinct capability boundaries

| Boundary | Supported status |
| --- | --- |
| Gaussian numerical accountant | Executed conditional q=1, zero-out profile with pinned dp-accounting0.6.0 |
| Actual randomized clipping/noise mechanism | Unavailable; no production sampler executed |
| Durable reservations/disclosures | Session01 owns and tested the separate PostgreSQL adapter; this pure package does not persist or establish history completeness |
| Private release authorization | Blocked regardless of ledger availability until the protected mechanism/boundary is implemented |

The production guard names the missing mechanism and participant boundary; it
does not report an external ledger as unavailable merely because this package
does not implement one. Portable service conformance is documented in
[INTEGRATION.md](INTEGRATION.md).
