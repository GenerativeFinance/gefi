# Saved tax-rule applicability, revision and evidence context

Refs #129. Current-main base66257460; supported classifier
`tax-residency-1.0.0`. New versioned model-local wrapper
`tax-saved-rule-context-1.0.0`. Registration/fixed inputs committed at
`90cc8102` before execution; tested implementation
`af197d95e5513d45c30f2f8fce84f25fff3c5dcb`. Later commit appends evidence/docs only.

#390, #396 and #412 are merged and remain unchanged. Separate boundary matrix
#854 was verified open at `d798d25782bf82a4aa7533c4b5f7454e09c6dc39`; none of its
code, frozen inputs, expected tables, attempts or practitioner gates are imported,
changed or re-scored here. This is a saved-context lifecycle slice, not another
day-count boundary matrix or expert legal evaluation.

## Supported saved-result behavior

`save_tax_result(configuration, rule_source)` calls the unchanged v1 classifier
and retains the exact selected rule, full configuration and original result. It
identifies:

- Applicability date = the existing **assessment asOfDate**; explicitly not an
  inference about historical law applicable to the travel-period days.
- Selected ruleSet id/version, full body, inclusive effective dates, and supplied
  rule-source document/revision/publication date/paragraph references.
- Complete supplied evidence, source IDs and recorded dates. Facts used by the
  trace are distinct from available-but-unused and withheld evidence. Null facts
  and named missing questions remain in the original configuration/result.
- Original trace, withholding and abstention, configuration/source/evidence
  fingerprints, and full saved-result identity. Existing model-local metadata
  serialization is reused with an explicit payload wrapper; no new shared wire
  serializer, source authorization or mutable ledger is introduced.

The pack's supplied publication date must be at or before the assessment date.
This model-local source-availability guard complements the existing core's
rule-effective interval check; it does not authenticate publication or establish
which jurisdiction/treaty pack an institution is authorized to use.

`read_saved_tax_result` verifies the trusted selected result identity by replaying
its own old configuration and rule source. A separately supplied current context
can flag a later amendment, future-effective rule or changed rule body. It cannot
replace the saved rule, fact payload, date, outcome, trace or source identity.
Changing only the version label or reusing a version with a different body cannot
make the old context change. A new assessment produces a distinct saved identity.
Replays require the pinned classifier implementation; a future code upgrade must
retain the original runtime or fail closed rather than reinterpret a saved result.

These are **synthetic** saved records. No actual practitioner review or production
receipt is fabricated. `reviewStatus:unreviewed`, `practitionerSignOff:not_performed`
and `reportability:not_assessed` remain explicit. Residency indications do not
supply CRS/FATCA or other reporting categories.

## Fixed inputs and actual results

Fictional AA/BB pack, hypothetical assessment dates in2027/2028. These are fixture
as-of/publication/effective dates, not execution timestamps or actual tax rules.
The execution timestamp/environment are separately retained in receipt.json.

| Case | Pack context | Actual result |
|---|---|---|
| Saved original |v1 /revision-1, published2027-01-10, effective2020-01-01..2030-12-31, assessment2027-02-01 |resident indication AA;183AA/182BB days, thresholds183/183; reportability not_assessed |
| New assessment after amendment |v2 /revision-2, published2027-03-01, asserts effective2027-01-01; new assessment2027-03-02 |not_resident_in_declared_jurisdictions under supplied184/183 thresholds; distinct saved ID; reportability not_assessed |
| Future-effective rule at old date |future-v3, published2027-01-20 but effective2028-01-01 |actual core refusal RULE_SET_NOT_EFFECTIVE, field asOfDate |
| Later amendment at old assessment |v2 asserts retroactive January effect but published March1 after old February1 assessment |RULE_PACK_NOT_AVAILABLE_AT_ASOF, field ruleSource.publishedOn, before classification |

Independent fixed calendar counts:2026 Jan1..Jul2 inclusive183AA days; Jul3..Dec31
182BB days;365 total, no uncovered day. These expected arithmetic values and
outcomes were committed before execution. There is no train/holdout split,
statistical/real-world accuracy or independent expert-labelled sample here.

A home declaration recorded2027-02-15 is preserved as supplied but withheld at the
old assessment; it is not marked used or observed by the trace. At the later
assessment it is available but still unused, because neither day-count test is
met and a treaty tie-breaker is not consulted. The source is not silently dropped,
backdated, or promoted to independently verified evidence.

Reopening the original after either hint retains the exact v1/February context,
its183/182 counts, supplied travel sources, withheld home declaration and original
trace. Current-rule comparison is explicitly `appliedToSavedResult:false` and
requires independent reassessment when the supplied context differs. A changed
indication under v2 does not revoke or relabel the archived v1 indication.

## Executed checks and artifacts

Canonical normal `platform/ci/run.py::run_python_suite` on Python3.12.14/macOS:

- Quant `test_tax*.py`:43collected/passed,0failed/skipped (33original +10new).
- Evaluation `test_tax_saved_rule_context.py`:2collected/passed,0failed/skipped.
- 45distinct methods total,12new/33preserved. This is not the count of #854's
  separate47-method boundary-matrix run; no aggregate of repeated tests is claimed.
