# Basel currency and effective-rule context at reconciliation

Refs #196. Fixed conformance plan committed before calculation on 8 December 2026
at `f719bb3b9029dcf24ed2bcc205ec33d3bd10f2c4`.
Scope: model-specific TypeScript handoff between an already-authorized admitted
credit result and the unchanged #700 aggregate-capital numerical entry. No new
API route, general evidence reader, input-control or coverage algorithm. #756
controls and its retained studies remain owned separately and unchanged.

Select current-main basel-rwa-1.0.0, exact SA-only positive synthetic input from
#756's worked example: EAD100+40*.5=120, collateral20*.9=18, protected30*.2 plus
unprotected72*1 gives RWA78 EUR minor. CET1=20−1=19, AT1=3, Tier2=2. Negative or
broader input controls are not tested as acceptable or bypassed; #756's separate
version must be promoted/reviewed separately. Both supplied rule packs lack legal
approval and paragraph completeness; never claim regulatory acceptance.

The kernel has book-level currency only. Its exposure schema has no per-row ISO
currency or FX conversion. All exposure amounts in this fixture are already EUR
minor units by declaration. Record this limited convention rather than inventing
source-currency provenance. A per-row currency field is currently refused.

Fixed old/new context cases:

- Archived report2026-06-30, research-1 pack effective2026-01-01 inclusive to
 2026-07-01 exclusive, corporate weight1; aggregate policy floor.65/buffer.025
 with the same date window. All five risk classes explicitly supplied; this toy
 book has only credit, others explicitly0. Credit RWA78 flows unchanged into
 pre-floor and standardized credit components (SA only). Aggregate denominator78,
 capital19/22/24, tightest CET1 headroom13.54 EUR minor (677/50).
- Later report2026-08-01, research-2 pack effective2026-07-01 to2027-01-01,
 corporate weight1.5; separate aggregate floor.55/buffer.03/version2. Credit RWA114,
 aggregate denominator114 and CET1 headroom10.45 minor (209/20). These are illustrative
 numerical inputs, not a claim those are applicable legal policies.
- Reopen the old result after selecting the new policy. Preserve old EUR currency,
 reporting date, exact pack digest/version/windows and source references. A current
 policy hint can label a difference but cannot replace archived context.
- Mismatched downstream base USD, scale, date or jurisdiction must fail BEFORE
 aggregate execution. A faulty downstream output currency/policy/source must fail
 before returning reconciliation. No FX transformation or balancing plug.
- A changed pack under a reused ID/version still has a different content digest
 and cannot substitute for the selected archived pack. Effective-until is exclusive.

Use existing shared canonical/digest/immutable primitives for handoff binding.
Keep legacy producer rulePack.sha256 separate from the domain configuration digest;
no second canonical encoding is added. Forward source coverage, capital and #700
outputs unchanged rather than recomputing their arithmetic. Current access and
accepted input/output/receipt decoding are server-composed owner ports, never
self-asserted HTTP records. No production route/registry availability is enabled.

Required checks: separate real Python credit/aggregate calls through Node test
orchestration; exact context observed at the downstream port; no execution after
currency/context mismatch; immutable archived read after policy change; unsupported
per-exposure FX contract recorded; output passthrough and existing tests retained.
No statistical score or holdout is introduced. Remaining gates: current authorized
admission/activation/durable attempt/receipt wiring, reviewed effective jurisdiction
pack/eligibility/paragraph references and broader institutional acceptance.
