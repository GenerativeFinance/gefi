# GF-M02 portfolio result contract — Refs #115

This model-local readback continues merged #679 without changing its producer,
protocol, development/final attempts or S02's separate regime-risk study (#728).
Origin fetch/push were verified as `https://github.com/GenerativeFinance/gefi.git`.
The isolated branch `codex/s03/115-portfolio-result-readback` started from refreshed
main `6625746095e8f4ce96f0085d9c2d002ed41f4d4f`.

Independent input/formula/expected fixtures were committed at `abd15dc5` before
execution. Tested implementation: `19e5cf18da4f7eb81d6cf4eafd0edf13e1ddbfd5`.
These are public synthetic numerical controls, not a new quantitative holdout,
forecast-performance evaluation, historical admission or permission grant.

## Observed numerical outputs

Capital is 1,300 USD minor units; weights are dimensionless fractions; covariance
and variance are squared simple returns for [2026-01-01, 2026-02-01). No
annualisation, fee, lot rounding or order execution is implied.

| Case | Independent relationship | Observed weights | Objective / original variance | Observed exposure minor units | State |
| --- | --- | --- | --- | --- | --- |
| Analytical | V=.04w²+.09(1−w)²; .26w−.18=0 | 9/13, 4/13 | 9/325 | 900, 400 | optimal |
| Infeasible | Upper bounds .4+.4=.8 < budget 1 | null | null | unavailable | infeasible |
| Near-singular | Σ has off-diagonal .04, diagonal .04+ε and .04+2ε; ε=10⁻¹². V=.04+εw²+2ε(1−w)² | 2/3, 1/3 | 60000000001/1500000000000 | 2600/3, 1300/3 | optimal |

The near-singular determinant is exactly
`60000000001/500000000000000000000000`, strictly positive. Its objective
curvature is only `6e-12`; increasing the first diagonal by one input tick
(`1e-12`) changes the optimum to 1/2, 1/2. Exact arithmetic is not evidence of
statistical covariance stability. No implicit ridge, PSD projection or weight
normalization occurs. Ridge, PSD and symmetry tolerances remain the accepted
producer's explicit strings `0`. Rational reconciliation tolerance is **zero**.
Only the approximate volatility square root has absolute tolerance **1e-15**.

`portfolio_result_readback.py` also re-executes nine original financial reference
cases and compares their entire outputs to the accepted archive: minimum/mean
variance, upper/group caps, turnover and zero-turnover facets, singular/zero
risk and infeasibility. The old unsupported-assurance record is preserved and
not newly executed by this exporter. Original declaration and imported source
digests are verified; no producer or declaration bytes change.

## Shared result and consumer boundary

`apps/api/src/model-results/portfolio-readback.ts` uses the existing authorized
result/run/artifact read-port contract and the existing valuation envelope and
roles (`valuation_result`, `valuation_diagnostic`). There is no registry,
mutable ledger, route, worker dispatch or activation here. Server composition
must supply current-authorizing read ports; callers cannot submit callbacks.

The reader binds scope, selected result/version, manifest, attempt/parent, source,
environment, dataset versions, input/configuration and exact declaration bytes;
then checks receipt role/identity, byte size/digest, envelope identities and
configuration hash. It reconciles budget, capital exposures, exact original and
effective covariance, mean/minimum-variance objective, expected return, bound/
group/turnover rows and all slacks. Symmetry and every principal PSD minor are
checked exactly. It preserves the accepted solver conclusion rather than
re-solving an arbitrary portfolio or claiming a new global optimality proof.
An infeasible result has no weights, objective or constraint report.

The accepted declaration is reused. A private, equivalent importer adaptation
adds implied object types and translates
`not(anyOf(required(single field)))` into forbidden property schemas. Zod 4
cannot directly import that `not` form. Tests reject every prohibited field;
unknown negation forms refuse conversion. The declaration itself is unchanged.

Synthetic serialization controls pass through real shared in-memory
`ManifestRepository` / `EvidenceRepository` admission, receipt byte checks and
the readback. Their actual start/completion timestamps and runtime are retained
with full artifacts. **They are new numerical consumer-test attempts**, not
re-admitted #679 attempts, historical execution times, durable PostgreSQL
records or API owner permissions. The infeasible control retains a blocked
evidence result and diagnostic role, not an empty successful portfolio.
Successful numerical controls preserve `optimal` separately from evidence
`passed`; every read returns `retained_result_only_not_activation`.

