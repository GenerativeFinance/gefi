"""GF-M16 tax-residency indication from caller-declared, versioned and dated rule sets.

Research reference only and not tax advice. Rule sets are caller-declared configuration
(synthetic in tests); nothing here states any real jurisdiction's law or any treaty's text.
The engine applies day-count tests and then, when declared, a fixed treaty tie-breaker
order to caller-supplied facts. Unknown facts that could change the result block a
conclusion (`insufficient_information`); they are never guessed.
"""
from datetime import timedelta
from fractions import Fraction as F
from .reference_common import fields, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day

VERSION = 'tax-residency-1.0.0'
MAX_RULE_SETS = 100
MAX_STAYS = 2000
MAX_CASES = 500
TIE_BREAKERS = ('permanent_home', 'centre_of_vital_interests', 'habitual_abode', 'nationality', 'mutual_agreement')
FACT_FOR = {'permanent_home': 'permanentHome', 'centre_of_vital_interests': 'centreOfVitalInterests',
            'habitual_abode': 'habitualAbode', 'nationality': 'nationality'}
OUTCOMES = ('resident', 'dual_resident', 'not_resident_in_declared_jurisdictions', 'insufficient_information',
            'unresolved_mutual_agreement_required')
LIMITATION = ('Not tax advice. This is an indication computed from caller-declared rule sets and caller-supplied '
              'facts; it is not a legal conclusion, does not state any real jurisdiction\'s law or treaty, and '
              'requires review by a qualified professional. Residency is assessed separately from reportability, '
              'which is not assessed.')
UNITS = {'days': 'calendar days (integer), counted inside the inclusive assessment period',
         'dates': 'ISO calendar dates (proleptic Gregorian, leap days counted)',
         'rates': 'fraction of evaluated cases (exact ratio)'}
RULES = {
    'ruleSetSelection': 'ruleSetRef {id, version} must name exactly one declared rule set; unknown -> UNKNOWN_RULE_SET',
    'effectiveDates': 'effectiveFrom <= asOfDate <= effectiveTo (null = open-ended), else RULE_SET_NOT_EFFECTIVE',
    'pointInTime': 'facts recorded after asOfDate are withheld, counted and treated as missing',
    'stays': 'arrival <= departure; stays (any jurisdiction) may share only a boundary travel day, else OVERLAPPING_STAYS',
    'dayCount': 'partialDaysCount true: arrival..departure inclusive; false: only days strictly between arrival and '
                'departure; days in one jurisdiction counted once; only days inside the period',
    'unaccountedDays': 'period days covered by no stay (arrival..departure inclusive, any jurisdiction)',
    'dayCountTest': 'counted >= threshold -> met; counted + unaccounted >= threshold -> indeterminate; else not_met',
    'domesticStage': 'any indeterminate -> insufficient_information; none met -> not_resident_in_declared_jurisdictions; '
                     'one met -> resident (decisive day_count:<J>); both met -> tie-breaker stage',
    'tieBreakerStage': 'treatyTieBreaker false -> dual_resident; true -> steps in order permanent_home, '
                       'centre_of_vital_interests, habitual_abode, nationality, mutual_agreement',
    'tieBreakerSteps': 'missing fact -> insufficient_information; permanent_home / nationality decide when exactly one '
                       'jurisdiction is listed; centre_of_vital_interests / habitual_abode decide when one jurisdiction '
                       'is named; otherwise not_decisive and the next step applies; reaching mutual_agreement -> '
                       'unresolved_mutual_agreement_required',
    'reportability': 'not assessed; kept separate from residency'}


