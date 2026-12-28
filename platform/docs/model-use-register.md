# Model-use register

Issue #1543. The register records who relies on an activated model version, for which purpose and under which
thresholds, and it stops showing a claim when its support fails. It lives in `apps/api/src/model-use.ts` and migration
`0050_model_use`. It has no HTTP route, screen or scheduled job yet, and its tests use synthetic data only.

## Flow

1. **Thresholds.** `registerThresholds` stores a numbered set for one model class. The database refuses a registration
   time more than five minutes from its own clock, and an observation window that starts before the registration.
2. **Use.** `register` binds a purpose to a model version. It needs an active activation (`model-activations.ts`) whose
   permitted uses cover the purpose. The validator cannot be the developer, the decision owner or the registrant.
3. **Observation.** `observe` stores one monitoring window and its outcome.
4. **Validation.** The named validator approves the use on its latest observation, which must be `within_thresholds`,
   and sets the evidence expiry and next review. Renewal needs a new observation.
5. **Release.** `scheduleRelease` and `release` publish a claim bound to a run receipt of the same version.
6. **Reading.** `present` returns the current claim, an approved fallback with its provenance, or `withheld`.

## Outcomes

| Outcome | Meaning | Suspends |
| --- | --- | --- |
| `within_thresholds` | Every criterion is met | No |
| `inconclusive` | A metric or source is missing, or an interval reaches the limit | No |
| `insufficient_sample` | Too few rows or labels | No |
| `labels_absent` | No labels yet | Once the registered delay has passed |
| `stale_inputs` | A source is older than the class allows | Yes |
| `revised_inputs` | A source's baseline period changed after registration | Yes |
| `deteriorated` | A usable metric is demonstrably beyond its limit | Yes |

A realized loss is judged even when labels or the sample are missing. An arithmetic claim needs the
`financial_reconciliation` class and can never be predictive.

## Suspension and reinstatement

- A fault found by monitoring, or a manual suspension, reaches every validated use of that version in the project and
  every use that depends on one. Each gets its own case that names the original.
- A missed review date, an expired evidence date, an expired exception or an inactive activation reaches that use and its
  dependents. It is checked at the start of every register operation, so it takes effect on the next read or write.
- Releases still waiting are invalidated and stay invalidated after reinstatement. Released results, runs and dissent
  are kept.
- Reinstatement needs a remediation recorded after the last fault, an observation made after that remediation, and a
  person who is not the developer, decision owner, registrant, original validator, remediator or evidence recorder.
- The owner chose these rules on 24 December 2026: a fault in one use suspends every use of the version, the original
  validator cannot reinstate, and a missed review date suspends. Validating again before the review date avoids it.

## New runs of a stopped version

A project run (`valuation-runs.ts`) asks the register before it starts and again before it stores its result. Both refusals
return 409. Stored runs stay readable, and other versions, projects and institutions are not affected.

| Reason | When |
| --- | --- |
| `model_version_suspended` | A fault of the version itself, or a manual suspension, has an open case in the project |
| `model_use_not_current` | At least one deterministic use was validated, and none is current: each has an open case, or its evidence, review date or exception has passed |

The dates are compared on every request, so a passed date counts even when nobody has opened the register. A version without
a validated use depends on its activation alone. The run screen shows both reasons in plain words. The public calculators do
not ask the register.

Cash runs (`/v1/financial/cash-runs` and `/v1/ai/tools/project_cash`) follow the same rule (#2308). A cash version has its own
registry ID, `<modelId>-v<version>`, and only a use registered for that exact ID governs it. **Suspending the catalogue version
`runway-1_0_0` does not stop cash runs, and the other way round.** They are different builds, and nothing in the register links
them. A decision that should cover both has to be recorded for both, by the people named in each use.

## Isolation

All six tables are append-only with forced row-level security. A reader without `evidence:read` sees the status, the
number of out-of-scope flags and the expiry date, but no people, restrictions, exceptions or reasons.
