# Synthetic rehearsal: six support cases

> **This is a SYNTHETIC desk rehearsal by an AI session, not an exercise with people.** Nobody was notified and no channel was used. The names are roles, the times are invented, and the two results come from the fictional Northwind example. It does not show how fast GeFi answers.

- **Case book:** [`2026-12-28-support-cases.json`](2026-12-28-support-cases.json)
- **Command:** `python3 scripts/support_case.py rehearse docs/operations/exercises/2026-12-28-support-cases.json`

| Case | What was rehearsed | Result |
|---|---|---|
| 1 | The analyst disputes a GF-M32 value. They expect USD 14.85 million after the round, and the record says 10.098 million | `usage_clarification`. The analyst left out the 20% and 15% dilution of the later rounds: 14.85 × 0.80 × 0.85 = 10.098. The original is unchanged. Confirmed |
| 2 | An input of a GF-M38 result is withdrawn while the first person is away | The backup takes it. The original stays, and a replacement is linked after a second person approved it. The analyst was never told, and the case says so |
| 3 | The reporter's membership ends before the first answer | The message is refused. The case stays open |
| 4 | A privacy request | Goes to the privacy route with the case number only |
| 5 | A security report | Goes to the security route. The support person is refused |
| 6 | An outage while nobody is available | No owner, and the case says so |

## Times in the case book

Minutes. A dash means that the step did not happen or the time is unknown.

| Case | Detection to report | Report to acknowledgement | Report to recovery | Report to confirmation |
|---|---|---|---|---|
| 1 | 20 | 30 | – | 90 |
| 2 | 5 | – | 55 | – |
| 6 | 30 | – | – | – |

## What was refused

| Attempt | Answer |
|---|---|
| Another organisation gives the number of case 1, or a number that does not exist | The same `not_available` for both |
| A first answer without an approved text | `not_approved` |
| Closing case 1 before a finding | `no_finding` |
| A correction approved by the person who made it | `needs_a_second_person` |
| A report by the former member | `not_available` |

The same report twice, and a second person with the same question, joined case 1. Its first answer failed, then had an unknown delivery, and counted only at the third try. The escalation in case 2 was lost during an outage and counted only when repeated.

## Gaps

| Gap | Where |
|---|---|
| No channel, no named people and no privacy contact | #1282, #1253 |
| A former member cannot be told that their case goes on. Decide who at the partner is told instead | #2334, owner |
| Finding every decision that used a wrong figure is not built | #1556 |