def _rule_sets(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_RULE_SETS:
        raise NumericalError('RULE_SET_COUNT', 'ruleSets')
    out = {}
    for r in rows:
        fields(r, 'id version effectiveFrom effectiveTo jurisdictions dayCountTests partialDaysCount '
                  'treatyTieBreaker tieBreakerOrder', 'ruleSets')
        key = (identity(r['id'], 'ruleSets.id'), identity(r['version'], 'ruleSets.version'))
        if key in out:
            raise NumericalError('DUPLICATE_RULE_SET', 'ruleSets')
        start = day(r['effectiveFrom'], 'ruleSets.effectiveFrom')
        end = None if r['effectiveTo'] is None else day(r['effectiveTo'], 'ruleSets.effectiveTo')
        if end is not None and end < start:
            raise NumericalError('RULE_SET_DATES', 'ruleSets.effectiveTo')
        js = r['jurisdictions']
        if not isinstance(js, list) or len(js) != 2:
            raise NumericalError('JURISDICTION_COUNT', 'ruleSets.jurisdictions')
        js = [identity(j, 'ruleSets.jurisdictions') for j in js]
        if js[0] == js[1]:
            raise NumericalError('DUPLICATE_JURISDICTION', 'ruleSets.jurisdictions')
        tests = r['dayCountTests']
        if not isinstance(tests, list):
            raise NumericalError('DAY_COUNT_TESTS', 'ruleSets.dayCountTests')
        thresholds = {}
        for t in tests:
            fields(t, 'jurisdiction thresholdDays', 'ruleSets.dayCountTests')
            if t['jurisdiction'] not in js or t['jurisdiction'] in thresholds:
                raise NumericalError('DAY_COUNT_TESTS', 'ruleSets.dayCountTests')
            thresholds[t['jurisdiction']] = integer(t['thresholdDays'], 1, 366, 'ruleSets.dayCountTests.thresholdDays')
        if set(thresholds) != set(js):
            raise NumericalError('DAY_COUNT_TESTS', 'ruleSets.dayCountTests')
        for flag in ('partialDaysCount', 'treatyTieBreaker'):
            if type(r[flag]) is not bool:
                raise NumericalError('INVALID_BOOLEAN', 'ruleSets.' + flag)
        if r['tieBreakerOrder'] != list(TIE_BREAKERS):
            raise NumericalError('TIE_BREAKER_ORDER', 'ruleSets.tieBreakerOrder')
        out[key] = {'id': key[0], 'version': key[1], 'start': start, 'end': end, 'effectiveFrom': r['effectiveFrom'],
                    'effectiveTo': r['effectiveTo'], 'jurisdictions': sorted(js), 'thresholds': thresholds,
                    'partial': r['partialDaysCount'], 'treaty': r['treatyTieBreaker']}
    return out


def _select(sets, ref, as_of):
    fields(ref, 'id version', 'ruleSetRef')
    key = (ref['id'], ref['version'])
    if key not in sets:
        raise NumericalError('UNKNOWN_RULE_SET', 'ruleSetRef')
    rs = sets[key]
    if as_of < rs['start'] or (rs['end'] is not None and as_of > rs['end']):
        raise NumericalError('RULE_SET_NOT_EFFECTIVE', 'asOfDate')
    return rs


def _period(p):
    fields(p, 'start end', 'period')
    start, end = day(p['start'], 'period.start'), day(p['end'], 'period.end')
    if end < start or (end - start).days >= 366:
        raise NumericalError('PERIOD_RANGE', 'period')
    return start, end


def _dates(a, b):
    return {a + timedelta(days=i) for i in range((b - a).days + 1)} if b >= a else set()


def _fact(f, field, rs):
    fields(f, 'id value sourceId recordedDate', field)
    js, v = rs['jurisdictions'], f['value']
    if field in ('permanentHome', 'nationality'):
        ok = isinstance(v, list) and len(set(map(str, v))) == len(v) and all(x in js for x in v)
    elif field == 'centreOfVitalInterests':
        ok = v in js or v == 'undeterminable'
    else:
        ok = v in js or v in ('both', 'neither')
    if not ok:
        raise NumericalError('INVALID_FACT_VALUE', field + '.value')
    return {'id': identity(f['id'], field + '.id'), 'value': sorted(v) if isinstance(v, list) else v,
            'sourceId': identity(f['sourceId'], field + '.sourceId'), 'recorded': day(f['recordedDate'], field + '.recordedDate')}


def _facts(facts, rs, as_of):
    fields(facts, 'presence permanentHome centreOfVitalInterests habitualAbode nationality', 'facts')
    stays = facts['presence']
    if not isinstance(stays, list) or len(stays) > MAX_STAYS:
        raise NumericalError('STAY_COUNT', 'facts.presence')
    ids, withheld, current = set(), [], []
    for s in stays:
        fields(s, 'id jurisdiction arrival departure sourceId recordedDate', 'facts.presence')
        sid = identity(s['id'], 'facts.presence.id')
        if sid in ids:
            raise NumericalError('DUPLICATE_FACT_ID', 'facts.presence.id')
        ids.add(sid)
        a, d = day(s['arrival'], 'facts.presence.arrival'), day(s['departure'], 'facts.presence.departure')
        if d < a:
            raise NumericalError('STAY_DATES', 'facts.presence')
        row = {'id': sid, 'jurisdiction': identity(s['jurisdiction'], 'facts.presence.jurisdiction'),
               'arrival': a, 'departure': d, 'sourceId': identity(s['sourceId'], 'facts.presence.sourceId')}
        if day(s['recordedDate'], 'facts.presence.recordedDate') > as_of:
            withheld.append(sid)
        else:
            current.append(row)
    current.sort(key=lambda r: (r['arrival'], r['departure'], r['id']))
    latest = None
    for r in current:
        if latest is not None and r['arrival'] < latest:
            raise NumericalError('OVERLAPPING_STAYS', 'facts.presence')
        latest = r['departure'] if latest is None else max(latest, r['departure'])
    ties = {}
    for name in FACT_FOR.values():
        f = facts[name]
        if f is None:
            ties[name] = None
            continue
        f = _fact(f, name, rs)
        if f['id'] in ids:
            raise NumericalError('DUPLICATE_FACT_ID', name + '.id')
        ids.add(f['id'])
        if f['recorded'] > as_of:
            withheld.append(f['id'])
            ties[name] = 'withheld'
        else:
            ties[name] = f
    return current, ties, sorted(withheld)


def _ranges(days):
    out, run = [], None
    for d in sorted(days):
        if run and d == run[1] + timedelta(days=1):
            run[1] = d
        else:
            run = [d, d]
            out.append(run)
    return [{'start': a.isoformat(), 'end': b.isoformat()} for a, b in out]


def _day_counts(stays, rs, start, end):
    period = _dates(start, end)
    covered = set()
    for s in stays:
        covered |= _dates(s['arrival'], s['departure']) & period
    unaccounted = period - covered
    counts = {}
    for j in rs['jurisdictions']:
        days, used = set(), []
        for s in stays:
            if s['jurisdiction'] != j:
                continue
            if _dates(s['arrival'], s['departure']) & period:
                used.append(s['id'])
            if rs['partial']:
                days |= _dates(s['arrival'], s['departure'])
            else:
                days |= _dates(s['arrival'] + timedelta(days=1), s['departure'] - timedelta(days=1))
        n, t = len(days & period), rs['thresholds'][j]
        result = 'met' if n >= t else 'indeterminate' if n + len(unaccounted) >= t else 'not_met'
        counts[j] = {'countedDays': n, 'thresholdDays': t, 'result': result, 'factsUsed': sorted(used)}
    return len(period), unaccounted, counts


def _classify(as_of, start, end, rs, facts):
    stays, ties, withheld = _facts(facts, rs, as_of)
    period_days, unaccounted, counts = _day_counts(stays, rs, start, end)
    trace, missing = [], []
    for j in rs['jurisdictions']:
        trace.append({'step': 'day_count:' + j, 'unaccountedDays': len(unaccounted), **counts[j]})
    met = [j for j in rs['jurisdictions'] if counts[j]['result'] == 'met']
    indeterminate = [j for j in rs['jurisdictions'] if counts[j]['result'] == 'indeterminate']
    outcome, resident, decisive = None, None, None
    if indeterminate:
        outcome = 'insufficient_information'
        missing.append({'fact': 'presence', 'reason': 'unaccounted_days_could_change_day_count_test',
                        'jurisdictions': indeterminate, 'unaccountedDays': len(unaccounted),
                        'unaccountedRanges': _ranges(unaccounted)})
    elif not met:
        outcome, decisive = 'not_resident_in_declared_jurisdictions', 'day_count_tests'
    elif len(met) == 1:
        outcome, resident, decisive = 'resident', met[0], 'day_count:' + met[0]
    elif not rs['treaty']:
        outcome, decisive = 'dual_resident', 'day_count_tests'
    else:
        for step in TIE_BREAKERS:
            if step == 'mutual_agreement':
                trace.append({'step': 'tie_breaker:mutual_agreement', 'result': 'not_decidable_by_rules', 'factsUsed': []})
                outcome, decisive = 'unresolved_mutual_agreement_required', 'tie_breaker:mutual_agreement'
                break
            name = FACT_FOR[step]
            f = ties[name]
            if f is None or f == 'withheld':
                reason = 'recorded_after_as_of_date' if f == 'withheld' else 'not_supplied'
                trace.append({'step': 'tie_breaker:' + step, 'result': 'missing_fact', 'factsUsed': []})
                missing.append({'fact': name, 'reason': reason})
                outcome = 'insufficient_information'
                break
            v = f['value']
            chosen = (v[0] if len(v) == 1 else None) if isinstance(v, list) else (v if v in rs['jurisdictions'] else None)
            trace.append({'step': 'tie_breaker:' + step, 'value': v, 'result': 'decided' if chosen else 'not_decisive',
                          'factsUsed': [f['id']]})
            if chosen:
                outcome, resident, decisive = 'resident', chosen, 'tie_breaker:' + step
                break
    used = sorted({i for t in trace for i in t['factsUsed']})
    all_stays = sorted(s['id'] for s in stays if _dates(s['arrival'], s['departure']) & _dates(start, end))
    return {'outcome': outcome, 'residentJurisdiction': resident,
            'domesticResidence': met if not indeterminate else None,
            'decisiveRule': decisive, 'trace': trace, 'factsUsed': used, 'staysInPeriod': all_stays,
            'missingFacts': missing, 'withheldFactIds': withheld, 'withheldFactCount': len(withheld),
            'periodDays': period_days, 'unaccountedDays': len(unaccounted),
            '_counts': counts}


def _rule_set_out(rs):
    return {'id': rs['id'], 'version': rs['version'], 'effectiveFrom': rs['effectiveFrom'],
            'effectiveTo': rs['effectiveTo'], 'jurisdictions': rs['jurisdictions'],
            'thresholdDays': dict(sorted(rs['thresholds'].items())), 'partialDaysCount': rs['partial'],
            'treatyTieBreaker': rs['treaty'], 'tieBreakerOrder': list(TIE_BREAKERS),
            'declaration': 'caller-declared configuration; not a statement of any real jurisdiction\'s law'}


def classify_tax_residency(c):
    """Apply one selected, effective rule set to dated facts and return an indication with its trace."""
    fields(c, 'asOfDate period ruleSets ruleSetRef facts requestedAssurance', 'taxResidency')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = day(c['asOfDate'], 'asOfDate')
    start, end = _period(c['period'])
    rs = _select(_rule_sets(c['ruleSets']), c['ruleSetRef'], as_of)
    result = _classify(as_of, start, end, rs, c['facts'])
    result.pop('_counts')
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': LIMITATION, 'notTaxAdvice': True, 'reportability': 'not_assessed',
            'asOfDate': c['asOfDate'], 'period': {'start': c['period']['start'], 'end': c['period']['end']},
            'ruleSet': _rule_set_out(rs), **result}


