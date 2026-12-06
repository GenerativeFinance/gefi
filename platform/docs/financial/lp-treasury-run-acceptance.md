# LP treasury run acceptance

The bounded version is `lp-treasury-1.0.0` with registry ID
`lp-treasury-1_0_0`. The [declaration](../../services/quant-engine/declarations/lp-treasury-1.0.0.json)
binds the exact producer, schema and retained GF-M90 evidence. The
[worked inputs](../../services/quant-engine/tests/reference_studies/treasury-2026-12-03-inputs.json)
and [observed outputs](../../services/quant-engine/tests/reference_studies/treasury-2026-12-03-observed.json)
are public synthetic fixtures. Each case is addressed by its `id`.

## Run and receipt criteria

On the project registry run endpoint, bind the exact producer and configuration,
the current project activation and the permitted snapshot identities. A
scenario's caller-declared source does not grant snapshot access. Preserve
the scenario ID, source, configuration hash, runtime environment,
manifest, attempt and result identities. Compare the digest of the exact
retrieved artifact bytes with the receipt. Check that the artifact is
unavailable when current access no longer permits retrieval. A retry
must retain earlier attempts under their original evidence identities.

A completed calculation can report `infeasible_scenario_constraints`
and still carry a diagnostic artifact. Its scenario outcome and the
registered GF-M90 experiment status are separate fields. A proof-required
request returns `blocked` and `UNSUPPORTED_CAPABILITY`. Availability in
the workspace comes from the authorized runtime and current activation.

## Worked display cases

The cases below use USD minor-unit strings. Use the exact amount strings
and the stored currency and exponent for presentation.

| Fixture case | Visible result |
| --- | --- |
| `reserved-before-settlement` | On 2028-02-28, the cash account holds 80 free and 20 reserved for the proposed subscription. Total closing assets are 100. |
| `restricted-is-not-cash` | The account holds 100 restricted and zero free. That cash cannot fund the 60-unit capital call. |
| `reserve-unscheduled-commitment` | The account shows 80 free and zero reserved for subscriptions. The policy separately reserves 60 for unforecast calls, leaving 20 available after reserves. |
| `delayed-distribution` | The 60-unit call missed its 2028-02-29 deadline by a 40-unit funding gap. It was paid on 2028-03-01 with `late: true`. The closing unpaid list is empty and the historical missed deadline remains visible. |
| `feasible-leap-sweep` and `floor-rejects-sweep` | The 20-unit proposal is feasible and its modeled closing assets are 42. The rejected proposal leaves the baseline unchanged. Both results retain `not_executed_proposals_only`. |

Display modeled settlement and maturity events under the proposed scenario.
The weighted shortfall share uses supplied scenario weights. Opportunity
cost and call-correlation sensitivity remain unavailable with their stated
reasons. The original GF-M90 registered result keeps its own population and
identity. These worked consumer cases exercise the payload available for a
caller. The authorized runtime and live workspace acceptance remain separate.
