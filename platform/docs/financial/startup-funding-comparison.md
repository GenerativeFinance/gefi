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

## Delivered reference consumer and bounded observations

Existing workspace route `/evaluation/startup-funding`, linked from Evaluation,
reads the recorded comparison. It does not execute Python or dispatch a project
job. The reference is separate from pending #808 Carve-Out changes and GF-M38
alerts. Unknown/repeated assumption query values withhold all tables; selecting
a supported policy recovers, and Back/Forward retains the identified policy.

| Selected assumption / scenario | Minimum cash / earliest date | First buffer shortfall | First negative cash | Funding to restore buffer |
| --- | --- | --- | --- | --- |
| Committed only / base |300 /2026-03-31 |not reached |not reached |0 |
| Committed only / higher costs |−300 /2026-03-31 |2026-03-31 |2026-03-31 |400 |
| Conditional pending close / base |600 /2026-02-28 |not reached |not reached |0 |
| Conditional pending close / higher costs |200 /2026-02-28 |not reached |not reached |0 |

All amounts are USD **minor units**. The horizon is2026-01-01 through exclusive
2026-04-01; “not reached” makes no statement beyond it. Conditional inclusion
of uncommitted600 on2026-03-15 is prominent and reversible, not an assumed fact
in the default. Later400 on2026-04-15 is excluded in both assumptions. Commitment
states are fixture metadata, not an approved/legal commitment system. The strict
numerical input receives only the explicitly selected in-horizon event fields.

An independent equality probe reaches exactly0 on2026-03-31: the producer's
<=0 crossing is observed, no strictly negative deficit occurs, and100 is still
needed to restore the buffer. Moving the pending close after the horizon leaves
400 needed; passing a late event directly still produces EVENT_OUTSIDE_HORIZON.
Future/stale source observation dates still fail at the unchanged producer.

The reader checks exact UTF-8 input/output/plan blobs, scenario/funding/date/unit
identity, ordered horizon points, existing crossing/threshold summary agreement
and the same assumption across both scenarios. It derives minimum/first-negative
readback from retained cash points; it does not alter the original financial
model, runway/static-burn mapping or GF-M38 alert behavior. The distinct #707
unit-economics producer is not used to estimate fundraising. Forecast accuracy
remains unavailable with no actual observations.

## Reproduction

From repository root with Python3.12 and Node24:

```sh
python platform/evaluation/startup_funding_comparison.py --output /tmp/startup-funding-replay.json
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p 'test_startup*.py' -v
PYTHONPATH=platform/evaluation python -m unittest discover -s platform/evaluation/tests -p test_private_market_declarations.py -v
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_startup*.py' -v
python platform/evaluation/gfm_experiments.py /tmp/startup-gfm31 GF-M31
pnpm --dir platform/apps/web test
pnpm --dir platform/apps/web typecheck
pnpm --dir platform/apps/web lint
GEFI_MODE=demo NEXT_PUBLIC_GEFI_MODE=demo pnpm --dir platform/apps/web exec next dev --port 3252
CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' node platform/apps/web/scripts/startup-funding-browser-check.mjs
```

Recorded comparison SHA256
`461467c92eaa8589b34a0ebc749b74b572e4298e2a4e25fd30f73cde8aa447ae`.
The raw replay includes Python identity and is byte-identical on the retained
environment. Other environments must preserve the full cases/source hashes;
no environment string or original archived study is rewritten by a test.
The6 new Node and6 new Python cases are included by existing normal collectors.
No new CI lane or empty-suite exception is introduced.

## Criterion and owner handoff

| Original #144 criterion | Scoped evidence / remaining gate |
| --- | --- |
| Versioned schemas/units/horizon/missing values | Existing startup1.0.0 declaration retained; explicit bounded comparisons and funding-assumption revisions. Business commitment/source approval and financing terms remain required. |
| Authorized model/data/environment/artifacts | Exact public fixture inputs/output/source identities only. Main still has no startup valuation adapter; current project activation, durable authorized execution and receipt readback remain owner work. |
| Meaningful GF-M31 checks | Original registered six-case/12-execution evidence stays separate. New four recorded scenario outputs and boundary probes test mechanics, not prediction. |
| Shared attempt envelope/retry | Reference retrieval/selection recovery is not shared attempt acceptance. No new tenant run or durable ledger is introduced. |
| CI/broader validation | Normal collectors run tests; hosted/deployed results are separate. Permitted dated customer, payroll/expense and fundraising observations are required for forecast/commitment evaluation. |
| UI availability/failures | Existing workspace has a clearly labeled reference route and unavailable/ambiguous selection recovery. Real activated configuration/run/review/export and session/rights failure integration remain open. |

#144 stays open. S01 retains startup dispatch/activation and durable receipts;
S03 can consume only the bounded reference states until that path is approved.
Source commitment policy, actual financial statements/terms, empirical accuracy
and deployed consumer acceptance remain exact integration requirements. No
changes to #807's original mapping or #707/GF-M38 producers, declarations,
studies, protocols or alerts are part of this slice.

## Executed evidence

At source `fb939d979666dd2ba77b5cd6f44767aeeb110f7a`:321/321 web methods
(including6 new),12/12 startup evaluation methods (including6 new),4/4 private-
market declarations and11/11 startup numerical methods pass, zero failures/skips.
Typecheck, lint and normal production build pass (one existing unrelated lint
warning). Actual Chrome/Next demo1440/1024/390 checks pass with zero overflow/
page errors; minimum/funding dates, pending/outside funding, no-deficit scope,
source digests, keyboard submit/disclosure/table scroll, Back/Forward and invalid/
ambiguous selection/recovery were exercised. Native select-popup arrow behavior
remains unverified in headless macOS; production/session authorization is not
claimed for this public reference.

The original GF-M31 replay remains passed:7 criteria,19 expectations,6 reference
cases/12 executions, zero cash/statement residuals. Exact JSON SHA256
`539c648231d417ec7b147fbfa54c66ab414629092fb06547b6526b34e6eac36a`, matching #807's
prior report. The original mapping/unit-economics tests and every quant producer,
declaration, study/protocol are unchanged. Full logs/screenshots/commands and
actual source/count identities are retained in the
[verification index](evidence/startup-funding-comparison-2026-12-08/verification.json).
Python3.12.14/Node24.22.3/Next15.5.29 used the pnpm11.25.0 fallback with dependency
reuse; the repository still declares pnpm10.33.3. Hosted checks remain separate.
