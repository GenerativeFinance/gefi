# Basel currency and effective-rule context conformance

Refs #196. Plan/input committed before calculation at
`f719bb3b9029dcf24ed2bcc205ec33d3bd10f2c4`; tested source
`6966c61ddd3216c39cb243428f05b225a13e4965`, base
`6625746095e8f4ce96f0085d9c2d002ed41f4d4f`. Documentation/archive-only commits
follow this source revision. No statistical evaluation or changed acceptance
thresholds. These are positive synthetic SA mechanics, not regulatory approval.

## Executed topology and results

Vitest/Node 24.22.3 launches Python 3.12.14 credit fixtures in a separate process.
Its output is admitted through the existing `ManifestRepository` and
`EvidenceRepository` in-memory reference implementations. The server-composed
source port checks current reference authorization, envelope/receipt identity
and exact bytes; the new model-specific adapter passes context to another real
Python process running the unchanged #700 aggregate-capital function. The API
production executable is not involved. Reference admission is not a production
registry grant or durable service run. Aggregate outputs here have not themselves
been admitted as durable production output receipts.

| Case | Report date | Credit RWA / aggregate denominator, EUR minor | CET1 headroom, EUR minor |
|---|---|---|---|
| Archived / research-1 | 2026-06-30 | 78 / 78 | 677/50 = 13.54 |
| Later / research-2 | 2026-08-01 | 114 / 114 | 209/20 = 10.45 |

The registered fixture supplies all five risk classes; market, operational, CVA
and other are explicitly zero for this toy book, not silently omitted. This is
not evidence of institution-wide risk coverage. All exposure amounts are already
in book EUR by declaration. The kernel has no per-exposure currency field: a USD
field is rejected (`INPUT_FIELDS`), and no FX conversion is inferred. Collateral
`currencyMismatch` is a haircut input, not an FX translation service.

The old result reopens unchanged after selecting the new policy: original book
currency, date, credit-rule identity/window/content digest, legacy producer pack
hash, aggregate policy identity and exact source receipt remain bound. Optional
current-policy hints label a historical difference; they cannot rewrite history.
Both original producer outputs, source references and coverage are passed through
without changing their arithmetic. Domain configuration digests and legacy Python
rule-pack hashes retain separate names/semantics.

## Rejection observations

The verbose API log lists all 21 collected and passing tests. Twelve pre-execution
substitution variants cover selected base/scale/date, supplied base/date/jurisdiction,
credit pack content under the same id/version, aggregate policy content, wrong
credit receipt, credit amount, capital and expired effective context. Every variant
asserts **zero aggregate executions**. Three faulty downstream-output variants
(currency, policy, receipt source) execute genuine aggregate work once and reject
before returning a reconciliation. Cross-tenant access rejects before execution;
permission revocation and changed accepted source reject after one execution.
Caller-owned input mutation during delayed reads cannot relabel the frozen input.

Independent Python checks assert the two preregistered rational results, original
input preservation, exclusive rule effective-end behavior and the unsupported
per-exposure currency contract. Original Basel six tests (including frozen study
replay) and #700 aggregate seven tests remain passing and unchanged.

- API: 21 tests passed; API typecheck passed.
- Python: 3 new context, 6 original Basel and 7 original aggregate methods passed.
- No browser checks: this slice changes no UI route or visual component.
- No production HTTP test, database, enforced resource measurement or deployment
  claim. Manifest ceilings are reference declarations, not observed CPU/RSS.
- Original GF-M84 eight-case/26-execution study and all prior outcomes untouched.
- #756 remains open at `1f4ec7d9962ccf4a6aaba70a1a9bc36f204a5569` and its separate
  controls producer/declaration/studies are not copied or bypassed here.

## Replay from repository root

Use the repository's provisioned Node/pnpm dependencies and Python environment.
The actual local runner was pnpm 11.25.0 versus declared 10.33.3, TypeScript 5.9.3,
Vitest 4.1.12. Existing dependencies were reused without modifying any lockfile.
`--config.verify-deps-before-run=false` controls dependency verification only;
test collection/assertions remain active. Missing Python fails the test (no skip).
Use a nonexistent output subdirectory to avoid overwriting retained evidence:

