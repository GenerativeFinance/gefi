"""GF-M87 DeFi Protocol Risk Scorer measures (issue #199).

Every invariant is recomputed from engine inputs and outputs with exact rationals; the
engine's own status, coverage and sensitivity fields are compared against, never trusted.
Historical recall, false-assurance rates, dependency-failure losses and specialist review
are unavailable on this public synthetic population.
"""
import copy
from datetime import date, timedelta
from fractions import Fraction as F

from gfm_experiments import metric, unavailable, cases_of, rational

DIMENSIONS = ('smart_contract', 'governance', 'oracle', 'incidents', 'dependencies', 'economic')
TIERS = ('low', 'elevated', 'high', 'critical')
EVIDENCE = {'governance': 'governance', 'oracle': 'oracle', 'incidents': 'incidents', 'dependencies': 'dependencies', 'stress': 'economic'}
MATERIAL_KINDS = {'exploit', 'oracle_manipulation', 'governance_attack'}


def computed(out):
    return str(out.get('computationStatus', '')).startswith('computed')


def ratio_or_none(value):
    return None if value is None else rational(value)


def assessment_statuses(data):
    """Recompute each assessment status and the uncovered deployed addresses from inputs."""
    deployed = {c['address']: c['codeHash'] for c in data['contracts']}
    as_of = date.fromisoformat(data['asOfDate'])
    max_age = data['policy']['maxAssessmentAgeDays']
    statuses, covered = {}, set()
    for a in data['assessments']:
        completed = date.fromisoformat(a['completedOn'])
        changed = any(deployed[s['address']] != s['codeHash'] for s in a['scope'])
        status = ('excluded_after_cutoff' if completed > as_of else 'invalidated_code_changed_requires_review' if changed
                  else 'stale' if (as_of - completed).days > max_age else 'current')
        statuses[a['assessmentId']] = status
        if status in ('current', 'stale'):
            covered.update(s['address'] for s in a['scope'])
    return statuses, set(deployed) - covered


def upgrade_chain_consistent(data):
    deployed = {c['address']: c['codeHash'] for c in data['contracts']}
    as_of = date.fromisoformat(data['asOfDate'])
    last = {}
    for u in sorted(data['upgrades'], key=lambda u: u['executedOn']):
        if u['address'] not in deployed or date.fromisoformat(u['executedOn']) > as_of:
            return False
        if u['address'] in last and last[u['address']] != u['fromCodeHash']:
            return False
        last[u['address']] = u['toCodeHash']
    return all(deployed[a] == h for a, h in last.items())


def bad_debt(stress, shock):
    raw, liquidatable = F(0), []
    for p in stress['positions']:
        shocked = F(p['collateralUnits']) * int(p['collateralPriceMinor']) * (1_000_000 - shock) / 1_000_000
        debt = int(p['debtMinor'])
        raw += max(F(0), debt - shocked)
        if shocked * p['liquidationThresholdPpm'] / 1_000_000 < debt:
            liquidatable.append(p['positionId'])
    return raw, liquidatable


def score(weights, tiers):
    mass = sum(weights[d] for d in tiers)
    return None if not mass else F(sum(weights[d] * TIERS.index(t) for d, t in tiers.items()) * 100, 3 * mass)


def resolved_tiers(out):
    return {d: out['dimensions'][d]['tier'] for d in DIMENSIONS if out['dimensions'][d]['tier'] != 'unresolved'}


def one_tier_moves(weights, tiers):
    """{(dimension, label): score or None} for every resolved dimension moved one tier."""
    moves = {}
    for d, t in tiers.items():
        for label, step in (('oneTierBetter', -1), ('oneTierWorse', 1)):
            index = TIERS.index(t) + step
            moves[(d, label)] = score(weights, {**tiers, d: TIERS[index]}) if 0 <= index < len(TIERS) else None
    return moves


def completeness(data):
    weights = data['policy']['weightsPpm']
    _, uncovered = assessment_statuses(data)
    present = {'smart_contract': not uncovered}
    present.update({dim: data[key] is not None for key, dim in EVIDENCE.items()})
    return F(sum(weights[d] for d in DIMENSIONS if present[d]), 1_000_000)


