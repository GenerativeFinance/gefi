# GF-M39 realized-outcome intake v1

Refs #151. This contract prepares period-level matches inside the authorized
evaluation boundary. It preserves the original
[22-case synthetic attempt](results/gfm39-fund-cash-conformance/final-attempt-1.json)
from [#703](https://github.com/GenerativeFinance/gefi/pull/703). The
forecast shape comes from [#775 at 8aaa7484](https://github.com/GenerativeFinance/gefi/commit/8aaa74844b71679d01c4629444cf72d22100903f).
That candidate used synthetic data through the authorized runtime. Some retained
test windows start before the execution date, so its artifacts establish
field and receipt compatibility and cannot establish a rolling forecast cohort.

## Admission and field mapping

Call `gfm39_outcome_intake.intake_outcomes` with the following inputs.

| Input | Required trusted source and identity |
| --- | --- |
| `ForecastOrigin` | The authorized forecast receipt and frozen manifest bind tenant, project, run, attempt, registry model version, producer version, manifest digest, configuration digest, artifact digest, currency and minor digits. The operator must bind the source fund and LP identifiers to that forecast and provide its immutable, server-recorded issuance time. A workbook date or a later reproduction cannot backdate a forecast. |
| `forecast_artifact` | Exact authorized receipt bytes. The reader checks SHA-256, run/attempt/model/manifest, the producer version and configuration, and matching cash and LP period boundaries. Each window uses `cashFlowTable[].postingDate`, `startDate`, and `endExclusive`, keyed by the stable `lpPlan.periods[].lps[].lpId`. Paid calls use `actualContributionMinor`, including paid ordinary and recall calls. Cash distributions use `distributionMinor`. Gross portfolio receipts and call notices are outside this cash-settlement comparison. |
| `OutcomeAdmission` | A trusted adapter resolves active project/participant access and the exact provider, dataset and snapshot, including its schema digest and as-of. It evaluates current rights for `evaluation` with `aggregate_metrics` output, records the current policy digest, and verifies the admitted record artifact's SHA-256. It supplies the source-approved fund and pseudonymous LP scope and actual execution/storage boundary. |
| `records` | Private UTF-8 JSON artifact in the current execution boundary. Header fields are `version` (`gfm39-realized-outcomes-v1`), `providerId`, `datasetId`, `snapshotId`, `fundId`, `currency`, `minorDigits`, `settlements` and `coverage`. Its digest is additional to the platform snapshot digest. |
| `observation_cutoff` | An inclusive UTC timestamp between the frozen origin and the source snapshot's as-of. Use the registered scoring cutoff once a real cohort exists. Current rights checks use execution time. |

Reuse the [durable dataset-rights contract](../docs/financial/dataset-rights.md)
for snapshot binding, append-only correction lineage, and authorization
rechecks at intake and before retained output is read or exported. Python accepts
trusted in-process values from that adapter. Creating an `OutcomeAdmission` or
having an advisory metadata response grants no runtime authority. A
`participant_local` source must execute locally. The returned per-LP matches
are private intermediate records for the evaluator. Aggregate permission covers
only the later authorized aggregate output. This slice adds no route, real
provider binding, new grant, or result publication.

## Cash and time rules

- Each settlement has an opaque `eventId`, an append-only `revision` numbered
  from 1, stable `lpId` and `kind` (`capital_call` or `distribution`),
  `scheduledDate` when known, actual `settledDate`, positive `amountMinor`,
  and source `availableAt`. Calls and distributions are separate positive
  cash magnitudes with one fund currency. Each partial payment has a distinct
  settlement ID. A later revision with null settlement date and amount voids
  that event. Preserve genuine partial-payment, correction and void history.
- Forecast windows are half-open UTC calendar intervals and must start at or
  after the recorded origin. Actual cash is assigned by settlement date. A
  due date or forecast posting date never moves cash into an earlier window.
  Future reports and revisions stay invisible at an earlier cutoff. An
  observed correction replaces the prior row for that cutoff and can move the
  cash across periods without rewriting an older snapshot.
- A coverage row names exact `lpId`, `kind`, `start`, `endExclusive`,
  `availableAt` and `status` (`complete` or `incomplete`). The source must
  attest period coverage after the end boundary. The latest visible
  declaration governs that window. A newly visible change affecting the window
  invalidates an older coverage declaration until it is reaffirmed.
- A still-open window, absent/incomplete coverage, or stale coverage returns
  null with its reason. A complete window with no eligible settlements is
  observed zero. A covered window retains the exact amount in signed-64-bit
  minor-unit string format, with contributing settlement dates and revisions.
  No FX, currency pooling, rounding, gross-to-net estimate, or imputation is
  performed.

## Evidence and remaining gates

Run the same discovery pattern used by the Python evaluation lane.

```sh
cd platform
PYTHONPATH=evaluation python3 -B -m unittest discover -s evaluation/tests -p 'test_gfm39_*.py' -v
```

The intake tests use authored synthetic records. They cover wrong scope and
rights, substituted bytes, exact money, missing and delayed reporting, delayed
settlement, cutoff boundaries, correction, void, and immutable readback.
They measure contract behavior. Forecast accuracy remains unavailable.

The retained #775
[`1440-artifact.json`](https://github.com/GenerativeFinance/gefi/blob/8aaa74844b71679d01c4629444cf72d22100903f/platform/evaluation/results/gfm39-fund-lifecycle/browser/retained-083/1440-artifact.json)
matched its receipt at 7,659 bytes and SHA-256
`cce2467f74e30049b64b195de31c174cc429ab8a36c41e7602d05c46c8ab0e39`.
It projected two LP-A periods, including a 10,500-minor-unit paid call
and an 11,500-minor-unit distribution. Intake rejected those periods as
ineligible for forward evaluation because both started before the recorded
forecast origin. No actual settlements were attached to that receipt.

No project-admitted, rights-cleared, matched realized fund/LP cohort was
identified in the repository evidence or issue/PR handoffs. Before empirical
execution, the data owner must approve use for evaluation and permitted
aggregate output, authorize scoped fund and LP linkage and current receipt
retrieval, and specify residency/retention for private records. A candidate
snapshot needs immutable forecast origins, a stable identity crosswalk, dated
cash settlements with amounts and currency, original release times,
correction/void lineage, and cutoff-specific coverage from the administrator.
Settle the missing date/coverage records before treating a zero as observed.
Once eligible, preregister fund and forecast-origin separation, observable
windows, the baseline, scoring metrics and thresholds before any holdout
measurement. Runtime/hosted adoption and primary-tier acceptance remain with
the owners of #775 and shared evidence.
