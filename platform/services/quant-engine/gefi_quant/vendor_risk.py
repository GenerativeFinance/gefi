"""GF-M09 rule-based vendor risk assessment and point-in-time incident replay.

Rule-based only: versioned, caller-declared scoring rules are applied to approved
vendor records with dated evidence. No predictive model is trained, no contract
text is interpreted and no assurance statement is generated.
"""
from datetime import timedelta
from fractions import Fraction as F
from hashlib import sha256
import re
from .reference_common import fields, decimal, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import amount, day, format_money

VERSION = 'vendor-risk-1.0.0'
MAX_VENDORS = 2000
MAX_RECORDS = 20000
MAX_CHECKPOINTS = 366
COMPONENTS = ('financial', 'operational', 'cyber', 'concentration')
EVIDENCE_COMPONENTS = ('financial', 'cyber')
APPROVAL = ('approved', 'pending', 'rejected')
SEVERITIES = ('material', 'minor')
NAME_SUFFIXES = frozenset('inc incorporated ltd limited llc plc gmbh ag sa sas bv nv corp corporation co company'.split())
UNITS = {'componentScore': 'risk in [0,1], 1 = highest risk (exact ratio)',
         'compositeScore': 'weighted mean of current components in [0,1] (exact ratio)',
         'spend': 'minor currency units (integer string)', 'share': 'vendor spend / approved total spend (exact ratio)',
         'ageDays': 'calendar days from evidence observedOn to asOf', 'rates': 'exact ratios in [0,1]',
         'delayDays': 'calendar days (integer; means are exact ratios)'}
RULES = {'approvedOnly': 'only approvalStatus = approved vendors are scored and enter the spend denominator',
         'pointInTime': 'evidence with observedOn > asOf and incidents with reportedOn > asOf are withheld and counted',
         'evidenceSelection': 'latest evidence per (vendor, component) with observedOn <= asOf; same-date duplicates rejected',
         'freshness': 'current iff (asOf - observedOn).days <= evidenceMaxAgeDays[component]; otherwise expired; '
                      'none admitted -> missing. Expired/missing scores are never used and never imputed',
         'financial': 'riskScore of current financial evidence', 'cyber': 'riskScore of current cyber evidence',
         'operational': 'min(1, material*incidentPoints.material + minor*incidentPoints.minor) over incidents with '
                        'occurredOn in (asOf - incidentLookbackDays, asOf] and reportedOn <= asOf; '
                        'no admitted incidents scores 0 for the supplied feed only',
         'concentration': 'vendor annual spend / sum of approved annual spend; missing when that sum is 0',
         'composite': 'sum(w_i*s_i over current components) / sum(w_i over current); null if none current',
         'decomposition': 'contribution_i = w_i*s_i / sum(w_current); contributions sum exactly to composite',
         'compositeBounds': 'lower: non-current components at 0, upper: at 1, both over all weights',
         'actions': 'risk_review iff composite >= reviewThreshold; evidence_refresh per expired/missing component; '
                    'identity_review iff in a merge-candidate group; monitor iff no other action',
         'materialChange': 'with a prior assessment: case opened iff composite is null, |proposed - prior| >= '
                           'materialChangeDelta, or ruleVersion differs; the published score stays at prior',
         'identityMerge': 'group vendors by normalized taxId, or by normalized legal name + country; '
                          'never auto-merged; spend is never combined in scoring'}
ASSURANCE_STATEMENT = 'none_generated: expired or missing evidence is reported as such and never as assurance'


def _unit(value, field):
    result = decimal(value, field)
    if not 0 <= result <= 1:
        raise NumericalError('SCORE_RANGE', field)
    return result


