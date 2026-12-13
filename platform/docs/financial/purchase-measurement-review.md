# Retained purchase-allocation revision review — Refs #141

This continues existing PR #772 at `a3f0175c0eae990255c64ad9a9f4d0a0a1f00456` in
`codex/s08/141-measurement-review`, based on main `8ff9ab76ee1520882232de18c9179b89ba06f41b`.
The accepted Session15 measurement-period projection, protocol, numerical reader, producer and original
allocation/step-up/journal receipts are unchanged. The owned route merge preserves both main's IPO reader
and the existing purchase-review query fields.

## Reviewer behavior

From `/models/purchase-price-allocation`, open **Review recorded purchase price allocation**, then
**Measurement-period adjustments**. The existing comparison now labels both source versions alongside
their amounts, their release dates, and the shared **effective valuation date, 2026-01-01**. The source
schedule is `synthetic-technology-allocation-schedule`, revisions `r1` and `r2`, released 2026-02-12 and
2026-04-30. The identifiers and dates are synthetic fixture inputs, not specialist reports or approvals.

The added explanation identifies the nature of the three supplied acquisition-date input revisions:
contingent-consideration fair value, technology fair value and the supplied deferred-tax liability.
Accounting classification, valuation support and tax treatment remain subject to review. Revised does not
mean final, approved or posted; the revised bargain amount explicitly requires accounting review.

| Retained bridge, USD minor units | Provisional r1 | Revised r2 | Change |
| --- | ---: | ---: | ---: |
| Contingent consideration |20 |30 |10 |
| Measurement total |170 |180 |10 |
| Technology fair value |100 |250 |150 |
| Supplied deferred-tax liability |10 |30 |20 |
| Net identifiable assets |70 |200 |130 |
| Signed residual |100 |−20 |−120 |
| Goodwill |100 |0 |−100 |
| Bargain amount requiring review |0 |20 |20 |
| Allocation reconciliation residual |0 |0 |0 |

These hand references were already committed in #772's protocol before its replay. R1 consideration is
100 cash +50 stock +20 contingent =170; net assets are100 technology −20 debt −10 supplied deferred tax =70.
R2 consideration is180; net assets are250 −20 −30 =200. The signed residual moves by10 −130 =−120.
The reader compares both actual retained receipts to those independent values without executing a producer.

The source panel retains each allocation/report revision, valuation/release date and input/output/source
digests. Keyboard source switching, reload, opening the original admitted allocation and returning through
browser history preserve the selected source. An unknown source-selection ID has an explicit unavailable
state and recovery through the two named retained sources. Missing/incomplete second-revision evidence is
refused by the existing reader; it never substitutes a baseline receipt. That missing-evidence branch is
covered through focused readback tests, without removing or manufacturing a production artifact.

## Executed verification

Application/browser source: `8d4814b246609886c000b1102b91670fc78ce4da`.

From `platform/apps/web`, Node24.22.3 / Next15.5.29:

```sh
node --import ./scripts/ts-extension-hook.mjs --test src/lib/m8/purchase-review.test.mjs src/lib/m8/purchase-measurement.test.mjs
node --import ./scripts/ts-extension-hook.mjs scripts/check-purchase-measurement-readback.mjs
npm test
npm run typecheck
npm run lint
npm run build
```

Results: **10/10** focused tests; **25/25** complete expected/observed retained-readback checks; **472/472**
normal web tests. Typecheck and production build pass. Lint has zero errors and one existing unrelated
unused-variable warning. Initial frozen offline install lacked a cached Playwright tarball, leaving packages
unlinked for an initial focused invocation; frozen online installation succeeded before all final checks.

From the repository root, Python3.12.16:

```sh
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -B -m unittest test_purchase_allocation test_purchase_allocation_stepup test_purchase_journals -q
```

The **16/16** unchanged producer methods passed. No registered experiment, statistical holdout, threshold
or archived outcome was rescored. The separate registered GF-M28 numerical result remains passed; the
worked receipt's `not_run` field is not a replacement for that registered result.

Supported in-app browser against a production Next server passed at **1440/1024/390**: all nine displayed
rows and signs, both source-version/date labels, adjustment descriptions, keyboard source-heading focus,
reload, retained-original reopening, same-source return, unknown-revision refusal/recovery and Back/Forward.
No page overflow or captured errors. The table and source controls remain keyboard accessible at390px.
The retained Playwright harness was updated for the labels and to wait on the allocation-ID field rather
than accidentally matching the revised record's `Revises` field; it was not executed through a separate
browser automation mechanism in this session. Current browser evidence comes from the supported in-app tool.

Full expected/observed outputs, logs, browser observations, screenshots and SHA-256 manifest:
`evidence/purchase-measurement-review-2026-12-09/`.

## Packaging and remaining gates

The existing #772 component imports three frozen public receipt JSONs outside the app directory.
`Dockerfile.web` now copies only those exact files. A static scan verified that every relative web source
JSON import exists and is covered by an image COPY source. Local Docker is unavailable; full image execution
must be established by hosted CI. No workflow or container permissions were changed.

| Preserved receipt | SHA-256 |
| --- | --- |
| allocation |780e9af1c659ee77c94f5243a76b9af6d956e92c1495bcc1cdeffa70e9643ed6 |
| step-up |913838460e35eaff21cd6ecbc784286d31198b253f7975f40cff63294abdc34f |
| journals |fde0a6559c06847e709dc123f2929f006cb4273d888ec3b2b947fc6287874a29 |
| two-version projection |018b0bbd96b30366c196f7315d8d1d7b477267bb809464a57e0115b75c8844cc |

Owner coordination is on #772 comments7536003986/7536062845 and #57 comments7536014777/7536071925.
No producer, comparison/reconciliation method, source projection, protocol, approved policy, registry,
authorization or journal posting change is included. #141 stays open for approved declaration/activation,
project-authorized execution with durable source-revision/receipt identity, shared per-attempt evidence,
actual accounting/valuation/tax review and integrated/deployed acceptance. This is public synthetic numerical
readback and browser acceptance, not independent fair-value certification or empirical financial performance.
