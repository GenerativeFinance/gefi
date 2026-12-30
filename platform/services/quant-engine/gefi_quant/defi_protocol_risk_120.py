"""GF-M87 DeFi protocol risk dimensions 1.2.0: a known weakness does not disappear, and list order changes nothing (#199).

1.0.0 and 1.1.0 set an assessment aside as soon as one contract in its scope was upgraded, together with its open findings.
A critical finding could so disappear while the other contract still ran the assessed code. Here the findings count as long as
at least one contract in the scope runs the assessed code. The assessment itself still has to be repeated.

An incident with a root cause that is not fixed counts whatever its age. The lookback applies to fixed causes only.
A multisig that needs one signature is rated like a single key.

Upgrades of one contract on the same day are put in order by their code hashes, not by their place in the list. If the hashes
do not give one order, the input is refused. Upgrades, assessments and incidents after the date are left out and counted.
Duplicate ids are refused, because a position that is given twice would count twice.

While evidence is missing, the overall tier is the worst that is known, so the true tier can only be the same or worse.
"""
from datetime import timedelta
from fractions import Fraction as F

from .cash import format_money
from .defi_protocol_risk import (DEPENDENCY_KINDS, DIMENSIONS, INCIDENT_KINDS, ORACLES, TIERS, UPGRADEABILITY, evm, hexid, units, worst)
from .reference_common import NumericalError, amount, blocked, day, fields, identity, integer, metadata, posted, ratio

VERSION = 'defi-protocol-risk-1.2.0'
LOSS_KINDS = ('exploit', 'oracle_manipulation', 'governance_attack')
LIMITS = {'weightsPpm': None, 'maxAssessmentAgeDays': (1, 3650), 'incidentLookbackDays': (1, 3650), 'dependencyHhiHighPpm': (1, 1_000_000),
          'badDebtHighPpm': (1, 1_000_000), 'badDebtCriticalPpm': (1, 1_000_000), 'minTimelockSeconds': (0, 365 * 86400),
          'minMultisigThreshold': (1, 100), 'minTwapSeconds': (1, 7 * 86400), 'minOracleSources': (1, 100)}
UNITS = {'score': 'points from 0 (every dimension low) to 100 (every dimension critical), as an exact fraction',
         'amounts': 'smallest unit of the declared currency', 'shares': 'exact fraction of the total', 'ages': 'days'}


def _list(value, low, high, code, field):
    if not isinstance(value, list) or not low <= len(value) <= high:
        raise NumericalError(code, field)
    return value


def _unique(names, field):
    if len(set(names)) != len(names):
        raise NumericalError('DUPLICATE_ID', field)


def _policy(p):
    fields(p, ' '.join(LIMITS), 'policy')
    if not isinstance(p['weightsPpm'], dict) or set(p['weightsPpm']) != set(DIMENSIONS):
        raise NumericalError('WEIGHT_POLICY', 'policy.weightsPpm')
    weights = {k: integer(v, 0, 1_000_000, 'policy.weightsPpm') for k, v in p['weightsPpm'].items()}
    if sum(weights.values()) != 1_000_000:
        raise NumericalError('WEIGHT_POLICY', 'policy.weightsPpm')
    limits = {k: integer(p[k], *bounds, f'policy.{k}') for k, bounds in LIMITS.items() if bounds}
    if limits['badDebtCriticalPpm'] < limits['badDebtHighPpm']:
        raise NumericalError('BAD_DEBT_POLICY', 'policy.badDebtCriticalPpm')
    return weights, limits


def _contracts(rows):
    deployed = {}
    for row in _list(rows, 1, 50, 'CONTRACT_LIMIT', 'contracts'):
        fields(row, 'address role codeHash', 'contracts')
        if evm(row['address'], 'contracts.address') in deployed:
            raise NumericalError('DUPLICATE_CONTRACT', 'contracts.address')
        identity(row['role'], 'contracts.role')
        deployed[row['address']] = hexid(row['codeHash'], 'contracts.codeHash', 64)
    return deployed


