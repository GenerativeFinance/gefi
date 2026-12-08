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
