# Synthetic institutional rehearsal

One fictional case that runs through the Session 10 references, for [#1513](https://github.com/GenerativeFinance/gefi/issues/1513). It shows that their inputs and outputs fit together. It is not evidence for closing the roadmap, and it does not replace the supervised rehearsal in [#1579](https://github.com/GenerativeFinance/gefi/issues/1579).

The test is `platform/packages/schemas/src/domain/institutional-rehearsal.test.ts`. Its model runs come from `platform/evaluation/institutional_rehearsal_runs.py`, which reads the [upload fixture](../../evaluation/fixtures/upload-quarantine/cases.v1.json), reconciles it and calculates the funding gap. A Python test reproduces the committed output.

| Step | What it shows |
|---|---|
| 0. Project | The analyst may run models in one project only. Fictional data is admitted, and customer data is not. |
| 1. Rights | Internal work and one named recipient are permitted. Another recipient is not. |
| 2. Review | A material question blocks approval until its assignee resolves it. A reviewed run then becomes a report. |
| 3. Disclosure | A bank's copy shows closing cash and withholds the movements. |
| 4. Schedule | A second trigger returns the copy already issued. Delivery waits for its approval. |
| 5. Funding | The gap is USD 1,501.00 on the wrong statement. An application bound to that calculation goes from draft to approved to awarded. The award adds no cash and brings one dated obligation. |
| 6. Error | The source was ten times too large. Everything built on it is held, and an unrelated project is not. |
| 7. Correction | The corrected closing cash is USD 1,949.90. That is the total stated in the upload fixture before it was parsed. The gap becomes USD 10,050.10. The old application can no longer be exported, and a new one needs its own approval. The scheduled issue is recalled and issued again. |
| 8. Notice | The bank's access stops. The case stays open until the bank acknowledges the correction. |
| 9. Audit | The audit export verifies offline, before and after the deletion. |
| 10. Deletion | A hold delays the request. Then the upload, run, report and application are deleted and keep their digests. A restored backup does not bring them back. An ended project's record is deleted after 90 days. |

A second test withdraws the supplier's reporting right, the reviewer's decision and the bank's grant, one at a time. Each stops the next read of the copy, and the earlier approval stays in the history.

## Not covered

- No service, database, identity provider, storage, job, screen or real person.
- Passing shows only that the references agree on fictional data. It is not customer adoption, regulatory approval, procurement readiness or production qualification.
- The two model runs are references, not qualified models. Counsel has not reviewed the 90 days.
- Controls, contributions, the connector and the catalogue crosswalk are tested separately.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/institutional-rehearsal.test.ts
```

To reproduce the model runs, from `platform/evaluation`:

```sh
PYTHONPATH=.:../services/quant-engine python3 -m unittest tests.test_institutional_rehearsal_runs
```