The existing `valuationAvailability` consumer was actually called with the
portfolio version and returned exactly
`{status:"blocked",reason:"valuation_version_unsupported"}`. Project execution
is **unavailable**. A passed retained numerical result never changes that.
Missing artifacts, changed bytes, wrong scope/attempt/version/declaration/
provenance, altered objective/budget/exposures/slacks and access loss after a
delayed byte read are refused. Current evidence access is rechecked after bytes.
No browser-route, authenticated service or product activation acceptance is
claimed by the in-memory tests.

## Preserved min-variance comparison

Shared registered-study discovery reads #679's original final result as
**passed / not_admitted**: mean variance reduction **0.16015599017607246**, 95%
universe-bootstrap interval **[0.08662085318919513, 0.23763576231328595]**,
40 universes × 120 held-out months, selected window 60 and ridge multiple 0.
Equal weight was better in 14/40 universes. No transaction costs were charged;
mean-variance was not evaluated. This synthetic result does not establish
empirical allocation benefit. Native output `experimentStatus:not_run` remains
unchanged: the kernel does not adopt a separate study's result or infer model
activation. S02's separately retained regime-distribution outcome is untouched.

The original protocol/development/final SHA-256 values are pinned in the exporter
and checked before every run. The frozen numerical input/archive digests remain
the declaration's `8b1cb4b9…5a2ab` / `d8e790cf…0574`.

## Actual checks and reproduction

CPython 3.12.16 in an isolated venv with the repository's existing hash-locked
`ci/requirements.lock`; Node 26.8.1 / Vitest 4.1.12. Full observed outputs,
new run/manifest/attempt/receipt identities, raw artifact content, expected
fractions, source digests and command logs are under
`evaluation/results/gfm02-result-readback/`.

From repository root, with existing Python evaluation dependencies installed:

```sh
python platform/evaluation/portfolio_result_readback.py > /tmp/gfm02-producer-readback.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine python -m unittest discover -s platform/evaluation/tests -p 'test_portfolio_result_readback.py' -v
```

The seven new methods passed through the normal **`platform/ci/run.py`
`run_python_suite`** helper. The same helper passed 11 original GF-M02 experiment
methods (development controls only), two portfolio reference methods, three
portfolio/liquidity declaration methods (both old ten-case profiles), and eight
original portfolio producer methods. All counts have zero failures/skips.

From `platform/apps/api`:

```sh
npm test -- src/model-results/portfolio-readback.test.ts
npm run typecheck
```

**13 collected / 13 passed / 0 failed / 0 skipped**; typecheck passed. The
package's normal Vitest entry point includes these tests in hosted collection.
The exporter supports `--export-only` for the stdlib TypeScript test worker;
it explicitly labels schema validation not run there. Full Python tests validate
with JSON Schema 2020-12, and TypeScript independently validates its imported
declaration. No dependency or CI changes are needed.

Initial failures are disclosed: the first local run lacked `jsonschema`; the
existing hash-locked dependencies were installed in a temporary venv. Sandbox
DNS prevented the first npm dependency fetch; the authorized frozen install
succeeded. The first TypeScript import collected no tests because Zod did not
support `not`; the equivalent private adaptation above fixed it. The initial
typecheck also caught an optional-current-weights narrowing error, now corrected.
No original schema, test or tolerance was weakened.

## Remaining acceptance gates — keep #115 open

- S01 must review and implement authorized portfolio dispatch/activation and
  durable result/artifact binding. `supportsValuationVersion` excludes portfolio;
  existing `checkedOutput` expects root currency and `computed`, whereas the
  producer's request uses `market.currency` and reports `optimal` / `infeasible`.
  Agree exact status/diagnostic-role mapping before enabling any runtime.
- Current rights, versioned dataset snapshots, attempt history and durable
  receipts must be supplied by the existing owners. This adapter supplies no
  policy authority and does not admit the original study.
- Product availability and a genuine authorized UI journey remain separate.
  This slice verifies the existing blocked availability state, not an enabled
  portfolio product or a new UI design.
- Approved return/covariance data, corporate-action and membership timing,
  investor constraints, costs/liquidity and risk policy are needed for empirical
  evaluation. Broader methods/universe support require their own acceptance.
  #679's numerical/synthetic comparison and #728's separately owned study do not
  establish those gates or justify altering a final holdout.
