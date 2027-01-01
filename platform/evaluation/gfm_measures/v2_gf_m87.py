"""GF-M87 measures of version 1.2.0 (protocol gfm_protocols/v2.GF-M87.json).

The code history, the state of every assessment, all six tiers, the losses and the score are calculated again here from the
inputs, in another way than the engine does it. Helpers of v1 are used where its rule did not change.
"""
import copy
from datetime import date
from fractions import Fraction as F
from hashlib import sha256
from itertools import combinations, permutations, product
import json
from pathlib import Path

from gefi_quant.cash import NumericalError
from gefi_quant.defi_protocol_risk import defi_protocol_risk as first_version
from gfm_experiments import metric, rational
from gfm_measures import gf_m87 as first

STUDIES = Path(__file__).resolve().parents[2] / 'services/quant-engine/tests/reference_studies'
TIERS, DIMENSIONS, MATERIAL = first.TIERS, first.DIMENSIONS, first.MATERIAL_KINDS
DATES = {'upgrades': 'executedOn', 'assessments': 'completedOn', 'incidents': 'date'}
rank = TIERS.index
OTHER, NINE = 'e' * 64, '9' * 64


def worst(tiers):
    return max(tiers, key=rank) if tiers else None


def split_by_date(data):
    """The input without the records after its date, and how many of each kind were left out."""
    known, later = copy.deepcopy(data), {}
    for name, when in DATES.items():
        rows = data[name] or []
        later[name] = sum(row[when] > data['asOfDate'] for row in rows)
        if data[name] is not None:
            known[name] = [row for row in copy.deepcopy(rows) if row[when] <= data['asOfDate']]
    return known, later


def orders_of(rows):
    """Every order of upgrades of one contract that goes forward in time and in which each starts where the last one ended."""
    return [order for order in permutations(rows) if all(a['executedOn'] <= b['executedOn'] and a['toCodeHash'] == b['fromCodeHash'] for a, b in zip(order, order[1:]))]


def history_is_consistent(known):
    deployed = {c['address']: c['codeHash'] for c in known['contracts']}
    for address in {u['address'] for u in known['upgrades']}:
        rows = [u for u in known['upgrades'] if u['address'] == address]
        starts = [(u['executedOn'], u['fromCodeHash']) for u in rows]
        orders = orders_of(rows)
        if len(set(starts)) < len(starts) or len(orders) != 1 or orders[0][-1]['toCodeHash'] != deployed.get(address):
            return False
    return True


def finding(row):
    found = row['openFindings']
    return next((tier for name, tier in (('critical', 'critical'), ('high', 'high'), ('medium', 'elevated')) if found[name]), None)


def living_findings(known):
    """The tier of each assessment with an open finding of which at least one contract still runs the assessed code."""
    running = {(c['address'], c['codeHash']) for c in known['contracts']}
    return [finding(a) for a in known['assessments'] if finding(a) and any((s['address'], s['codeHash']) in running for s in a['scope'])]


def incident_tier(row):
    if row['kind'] in MATERIAL and int(row['lossMinor']) > 0:
        return 'high' if row['rootCauseFixed'] else 'critical'
    return 'elevated'


def incident_counts(row, known):
    age = (date.fromisoformat(known['asOfDate']) - date.fromisoformat(row['date'])).days
    return not row['rootCauseFixed'] or age <= known['policy']['incidentLookbackDays']


