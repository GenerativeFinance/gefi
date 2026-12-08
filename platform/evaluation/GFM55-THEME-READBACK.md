# GF-M55 exact theme exposure readback

Refs #167. This slice uses unchanged #389 `macro-signal-1.0.0` and independently
authored synthetic constituent references. It adds no model registry, store,
route, vintage replay, reference-admission change or empirical evaluation.

Base main: `d877ee38`. Fixture commit `350b4b6d` precedes execution. Open #865 at
`97831d78a341c56b558f3a60078321b1d47c4b4e` retains its failed rank-tie result;
its protocol/population/attempt hashes are recorded and its runner is unexecuted.
The #411 admission owner received the component claim; its lane stays untouched.

## What the quantities mean

Each fixture is a standalone one-event call to the accepted kernel. The original
Jan/Feb release and consensus strings are reused, with explicitly configured
asset mappings. No continuous portfolio or new return comparison is inferred.
The native output remains `computed_provisional` / full experiment `not_run`.

Native position `p_a` is a signed fraction of capital. Declared constituent
weights `w_ac` are nonnegative fractions of that asset/basket and sum exactly to
one per asset. Declared theme loading `x_ct` is a unitless synthetic coefficient:

- Constituent capital = `p_a * w_ac`; gross allocation = `abs(p_a) * w_ac`.
- Theme contribution = `p_a * w_ac * x_ct`.
- Theme exposure = sum of contributions, in capital-fraction × theme-loading
  units. It is **not** the native theme score, P&L attribution, probability,
  cash amount or issuer ownership percentage.
- Issuer/country capital and theme quantities are separate fields/units.

The Python reference uses rational arithmetic. The TS consumer independently
uses BigInt fractions; exact fractions survive JSON. Approximate shared metric
values remain finite numbers with explicit units. Native floats are checked
against independent exact positions/totals with absolute tolerance 1e-12.

For exact native-position reconciliation, the consumer matches the kernel's
**already selected** source identities to configured release/consensus values,
then computes declared surprises, linear theme mapping and gross scaling. It
does not choose first/latest vintages, replay availability or validate a vendor.
Source-selection correctness remains with the kernel/replay/admission owners.
No source or execution proof is inferred from a hash or a caller-declared record.

## Independent worked cases

Base Jan signal is dated 15 January 2026, trade 16 January. Declared surprises
are inflation 2 and growth 1. Asset positions are USD basket 1/4, bonds −1/4 and
equities 1/10: gross 3/5, net 1/10. USD basket is half US/SYN-A, half CA/SYN-B;
bonds are DE/SYN-C, equities US/SYN-D. These are authored labels, not sourced
issuer identities or verified country classifications.

| Quantity | Base v1 | Zero inflation | Flat book | February v2 |
| --- | ---: | ---: | ---: | ---: |
| Gross capital | 3/5 | 1/5 | 0 | 9/20 |
| Net capital | 1/10 | 1/10 | 0 | −3/20 |
| Full growth exposure | 7/20 | 3/20 | 0 | −3/8 |
| Full inflation exposure | 1/2 | 0 | 0 | −7/20 |

Base country net capitals are US 9/40, CA 1/8 and DE −1/4, summing to 1/10.
US inflation contribution is 3/16; CA 1/16; DE 1/4. They sum to 1/2 even though
country capital has both long and short signs. SYN-B growth contribution is
1/8; US total growth 1/10; full growth is 7/20.

The measured-zero inflation case retains nonzero growth and capital. The flat
book retains exact zero exposures and `no_active_exposure`; its resolved-gross
ratio is null because the denominator is zero, rather than a fabricated 0%/100%.

For February, v2 changes the CA constituent's growth loading from 1 to 2 and the
consistent aggregate USD growth loading from 1/2 to 1. It is effective only
1–28 February, with signal 14 February and trade 15 February. Its positions are
−1/5, 3/20, −1/10. The old January result still uses v1 (effective January), its
old input hash and exact old totals. Reading it as v2 or as a February signal
is refused. Definition ID, version, digest, effective dates, signal/trade dates
and native configuration digest are inspectable; the shared configuration
digest also binds the complete definition/constituent map.

