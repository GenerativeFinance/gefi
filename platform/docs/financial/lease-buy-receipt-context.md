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
