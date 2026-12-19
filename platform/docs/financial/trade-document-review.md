# GF-M13 completion assessment and composed review handoff — #126

Disposition: **partial, Refs #126**. Do not close #126 from this candidate. The current accepted method is extraction plus deterministic reconciliation, not a generic language-model demonstration. No legal conclusion, operational approval or empirical accuracy certification is made.

Base `048be1cfd372c2ad1f2b9ff2775baff564b7b87c`; composed Python/adapter source `7d61bfc5a99643e6d08ae70a173c02b82f33d877`. The subsequent test-only commit retains the actual private prepared draft and identity. Python3.12.14, Node24.22.3, pnpm10.33.3, Vitest4.1.12, macOS26.5.2 ARM64. Exact commands, observations and hashes are below/in `evidence/gfm13-review-2026-12-07/`.

## Existing work consumed and preserved

- #390/#396/#412: normalization, exact reconciliation, presentation/deadline/calendar checks, page integrity, transliteration review and source-version registry checks.
- #527: full original corpus and recovered confidence-aware bundle implementation.
- #554: **separate native Vision revision3 full-page synthetic experiment**,12 pages,32 present fields,31 exact and located; precision31/31 accepted, recall31/32 present,5 abstentions including all4 erased controls. The low-contrast invoice date remains missed. Receipt SHA-256 `c92306832f09b9d86d906d495570b94a53fe9b5d8fe2273e200763e7ef558a8e` is unchanged. These are not results of this new composition.
- #634: exact source confidence and missing confidence/location recovery. Reused unchanged.
- The old42-bundle supplied-field corpus still retains11 caught/3 abstained/2 missed conflicts,6 false discrepancies and8 unnecessary reviews. Its page checker still has18 TP/2 FP/0 FN versus the page-count baseline7 TP/0 FP/11 FN; both false positives are re-scans. None is edited, rescored as a new final holdout or silently replaced.

## Concrete finishing change

Previously the layers could be invoked independently: a page/confidence review did not automatically prevent the same value entering financial arithmetic, and nullable confidence was not accepted by the strict financial input. `trade-document-review-1.0.0` composes the existing engines:

1. Strict bounded JSON ingestion: one shipment, one letter of credit and at most one commercial invoice, bill of lading and inspection certificate;32 declared/received pages per document,2MiB input. Raw shipping records outside these four types and multi-shipment reconciliation are not supported by this profile. Existing multi-shipment presentation implementation remains available separately.
2. Label-based capture of supplied OCR observations, with source confidence compared before display rounding and original page/value boxes retained. Missing/ambiguous/erased labels and missing boxes remain unresolved. Multiple candidates across pages never silently select the first/last value.
3. Page ownership/order/duplication plus confidence and party checks. A document with an integrity finding withholds **all** its fields from arithmetic pending review; missing/low confidence withholds that field. Non-Latin/table matches stay reviewable. Unknown screening references require review; a source-version check is not sanctions screening.
4. Exact currency/minor-unit and quantity reconciliation plus the existing presentation calendar, expiry and shipment-period rules. Excess precision, ambiguous dates and unsupported values abstain. Cross-currency comparison does not perform FX conversion.
5. A **draft** discrepancy report carries exact configured rule citations and document/field/page/box references. Presentation timing also names its caller-declared received-date metadata. It records `exportApproval:not_recorded`, `ocrExecution:not_run`, `experimentStatus:not_run`. A page fingerprint or artifact digest supplied in this input is explicitly **declared**, not proof of the source's truth or permission. No unrestricted generated legal explanation is returned.

The closed top-level model declaration, example, units, rounding, missing behavior and limits are in `services/quant-engine/declarations/trade-document-review-1.0.0*.json`. Ten source/import files are pinned and checked by the existing evaluation discovery. Legacy rule configuration is validated by the existing strict engines, not a new shared serialization contract.

