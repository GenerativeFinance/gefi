# Scenario narrative grounding component (#191 / GF-M79)

Capability `scenario-narrative-engine` uses the same authorized immutable source,
attempt, draft and review API as Copilot. Its strict configuration pins
comparisonId, comparisonManifestDigest, baselineRunId, scenarioRunId, metric and
register (`board`, `specialist`, `supervisory`). Exactly two authorized completed
source bundles must bind the same comparison digest and numerical semantics.

Engine facts declare delta_absolute/delta_percent/delta_percentage_point and
explicit direction qualifiers. The component checks their sign and dimensional
labels, never computes scenario results. Percentage-point deltas require a percent
baseline. A zero baseline requires a null percent change with reason zero_baseline.
Cross-run/comparison mixing, contradictory engine attribution residuals and free
causal paragraph proposals are rejected. Absent decomposition remains unavailable.
Critical threshold facts remain in the assembled draft regardless of selections.

These are citation-grounding rules, not generated explanations or an empirical
GF-M79 evaluation. Provider/data/preregistered statistical and comprehension work
remain blocked; observations are not fabricated, the complete experiment stays
not_run and a proof-required attempt is blocked/UNSUPPORTED_CAPABILITY. Accepted
financial/scenario engine adapters and shared UI integration remain open gates.
