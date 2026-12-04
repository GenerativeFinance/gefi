"""GF-M87 bounded DeFi protocol risk dimensions over pinned code identities and dated evidence.

Model-local numerical interface. Each dimension stays separately visible with its rule and
evidence. The weighted composite is an aggregation policy over resolved dimensions only; a
critical dimension sets a floor that no favourable dimension can offset. Nothing here is a
security, economic-safety or audit opinion; findings require specialist review.
"""
from datetime import timedelta
from fractions import Fraction as F
import re
from .reference_common import fields, identity, ratio, posted, metadata, blocked, day, integer, amount, NumericalError
from .cash import format_money

VERSION = 'defi-protocol-risk-1.0.0'
DIMENSIONS = ('smart_contract', 'governance', 'oracle', 'incidents', 'dependencies', 'economic')
TIERS = ('low', 'elevated', 'high', 'critical')
UPGRADEABILITY = ('immutable', 'timelock_multisig', 'multisig', 'single_key')
ORACLES = ('none', 'decentralized_feed', 'twap', 'single_dex_spot', 'centralized_signer')
INCIDENT_KINDS = ('exploit', 'oracle_manipulation', 'governance_attack', 'depeg', 'outage')
DEPENDENCY_KINDS = ('oracle', 'bridge', 'stablecoin', 'protocol', 'custodian')


def hexid(value, field, length):
    if not isinstance(value, str) or not re.fullmatch(f'[0-9a-f]{{{length}}}', value):
        raise NumericalError('INVALID_HEX_IDENTITY', field)
    return value


def evm(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'0x[0-9a-f]{40}', value):
        raise NumericalError('INVALID_ADDRESS', field)
    return value


def units(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,15})(?:\.[0-9]{1,18})?', value):
        raise NumericalError('INVALID_DECIMAL', field)
    return F(value)


def worst(tiers):
    return max(tiers, key=TIERS.index)


