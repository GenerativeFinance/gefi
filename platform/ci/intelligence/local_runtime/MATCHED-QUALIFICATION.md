# Fixed-budget matched mock qualification

The INT-09 matched profile reuses the existing qualification runner and its
per-task receipts. The frozen synthetic fixture declares eight financial
tasks, including three tool-request or abstention checks. Its thresholds
and comparison budget are fixed in `fixtures/suites/synthetic-financial-comparison.json`.
The runner checks each arm's worst-case words against 96 context tokens,
eight calls, 576 word-tokens and 576,000 simulated microseconds before
running that arm. No customer data, model, tool, or external process is used.

| Arm | Weight identity | Conditions under comparison |
| --- | --- | --- |
| Shared base | Shared synthetic artifact | Standalone task prompt |
| Shared retrieval | Same shared artifact | Same frozen financial library as the next two arms |
| Shared adapter | Same shared artifact | Financial library and a synthetic adapter marker |
| Specialist | Distinct synthetic artifact | Same financial library as shared retrieval |

In this fixture all library notes are supplied as context. The adapter
marker and specialist weights exercise provenance, not training or runtime
loading. The scripted replies make positive and negative checks reproducible.
Tool accuracy is exact agreement with the declared request or abstention
string. No tool invocation occurs. The measure is an eight-task software
control with declared outcomes, not a sample from an independent evaluation
population. It does not estimate model accuracy or uncertainty.

The plan pins suite, source, hardware, budget, context profile, and artifact
identities. Each arm's existing qualification receipt pins the resolved
memory estimate. Comparison verifies matched task lineages and actual spent
budget, retains incorrect and unavailable outcomes, and withholds paired
changes when any arm was contaminated or did not finish scoring. Record a
separate plan for every financial library so any later experiment can
isolate the effect of weights, retrieval and an adapter on a fixed task
population. Do not infer that a specialist model improves results from
this synthetic fixture.

The report contains simulated word-token throughput and latency. Its
separate observation measures Python mock-harness wall time, CPU time,
and peak process RSS. Energy is unavailable. These values do not measure
model inference, tokenizer throughput, device latency, GPU occupancy, or
cold-start performance. Real evaluation needs approved source rights and
exact local artifacts, installed backend evidence, a held-out task set with
exposure review, and isolated metered hardware.

Run from the repository root using the source revision that contains the
tests and fixture. The output path must be new. The full receipt replay
excludes the separately measured wall, CPU and RSS observation.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m unittest discover -s platform/ci/tests -p 'test_intelligence_local_runtime*.py'
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.local_runtime.run_comparison \
  --source-revision "$(git rev-parse HEAD)" --observed-at 2026-12-21T00:00:00Z \
  --output /workspace/gefi-runtime-comparison.json
```
