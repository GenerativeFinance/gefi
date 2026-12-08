# #144 two-scenario funding comparison plan

Protocol: `evaluation/fixtures/startup-funding-comparison-v1.json`, committed
before new execution. Public synthetic conformance, no fitted/empirical holdout.
Both scenarios use startup-1.0.0 with the same dated funding assumption and source;
only monthly opex300 versus500 and the scenario ID differ. USD minorDigits2:
100 minor means1.00USD. No real financing commitment or investment recommendation.

Default policy includes fixture-committed200 at2026-02-15 and excludes uncommitted
600 targeted2026-03-15. The explicit conditional policy includes that600 only as
an assumed close, never relabeling it committed. Uncommitted400 at2026-04-15 stays
outside the2026-04-01 exclusive horizon in both policies. The strict startup input
has no commitment status and rejects outside-horizon funding; this is a bounded
fixture-scenario selection layer, not a production commitment adapter.

Minimum cash uses ALL dated projection closing points including opening. First
new funding need is the first point strictly below the declared100 cash buffer;
strictly negative cash and producer <=0 zero crossing remain separate. A no-deficit
horizon is explicitly bounded, not perpetual solvency. No process lead-time,
financing fee, probability of close or intraday cash safety is inferred.

Use existing #807 mapping tests unchanged. #707 unit economics remains a distinct
producer/version, not a financing estimate. No startup-to-runway mapping,
GF-M38 alert, cash core, producer, shared schema/API/database or activation edits.
#807 head58135238b3210dbe53795dc187f351587e6ef836 is preserved; current main
6625746095e8f4ce96f0085d9c2d002ed41f4d4f is merged normally. The main valuation
allowlist has no startup adapter; authorized model activation and durable result
receipts remain owner gates. The reference consumer must state those limits.
