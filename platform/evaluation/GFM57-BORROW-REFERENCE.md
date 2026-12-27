# GF-M57 borrow, funding and delisting reference readback — Refs #169

S15-T09. Base `origin/main` `7ea8ec5531817c3022e870ff180d952d09533ff6`.

This is **synthetic numerical conformance only** for the unchanged
`stat-arb-causal-1.0.0` producer. It makes no borrow-market, short-availability,
financing, cointegration, crowding or market-utility claim. It does not rescore,
and it changes no producer, declaration, retained receipt, #834 attempt or
#1044 study byte. The full GF-M57 experiment stays `not_run` and `not_admitted`.

## Gap this closes

The frozen owner reference `stat-arb-causal-2026-12-09` (#1044) covers causal
formation under delisting, overlap, relisting and `proof_required`. However, all
seven of its cases have every `borrowAvailable` flag true and `fundingPerBar` 0,
and its docstring makes no borrow claim. The only checks of the borrow and
funding ledger were the producer's own unit tests and the #834 study's internal
auditor. This readback recomputes that ledger independently at the public
`stat_arb_causal` entry point.

## What was frozen first

`fixtures/gfm57-borrow-funding-cases-v1.json` was committed alone in
`4d2c379e5e4aa060b25d134b6b5bbd2377612631`. That was before the checker existed
and before any edited case was observed. Each case is a declared edit of the
retained base input `stat-arb-causal-2026-12-07/causal-replay.json#inputs/0`
(sha256 `edd3233e…`). The retained output of that input positions only at fill
123 {a1 short, a2 long} and fill 169 {a0 short, a1 long}. All edits sit on those
two fills, and every expectation follows by hand from the producer's declared
rules.

| Case | Edit | Expected and observed |
|---|---|---|
| baseline | none | ledger identities hold |
| fill-bar refusal | a1 borrow false at 123 | row 123 has `short_borrow_unavailable` and `unavailableBorrowIds` ["a1"]. The whole basket (long a2 too) is flat with zero cost. Row 124 rebalances from an empty book. Other decisions and the formation are unchanged |
| decision-bar only | a1 borrow false at 122 | no refusal. Output is identical to the baseline apart from the configuration digest |
| long name | a2 borrow false at 123 | no refusal. Output is identical to the baseline apart from the configuration digest |
| nonzero funding | fundingPerBar 0.0001, borrowPerBar 0.0003 | each positioned row has borrow 0.00015 (= 0.0003 × short gross 0.5) and funding 0.00005 (= 0.0001 × long gross 0.5). Flat rows cost zero. The formation is unchanged |
| delisting settles once | a0 delisted from bar 170 at -0.25; borrow false at decision bar 168 and from 170 on | fill 169 is not refused. a0 settles once with a contribution of +0.125 and is never held again. Row 170 rebalances survivors only |
| proof_required | requestedAssurance | `blocked` / `UNSUPPORTED_CAPABILITY`, with no folds or ledger |

The checker also recomputes every row of every computed case in exact rationals.
It works from the declared decimal inputs and the producer's own weights:

- gross P&L from prices or the delisting return;
- closing exposures;
- rebalance, terminal and total turnover;
- transaction, borrow and funding cost;
- gross and net exposure;
- the causal decision and return bars.

Tolerances are 1e-12 absolute for the ledger and 1e-15 for
net = gross − transaction − borrow − funding. Summary totals must equal the row
sums.

## Result

`evaluation/results/gfm57-borrow-reference/report.json` has status `passed`:
7/7 cases, 4,717 checks, 0 failed. It records the command and the sha256 of the
producer sources, the checker, the fixture and the base input. The collected
test `evaluation/tests/test_gfm57_borrow_reference.py` does these things:

- it re-executes the readback and holds it to the retained report and the
  current source digests;
- it checks the fixture commit ordering;
- it shows that a producer ignoring fill-bar borrow, a misstated funding cost or
  a second settlement is detected;
- it refuses a changed base input.

Reproduce:

```
cd platform && PYTHONPATH=services/quant-engine:evaluation python3 evaluation/gfm57_borrow_reference.py
cd platform && python3 ci/run.py python   # collects evaluation/tests
```

## Not done here, and who decides

- **Financial-tier admission.** This needs registration in
  `evaluation/owner_references.py` and a plan in
  `ci/financial-owner-reference-plans.json`. Both are shared registries, so this
  is handed off to S02 (CI) and S09 (registry). The bounded patch is: add a
  `gfm57-borrow-funding-cases-v1` entry that runs `run_gfm57_borrow_reference()`
  and requires `status == "passed"`, `experimentStatus == "not_run"` and the
  retained source digests. This slice is not counted as a financial-tier pass.
- **Permitted point-in-time prices, delistings and borrow histories:** repository
  owner with counsel (#85, DEC-04 #1257).
- **Registered GF-M57 experiment, admitted attempt and per-window inference
  preregistration:** S08/S09 under DEC-05 #1258.
- **Registry version and authorized runs:** S04/S06, with run origin owned by S07.
- **Catalogue status:** S09.
- **UI availability:** S11/S12/S13.
- **Scheduled statistical lane:** S02.
- **Cointegration and crowding models:** none exist, and none is introduced
  here.
