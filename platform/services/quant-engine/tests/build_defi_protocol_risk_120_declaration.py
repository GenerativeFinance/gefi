"""The declaration of defi-protocol-risk-1.2.0 (#199). The earlier versions have none, so this one is complete in itself.

Run from anywhere: python3 platform/services/quant-engine/tests/build_defi_protocol_risk_120_declaration.py
"""
from copy import deepcopy
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_deal_model_declarations import CURRENCY, DATE, DRAFT, NULL, REPRESENTATION, pin, ratio, record, text  # noqa: E402
from build_owner_decision_declarations import ACCOUNTABILITY  # noqa: E402
from build_s11_version_declarations import DECLARATIONS, NOT_ACTIVATED, producer, revised  # noqa: E402
from gefi_quant import defi_protocol_risk_120  # noqa: E402
from gefi_quant.defi_protocol_risk import DEPENDENCY_KINDS, DIMENSIONS, INCIDENT_KINDS, ORACLES, TIERS, UPGRADEABILITY  # noqa: E402

VERSION = defi_protocol_risk_120.VERSION
STUDY = 'services/quant-engine/tests/reference_studies/defi-protocol-risk-120-2026-12-29-inputs.json'

ID = {'type': 'string', 'pattern': '^[A-Za-z0-9_.:-]{1,128}$'}
NOT_NEGATIVE = {'type': 'string', 'pattern': '^(0|[1-9][0-9]{0,18})$'}
TOTAL = {'type': 'string', 'pattern': '^(0|[1-9][0-9]{0,20})$'}
ABOVE_ZERO = {'type': 'string', 'pattern': '^[1-9][0-9]{0,18}$'}
QUANTITY = {'type': 'string', 'pattern': r'^(0|[1-9][0-9]{0,15})(\.[0-9]{1,18})?$'}
ADDRESS = {'type': 'string', 'pattern': '^0x[0-9a-f]{40}$'}
DIGEST = {'type': 'string', 'pattern': '^[a-f0-9]{64}$'}
FLAG = {'type': 'boolean'}
TIER = {'enum': list(TIERS)}


def whole(low, high):
    return {'type': 'integer', 'minimum': low, 'maximum': high}


def either(*forms):
    return {'oneOf': list(forms)}


def rows(items, low, high):
    return {'type': 'array', 'minItems': low, 'maxItems': high, 'items': items}


def named(values):
    return record({key: {'const': value} for key, value in values.items()})


PPM, SECONDS, SHARE = whole(1, 1_000_000), whole(0, 365 * 86400), ratio('nonnegative')
FINDINGS = record({key: whole(0, 10_000) for key in ('critical', 'high', 'medium')})
CURRENCY_FIELDS = {'currency': CURRENCY, 'minorDigits': whole(0, 6)}
INPUT = record({
    'protocolId': ID, 'chain': {'enum': ['ethereum', 'polygon', 'arbitrum']}, 'asOfDate': DATE,
    'contracts': rows(record({'address': ADDRESS, 'role': ID, 'codeHash': DIGEST}), 1, 50),
    'assessments': rows(record({'assessmentId': ID, 'kind': {'enum': ['external_audit', 'internal_review']}, 'reviewerId': ID, 'completedOn': DATE,
                                'scope': rows(record({'address': ADDRESS, 'codeHash': DIGEST}), 1, 50), 'openFindings': FINDINGS, 'sourceId': ID}), 0, 100),
    'upgrades': rows(record({'address': ADDRESS, 'fromCodeHash': DIGEST, 'toCodeHash': DIGEST, 'executedOn': DATE, 'sourceId': ID}), 0, 200),
    'governance': either(record({'upgradeability': {'enum': list(UPGRADEABILITY)}, 'timelockSeconds': SECONDS, 'multisigThreshold': whole(0, 100), 'multisigSigners': whole(0, 100),
                                 'pauseAuthority': FLAG, 'sourceId': ID}), NULL),
    'oracle': either(record({'design': {'enum': list(ORACLES)}, 'twapSeconds': whole(0, 7 * 86400), 'independentSources': whole(0, 100), 'stalenessGuard': FLAG, 'sourceId': ID}), NULL),
    'incidents': either(rows(record({'incidentId': ID, 'date': DATE, 'kind': {'enum': list(INCIDENT_KINDS)}, 'lossMinor': NOT_NEGATIVE, 'recoveredMinor': NOT_NEGATIVE,
                                     'rootCauseFixed': FLAG, 'sourceId': ID}), 0, 200), NULL),
    'dependencies': either(rows(record({'dependencyId': ID, 'kind': {'enum': list(DEPENDENCY_KINDS)}, 'exposureMinor': NOT_NEGATIVE}), 0, 100), NULL),
    'stress': either(record({**CURRENCY_FIELDS, 'tvlMinor': ABOVE_ZERO,
                             'positions': rows(record({'positionId': ID, 'collateralUnits': QUANTITY, 'collateralPriceMinor': NOT_NEGATIVE, 'debtMinor': NOT_NEGATIVE, 'liquidationThresholdPpm': PPM}), 1, 1000),
                             'scenarios': rows(record({'scenarioId': ID, 'priceShockPpm': whole(0, 1_000_000)}), 1, 20)}), NULL),
    'policy': record({'weightsPpm': record({name: whole(0, 1_000_000) for name in DIMENSIONS}), 'maxAssessmentAgeDays': whole(1, 3650), 'incidentLookbackDays': whole(1, 3650),
                      'dependencyHhiHighPpm': PPM, 'badDebtHighPpm': PPM, 'badDebtCriticalPpm': PPM, 'minTimelockSeconds': SECONDS, 'minMultisigThreshold': whole(1, 100),
                      'minTwapSeconds': whole(1, 7 * 86400), 'minOracleSources': whole(1, 100)}),
    'requestedAssurance': {'enum': ['none', 'proof_required']}})