def _rules(r):
    fields(r, 'version weights evidenceMaxAgeDays incidentLookbackDays incidentPoints reviewThreshold materialChangeDelta',
           'ruleSet')
    fields(r['weights'], ' '.join(COMPONENTS), 'ruleSet.weights')
    weights = {}
    for k in COMPONENTS:
        weights[k] = decimal(r['weights'][k], 'ruleSet.weights.' + k)
        if weights[k] < 0:
            raise NumericalError('WEIGHT_RANGE', 'ruleSet.weights.' + k)
    if sum(weights.values()) == 0:
        raise NumericalError('WEIGHTS_ZERO', 'ruleSet.weights')
    fields(r['evidenceMaxAgeDays'], ' '.join(EVIDENCE_COMPONENTS), 'ruleSet.evidenceMaxAgeDays')
    fields(r['incidentPoints'], ' '.join(SEVERITIES), 'ruleSet.incidentPoints')
    delta = decimal(r['materialChangeDelta'], 'ruleSet.materialChangeDelta')
    if not 0 < delta <= 1:
        raise NumericalError('CHANGE_DELTA_RANGE', 'ruleSet.materialChangeDelta')
    return {'version': identity(r['version'], 'ruleSet.version'), 'weights': weights,
            'maxAge': {k: integer(r['evidenceMaxAgeDays'][k], 0, 3660, 'ruleSet.evidenceMaxAgeDays.' + k)
                       for k in EVIDENCE_COMPONENTS},
            'lookback': integer(r['incidentLookbackDays'], 1, 3660, 'ruleSet.incidentLookbackDays'),
            'points': {k: _unit(r['incidentPoints'][k], 'ruleSet.incidentPoints.' + k) for k in SEVERITIES},
            'threshold': _unit(r['reviewThreshold'], 'ruleSet.reviewThreshold'), 'delta': delta}


def _list(value, field, upper, lower=0):
    if not isinstance(value, list) or not lower <= len(value) <= upper:
        raise NumericalError('RECORD_COUNT', field)
    return value


def _vendors(vs):
    out = {}
    for v in _list(vs, 'vendors', MAX_VENDORS, 1):
        fields(v, 'id legalName taxId country category approvalStatus annualSpendMinor', 'vendors')
        vid = identity(v['id'], 'vendors.id')
        if vid in out:
            raise NumericalError('DUPLICATE_VENDOR_ID', 'vendors.id')
        if not isinstance(v['legalName'], str) or not 1 <= len(v['legalName'].strip()) <= 200:
            raise NumericalError('INVALID_NAME', 'vendors.legalName')
        if v['taxId'] is not None and (not isinstance(v['taxId'], str) or not re.fullmatch(r'[A-Za-z0-9 ./-]{1,40}', v['taxId'])):
            raise NumericalError('INVALID_TAX_ID', 'vendors.taxId')
        if not isinstance(v['country'], str) or not re.fullmatch('[A-Z]{2}', v['country']):
            raise NumericalError('INVALID_COUNTRY', 'vendors.country')
        if v['approvalStatus'] not in APPROVAL:
            raise NumericalError('INVALID_APPROVAL_STATUS', 'vendors.approvalStatus')
        spend = amount(v['annualSpendMinor'], 'vendors.annualSpendMinor')
        if spend < 0:
            raise NumericalError('NEGATIVE_DOMAIN', 'vendors.annualSpendMinor')
        out[vid] = {'id': vid, 'legalName': v['legalName'], 'taxId': v['taxId'], 'country': v['country'],
                    'category': identity(v['category'], 'vendors.category'), 'approved': v['approvalStatus'] == 'approved',
                    'spend': spend}
    return out


def _evidence(es, vendors):
    out, ids, seen = [], set(), set()
    for e in _list(es, 'evidence', MAX_RECORDS):
        fields(e, 'id vendorId component observedOn riskScore source', 'evidence')
        eid = identity(e['id'], 'evidence.id')
        if eid in ids:
            raise NumericalError('DUPLICATE_EVIDENCE_ID', 'evidence.id')
        ids.add(eid)
        if identity(e['vendorId'], 'evidence.vendorId') not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'evidence.vendorId')
        if e['component'] not in EVIDENCE_COMPONENTS:
            raise NumericalError('INVALID_COMPONENT', 'evidence.component')
        on = day(e['observedOn'], 'evidence.observedOn')
        key = (e['vendorId'], e['component'], on)
        if key in seen:
            raise NumericalError('EVIDENCE_DATE_CONFLICT', 'evidence.observedOn')
        seen.add(key)
        out.append({'id': eid, 'vendorId': e['vendorId'], 'component': e['component'], 'on': on,
                    'score': _unit(e['riskScore'], 'evidence.riskScore'), 'source': identity(e['source'], 'evidence.source')})
    return out


