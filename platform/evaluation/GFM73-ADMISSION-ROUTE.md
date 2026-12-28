# GF-M73 admission route: decision packet

Refs #185. **Status: route (a) chosen by the owner on 24 December 2026** (`services/quant-engine/OWNER-DECISIONS-2026-12-24.md`). The text below is the packet as written before that. This packet sets out the
two admission routes that are still open for the GF-M73 RL execution agent. It
states what each route needs as of `origin/main` `7ea8ec55`. It approves
nothing, registers nothing and changes no producer, protocol, retained result,
shared registry or CI file. The empirical GF-M73 experiment stays `not_run`.
No result here is market execution evidence, and no order is routed.

## Decision owner

The route is chosen by the repository owner/founder, through the #185 owner and
the #1258 evidence and gate policy. #1258 currently records defaults only, not
decisions, and its owner response is due 29 Dec 2026. The #185 issue does not
permit a default for this choice, so none is applied here. Session 04 asked
for this decision on #185 on 2026-12-10, and no answer has been recorded since.

Once a route is chosen, the implementation goes to these owners:

- S08: shared admission and criteria.
- S09: registry, declarations and catalogue register.
- S06: the GF-M admission-bundle move in PR #1321 (#1262 PR 1, merged on
  15 December 2026 as `85ca8c6a`), which any registration edit follows.