META = {'model': {'const': 'GF-M87'}, 'modelVersion': {'const': VERSION}, 'configurationSha256': DIGEST, 'experimentStatus': {'const': 'not_run'},
        'assurance': {'const': 'unsupported_complete_workload'}, 'sourceIdentityStatus': {'const': 'caller_declared_not_registry_verified'}}


def missing(rule):
    return record({'tier': {'const': 'unresolved'}, 'rule': {'const': rule}})


def known(rule, **values):
    return record({'tier': TIER, 'rule': {'const': rule}, **values})


STATUS = {'enum': ['current', 'stale', 'invalidated_code_changed_requires_review']}
ASSESSED = {'knownFindingTier': either({'enum': list(TIERS[1:])}, NULL), 'assessmentCoverage': SHARE,
            'assessments': rows(record({'assessmentId': ID, 'kind': {'enum': ['external_audit', 'internal_review']}, 'completedOn': DATE, 'status': STATUS, 'ageDays': whole(0, 4_000_000),
                                        'changedAddresses': rows(ADDRESS, 0, 50), 'openFindings': FINDINGS, 'findingsCount': FLAG}), 0, 100)}
DIMENSION = record({
    'smart_contract': either(
        known('worst_open_finding_over_assessments_of_code_that_still_runs', **ASSESSED, uncoveredAddresses=rows(ADDRESS, 0, 0)),
        record({'tier': {'const': 'unresolved'}, 'rule': {'const': 'deployed_code_without_current_assessment'}, **ASSESSED, 'uncoveredAddresses': rows(ADDRESS, 1, 50)})),
    'governance': either(missing('governance_evidence_missing'), known(
        'upgrade_authority_timelock_and_signer_majority', upgradeability={'enum': list(UPGRADEABILITY)}, timelockSeconds=SECONDS,
        multisig={'type': 'string', 'pattern': '^[0-9]{1,3}-of-[0-9]{1,3}$'}, pauseAuthority=FLAG, upgradeRightsPresent=FLAG)),
    'oracle': either(missing('oracle_evidence_missing'), known(
        'oracle_design_manipulation_resistance_table', design={'enum': list(ORACLES)}, twapSeconds=whole(0, 7 * 86400), independentSources=whole(0, 100), stalenessGuard=FLAG)),
    'incidents': either(missing('incident_history_missing'), known('worst_incident_in_lookback_or_with_unfixed_cause', lookbackDays=whole(1, 3650), countedIncidents=rows(ID, 0, 200))),
    'dependencies': either(missing('dependency_evidence_missing'), known(
        'herfindahl_hirschman_index_of_declared_exposure', hhi=SHARE, totalExposureMinor=TOTAL,
        largestDependencies=either(record({'dependencyIds': rows(ID, 1, 100), 'shareOfEach': SHARE}), NULL))),
    'economic': either(missing('economic_stress_inputs_missing'), known(
        'instantaneous_gap_bad_debt_no_liquidation_before_shock', **CURRENCY_FIELDS, tvlMinor=ABOVE_ZERO, worstBadDebtShareOfTvl=SHARE,
        scenarios=rows(record({'scenarioId': ID, 'priceShockPpm': whole(0, 1_000_000), 'rawBadDebtMinor': SHARE, 'badDebtMinor': NOT_NEGATIVE, 'badDebtShareOfTvl': SHARE,
                               'liquidatablePositions': rows(ID, 0, 1000)}), 1, 20)))})