```sh
TEST_BASEL_CONTEXT_PYTHON=python3 TEST_BASEL_CONTEXT_EVIDENCE_DIR="$(mktemp -d)/outputs" \
  pnpm --config.verify-deps-before-run=false --dir platform/apps/api test \
  src/model-results/basel-context.test.ts --reporter=verbose
pnpm --config.verify-deps-before-run=false --dir platform/apps/api typecheck
PYTHONPATH=platform/evaluation:platform/services/quant-engine:platform/services/quant-engine/tests \
  python3 -m unittest discover -s platform/evaluation/tests -p test_basel_context_reference.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
  python3 -m unittest discover -s platform/services/quant-engine/tests -p test_basel_rwa.py -v
PYTHONPATH=platform/services/quant-engine:platform/services/quant-engine/tests \
  python3 -m unittest discover -s platform/services/quant-engine/tests -p test_aggregate_capital.py -v
```

`producer-replay.json` preserves both inputs/outputs, actual Python environment,
execution timestamps and source pins. `*-admission-reconciliation.json` preserves
reference manifests, attempts, criteria, actual receipt/bytes and reconciliation.
`validation.json` pins tested source/tool versions and checks; `index.json` hashes
every retained file except itself. Fresh replay timestamps/manifests/receipts can
differ; original source and quantitative outputs must remain consistent.

## #196 criterion assessment and owner handoff

| Original criterion | Evidence and exact remaining gate |
|---|---|
| Version/schema/units/horizon/rounding/missingness | Existing current-main numerical profile; this adapter explicitly limits to SA book-level minor units. #756 controls is separately versioned. Reviewed effective jurisdiction, paragraph references, eligibility and applicable full capital scope remain unassessed. |
| Authorized version/snapshot/environment/artifact preservation | Exercised with real positive Python bytes through shared reference admission. S01 must compose `readAcceptedCredit(scope,resultId)` from current authorized accepted artifacts/manifests and wire approved execution/registry/durable output admission. No Basel production executable exists in the ordinary valuation allowlist. |
| Collected GF-M84 checks | Existing frozen study preserved; this slice adds 21 ordinary API Vitest tests and 3 Python conformance tests. Hosted CI must verify collection on this PR; local passing tests alone are not a hosted result. |
| Every attempt/shared envelope/retry retention | The two new reference attempts emit shared manifests/receipts/criteria/results and preserve bytes. This does not establish production durable retries or replace original GF-M84 attempts. S01 owns those operations. |
| Numerical PR CI / broader evaluation tiers | Original 6+7 numerical methods and new checks pass locally. No new statistical/holdout result or changed canonical CI wiring; S02 owns hosted gate promotion. |
| Genuine availability/failure UI/evidence | This is a model-specific API handoff; no input controls/general evidence reader/UI edits. S03 owns presentation, S01 availability. Doc links and explicit unreviewed state are present, but product acceptance remains open. |

S01's downstream `calculateAggregate(input,context)` receives an immutable
`BaselReconciliationContext`: admitted identity, currency/scale/report date,
per-id **declared book** currency convention, historical credit rule digest and
window, and a separate #700 aggregate policy digest/window. It must use only a
trusted server composition; neither port is a caller-provided HTTP assertion.
The source is re-read with current permissions before returning. This adapter
checks context and equal amounts, not eligibility or arbitrary producer correctness.

A qualified reviewer must still approve the jurisdiction/effective-date pack,
paragraph references, classification/guarantee/collateral eligibility, SA/IRB
permissions, capital adjustments and applicable floor/buffer policy. The supplied
synthetic packs are unreviewed; no legal-policy correctness is tested here. #196
stays open. No controls, coverage arithmetic, shared CI or general evidence-reader
ownership is taken over by this patch.