def _upgrades(rows, deployed, as_of):
    """Follow the code of each contract from upgrade to upgrade. The last one must be the deployed code."""
    days, later = {}, 0
    for u in _list(rows, 0, 200, 'UPGRADE_LIMIT', 'upgrades'):
        fields(u, 'address fromCodeHash toCodeHash executedOn sourceId', 'upgrades')
        evm(u['address'], 'upgrades.address'), identity(u['sourceId'], 'upgrades.sourceId')
        hexid(u['fromCodeHash'], 'upgrades.fromCodeHash', 64), hexid(u['toCodeHash'], 'upgrades.toCodeHash', 64)
        if day(u['executedOn'], 'upgrades.executedOn') > as_of:
            later += 1
        elif u['address'] not in deployed or u['fromCodeHash'] == u['toCodeHash']:
            raise NumericalError('UPGRADE_HISTORY_MISMATCH', 'upgrades')
        else:
            days.setdefault((u['address'], u['executedOn']), []).append(u)
    code, events = {}, []
    for (address, date), group in sorted(days.items()):
        step = {u['fromCodeHash']: u for u in group}
        starts = set(step) - {u['toCodeHash'] for u in group}
        if len(step) < len(group) or address not in code and len(starts) != 1:
            raise NumericalError('AMBIGUOUS_UPGRADE_ORDER', address)
        now = code.get(address) or starts.pop()
        while now in step:
            u = step.pop(now)
            now = u['toCodeHash']
            events.append({'date': date, 'event': 'upgrade', 'address': address, 'toCodeHash': now, 'sourceId': u['sourceId']})
        if step:
            raise NumericalError('UPGRADE_HISTORY_MISMATCH', 'upgrades')
        code[address] = now
    if any(deployed[address] != now for address, now in code.items()):
        raise NumericalError('UPGRADE_HISTORY_MISMATCH', 'upgrades')
    return events, later


def _finding_tier(findings):
    return 'critical' if findings['critical'] else 'high' if findings['high'] else 'elevated' if findings['medium'] else None


def _smart_contract(rows, deployed, as_of, max_age):
    decisions, tiers, covered, later = [], [], set(), 0
    for a in _list(rows, 0, 100, 'ASSESSMENT_LIMIT', 'assessments'):
        fields(a, 'assessmentId kind reviewerId completedOn scope openFindings sourceId', 'assessments')
        for key in ('assessmentId', 'reviewerId', 'sourceId'):
            identity(a[key], f'assessments.{key}')
        if a['kind'] not in ('external_audit', 'internal_review'):
            raise NumericalError('ASSESSMENT_KIND', 'assessments.kind')
        fields(a['openFindings'], 'critical high medium', 'assessments.openFindings')
        findings = {k: integer(v, 0, 10_000, 'assessments.openFindings') for k, v in a['openFindings'].items()}
        scope = {}
        for s in _list(a['scope'], 1, 50, 'ASSESSMENT_SCOPE', 'assessments.scope'):
            fields(s, 'address codeHash', 'assessments.scope')
            if evm(s['address'], 'assessments.scope.address') in scope:
                raise NumericalError('ASSESSMENT_SCOPE', 'assessments.scope.address')
            scope[s['address']] = hexid(s['codeHash'], 'assessments.scope.codeHash', 64)
        age = (as_of - day(a['completedOn'], 'assessments.completedOn')).days
        if age < 0:
            later += 1
            continue
        if not set(scope) <= set(deployed):
            raise NumericalError('ASSESSMENT_SCOPE', 'assessments.scope.address')
        changed = sorted(address for address in scope if deployed[address] != scope[address])
        status = 'invalidated_code_changed_requires_review' if changed else 'stale' if age > max_age else 'current'
        # The input does not say which contract a finding is about, so one unchanged contract is enough for it to count.
        counts = len(changed) < len(scope)
        if counts and _finding_tier(findings):
            tiers.append(_finding_tier(findings))
        if not changed:
            covered |= set(scope)
            tiers.append('elevated' if status == 'stale' else 'low')
        decisions.append({'assessmentId': a['assessmentId'], 'kind': a['kind'], 'completedOn': a['completedOn'], 'status': status, 'ageDays': age,
                          'changedAddresses': changed, 'openFindings': findings, 'findingsCount': counts})
    _unique([d['assessmentId'] for d in decisions], 'assessments.assessmentId')
    decisions.sort(key=lambda d: d['assessmentId'])
    uncovered = sorted(set(deployed) - covered)
    known = worst(tiers) if tiers else None
    found = [t for t in (_finding_tier(d['openFindings']) for d in decisions if d['findingsCount']) if t]
    return {'tier': 'unresolved' if uncovered else known,
            'rule': 'deployed_code_without_current_assessment' if uncovered else 'worst_open_finding_over_assessments_of_code_that_still_runs',
            'knownFindingTier': worst(found) if found else None, 'uncoveredAddresses': uncovered,
            'assessmentCoverage': ratio(F(len(deployed) - len(uncovered), len(deployed))), 'assessments': decisions}, later