def _incidents(xs, vendors):
    out, ids = [], set()
    for x in _list(xs, 'incidents', MAX_RECORDS):
        fields(x, 'id vendorId occurredOn reportedOn severity', 'incidents')
        xid = identity(x['id'], 'incidents.id')
        if xid in ids:
            raise NumericalError('DUPLICATE_INCIDENT_ID', 'incidents.id')
        ids.add(xid)
        if identity(x['vendorId'], 'incidents.vendorId') not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'incidents.vendorId')
        if x['severity'] not in SEVERITIES:
            raise NumericalError('INVALID_SEVERITY', 'incidents.severity')
        occurred, reported = day(x['occurredOn'], 'incidents.occurredOn'), day(x['reportedOn'], 'incidents.reportedOn')
        if reported < occurred:
            raise NumericalError('REPORTED_BEFORE_OCCURRED', 'incidents.reportedOn')
        out.append({'id': xid, 'vendorId': x['vendorId'], 'occurred': occurred, 'reported': reported, 'severity': x['severity']})
    return out


def _parse(c):
    format_money('0', c['currency'], c['minorDigits'])
    vendors = _vendors(c['vendors'])
    return _rules(c['ruleSet']), vendors, _evidence(c['evidence'], vendors), _incidents(c['incidents'], vendors)


def _name_key(name):
    tokens = [t for t in re.split('[^a-z0-9]+', name.lower()) if t]
    while len(tokens) > 1 and tokens[-1] in NAME_SUFFIXES:
        tokens.pop()
    return ''.join(tokens)


def _merge_candidates(vendors):
    groups = {}
    for v in vendors.values():
        if v['taxId'] is not None:
            groups.setdefault(('taxId', re.sub('[^A-Z0-9]', '', v['taxId'].upper())), []).append(v['id'])
        groups.setdefault(('nameCountry', _name_key(v['legalName']) + '|' + v['country']), []).append(v['id'])
    total = sum(v['spend'] for v in vendors.values() if v['approved'])
    out = []
    for (basis, key), ids in sorted(groups.items()):
        if len(ids) < 2:
            continue
        ids = sorted(ids)
        taxes = {re.sub('[^A-Z0-9]', '', vendors[i]['taxId'].upper()) for i in ids if vendors[i]['taxId'] is not None}
        conflict = ('conflicting_tax_ids' if basis == 'nameCountry' and len(taxes) > 1 else
                    'conflicting_countries' if basis == 'taxId' and len({vendors[i]['country'] for i in ids}) > 1 else None)
        merged = sum(vendors[i]['spend'] for i in ids if vendors[i]['approved'])
        out.append({'vendorIds': ids, 'matchedOn': basis, 'normalizedKey': key, 'conflict': conflict,
                    'approvalStatuses': {i: 'approved' if vendors[i]['approved'] else 'not_approved' for i in ids},
                    'approvedSpendShareIfMerged': ratio(F(merged, total)) if total else None,
                    'action': 'manual_review_no_auto_merge'})
    return out