- S02: `ci/run.py`, if a new tier is needed.
- S07: dataset snapshots and rights (#1257).

## What already exists (unchanged by this packet)

Pinned producers, all at version 1.0.0, live in
`services/quant-engine/gefi_quant/`:

- `execution_sim` (#374)
- `execution_policy` (#385)
- `execution_stress` (#413)
- `paper_book_execution` (#753)
- `execution_completion_policy` (#755)

These studies and records are retained. None of them is rewritten:

- **GF-M73-SYN1** (#720). Registered before scoring, and FAILED on all five
  seeds, `final-seed-7301` to `final-seed-7305`. Its feasible-completion and
  cost-versus-TWAP/VWAP criteria failed. The executed-constraint-violation,
  leakage and ledger criteria passed. See `GFM73-SYNTHETIC-EXECUTION.md`. The
  read-only verifier `evaluation/tests/test_execution_holdout_retained.py`
  keeps these five failed attempts and no retraining.
- **Paper-transfer comparison** (#810), in `GFM73-PAPER-TRANSFER.md`.
- **Read-only web reader** (#928), in `GFM73-EXECUTION-READER.md` and
  `GFM73-COMPARISON-PARITY.md`.
- **Three frozen 2026-12-04 reference studies** (`execution-sim`,
  `execution-policy`, `execution-stress`). #1032 admitted these to
  `ci/financial-owner-reference-plans.json` under `model-rl-execution-agent`,
  checked by `evaluation/gfm73_execution_references.py`. Coverage reads
  `reference_studies_only`.

## Route (a): no-fit GF-M73 experiment over the frozen references

This follows the precedent of the Session 04 experiments GF-M61 to GF-M66
(#174). In that pattern, a protocol in `evaluation/gfm_protocols/` scores
frozen, admitted reference studies, and nothing is fitted.

Prerequisites at `7ea8ec55`:

1. **#1032 merged: met.** The three reference plans are admitted.
2. **New protocol `evaluation/gfm_protocols/GF-M73.json`: not started.** It
   needs `declaredBeforeExecution: true`, empty `dataSplit.train` and
   `dataSplit.validation`, criteria, and a population bound to the reference
   studies' input digest.
3. **One-line registration in `REGISTERED_EXPERIMENTS`
   (`ci/gfm-experiment-admission.mts`): not started, shared file.**
   `loadProtocols` requires the protocol folder to equal that list exactly. So
   the protocol and the registration have to land together. This is an S08/S09
   edit, sequenced after S06's #1321, which moved this admission bundle into
   `@gefi/schemas` (merged on 15 December 2026, `85ca8c6a`; the registration list
   is still in `ci/gfm-experiment-admission.mts` L27 on `49803a89`). This session must not edit it.
4. **A declared measurement and runner entry for GF-M73: not started.** It
   follows the GF-M61 to GF-M66 pattern and is owned by S08.

What route (a) would show, and what it would not:

- It would admit deterministic, exact checks of the simulator, policy-replay
  and stress references. It is not evidence that a learned policy beats TWAP
  or VWAP.
- `execution-policy-1.0.0`'s frozen study replays a fixed-seed fit inside the
  reference. The owner has to confirm that this counts as "no-fit" under the
  protocol's empty train/validation rule, or limit the population to the sim
  and stress references.
- GF-M73-SYN1 stays a separate, failed, retained study. Route (a) neither
  supersedes it nor averages it away.

## Route (b): preregistered trained-policy research study

This route admits a study through `ci/gfm-research-study.mts` (#87). That path
accepts train/validation/test splits and retained development/final attempts,
and it admits a failed or inconclusive outcome with that status.

Prerequisites at `7ea8ec55`:

1. **Financial-tier wiring: missing.** `ci/run.py` lists `gfm-research-study`
   only among `FINANCIAL_HELPER_SUITES`, so only its own tests run. No financial
   stage admits a research study. That needs S08 for the admission policy and
   S02 for `ci/run.py`.
2. **Population as a versioned dataset snapshot with a rights policy:
   missing.** GF-M73-SYN1 never handed one off. A synthetic population still
   needs a snapshot, rights and an origin record, which are S07's (#1257).
3. **A fresh preregistered protocol for the successor objective: not
   started.** `execution-completion-policy-1.0.0` changed the objective after
   SYN1, so the five SYN1 attempts measure the earlier objective. A new
   protocol has to be committed and read back before any final attempt, under
   the #1258 policy.
4. **Permitted, independently timed market/fill data with reviewed costs:
   missing.** Only this data could turn a research result into an empirical
   execution claim. It is S07's and the owner's.

What route (b) would show, and what it would not:

- It would be the path where a learned policy's held-out performance can be
  measured and admitted, failure included.
- GF-M73-SYN1 could be admitted as a retained failed study, through the
  `retained-<attemptId>` roles, only if its population snapshot and rights are
  supplied. Its five failures would be carried over unchanged.
- Any new successor attempt is a separate attempt. It cannot replace them.

## Limits evidence that applies to either route

`services/quant-engine/tests/test_execution_completion_limits.py` adds
parameterised checks for the unchanged `execution-completion-policy-1.0.0`.
It covers five inline synthetic configurations: a base case, a sell-side price
and liquidity shock, missing-liquidity buckets, all-zero liquidity, and thin
infeasible capacity.

The checks run on every validation and test trajectory, for the learned
policy and for the TWAP, forecast-VWAP and arrival-front-loaded baselines. The
test replays each proposed schedule with exact integers and checks that:

- each bucket fill is between 0 and `floor(cap × bucket volume)`;
- missing liquidity fills nothing;
- exactly `horizonBuckets` slices are executed, with `after_horizon` equal to 0;
- filled plus unfilled equals the order quantity, with a zero residual;
- each clipped proposal is counted in the producer's violation counters,
  matching the independent replay;
- the output stays `routing: not_supported_simulation_only` and
  `experimentStatus: not_run`.

All of these checks passed at `7ea8ec55`. No producer defect was found. The
test does not touch costs, rewards or any retained attempt.

## Handoffs (owner, not this session)

- **Showing SYN1's failure beside the model.** The shared reader
  `ci/registered-studies.mts` does not read the `final-seed-NNNN.json` attempt
  layout. `ci/tests/registered-studies.test.mts` therefore pins
  `gfm73-synthetic-execution-v1/summary.json` as `results_unread`, not as
  failed. This belongs to S13/S09. The retained files must not be moved or
  renamed to fit the reader.
- **Declarations.** `execution-sim-1.0.0`, `execution-policy-1.0.0` and
  `execution-stress-1.0.0` have no file in
  `services/quant-engine/declarations/`. Only `paper-book-execution-1.0.0` and
  `execution-completion-policy-1.0.0` do. Whether to add them is S09's call.
- **Elsewhere:** authorized runs and receipts (S06, #82), shared result-envelope
  admission (#73), scheduled-tier statistics (S02, #67), and a UI model page
  beyond `planned` (S12/S13).

No parallel registry, admission path or evidence reader is created for GF-M73.
