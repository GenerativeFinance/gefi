# GF-M34 instrument-retirement handoff — cap-table-retirement-1.0.0

Refs #147. `gefi_quant.cap_table_retirement` adds `preview_retirement` and `commit_retirement`.
It closes the slice-2 limitation that converted SAFEs/notes stayed `retained_not_retired_by_slice1`.
It calls Session 03's `cap_table` (cap-table-1.0.0) and the slice-2 module (cap-table-ledger-1.0.0)
unchanged, including the slice-2 private helpers `_deltas`, `_audit`, `_reconcile`, `_price` and
`_canonical`. Slice 1 has no retirement event and none is added: a retired id is removed from the
ledger config's `unresolvedInstruments` on a copy, and the replayed history is otherwise unchanged.

Input: `{ledger {ledgerId, version, config}, settlementId, retirementDate, retirements, issuanceLabel,
issuances, requestedAssurance}`. Commit adds the slice-2 `approval` record. `retirements` (1–100)
are `{instrumentId, kind, reason}`, where reason is `converted`, `expired_unexercised` or
`cancelled_without_issuance`. `issuances` (0–100) use the slice-2 #149 item shape and are dated on
`retirementDate`. Their sources must be `converted` retirements, and each converted retirement needs
at least one issuance. `retirementDate` must not precede the ledger as-of date. Issuances map to
post-money slice-1 rounds through `map_conversion_issuances`. Inputs are never mutated.

Decision rules (computationStatus, in this order):
- `already_applied`: every issuance event id is already in history as a round with the same
  holder, issued shares and exact price (read from the slice-1 trace, not re-mapped), and no
  retired id is still unresolved. Partial overlap raises `SETTLEMENT_PARTIALLY_APPLIED`; the same
  id with different terms raises `EVENT_ID_CONFLICT`.
- `rejected_instrument_records`: an id is not unresolved in the ledger, or its kind differs from the
  ledger kind. Each record keeps a status: `not_unresolved_in_ledger` or `kind_mismatch`.
- `unavailable_remaining_unresolved_instruments`: there are issuances while other ids stay
  unresolved, because slice 1 refuses every round in that state. Remaining ids are listed.
  Lapse-only partial retirements are allowed.
- `rejected_slice1_validation`: the retired config fails a slice-1 check (e.g. `LEDGER_ID`).
- `computed_provisional`: otherwise.

Output: holder deltas per denominator (as in slice 2), unresolved counts before/retired/after, fully
diluted status before/after, slice-2 reconciliation, and conservation residuals. The residuals are
outstanding delta − issued, FD delta − issued, option + pool delta, unresolved before − retired −
after, cash-counter delta − notional, and holders whose common delta ≠ shares issued to them.
Slice 1 books N × P as round cash. `cashCounterTreatment` says this is mapped conversion notional,
not new cash. `previewDigest` = SHA-256 of the canonical preview.

Commit refusal follows the slice-2 order: `already_applied` returns the ledger unchanged, then
`LEDGER_VERSION_CONFLICT`, then `PREVIEW_DIGEST_MISMATCH`. After that:
- `INSTRUMENT_NOT_UNRESOLVED` or `INSTRUMENT_KIND_MISMATCH`
- `REMAINING_UNRESOLVED_INSTRUMENTS`
- the slice-1 code

A successful commit returns ledger `version + 1` (as-of = `retirementDate`), retired-instrument
records (settlementId, approvalId, date), and a per-event audit trace. The resulting ledger feeds
straight into slice-2 `preview_events`: a priced round rejected with `ROUND_TERMS_REQUIRED` before
retirement computes after it.

Units: whole common shares; minor units of the ledger currency; exact fractions of the named
denominator; instrument counts.

Limitations: retirement is recorded only by its absence from `unresolvedInstruments` plus the
returned records, not inside the slice-1 config, so the caller must keep both ledger versions.
Lapse-only batches have no event id, so a repeat is refused (`LEDGER_VERSION_CONFLICT` or
`INSTRUMENT_NOT_UNRESOLVED`), not reported as `already_applied`. Slice 2 does not stop a later
proposal dated between the last history event and the retirement date. Instrument terms, kinds and
issuance counts are caller-declared and not verified against #149 terms. Common class only.

Not claimed: GF-M34 stays `not_run`. Complete-workload proof is unsupported (`proof_required` →
`blocked`/`UNSUPPORTED_CAPABILITY`). There is no legal validity, persistence, approver
authentication or predictive/investment utility. Gates #81, #73 and #67 remain.

Evidence: `tests/test_cap_table_retirement.py`, 12 methods with independent hand arithmetic.
Reference-study inputs `cap-table-retirement-2026-12-04` have 7 cases for `preview_retirement`; no
receipts are recorded. Full quant suite: 961 before, 973 after, all passing.