CHANGE = either(record({'score': SHARE, 'delta': ratio('signed')}), NULL)
EVENT = either(
    record({'date': DATE, 'event': {'const': 'upgrade'}, 'address': ADDRESS, 'toCodeHash': DIGEST, 'sourceId': ID}),
    record({'date': DATE, 'event': {'const': 'assessment'}, 'assessmentId': ID, 'status': STATUS}),
    record({'date': DATE, 'event': {'const': 'incident'}, 'incidentId': ID, 'kind': {'enum': list(INCIDENT_KINDS)}, 'lossMinor': NOT_NEGATIVE, 'recoveredMinor': NOT_NEGATIVE,
            'netLossMinor': NOT_NEGATIVE, 'rootCauseFixed': FLAG}))


def result(status, meaning, low, high):
    return record({
        **META, 'protocolId': ID, 'chain': INPUT['properties']['chain'], 'asOfDate': DATE,
        'codeIdentity': {'type': 'object', 'minProperties': 1, 'maxProperties': 50, 'additionalProperties': False, 'patternProperties': {ADDRESS['pattern']: DIGEST}},
        'computationStatus': {'const': status}, 'dimensions': DIMENSION, 'unresolvedDimensions': rows({'enum': list(DIMENSIONS)}, low, high),
        'ignoredLaterRecords': record({'upgrades': whole(0, 200), 'assessments': whole(0, 100), 'incidents': whole(0, 200)}),
        'sourceCoverage': record({'resolvedDimensions': whole(0, 6), 'totalDimensions': {'const': 6}, 'resolvedWeightShare': SHARE}),
        'composite': record({'policy': {'const': 'weighted_tier_points_over_resolved_dimensions_with_worst_known_tier_floor'}, 'score0To100': either(SHARE, NULL),
                             'score0To100Posted': either({'type': 'string', 'pattern': '^(0|[1-9][0-9]?|100)$'}, NULL), 'tier': either(TIER, NULL),
                             'tierMeaning': {'const': meaning}, 'isSecurityAssurance': {'const': False}}),
        'scoreSensitivity': rows(record({'dimension': {'enum': list(DIMENSIONS)}, 'oneTierBetter': CHANGE, 'oneTierWorse': CHANGE}), 0, 6),
        'timeline': rows(EVENT, 0, 500), 'units': named(defi_protocol_risk_120.UNITS),
        'specialistReview': {'const': 'required_for_all_security_findings'}, 'historicalEvaluation': {'const': 'not_run_permitted_incident_data_required'}})


OUTPUT = either(
    record({**META, 'computationStatus': {'const': 'blocked'}, 'code': {'const': 'UNSUPPORTED_CAPABILITY'}}),
    result('computed_provisional', 'worst_of_all_dimensions', 0, 0),
    result('computed_partial_unresolved_evidence', 'worst_known_true_tier_can_be_worse', 1, 6))