## TypeScript permission and artifact consumption

`apps/api/src/trade-document-review.ts` is a **private preparation adapter**, not an HTTP route or another ledger. It takes only scoped snapshot/owner-receipt IDs. Its ports reuse `createDatasetRepository.resolve/admitUse`, the existing output-receipt shape, current owner admission and `RunManifestServices.readPermittedArtifact`.

- Current dataset/read grants and both raw-input and derived-output rights must permit use. Participant-local raw records, changed policy bindings, denied/revoked rights and a foreign scope are refused.
- Owner-resolved receipt, snapshot content digest, schema, current policy and actual retrieved byte length/hash must agree. A caller URI or `verified` flag cannot enter the request.
- A recheck after reading prevents Python from beginning when rights were revoked during the read. A recheck after Python withholds prepared output when revocation occurred during work. Private stderr/tracebacks are not returned.
- The Python executable/version and declaration plus complete source closure are checked, copied into a private temporary directory, run with `-I -S -B`, and removed. Existing process supervisor bounds wall time to10s and output to4MiB; input2MiB. **No OS CPU/RSS/address-space measurement or limit is claimed.**
- Worker output is parsed against the declared closed output schema of `trade-document-review-1.0.0` (all 18 declared fields required, no other field). A draft that adds a screening, automated-decision or reviewer-outcome field, replaces `sourceIdentity: caller_declared_ocr_and_page_metadata`, or drops `limitations` or `configurationSha256` is refused and no artifact is prepared (15 Dec 2026; the retained prepared draft is byte-identical, SHA-256 `2533f4e6…`).
- Prepared draft bytes use the existing artifact-identity schema and content-derived ID. Source snapshot/schema/policy/receipt and producer/configuration/environment identities accompany them. **No receipt, attempt, approval or successful ExperimentResult is minted by preparation.**

Actual fixture execution produced25,038 bytes, SHA-256 `2533f4e6d0a88c1fbe3d2c9ccaeb2a019de5a4e1b7cb03835e0ca439b20031f4`. `prepared-reference-draft.json` and `prepared-reference-identity.json` retain the actual output and identities. The fixture uses real shared **reference repositories** and the real pinned Python process. This is not a PostgreSQL, authenticated HTTP, durable-retry or deployed UI acceptance claim.

S01 must supply the actual current owner adapters and approved activation/dispatch, then atomically recheck grant/source policy and bind input, model/configuration/environment, manifest, attempt and output receipt in the existing transaction. A prepared result cannot itself authorize release. Existing results must remain attributable across retries/corrections; source revocation must also affect later artifact reads. The final recheck/commit race is still an owner transaction requirement, not solved by three independent preflights.

## Measured known-reference diagnostic

`evaluation/gfm13_composed_review_reference.py` consumes the unchanged s10 corpus:42 bundles,882 field labels,16 labeled conflicts. Labels are the old generator's injection record, not newly independent representative annotations. The converter preserves stand-in page IDs by hashing their strings; it does not hash or recognize actual page images. This is deliberately `diagnostic_only`, with no statistical thresholds/pass and GF-M13 still `not_run`.

| Type | Correct / accepted | Correct / labeled | Abstained | Wrong accepted |
|---|---:|---:|---:|---:|
| Bill of lading |173/177|173/210|33|4|
| Commercial invoice |203/204|203/252|48|1|
| Inspection certificate |81/81|81/84|3|0|
| Letter of credit |286/287|286/336|49|1|
| Total |743/749|743/882|133|6|

These precision/recall counts describe **post-extraction admission and normalization of supplied values**, not OCR accuracy. Money fidelity is69/70 accepted; dates181/183; quantities143/145. Six confidently wrong values remain accepted. Of16 true conflicts,8 are caught,6 abstained,2 missed;5 false discrepancies and94 unlabelled rule reviews remain. The latter count is not adjudicated unnecessary-review time. No claim is made that conservative page holds improve overall extraction or discrepancy recall; they increase review load and reduce detectable conflicts. Per-case outcomes and all denominators are retained in `composed-known-reference.json`, alongside the unchanged prior model and accept-all-parseable/page-count baselines.

