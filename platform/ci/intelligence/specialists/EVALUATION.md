# Matched offline specialist retrieval study

The frozen [study](fixtures/bounded-retrieval-v1.json) defines 22 cases before
scoring. Twelve cases have hand-entered expected tool results and ten exercise
refusal or abstention. The same requests and grant inputs run against three
knowledge configurations with the same dispatcher and deterministic tools.

| Mode | Evidence available to the resolver |
| --- | --- |
| None | No admitted reference may be selected |
| Domain | Domain methodology scoped to the role and operation |
| Model | Domain methodology plus exact model/version references for methods that require them |

Known answers include period-zero DCF of `-9000 + 6600/1.10 + 4840/1.10² = 1000`
minor units, a −30 minor working-capital change and +30 cash effect, a put lower
bound of 9.5 minor units, and a loss-tail expected shortfall of
`(0.125*10 + 0.25*40)/0.375 = 30` minor units. A delayed publication remains
invisible until delivery. The box case has an upper-weight sum of 0.85 and
cannot be fully invested. The ledger test has a net debit of 10 minor units.
Report and platform cases preserve independently declared outcome states.

Each mode must match every predeclared status and reason or exact result.
Successful calculations and readbacks must also identify the expected
reference. Negative cases may never produce a result. The runner retains
the full expected and observed rows, source and fixture digests, and exits
with failure on a mismatch. It uses fixture-driven expectations outside
the dispatcher and does not derive them from tool output.

Synthetic references exercise the design for using one foundation runtime
with separate domain and individual-model retrieval. They measure exact
scope control, need for model-specific evidence, and deterministic tool
behavior. No foundation weights were loaded and no trained-model capability
or runtime effect was measured. An actual comparison needs an approved
shared weight revision, rights-cleared knowledge libraries, a held-out task
set and an independent evaluator. Adapter or separate-weight experiments
would need the same tasks, tool budgets, and hardware profile.

```sh
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=platform/ci python3 -m intelligence.specialists.evaluation \
  --implementation-revision "$(git rev-parse HEAD)" \
  --output /workspace/int10-matched-retrieval.json
```