def defi_protocol_risk(c):
    fields(c, 'protocolId chain asOfDate contracts assessments upgrades governance oracle incidents dependencies stress policy requestedAssurance', 'defi_protocol_risk')
    meta = metadata(c, 'GF-M87', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    identity(c['protocolId'], 'protocolId')
    if c['chain'] not in ('ethereum', 'polygon', 'arbitrum'):
        raise NumericalError('UNSUPPORTED_CHAIN', 'chain')
    as_of = day(c['asOfDate'], 'asOfDate')
    p = c['policy']
    fields(p, 'weightsPpm maxAssessmentAgeDays incidentLookbackDays dependencyHhiHighPpm badDebtHighPpm badDebtCriticalPpm '
              'minTimelockSeconds minMultisigThreshold minTwapSeconds minOracleSources', 'policy')
    if not isinstance(p['weightsPpm'], dict) or set(p['weightsPpm']) != set(DIMENSIONS):
        raise NumericalError('WEIGHT_POLICY', 'policy.weightsPpm')
    weights = {k: integer(v, 0, 1_000_000, 'policy.weightsPpm') for k, v in p['weightsPpm'].items()}
    if sum(weights.values()) != 1_000_000:
        raise NumericalError('WEIGHT_POLICY', 'policy.weightsPpm')
    max_age = integer(p['maxAssessmentAgeDays'], 1, 3650, 'policy.maxAssessmentAgeDays')
    lookback = integer(p['incidentLookbackDays'], 1, 3650, 'policy.incidentLookbackDays')
    hhi_high = integer(p['dependencyHhiHighPpm'], 1, 1_000_000, 'policy.dependencyHhiHighPpm')
    bad_high = integer(p['badDebtHighPpm'], 1, 1_000_000, 'policy.badDebtHighPpm')
    bad_critical = integer(p['badDebtCriticalPpm'], bad_high, 1_000_000, 'policy.badDebtCriticalPpm')
    min_timelock = integer(p['minTimelockSeconds'], 0, 365 * 86400, 'policy.minTimelockSeconds')
    min_threshold = integer(p['minMultisigThreshold'], 1, 100, 'policy.minMultisigThreshold')
    min_twap = integer(p['minTwapSeconds'], 1, 7 * 86400, 'policy.minTwapSeconds')
    min_sources = integer(p['minOracleSources'], 1, 100, 'policy.minOracleSources')

    # Pinned deployed code identity and upgrade history consistency.
    if not isinstance(c['contracts'], list) or not 1 <= len(c['contracts']) <= 50:
        raise NumericalError('CONTRACT_LIMIT', 'contracts')
    deployed = {}
    for item in c['contracts']:
        fields(item, 'address role codeHash', 'contracts')
        if evm(item['address'], 'contracts.address') in deployed:
            raise NumericalError('DUPLICATE_CONTRACT', 'contracts.address')
        identity(item['role'], 'contracts.role')
        deployed[item['address']] = hexid(item['codeHash'], 'contracts.codeHash', 64)
    if not isinstance(c['upgrades'], list) or len(c['upgrades']) > 200:
        raise NumericalError('UPGRADE_LIMIT', 'upgrades')
    timeline, last_hash = [], {}
    for u in sorted(c['upgrades'], key=lambda u: (str(u.get('executedOn')), str(u.get('address')))):
        fields(u, 'address fromCodeHash toCodeHash executedOn sourceId', 'upgrades')
        evm(u['address'], 'upgrades.address'); identity(u['sourceId'], 'upgrades.sourceId')
        hexid(u['fromCodeHash'], 'upgrades.fromCodeHash', 64); hexid(u['toCodeHash'], 'upgrades.toCodeHash', 64)
        when = day(u['executedOn'], 'upgrades.executedOn')
        if u['address'] not in deployed or when > as_of or u['address'] in last_hash and last_hash[u['address']] != u['fromCodeHash']:
            raise NumericalError('UPGRADE_HISTORY_MISMATCH', 'upgrades')
        last_hash[u['address']] = u['toCodeHash']
        timeline.append({'date': u['executedOn'], 'event': 'upgrade', 'address': u['address'], 'toCodeHash': u['toCodeHash'], 'sourceId': u['sourceId']})
    if any(deployed[a] != h for a, h in last_hash.items()):
        raise NumericalError('UPGRADE_HISTORY_MISMATCH', 'upgrades')

    dims, evidence_used = {}, {}

    # Smart contract: only assessments whose scoped code hashes all match the deployed code are current.
    if not isinstance(c['assessments'], list) or len(c['assessments']) > 100:
        raise NumericalError('ASSESSMENT_LIMIT', 'assessments')
    decisions, covered, current = [], set(), []
    for a in c['assessments']:
        fields(a, 'assessmentId kind reviewerId completedOn scope openFindings sourceId', 'assessments')
        identity(a['assessmentId'], 'assessments.assessmentId'); identity(a['reviewerId'], 'assessments.reviewerId')
        identity(a['sourceId'], 'assessments.sourceId')
        if a['kind'] not in ('external_audit', 'internal_review'):
            raise NumericalError('ASSESSMENT_KIND', 'assessments.kind')
        fields(a['openFindings'], 'critical high medium', 'assessments.openFindings')
        findings = {k: integer(v, 0, 10_000, 'assessments.openFindings') for k, v in a['openFindings'].items()}
        if not isinstance(a['scope'], list) or not 1 <= len(a['scope']) <= 50:
            raise NumericalError('ASSESSMENT_SCOPE', 'assessments.scope')
        completed = day(a['completedOn'], 'assessments.completedOn')
        changed = []
        for s in a['scope']:
            fields(s, 'address codeHash', 'assessments.scope')
            evm(s['address'], 'assessments.scope.address'); hexid(s['codeHash'], 'assessments.scope.codeHash', 64)
            if s['address'] not in deployed:
                raise NumericalError('ASSESSMENT_SCOPE', 'assessments.scope.address')
            if deployed[s['address']] != s['codeHash']:
                changed.append(s['address'])
        age = (as_of - completed).days
        status = ('excluded_after_cutoff' if completed > as_of else 'invalidated_code_changed_requires_review' if changed
                  else 'stale' if age > max_age else 'current')
        decisions.append({'assessmentId': a['assessmentId'], 'kind': a['kind'], 'status': status, 'ageDays': age,
                          'changedAddresses': sorted(changed), 'openFindings': findings})
        if status in ('current', 'stale'):
            current.append((status, findings, a))
            covered.update(s['address'] for s in a['scope'])
        if completed <= as_of:
            timeline.append({'date': a['completedOn'], 'event': 'assessment', 'assessmentId': a['assessmentId'], 'status': status})
    uncovered = sorted(set(deployed) - covered)
    if uncovered:
        dims['smart_contract'] = {'tier': 'unresolved', 'rule': 'deployed_code_without_current_assessment', 'uncoveredAddresses': uncovered}
    else:
        tiers = ['critical' if f['critical'] else 'high' if f['high'] else 'elevated' if f['medium'] or status == 'stale' else 'low'
                 for status, f, _ in current]
        dims['smart_contract'] = {'tier': worst(tiers), 'rule': 'worst_open_finding_over_current_code_matched_assessments',
                                  'uncoveredAddresses': []}
    dims['smart_contract']['assessmentCoverage'] = ratio(F(len(set(deployed) - set(uncovered)), len(deployed)))
    dims['smart_contract']['assessments'] = decisions

    g = c['governance']
    if g is None:
        dims['governance'] = {'tier': 'unresolved', 'rule': 'governance_evidence_missing'}
    else:
        fields(g, 'upgradeability timelockSeconds multisigThreshold multisigSigners pauseAuthority sourceId', 'governance')
        identity(g['sourceId'], 'governance.sourceId')
        if g['upgradeability'] not in UPGRADEABILITY or type(g['pauseAuthority']) is not bool:
            raise NumericalError('GOVERNANCE_POLICY', 'governance')
        timelock = integer(g['timelockSeconds'], 0, 365 * 86400, 'governance.timelockSeconds')
        signers = integer(g['multisigSigners'], 0, 100, 'governance.multisigSigners')
        threshold = integer(g['multisigThreshold'], 0, signers, 'governance.multisigThreshold')
        kind = g['upgradeability']
        if kind in ('timelock_multisig', 'multisig') and threshold < 1:
            raise NumericalError('GOVERNANCE_POLICY', 'governance.multisigThreshold')
        strong = threshold >= min_threshold and 2 * threshold > signers
        tier = ('low' if kind == 'immutable' or (kind == 'timelock_multisig' and strong and timelock >= min_timelock)
                else 'high' if kind == 'single_key' else 'elevated')
        dims['governance'] = {'tier': tier, 'rule': 'upgrade_authority_timelock_and_signer_majority', 'upgradeability': kind,
                              'timelockSeconds': timelock, 'multisig': f'{threshold}-of-{signers}', 'pauseAuthority': g['pauseAuthority'],
                              'upgradeRightsPresent': kind != 'immutable'}

    o = c['oracle']
    if o is None:
        dims['oracle'] = {'tier': 'unresolved', 'rule': 'oracle_evidence_missing'}
    else:
        fields(o, 'design twapSeconds independentSources stalenessGuard sourceId', 'oracle')
        identity(o['sourceId'], 'oracle.sourceId')
        if o['design'] not in ORACLES or type(o['stalenessGuard']) is not bool:
            raise NumericalError('ORACLE_POLICY', 'oracle')
        twap = integer(o['twapSeconds'], 0, 7 * 86400, 'oracle.twapSeconds')
        sources = integer(o['independentSources'], 0, 100, 'oracle.independentSources')
        design = o['design']
        tier = {'none': 'low', 'single_dex_spot': 'critical', 'centralized_signer': 'high',
                'twap': 'elevated' if twap >= min_twap else 'high',
                'decentralized_feed': 'low' if sources >= min_sources and o['stalenessGuard'] else 'elevated'}[design]
        dims['oracle'] = {'tier': tier, 'rule': 'oracle_design_manipulation_resistance_table', 'design': design,
                          'twapSeconds': twap, 'independentSources': sources, 'stalenessGuard': o['stalenessGuard']}

    if c['incidents'] is None:
        dims['incidents'] = {'tier': 'unresolved', 'rule': 'incident_history_missing'}
    else:
        if not isinstance(c['incidents'], list) or len(c['incidents']) > 200:
            raise NumericalError('INCIDENT_LIMIT', 'incidents')
        recent, rows = [], []
        for i in c['incidents']:
            fields(i, 'incidentId date kind lossMinor recoveredMinor rootCauseFixed sourceId', 'incidents')
            identity(i['incidentId'], 'incidents.incidentId'); identity(i['sourceId'], 'incidents.sourceId')
            if i['kind'] not in INCIDENT_KINDS or type(i['rootCauseFixed']) is not bool:
                raise NumericalError('INCIDENT_POLICY', 'incidents')
            when = day(i['date'], 'incidents.date')
            loss, recovered = amount(i['lossMinor'], 'incidents.lossMinor'), amount(i['recoveredMinor'], 'incidents.recoveredMinor')
            if loss < 0 or not 0 <= recovered <= loss:
                raise NumericalError('INCIDENT_AMOUNTS', 'incidents')
            if when > as_of:
                continue
            row = {'date': i['date'], 'event': 'incident', 'incidentId': i['incidentId'], 'kind': i['kind'], 'lossMinor': str(loss),
                   'recoveredMinor': str(recovered), 'netLossMinor': str(loss - recovered), 'rootCauseFixed': i['rootCauseFixed']}
            timeline.append(row)
            if when >= as_of - timedelta(days=lookback):
                recent.append(row)
        tiers = ['low'] + [('critical' if not r['rootCauseFixed'] else 'high') if r['kind'] in ('exploit', 'oracle_manipulation', 'governance_attack') and int(r['lossMinor']) > 0
                           else 'elevated' for r in recent]
        dims['incidents'] = {'tier': worst(tiers), 'rule': 'worst_incident_in_lookback_unfixed_loss_critical',
                             'lookbackDays': lookback, 'incidentsInLookback': [r['incidentId'] for r in recent]}

    stress = c['stress']
    if stress is not None:
        fields(stress, 'currency minorDigits tvlMinor positions scenarios', 'stress')
        format_money('0', stress['currency'], stress['minorDigits'])

    deps = c['dependencies']
    if deps is None:
        dims['dependencies'] = {'tier': 'unresolved', 'rule': 'dependency_evidence_missing'}
    else:
        if not isinstance(deps, list) or len(deps) > 100:
            raise NumericalError('DEPENDENCY_LIMIT', 'dependencies')
        exposures, ids = [], set()
        for d in deps:
            fields(d, 'dependencyId kind exposureMinor', 'dependencies')
            if identity(d['dependencyId'], 'dependencies.dependencyId') in ids or d['kind'] not in DEPENDENCY_KINDS:
                raise NumericalError('DEPENDENCY_CONTEXT', 'dependencies')
            ids.add(d['dependencyId'])
            value = amount(d['exposureMinor'], 'dependencies.exposureMinor')
            if value < 0:
                raise NumericalError('NEGATIVE_DOMAIN', 'dependencies.exposureMinor')
            exposures.append((d['dependencyId'], value))
        total = sum(v for _, v in exposures)
        if total == 0:
            hhi, largest = F(0), None
        else:
            hhi = sum(F(v, total) ** 2 for _, v in exposures)
            largest = max(exposures, key=lambda x: (x[1], x[0]))
        tier = 'high' if hhi * 1_000_000 >= hhi_high else 'elevated' if hhi * 2_000_000 >= hhi_high else 'low'
        dims['dependencies'] = {'tier': tier, 'rule': 'herfindahl_hirschman_index_of_declared_exposure',
                                'hhi': ratio(hhi), 'totalExposureMinor': str(total),
                                'largestDependency': None if largest is None else {'dependencyId': largest[0], 'share': ratio(F(largest[1], total))}}

    if stress is None:
        dims['economic'] = {'tier': 'unresolved', 'rule': 'economic_stress_inputs_missing'}
    else:
        tvl = amount(stress['tvlMinor'], 'stress.tvlMinor')
        if tvl <= 0:
            raise NumericalError('TVL_DOMAIN', 'stress.tvlMinor')
        positions, scenarios = stress['positions'], stress['scenarios']
        if not isinstance(positions, list) or not 1 <= len(positions) <= 1000 or not isinstance(scenarios, list) or not 1 <= len(scenarios) <= 20:
            raise NumericalError('STRESS_LIMIT', 'stress')
        parsed = []
        for pos in positions:
            fields(pos, 'positionId collateralUnits collateralPriceMinor debtMinor liquidationThresholdPpm', 'stress.positions')
            identity(pos['positionId'], 'stress.positions.positionId')
            price, debt = amount(pos['collateralPriceMinor'], 'stress.positions.collateralPriceMinor'), amount(pos['debtMinor'], 'stress.positions.debtMinor')
            if price < 0 or debt < 0:
                raise NumericalError('NEGATIVE_DOMAIN', 'stress.positions')
            parsed.append((pos['positionId'], units(pos['collateralUnits'], 'stress.positions.collateralUnits') * price, debt,
                           integer(pos['liquidationThresholdPpm'], 1, 1_000_000, 'stress.positions.liquidationThresholdPpm')))
        results, seen = [], set()
        for s in scenarios:
            fields(s, 'scenarioId priceShockPpm', 'stress.scenarios')
            if identity(s['scenarioId'], 'stress.scenarios.scenarioId') in seen:
                raise NumericalError('DUPLICATE_ID', 'stress.scenarios.scenarioId')
            seen.add(s['scenarioId'])
            shock = integer(s['priceShockPpm'], 0, 1_000_000, 'stress.scenarios.priceShockPpm')
            raw, liquidatable = F(0), []
            for pid, value, debt, threshold in parsed:
                shocked = value * (1_000_000 - shock) / 1_000_000
                raw += max(F(0), debt - shocked)
                if shocked * threshold / 1_000_000 < debt:
                    liquidatable.append(pid)
            results.append({'scenarioId': s['scenarioId'], 'priceShockPpm': shock, 'rawBadDebtMinor': ratio(raw),
                            'badDebtMinor': str(posted(raw)), 'badDebtShareOfTvl': ratio(raw / tvl),
                            'liquidatablePositions': liquidatable})
        worst_share = max(F(r['badDebtShareOfTvl']['numerator']) / F(r['badDebtShareOfTvl']['denominator']) for r in results)
        tier = ('critical' if worst_share * 1_000_000 >= bad_critical else 'high' if worst_share * 1_000_000 >= bad_high
                else 'elevated' if worst_share > 0 else 'low')
        dims['economic'] = {'tier': tier, 'rule': 'instantaneous_gap_bad_debt_no_liquidation_before_shock',
                            'currency': stress['currency'], 'minorDigits': stress['minorDigits'], 'tvlMinor': str(tvl),
                            'scenarios': results, 'worstBadDebtShareOfTvl': ratio(worst_share)}

    resolved = [d for d in DIMENSIONS if dims[d]['tier'] != 'unresolved']
    unresolved = [d for d in DIMENSIONS if d not in resolved]

    def score(tiers):
        mass = sum(weights[d] for d in resolved)
        if not mass:
            return None
        return F(sum(weights[d] * TIERS.index(tiers[d]) for d in resolved) * 100, 3 * mass)

    tiers = {d: dims[d]['tier'] for d in resolved}
    composite = score(tiers)
    sensitivity = []
    for d in resolved:
        index = TIERS.index(tiers[d])
        row = {'dimension': d}
        for label, step in (('oneTierBetter', -1), ('oneTierWorse', 1)):
            if 0 <= index + step < len(TIERS):
                alt = score({**tiers, d: TIERS[index + step]})
                row[label] = {'score': ratio(alt), 'delta': ratio(alt - composite)}
            else:
                row[label] = None
        sensitivity.append(row)
    composite_tier = worst(tiers.values()) if tiers else None
    covered_weight = F(sum(weights[d] for d in resolved), 1_000_000)
    timeline.sort(key=lambda r: (r['date'], r['event'], r.get('incidentId') or r.get('assessmentId') or r.get('address')))
    return {**meta, 'protocolId': c['protocolId'], 'chain': c['chain'], 'asOfDate': c['asOfDate'],
            'codeIdentity': {a: deployed[a] for a in sorted(deployed)},
            'computationStatus': 'computed_partial_unresolved_evidence' if unresolved else 'computed_provisional',
            'dimensions': {d: dims[d] for d in DIMENSIONS}, 'unresolvedDimensions': unresolved,
            'sourceCoverage': {'resolvedDimensions': len(resolved), 'totalDimensions': len(DIMENSIONS),
                               'resolvedWeightShare': ratio(covered_weight)},
            'composite': {'policy': 'weighted_tier_points_over_resolved_dimensions_with_worst_tier_floor',
                          'score0To100': None if composite is None else ratio(composite),
                          'score0To100Posted': None if composite is None else str(posted(composite)),
                          'tier': composite_tier, 'criticalFloorApplied': composite_tier == 'critical',
                          'isSecurityAssurance': False},
            'scoreSensitivity': sensitivity, 'timeline': timeline,
            'specialistReview': 'required_for_all_security_findings',
            'historicalEvaluation': 'not_run_permitted_incident_data_required'}