def _governance(g, limits):
    if g is None:
        return {'tier': 'unresolved', 'rule': 'governance_evidence_missing'}
    fields(g, 'upgradeability timelockSeconds multisigThreshold multisigSigners pauseAuthority sourceId', 'governance')
    identity(g['sourceId'], 'governance.sourceId')
    kind = g['upgradeability']
    if kind not in UPGRADEABILITY or type(g['pauseAuthority']) is not bool:
        raise NumericalError('GOVERNANCE_POLICY', 'governance')
    timelock = integer(g['timelockSeconds'], 0, 365 * 86400, 'governance.timelockSeconds')
    signers = integer(g['multisigSigners'], 0, 100, 'governance.multisigSigners')
    threshold = integer(g['multisigThreshold'], 0, signers, 'governance.multisigThreshold')
    if kind in ('timelock_multisig', 'multisig') and threshold < 1:
        raise NumericalError('GOVERNANCE_POLICY', 'governance.multisigThreshold')
    strong = threshold >= limits['minMultisigThreshold'] and 2 * threshold > signers
    if kind == 'immutable' or kind == 'timelock_multisig' and strong and timelock >= limits['minTimelockSeconds']:
        tier = 'low'
    else:
        tier = 'high' if kind == 'single_key' or kind == 'multisig' and threshold == 1 else 'elevated'
    return {'tier': tier, 'rule': 'upgrade_authority_timelock_and_signer_majority', 'upgradeability': kind, 'timelockSeconds': timelock,
            'multisig': f'{threshold}-of-{signers}', 'pauseAuthority': g['pauseAuthority'], 'upgradeRightsPresent': kind != 'immutable'}


def _oracle(o, limits):
    if o is None:
        return {'tier': 'unresolved', 'rule': 'oracle_evidence_missing'}
    fields(o, 'design twapSeconds independentSources stalenessGuard sourceId', 'oracle')
    identity(o['sourceId'], 'oracle.sourceId')
    design, guard = o['design'], o['stalenessGuard']
    if design not in ORACLES or type(guard) is not bool:
        raise NumericalError('ORACLE_POLICY', 'oracle')
    twap = integer(o['twapSeconds'], 0, 7 * 86400, 'oracle.twapSeconds')
    sources = integer(o['independentSources'], 0, 100, 'oracle.independentSources')
    tier = {'none': 'low', 'single_dex_spot': 'critical', 'centralized_signer': 'high', 'twap': 'elevated' if twap >= limits['minTwapSeconds'] else 'high',
            'decentralized_feed': 'low' if sources >= limits['minOracleSources'] and guard else 'elevated'}[design]
    return {'tier': tier, 'rule': 'oracle_design_manipulation_resistance_table', 'design': design, 'twapSeconds': twap,
            'independentSources': sources, 'stalenessGuard': guard}


def _incidents(rows, as_of, lookback):
    if rows is None:
        return {'tier': 'unresolved', 'rule': 'incident_history_missing'}, [], 0
    events, counted, tiers, later = [], [], ['low'], 0
    for i in _list(rows, 0, 200, 'INCIDENT_LIMIT', 'incidents'):
        fields(i, 'incidentId date kind lossMinor recoveredMinor rootCauseFixed sourceId', 'incidents')
        identity(i['incidentId'], 'incidents.incidentId'), identity(i['sourceId'], 'incidents.sourceId')
        if i['kind'] not in INCIDENT_KINDS or type(i['rootCauseFixed']) is not bool:
            raise NumericalError('INCIDENT_POLICY', 'incidents')
        when, loss, recovered = day(i['date'], 'incidents.date'), amount(i['lossMinor'], 'incidents.lossMinor'), amount(i['recoveredMinor'], 'incidents.recoveredMinor')
        if not 0 <= recovered <= loss:
            raise NumericalError('INCIDENT_AMOUNTS', 'incidents')
        if when > as_of:
            later += 1
            continue
        events.append({'date': i['date'], 'event': 'incident', 'incidentId': i['incidentId'], 'kind': i['kind'], 'lossMinor': str(loss),
                       'recoveredMinor': str(recovered), 'netLossMinor': str(loss - recovered), 'rootCauseFixed': i['rootCauseFixed']})
        if not i['rootCauseFixed'] or when >= as_of - timedelta(days=lookback):
            counted.append(i['incidentId'])
            tiers.append('elevated' if i['kind'] not in LOSS_KINDS or loss == 0 else 'high' if i['rootCauseFixed'] else 'critical')
    _unique([e['incidentId'] for e in events], 'incidents.incidentId')
    return {'tier': worst(tiers), 'rule': 'worst_incident_in_lookback_or_with_unfixed_cause', 'lookbackDays': lookback, 'countedIncidents': sorted(counted)}, events, later


