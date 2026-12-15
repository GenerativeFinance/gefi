# Lease comparison receipt context

Refs #159. Continuation of #793, preserving its cost-comparison presentation.
Fixed synthetic conformance plan committed before new execution, 8 December2026.
No new statistical score, holdout, activation or accounting-policy assessment.

Use the unchanged lease-buy-1.0.0 producer and accepted domain canonical JSON,
RunManifest, Attempt and OutputReceipt. Verify selected scope, run, attempt,
manifest, version and returned artifact bytes before reading manifest input.
Project the exact dated service horizon, per-explicit-period discount method/rate
and terminal residual assumptions into content-addressed revisions. These are
immutable numerical assumption identities, not an approved accounting policy or
an independently authenticated source. Do not introduce another result serializer.

Fixed inputs: #579's worked one-period USD-minor example (lease110, purchase100,
terminal residual22, rate100000ppm per365-day period). Distinct reference records:

- Base: exact lease100, buy80, difference20 minor units.
- Rate only: replace discountRatePpmPerPeriod100000 with0, all other raw fields
  identical. Exact lease110, buy78, difference32; horizon/residual revisions same,
  discount revision different. No annualisation or inference of current market rate.
- Residual only: replace purchaseResidualMinor22 with0. Exact lease100, buy100,
  difference0. Horizon/discount revisions same; residual revision different.
- Dated-grid variant: change the declared period length365→180 and its derived
  terminal date2027-01-01→2026-06-30. Label this as a grid change (two JSON fields),
  not a one-field economic sensitivity. Discount is still per explicit period;
  present costs are unchanged, horizon/discount-period/residual-date identities
  differ because their interpretation depends on that grid.
- Legacy #7131486-byte artifact: preserve original digest, run/attempt/manifest
  IDs; original manifest input/revision context is absent from this archive.
  Context must remain unavailable. Never attach the current example input to it.

Required cases: exact selected receipt/bytes; wrong scope/run/attempt/manifest,
substituted artifact/input/receipt; unsupported numerical policy; one-field rate
and residual changes; reopen older comparison after selecting the new one;
unknown/repeated selection; unavailable historical context. The reader must retain
its own immutable values and identity without using newer/current assumptions.
Keep #793's seven existing contract cases and original cost UI functional.

History: #736/#770 remain open owner interfaces; main has no lease activation or
history promotion. Their current projection omits historic assumption values and
full manifest. Keep the existing /workspace/models entry and supported unavailable
state. This slice's public URL reference selection is not durable project history.
S01/S02 must supply current-authorized full manifest/input context with selected
receipt before an actual project comparison can show these bound revisions.
Keep activation and reviewed accounting/financing/tax/optionality outside this claim.

## Implementation and measured results

The existing #793 cost component and its six original choices remain in place.
The additional receipt context appears below it on the same
`/models/lease-vs-buy-analyzer` page. Four reference choices carry accepted-contract
synthetic manifests/attempts/receipts with actual unchanged Python outputs. They
are not adopted registry results or receipts issued by the production API. Their
engine/environment/policy scaffolding is explicitly synthetic. Existing case
inputs are still reference examples, not historical context attached to a receipt.

`readLeaseComparison` uses accepted `verifyManifest`, `Attempt`, `OutputReceipt`,
`canonical`, `bytesDigest` and configuration `digest`. Expected selected scope,
run/attempt/manifest/receipt and source revision/digest must come from current
owner authority in a live integration, not a caller asserting ownership. It
checks artifact bytes, size/media type and embedded IDs, selected manifest input,
regular dates and existing output/input display invariants before projection.
It is a model-specific presentation adapter, not a new shared admission authority
or proof that an arbitrary self-issued manifest is authorized or correctly run.

The horizon revision includes valuation date, explicit period length/grid and
service policy. The discount content revision includes supported producer method,
source digest, per-period rate/unit, period length and economic policy. The residual
revision includes currency/scale, terminal date/value and sensitivity assumptions.
The complete input has its own digest. These are content-addressed numerical
assumption revisions. An approved policy revision is not supplied; no accounting,
financing, tax or option-value authorization is inferred.

Observed one-field cases: base100/80/difference20 minor USD; rate-only0ppm gives
110/78/32; residual-only0 gives100/100/0. The180-day grid has the same numerical
period discount but a different dated interpretation, explicitly not an annual
rate comparison. All three context revisions change where grid meaning changes.
The original #7131486-byte artifact digest stays
`51fd93a433b81d7a2417a632893f5d4d0e8ff4a40ea53130a024e659f091883c`.
Its full receipt and original manifest input are absent here, so no original
rate/residual/policy version is claimed. Known artifact dates/costs remain readable;
missing terms do not become zeros or newer assumptions.

`?comparison=<reference-id>` retains a public reference selection in the browser
URL and supports Back/Forward, reopen and reload; it is not a durable project
history ledger. Unknown/repeated values show no result instead of falling back.
The existing workspace-model history entry remains reachable; its owner contract
still needs full current-authorized manifest input/context before this adapter can
bind actual project assumptions. #736ea06e681 and #77025875b23 are open. The former
has an unrelated producer reconciliation gap; this slice does not change those
API or history files, activate the absent lease adapter or invent an endpoint.

### Checks

```sh
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web build
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest discover -s platform/evaluation/tests -p test_lease_buy_receipt_context.py -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest discover -s platform/evaluation/tests -p test_lease_buy_declaration.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
  python -m unittest discover -s platform/services/quant-engine/tests -p test_lease_buy.py -v
# Serve the built app with GEFI_MODE=demo at127.0.0.1:45693, then in apps/web:
WEB_TEST_URL=http://127.0.0.1:45693 WEB_TEST_EVIDENCE=/tmp/lease-context-browser \
CHROMIUM_EXECUTABLE_PATH=/path/to/chrome node scripts/lease-buy-context-browser-check.mjs
```

Final source tested: `bcb0df8ae98b78ffb4cd2170ebfcfcfa65e3d3f1`.
331 web methods passed (9 new receipt methods plus the7 existing #793 methods),
4 new Python conformance +6 existing declaration +4 existing producer methods
passed. Zero final failures/skips. Web types, lint and standard production build
passed; lint retains one unrelated preexisting unused-variable warning. Earlier
fixture schema/type/lint development errors were corrected without changing shared
schemas or weakening assertions; no financial study outcome was reclassified.

Actual local Chrome against production Next at1440/1024/390 passed: rate/residual
one-field identities, changed grid, original reopen/Back/reload, legacy context
unavailable, all original cases, rapid switching, unknown/repeated selection and
reset, keyboard disclosure/reopen, no page errors or overflow. Cases were selected
with Playwright selectOption; native popup arrows and screen reader are not
claimed. No backend outage/tenant session/history/activation was simulated as
successful. Original #793 native-keyboard browser script is unchanged and not
rerun on this macOS environment; its earlier Linux evidence remains separate.

The producer, #579 declaration/worked example, original six-case reference inputs,
observations and GF-M47 protocol/archive remain byte-identical to main. This
reference pass is not a new full GF-M47 statistical evaluation. Required hosted
CI, deployed identity/current access, model activation and project-history/context
integration remain open, along with the issue's reviewed policy/financing/option
criteria. #159 remains open. See evidence/lease-buy-receipt-context-2026-12-08 for
source hashes, archived reference bundles, screenshots, exact commands and owner
handoffs. No new PR duplicates #793; its original head is preserved in ancestry.