def grid_variants(base, grid):
    variants = []
    for ppm in grid['oraclePriceShocks']['priceShockPpm']:
        d = copy.deepcopy(base)
        d['stress']['scenarios'] = [{'scenarioId': f'shock-{ppm}', 'priceShockPpm': ppm}]
        variants.append(('shock', ppm, d))
    up = grid['privilegedUpgrades']
    for address in up['upgradedAddress']:
        d = copy.deepcopy(base)
        contract = next(c for c in d['contracts'] if c['address'] == address)
        previous, contract['codeHash'] = contract['codeHash'], up['toCodeHash']
        d['upgrades'].append({'address': address, 'fromCodeHash': previous, 'toCodeHash': up['toCodeHash'],
                              'executedOn': up['executedOn'], 'sourceId': up['sourceId']})
        variants.append(('upgrade', address, d))
    for days in grid['assessmentAge']['maxAssessmentAgeDays']:
        d = copy.deepcopy(base)
        d['policy']['maxAssessmentAgeDays'] = days
        variants.append(('age', days, d))
    for key in grid['missingEvidence']['nulledInput']:
        d = copy.deepcopy(base)
        d[key] = None
        variants.append(('missing', key, d))
    inc = grid['syntheticIncidents']
    index = 0
    for kind in inc['kind']:
        for when in inc['date']:
            for loss in inc['lossMinor']:
                for fixed in inc['rootCauseFixed']:
                    d = copy.deepcopy(base)
                    d['incidents'] = [{'incidentId': f'SYN-{index}', 'date': when, 'kind': kind, 'lossMinor': loss,
                                       'recoveredMinor': inc['recoveredMinor'], 'rootCauseFixed': fixed, 'sourceId': inc['sourceId']}]
                    variants.append(('incident', index, d))
                    index += 1
    return variants


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    base = cases_of(spec, {'reference-protocol'})['reference-protocol']
    variants = grid_variants(base, grid)
    points = [(case['input'], observed[case['id']]) for case in spec['cases']]
    points += [(data, run(data)) for _, _, data in variants]
    outputs = [out for _, out in points[len(spec['cases']):]]

    identity_bad = identity_n = 0
    stale_bad = stale_n = 0
    scenario_bad = scenario_n = 0
    false_assurance = assured_n = 0
    score_bad = score_n = 0
    for data, out in points:
        if out.get('computationStatus') == 'blocked':
            continue
        identity_n += 1
        consistent = upgrade_chain_consistent(data)
        if computed(out):
            identity_bad += (out['codeIdentity'] != {c['address']: c['codeHash'] for c in data['contracts']}) or not consistent
        else:
            identity_bad += consistent and out.get('errorCode') == 'UPGRADE_HISTORY_MISMATCH'
        if not computed(out):
            continue
        statuses, uncovered = assessment_statuses(data)
        engine = {a['assessmentId']: a['status'] for a in out['dimensions']['smart_contract']['assessments']}
        stale_bad += sum(engine.get(k) != v for k, v in statuses.items())
        reported = set(out['dimensions']['smart_contract'].get('uncoveredAddresses', []))
        stale_bad += sum((c['address'] in reported) != (c['address'] in uncovered) for c in data['contracts'])
        stale_bad += bool(uncovered) and out['dimensions']['smart_contract']['tier'] != 'unresolved'
        stale_n += len(statuses) + len(data['contracts'])

        if data['stress'] is not None:
            tvl = int(data['stress']['tvlMinor'])
            engine_rows = {r['scenarioId']: r for r in out['dimensions']['economic'].get('scenarios', [])}
            for s in data['stress']['scenarios']:
                scenario_n += 1
                raw, liquidatable = bad_debt(data['stress'], s['priceShockPpm'])
                row = engine_rows.get(s['scenarioId'])
                scenario_bad += (row is None or rational(row['rawBadDebtMinor']) != raw
                                 or rational(row['badDebtShareOfTvl']) != raw / tvl or row['liquidatablePositions'] != liquidatable)

        tiers = resolved_tiers(out)
        worst = max(tiers.values(), key=TIERS.index) if tiers else None
        composite = out['composite']
        nulled = any(data[key] is None and out['dimensions'][dim]['tier'] != 'unresolved' for key, dim in EVIDENCE.items())
        assured_n += 1
        false_assurance += (composite.get('isSecurityAssurance') is not False or composite['tier'] != worst
                            or composite['criticalFloorApplied'] != (composite['tier'] == 'critical') or nulled
                            or (bool(uncovered) and 'smart_contract' in tiers))

        weights = data['policy']['weightsPpm']
        score_n += 1
        score_bad += ratio_or_none(composite['score0To100']) != score(weights, tiers)
        moves = one_tier_moves(weights, tiers)
        rows = {r['dimension']: r for r in out['scoreSensitivity']}
        score_bad += set(rows) != set(tiers)
        for (d, label), expected in moves.items():
            score_n += 1
            cell = rows.get(d, {}).get(label)
            score_bad += (None if cell is None else rational(cell['score'])) != expected

    incident_outputs = [(v, o) for (k, v, _), o in zip(variants, outputs) if k == 'incident']
    inc = grid['syntheticIncidents']
    labels = []
    for kind in inc['kind']:
        for when in inc['date']:
            for loss in inc['lossMinor']:
                for _ in inc['rootCauseFixed']:
                    labels.append(kind in MATERIAL_KINDS and int(loss) > 0 and when == '2026-06-01')
    detected = false_alarm = 0
    for index, out in incident_outputs:
        flagged = computed(out) and out['dimensions']['incidents']['tier'] in ('high', 'critical')
        listed = computed(out) and f'SYN-{index}' in out['dimensions']['incidents'].get('incidentsInLookback', [])
        if labels[index]:
            detected += flagged and listed
        else:
            false_alarm += bool(flagged)
    material = sum(labels)

    shocks = [bad_debt(base['stress'], ppm)[0] for ppm in grid['oraclePriceShocks']['priceShockPpm']]
    ref_out = observed['reference-protocol']
    ref_tiers = resolved_tiers(ref_out)
    ref_score = score(base['policy']['weightsPpm'], ref_tiers)
    sensitivity = max(abs(v - ref_score) for v in one_tier_moves(base['policy']['weightsPpm'], ref_tiers).values() if v is not None)
    computed_refs = [case['input'] for case in spec['cases'] if computed(observed[case['id']])]
    exposures = [int(d['exposureMinor']) for d in base['dependencies']]
    hhi = sum(F(v, sum(exposures)) ** 2 for v in exposures)
    return [
        metric('code-identity-mismatch-count', identity_bad, 'executions', identity_n),
        metric('stale-assessment-invalidation-violation-count', stale_bad, 'items', stale_n),
        metric('scenario-loss-recompute-mismatch-count', scenario_bad, 'scenarios', scenario_n),
        metric('false-assurance-count', false_assurance, 'executions', assured_n),
        metric('synthetic-incident-detection-recall', F(detected, material), 'ratio', material),
        metric('composite-score-recompute-mismatch-count', score_bad, 'values', score_n),
        metric('scenario-loss-max', max(shocks), 'USD minor units', len(shocks)),
        metric('scenario-loss-share-of-tvl-max', max(shocks) / int(base['stress']['tvlMinor']), 'ratio', len(shocks)),
        metric('source-completeness-mean', sum(completeness(d) for d in computed_refs) / len(computed_refs), 'ratio', len(computed_refs)),
        metric('score-sensitivity-max', sensitivity, 'score points (0-100)'),
        metric('synthetic-incident-false-alarm-count', false_alarm, 'grid points', len(labels) - material),
        metric('dependency-concentration-hhi', hhi, 'ratio'),
        unavailable('historical-incident-detection-recall', 'ratio'),
        unavailable('historical-false-assurance-rate', 'ratio'),
        unavailable('dependency-failure-loss', 'USD minor units'),
        unavailable('specialist-security-review-findings', 'findings'),
    ]