def _assess(rules, vendors, evidence, incidents, as_of, merge_ids=frozenset()):
    """Score every approved vendor from information available on as_of only."""
    approved = sorted(v for v in vendors if vendors[v]['approved'])
    total = sum(vendors[v]['spend'] for v in approved)
    withheld = {'evidenceObservedAfterAsOf': 0, 'incidentsReportedAfterAsOf': 0}
    latest = {}
    for e in evidence:
        if not vendors[e['vendorId']]['approved']:
            continue
        if e['on'] > as_of:
            withheld['evidenceObservedAfterAsOf'] += 1
            continue
        k = (e['vendorId'], e['component'])
        if k not in latest or e['on'] > latest[k]['on']:
            latest[k] = e
    counts = {v: dict.fromkeys(SEVERITIES, 0) for v in approved}
    window = as_of - timedelta(days=rules['lookback'])
    for x in incidents:
        if not vendors[x['vendorId']]['approved']:
            continue
        if x['reported'] > as_of:
            withheld['incidentsReportedAfterAsOf'] += 1
        elif window < x['occurred'] <= as_of:
            counts[x['vendorId']][x['severity']] += 1
    w = rules['weights']
    out = {}
    for vid in approved:
        comp, fresh = {}, {}
        for k in EVIDENCE_COMPONENTS:
            e = latest.get((vid, k))
            if e is None:
                fresh[k] = {'status': 'missing', 'evidenceId': None, 'observedOn': None, 'ageDays': None,
                            'maxAgeDays': rules['maxAge'][k], 'source': None, 'lastObservedRiskScore': None}
                comp[k] = None
                continue
            age = (as_of - e['on']).days
            status = 'current' if age <= rules['maxAge'][k] else 'expired'
            fresh[k] = {'status': status, 'evidenceId': e['id'], 'observedOn': e['on'].isoformat(), 'ageDays': age,
                        'maxAgeDays': rules['maxAge'][k], 'source': e['source'], 'lastObservedRiskScore': ratio(e['score'])}
            comp[k] = e['score'] if status == 'current' else None
        n = counts[vid]
        comp['operational'] = min(F(1), n['material'] * rules['points']['material'] + n['minor'] * rules['points']['minor'])
        comp['concentration'] = F(vendors[vid]['spend'], total) if total else None
        current = [k for k in COMPONENTS if comp[k] is not None]
        wc, wall = sum((w[k] for k in current), F(0)), sum(w.values(), F(0))
        weighted = sum((w[k] * comp[k] for k in current), F(0))
        composite = weighted / wc if wc else None
        gaps = [k for k in COMPONENTS if comp[k] is None]
        actions = []
        if composite is not None and composite >= rules['threshold']:
            actions.append('risk_review')
        actions += ['evidence_refresh:' + k for k in gaps]
        if vid in merge_ids:
            actions.append('identity_review')
        out[vid] = {
            'vendorId': vid, 'category': vendors[vid]['category'], 'annualSpendMinor': str(vendors[vid]['spend']),
            'components': {k: {'status': 'current' if comp[k] is not None else
                               (fresh[k]['status'] if k in fresh else 'missing'),
                               'score': ratio(comp[k]) if comp[k] is not None else None,
                               'weight': ratio(w[k]),
                               'contribution': ratio(w[k] * comp[k] / wc) if comp[k] is not None and wc else None}
                           for k in COMPONENTS},
            'evidenceFreshness': fresh, 'incidentCounts': dict(n), 'spendShare': ratio(comp['concentration']) if total else None,
            'compositeScore': ratio(composite) if composite is not None else None,
            'weightCoverage': ratio(wc / wall), 'nonCurrentComponents': gaps,
            'compositeBounds': {'lower': ratio(weighted / wall), 'upper': ratio((weighted + wall - wc) / wall)},
            'actions': actions or ['monitor'], '_composite': composite, '_comp': comp}
    hhi = sum((F(vendors[v]['spend'], total) ** 2 for v in approved), F(0)) if total else None
    return out, withheld, total, hhi


def _priors(ps, vendors, as_of):
    out = {}
    for p in _list(ps, 'priorAssessments', MAX_VENDORS):
        fields(p, 'vendorId ruleVersion asOf compositeScore', 'priorAssessments')
        vid = identity(p['vendorId'], 'priorAssessments.vendorId')
        if vid not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'priorAssessments.vendorId')
        if vid in out:
            raise NumericalError('DUPLICATE_PRIOR', 'priorAssessments.vendorId')
        if day(p['asOf'], 'priorAssessments.asOf') >= as_of:
            raise NumericalError('PRIOR_NOT_BEFORE_ASOF', 'priorAssessments.asOf')
        out[vid] = {'ruleVersion': identity(p['ruleVersion'], 'priorAssessments.ruleVersion'), 'asOf': p['asOf'],
                    'score': _unit(p['compositeScore'], 'priorAssessments.compositeScore')}
    return out


def _strip(row):
    return {k: v for k, v in row.items() if not k.startswith('_')}


def _envelope(meta):
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'assuranceStatements': ASSURANCE_STATEMENT}


