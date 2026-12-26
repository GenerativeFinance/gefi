# Institutional report reproducibility and attribution (#1646, GEFI-INT-08.08)

Synthetic data only. This directory defines what a reproducible, attributable
institutional report must bind, and an independent oracle that refuses a
report when any binding fails. Nothing here is wired to an export path, and a
reproduced report is **not** authorised for publication by this oracle
(`publication: not_authorized_by_this_oracle`).

## Contract `gefi.oracle.report-binding.v2`

A report binds every published line to six things:

| Binding | Fields | Refused when |
| --- | --- | --- |
| Model revision | `model_id`, `declared_version`, `declaration_sha256`, `source_revision` | unknown model or version, or a declaration digest that differs from the registry or implementation, or a source revision that differs from the registry |
| Inputs and vintage | per input: `name`, `origin`, `vintage_id`, `as_of`, `available_at`, `sha256`; plus the report `input_digest` | frozen payload missing; payload digest drift; vintage unregistered or its times rewritten; available after the report cutoff (look-ahead); as-of before period end (stale); a newer vintage was available by the cutoff (superseded); input-set digest stale; currency differs from the model declaration; receipt and payment schedules have empty or unequal periods; the payload belongs to another entity; two vintages share the newest availability time; a gross amount is negative or a position is repeated |
| Assumptions | `assumption_id`, `version`, `value`, `sha256` | version unregistered; value, digest and registry disagree; a line reads an assumption the report does not bind; a value is outside its domain (discount rate ≤ −100%, haircut outside 0–100%, stress multiplier ≤ 0) |
| Attribution | per line: `inputs`, `assumptions` | the line's declared dependencies differ from the model declaration |
| Evidence | `evidence_id`, `status`, `sha256`, `covers` | unknown status; unresolved id; digest mismatch; status or coverage overstated against the stored record; evidence computed for other inputs, or for another entity, period, cutoff, model or assumption; any status but `passed`; a line covered by no passed evidence |
| Governance | `author`, `reviewer`, `decision`, `reviewed_at`, `reviewed_report_sha256` | reviewer missing; a name that is not in the one canonical spelling; self-review; reviewed before the cutoff; review bound to another digest (for example an earlier draft); decision not `approved` |

Then every line is recomputed exactly from the frozen inputs (`Fraction`; the
PV line rounds half-even to the minor unit) and compared as a string. A
difference is `value_not_reproduced`. The first failing binding is reported,
in this fixed order: contract, shape, report digest, model, inputs, input set,
assumptions, attribution, recompute, evidence, coverage, governance.

Version 2 (from 1): evidence records carry `report_basis_digest`, the digest of
the entity, period, cutoff, model, inputs and assumptions, and `reviewed_at` is
checked. Version 1 accepted evidence that was produced for a 6% discount rate
in a report that used 8%. Dates must be real calendar dates.

The report digest covers everything except the digest itself and the review.
The review signs that digest, so a value edited after review fails as
`report_digest_mismatch` and a review of an earlier draft fails as
`review_not_bound_to_report`.

## Reused repository contracts (drift-checked by the tests)

- Evidence status is the repository outcome set `not_run | blocked | failed | passed | inconclusive`
  (`packages/schemas/src/domain/common.ts` `Status`, the set #1289 standardises). Only `passed` counts.
- Input origin is manifest v2's `InputOrigin` (`source_snapshot | generated | caller_supplied | synthetic`).
  Every fixture input is `synthetic`.
- `Digest` and `Revision` formats match `common.ts`. Manifest inputs still carry `name`, `origin`,
  `sha256` and `asOf`.
- The INT-08.01 evidence report in draft #1687 reports `pass | fail | incomplete`. Mapping it onto this
  contract gives `pass → passed`, `fail → failed` and `incomplete → not_run`; only `pass` can satisfy
  coverage.

## Synthetic report

`synthetic-fund-a-liquidity-2026q3`: period 2026-07-01 to 2026-09-30, cutoff
2026-10-05T00:00:00Z. The model is `synthetic-liquidity-report-1.0.0`, with
four lines:

| Line | Reads | Reference value |
| --- | --- | --- |
| `net_burn_month1_minor` | flow forecast | 5500000 |
| `static_runway_months` | cash ledger, flow forecast | 2880/121 |
| `pv_net_flows_minor` | flow forecast; discount rate 6% annual / 12 | -58592173 |
| `stressed_liquidity_coverage` | cash ledger, holdings, flow forecast; haircut schedule, stress multiplier 1.30 | 3468/247 |

A second positive case binds the restated cash ledger, which is available
after the first cutoff, under a later cutoff. Only the two lines that read the
ledger change (2832/121 and 3428/247); a test checks exactly that.
`fixtures/expected.json` gives the hand derivation. The PV figure comes from
the annuity closed form, not the oracle's summation.

## Files

| File | Role |
| --- | --- |
| `report_oracle.py` | Oracle and the synthetic model's line methods (stdlib only) |
| `build_fixtures.py` | Deterministic generator; publishes author figures as constants and never calls the line methods; `--check` reproduces `fixtures/reports.json` |
| `fixtures/reports.json` | 53 bundles, one per line (`data_scope: public_synthetic`) |
| `fixtures/expected.json` | Hand-written expectations |
| `../../tests/test_oracle_report_reproducibility.py` | Unit suite, run by the Python CI lane (no skips, under 0.1 s) |

## Reproduce

```bash
python3 platform/ci/financial-oracle/reports/build_fixtures.py --check
(cd platform/ci && python3 -m unittest tests.test_oracle_report_reproducibility -v)
```

## Gaps in the product path (reported, not fixed here)

These come from reading `packages/schemas/src/domain`, `apps/api/src/governance.ts`, `apps/api/src/generative/*`
and `ci/gfm-replay.mts` on `main` `6958fd36`:

1. No report-level contract binds model revision, input digests, vintage, assumptions and evidence together.
   Manifests bind inputs and the cutoff for a run, not for a published report.
2. Assumptions have no typed identity: there is no versioned id plus digest. The runway assumption versions
   (GF-M38) live in prose.
3. Export refuses stale *citations* and requires an approved revision, but nothing refuses a stale input
   vintage, an input available after the cutoff, or a superseded vintage at report time.
4. Evidence that is missing, `not_run`, `blocked` or `inconclusive` does not block export.
5. No institutional report is recomputed from frozen inputs before it is shown.

The contract here is a candidate shape for closing them. Adopting it in the API or the schemas package is
separate, reviewed work.

## Limitations

- One synthetic model family. The INT-08.02 valuation and INT-08.03 debt oracles (#1640, #1641, claimed by
  another INT-08 session) are not yet available to bind as line methods.
- Reviewer and author are fixture strings, not authenticated identities. Scoped reviewer authority stays with
  `apps/api/src/governance.ts`.
- The oracle reports the first failing binding only.

## Rollback

Delete `platform/ci/financial-oracle/reports/` and
`platform/ci/tests/test_oracle_report_reproducibility.py`. Nothing else references them.
