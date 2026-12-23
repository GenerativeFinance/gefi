# Synthetic institutional rehearsal

One fictional case that runs through the Session 10 references, for [#1513](https://github.com/GenerativeFinance/gefi/issues/1513). It shows that their inputs and outputs fit together. It is not evidence for closing the roadmap, and it does not replace the supervised rehearsal in [#1579](https://github.com/GenerativeFinance/gefi/issues/1579).

The test is `platform/packages/schemas/src/domain/institutional-rehearsal.test.ts`.

| Step | What it shows |
|---|---|
| 1. Rights | Internal work and one named recipient are permitted. Another recipient is not. |
| 2. Review | A material question blocks approval until its assignee resolves it. A reviewed run then becomes a report. |
| 3. Disclosure | A bank's copy shows closing cash and withholds the movements. |
| 4. Schedule | A second trigger returns the copy already issued. |
| 5. Funding | An application is exported for a person to submit. A recorded award adds no cash. |
| 6. Error | The source was ten times too large. Everything built on it is held, and an unrelated project is not. |
| 7. Correction | The corrected closing cash is USD 1,949.90. That is the total stated in the [upload fixture](../../evaluation/fixtures/upload-quarantine/cases.v1.json) before it was parsed. |
| 8. Notice | The bank's access stops. The case stays open until the bank acknowledges the correction. |
| 9. Audit and deletion | The audit export verifies offline. A deleted report keeps its digest. |

## Not covered

- No service, database, identity provider, storage, job, screen or real person.
- The upload is parsed by the Python reference in its own tests. Here its rows and stated totals are read from the shared fixture.
- Controls, contributions, the connector and the catalogue crosswalk are tested separately.

## Reproduce

From `platform/packages/schemas`:

```sh
pnpm exec vitest run src/domain/institutional-rehearsal.test.ts
```
