# Model-use register

Issue #1543. The register records who relies on an activated model version, for which purpose and under which
thresholds, and it stops showing a claim when its support fails. It lives in `apps/api/src/model-use.ts` and migration
`0050_model_use`. It has HTTP routes but no screen or scheduled job yet, and its tests use synthetic data only.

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

## Isolation

All six tables are append-only with forced row-level security. A reader without `evidence:read` sees the status, the
number of out-of-scope flags and the expiry date, but no people, restrictions, exceptions or reasons.

## Routes

All are under `/v1/projects/{projectId}/model-uses`. The route checks the organization role; the register then checks the project grant in the same transaction. Requests for a new use, observation or release need an `Idempotency-Key`. A broken rule answers 409 with its `reason`.

| Route | Does |
| --- | --- |
| `GET` | Lists the project's uses |
| `POST` | Registers a use |
| `POST /thresholds` | Registers a threshold set |
| `GET /{useId}` | One use. Without `evidence:read`, `detail` is null |
| `POST /{useId}/observations`, `/validations`, `/suspensions`, `/remediations`, `/reinstatements`, `/dissents` | The steps above |
| `POST /{useId}/releases`, `POST /releases/{releaseId}/issue` | Schedules a release, then issues it when due |
| `POST /{useId}/presentations` | What a reader may see for one purpose. An unapproved purpose is recorded |

The support role has no access. Reviewers may validate, reinstate, read and object. Viewers may read and object.