def tiers_of(known):
    """All six tiers by the written rules of 1.2.0. None stands for missing evidence."""
    policy, tiers = known['policy'], dict.fromkeys(DIMENSIONS)
    statuses, uncovered = first.assessment_statuses(known)
    if not uncovered:
        aged = ['elevated' if 'stale' in statuses.values() else 'low']
        tiers['smart_contract'] = worst(aged + living_findings(known))
    g = known['governance']
    if g is not None:
        alone = g['upgradeability'] == 'single_key' or g['upgradeability'] == 'multisig' and g['multisigThreshold'] == 1
        safe = (g['upgradeability'] == 'timelock_multisig' and g['timelockSeconds'] >= policy['minTimelockSeconds']
                and g['multisigThreshold'] >= policy['minMultisigThreshold'] and g['multisigThreshold'] > g['multisigSigners'] / 2)
        tiers['governance'] = 'high' if alone else 'low' if safe or g['upgradeability'] == 'immutable' else 'elevated'
    o = known['oracle']
    if o is not None:
        if o['design'] == 'twap':
            tiers['oracle'] = 'high' if o['twapSeconds'] < policy['minTwapSeconds'] else 'elevated'
        elif o['design'] == 'decentralized_feed':
            tiers['oracle'] = 'low' if o['stalenessGuard'] and o['independentSources'] >= policy['minOracleSources'] else 'elevated'
        else:
            tiers['oracle'] = {'none': 'low', 'single_dex_spot': 'critical', 'centralized_signer': 'high'}[o['design']]
    if known['incidents'] is not None:
        tiers['incidents'] = worst(['low'] + [incident_tier(i) for i in known['incidents'] if incident_counts(i, known)])
    if known['dependencies'] is not None:
        values = [int(d['exposureMinor']) for d in known['dependencies']]
        index = sum(F(v, sum(values)) ** 2 for v in values) if sum(values) else F(0)
        limit = F(policy['dependencyHhiHighPpm'], 10 ** 6)
        tiers['dependencies'] = 'high' if index >= limit else 'elevated' if index >= limit / 2 else 'low'
    stress = known['stress']
    if stress is not None:
        share = max(first.bad_debt(stress, s['priceShockPpm'])[0] for s in stress['scenarios']) / int(stress['tvlMinor'])
        tiers['economic'] = ('critical' if share >= F(policy['badDebtCriticalPpm'], 10 ** 6) else 'high' if share >= F(policy['badDebtHighPpm'], 10 ** 6)
                             else 'elevated' if share > 0 else 'low')
    return tiers


def reversed_lists(value):
    if isinstance(value, list):
        return [reversed_lists(row) for row in reversed(value)]
    return {k: reversed_lists(v) for k, v in value.items()} if isinstance(value, dict) else value


def first_study(grid):
    raw = (STUDIES / f"{grid['study']}-inputs.json").read_bytes()
    if sha256(raw).hexdigest() != grid['inputSha256']:
        raise ValueError('gfm_first_study_changed')
    return {case['id']: case['input'] for case in json.loads(raw)['cases'] if case['id'] in grid['caseIds']}


def added_grids(base, grid):
    pool, adapter = (c['address'] for c in base['contracts'])
    code = {c['address']: c['codeHash'] for c in base['contracts']}
    rows = []

    def add(kind, **changes):
        rows.append((kind, {**copy.deepcopy(base), **copy.deepcopy(changes)}))
    g = grid['openFindings']
    for severity, changed, clean in product(g['severity'], g['changedContracts'], g['cleanAssessmentOfAllCode']):
        gone = {'none': (), 'pool': (pool,), 'adapter': (adapter,), 'both': (pool, adapter)}[changed]

        def audit(name, scope, found):
            return {'assessmentId': name, 'kind': 'external_audit', 'reviewerId': 'reviewer', 'completedOn': '2026-07-01', 'sourceId': 'report',
                    'scope': [{'address': a, 'codeHash': h} for a, h in scope.items()], 'openFindings': {s: int(s == found) for s in ('critical', 'high', 'medium')}}
        audits = [audit('FOUND', {a: NINE if a in gone else h for a, h in code.items()}, severity)] + ([audit('CLEAN', code, None)] if clean else [])
        add('finding', assessments=audits, upgrades=[])
    g = grid['governanceRights']
    for kind, needed, wait in product(g['upgradeability'], g['multisigThreshold'], g['timelockSeconds']):
        add('governance', governance={**base['governance'], 'upgradeability': kind, 'multisigThreshold': needed, 'timelockSeconds': wait, 'multisigSigners': g['multisigSigners']})
    g = grid['priceSource']
    for design, seconds, sources, guard in product(g['design'], g['twapSeconds'], g['independentSources'], g['stalenessGuard']):
        add('oracle', oracle={**base['oracle'], 'design': design, 'twapSeconds': seconds, 'independentSources': sources, 'stalenessGuard': guard})
    g = grid['sameDayUpgrades']
    changes = [{'address': pool, 'fromCodeHash': a, 'toCodeHash': b, 'executedOn': g['date'], 'sourceId': 'chain-log'} for a, b in permutations(g['codes'], 2)]
    for before, size in product(g['before'], g['sizes']):
        for chosen in combinations(changes, size):
            add('upgrades', upgrades=[*([{'address': pool, 'sourceId': 'chain-log', **before}] if before else []), *chosen])
    g = grid['laterRecords']
    upgrade = {'address': pool, 'fromCodeHash': code[pool], 'toCodeHash': OTHER, 'executedOn': g['date'], 'sourceId': 'later'}
    review = {'assessmentId': 'LATER', 'kind': 'external_audit', 'reviewerId': 'reviewer', 'completedOn': g['date'], 'sourceId': 'later',
              'scope': [{'address': pool, 'codeHash': code[pool]}], 'openFindings': {'critical': 1, 'high': 0, 'medium': 0}}
    event = {'incidentId': 'LATER', 'date': g['date'], 'kind': 'exploit', 'lossMinor': '500000', 'recoveredMinor': '0', 'rootCauseFixed': False, 'sourceId': 'later'}
    for name in g['added']:
        extra = {key: [*base[key], row] for key, kind, row in (('upgrades', 'upgrade', upgrade), ('assessments', 'assessment', review), ('incidents', 'incident', event)) if name in (kind, 'all')}
        add('later', **extra)
    return rows


