# GF-M06 / GF-M08 retained acceptance handoff

Refs #119 and #121. Current main base6fb184d9 contains #453/#458, both producer declarations, their worked requests/responses, final shared criterion projections and #556 population reconstruction. Mortgage #458 is merged; its earlier open status is obsolete. Neither model is newly trained or rescored here. This is model-owner validation and integration evidence, not a new shared contract, authorized run, admission receipt or product release.

The final owner-audit source is pinned in `results/s06-retained-acceptance/source.json`. `credit_mortgage_retained_acceptance.py` recomputes only decisions from retained metrics under each original registered protocol, verifies every retained attempt and current producer file, and reconstructs synthetic membership/labels using the existing #556 generator readback. It performs no fitting, predictions, new holdout metrics or threshold selection. Tests replace the fit/prediction/study-run entry points with failures while auditing.

## Retained outcomes and concrete integration inputs

| Study | Producer | Original development / final | Final report SHA-256 |
|---|---|---|---|
| GF-M06 / #119 | credit-oracle-1.0.0 | development_passed / **inconclusive** | ceab0b7fb1afd20da939054944e6eb0287ba44d39cf5bd957106c82a138dad59 |
| GF-M08 / #121 | mortgage-hazard-1.0.0 | development_inconclusive / **failed** | fb5ff67d4a857bb5fa91b1330cb4cb08f8362fe470442af62ee477b7f15ccf24 |

Credit remains29,400 synthetic loans:5,760 later-originations,4,843 held-out lenders,2,428 later held-out lenders and11,481 in-sample evaluated loans. These groups are separate; their counts do not partition all originated loans without the registered exclusions. Mortgage remains10,800 synthetic loans/401,389 loan-months:2,880 later-vintage,2,160 held-out-servicer and3,060 future-time projection origins, with censoring and1,260 future-time exclusions preserved. The complete expected/observed cohort definitions, counts and membership/label hashes are in `results/credit-mortgage-population-readback-1.json` and the new assessment. That digest is distinct from credit's archived score digest; mortgage has no archived row-level prediction digest.

The exact existing producer declarations and examples are:

- `services/quant-engine/declarations/credit-oracle-1.0.0{,-example}.json`: definition `model-credit-oracle`, version `credit-oracle-1_0_0`. Worked expected loss is53641USD minor units; LGD/EAD are supplied and separately labeled. Example configuration SHA-256 `4180e48abbfdbc2fb29b999184f15b76a2face5b1a193323dfe02b388a458812`.
- `services/quant-engine/declarations/mortgage-hazard-1.0.0{,-example}.json`: definition `model-mortgage-default-prepay`, version `mortgage-hazard-1_0_0`. Exact payment, period masses, expected flows, terminal and total outputs are retained in the example. Configuration SHA-256 `852494d618525571f1443bf1291101f47cf1a84703e715af86b0a82e8425af89`.

The assessment pins declaration/example bytes, source revisions, original CPython3.13.18/Linux environments, baselines, all four attempt identities and their observed metrics/statuses. Its derived display IDs are not trusted registry attempt IDs. Recorded execution-start timestamps are **null** because the original archives do not contain them; never reconstruct them from simulated loan dates, commit dates or the current verification time.

## Shared per-attempt projection and a real boundary gap

`sharedProjection` uses the existing `Criterion`/`Metric` fields and full final criteria for each retained attempt. The actual shared TypeScript schemas and evaluator accept all four examples:

| Attempt | Original stage status | Projection against all final criteria |
|---|---|---|
| Credit development1 | development_passed | inconclusive; final holdout metrics unmeasured |
| Credit final1 | inconclusive | inconclusive |
| Mortgage development1 | development_inconclusive | inconclusive; final holdout metrics unmeasured |
| Mortgage final1 | failed | failed |

The original stage outcome is kept verbatim. A development subset passing is not a final pass. Each unmeasured metric ID remains explicit. These are input examples for S02, not complete accepted `ExperimentResult` envelopes: authorized scope, real manifest/attempt/receipt identities, environment binding and current source rights must come from their owners.

A synthetic boundary probe finds a precise discrepancy: registered `interval_below_zero` regards interval[-0.2,0] as inconclusive; its existing inclusive shared `lte0` projection passes. Both archived final outcomes match the shared evaluator on their actual observations, but the projection is not equivalent for every possible observation. The audit refuses an observed mismatch. **S02 owns a versioned strict-comparator or equivalent reviewed policy decision; no epsilon, archive rewrite, criterion change or new shared operator is introduced here.** Full actual outputs are in `shared-projection.json` and the negative unit test.

## Actual local verification

Python3.11.14/jsonschema4.23.0; Node24.22.3/pnpm10.33.3. Verification runtime is separate from the archived experiment environment. From `platform/`:

