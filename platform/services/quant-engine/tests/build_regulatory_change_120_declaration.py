"""The declaration of regulatory-change-1.2.0 (#130). The earlier versions have none, so this one is complete in itself.

Run from anywhere: python3 platform/services/quant-engine/tests/build_regulatory_change_120_declaration.py
"""
from copy import deepcopy
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import DATE, DRAFT, NULL, REPRESENTATION, pin, record, text  # noqa: E402
from build_owner_decision_declarations import ACCOUNTABILITY  # noqa: E402
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, producer, revised  # noqa: E402
from gefi_quant import regulatory_change_120  # noqa: E402
from gefi_quant.regulatory_change import STATUSES  # noqa: E402

VERSION = regulatory_change_120.VERSION
STUDY = 'services/quant-engine/tests/reference_studies/regulatory-change-120-2026-12-29-inputs.json'

ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_-]{1,128}$'}
LABEL = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
DIGEST = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
PASSAGE = {'type': 'string', 'minLength': 1, 'maxLength': 20000}
STATUS, FLAG = {'enum': list(STATUSES)}, {'type': 'boolean'}


def either(*forms):
    return {'oneOf': list(forms)}


def rows(items, low, high):
    return {'type': 'array', 'minItems': low, 'maxItems': high, 'items': items}


def snapshot(status, **dates):
    return record({'snapshotId': ID, 'documentVersion': LABEL, 'retrievedAt': DATE, 'status': status, 'publicationDate': DATE, 'adoptionDate': either(DATE, NULL),
                   'effectiveDate': either(DATE, NULL), 'passages': rows(record({'id': ID, 'text': PASSAGE}), 1, 2000), **dates})


SNAPSHOT = either(snapshot({'const': 'consultation'}, adoptionDate=NULL), snapshot({'enum': [s for s in STATUSES if s != 'consultation']}))
OBLIGATION = {'obligationId': ID, 'passageId': ID, 'policyId': ID}
INPUT = record({
    'sourceId': ID, 'jurisdiction': ID, 'asOfDate': DATE, 'predecessor': either(SNAPSHOT, NULL), 'current': SNAPSHOT,
    'obligationCatalogue': record({'version': LABEL, 'entries': rows(record({**OBLIGATION, 'policyOwner': ID}), 0, 5000)}),
    'emittedEventKeys': {**rows(DIGEST, 0, 50_000), 'uniqueItems': True}, 'requestedAssurance': {'enum': ['none', 'proof_required']}})