The known-reference diagnostic ran twice during evidence assembly; counts did not change and no threshold was tuned. The first observed median composition latency was2,076,874ns. The retained final file has its actual second-run median/environment. These timings exclude OCR and are environment-dependent. Missing measurements remain unavailable: independently labeled document matching, unsupported free-form claim rate, reviewer time and real scanned-document performance. Presentation outputs are not scored against this corpus because it contains no independent presentation labels.

## Criterion-by-criterion closure decision

| Original #126 criterion | Evidence now | Completion decision |
|---|---|---|
| Version declares schemas, units, horizon, rounding, missing values/use/limits | Legacy and new composed declaration, exact example, ten-file source closure; strict Python validation | Implemented for the stated single-shipment supplied-OCR profile; not full image/model acceptance |
| Authorized runs retain versions, snapshots, provenance/environment/artifacts | Private adapter plus real shared reference-contract/real Python tests and exact draft identity | **Open:** actual approved API/activation/durable manifest-attempt-receipt execution and source-image permission adoption |
| GF-M13 meaningful collected tests/registered experiments; zero collection fails | Existing nonempty quant/evaluation/API discovery;65quant +7evaluation +9adapter tests here | Local collection verified; hosted same-head collection must be read back, no shared CI edit |
| Every attempt shared result envelope; criteria/metrics/baseline/limits and retry history | Old corpus/native receipts retained; new diagnostic stays not_run and private preparation issues no receipt | **Open:** owner shared result/attempt adoption and durable retry/crash evidence; no fabricated passed full experiment |
| Numerical PR invariants; broader registered/release work and bounds | Fourteen new model tests, two new evaluation tests, nine new adapter tests; existing image/metadata tests preserved | Bounded conformance implemented; representative independent preregistered empirical/reviewer evaluation remains unavailable |
| Shared UI availability/failures and evidence links | Existing planned catalogue retained; this handoff links exact versions, results and failures | **Open:** authorized model-specific workflow and review/export after S01 dispatch; no runnable UI invented |

Full model coverage still needs approved representative LC/BL/invoice/inspection/shipping scans with independently authored page/field/entity/discrepancy labels, a frozen split/cutoff/baseline/acceptance protocol before final access, qualified reviewer decisions/workload, and the owner execution path. Synthetic conformance cannot close those criteria. Historical `_models` marketing accuracy/GA labels are not measured evidence or experiment thresholds.

## Reproduction and actual checks

From repository root, with the pinned dependency environments:

```sh
PYTHONPATH=platform/services/quant-engine python -m unittest discover -s platform/services/quant-engine/tests -p 'test_trade_doc*.py'
python -m unittest discover -s platform/evaluation/tests -p 'test_gfm13*.py'
GEFI_TEST_PYTHON=/absolute/python3.12 pnpm --dir platform/apps/api exec vitest run src/trade-document-review.test.ts
pnpm --dir platform/apps/api typecheck
python platform/evaluation/gfm13_composed_review_reference.py
```

To retain actual prepared fixture bytes, set `GEFI_TRADE_EVIDENCE_DIR` to a writable evidence directory for the adapter test. Canonical CI already discovers the new files; S02 should verify unique method counts on the published head. A missing Python runtime fails the adapter gate, with no skip/fallback.

Actual results:65quant tests (14new),7evaluation tests (2new),9adapter tests (9new), all passed, no skips. Shared dataset/manifest tests are a separately retained run, not added to those counts. API typecheck passed without overriding its configured root. Original quant/evaluation tests include byte-preservation checks on the earlier records. Fixture/setup failures are retained in `retained-failures.md`; no test or protection gate was weakened.