## Unresolved constituents are not zero

The fifth case leaves the half-USD CA member's issuer/country/loading unresolved.
Its known capital allocation remains 1/8. There is no renormalization of the
remaining weights, invented CA=0 row or balancing plug inferred from the native
asset map. Resolved active gross is 19/40 out of 3/5, fraction 19/24.

Full lookthrough theme exposures are null. Known partial inflation is 7/16 and
growth 9/40. Native aggregate asset-map exposures 1/2 and 7/20 remain separately
labeled: supplied aggregate loadings do not independently resolve a missing
constituent. Known issuer/country groups and unresolved allocation are separate;
their net/gross capital totals still reconcile. Group status concerns capital
identity coverage; `themeKnownPartial` never asserts complete theme coverage.

The shared criterion `full-lookthrough-ready` has a null observation, yielding
**inconclusive**. Both the existing reader and the model-specific consumer refuse
promotion to passed. Complete/zero cases pass only this synthetic exposure
readback criterion, not model performance, policy approval or runtime availability.

## Existing result path and verification

`macro-theme-readback.ts` consumes the existing shared manifest/attempt/result/
output receipt and artifact envelope through trusted server-composed read ports.
It verifies current project access, selected definition/date, model/module and
configuration identity, exact artifact bytes, independently recomputed exposure
rows, reported metrics and outcome. It rechecks result access after byte retrieval.
These ports must be wired to existing authorized evidence/run/artifact services;
they are not callbacks accepted from HTTP or a permission issuer.

Tests use actual shared `ManifestRepository`/`EvidenceRepository`, byte admission
and `checkExperimentReceipt`, the existing web result-reader validator. Generic
metadata validation alone can accept a transport-correct rehashed but false
theme total; the model-specific check must run before exposing that projection.
No production component, browser acceptance or authorized deployment is claimed.
Five optional saved bundles retain manifest/attempt/result/receipt, artifact bytes
and exact readback. They are explicitly synthetic in-memory identities/history.

Focused checks: 10 new Python methods, six unchanged kernel methods, 11 API/
existing-reader methods and API typecheck. Cases include exact signed weights,
null vs zero, dated definition changes/retention, invalid/negative/duplicate
weights, inconsistent complete loadings, rehashed totals/metrics, wrong version/
configuration, damaged bytes/foreign receipts, delayed wrong-result response,
project denial and permission loss between metadata and bytes. No old test,
producer, source fixture, tolerance or receipt is changed.

From repo root, with locked Python dependencies:

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover \
  -s platform/evaluation/tests -p test_gfm55_theme_exposure.py
PYTHONPATH=platform/services/quant-engine python platform/evaluation/gfm55_theme_exposure.py \
  --verify platform/evaluation/results/gfm55-theme-exposure/output.json
```

From `platform/apps/api`:

```sh
TEST_MACRO_THEME_PYTHON=/path/to/locked/python npm test -- src/model-results/macro-theme-readback.test.mjs
npm run typecheck
```

Optional `TEST_MACRO_THEME_EVIDENCE_DIR=/new/local/directory` writes the five
bundles using exclusive creation. Actual execution timestamps, Python/OS,
source SHA/dirty state and checker digest are separate from reproducible
numerical output. Source/evidence digests and raw focused-check logs are retained.
The initial TS syntax/zero-collection failure is retained as a corrected tooling
failure, not a financial model outcome.

Remaining for #167: reviewed theme/constituent taxonomy, sourced dated mappings
and policy, trusted permitted market/release data and empirical evaluation,
reviewed tie policy retained in #865, exact-version declaration/activation,
durable authorized snapshot/run/artifact/shared admission and genuine product
availability. No raw-data permission or current-use approval is inferred from
the empty synthetic dataset list or saved artifact. Keep #167 open.