```sh
PYTHONPATH=evaluation:services/quant-engine python -m unittest \
  evaluation/tests/test_credit_calibration_experiment.py \
  evaluation/tests/test_mortgage_competing_risk_experiment.py \
  evaluation/tests/test_credit_mortgage_population_readback.py
PYTHONPATH=evaluation:services/quant-engine python -m unittest \
  evaluation/tests/test_credit_mortgage_retained_acceptance.py
PYTHONPATH=services/quant-engine:services/quant-engine/tests python -m unittest \
  test_credit_oracle test_credit_fit test_mortgage_hazard test_mortgage_fit
PYTHONPATH=evaluation:services/quant-engine python \
  evaluation/credit_mortgage_retained_acceptance.py /tmp/new-credit-mortgage-assessment.json
pnpm --filter @gefi/api exec node --import tsx \
  ../../evaluation/results/s06-retained-acceptance/verify-shared-projection.mts
```

**28 existing study/population tests,8 new retained-audit tests,23 producer tests passed**:59 distinct tests, no repeats summed. They cover schemas, missing/invalid probabilities and features, exact monetary/probability identities, censoring, split rules and producer replays; new controls reject thresholds, units, values, intervals, status relabels, missing/duplicate metrics and substituted dataset/contract bindings. The new8 are automatically collected by the existing `python-evaluation-tests` `test_*.py` discovery; no CI file changed. Shared-schema probing checks all four attempt projections, both original final contracts and the deliberately mismatching zero boundary. It is not durable admission.

`results/s06-retained-acceptance/` retains actual command logs, full assessment, shared probe, source identity and SHA-256 inventory. The initial assessment before adding per-attempt examples is retained as `before-per-attempt-assessment.json`, excluded from final acceptance. An independent CLI invocation reproduced the earlier assessment byte-for-byte; the final assessment adds explicit example/configuration pins. The CLI creates a new path exclusively and never overwrites a previous record. Original reports, protocols, contracts, producer files and population artifacts are unchanged. No fresh final attempt or statistical study ran.

## Acceptance assessment and exact owner gates

| Original criterion | Current disposition |
|---|---|
| Versioned schemas, units, horizon, rounding, missing values, permitted use | Delivered by both existing declarations/examples; validated against actual Python outputs and proof refusal. |
| Authorized runs preserve versions/snapshots/provenance/environment/artifacts | Original research provenance retained. New live credit/mortgage producer execution and durable project/source binding are not established by this audit. S01 gate. |
| Model-specific meaningful checks/registered experiments; nonzero collection | Existing registered studies and28 collected tests,23 producer tests and8 new audit tests pass. Hosted collection for this new revision still requires its CI readback. |
| Shared per-attempt envelope and intact prior outcomes | Final projections and now four concrete per-attempt examples validated. Accepted envelopes and receipts remain S02/S01 integration; development labels must not be coerced into final passes. |
| PR invariants and bounded statistical execution | PR discovery exists; original bounded study runtimes/results retained. No new final access. Future attempts require #496 and durable enforcement. |
| Genuine shared availability, failure states and evidence links | Declarations/catalogue remain planned, sharedAdmission pending. S03 needs admitted result/read paths carrying inconclusive/failed and limitations, not an executable-study claim from these examples. |

S02 admission must preserve the **separate** temporal, lender/servicer and joint populations. Current `admitResearchSplit` supports one time or entity-and-time partition with every test event after its cutoff; the historical held-out lender population includes the training calendar period, while the temporal population shares training lenders. Do not force all groups into one entity-and-time test split or erase the in-sample label. Existing membership records give exact inputs to a model-specific multi-cohort policy decision.

S01's future attempt operation must authorize the current subject/project/source and rights, bind the exact snapshot+schema+policy, protocol version, declared attempt ID, producer/configuration and scored cohort identities, and atomically record holdout consumption/ancestor reads **before** worker access. Serialize by the protocol-family/holdout identity (or enforce equivalent transaction/uniqueness constraints); idempotently replay only an identical request, refuse unregistered IDs or conflicting bindings, and preserve permitted preregistered repeats. Tuning after a read requires a child protocol with reason and inherited access history under #496. A standalone process-local ledger is not concurrent-worker enforcement. Historical archive adoption must record its own current adoption time and original-source limitations; it cannot manufacture a past authorized execution or access timestamp.

No new permitted real lender/servicer data or independent underwriting/servicing review was supplied. The retained synthetic studies do not establish real-population utility, fairness or automatic decisions. Both issues remain open for the explicit acceptance gates above. Proof-required remains blocked/UNSUPPORTED_CAPABILITY; complete-workload assurance remains unsupported.
