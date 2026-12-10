# #155 lifecycle readback conformance plan

Frozen before executing the new cases. This is deterministic public synthetic
contract/display conformance, not a quantitative holdout or investment study.
The original GF-M43 study/receipt and #809 cash/covenant tests are preserved.
Tariff timing, covenant math and generic scenario reconciliation are excluded.

Source: infrastructure-2026-12-04 reference-capped-toll-handback; unchanged
infrastructure-1.0.0 and current main 6625746095e8f4ce96f0085d9c2d002ed41f4d4f.
All money below is USD minor units (2 minor digits). No empirical data used.

Fixed population and independent expected decisions:

1. Reference: maintenance 0/0/0; handback10 added only at 2028-12-31;
   no maintenance/handback conflation; three financial periods processed.
2. Major maintenance: supplied maintenance30 at 2028-01-01, unchanged terminal
   handback10 at 2028-12-31. Both present in processed-period inputs; no accrual,
   provision or proof of supplier payment inferred.
3. Early termination: termination2028-01-01, compensation40, handback10,
   accelerated principal80 at termination. Retain the original subsequent input
   period (with maintenance7) in the source: it is outside the effective horizon,
   not a processed zero. Handback applies at termination, not original end.
4. Default before handback: maintenance100 at 2028-01-01, maintenance7 in the
   final period, handback10 at 2028-12-31. Timeline schedules all three rows but
   financing stops after the second. Terminal17 is scheduled only; never paid or
   processed cash. Retained original outcome must not be upgraded.
5. Zero use final year: handback10 still included in the final financial period;
   insufficient service does not erase the obligation or establish payment.

Per-case source paths, assumptions, output version, date ranges and exact raw
archive identity must survive selection. Query dates: before start (2025-12-31),
inside2027-07-01, terminal boundary2028-12-31, after2029-01-01. A period-start query
at the exclusive end is outside horizon; terminal cash at that same boundary
belongs to the preceding period. Contractual timing inside a period and legal
provision/accrual/settlement are unavailable in this producer.

Acceptance: all named cases execute the unchanged producer; observed periods
are exact timeline prefixes; maintenance plus terminal cost matches the composed
input, with no double count; displayed readback joins source dates/version and
never labels excluded/unprocessed rows as observed zeros. Unknown case, tampered
bytes, mismatched currency/model/date/terminal amounts or false successful prefix
must be unavailable. No tolerances or performance thresholds will be selected.

Runtime integration remains unavailable until S01 supplies authorized GF-M43
activation/declarations and shared durable artifacts. A repository reference
receipt is not a tenant run receipt. UI must state public synthetic reference,
original archived study separate from new development cases, and no execution.