- Four fixed cases:2computed saved results,2actual typed refusals. All6registered
  zero-threshold context/reopen/future/amendment/evidence/reportability gates pass.
- Mutations of selected identity, revision/date/body/facts/trace/reportability,
  unrelated source context, reused versions, unsupported source scope and claimed
  sign-off are rejected or retained as unapplied hints. Missing decisive evidence
  stays insufficient_information and never generates reportability.
- No UI/API changes: browser tests not run. No runtime deployment, CPU/RSS/cost,
  permission enforcement, practitioner assessment or source-authenticity measured.

Registered-study placement (GF-M16): the protocol is
`protocols/gfm16-saved-rule-context-v1.json` and the attempt is under
`results/gfm16-saved-rule-context/attempt-1/`, so study discovery
(`ci/registered-studies.mts`) derives experiment `GF-M16` from the file name.
Both were recorded as `protocols/tax-saved-rule-context-v1.json` and
`results/tax-saved-rule-context-v1/attempt-1/`; they were moved without changing
a byte, so the protocol digest `8b279fb2...` pinned by receipt.json and
validation.json still identifies the protocol, and those two files keep the
recorded path. The collector's only change is that path, so its current digest
differs from the `deca66ae...` validation.json pinned at the tested revision.
The attempt is a directory of fixed conformance checks with no pass/fail status,
so discovery lists the study with no attempt outcome, as it does for
`gfm16-boundary-matrix`.

result.json
retains both saved records, exact original/amended/future-hint readbacks, actual
refusal stages and observations. receipt.json records clean committed execution
source/environment; validation.json pins14source/input/test/collector files. Raw
counted-test logs retained; index.json hashes files except itself. All prior
source files and the separate boundary PR remain unchanged.

## Replay from repository root

```sh
# Clean committed source and a nonexistent output directory required; no overwrite.
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
 python3 -m tax_saved_rule_context --out /tmp/tax-saved-context-replay-new
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
 python3 -m unittest discover -s platform/services/quant-engine/tests -p 'test_tax*.py' -v
PYTHONPATH=platform/evaluation:platform/services/quant-engine \
 python3 -m unittest discover -s platform/evaluation/tests -p test_tax_saved_rule_context_study.py -v
```

Actual counted worker invocation, once per folder/pattern (see logs for methods):

```python
import sys
sys.path.insert(0, 'platform/ci')
import run
code, counts = run.run_python_suite(
    run.ROOT / 'services/quant-engine/tests', 'test_tax*.py',
    extra_paths=(run.ROOT / 'services/quant-engine', run.ROOT / 'evaluation'))
assert counts == {'collected':43, 'passed':43, 'failed':0, 'skipped':0}
assert code == 0
```

For the second call use evaluation/tests, pattern test_tax_saved_rule_context_study.py
and counts2. No boundary generator is invoked to score a new matrix or derive
expected labels; original collected regression methods remain intact.

## #129 original acceptance and exact owner handoff

| Criterion | Observed scope / remaining gate |
|---|---|
| Version/schema/units/date/missingness | Existing v1 classifier unchanged; model-local saved-rule wrapper declares revision, assessment-date semantics, publication/effective distinction and supplied/used/withheld evidence. Approved jurisdiction/treaty pack semantics and registry declaration remain owners' work. |
| Authorized versions/snapshots/artifacts | Exact public synthetic context is replayable, source/config/result IDs pinned. No source rights, authenticated pack publication, current authorization, actual project output receipt or durable execution. S01 must bind those. |
| Meaningful GF-M16 checks | Existing33tests retained;12new context methods/four fixed cases executed. #854 remains separate/unmodified; qualified independent case/trace labels and expert review remain outstanding. Hosted collection pending for this PR. |
| Shared envelope/attempt preservation | New conformance artifact is not a fabricated admitted experiment or signed practitioner report. Existing attempts remain with their owners. S01/S02 durable input/model/config/evidence/attempt/retry/result admission is required. |
| CI/statistical tiers | Normal counted worker passed, no shared CI edits; S02 owns hosted collection/promotion. No statistical/holdout legal-accuracy result. |
| Genuine UI/failure/evidence | Saved-context helper has actual rejection/readback states, docs and evidence. No UI or runtime route enabled; S03 presentation and S01 approved current-authorized operations remain. |

S01/S02 should review a source descriptor binding document identity/revision,
publication/availability date, selected rule-body digest, applicability semantics
and supplied references to the approved immutable rule pack. They must authorize
all retained evidence, including unused/withheld raw facts, before storage or
readback; this research helper does not grant disclosure rights. Persist saved
results immutably, preserve old code/config/source, require trusted selected IDs,
and create distinct current assessments/reviews instead of overwriting history.
A checksum alone does not establish permissions, authenticity or professional
approval. Actual travel evidence, tie/treaty applicability, practitioner sign-off,
competing-source adjudication and production reportability remain unassessed.
#129 stays open. FZKML and live execution excluded.

The evaluation test is now `test_tax_saved_rule_context_study.py` (bytes unchanged). It shared its file name with the quant-engine test, and whole-directory discovery of `evaluation/tests` refuses two modules of one name once the quant-engine tests are importable. The retained `validation.json` and `evaluation-tests.txt` keep the original name as recorded.
