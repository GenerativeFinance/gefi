"""The declaration of esg-materiality-1.2.0 (#131). The earlier versions have none, so this one is complete in itself.

Run from anywhere: python3 platform/services/quant-engine/tests/build_esg_materiality_120_declaration.py
"""
from copy import deepcopy
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import DATE, DRAFT, NULL, REPRESENTATION, pin, ratio, record, text  # noqa: E402
from build_owner_decision_declarations import ACCOUNTABILITY  # noqa: E402
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, producer, revised  # noqa: E402
from gefi_quant import esg_materiality_120  # noqa: E402
from gefi_quant.esg_materiality import AXES, RULES  # noqa: E402

VERSION = esg_materiality_120.VERSION
STUDY = 'services/quant-engine/tests/reference_studies/esg-materiality-120-2026-12-29-inputs.json'

ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_-]{1,128}$'}
LABEL = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
NUMBER = {'type': 'string', 'pattern': r'^-?(0|[1-9][0-9]{0,6})(\.[0-9]{1,12})?$'}
ABOVE_ZERO = {'type': 'string', 'pattern': r'^(?!0(\.0+)?$)(0|[1-9][0-9]{0,6})(\.[0-9]{1,12})?$'}
WEIGHT = {'type': 'string', 'pattern': r'^(0(\.[0-9]{1,12})?|1(\.0{1,12})?)$'}
DELTA = {'type': 'string', 'pattern': r'^0\.(?!0+$)[0-9]{1,12}$'}
DIGEST = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
AXIS, DIRECTION = {'enum': list(AXES)}, {'enum': ['increase', 'decrease']}


def whole(low, high):
    return {'type': 'integer', 'minimum': low, 'maximum': high}


def either(*forms):
    return {'oneOf': list(forms)}


def rows(items, low, high):
    return {'type': 'array', 'minItems': low, 'maxItems': high, 'items': items}


def by_topic(value):
    return {'type': 'object', 'additionalProperties': False, 'patternProperties': {ID['pattern']: value}}


def evidence(kind, **values):
    return record({'id': ID, 'topic': ID, 'axis': AXIS, 'kind': {'const': kind}, 'sourceId': ID, 'date': DATE, 'metric': ID, 'value': NULL, 'unit': NULL, 'claimDirection': NULL, **values})


SCALE = whole(1, 100)
BOUNDARY = record({'entityId': ID, 'industry': ID, 'periodStart': DATE, 'periodEnd': DATE})
TERMS = {'id': ID, 'version': LABEL, 'scaleMax': SCALE, 'materialityThreshold': whole(0, 100), 'combination': {'enum': list(RULES)}}
INPUT = record({
    'taxonomy': record({'id': ID, 'version': LABEL,
                        'topics': rows(record({'id': ID, 'industries': rows({'type': 'string', 'pattern': r'^(\*|[A-Za-z0-9_-]{1,128})$'}, 1, 500)}), 1, 500),
                        'metrics': rows(record({'id': ID, 'topic': ID, 'canonicalUnit': ID}), 0, 2000)}),
    'framework': either(record({**TERMS, 'weights': record({axis: WEIGHT for axis in AXES}), 'sensitivityDelta': DELTA}), record({**TERMS, 'weights': NULL, 'sensitivityDelta': NULL})),
    'boundary': BOUNDARY,
    'unitConversions': rows(record({'from': ID, 'to': ID, 'factor': ABOVE_ZERO}), 0, 500),
    # A record about a topic of another industry, or outside the period, is left out before its value is read.
    'evidence': rows(either(evidence('statement', metric=NULL), evidence('measurement', value=NUMBER, unit=ID), evidence('claim', claimDirection=DIRECTION)), 0, 5000),
    'assessments': rows(record({'topic': ID, 'axis': AXIS, 'reviewer': ID, 'score': whole(0, 100), 'evidenceIds': rows(ID, 1, 500)}), 0, 5000),
    'requestedAssurance': {'enum': ['none', 'proof_required']}})

