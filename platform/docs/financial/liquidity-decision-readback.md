# GF-M07 exact liquidity decision readback

Refs #120. Continue existing #771, preserving its five files, retained attempt
reader and #735 runner/generator/protocol/attempt bytes. Fixed conformance plan
committed before new execution, 8 December2026. No holdout regeneration, bootstrap,
forecast score or change to the final inconclusive result.

Use the unchanged accepted #691 funding_input fixture and funding_runoff_sensitivity,
plus the accepted liquidity-2026-12-03 clustered/leap_ladder outputs. Required exact
expectations in USD minor units:

- baseline10% runoff: no unmet obligation in2024-02-28 inclusive to2024-03-03
  exclusive;4fully covered days; free41/restricted40.
- adverse50%: first unmet nmd on2024-02-29,50required/40available/10gap;1fully
  covered day, failing day excluded. Severe100%:100/40/60 on the same date.
- Largest recorded FIRST-obligation gap across those3 named profiles is60 in
  severe. It is not a maximum over unprocessed future obligations. Later receipts
  and scheduled collateral do not retrospectively fund the failing payment.
- clustered: first b/source-b on2024-02-29,40required/20available/20gap; restricted40
  is not freely pooled. leap_ladder: no breach for supplied events, closing10/40.
- Explicit incomplete-source-coverage adapter fixtures wrap unchanged leap_ladder
  and clustered observations. The no-breach observation must not become an all-clear
  or zero overall gap. A known breach must remain visible even when coverage is
  incomplete. Coverage annotations are synthetic presentation context, not a new
  model field or a production coverage attestation.

Scenario effective2024-02-28, scheduled stress withdrawal2024-02-29 and first-unmet
settlement date are separately labeled. Show profile owner/source and original
contractual stress coefficients: outflows1.5 are pre-posted by #691 before runoff;
normalized kernel outflow1 does not erase that original assumption.

Cash survival, cash-only contractual coverage, LCR and NSFR remain separate.
Regulatory ratios stay null/unavailable with approved_jurisdiction_rule_pack_required.
No positive institution-wide survival statement without an authorized complete
source-coverage attestation. All complete labels here mean complete for the defined
synthetic fixture population only, not an institutional balance sheet.

Required checks: exact first obligation, date/account/source, gap and covered-day
semantics; one named comparison set and most material recorded gap; no-breach and
incomplete coverage; malformed/substituted archive and selection refusal; legacy
study outcome remains inconclusive and decoder files unchanged. Test full decision
journey at1440/1024/390, keyboard/reopen/history, original values after rapid switch,
actual evidence download identity, missing/changed artifact recovery.

Keep financial kernels, shared contracts/API/DB/CI/activation and the #771 attempt
decoder outside this implementation claim. Current owner dispatch lacks GF-M07;
S01 current-authorized source/coverage/configuration/run/attempt/receipt integration
and reviewed effective jurisdiction rules remain gates. Use public reference
artifacts explicitly; no fallback from a failed private run into these fixtures.

## Delivered reader and observations

Route `/evaluation/liquidity-stress`, linked from Evaluation. It reads a pinned
public archive with7records: #691 baseline/adverse/severe, accepted clustered and
leap-ladder no-breach observations, plus two explicit incomplete-coverage wrappers.
`liquidity_decision_reference.py` invokes only the unchanged exact cash/runoff
kernels. It does not import the #735 runner/generator or execute a holdout.
`liquidity-decision-inputs-v1.json` freezes the exact accepted #691 funding_input;
source hashes bind the original test fixture and both kernels. Extracted clustered
and leap-ladder outputs equal the unchanged accepted observations in full.

The default severe profile has first obligation nmd/source nmd-snapshot due
2024-02-29:100required,40available,60unmet USD minor units. The scenario is effective
2024-02-28; the scheduled withdrawal date is2024-02-29. Those dates are not a model
execution timestamp. The contractual bill40×1.5=60 is posted before runoff, leaving
40from opening100. The free/restricted pools stay separate; restricted40 does not
fund the free-account failure. The producer stops before paying nmd, and retains
later receipts/collateral/obligations. The failed day is excluded from1fully covered
calendar day, even though its partially processed row remains visible.