def _baseline(counts, rs):
    met = [j for j in rs['jurisdictions'] if counts[j]['countedDays'] >= counts[j]['thresholdDays']]
    if not met:
        return 'not_resident_in_declared_jurisdictions', None
    if len(met) == 1:
        return 'resident', met[0]
    return 'dual_resident', None


def evaluate_residency_cases(c):
    """Agreement and insufficient-information rates on labelled synthetic cases, with a day-count-only baseline."""
    fields(c, 'ruleSets cases requestedAssurance', 'residencyEvaluation')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    sets = _rule_sets(c['ruleSets'])
    cases = c['cases']
    if not isinstance(cases, list) or not 1 <= len(cases) <= MAX_CASES:
        raise NumericalError('CASE_COUNT', 'cases')
    rows, seen = [], set()
    for k in cases:
        fields(k, 'id asOfDate period ruleSetRef facts expected', 'cases')
        cid = identity(k['id'], 'cases.id')
        if cid in seen:
            raise NumericalError('DUPLICATE_CASE_ID', 'cases.id')
        seen.add(cid)
        exp = k['expected']
        fields(exp, 'outcome residentJurisdiction', 'cases.expected')
        if exp['outcome'] not in OUTCOMES:
            raise NumericalError('INVALID_OUTCOME', 'cases.expected.outcome')
        if (exp['outcome'] == 'resident') != (exp['residentJurisdiction'] is not None):
            raise NumericalError('EXPECTED_JURISDICTION', 'cases.expected.residentJurisdiction')
        as_of = day(k['asOfDate'], 'cases.asOfDate')
        start, end = _period(k['period'])
        rs = _select(sets, k['ruleSetRef'], as_of)
        r = _classify(as_of, start, end, rs, k['facts'])
        b = _baseline(r['_counts'], rs)
        got = (r['outcome'], r['residentJurisdiction'])
        want = (exp['outcome'], exp['residentJurisdiction'])
        rows.append({'caseId': cid, 'ruleSet': {'id': rs['id'], 'version': rs['version']},
                     'predicted': {'outcome': got[0], 'residentJurisdiction': got[1], 'decisiveRule': r['decisiveRule']},
                     'expected': dict(exp), 'agrees': got == want,
                     'baseline': {'outcome': b[0], 'residentJurisdiction': b[1]}, 'baselineAgrees': b == want,
                     'missingFacts': [m['fact'] for m in r['missingFacts']]})
    n = len(rows)
    decisive = {}
    for row in rows:
        key = row['predicted']['decisiveRule'] or 'none_insufficient_information'
        decisive[key] = decisive.get(key, 0) + 1
    labelled_insufficient = [r for r in rows if r['expected']['outcome'] == 'insufficient_information']
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': LIMITATION, 'notTaxAdvice': True, 'caseCount': n, 'cases': rows,
            'agreementRate': ratio(F(sum(r['agrees'] for r in rows), n)),
            'insufficientInformationRate': ratio(F(sum(r['predicted']['outcome'] == 'insufficient_information' for r in rows), n)),
            'labelledInsufficientInformationRate': ratio(F(len(labelled_insufficient), n)),
            'abstentionRecallOnLabelledInsufficient': ratio(F(sum(r['agrees'] for r in labelled_insufficient),
                                                              len(labelled_insufficient))) if labelled_insufficient else None,
            'decisiveRuleCounts': dict(sorted(decisive.items())),
            'baseline': {'rule': 'day-count tests only; unaccounted days treated as absent; both met -> dual_resident; '
                                 'never abstains and applies no tie-breaker',
                         'agreementRate': ratio(F(sum(r['baselineAgrees'] for r in rows), n)),
                         'insufficientInformationRate': ratio(F(0))},
            'agreementDefinition': 'predicted (outcome, residentJurisdiction) equals the label exactly',
            'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'agreement with caller labels on synthetic cases; no benchmark substitutes for professional '
                          'assessment'}
