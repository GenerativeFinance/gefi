# Cost limits, retention and emergency shutdown (GEFI-INT-01.04, #1608)

Contract: `gefi.intel-infra.limits.v1` (`limits.v1.json`), checked by `intel_limits.py` against the isolation
(#1605) and identities (#1606) contracts. Reference gate: `decide(state, limits)`. Expected decisions:
`shutdown-fixtures.v1.json` (34 cases). Nothing here sets a budget, alert, lifecycle rule or variable in any account.

## Budget: no ceiling is invented

- `monthly_ceiling_minor` is `null` and its status is `owner_decision_required`.
- The gate halts with `budget_unapproved` until the owner records a ceiling, and with `budget_approval_from_future`
  while the recorded approval is dated after the evaluation.
- That record has three parts:
  - a positive integer number of minor units, never a float or a decimal string;
  - `status: approved`;
  - an `approval` naming an `intelligence-*` role, a date and the GitHub issue or PR link where the decision is
    recorded.
- Warning and halt thresholds are whole percentages, compared in integer arithmetic (`spend * 100 >= ceiling * pct`).
- Cloudflare prices are not encoded. Spend arrives as measured minor units in the usage evidence; mapping usage to
  money is the owner's billing data.

## Usage caps (proposed, native units)

| Subject | Cap per UTC day, or current level for storage |
|---|---|
| `collector` / `indexer` / `reader` requests | 2,000 / 20,000 / 20,000 |
| `collector` / `indexer` / `reader` CPU ms | 600,000 / 3,600,000 / 1,800,000 |
| `metadata` (D1) | 5,000,000 rows read; 200,000 rows written; 1 GiB stored |
| `artifacts` (R2) | 20,000 class A and 200,000 class B operations; 5 GiB stored |
| `ingest` (Queue) | 20,000 messages |

- Every Worker needs a `requests` and `cpu_ms` cap, and every store needs its write and storage caps. A new Worker
  or store in the isolation spec fails `cap_missing` until it has them.
- A counter at its cap halts. The comparison is `>=`.

## Retention (proposed)

| Store | Kept at most | Mechanism | Data classes |
|---|---|---|---|
| `metadata` (D1) | 90 days | scheduled purge | CI metadata |
| `artifacts` (R2) | 30 days | R2 lifecycle rule | CI artifacts, public repository content |
| `ingest` (Queue) | 1 day (14 max) | queue message retention | CI metadata |
| logs | 7 days | platform log retention | CI metadata |

Customer, partner, personal, financial-record, secret and credential data classes are refused by name
(`data_class_forbidden`). Only the three CI classes are accepted.

## Run-or-halt gate

Every intelligence Worker evaluates the gate before it serves a request, consumes a batch or runs a scheduled
collection. It returns `run` only if all of the following hold:

- The limits policy itself is well formed (`limits_malformed` otherwise). A policy with no caps, a repeated or
  mistyped cap, an unknown key, a switch that does not default to `engaged`, a staleness limit outside 1 to 1,440
  minutes, a halt threshold above 100% or a ceiling without its approval record can't stop a Worker, so it halts.
- `INTEL_KILL_SWITCH` is exactly `released`. The configured default is `engaged`, and an absent value means engaged.
- Usage evidence exists: its keys are known, its `observed_at` is a strict UTC timestamp from the same UTC day, it
  is at most 60 minutes old, and it is not from the future.
- Every capped metric is present as a non-negative integer below its cap, and no uncapped metric is reported.
- The budget is approved, the spend is an integer number of minor units, and the spend is below the halt threshold.
  Reaching the warning threshold adds `budget_warning` but still runs.

Anything else halts, and every reason is reported. The 34 fixtures cover each rule, the edge on both sides of each
limit (cap −1 and cap; staleness 60 and 61 minutes; spend 4,999, 5,000, 9,999 and 10,000), malformed types (floats,
booleans, strings, decimal strings) and several reasons at once.
A Worker implementation (later work) must reproduce them exactly.

## Emergency shutdown runbook

| Step | Action | Identity (from #1606) | Reversal |
|---|---|---|---|
| 1 | Revoke Access sessions | `emergency` (Access: Apps and Policies Revoke) | none needed |
| 2 | Detach the reader route | `emergency` (Workers Routes Write) | the deployer re-attaches it from a reviewed #1607 plan |
| 3 | Pause queue delivery | `emergency` (Queues Write) | resume after the cause is fixed |
| 4 | Engage `INTEL_KILL_SWITCH` | `deployer` (Individual Workers Editor), just in time | a reviewed change releases it |
| 5 | Revoke the collector's GitHub credential | external: GitHub App owner | unsuspend the installation |

How the runbook is checked:
- The validator requires each action exactly once, numbered in order, starting with an action that closes human
  access.
- Each step's identity must actually hold the needed permission group in the identities contract
  (`runbook_permission`).
- Steps 1 to 3 need only the standing break-glass token. Step 4 needs a just-in-time deploy token, but by then the
  system is already unreachable and idle.

## Limits

- **The gate cannot see a cap that was removed.** It holds only the policy, not the isolation contract. `validate`
  reports the removal as `cap_missing`. At run time the counter for the removed cap halts the gate as
  `usage_unknown_metric`, unless the usage evidence stops reporting it too. A Worker must ship with a limits file
  that passed `validate` at the same revision.
- The caps, retention ages and staleness limit are **proposals**. `caps_status` and `retention_status` read
  `proposed`, and the owner confirms or changes them.
- **Usage evidence must come from somewhere.** Producing it (from Cloudflare analytics with the `auditor` token, or
  counters in D1) is later work. Until it exists the gate halts with `usage_missing`.
- **The gate exists twice.** `decide` is the reference and `workers/gate.ts` is what a Worker runs. Both are tested on the
  same fixtures (`WORKERS.md` names the one difference).
- **Fixed platform retention.** Log retention can be fixed by Cloudflare's plan rather than chosen. The 7-day row
  records the requirement, and the operator verifies the plan meets it.
- **Not tested live.** No budget notification, lifecycle rule or queue setting was created or tested against a
  live account.