Adverse50% runoff has50required/40available/10gap on the same date. Baseline10%
retains no breach within the four supplied days and closes free41/restricted40:
100−60−10+25+16−30=41. Across exactly those3 named comparable profiles,60 is the
largest recorded FIRST-obligation gap. This is not a statement about an institutional
book or the worst exposure after the simulation stopped. The full-horizon maximum
remains unavailable after truncation; no future obligations are summed as if paid.
Standalone no-breach means the accepted leap-ladder supplied events only, from
2024-02-28 inclusive to2024-03-03 exclusive, not indefinite survival or validation
of all institutional sources. Cash-only contractual coverage is separately labeled
and may be not applicable on dates without scheduled free outflows.

Incomplete-coverage wrappers leave those accepted numerical observations unchanged.
They are negative adapter fixtures with an explicit missing-obligation feed, not
new model input fields or assertions that a real institution has such a missing
source. The primary decision and most-material overall gap remain unavailable.
A known first breach is still shown; a no-breach observation does not turn missing
source coverage into zero risk. A production coverage attestation and current
source permissions must be supplied through an approved owner interface.

LCR and NSFR remain separately unavailable under the existing rule-pack reason.
The static #771 compact readback remains development passed / final inconclusive,
600firms each. No forecast metrics or outcomes are recomputed/reclassified by the
new page. The unchanged decoder is run independently and its exact JSON output
compares byte-for-byte with the retained readback. All five #771 files are unchanged,
as are #735's protocol/runner/generator/attempts and the financial kernels.

## Reproduction and checks

```sh
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
  python platform/evaluation/liquidity_decision_reference.py --output /tmp/liquidity-decision-replay.json
cmp /tmp/liquidity-decision-replay.json platform/apps/web/public/evidence/liquidity/decision-v1.json
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
  python -m unittest discover -s platform/evaluation/tests -p test_liquidity_decision_reference.py -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest test_liquidity_stress test_funding_runoff -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest discover -s platform/evaluation/tests -p test_liquidity_reference.py -v
pnpm --dir platform/apps/api exec tsx --test ../../ci/tests/gfm07-liquidity-evidence.test.mts ../../ci/tests/registered-studies.test.mts
pnpm --dir platform/apps/api exec tsx ../../ci/gfm07-liquidity-evidence.mts > /tmp/retained-readback.json
cmp /tmp/retained-readback.json platform/evaluation/results/gfm07-liquidity-readback/archived-attempts.json
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web build
# Serve built web app at127.0.0.1:45694 with GEFI_MODE=demo, then from apps/web:
WEB_TEST_URL=http://127.0.0.1:45694 WEB_TEST_EVIDENCE=/tmp/liquidity-decision-browser \
CHROMIUM_EXECUTABLE_PATH=/path/to/chrome node scripts/liquidity-decision-browser-check.mjs
```

321web methods pass (6new);5new Python fixture methods +13existing kernel/runoff
methods +2existing reference methods pass;19unchanged retained-reader/discovery
TypeScript tests pass. Zero final failures/skips. Web types, strict existing-reader
bundler-mode typecheck, lint and standard Next production build pass. Lint has one
existing unrelated unused-variable warning. The initial retained-reader invocation
was blocked before testing by sandbox tsx IPC; rerunning the documented command
with that local permission passed. Initial optional Python-reference import and
wrong NodeNext typecheck command failures are retained; correct discover/bundler
commands pass without modifying tests or shared source.

Actual local Chrome against production Next at1440/1024/390: first-obligation and
scenario dates, gap/pool/survival semantics, no breach, incomplete coverage including
known breach, keyboard form/disclosure and actual mobile table scrolling, malformed
selection, Back/Forward/reset,503/altered-byte withholding and recovery, Evaluation
navigation and exact downloaded archive SHA all pass; no page errors/overflow.
Native select-popup and screen-reader acceptance remain unexecuted. This is a
public component fixture, not an authenticated tenant/runtime or source-coverage
acceptance run. The served implementation is pinned in verification.json; later
head adds documentation/evidence only.

## Criteria and handoffs

This slice completes exact-fixture decision presentation and its failure/recovery
checks. It does not close #120. Remaining original acceptance: S01 approved model
activation/current data/source-completeness/configuration/environment/attempt/output
receipt integration, durable authorized attempts/retry/failure and genuine project
readback; reviewed effective jurisdiction packs for LCR and NSFR; permitted empirical
institutional data and the issue's broader validation; hosted required CI and deployed
tenant/assistive acceptance. A largest full unprocessed-horizon gap is not available
from the accepted stop-before-unfunded model and must not be manufactured by the UI.
S02 retains shared admission/CI and #771 attempt decoding. The retained final study
continues to be inconclusive. No API/DB/shared schema/producer/forecast-scoring/CI
implementation or complete-workload proof interface changes are part of this slice.