META = {'model': {'const': 'GF-M18'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': DIGEST, 'experimentStatus': {'const': 'not_run'},
        'assurance': {'const': 'unsupported_complete_workload'}, 'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}
SHARE, VALUE = ratio('nonnegative'), ratio('signed')
NOT_CONCLUSIVE = {'const': 'evidence_backed_inconsistency_not_conclusive'}
SIDE = either(
    record({'status': {'const': 'insufficient_evidence'}, 'score': NULL, 'material': NULL, 'evidenceIds': rows(ID, 0, 0)}),
    record({'status': {'const': 'awaiting_review'}, 'score': NULL, 'material': NULL, 'evidenceIds': rows(ID, 1, 5000)}),
    record({'status': {'const': 'assessed'}, 'score': SHARE, 'material': {'type': 'boolean'}, 'reviewerScores': by_topic(whole(0, 100)), 'evidenceIds': rows(ID, 1, 5000)}))
OUTCOMES = [({'const': word}, {'const': value}) for word, value in (('material', True), ('not_material', False))] + [({'const': 'undetermined'}, NULL)]
FLAG = either(
    record({'kind': {'const': 'conflicting_measurements'}, 'metric': ID, 'evidenceIds': rows(ID, 2, 2), 'values': rows(VALUE, 2, 2), 'unit': ID, 'status': NOT_CONCLUSIVE, 'sameSource': {'type': 'boolean'}}),
    record({'kind': {'const': 'claim_without_measurement_trend'}, 'evidenceIds': rows(ID, 1, 1), 'metric': ID, 'status': {'const': 'unverifiable_claim_not_conclusive'}}),
    record({'kind': {'const': 'claim_trend_ambiguous_conflicting_measurements'}, 'metric': ID, 'evidenceIds': rows(ID, 4, 5001), 'claimed': DIRECTION,
            'measured': rows({'enum': ['decrease', 'increase', 'unchanged']}, 2, 3), 'status': NOT_CONCLUSIVE}),
    record({'kind': {'const': 'claim_measurement_inconsistency'}, 'metric': ID, 'evidenceIds': rows(ID, 3, 5001), 'claimed': DIRECTION,
            'measured': {'enum': ['decrease', 'increase', 'unchanged']}, 'status': NOT_CONCLUSIVE}))
OUTPUT = either(
    record({**META, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
    record({**META, 'computationStatus': {'const': 'computed'}, 'taxonomy': record({'id': ID, 'version': LABEL}), 'framework': record(TERMS), 'boundary': BOUNDARY,
            'applicableTopics': rows(ID, 0, 500),
            'topics': rows(either(*(record({'topic': ID, 'financial': SIDE, 'impact': SIDE, 'material': value, 'determination': word}) for word, value in OUTCOMES)), 0, 500),
            'sourceCoverage': record({axis: either(SHARE, NULL) for axis in AXES}),
            'interReviewerAgreement': rows(record({'reviewers': rows(ID, 2, 2), 'items': whole(1, 1000), 'exactAgreement': SHARE, 'cohenKappa': either(VALUE, NULL)}), 0, 20_000),
            'flags': rows(FLAG, 0, 100_000), 'unitErrors': rows(record({'evidenceId': ID, 'unit': ID, 'canonicalUnit': ID}), 0, 5000),
            'excludedEvidence': rows(record({'evidenceId': ID, 'reason': {'enum': ['topic_not_applicable_to_industry', 'outside_reporting_boundary', 'unit_inconsistent']}}), 0, 5000),
            'compositeScore': either(record({'weights': record({axis: SHARE for axis in AXES}), 'scores': by_topic(SHARE), 'ranks': by_topic(whole(1, 500)), 'excludedTopics': rows(ID, 0, 500),
                                             'sensitivity': rows(record({'financialWeight': SHARE, 'rankChanges': by_topic({'type': 'integer', 'minimum': -499, 'maximum': 499}),
                                                                         'maxAbsoluteRankShift': whole(0, 499)}), 0, 2),
                                             'interpretation': {'const': 'framework_dependent_not_objective'}}), NULL),
            'certification': {'const': 'not_established'}}))


def build():
    scope = ('For each topic of a supplied framework, whether reviewers found it important for the money of a company and for people and nature, with the evidence they cite. '
             'Missing evidence never counts as unimportant, and equal topics share a rank.')
    request = next(case['input'] for case in json.loads((DECLARATIONS.parents[2] / STUDY).read_text())['cases'] if case['id'] == 'two_topics_with_equal_scores')
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-esg-materiality-scorer', 'experimentId': 'GF-M18', 'issue': 131, **deepcopy(ACCOUNTABILITY),
        'producer': producer('esg_materiality_120', VERSION, 'esg_materiality'),
        'evidence': {'revised': revised(['test_esg_materiality_120.py'], scope), 'independentInputs': pin(STUDY), 'productAvailability': 'planned'},
        'capability': 'deterministic', 'operationScope': 'one_entity_one_period_supplied_framework_and_reviews_no_certification',
        'units': {
            'score': 'Points from 0 to scaleMax. The score of a side is the median of its reviewers, as an exact fraction.',
            'composite': 'The two sides weighted by the framework, in the same points. The weights add up to 1.',
            'rank': '1 plus the number of topics with a higher weighted score, so equal topics share a rank.',
            'measurements': 'Values are converted to the canonical unit of the taxonomy with supplied factors only: a value in the unit from times factor gives the unit to.',
            'shares': 'sourceCoverage and exactAgreement are exact fractions from 0 to 1. cohenKappa is at most 1 and can be below 0.'},
        'horizon': {
            'period': 'Evidence dated from periodStart to periodEnd counts, both days included. Everything else is listed in excludedEvidence.',
            'trend': 'A claim is compared with the first and the last measured day of the period, also when the claim was made in between.'},
        'rounding': {'exact': 'Every number is an exact fraction. Nothing is rounded.'},
        'missingValues': {
            'side': 'A side without evidence is insufficient_evidence, and one with evidence but no review awaiting_review. Neither has a score.',
            'topic': 'The rule of the framework combines true, false and unknown. A topic is undetermined if the unknown side could change the answer, and never unimportant for lack of evidence.',
            'composite': 'A topic without a score on both sides has no weighted score and no rank, and is named in excludedTopics.',
            'agreement': 'cohenKappa is null if both reviewers gave one and the same score to everything, because agreement by chance is then certain.',
            'inputs': 'A value in a unit that nothing converts is left out and reported. Missing fields and repeated conversions are errors, never filled.'},
        'permittedUse': ['Organise the evidence and the reviews of one company under a chosen framework, for research and internal discussion.'],
        'limitations': [
            scope,
            'The scores come from reviewers. The model does not judge a topic and does not read documents.',
            'Another framework, threshold or weight gives another answer. No score is true independently of the framework.',
            'A flag says that supplied values contradict each other. It does not say which one is right, and it is no finding of greenwashing.',
            'That equal topics share a rank, and that a source can contradict itself, are rules of this version.',
            'This is no sustainability report, no assurance and no statement about a legal reporting duty.', NOT_ACTIVATED],
        'proof': 'unsupported_complete_workload',
        'runtimeValidation': [
            'Closed schemas define shapes. The producer enforces real dates, weights that add up to 1, a threshold and scores within the scale, metrics of the right topic, unique ids, and that a score cites evidence of its own topic and side.'],
        'errors': {
            'representation': REPRESENTATION,
            'sharedCodes': ['ASSURANCE_POLICY', 'DECIMAL_RANGE', 'INPUT_FIELDS', 'INVALID_DATE', 'INVALID_DECIMAL', 'INVALID_ID', 'INVALID_INTEGER', 'INVALID_JSON_INPUT', 'INVALID_PERIOD'],
            'assessmentCodes': ['ASSESSMENT_EVIDENCE_MISMATCH', 'ASSESSMENT_EVIDENCE_REQUIRED', 'ASSESSMENT_SCOPE', 'CLAIM_TERMS', 'COMBINATION_RULE', 'CONVERSION_FACTOR', 'DUPLICATE_ASSESSMENT', 'DUPLICATE_CONVERSION',
                                'DUPLICATE_TOPIC', 'EVIDENCE_TERMS', 'MEASUREMENT_TERMS', 'METRIC_NOT_IN_TAXONOMY', 'METRIC_TERMS', 'SENSITIVITY_DELTA', 'SENSITIVITY_WITHOUT_WEIGHTS', 'STATEMENT_TERMS', 'WEIGHTS_SUM']},
        'inputSchema': {'$schema': DRAFT, **INPUT}, 'outputSchema': {'$schema': DRAFT, **OUTPUT}}
    return declaration, {'scope': f'Observed {VERSION} output on a synthetic case of its reference study. Not an independent oracle.',
                         'input': request, 'output': esg_materiality_120.esg_materiality(deepcopy(request))}


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
