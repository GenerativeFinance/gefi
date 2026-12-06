# Scenario comparison1.1: complete terms and preserved precision

Refs #191. The original1.0 GF-M79 producer and experiment remain unchanged.
`gefi_quant.scenario_comparison_bound.scenario_comparison_bound` reuses its
numeric computation and adds a versioned1.1 configuration/precision boundary.
This remains a numeric citation component, not an evaluated narrative provider,
authenticated upstream stress run, causal model or native proof.

## Corrected identity and financial behavior

The comparison manifest now commits the actual supplied scenario threshold and
contributor lists and requested display places, alongside the existing run IDs,
scenario-manifest IDs, results, units, period, horizon, semantics and attribution
metric. It uses the **existing** `scenario-comparison` domain digest/accepted
serializer. Changing any term or display setting changes comparison identity;
a legacy partial digest is insufficient for a1.1 source context. Full source/
configuration/artifact admission and current authorization remain necessary.

Source levels, absolute/percentage-point deltas, supplied contributions and
attribution residuals retain exact input precision instead of rounding at the
requested display places. They carry `source_precision_preserved`. A positive
baseline0.125 and scenario0.25 therefore retain baseline0.125, delta0.125 and
relative100percent even with places0. They cannot become a false zero-baseline
case or a displayed zero delta with an inconsistent direction.

Relative percent normally keeps the existing half-even display at places0–12.
If a nonzero change would round to zero, it extends to32 places with the explicit
`precision_extended_to_preserve_direction` qualifier (and rounding qualifier when
needed). Inputs have at most18 integer/12 fractional digits, so a nonzero relative
percent has magnitude at least1e-28;32 places preserve its sign. This is a bounded
numeric representation rule, not a statistical uncertainty or native-proof claim.
The schema retains the existing128-character decimal and256-fact limits.

The [complete1.1 worked case](examples/scenario-bound-comparison.json) preserves
income sign reversal, zero-baseline provisions,−2.5pp vs relative percent and exact
supplied attribution. Actual causal claims remain unsupported. Contradictory
attribution, incomplete runs, cross-run mixing and proof-required blocking keep
the existing behavior. No source is declared genuinely executed by this wrapper.

## Actual service/reader evidence

Core implementation `ee4596c6`, component plan follow-through `05a1e154`:

- 12 Python tests passed, including all original six GF-M79 outcomes through the
 unchanged1.0 producer and new term/precision/identity cases.
- 23 required composed Python/PostgreSQL document cases passed, zero skips.
 The ordinary authenticated Hono route accepts0.125→0.25 with exact delta0.125
 and relative100, using real producer bytes through the configured source reader.
- A legacy partial comparison digest is rejected as `invalid_grounded_proposal`
 **after source loading and citation planning, at proposal policy validation**.
 The rejection is not attributed to native proof verification or transport auth.
- 99 web tests passed, including decoding the actual1.1 packet and recomputing its
 complete comparison digest with the accepted TypeScript serializer. This is
 reader compatibility, not another browser-interaction run; #580 retains the
 separate browser revisions/layouts/downloads.
- API and focused integration TypeScript checks passed. Four model-owned1.1
 declaration tests passed with the original receipt scope kept separate.

The component fixture now derives a new plan version from the **complete existing
manifest digest**, including producer/environment identity, rather than just
numeric input hash. New source/producer/environment versions cannot overwrite
an old manifest-bound component plan. This does not change a production ledger
or registered GF-M experiment.

Exact source/engine/environment inventories, actual bytes, receipts, records,
policy-stage observation and check results are retained in
[`191-bound`](../../evaluation/results/document-workflows/191-bound). Python3.11.14,
Node24.22.3, pnpm10.33.3 and PostgreSQL18.6 were used. Public synthetic fixtures
and a citation-only fixture planner were exercised, with retained missing-provider
and blocked language outcomes. The source study is not relabeled1.1 or rerun as
a replacement registered GF-M79 experiment.

Run the explicit required document gate in
[`document-workflow-evidence.md`](../generative/document-workflow-evidence.md).
Run Python owner tests with `test_scenario_comparison*.py` from the quant engine;
run `test_scenario_bound_declaration.py` from the existing evaluation group.
The new1.1 declaration pins the executed wrapper and unchanged1.0 dependency,
all schemas/units/rounding/missing/permitted-use limits and original study hashes.
S01/S02 must admit actual version-correct evidence before registry activation.

## Separate closure decision

Keep #191 open. This fixes the owned numeric/configuration/precision gaps, but
S01/S02's seven legitimate-difference false conflicts remain. Production source
activation/admission and actual upstream stress runs are not established.
Configured/evaluated language and permitted register/comprehension studies remain
provider-owner prerequisites. `modelEvaluation:not_run`, blocked language,
unsupported causality and unsupported complete-workload proof stay explicit.
