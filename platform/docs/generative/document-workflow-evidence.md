# Producer-to-document workflow evidence

This gate composes actual Python fact producers, the accepted manifest/result
validators, the configured PostgreSQL artifact reader and the existing authenticated
`/v1/generative` HTTP handlers. It uses public synthetic input and identity fixtures.
It does not enable a production planner or prove financial utility, language quality,
standards compliance, actual distribution, or complete-workload FZKML.

## #190 Board and LP reports

Original acceptance evidence remains GF-M78 in
[`GFM-EXPERIMENTS-S03.md`](../../evaluation/GFM-EXPERIMENTS-S03.md), admitted by
[PR #407](https://github.com/GenerativeFinance/gefi/pull/407). Its frozen input and
receipt are unchanged. The new workload is a separate document-component gate.

`gefi_quant.document_workflow --issue 190` builds an explicit original net residual
of 85 minor USD units (investor allocations 51 + 34), followed by the registered
correction input at 80 (48 + 32). The registered baseline itself is already 80;
the gate does **not** misrepresent it as an 85→80 change. Amounts in documents are
major USD: 0.85→0.80 and correction −0.05. This is a tiny synthetic fixture, not
the performance of a real fund.

Six executed cases cover:

1. The unmodified runtime cannot provision `reports:board:fund:read`: PostgreSQL
   rejects it with `23514 domain_project_permissions`; generation denies access
   with 403 before planning. This retained blocker is not a passing production
   activation test. Remaining cases use explicit **fixture-only scope authority**
   layered over current durable project grants; no database constraint is bypassed.
2. Python `lp-report-facts-1.0.0` → stored artifact bytes → configured source reader
   → draft retrieval. Period, gross/net paid-in/distribution/residual, TVPI,
   reconciliation, model source revision and every selected receipt/digest/run
   are checked. The stored draft digest binds its complete saved body.
3. The author cannot approve their own draft. A separate synthetic reviewer makes
   an actual API review event. Reviewed export succeeds for the permitted scope;
   an enrolled recipient lacking the report scope receives 403. No professional
   review or human correction-rate metric is inferred from this test.
4. New immutable manifest/plan versions bind marks-v2 and regenerate a new draft
   with the critical −0.05 correction. Approval is not inherited. The earlier draft
   remains readable with marks-v1, 0.85 and its original digest/source revision.
   A retained historical version is not labeled as the latest report.
5. An old marks-v1 citation proposed in the marks-v2 source context yields a
   retained `citation_not_found` blocked attempt and no draft. A mismatched period
   fails source validation (currently generic HTTP 503) before planning.
6. Revoked access denies retrieval (403) and export (currently generic 503, no
   package). Attempts, both source versions, original bytes and the independent
   fixture review remain immutable and digest-valid.

The export response is a projection carrying the **saved draft's** digest. That
digest is not represented as the hash of the downloaded response bytes. The
route returns a package; `distribution:not_performed` remains true.

Topology: separate Python child process, in-process authenticated Hono HTTP
requests, local PostgreSQL. No browser, deployed identity provider, network
transport acceptance, or production input dataset was exercised. Manifest
ceilings are declarations, not measured enforcement of Python resource bounds.
The evidence file retains exact Python/platform/source inventory and actual
input/result/receipt hashes. Cost and model-language evaluation remain unavailable.

### Reproduce

Use an isolated migrated `*_test` PostgreSQL database and the repository's locked
Node/pnpm dependencies. No shared schema is dropped. Each invocation uses a new
tenant/model/identity fixture and keeps earlier records and failures.

```sh
cd platform
GEFI_DOCUMENT_PYTHON=/absolute/path/to/python \
TEST_DOCUMENT_DATABASE_URL=postgres://user@127.0.0.1:port/document_workflow_test \
DOCUMENT_EVIDENCE_DIR=/absolute/path/to/evidence \
pnpm --filter @gefi/db exec vitest run --config vitest.document-workflow.config.ts tests/document-workflow-report.integration.ts \
  --reporter=verbose --reporter=json --outputFile=/absolute/path/to/report-tests.json
```

The explicit configuration fails immediately without both the test database and
Python executable. A failed producer, changed frozen input, schema failure or
failed assertion fails the gate. These integration files are outside the default
unit-test pattern; no skip is used to satisfy either lane. S02 owns canonical CI
promotion. Earlier archived runs used the prior test filename; their evidence
remains unchanged.

### Closure decision and owner handoffs

**#190 remains open.** This verifies a bounded citation component with fixture
scope authority. It does not provide the full authorized user document journey.

- **S01:** provision report kind/investor-scope authority through the accepted
  durable grant interface; retain migration ownership. The current fixed allow-list
  cannot represent the permission required by the report policy. Preserve correct
  denial classification for revoked recipient/export and mismatched source periods.
- **S05/model-provider owner:** configured and evaluated planner/provider, permitted
  language evaluation and any broader statistical document-quality criteria.
  Current wire remains blocked and `modelEvaluation:not_run` even when a citation
  draft is retained. The original numeric experiment has passed independently.
- **S03:** shared document discovery, reader, source-aware review and export UI;
  current history returns attempts without linked draft IDs. Browser success,
  recovery, keyboard and 1440/1024/390 acceptance remain unexecuted.
- **S02:** run the explicit required gate with Python/PostgreSQL, retain evidence
  and promote only the measured component scope.

Do not overwrite manifest-bound plans on correction: a new manifest needs a new
plan version. The original is still attributable. Same-plan result supersession
and distinct versioned reports are different cases in the configured reader.

## #192 Disclosure Drafter

The additive `--issue 192` adapter uses the merged
[`disclosure-facts-1.1.0` fix (#420)](https://github.com/GenerativeFinance/gefi/pull/420)
and its frozen supersession study. It preserves the original GF-M80 1.0.0 input
and experiment receipt, checks their input digest, and emits a separate component
result. It does not overwrite or relabel the original experiment as a 1.1.0 run.

Five service cases execute with the same topology and limitations as #190:

1. `disclosures:CH:read` fails the real PostgreSQL grant constraint and unmodified
   runtime authorization (403). Subsequent cases use explicit fixture jurisdiction
   authority over durable current grants. The requirements source is **public
   synthetic**, dated and versioned; it is not an assertion about Swiss filing law.
2. The producer selects `fy2025-v3`, traces it through draft v2 to approved v1,
   and retains this chain and ignored draft identities in the manifest. No draft
   version is cited as a financial fact. Before text says net income USD 400;
   the approved comparative is USD 390 (critical −10 restatement), current net
   income USD 500 and current revenue USD 5,600. The review packet binds each
   replacement to the actual source receipt, run and artifact hash. Unchanged
   paragraphs remain separately hashed and untrusted, including hostile text.
3. A draft without risk evidence displays `missing_source` and an independent
   approval attempt fails with 409 `unresolved_evidence_gaps`.
4. A broken supersession link raises `SUPERSESSION_CHAIN` in the actual Python
   producer, before an artifact/document exists. A substituted before-paragraph
   digest is separately rejected by document policy as a retained blocked attempt.
5. Export requires an executed independent fixture review and current recipient
   jurisdiction scope. The approved package still declares
   `legalApplicability:professional_review_required`, `submission:not_performed`
   and `distribution:not_performed`. A fixture event is not legal or professional
   review and supplies no human correction-rate statistic.

Reproduce with `tests/document-workflow-disclosure.integration.ts` and the #190 environment
variables. `document-workflow-harness.ts` reuses the configured source reader;
it does not replace source loading with a map or inject a verified flag.

**#192 remains open.** Production jurisdiction permission provisioning is an S01
handoff, alongside the configured/evaluated provider and a shared browser reader
that presents the approved chain, redlines, outstanding sections and citations.
The original numeric experiment and the new citation-component results are
different evidence scopes. Browser and deployed user acceptance are unexecuted.

## #189 IC and Credit Memo Generator

The `--issue 189` adapter starts from the registered GF-M77 leverage-breach
input and adds an explicitly identified prior-period statement whose revenue
differs. The original eight-case experiment and its receipt remain untouched.

Four composed cases cover the actual `credit_memo_facts` producer:

1. Current durable grants and the configured source reader work without an extra
   memo permission. With no planner, the ordinary route retains
   `blocked:model_provider_unavailable` and no draft. The remaining component
   cases enable only the citation-only fixture planner.
2. The producer excludes the off-period amounts and emits a critical null fact
   with the excluded period. Current revenue/opex/EBITDA/debt/interest match the
   identified source input and every packet figure resolves to a fact, receipt,
   run and artifact digest. Document-version metadata remains in the manifest.
   Leverage 4 exceeds 3.5 with −0.5 headroom. Even when the citation plan requests
   only favorable revenue, the adverse covenant and period-mismatch marker are
   appended by the shared assembler and remain visible in the review packet.
3. Missing valuation is an explicit missing source, blocks approval (409), and
   prevents approved export. A failed approval creates no review event. Only an
   actually executed independent synthetic rejection creates a reviewer record.
   No professional judgment, real-world reviewer correction or correction-rate
   metric is claimed.
4. Revising the rejected packet to select only favorable revenue creates a new
   unapproved revision; it cannot suppress the critical covenant or missing-source
   flags. It does not modify the source figures or invent a corrected financial
   statement.

**#189 remains open.** Unlike report/disclosure scope provisioning, the generic
memo route reaches the ordinary missing-provider outcome. A configured/evaluated
provider, permitted document-quality/reviewer study and shared browser document
journey remain required. This gate validates public synthetic producer/packet
mechanics and durable authorization, not investment or credit approval.

Run `tests/document-workflow-memo.integration.ts` with the same required environment.

## #191 Scenario Narrative Engine

The `--issue 191` adapter consumes actual `scenario-comparison-1.0.0` output from
the unchanged registered GF-M79 reference inputs. These identify `run-base` and
`run-adverse` and their scenario manifest IDs, period, horizon, currency and
numerical semantics. The gate independently recomputes the comparison manifest's
digest using the accepted TypeScript serializer.

The inputs are public synthetic completed-run **records**, not newly executed
stress-engine workloads. Their upstream run IDs remain in the manifest separately
from the fact-projection receipt run IDs used by the current document route.
Do not present this as deployed stress-model execution/admission evidence.

Five composed cases verify:

1. Every packet value resolves to the intended baseline/scenario projection fact,
   receipt/run/artifact hash and upstream comparison digest. Net income crosses
   sign, its absolute change is −1,500.75 EUR, and relative change is explicitly
   unavailable. Critical sign-reversal facts survive. Causality is unsupported.
2. A zero baseline makes relative change unavailable with `zero_baseline`, while
   absolute provisions change is 450 EUR. CET1 change is −2.5 percentage points,
   distinct from −17.605634 percent relative change. Board, specialist and
   supervisory register configuration is retained; no language/comprehension
   difference or reviewer comprehension rating is invented.
3. An incomplete input run returns Python `INCOMPLETE_RUN` before any completed
   grounding artifact is admitted. Contradictory contributor totals separately
   prevent a document at the policy stage.
4. A substituted projection run identity fails policy. A citation from another
   comparison fails citation resolution and produces no draft.
5. Attempted unreviewed causal quotation admits no document; the retained packet
   remains `causalClaims:unsupported`, `languageGeneration:not_run`.

**Retained service defect:** the generic source conflict detector does not
distinguish baseline/scenario levels, thresholds and relative deltas. It emits
seven `contradictory_source_values` entries for legitimate differences in the
reference comparison. This is not a passing conflict-presentation criterion.
S01/S02 own the API/shared semantics fix; a browser must not relabel this as a
clean reviewed narrative or hide unresolved service observations.

**#191 remains open.** Required remaining work includes that conflict semantics
fix, authorized upstream stress-result binding, configured/evaluated language,
permitted comprehension work across registers and shared browser acceptance.
Original GF-M79 arithmetic evidence remains passed in its declared scope.

Run `tests/document-workflow-scenario.integration.ts` with
`--config vitest.document-workflow.config.ts` and the required environment.


## Shared browser document reader follow-through

The initial component outcomes above remain retained. The additive
[`document-reader.md`](document-reader.md) records the actual shared-reader browser
run, exact revisions, twelve1440/1024/390 layouts, independent fixture analyst
review and downloaded file identity. The earlier “browser unexecuted” statements
describe those earlier runs. Production grants/provider and literal reviewer
discovery remain unresolved; all four issues remain open.