def assess_vendors(c):
    """Assess approved vendors at asOf; material changes open a case and hold the published score."""
    fields(c, 'asOf currency minorDigits ruleSet vendors evidence incidents priorAssessments requestedAssurance', 'vendorRisk')
    meta = metadata(c, 'GF-M09', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = day(c['asOf'], 'asOf')
    rules, vendors, evidence, incidents = _parse(c)
    priors = _priors(c['priorAssessments'], vendors, as_of)
    merges = _merge_candidates(vendors)
    merge_ids = frozenset(i for m in merges for i in m['vendorIds'])
    scored, withheld, total, hhi = _assess(rules, vendors, evidence, incidents, as_of, merge_ids)
    rows, cases = [], []
    for vid, row in scored.items():
        proposed, prior = row['_composite'], priors.get(vid)
        reasons = []
        if prior is not None:
            if proposed is None:
                reasons.append('composite_not_computable')
            elif abs(proposed - prior['score']) >= rules['delta']:
                reasons.append('score_delta_at_or_above_threshold')
            if prior['ruleVersion'] != rules['version']:
                reasons.append('rule_version_changed')
        if prior is None:
            published, state = proposed, 'initial'
        elif reasons:
            published, state = prior['score'], 'held_pending_case'
            digest = sha256('|'.join((vid, c['asOf'], rules['version'])).encode()).hexdigest()[:16]
            cases.append({'caseId': 'VR-' + digest, 'vendorId': vid, 'openedOn': c['asOf'], 'status': 'open',
                          'reasons': reasons, 'priorAsOf': prior['asOf'], 'priorRuleVersion': prior['ruleVersion'],
                          'ruleVersion': rules['version'], 'priorScore': ratio(prior['score']),
                          'proposedScore': row['compositeScore'],
                          'delta': ratio(proposed - prior['score']) if proposed is not None else None,
                          'componentSnapshot': {k: {'status': v['status'], 'score': v['score']}
                                                for k, v in row['components'].items()}})
        else:
            published, state = proposed, 'updated'
        rows.append({**_strip(row), 'priorScore': ratio(prior['score']) if prior else None,
                     'publishedScore': ratio(published) if published is not None else None, 'scoreState': state,
                     'caseOpened': bool(reasons)})
    excluded = sorted(v for v in vendors if not vendors[v]['approved'])
    return {**_envelope(meta), 'asOf': c['asOf'], 'ruleVersion': rules['version'], 'currency': c['currency'],
            'minorDigits': c['minorDigits'], 'approvedSpendMinor': str(total),
            'spendConcentrationHhi': ratio(hhi) if hhi is not None else None,
            'vendors': rows, 'materialChangeCases': cases, 'mergeCandidates': merges,
            'excludedNotApprovedVendors': excluded, 'withheld': withheld,
            'reviewQueue': [r['vendorId'] for r in rows if r['actions'] != ['monitor']]}


def _mean(values):
    return ratio(sum(values, F(0)) / len(values)) if values else None


def _rate(n, d):
    return ratio(F(n, d)) if d else None


def replay_incidents(c):
    """Replay checkpoints point-in-time; evaluate risk_review alerts against later material incidents."""
    fields(c, 'currency minorDigits ruleSet vendors evidence incidents checkpoints horizonDays requestedAssurance',
           'vendorReplay')
    meta = metadata(c, 'GF-M09', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    rules, vendors, evidence, incidents = _parse(c)
    points = [day(t, 'checkpoints') for t in _list(c['checkpoints'], 'checkpoints', MAX_CHECKPOINTS, 1)]
    if any(b <= a for a, b in zip(points, points[1:])):
        raise NumericalError('CHECKPOINT_ORDER', 'checkpoints')
    horizon = integer(c['horizonDays'], 1, 3660, 'horizonDays')
    approved = sorted(v for v in vendors if vendors[v]['approved'])
    categories = sorted({vendors[v]['category'] for v in approved})
    policies = ('model', 'incident_history_baseline')
    alerts = {p: {} for p in policies}  # (vendor, checkpoint) -> True
    coverage = {g: dict.fromkeys(('current', 'expired', 'missing'), 0) for g in categories}
    per_point = []
    for t in points:
        scored, withheld, _, _ = _assess(rules, vendors, evidence, incidents, t)
        window = t - timedelta(days=rules['lookback'])
        fired = {'model': [v for v in approved if 'risk_review' in scored[v]['actions']],
                 'incident_history_baseline': [v for v in approved if any(
                     x['vendorId'] == v and x['reported'] <= t and window < x['occurred'] <= t for x in incidents)]}
        for p in policies:
            for v in fired[p]:
                alerts[p][(v, t)] = True
        for v in approved:
            for k in EVIDENCE_COMPONENTS:
                coverage[vendors[v]['category']][scored[v]['evidenceFreshness'][k]['status']] += 1
        per_point.append({'checkpoint': t.isoformat(), 'alerts': {p: fired[p] for p in policies}, 'withheld': withheld})
    lo, hi = points[0], points[-1] + timedelta(days=horizon)
    material = sorted((x for x in incidents if x['severity'] == 'material' and vendors[x['vendorId']]['approved']
                       and lo < x['occurred'] <= hi), key=lambda x: (x['occurred'], x['id']))
    results = {}
    for p in policies:
        hits, by_cat, detail, leads, delays = {}, {g: {'alerts': 0, 'truePositiveAlerts': 0, 'materialIncidents': 0,
                                                       'missedMaterialIncidents': 0} for g in categories}, [], [], []
        for (v, t) in alerts[p]:
            tp = any(x['vendorId'] == v and t < x['occurred'] <= t + timedelta(days=horizon) for x in material)
            hits[(v, t)] = tp
            by_cat[vendors[v]['category']]['alerts'] += 1
            by_cat[vendors[v]['category']]['truePositiveAlerts'] += tp
        for x in material:
            v, g = x['vendorId'], vendors[x['vendorId']]['category']
            before = [t for t in points if (v, t) in alerts[p] and x['occurred'] - timedelta(days=horizon) <= t < x['occurred']]
            after = [t for t in points if (v, t) in alerts[p] and t >= x['occurred']]
            lead = (x['occurred'] - before[0]).days if before else None
            delay = None if before or not after else (after[0] - x['occurred']).days
            by_cat[g]['materialIncidents'] += 1
            by_cat[g]['missedMaterialIncidents'] += not before
            if lead is not None:
                leads.append(lead)
            if delay is not None:
                delays.append(delay)
            detail.append({'incidentId': x['id'], 'vendorId': v, 'occurredOn': x['occurred'].isoformat(),
                           'detectedBeforeOccurrence': bool(before), 'leadDays': lead,
                           'reactiveDetectionDelayDays': delay})
        n_alerts, tp_alerts = len(hits), sum(hits.values())
        for g in categories:
            b = by_cat[g]
            b['alertPrecision'] = _rate(b['truePositiveAlerts'], b['alerts'])
        results[p] = {'alerts': n_alerts, 'truePositiveAlerts': tp_alerts, 'alertPrecision': _rate(tp_alerts, n_alerts),
                      'materialIncidents': len(material), 'missedMaterialIncidents': sum(not d['detectedBeforeOccurrence'] for d in detail),
                      'missedIncidentIds': [d['incidentId'] for d in detail if not d['detectedBeforeOccurrence']],
                      'reviewerWorkload': {'totalAlerts': n_alerts, 'alertsPerCheckpoint': [len(r['alerts'][p]) for r in per_point],
                                           'meanAlertsPerCheckpoint': ratio(F(n_alerts, len(points)))},
                      'meanLeadDays': _mean(leads), 'meanReactiveDetectionDelayDays': _mean(delays),
                      'incidents': detail, 'byCategory': by_cat}
    slots = {g: sum(coverage[g].values()) for g in categories}
    return {**_envelope(meta), 'ruleVersion': rules['version'], 'checkpoints': [t.isoformat() for t in points],
            'horizonDays': horizon, 'evaluationWindow': {'afterExclusive': lo.isoformat(), 'throughInclusive': hi.isoformat()},
            'baselineRules': {'incident_history_baseline': 'alert iff >= 1 incident (any severity) with reportedOn <= t '
                                                           'and occurredOn in (t - incidentLookbackDays, t]'},
            'evaluationRules': {'alert': 'model alert = risk_review action at checkpoint t',
                                'truePositive': 'alert (v, t) followed by a material incident of v with occurredOn in (t, t + horizonDays]',
                                'missed': 'material incident in the window with no alert of v at t in [occurredOn - horizonDays, occurredOn)',
                                'leadDays': 'occurredOn - earliest qualifying alert checkpoint',
                                'reactiveDetectionDelayDays': 'missed incidents only: first alert checkpoint >= occurredOn minus occurredOn',
                                'sourceCoverage': 'per category: (vendor, financial|cyber, checkpoint) slots by freshness status',
                                'materialChangeCases': 'not applied in replay; proposed scores are evaluated'},
            'perCheckpoint': per_point, 'policies': results,
            'sourceCoverageByCategory': {g: {'slots': slots[g], **{s + 'Rate': _rate(n, slots[g]) for s, n in coverage[g].items()}}
                                         for g in categories},
            'thresholdSelection': 'caller-declared ruleSet only; none chosen from replay outcomes',
            'utilityClaim': 'none: synthetic-fixture arithmetic only'}