META = {'model': {'const': 'GF-M17'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': DIGEST, 'experimentStatus': {'const': 'not_run'},
        'assurance': {'const': 'unsupported_complete_workload'}, 'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}


def event(kind, before, after, **more):
    return record({'eventKey': DIGEST, 'kind': kind if isinstance(kind, dict) else {'const': kind}, 'subject': ID, 'before': before, 'after': after, **more})


NO_ACTION = {'policyAction': {'const': 'no_policy_update_required_withdrawn'}}
PASSAGES = [event(kind, before, after, passageId=ID, **texts) for kind, before, after, texts in (
    ('passage_added', NULL, DIGEST, {'afterText': PASSAGE}), ('passage_removed', DIGEST, NULL, {'beforeText': PASSAGE}), ('passage_modified', DIGEST, DIGEST, {'beforeText': PASSAGE, 'afterText': PASSAGE}))]
EVENT = either(
    *PASSAGES, *(record({**form['properties'], **NO_ACTION}) for form in PASSAGES),
    event('passage_renumbered', ID, ID, passageId=ID, previousPassageId=ID, substantive={'const': False}),
    event('status_changed', STATUS, STATUS),
    event({'enum': ['publication_date_changed', 'adoption_date_changed']}, either(DATE, NULL), either(DATE, NULL), critical={'const': False}),
    event('effective_date_changed', either(DATE, NULL), either(DATE, NULL), critical={'const': True}))
REVIEW = {'assignee': ID, 'policyId': ID, 'obligationId': ID, 'eventKey': DIGEST, 'passageId': ID, 'applicability': {'const': regulatory_change_120.CONFIRM}}
CATALOGUE = {'assignee': {'const': regulatory_change_120.OWNER}, 'eventKey': DIGEST, 'passageId': ID, 'applicability': {'const': 'unassessed'}}
TASK = either(
    record({'kind': {'const': 'policy_review'}, 'reason': {'enum': ['text_changed', 'became_final', 'effective_date_changed', 'rule_no_longer_applies']}, **REVIEW}),
    record({'kind': {'const': 'monitor_consultation'}, 'reason': {'const': 'text_changed'}, **REVIEW}),
    record({'kind': {'const': 'map_change_to_obligations'}, 'previousPassageId': NULL, **CATALOGUE}),
    record({'kind': {'const': 'update_obligation_passage'}, 'previousPassageId': ID, **CATALOGUE}))
OUTPUT = either(
    record({**META, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
    record({**META, 'computationStatus': {'const': 'computed'}, 'sourceId': ID, 'jurisdiction': ID, 'documentVersion': LABEL, 'status': STATUS,
            'dates': record({'publicationDate': DATE, 'adoptionDate': either(DATE, NULL), 'effectiveDate': either(DATE, NULL)}),
            'dateFindings': rows({'enum': ['effective_before_adoption', 'withdrawn_with_effective_date', 'adopted_without_effective_date']}, 0, 2),
            'daysUntilEffective': either({'type': 'integer', 'minimum': -4_000_000, 'maximum': 4_000_000}, NULL),
            'comparison': {'enum': ['initial_capture', 'predecessor_compared']}, 'obligationCatalogueVersion': LABEL,
            'events': rows(EVENT, 0, 4004), 'suppressedDuplicateEventKeys': rows(DIGEST, 0, 4004), 'reviewTasks': rows(TASK, 0, 20_000),
            'summaryText': {'const': 'not_generated'}, 'legalApplicability': {'const': 'human_confirmation_required'},
            'documentFindings': rows({'const': 'changed_without_new_version'}, 0, 1), 'passagesWithoutObligation': rows(ID, 0, 2000), 'obligationsWithoutPassage': rows(record(OBLIGATION), 0, 5000)}))


def build():
    scope = ('Two versions of one supplied document compared passage by passage, with a review task for every listed obligation that a change can touch. '
             'A draft that becomes final, a final rule that ends and a new effective date also ask for a review.')
    request = next(case['input'] for case in json.loads((DECLARATIONS.parents[2] / STUDY).read_text())['cases'] if case['id'] == 'draft_becomes_final_with_a_new_text')
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-regulatory-change-summariser', 'experimentId': 'GF-M17', 'issue': 130, **deepcopy(ACCOUNTABILITY),
        'producer': producer('regulatory_change_120', VERSION, 'regulatory_change'),
        'evidence': {'revised': revised(['test_regulatory_change_120.py'], scope), 'independentInputs': pin(STUDY), 'productAvailability': 'planned'},
        'capability': 'deterministic', 'operationScope': 'one_document_two_versions_supplied_obligations_no_legal_advice',
        'units': {
            'daysUntilEffective': 'Calendar days from asOfDate to the effective date. A negative number means that the date has passed.',
            'before_after': 'For the text of a passage, the SHA-256 digest of its UTF-8 bytes. For a status or a date, the value itself. For a new number, the two ids.'},
        'horizon': {'comparison': 'The current version against the version that is supplied as its predecessor. Versions in between are not seen.'},
        'rounding': {'none': 'Nothing is measured or rounded.'},
        'missingValues': {
            'predecessor': 'Without a predecessor every passage counts as added, and no status or date counts as changed.',
            'dates': 'A date that is not known is null. A final rule without an effective date is named in dateFindings, and daysUntilEffective is null.',
            'obligations': 'A passage without an obligation is listed in passagesWithoutObligation, and an obligation that points to no passage in obligationsWithoutPassage. None is dropped in silence.'},
        'permittedUse': ['Find what changed between two versions of a rule and whom to ask, for internal preparation of a review.'],
        'limitations': [
            scope,
            'This is no legal advice. The model does not decide whether a rule applies, and a person must confirm every task.',
            'It compares letters and not meaning. A new comma counts as a change, and it does not say whether a change matters.',
            'It does not read or find documents. A change in a version that is not supplied is not seen.',
            'A new effective date of a draft is recorded and creates no task.',
            'A change that is made, undone and made again under one version name has the same key as the first and is suppressed. documentFindings reports a change without a new version name.',
            'That a change of the whole document asks for a review of every obligation is a rule of this version.', NOT_ACTIVATED],
        'proof': 'unsupported_complete_workload',
        'runtimeValidation': [
            'Closed schemas define shapes. The producer enforces real dates and their order, unique passages and obligations, and that a withdrawn or replaced document does not become a draft again.'],
        'errors': {
            'representation': REPRESENTATION,
            'sharedCodes': ['ASSURANCE_POLICY', 'INPUT_FIELDS', 'INVALID_DATE', 'INVALID_ID', 'INVALID_JSON_INPUT'],
            'documentCodes': ['ADOPTION_BEFORE_PUBLICATION', 'CONSULTATION_HAS_NO_ADOPTION', 'DOCUMENT_STATUS', 'DUPLICATE_OBLIGATION', 'EMITTED_KEYS', 'PASSAGE_LIMIT', 'PASSAGE_TERMS',
                              'PUBLICATION_AFTER_RETRIEVAL', 'SNAPSHOT_AFTER_ASOF', 'SNAPSHOT_ORDER', 'STATUS_REGRESSION']},
        'inputSchema': {'$schema': DRAFT, **INPUT}, 'outputSchema': {'$schema': DRAFT, **OUTPUT}}
    return declaration, {'scope': f'Observed {VERSION} output on a synthetic case of its reference study. Not an independent oracle.',
                         'input': request, 'output': regulatory_change_120.regulatory_change(deepcopy(request))}


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