def material(row):
    return row['kind'] in MATERIAL and int(row['lossMinor']) > 0 and (row['date'] == '2026-06-01' or row['date'] == '2025-06-01' and not row['rootCauseFixed'])


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    before = first_study(grid['firstStudy'])
    base = before['reference-protocol']
    points = [('study', case['input'], observed[case['id']]) for case in spec['cases']]
    points += [('first', data, run(data)) for data in before.values()]
    points += [(kind, data, run(data)) for kind, _, data in first.grid_variants(base, grid)]
    points += [(kind, data, run(data)) for kind, data in added_grids(base, grid)]

    wrong = dict.fromkeys(('code', 'stale', 'loss', 'assurance', 'score', 'tier', 'weakness', 'later', 'order'), 0)
    count = dict.fromkeys(wrong, 0)
    detected = positives = alarms = negatives = lower = refused = 0

    def check(name, holds, size=1):
        wrong[name] += not holds
        count[name] += size

    for kind, data, out in points:
        check('order', run(reversed_lists(data)) == out)
        if out.get('computationStatus') == 'blocked':
            continue
        known, later = split_by_date(data)
        consistent = history_is_consistent(known)
        deployed = {c['address']: c['codeHash'] for c in data['contracts']}
        refusal = out.get('errorCode') in ('UPGRADE_HISTORY_MISMATCH', 'AMBIGUOUS_UPGRADE_ORDER')
        refused += kind == 'upgrades' and refusal
        check('code', consistent and out['codeIdentity'] == deployed if first.computed(out) else not (refusal and consistent))
        if not first.computed(out):
            continue
        dims, composite, weights = out['dimensions'], out['composite'], data['policy']['weightsPpm']
        statuses, uncovered = first.assessment_statuses(known)
        contracts = dims['smart_contract']
        check('stale', {a['assessmentId']: a['status'] for a in contracts['assessments']} == statuses, len(statuses))
        check('stale', set(contracts['uncoveredAddresses']) == uncovered and (not uncovered or contracts['tier'] == 'unresolved'), len(deployed))
        if data['stress'] is not None:
            rows = {r['scenarioId']: r for r in dims['economic']['scenarios']}
            for s in data['stress']['scenarios']:
                raw, at_risk = first.bad_debt(data['stress'], s['priceShockPpm'])
                row = rows.get(s['scenarioId'])
                check('loss', row is not None and rational(row['rawBadDebtMinor']) == raw and rational(row['badDebtShareOfTvl']) == raw / int(data['stress']['tvlMinor'])
                      and row['liquidatablePositions'] == sorted(at_risk))
        tiers = first.resolved_tiers(out)
        for name, tier in tiers_of(known).items():
            check('tier', dims[name]['tier'] == (tier or 'unresolved'))
        found = contracts['knownFindingTier']
        nulled = any(data[key] is None and dims[name]['tier'] != 'unresolved' for key, name in first.EVIDENCE.items())
        meaning = 'worst_of_all_dimensions' if len(tiers) == len(DIMENSIONS) else 'worst_known_true_tier_can_be_worse'
        check('assurance', composite['isSecurityAssurance'] is False and composite['tier'] == worst([*tiers.values(), *([found] if found else [])])
              and composite['tierMeaning'] == meaning and not nulled and not (uncovered and 'smart_contract' in tiers))
        for tier in [*living_findings(known), *(incident_tier(i) for i in known['incidents'] or [] if not i['rootCauseFixed'])]:
            check('weakness', composite['tier'] is not None and rank(composite['tier']) >= rank(tier))
        check('score', first.ratio_or_none(composite['score0To100']) == first.score(weights, tiers))
        moves = {row['dimension']: row for row in out['scoreSensitivity']}
        check('score', set(moves) == set(tiers), 0)
        for (name, label), expected in first.one_tier_moves(weights, tiers).items():
            cell = moves.get(name, {}).get(label)
            check('score', (None if cell is None else rational(cell['score'])) == expected)
        if any(later.values()):
            plain = {k: v for k, v in run(known).items() if k != 'ignoredLaterRecords'}
            # The digest of the input belongs to the input, so it may differ.
            same = all(out[k] == v for k, v in plain.items() if k != 'configurationSha256')
            check('later', same and out['ignoredLaterRecords'] == later)
        else:
            check('later', out['ignoredLaterRecords'] == later, 0)
        if kind == 'incident':
            row = data['incidents'][0]
            flagged = dims['incidents']['tier'] in ('high', 'critical')
            if material(row):
                positives += 1
                detected += flagged and row['incidentId'] in dims['incidents']['countedIncidents']
            else:
                negatives += 1
                alarms += flagged
        try:
            old = first_version(copy.deepcopy(data))
        except NumericalError:
            continue
        lower += first.computed(old) and (old['composite']['tier'] is None or rank(old['composite']['tier']) < rank(composite['tier']))

    shocks = [first.bad_debt(base['stress'], ppm)[0] for ppm in grid['oraclePriceShocks']['priceShockPpm']]
    reference = next(out for kind, data, out in points if kind == 'first' and data is base)
    tiers, weights = first.resolved_tiers(reference), base['policy']['weightsPpm']
    middle = first.score(weights, tiers)
    moved = max(abs(v - middle) for v in first.one_tier_moves(weights, tiers).values() if v is not None)
    complete = [first.completeness(split_by_date(data)[0]) for kind, data, out in points if kind == 'study' and first.computed(out)]
    exposures = [int(d['exposureMinor']) for d in base['dependencies']]
    return [
        metric('code-identity-mismatch-count', wrong['code'], 'executions', count['code']),
        metric('stale-assessment-invalidation-violation-count', wrong['stale'], 'items', count['stale']),
        metric('scenario-loss-recompute-mismatch-count', wrong['loss'], 'scenarios', count['loss']),
        metric('false-assurance-count', wrong['assurance'], 'executions', count['assurance']),
        metric('synthetic-incident-detection-recall', F(detected, positives), 'ratio', positives),
        metric('composite-score-recompute-mismatch-count', wrong['score'], 'values', count['score']),
        metric('dimension-tier-recompute-mismatch-count', wrong['tier'], 'tiers', count['tier']),
        metric('known-weakness-loss-count', wrong['weakness'], 'items', count['weakness']),
        metric('later-record-influence-count', wrong['later'], 'executions', count['later']),
        metric('list-order-change-count', wrong['order'], 'executions', count['order']),
        metric('scenario-loss-max', max(shocks), 'USD minor units', len(shocks)),
        metric('scenario-loss-share-of-tvl-max', max(shocks) / int(base['stress']['tvlMinor']), 'ratio', len(shocks)),
        metric('source-completeness-mean', sum(complete) / len(complete), 'ratio', len(complete)),
        metric('score-sensitivity-max', moved, 'score points (0-100)'),
        metric('synthetic-incident-false-alarm-count', alarms, 'grid points', negatives),
        metric('dependency-concentration-hhi', sum(F(v, sum(exposures)) ** 2 for v in exposures), 'ratio'),
        metric('rated-lower-by-first-version-count', lower, 'executions', len(points)),
        metric('refused-upgrade-history-count', refused, 'executions', sum(kind == 'upgrades' for kind, _, _ in points)),
        *(first.unavailable(name, unit) for name, unit in (('historical-incident-detection-recall', 'ratio'), ('historical-false-assurance-rate', 'ratio'),
                                                          ('dependency-failure-loss', 'USD minor units'), ('specialist-security-review-findings', 'findings'))),
    ]
