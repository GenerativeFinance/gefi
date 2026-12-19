# #1233 · Compute metering: technical decision packet

Prepared by temporary session S13 on 14 December 2026 against main `7ea8ec5531817c3022e870ff180d952d09533ff6`.
This packet records what exists and what is missing. It decides nothing. #1233 stays `state:blocked` until the
owner decisions in §3 are recorded through S01's decision register (#1255 covers the pilot commercial route). No
fixture, CI job, billing code or migration is added by this packet.

## 1. What exists at `7ea8ec55`

| Concern | Component | Where | Notes |
|---|---|---|---|
| Logical operation identity | Durable job, unique per `(projectId, idempotencyKey)`; a second submission with the same key and a different spec digest is rejected with `idempotency_conflict` | `platform/apps/api/src/durable-jobs.ts` L136-L165 | Candidate for "one logical operation". |
| Attempt identity | `attempt` counter, `currentAttemptId` and a run-attempt row whose `parentAttemptId` chains retries; `job_attempt_mismatch` refuses an attempt that does not extend the chain | `durable-jobs.ts` L177-L215 | Candidate for "what a retry reuses". |
| Allocation | One coordinator per organization reserves leases against a single provisioned `capacity` (`cpuSlots`, `memoryBytes`, `gpuCount`), fenced by `fence` and `leaseUntil` | `durable-jobs.ts` L18-L24, L66-L73, L196-L207 | This is capacity admission inside one tenant's worker pool. It is **not** an allocator across provider nodes. |
| Cancellation | `cancel` moves a leased job to `cancel_requested`, an unleased one to `canceled`; the worker must confirm `executionStopped` before the job ends | `durable-jobs.ts` L223, L236, L280-L292, L122-L131 | Defines stop, not what is billable after a cancel. |
| Measured cost and ceiling | Cumulative `costMicros` cannot decrease; a job over `spendingMicros` fails `resource_limit_exceeded` | `durable-jobs.ts` L41-L64 | Measured, never converted into a charge. |
| Ledger kind for usage | `billing_ledger.kind` accepts `usage` with `units` | `platform/packages/db/drizzle/0008_aromatic_hannibal_king.sql` L103; `apps/api/src/billing-reconcile.ts` L8 | Written only from accepted provider reads. |
| Usage summary | `usageUnits` per currency on the billing read | `apps/api/src/billing.ts` L244, L277 | Sums whatever `usage` rows exist. |
| Provider read for usage | **Absent.** The provider adapter reads invoices and refunds only | `platform/docs/billing-integrity.md` (section "Durable provider receipts", final paragraph) | Usage and payout rows appear only in ledger tests. |
| Late invoice / duplicate receipt handling (checkout) | Append-only ledger deduplicated by provider reference; late payment after cancellation, refund twice, process death covered in `postgres-billing*` | `billing-integrity.md`; `packages/db/tests/billing*.test.ts` | Covers subscription checkout, not compute usage. |

## 2. What is missing (marked explicitly)

| Required by #1233 | State at `7ea8ec55` |
|---|---|
| A coordinator that hands one logical operation to **two isolated provider nodes** | **ABSENT.** No multi-node or provider-node concept exists in `platform/apps/api` or `platform/services`. |
| A writer that turns a job's measured use into a `usage` ledger row | **ABSENT.** `durable-jobs.ts` and `job-worker-routes.ts` do not reference billing or the ledger. |
| A named owner of the compute usage ledger | **ABSENT / UNDECIDED.** G07 leaves the data-usage ledger operator open (`docs/design/g01-g10/g07-marketplace.md`, usage-ledger rows `G07-S10.*`). |
| A billable unit | **UNDECIDED.** Candidates in §3.2. |
| A cancellation-during-startup and late-invoice policy for compute | **UNDECIDED.** Checkout's policy does not transfer automatically. |
| Provider payout for compute | **ABSENT.** Payout rows exist only as accepted ledger facts in tests. |
| Signed pilot / commercial approval to model provider billing | **NOT RECORDED.** #1255 is open. |

## 3. Owner decisions (options, none applied)

Each item needs an actual owner answer recorded by S01. An issue author's suggestion is not an answer.

### 3.1 Where allocation and metering live

- **A. Extend the durable-job coordinator.** Allocation stays `durable-jobs.ts`; a new metering writer turns a
  terminal job's final measurements into one `usage` ledger row keyed by the job. Smallest change; still has no
  second provider node, so the "two isolated nodes" part of the fixture would be two workers under one coordinator.
- **B. New provider-node allocator.** A separate component allocates one job to external compute providers and
  receives their usage invoices. Matches the fixture as written; it is a new feature lane and is held by #1250's
  sequencing until the first paid workflow (#1255) needs it.
- **C. Defer.** Record that compute is not billed in the pilot; #1233 stays the requirement for a future builder.

### 3.2 Billable unit and retry identity

- **Durable job** (`projectId`, `idempotencyKey`): every attempt of one job is one bill. Retries, lost
  acknowledgements and repeated reservations collapse to the job.
- **Attempt** (`currentAttemptId`): each attempt bills separately; a retry after a lost acknowledgement must then
  reuse the attempt id, which the current chain rule (`parentAttemptId`) does not do.
- Either way the ledger row needs a deterministic provider reference derived from the chosen key so the existing
  `providerReference` deduplication applies.

### 3.3 Cancellation and late invoice

To decide, per currency, with no pricing policy implied:
1. Is any usage billable when `cancel_requested` is reached before the first lease renewal?
2. Is a provider paid for a reserved but never-started attempt?
3. Does a provider invoice that arrives after `canceled` reopen the bill, become a separate adjustment, or get
   rejected and held for review (as `billing-integrity.md` does for an unknown checkout read)?

### 3.4 One ledger or two

Whether compute usage and G07 data usage share one usage ledger and owner (#85, #100).

## 4. What becomes possible after the decisions

Only once §3.1–§3.3 are answered **and** the applicable pilot approval is recorded does S13-T18 apply: a two-node
synthetic fixture (no real provider, no spending) for lost acknowledgement, repeated allocation, cancel during
startup and a late invoice, asserting one policy-correct bill, isolation, resource release, minor-unit
reconciliation and a seeded double-charge negative control, started as an informational CI check. Under option A
the fixture would exercise the job coordinator plus the new metering writer; under B the new allocator.

## 5. Restart

```bash
git fetch origin main
git grep -n "billing\|ledger" origin/main -- platform/apps/api/src/durable-jobs.ts platform/apps/api/src/job-worker-routes.ts
git grep -n "usage" origin/main -- platform/apps/api/src/billing*.ts
```

If the first command finds a reference, re-read this packet's §2 before relying on it.
