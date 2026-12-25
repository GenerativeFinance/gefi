# Comparing the venture pilot with a recurring cash review

Status: **draft for owner approval** (Refs #1516). No session has been held and no result exists.

This plan decides nothing by itself. It fixes what is counted before the first session, so that the founder can choose the
next workflow from recorded results. Sessions follow the [workflow-test protocol](workflow-test-protocol.md), which sets the
task, the permitted inputs and the storage. The rules below restate, for approval, the draft in the
[20 December packet](../decision-packets/2026-12-20-institutional-pilot-review.md#draft-continuation-test-for-1516).

## Fixed before recruitment

| Item | Value |
| --- | --- |
| Workflows | `venture_round_pack` (GF-M32 and GF-M38) and `recurring_cash_review` |
| Compared with | each partner's usual method, on equivalent fictional inputs |
| Sessions | five, each with both workflows and both methods: 20 planned observations |
| Order | `python3 evaluation/pilot_continuation.py --assignment` prints it. Workflow order alternates, and the two workflows in a session start with opposite methods. Five sessions cannot balance exactly, so each order occurs three times or twice |
| Evidence a buyer needs | the buyer's own list, recorded privately before the session |

Three different people act in each session. The **operator** does the task. The **reviewer** did not do it and accepts or
rejects the exact result. The **budget holder** states whether and how the organisation could buy. Record each role, how often
the decision is made, and the usual method before the session starts.

The recurring cash review has no product screen yet. A session that cannot run it records that arm as `not_run` with the
reason.

## Severity

| Event | Class |
| --- | --- |
| The result misses a real funding gap | critical |
| The reviewer approves a wrong result | critical |
| Data leaves the permitted scope | critical |
| An explanation is materially wrong, and the decision is not affected | material error, counted |

## Proposed rules

| Suggestion | When |
| --- | --- |
| `stop`, for the affected workflow | a critical event with the pack, or a disclosure with either method |
| `narrow` | fewer than four of five sessions give a pair; or the median time has not improved; or a cost line is `unknown`; or a procurement blocker is open or was not asked about |
| `consider_limited_continuation` | none of the above |

A pair counts only when both methods gave a correct decision that someone reviewed. Four of five allows one lost pair. This is a
small formative sample: it can support a choice of scope, not a claim about effectiveness.

## Two offers

`workspace_allowance` and `capped_run_quote` are assessed separately. Each has five cost lines: onboarding, data rights,
compute, reviewer and support. A record says only whether a line is `observed`, `estimated` or `unknown`. Amounts and prices
stay in the private store.

Quoted, accepted, paid and repeated are four separate counts. Stated intent and quotes are never counted as revenue.

## Records and output

```bash
python3 evaluation/pilot_continuation.py RECORDS.json
```

Records stay in the private store that #1255 part 2 names. The command refuses participant records until the owner has approved
a named revision of this plan. It refuses a missing observation: record it as `not_run` with its reason. Its output is counts
with their denominators, without session ids, times, amounts or reasons, and `decision` is always null.

## Decision record

The founder records on #1516: the chosen workflow, the ones excluded and why, the plan revision, and the counts used. Real
company figures still need the "go" of #1287.

## Open owner decisions

- Approve this plan by its commit, including the severity classes and the four-pair floor.
- Name the private store (#1255 part 2) and the people in the three roles.
- Authorize partner sessions (#1251) and have counsel review the pilot template (#1254) before any offer is sent.
