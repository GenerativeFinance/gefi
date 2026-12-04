# GF-M34 preview/commit handoff — cap-table-ledger-1.0.0

Refs #147. `gefi_quant.cap_table_ledger` adds `preview_events`, `commit_events` and
`map_conversion_issuances` on top of Session 03's `cap_table` (cap-table-1.0.0), called unchanged.
An approved ledger is `{ledgerId, version (int), config}`; `config` is a complete slice-1
configuration whose `events` are the approved history. Preview takes `{ledger, proposedEvents
(1–100), asOfDate, requestedAssurance}`; commit adds `approval {approvalId, approvedBy,
approvedAt (YYYY-MM-DD), expectedLedgerVersion, previewDigest}`. Inputs are never mutated.

Preview. The approved config is replayed as is (an invalid approved ledger raises its slice-1
code). Proposed events use the slice-1 shape `{id,date,type,payload}`. An id already in approved
history with identical canonical JSON is skipped as `already_applied`; a repeat inside the
proposal is `duplicate_in_proposal`; the same id with different content raises
`EVENT_ID_CONFLICT`. New events are sorted by (date, id) and appended after the approved history
on a copy; `asOfDate` must not precede the approved as-of date (`DATE_ORDER`). Back-dated,
overdrawn, unknown-type or otherwise invalid proposals return `computationStatus:
rejected_slice1_validation` with the slice-1 `{code, field}` and no deltas. Otherwise
`computed_provisional` (or `no_new_events`); `status` is always `preview_not_committed`.
Per holder (absent = zero shares): common and option share deltas, unexercised option exercise
cost (shares × strike), and exact before/after/delta ownership for both slice-1 denominators
(outstanding; known fully diluted = outstanding + options + unallocated pool), plus pool
ownership and total share/cash deltas. A zero denominator gives `unavailable_zero_denominator`
with a null delta. `previewDigest` = SHA-256 of the canonical JSON (sorted keys, compact) of the
preview result without that field.

Commit. Checks in order: shape and approval fields; preview recomputed now; if no new event
remains, `already_applied` with the ledger returned unchanged (no version/digest check because
nothing is written, so re-committing the same approval against version+1 is idempotent); else a
version mismatch raises `LEDGER_VERSION_CONFLICT`, a digest differing from the recomputed preview
raises `PREVIEW_DIGEST_MISMATCH`, and a rejected preview raises its slice-1 code (e.g.
`INSUFFICIENT_SHARES` for transfers of the same shares exceeding the balance). Success returns
`committed`, ledger `{ledgerId, version+1, config}` with the new as-of date and appended events,
an audit trace per applied event (holder common/option counts before/after, pool, outstanding and
fully diluted totals, the slice-1 trace row) and reconciliation residuals: holder common minus
outstanding, holder common+options+pool minus known fully diluted, slice-1 ownership residual and
any nonzero event residual. All are zero (`reconciled`) in every tested case.

Issuance. Slice 1 has no plain `issue` type and none is added. Issuing N whole shares to holder H
at P minor per share is a slice-1 `round`: `investor` H, `preMoneyMinor` = P × known fully
diluted shares just before the event, `investmentMinor` = N × P, `poolTopupShares` "0",
`poolTiming` "post_money". `map_conversion_issuances` applies this to the #149 list labelled
`neutral_conversion_issuance_v1_requires_gf_m34_mapping`; each item needs caller-supplied
`eventId`, `date` and `classId` (only `common`, else `UNSUPPORTED_SECURITY_RIGHTS`). Items are
ordered by (date, eventId); denominators replay the approved ledger plus caller
`precedingEvents`, which must sort before every issuance (`ISSUANCE_ORDER`). Non-whole minor
amounts raise `NONINTEGER_MINOR_AMOUNT`; zero prices `INVALID_PRICE`. Output
(`mapped_not_previewed`) is proposed events only and must still pass preview and commit. Rounds
are refused while unresolved instruments remain and slice 1 cannot retire them, so source
instruments are reported as `retained_not_retired_by_slice1`.

Units: whole common shares; money in minor units of the ledger currency; ownership as exact
fractions of the named denominator.

Not claimed: GF-M34 stays `not_run`; complete-workload proof is unsupported (`proof_required` →
`blocked`/`UNSUPPORTED_CAPABILITY`); no legal validity, persistence, authentication of
`approvedBy`, approval storage or access logging. Idempotency is by event id/content only. No
predictive or investment utility. Gates #81 (contracts), #73 (result schema/evidence) and #67
(CI tiers) remain.

Evidence: tests/test_cap_table_ledger.py, 13 methods, independent hand arithmetic. Reference-study
inputs (no receipts recorded here): `cap-table-s04-2026-12-04` (8 cases, `cap_table`) and
`cap-table-ledger-2026-12-04` (7 cases, `preview_events`). Full quant suite: 398 before, 411
after, all passing.
