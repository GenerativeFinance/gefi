# Authorized generative grounding components

Session 01 owns API orchestration and persistence. Shared model/run/result domains
are consumed from Session 02 without editing them. Financial engines and currency/
timing semantics remain with Session 03; proof/privacy service code remains with
Session 04. Catalogue definitions remain planned; this component does not turn
an unevaluated catalogue product into an available language model.

`createApp` accepts optional seventh `GroundedOptions`, or the service factory may
be composed directly. Unconfigured routes return `grounding_backend_unavailable`.
Explicit server adapters must provide an actual source revision, current project
Admission and source retrieval with current permitted-use policy. Caller fields
cannot supply trusted identity, permissions, facts, result success or tool code.
The default production runtime deliberately supplies no provider/data adapter.

Routes: POST `/v1/generative/attempts`, GET the same path with `projectId`, GET
`/v1/generative/drafts/:id`, POST that draft's `/revisions`, `/reviews`, `/exports`.
Requests have a streamed 16KiB cap. Scope pins canonical model, project, exact
reporting period, explicit units and selected logical source IDs. The private
loader resolves each current immutable source. The model must belong to that
project in the current tenant for new attempts, draft reads, review and export.
Organization-level legacy models require a project binding before use here.
History excludes old attempts whose model and project do not match, while
retaining the underlying immutable audit records. SourceBundle contains the existing
RunManifest/Attempt/OutputReceipt/ExperimentPlan/ExperimentResult plus actual
permitted JSON artifact bytes. The reference validators are privately rehydrated;
this creates no producer write endpoint. Bytes, size, scope, output lineage,
criteria, result state and period are checked before facts are interpreted.

The private GroundingPayload is a task projection of an engine output, not a new
shared result envelope. Decimal strings preserve source precision; no arithmetic,
rounding, currency conversion, causal inference or sample input is supplied here.
Null requires an explicit reason. Source adapters must project Session 03's actual
outputs and approved numerical conventions; missing adapters remain unavailable.

The independently testable planner boundary accepts ONLY a citation plan. It can
select/order fact references and source paragraph quotations, never supply a
number, alter a unit or introduce free-form assertions. Figures and labels are
copied from immutable engine outputs. Critical facts and missing markers are
retained even if omitted by the plan. Conflicting same-metric/unit/basis records
are displayed with both source identities. Documents, including hostile text,
are explicitly untrusted data; quotations retain that label.

The optional planner callback is a component integration seam, not an implemented
or evaluated language model. It receives only authorized sources and bounded read
tools. Tool names, permissions and implementations come from server configuration;
4 calls and 10s wall deadline, strict source selectors, no arbitrary URL/SQL/shell
or implicit write operation. Read callbacks receive isolated state copies. Source
bytes are reloaded and revalidated, with immutable fingerprints logged. Provider
output is capped at32KiB. Tool denial cannot be converted into an admitted draft
by catching the tool error. Write requests must go through their separate reviewed
#66 API operation and current authorization.

All generation attempts emit the existing v1 EvidenceSchema. Missing provider
returns blocked/model_provider_unavailable. Citation component drafts retain a
blocked language-generation/evaluation envelope, `modelEvaluation:not_run`, empty
quality observations and unknown latency/cost; synthetic fixtures never establish
statistical model accuracy, utility or human comprehension. FZKML proof-required
attempts return blocked/UNSUPPORTED_CAPABILITY without invoking the planner.
Actual language evaluation requires an approved model/provider, permitted dataset,
preregistered splits/cutoff/baseline/metrics/thresholds and independent assessment.
The complete GF-M76 experiment remains not_run; the blocked infrastructure attempt
is not presented as an executed statistical experiment.

Drafts, source byte snapshots, attempts and review events are append-only SQL
records with exact content hashes. Review is independent of the revision author.
A revision creates a new ID/hash and starts as a draft. Every read/review/export
rechecks current source versions and rights; corrected marks or policy loss block
old citations and approval. Export resolves recipient membership/project/data
rights again and performs no distribution. An approved-only export refuses drafts;
explicit draft exports retain DRAFT. Current reviewer revocation removes approval.

Bounds:8 sources,32 source attempts each,1MiB per artifact,2MiB total stored base64,
256 facts/128 paragraphs per source,256 proposed citations and64 quotations. This
is bounded application orchestration, not an OS resource sandbox or unconstrained
language validation. Memo and report drafts return `evidenceClasses`, separating
historical facts, forecasts (forecast/scenario basis) and diligence findings (deal-file,
risk or diligence sources, or facts qualified `diligence`); a diligence finding is never
reported as a historical record. UI integration, durable shared registry adapters, real model
execution and GF experiment acceptance remain separate open integration gates.

## Verification

`pnpm --dir platform test` collects the API grounding tests. Actual persistence:
`bash platform/scripts/test-persistence.sh` (CI suites `postgres-grounding` and
`postgres-grounding-restore`) requires Docker/PostgreSQL 17, typechecks the integration
suite and runs authorization/concurrency/review/correction plus restart/dump/restore
checks against migration `0025_grounded_records`. It mocks the planner/source adapter with public
synthetic fixtures only, never a financial or generative-model evaluation.

## Configure durable grounding

Set `GEFI_GROUNDED_SOURCE_REVISION` to the deployed adapter's full source revision
on an authenticated PostgreSQL API. Apply migration `0025_grounded_records`
after `0024_release_executions`. Operators grant `drafts:read`, `drafts:write`,
`drafts:review` and `drafts:export` independently on the project. Source access
also uses `runs:read` and `evidence:read`. No grant is implied by API startup.

Use the persisted output receipt ID as a source ID. The runtime resolves the
current project actor, receipt, manifest, attempt lineage, evaluation and actual
artifact bytes. It denies missing, superseded or currently unauthorized evidence
and validates the grounding payload through the existing receipt and evidence
validators.

The deployed composition currently has no approved planner or evaluated language
provider. It records `model_provider_unavailable` for a permitted source and
`UNSUPPORTED_CAPABILITY` for proof-required attempts. The source reader does not
enable distribution or promotion. Report-recipient and jurisdiction-specific
grants still require their own approved policy integration.