def build():
    scope = ('Six kinds of risk of one DeFi protocol on one date, from supplied records: audits of the deployed code, upgrade rights, price source, incidents, dependencies and a price fall. '
             'A weakness that is known is never lost, and missing evidence is shown as missing.')
    request = next(case['input'] for case in json.loads((DECLARATIONS.parents[2] / STUDY).read_text())['cases'] if case['id'] == 'one_of_two_audited_contracts_changed')
    declaration = {
        'declaration': 'model-version-declaration', 'modelDefinitionId': 'model-defi-protocol-risk-scorer', 'experimentId': 'GF-M87', 'issue': 199, **deepcopy(ACCOUNTABILITY),
        'producer': producer('defi_protocol_risk_120', VERSION, 'defi_protocol_risk'),
        'evidence': {'revised': revised(['test_defi_protocol_risk_120.py'], scope), 'independentInputs': pin(STUDY), 'productAvailability': 'planned'},
        'capability': 'deterministic', 'operationScope': 'one_protocol_one_date_supplied_records_no_chain_access_no_orders',
        'units': {
            'tier': 'low, elevated, high or critical, from best to worst. unresolved means that evidence is missing.',
            'score': 'Points from 0, every dimension low, to 100, every dimension critical. An exact fraction, and a whole number.',
            'money': 'Whole numbers of minor units of the stress currency. rawBadDebtMinor is an exact fraction. Losses of incidents have no currency, and only whether they are above zero counts.',
            'shares': 'Exact fractions of the total: assessmentCoverage, hhi, shareOfEach, badDebtShareOfTvl. Limits are given in parts per million.',
            'time': 'timelockSeconds and twapSeconds in seconds. Ages and the lookback in days.'},
        'horizon': {
            'date': 'What is known on asOfDate. Records of the date itself count. Later upgrades, assessments and incidents are left out and counted.',
            'assessments': 'An assessment is stale after maxAssessmentAgeDays. It still counts, but the dimension is then at least elevated.',
            'incidents': 'Incidents within incidentLookbackDays count, and older ones as long as their root cause is not fixed.',
            'stress': 'One sudden price fall. Nothing is liquidated before or during it.'},
        'rounding': {
            'exact': 'Every comparison and share uses exact fractions.',
            'posted': 'badDebtMinor and score0To100Posted are rounded once to a whole number, half to even.'},
        'missingValues': {
            'dimension': 'A dimension without evidence, or with deployed code that no assessment covers, is unresolved. It has no points and is left out of the score.',
            'overall': 'While a dimension is unresolved, the overall tier is the worst that is known, and tierMeaning says that the truth can be worse.',
            'inputs': 'null means that nothing is known. An empty list means that there is none. Missing fields, ids given twice and an upgrade history with gaps are errors, never filled.'},
        'permittedUse': ['Order and compare supplied evidence about one protocol, for research and for the preparation of a specialist review.'],
        'limitations': [
            scope,
            'This is no audit and no opinion on security. The tier low says only that the supplied records show no problem.',
            'The limits, weights and tier rules are choices of the caller and of this version, not measured probabilities. Nothing was compared with real incidents.',
            'An audit does not say which contract a finding is about. As long as one contract in its scope runs the audited code, all its findings count.',
            'That an open root cause counts whatever its age, and that a multisig with one signature is rated like a single key, are rules of this version, not decisions of the owner.',
            'The price fall hits all collateral equally. Rising debt prices, liquidation costs and market depth are not covered.',
            'All records are supplied, and nobody checked their source. The model reads no blockchain.', NOT_ACTIVATED],
        'proof': 'unsupported_complete_workload',
        'runtimeValidation': [
            'Closed schemas define shapes. The producer enforces real dates, weights that add up to 1,000,000, unique ids, scopes of known contracts, an upgrade history without gaps, and recoveries that do not exceed losses.'],
        'errors': {
            'representation': REPRESENTATION,
            'sharedCodes': ['AMOUNT_RANGE', 'ASSURANCE_POLICY', 'INPUT_FIELDS', 'INVALID_AMOUNT', 'INVALID_CURRENCY', 'INVALID_DATE', 'INVALID_DECIMAL', 'INVALID_ID', 'INVALID_INTEGER', 'INVALID_JSON_INPUT', 'NEGATIVE_DOMAIN'],
            'protocolCodes': ['AMBIGUOUS_UPGRADE_ORDER', 'ASSESSMENT_KIND', 'ASSESSMENT_LIMIT', 'ASSESSMENT_SCOPE', 'BAD_DEBT_POLICY', 'CONTRACT_LIMIT', 'DEPENDENCY_CONTEXT', 'DEPENDENCY_LIMIT', 'DUPLICATE_CONTRACT',
                              'DUPLICATE_ID', 'GOVERNANCE_POLICY', 'INCIDENT_AMOUNTS', 'INCIDENT_LIMIT', 'INCIDENT_POLICY', 'INVALID_ADDRESS', 'INVALID_HEX_IDENTITY', 'ORACLE_POLICY', 'STRESS_LIMIT', 'TVL_DOMAIN',
                              'UNSUPPORTED_CHAIN', 'UPGRADE_HISTORY_MISMATCH', 'UPGRADE_LIMIT', 'WEIGHT_POLICY']},
        'inputSchema': {'$schema': DRAFT, **INPUT}, 'outputSchema': {'$schema': DRAFT, **OUTPUT}}
    return declaration, {'scope': f'Observed {VERSION} output on a synthetic case of its reference study. Not an independent oracle.',
                         'input': request, 'output': defi_protocol_risk_120.defi_protocol_risk(deepcopy(request))}


if __name__ == '__main__':
    for name, value in zip(('', '-example'), build()):
        (DECLARATIONS / f'{VERSION}{name}.json').write_text(text(value))
