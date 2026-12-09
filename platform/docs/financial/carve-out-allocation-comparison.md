# #139 same-source allocation comparison plan

Add a comparison section to #808's existing reference consumer, preserving its
individual result/expiry view. The frozen protocol lives in
`evaluation/fixtures/carve-out-allocation-policies-v1.json` and is committed
before the new mechanical replay. No statistical holdout or new utility study.

Revenue and usage are supported by carve-out-1.0.0/spin-off-1.0.0. Only historical
pool basis and drivers may change within a pair; ledger, pool cost, history,
periods, forecast pool outcomes, TSA terms and dependencies stay fixed.
The two named revisions are **public fixture policy revisions**, not approved
project policies or a new registry. Source/history revenue drives one; explicit
usage1:3 drives the other. Current producer contains no independently approved
allocation-policy revision field, so original source/configuration identity and
fixture revision must stay distinguishable.

Hand-derived independent fixture expects allocation20→60, historical contribution
180→140, standalone cash140 unchanged and stranded12→12 (delta0). The zero is
material: future stranded cost is a separately supplied parent-cost subset, not
a result recomputed from historical allocation. Preserve that scope instead of
inventing a causal stranded-cost effect. Unmapped source lines yield null
columns on both sides, no numerical comparison, and retained ERP/TSA diagnostics.

#808 head b260d50025f887d46cc4db16ff7841d8f9abb0d9 supplies individual views;
#708 merged into #704, whose head f581ad0762f1bf68a65fbd260bd0d28b3df34243 remains
outside refreshed main6625746095e8f4ce96f0085d9c2d002ed41f4d4f. The main valuation
allowlist has no carve-out entry. No authorized project activation or production
readback is established by the public reference. API/activation, baseline ledger
reconciliation and accrual/working-capital completeness remain with owners.

## Delivered bounded comparison

Existing Evaluation → Recorded financial validation → Carve-out has a
same-source comparison section. A source selector writes an explicit URL query;
Back/Forward restore the identified pair, unknown/ambiguous selections show no
comparison amounts, and a supported selection recovers. Individual #808 views
and the separately retained expiry replay remain intact. Both policy revision
labels, drivers, full source input digest, each executed input/output digest,
model version and original receipt identity remain inspectable together.

The original ledger's historical allocated contribution is160/125 minor units
under revenue/usage (delta−35). The independent source is180/140 (delta−40).
Stranded cost is10/10 and12/12 respectively, each delta0; standalone cash is
115/115 and140/140. These are currency minor units, not driver counts. ERP/TSA
remain unresolved where supplied. The unmapped5 minor-unit `unknown` cost keeps
both policy outputs blocked with null columns and no delta; it does not become
an observed zero. No policy resolves diligence or grants approval.

The model has no independent approved allocation-policy revision input.
`gf-m26-fixture-revenue-v1` and `gf-m26-fixture-usage-v1` are deliberately versioned
**public synthetic fixture policies**. Their raw specification digest and exact
per-case input/output artifact identities are recorded; no policy approval,
registry version, project configuration revision or durable tenant receipt is
invented. The existing model/declaration/source versions remain unchanged.

The reader checks input/output artifact bytes, same-source policy-only changes,
model/money/basis/forecast horizon and unresolved diagnostics. Tests bind the
whole recorded artifact and policy specification. Rehashed source substitution,
changed standalone assumptions, wrong model/currency/precision, foreign fixture
revision, broken bytes/periods and false diligence resolution are rejected.
This is display/conformance validation, not a second financial reconciliation.

## Reproduce

From repository root (Python3.12, Node24):

```sh
python platform/evaluation/carve_out_allocation_comparison.py --output /tmp/carve-allocation-replay.json
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_carve_out_allocation_comparison.py -v
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest test_carve_out test_spin_off test_separation_offering_gaps -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests python -m unittest discover -s platform/evaluation/tests -p test_separation_declarations.py -v
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_gfm_s03_transactions.py -v
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web exec next dev --port 3250
CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/carve-out-allocation-browser-check.mjs
WEB_TEST_URL=http://127.0.0.1:3250 CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/owner-evaluation-browser-check.mjs
```

The replay records the actual Python environment string; raw artifact identity
may differ by environment while the collected test compares all numerical/source
records exactly. Replaying in the retained environment matches the raw bytes.
No historical study or attempt is rewritten. Shared collectors already discover
the6 new Node tests and4 new Python methods; no CI wiring changes are needed.

## Criterion map and remaining owners

| #139 criterion | This slice / remaining gate |
| --- | --- |
| Versioned schemas/units/limitations | Existing1.0.0 declaration and exact source preserved; fixture policy revisions are explicit. Approved business allocation policy and broader accounting relationships remain owner review. |
| Authorized versions/data/environment/artifacts | Reference artifact and per-policy provenance checked; #704 API candidate is outside main and no activated project/readback is established here. |
| Meaningful GF-M26 checks | Original seven-case/16-execution study retained; fixed independent comparison adds conformance, not economic utility. |
| Shared attempt envelope/retry | No new shared attempt or producer path. URL-selection recovery preserves historical results; durable project attempt acceptance remains owner work. |
| PR CI/broader validation | Focused normal entries run; hosted/deployed results remain separate. Permitted actual ledger/mapping/usage and independently reviewed allocations are required for empirical/accounting conclusions. |
| Shared UI availability/failures | Existing consumer extended, original views preserved; no unavailable service is simulated. Authorized live consumption, deployed acceptance and complete monthly accrual/working-capital views remain open. |

Leave baseline reconciliation, source-mapping approval, shared schema/API/state,
workspace activation and durable receipt integration with their owners. #139
remains open. The next ready integration requires the qualifying #704 work on
main plus project authorization/activation; this comparison is not its fallback.

## Executed checks

Source `29c7d8bf515940ac2c7326e38a4d9d52a87d0a1e`:324/324 web tests
(including6 new);4/4 new Python,16/16 unchanged producer,7/7 declaration and4/4
registered transaction methods, zero failures/skips. Typecheck, lint and normal
Next production build pass; lint retains one existing unrelated warning.
Original #808 browser checks pass1440/768/390; new comparison checks pass
1440/1024/390 with zero page overflow/errors. Both policy revisions, independently
expected amounts/deltas, null unmapped states, unresolved IDs/line amount, input/
output digest display, keyboard submit/disclosure/table scroll, Back/Forward,
unknown/ambiguous selection and recovery were exercised. Native select popup
arrow selection is unverified under macOS headless automation. Local public
reference evidence does not establish tenant authorization or deployed behavior.

Artifact SHA256 `37134ea16bab20ddd101bb3bf9f6fd948400f198a4f448626374a5086d4414a9`.
Original receipt SHA256 `3468f2af36684370b76d051a209c6c69e041457c233ce985baeb2418900de6ea`.
Raw replay is byte-identical on Python3.12.14. Node24.22.3/Next15.5.29 and pnpm11.25.0
fallback were used; repository pnpm10.33.3 remains declared. Full logs, screenshots,
commands and source/count identities are in the
[verification index](evidence/carve-out-policy-comparison-2026-12-08/verification.json).
