# Rehearsed runway explanations (#2266)

`apps/api/src/generative/runway-rehearsal.ts` checks an explanation of a stored GF-M38 run against that run. **It is a rehearsal.** The answers come from a fixture, no language model runs, and no route, screen or provider uses it. Connecting a model and releasing it are separate decisions (`inference-gate.md`).

## What comes from where

| Part | Source |
| --- | --- |
| Answer, request text and digests | The trace. It has no authority: every part is checked again |
| Person, project and permissions | The signed-in person, read from the current grants |
| Run, input and result | The stored manifest, attempt, receipt and artifact, checked against each other |
| Amounts and statements | Worked out from the stored run through the field mapping of #2261 |

The trace names the digests of the operation, the prompt, the tool, the mapping and the evidence. If one of them differs from what the application works out, the answer is refused.

## The checks

1. The person needs `models:read`, `runs:read`, `evidence:read` and `datasets:read`, and the project must be on the caller's list of synthetic projects.
2. The run must have passed, and its bytes must match its receipt.
3. The activation must not be revoked, and the model-use register must not have stopped the version.
4. The source is the registered snapshot that holds exactly the run's input. Its terms must still allow the use, and no correction may have replaced it. Without such a snapshot the run is not explained.
5. Each field of the request must match the run in value, scale, unit, currency, basis and period.
6. All of this is read again after the answer. Only then is the answer compared with the facts, by the rules of `inference-gate.md`.

The result is `supported`, `abstained` or `refused` with one stable reason. Every result is a draft that needs a person's review, and the manual path stays open. An unsupported answer gives no statement. `outcome` comes from the stored run, not from the answer, and is empty when the evidence itself was refused.

## Stored explanations

`rehearsalSources` gives the evidence to the stored suggestions of #1575 (`assisted-review.md`). A stored paragraph holds placeholders, never amounts. Each time it is saved, approved or shown, all checks run again in the same transaction. After a lost permission, a withdrawn source or a suspended version there is no text to show. History and the log hold identifiers, reasons and digests only.

## For the interface

`ci/intelligence/specialists/fixtures/runway-rehearsal-v1.json` has a complete trace, the expected statements, outcome and result digest, and one case per refusal.

- Show the label "Draft" and the need for a review with every statement.
- An amount says if it is an assumption (`scenario`) or a forecast. Keep that label.
- The number of months counts completed months, because the exact ratio often has no finite decimal.
- A date, such as the day on which cash runs out, comes from `outcome` and never from the answer.

## Test

```bash
TEST_RUNWAY_REHEARSAL_PYTHON=$(command -v python3) scripts/test-runway-rehearsal.sh
```

The pinned engine calculates the run. The test uses the application role on two new databases and on a restored copy with its rows in another order. All three give the committed digest. It also prints the time each stage takes; times are not part of the digest.

## Limits

- Only GF-M38 `runway-1.0.0` is covered. A runway run uses no GF-M31 or GF-M32 input.
- A run without current net burn is refused, because the mapping requires a number of months.
- The checker cannot judge a sentence that carries no figure. That is left to the reviewer.
- The accuracy of a real model has not been measured.
