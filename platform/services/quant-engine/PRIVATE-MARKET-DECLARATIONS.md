# GF-M31 and GF-M32 execution handoff

Refs #144 and #145. The declarations bind the existing Python implementations
and their dependencies to the original registered evidence. They declare raw
producer inputs and outputs. Authorization, activation and receipt retention
are handled by the canonical service.

| Version | Worked input and full observation | Selected output |
| --- | --- | --- |
| `startup-1_0_0` | `reference-cohorts-hire-equity` in [the startup study](tests/reference_studies/startup-2026-12-04-observed.json) | USD minor-unit bookings `200`/`200`, recognized revenue `1200`/`1300`, cash receipts `0`/`1200`, closing cash `940`/`1405`. Cash, receivables and equity reconcile in both periods. |
| `vc-valuation-1_0_0` | `reference-two-round-dilution` in [the valuation study](tests/reference_studies/vc-valuation-2026-12-04-observed.json) | Pre-money `500`, investment `100`, post-money `600` USD minor units. Retention `3/5`, ownership required today `1/6`, exit ownership `1/10`. |

The complete input is `case.input` and the corresponding output is
`case.observed` in each study. Keep the exact data and culture-independent
calendar strings. The startup chart and threshold crossings share the
projected cash points. Its static runway uses first-month operating cash
excluding equity. Forecast error is unavailable without actual observations.
For valuation, preserve MOIC versus annual-rate targets and the distinct
`undefined` and `infeasible_ownership_above_one` outcomes.

## Evidence and registry handoff

- [`startup-1.0.0.json`](declarations/startup-1.0.0.json) SHA-256
  `639029ea95adcfdc901e502ac88d9d4c7833c2fe0b9b2a60abd6c49dfe728b1c`.
  The original GF-M31 protocol was reproduced on six public synthetic cases
  and 12 executions. All 19 independent reference checks matched, and the
  cash and statement residual maxima were zero USD minor units.
- [`vc-valuation-1.0.0.json`](declarations/vc-valuation-1.0.0.json) SHA-256
  `37d872e340c3799283ce5616777d0f8f0b18487a762ed0d12df73de563ea5268`.
  The original GF-M32 protocol was reproduced on seven public synthetic cases
  and 15 executions. All 24 independent reference checks matched, with zero
  pre/post-money, valuation and ownership residuals.

An ordinary calculation returns `experimentStatus: not_run`. The existing
protocol results remain separate from a new project's run. The startup
declaration covers monthly postpaid subscriptions under the equity-only
policy. The financed-startup producer has a separate version and scope.
The valuation declaration covers required-return sensitivity over explicit
inputs. Neither dataset supplies historical performance observations.

The project registry must bind the exact declaration and activated version,
pass the caller's configuration to the pinned entry point, and retain the
manifest, attempt and artifact under the actual actor's project rights. Use
existing catalogue availability and evidence contracts for the reader.
