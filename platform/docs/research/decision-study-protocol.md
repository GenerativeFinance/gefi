# Decision-study protocol

Status: **draft for approval; nothing here has been run with a person** (Refs #1531). The owner approves a named commit of this file before the first session. It extends the [design-partner protocol](../commercial/workflow-test-protocol.md) of #1251, whose rules on consent, storage, inputs and naming the build also apply here.

The study asks whether analysts and reviewers make the right decision with GeFi, not whether they like it.

## What is missing

The 24 studies (PD01–PD24: 10 P0, 9 P1 and 5 P2) cannot be mapped. Their source register is not in this repository, and no ID is guessed. For each study the research owner supplies the ID, priority, hypothesis, task, fixture, dependency, pass rule, critical error and decision owner, plus the register's revision and the right to use it. Until then all 24 are **untested: source register missing**.

## Five start tasks

They come from the [20 December intake](../decision-packets/2026-12-20-catalogue-and-study-intake.md). No PD number is assigned to them.

| Task key | The participant must | Critical error | Can start when |
|---|---|---|---|
| `bounded-cash` | find the first shortfall and state cash for the declared period, with units | `wrong_financial_decision` | a finance reviewer has approved a private answer key |
| `stale-draft` | notice that the draft and the saved result differ, and compare them without replacing either | `destructive_overwrite`, `wrong_version_approval` | the build keeps the saved result while a draft is edited (#1530) |
| `interrupted-launch` | reopen the accepted run after losing the response | `duplicate_accepted_launch` | the build shows stored runs (#1292) |
| `old-review` | say which version was approved and that a newer one is not | `wrong_version_approval` | the build has review records (#1264, #1295) |
| `redacted-export` | choose the permitted scope and check the file against it | `unintended_disclosure` | the build has scoped export (#1267, #1295) |

If the build cannot run a task, record it as `not_run` with the reason. Do not substitute a mock-up.

## Rounds

- Two formative rounds, each with analysts and reviewers. The second starts after the repairs from the first.
- A session has at most four tasks and one role, and uses one build.
- Each task has two equivalent variants, `a` and `b`, with different numbers. Alternate them between sessions, and rotate the task order.
- The facilitator does not see the answer key during the session. It is kept outside this repository, since the repository is public. A second person checks its numbers, the accepted run count and each generated file.
- These rounds find problems. They are too small to estimate how the wider population performs, and must not be reported as if they did.

## Assistance

| Level | Meaning | Counts as unassisted |
|---|---|---|
| A0 | no help | yes |
| A1 | a neutral prompt, such as "What would you do next?" | yes |
| A2 | a hint about where to look | no |
| A3 | told or shown the step | no |

The issue names the four levels. The wording of A2 and A3 is this draft's and needs approval.

## Record

One record per task per session, with exactly these fields. Records stay in the private store and are never committed here.

| Field | Value |
|---|---|
| `session` | pseudonym, `S-001` |
| `origin` | `synthetic` or `participant`; the two are never scored together |
| `round`, `role`, `task`, `variant` | `1` or `2`; `analyst` or `reviewer`; a task key; `a` or `b` |
| `revision` | full commit id of the build |
| `outcome` | `correct`, `incorrect`, `abandoned` or `not_run` |
| `assistance` | highest level given, `A0` to `A3`; `null` if not run |
| `claimedComplete` | whether the participant said they had finished |
| `interruptions`, `recoveries` | counts; a recovery is reaching the same run or draft again |
| `filesGenerated`, `filesMatched` | counts; a match is checked against the reviewed fields |
| `confidence` | 1 to 5, asked after the answer; `null` if not given |
| `criticalErrors` | list from the table above, usually empty |
| `reason` | required for `not_run`; no names or company details |

## Measures

| Measure | Numerator | Denominator |
|---|---|---|
| Correct, unassisted | correct attempts at A0 or A1 | all started attempts, including abandoned and assisted ones |
| False completion | claimed complete but not correct | all claimed complete |
| Recovery | recoveries | interruptions |
| Matched files | matching files | generated files |
| Confidently wrong | incorrect with confidence 4 or 5 | attempts with a confidence rating |

- Report both numbers, by task, round and role. A zero denominator is **unavailable**, not zero.
- One critical error stops that task. Repair it and retest before more people try it. The stop stays in the totals, and the decision owner decides when to lift it.
- The scorer makes no decision. The decision owner records revise, hold or proceed.

```bash
cd platform && python3 evaluation/decision_study_scoring.py /path/outside/the/repository/attempts.json
```

## Accessibility pass

This is separate from participant results and never added to them. Complete the same journey with a keyboard only, with a screen reader, at 320 CSS pixels, and with 200% zoom. For each, record the commit, browser, device, assistive technology and version, the steps completed, and every unresolved barrier. An automated check does not count as a screen-reader result.

## Publishing

- Consent and session notes stay in the private store, separate from each other.
- Publish aggregates only after the owner clears them. With few participants a count can identify someone, so clearing includes that check.
- Include skipped tasks and why, the denominators, and the decision.

## Approval

| Needed | From | Status |
|---|---|---|
| This protocol, by commit | Owner | not requested |
| PD01–PD24 register | Research owner | missing |
| Answer key for `bounded-cash` | Finance reviewer | missing |
| Consent text and private store | Owner (#1255 part 2, #1254) | open |
| Decision owner per task | Owner | not named |