def _dependencies(rows, hhi_high):
    if rows is None:
        return {'tier': 'unresolved', 'rule': 'dependency_evidence_missing'}
    exposures = []
    for d in _list(rows, 0, 100, 'DEPENDENCY_LIMIT', 'dependencies'):
        fields(d, 'dependencyId kind exposureMinor', 'dependencies')
        if d['kind'] not in DEPENDENCY_KINDS:
            raise NumericalError('DEPENDENCY_CONTEXT', 'dependencies')
        exposures.append((identity(d['dependencyId'], 'dependencies.dependencyId'), amount(d['exposureMinor'], 'dependencies.exposureMinor')))
        if exposures[-1][1] < 0:
            raise NumericalError('NEGATIVE_DOMAIN', 'dependencies.exposureMinor')
    _unique([name for name, _ in exposures], 'dependencies.dependencyId')
    total = sum(value for _, value in exposures)
    hhi = F(sum(value ** 2 for _, value in exposures), total ** 2) if total else F(0)
    top = max((value for _, value in exposures), default=0)
    return {'tier': 'high' if hhi * 1_000_000 >= hhi_high else 'elevated' if hhi * 2_000_000 >= hhi_high else 'low',
            'rule': 'herfindahl_hirschman_index_of_declared_exposure', 'hhi': ratio(hhi), 'totalExposureMinor': str(total),
            'largestDependencies': None if not total else {'dependencyIds': sorted(name for name, value in exposures if value == top), 'shareOfEach': ratio(F(top, total))}}


def _economic(stress, limits):
    if stress is None:
        return {'tier': 'unresolved', 'rule': 'economic_stress_inputs_missing'}
    fields(stress, 'currency minorDigits tvlMinor positions scenarios', 'stress')
    format_money('0', stress['currency'], stress['minorDigits'])
    tvl = amount(stress['tvlMinor'], 'stress.tvlMinor')
    if tvl <= 0:
        raise NumericalError('TVL_DOMAIN', 'stress.tvlMinor')
    positions, scenarios = [], []
    for row in _list(stress['positions'], 1, 1000, 'STRESS_LIMIT', 'stress.positions'):
        fields(row, 'positionId collateralUnits collateralPriceMinor debtMinor liquidationThresholdPpm', 'stress.positions')
        price, debt = amount(row['collateralPriceMinor'], 'stress.positions.collateralPriceMinor'), amount(row['debtMinor'], 'stress.positions.debtMinor')
        if price < 0 or debt < 0:
            raise NumericalError('NEGATIVE_DOMAIN', 'stress.positions')
        positions.append((identity(row['positionId'], 'stress.positions.positionId'), units(row['collateralUnits'], 'stress.positions.collateralUnits') * price, debt,
                          integer(row['liquidationThresholdPpm'], 1, 1_000_000, 'stress.positions.liquidationThresholdPpm')))
    _unique([row[0] for row in positions], 'stress.positions.positionId')
    for row in _list(stress['scenarios'], 1, 20, 'STRESS_LIMIT', 'stress.scenarios'):
        fields(row, 'scenarioId priceShockPpm', 'stress.scenarios')
        scenarios.append((identity(row['scenarioId'], 'stress.scenarios.scenarioId'), integer(row['priceShockPpm'], 0, 1_000_000, 'stress.scenarios.priceShockPpm')))
    _unique([row[0] for row in scenarios], 'stress.scenarios.scenarioId')
    results, worst_share = [], F(0)
    for name, shock in sorted(scenarios):
        after = [(pid, value * (1_000_000 - shock) / 1_000_000, debt, threshold) for pid, value, debt, threshold in sorted(positions)]
        raw = sum((max(F(0), debt - value) for _, value, debt, _ in after), F(0))
        worst_share = max(worst_share, raw / tvl)
        results.append({'scenarioId': name, 'priceShockPpm': shock, 'rawBadDebtMinor': ratio(raw), 'badDebtMinor': str(posted(raw)), 'badDebtShareOfTvl': ratio(raw / tvl),
                        'liquidatablePositions': [pid for pid, value, debt, threshold in after if value * threshold < debt * 1_000_000]})
    ppm = worst_share * 1_000_000
    tier = 'critical' if ppm >= limits['badDebtCriticalPpm'] else 'high' if ppm >= limits['badDebtHighPpm'] else 'elevated' if ppm else 'low'
    return {'tier': tier, 'rule': 'instantaneous_gap_bad_debt_no_liquidation_before_shock', 'currency': stress['currency'], 'minorDigits': stress['minorDigits'],
            'tvlMinor': str(tvl), 'scenarios': results, 'worstBadDebtShareOfTvl': ratio(worst_share)}


