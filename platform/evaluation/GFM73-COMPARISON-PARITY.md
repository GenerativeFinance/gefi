# GF-M73 retained paper-comparison parity

Refs #185. Continue existing owned #928, not a duplicate PR. Inspected head
`304448f2f59344b4c04de43edc41f3c3954b1254`, then refreshed its isolated branch
with main `30a57b04b3b7045d7fe30e714bc4148eb21fdf20` in local integration
`18bf17c9498d0aa113262db60c843501be7db422`. #755 head87958dd7 and #810
head28b46b39 are contained on main. Claims: #57 comment7533184838 and
#185 comment7533186753. No foreign branch was modified.

## Existing check and selected comparison

The production reader already requires the exact canonical digests of the
complete #810 report and protocol, #755 export and reader-clock reference.
Changed configuration cannot be relabeled as the accepted artifact. The reader
only presents the matching scenario/simulator TWAP record, not an arbitrary
cross-study comparison. No additional permissive configuration/admission path
was added. The new tests protect this existing check and independently verify
its financial assumptions; runtime validator/UI code remains unchanged.

Selected: #810 `shallow-rally`, displayed-book `paper-book-execution-1.0.0`,
learned versus arrival-front-loaded versus TWAP. Every policy shares:

- Buy10 shares, arrival100 USD minor units per share, currency USD/minorDigits2.
- Two250ms buckets,500ms planned horizon, participation cap0.5. The250ms clock
  is documented in protocol prose; absolute timestamps remain absent.
- Midpoints100/115, volumes30/24, half-spreads1/1 minor units, displayed depths2/10,
  zero bucket delay,4bps fee. This is the same spread/fee/latency model within
  this simulator. The separate linear-impact simulator is intentionally different.
- Terminal mark115 for every residual share;5000bps residual penalty on arrival
  notional; all incomplete orders remain included. Every cost-in-bps denominator
  is the original10×100=1000minor-unit parent notional, not filled notional.

| Policy | Fixed child proposals | Executed / unfilled shares | Execution shortfall, minor units | Residual mark, minor units | Penalty, minor units | Penalized bps |
|---|---|---|---|---|---|---|
| Learned |10,5|7 /3|102891/1250|45|150|346641/125 =2773.128|
| Arrival |10,0|2 /8|2601/1250|120|400|652601/125 =5220.808|
| TWAP |5,5|7 /3|102891/1250|45|150|346641/125 =2773.128|

These are synthetic exact-rational cost identities, not economic performance
or a new ranking study. The first displayed depth permits two fills for every
policy; the second fills five for learned/TWAP and zero for arrival. Unfilled
shares, their terminal mark and penalties reconcile under the common policy.

## Independent reference and actual checks

Reference/script commit `348f2d75b96753ae088d8dea991a5adeb02b3fd3` preceded
audit execution. `execution_comparison_parity.py --reference` reads no model
result. It uses authored protocol inputs and fixed decisions as inputs to
independent Fraction formulas: fill=min(request,remaining,volume/2,depth),
buy price=mid+half-spread, fee=fill×price×4/10000, terminal residual move,
residual penalty and full-parent normalization. It imports no producer,
trainer, simulator or scoring module. Model-produced costs never enter its
expected formulas. Frozen expectations: `fixtures/gfm73-comparison-parity-v1.json`.

Actual audit: **47/47 complete expected/observed checks**, all passed. It checks
all three retained policies, full horizons, quantity conservation, every bucket
fill/fee and all shortfall/opportunity/penalty/bps bridges. The existing normal
Python collector reports1/1 new audit method and5/5 existing paper readback
methods. Existing #810 verifier still reports36rows, zero reconciliation
mismatches, zero executed constraint violations, six all-missing-liquidity rows.

New web regressions: **18/18**, including16 incomparable controls. With the
17 original reader regressions: **35/35 focused tests**. Normal `npm test`:
**485/485**, zero failures/skips. ESLint: zero errors, one existing unrelated
unused `dashes` warning in `state-contrast-browser-check.mjs`.

Rejected controls cover initial quantity, bucket count/duration, spread,
fee/delay, removed residual penalty, changed terminal mark, filled-notional
normalization, complete-only population, removed incomplete records, another
simulator's TWAP, per-row overrides and missing configuration. The #755 test
also fills7/10 over two buckets; its different population/impact assumptions
cannot replace this report simply because quantity/horizon happen to match.
All rejections preserve the supplied input and accepted source objects.

From `platform/apps/web`, Node24.22.3 / pnpm10.33.3:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/execution-comparison-parity.test.mjs src/lib/m8/execution-receipt.test.mjs
npm test
npm run lint
```

From `platform/`, CPython3.12.16:

```sh
python evaluation/execution_comparison_parity.py
PYTHONPATH=ci:evaluation python -m unittest discover -s evaluation/tests -p test_execution_comparison_parity.py
PYTHONPATH=evaluation python -m unittest discover -s evaluation/tests -p test_execution_paper_transfer.py
python evaluation/execution_paper_transfer.py --verify evaluation/results/gfm73-paper-transfer-v1.json
```

Complete new readbacks and provenance are retained separately under
`results/gfm73-comparison-parity/`. All previous #928 browser/readback outputs
stay intact. No new browser/build acceptance is claimed by this test-only
addition; prior browser evidence describes its recorded application revision.
Dependency setup required a normal frozen install after the local offline
cache lacked @next/env; lockfiles and build-script policy were not changed.

## Scope and remaining gates

The existing guard satisfies the bounded configuration-incomparability check.
No training, paper simulation, rescoring, completed attempt evidence, original
producer, source protocol, baseline or archived outcome was modified. The
canonical bytes of all prior artifacts remain pinned; different fill models
are not pooled as identical configuration. Existing declarations and shared
admission contracts were inspected, not replaced.

This proves parity of the retained synthetic example under its pinned global
protocol. The raw rows do not provide independently attested per-policy
configuration receipts or current project authorization. Empirical GF-M73
remains `not_run`; reader admission remains `not_admitted`. Reviewed execution
policy, permitted independently timed market/clock/fill data, the registered
empirical evaluation, current-authorized activation and durable manifest,
attempt and output receipts remain full-issue gates. Keep #185 open.