def _score(tiers, weights):
    mass = sum(weights[d] for d in tiers)
    return F(sum(weights[d] * TIERS.index(t) for d, t in tiers.items()) * 100, 3 * mass) if mass else None


def _sensitivity(tiers, weights):
    base, rows = _score(tiers, weights), []
    for d in tiers if base is not None else ():
        row = {'dimension': d}
        for label, step in (('oneTierBetter', -1), ('oneTierWorse', 1)):
            index = TIERS.index(tiers[d]) + step
            other = _score({**tiers, d: TIERS[index]}, weights) if 0 <= index < len(TIERS) else None
            row[label] = None if other is None else {'score': ratio(other), 'delta': ratio(other - base)}
        rows.append(row)
    return rows


def defi_protocol_risk(c):
    fields(c, 'protocolId chain asOfDate contracts assessments upgrades governance oracle incidents dependencies stress policy requestedAssurance', 'defi_protocol_risk')
    meta = metadata(c, 'GF-M87', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    identity(c['protocolId'], 'protocolId')
    if c['chain'] not in ('ethereum', 'polygon', 'arbitrum'):
        raise NumericalError('UNSUPPORTED_CHAIN', 'chain')
    as_of = day(c['asOfDate'], 'asOfDate')
    weights, limits = _policy(c['policy'])
    deployed = _contracts(c['contracts'])
    upgrades, later_upgrades = _upgrades(c['upgrades'], deployed, as_of)
    contracts, later_assessments = _smart_contract(c['assessments'], deployed, as_of, limits['maxAssessmentAgeDays'])
    incidents, incident_events, later_incidents = _incidents(c['incidents'], as_of, limits['incidentLookbackDays'])
    dims = {'smart_contract': contracts, 'governance': _governance(c['governance'], limits), 'oracle': _oracle(c['oracle'], limits), 'incidents': incidents,
            'dependencies': _dependencies(c['dependencies'], limits['dependencyHhiHighPpm']), 'economic': _economic(c['stress'], limits)}
    tiers = {d: dims[d]['tier'] for d in DIMENSIONS if dims[d]['tier'] != 'unresolved'}
    unresolved = [d for d in DIMENSIONS if d not in tiers]
    known = [*tiers.values(), *([contracts['knownFindingTier']] if contracts['knownFindingTier'] else [])]
    score, tier = _score(tiers, weights), worst(known) if known else None
    reviews = [{'date': d['completedOn'], 'event': 'assessment', 'assessmentId': d['assessmentId'], 'status': d['status']} for d in contracts['assessments']]
    # Upgrades of one contract on one day stay in the order in which they were made.
    timeline = sorted([*upgrades, *reviews, *incident_events], key=lambda r: (r['date'], r['event'], r.get('incidentId') or r.get('assessmentId') or r['address']))
    return {**meta, 'protocolId': c['protocolId'], 'chain': c['chain'], 'asOfDate': c['asOfDate'], 'codeIdentity': dict(sorted(deployed.items())),
            'computationStatus': 'computed_partial_unresolved_evidence' if unresolved else 'computed_provisional',
            'dimensions': dims, 'unresolvedDimensions': unresolved,
            'ignoredLaterRecords': {'upgrades': later_upgrades, 'assessments': later_assessments, 'incidents': later_incidents},
            'sourceCoverage': {'resolvedDimensions': len(tiers), 'totalDimensions': len(DIMENSIONS), 'resolvedWeightShare': ratio(F(sum(weights[d] for d in tiers), 1_000_000))},
            'composite': {'policy': 'weighted_tier_points_over_resolved_dimensions_with_worst_known_tier_floor',
                          'score0To100': None if score is None else ratio(score), 'score0To100Posted': None if score is None else str(posted(score)),
                          'tier': tier, 'tierMeaning': 'worst_known_true_tier_can_be_worse' if unresolved else 'worst_of_all_dimensions', 'isSecurityAssurance': False},
            'scoreSensitivity': _sensitivity(tiers, weights), 'timeline': timeline, 'units': UNITS,
            'specialistReview': 'required_for_all_security_findings', 'historicalEvaluation': 'not_run_permitted_incident_data_required'}
