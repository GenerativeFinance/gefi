"""GF-M16 slice 2: additional declared domestic tests and trace completeness.

Research reference only and not tax advice. Extends `tax-residency-1.0.0` (unchanged) with
caller-declared domestic tests evaluated before the tie-breakers: a weighted multi-year
day-count test, a 'ties' test over counted connecting factors, and split-year windows. Rule
sets remain synthetic configuration; nothing here states any real jurisdiction's law or any
treaty. Unknown facts that could change a test make it indeterminate; they are never guessed.
A second helper measures trace completeness (missing, extra, out-of-order steps and result
mismatches) against expert-reviewed decision traces, with the slice-1 trace as baseline.
"""
from datetime import date, timedelta
from fractions import Fraction as F
from .reference_common import fields, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day
from . import tax_residency as s1

VERSION = 'tax-residency-tests-1.0.0'
MAX_DOMESTIC_TESTS = 20
MAX_FACTORS = 20
MAX_CONNECTING_FACTS = 200
MAX_TRACE_STEPS = 64
TEST_KINDS = ('weighted_day_count', 'ties', 'split_year')
TEST_FIELDS = {'weighted_day_count': 'id jurisdiction kind weights thresholdDays minimumCurrentYearDays',
               'ties': 'id jurisdiction kind factors requiredCount minimumDays',
               'split_year': 'id jurisdiction kind minimumWindowDays'}
OUTCOMES = s1.OUTCOMES + ('split_year_sequential_residence',)
UNITS = {**s1.UNITS,
         'weightedDays': 'sum of weight * counted calendar days over declared windows (exact ratio)',
         'factors': 'count of declared connecting factors (integer)',
         'traceMetrics': 'step counts (integer) and step fractions (exact ratio; null when the denominator is 0)'}
RULES = {
    **{k: v for k, v in s1.RULES.items() if k not in ('domesticStage', 'tieBreakerStage')},
    'domesticTests': 'per rule set, 0..20 caller-declared tests (weighted_day_count, ties, split_year), each bound to '
                     'one declared jurisdiction; at most one split_year test per jurisdiction',
    'testOrder': 'trace order: for each jurisdiction (sorted) day_count:<J>, then that jurisdiction\'s residence tests '
                 'in declared order; then split_year steps (sorted jurisdiction); then tie-breakers. Every residence '
                 'test is evaluated (no short-circuit)',
    'priorWindows': 'window k = the assessment period shifted back k calendar years; 29 February maps to 28 February',
    'weightedDayCount': 'lower = sum w_k * counted_k, upper = sum w_k * (counted_k + unaccounted_k); counted under the '
                        'rule set partialDaysCount rule. met: lower >= thresholdDays and counted_0 >= '
                        'minimumCurrentYearDays (null = no minimum); indeterminate: not met but upper >= threshold and '
                        'counted_0 + unaccounted_0 >= minimum; else not_met',
    'ties': 'present = declared factors with a current fact present=true; unknown = declared factors with no current '
            'fact (missing or recorded after asOfDate). met: present >= requiredCount and countedDays >= minimumDays '
            '(null = no minimum); indeterminate: not met but present + unknown >= requiredCount and countedDays + '
            'unaccountedDays >= minimumDays; else not_met',
    'domesticCombination': 'a jurisdiction is domestically resident if any residence test (day_count, '
                           'weighted_day_count, ties) is met; otherwise indeterminate if any is indeterminate; '
                           'otherwise not_met. decisive test = first met test in trace order',
    'splitYear': 'only for a met jurisdiction. Presence days = arrival..departure inclusive of its stays, clipped to the '
                 'period; window [a, b] = first..last presence day. Days in [a, b] that are not presence days: any '
                 'covered by another stay -> not_split (presence_not_continuous); otherwise any unaccounted -> '
                 'indeterminate. a = start and b = end -> not_split (full_period_presence). Unaccounted days outside '
                 '[a, b] -> indeterminate. Window shorter than minimumWindowDays -> not_split (window_too_short). '
                 'No presence day -> not_split (no_presence_in_period). Otherwise split with window [a, b]; a '
                 'non-split met jurisdiction has the whole period as window',
    'domesticStage': 'any jurisdiction indeterminate -> insufficient_information; none met -> '
                     'not_resident_in_declared_jurisdictions; one met -> resident (residenceWindow; window null and '
                     'presence listed missing when its split_year test is indeterminate); both met -> split-year stage',
    'splitYearStage': 'both met: any split_year indeterminate -> insufficient_information; both windows determined and '
                      'overlapping by at most one shared travel day -> split_year_sequential_residence; otherwise the '
                      'slice-1 tie-breaker stage (treatyTieBreaker false -> dual_resident)',
    'tieBreakerStage': s1.RULES['tieBreakerStage'] + '; tie-breaker steps unchanged from tax-residency-1.0.0',
    'traceCompleteness': 'steps compared by step id. missing = expert steps absent from the model trace; extra = model '
                         'steps absent from the expert trace; out-of-order = common steps outside a longest common '
                         'subsequence of the two orders (DP; ties keep the earlier expert step); result mismatch = '
                         'common step whose result differs. Expert traces reviewed after informationCutoff are withheld',
    'traceBaseline': 'the tax-residency-1.0.0 trace for the same case with domesticTests and connectingFactors removed'}
LIMITATION = s1.LIMITATION + (' The weighted, ties and split-year tests are synthetic configuration patterns, not '
                              'any jurisdiction\'s statutory tests.')


def _weights(rows, field):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 5:
        raise NumericalError('WEIGHTS', field)
    out = {}
    for w in rows:
        fields(w, 'yearOffset numerator denominator', field)
        k = integer(w['yearOffset'], 0, 4, field + '.yearOffset')
        if k in out:
            raise NumericalError('DUPLICATE_YEAR_OFFSET', field + '.yearOffset')
        num = integer(w['numerator'], 1, 1000, field + '.numerator')
        out[k] = F(num, integer(w['denominator'], 1, 1000, field + '.denominator'))
        if out[k] > 10:
            raise NumericalError('WEIGHT_RANGE', field)
    if 0 not in out:
        raise NumericalError('WEIGHTS', field)
    return dict(sorted(out.items()))


def _test(t, js, field):
    if not isinstance(t, dict) or t.get('kind') not in TEST_KINDS:
        raise NumericalError('INVALID_TEST_KIND', field + '.kind')
    kind = t['kind']
    fields(t, TEST_FIELDS[kind], field)
    out = {'id': identity(t['id'], field + '.id'), 'kind': kind, 'jurisdiction': t['jurisdiction']}
    if t['jurisdiction'] not in js:
        raise NumericalError('TEST_JURISDICTION', field + '.jurisdiction')
    if kind == 'weighted_day_count':
        out['weights'] = _weights(t['weights'], field + '.weights')
        out['threshold'] = integer(t['thresholdDays'], 1, 1830, field + '.thresholdDays')
        m = t['minimumCurrentYearDays']
        out['minimum'] = None if m is None else integer(m, 0, 366, field + '.minimumCurrentYearDays')
    elif kind == 'ties':
        fs = t['factors']
        if not isinstance(fs, list) or not 1 <= len(fs) <= MAX_FACTORS:
            raise NumericalError('FACTOR_COUNT', field + '.factors')
        fs = [identity(f, field + '.factors') for f in fs]
        if len(set(fs)) != len(fs):
            raise NumericalError('DUPLICATE_FACTOR', field + '.factors')
        out['factors'] = fs
        out['required'] = integer(t['requiredCount'], 1, len(fs), field + '.requiredCount')
        m = t['minimumDays']
        out['minimum'] = None if m is None else integer(m, 0, 366, field + '.minimumDays')
    else:
        out['minimum'] = integer(t['minimumWindowDays'], 1, 366, field + '.minimumWindowDays')
    return out


def _rule_sets(rows):
    """Parse slice-2 rule sets: slice-1 fields (validated by slice 1) plus domesticTests."""
    if not isinstance(rows, list):
        raise NumericalError('RULE_SET_COUNT', 'ruleSets')
    for r in rows:
        if not isinstance(r, dict) or 'domesticTests' not in r:
            raise NumericalError('INPUT_FIELDS', 'ruleSets')
    sets = s1._rule_sets([{k: v for k, v in r.items() if k != 'domesticTests'} for r in rows])
    for r in rows:
        rs = sets[(r['id'], r['version'])]
        tests = r['domesticTests']
        if not isinstance(tests, list) or len(tests) > MAX_DOMESTIC_TESTS:
            raise NumericalError('DOMESTIC_TEST_COUNT', 'ruleSets.domesticTests')
        parsed, ids = [], set()
        for t in tests:
            p = _test(t, rs['jurisdictions'], 'ruleSets.domesticTests')
            if p['id'] in ids:
                raise NumericalError('DUPLICATE_TEST_ID', 'ruleSets.domesticTests.id')
            ids.add(p['id'])
            parsed.append(p)
        for j in rs['jurisdictions']:
            if sum(p['kind'] == 'split_year' and p['jurisdiction'] == j for p in parsed) > 1:
                raise NumericalError('SPLIT_YEAR_TEST_COUNT', 'ruleSets.domesticTests')
        rs['tests'] = parsed
    return sets


def _shift(d, k):
    try:
        return d.replace(year=d.year - k)
    except ValueError:
        return date(d.year - k, 2, 28)


def _window_counts(stays, j, partial, start, end):
    period = s1._dates(start, end)
    covered, days = set(), set()
    for s in stays:
        covered |= s1._dates(s['arrival'], s['departure'])
        if s['jurisdiction'] == j:
            if partial:
                days |= s1._dates(s['arrival'], s['departure'])
            else:
                days |= s1._dates(s['arrival'] + timedelta(days=1), s['departure'] - timedelta(days=1))
    return len(days & period), len(period - covered)


def _connecting(rows, rs, as_of, ids):
    if not isinstance(rows, list) or len(rows) > MAX_CONNECTING_FACTS:
        raise NumericalError('CONNECTING_FACT_COUNT', 'facts.connectingFactors')
    declared = {(t['jurisdiction'], f) for t in rs['tests'] if t['kind'] == 'ties' for f in t['factors']}
    current, withheld, keys = {}, [], set()
    for f in rows:
        fields(f, 'id jurisdiction factor present sourceId recordedDate', 'facts.connectingFactors')
        fid = identity(f['id'], 'facts.connectingFactors.id')
        if fid in ids:
            raise NumericalError('DUPLICATE_FACT_ID', 'facts.connectingFactors.id')
        ids.add(fid)
        key = (identity(f['jurisdiction'], 'facts.connectingFactors.jurisdiction'),
               identity(f['factor'], 'facts.connectingFactors.factor'))
        if key not in declared:
            raise NumericalError('UNKNOWN_CONNECTING_FACTOR', 'facts.connectingFactors')
        if key in keys:
            raise NumericalError('DUPLICATE_CONNECTING_FACTOR', 'facts.connectingFactors')
        keys.add(key)
        if type(f['present']) is not bool:
            raise NumericalError('INVALID_BOOLEAN', 'facts.connectingFactors.present')
        identity(f['sourceId'], 'facts.connectingFactors.sourceId')
        if day(f['recordedDate'], 'facts.connectingFactors.recordedDate') > as_of:
            withheld.append(fid)
        else:
            current[key] = {'id': fid, 'present': f['present']}
    return current, withheld


def _fact_ids(facts):
    ids = set()
    for s in facts['presence']:
        ids.add(s['id'])
    for name in s1.FACT_FOR.values():
        if facts[name] is not None:
            ids.add(facts[name]['id'])
    return ids


def _split(test, stays, j, start, end):
    period = s1._dates(start, end)
    presence, other, covered = set(), set(), set()
    for s in stays:
        d = s1._dates(s['arrival'], s['departure'])
        covered |= d
        (presence if s['jurisdiction'] == j else other).update(d)
    presence &= period
    unaccounted = period - covered
    used = sorted(s['id'] for s in stays if s['jurisdiction'] == j and s1._dates(s['arrival'], s['departure']) & period)
    row = {'step': 'split_year:%s:%s' % (j, test['id']), 'minimumWindowDays': test['minimum'], 'factsUsed': used}
    if not presence:
        return {**row, 'result': 'not_split', 'reason': 'no_presence_in_period', 'window': None}
    a, b = min(presence), max(presence)
    gaps = s1._dates(a, b) - presence
    outside = period - s1._dates(a, b)
    if gaps & other:
        return {**row, 'result': 'not_split', 'reason': 'presence_not_continuous', 'window': None}
    if gaps & unaccounted:
        return {**row, 'result': 'indeterminate', 'reason': 'unaccounted_days_inside_window', 'window': None}
    if a == start and b == end:
        return {**row, 'result': 'not_split', 'reason': 'full_period_presence', 'window': None}
    if outside & unaccounted:
        return {**row, 'result': 'indeterminate', 'reason': 'unaccounted_days_outside_window', 'window': None}
    if (b - a).days + 1 < test['minimum']:
        return {**row, 'result': 'not_split', 'reason': 'window_too_short', 'window': None}
    kind = 'arrival_and_departure' if a > start and b < end else 'arrival' if a > start else 'departure'
    return {**row, 'result': 'split', 'reason': kind, 'window': {'start': a.isoformat(), 'end': b.isoformat()}}


def _tie_breakers(rs, ties, trace, missing):
    # Same steps and order as tax-residency-1.0.0 (slice 1 keeps this loop inside its private _classify).
    for step in s1.TIE_BREAKERS:
        if step == 'mutual_agreement':
            trace.append({'step': 'tie_breaker:mutual_agreement', 'result': 'not_decidable_by_rules', 'factsUsed': []})
            return 'unresolved_mutual_agreement_required', None, 'tie_breaker:mutual_agreement'
        name = s1.FACT_FOR[step]
        f = ties[name]
        if f is None or f == 'withheld':
            trace.append({'step': 'tie_breaker:' + step, 'result': 'missing_fact', 'factsUsed': []})
            missing.append({'fact': name, 'reason': 'recorded_after_as_of_date' if f == 'withheld' else 'not_supplied'})
            return 'insufficient_information', None, None
        v = f['value']
        chosen = (v[0] if len(v) == 1 else None) if isinstance(v, list) else (v if v in rs['jurisdictions'] else None)
        trace.append({'step': 'tie_breaker:' + step, 'value': v, 'result': 'decided' if chosen else 'not_decisive',
                      'factsUsed': [f['id']]})
        if chosen:
            return 'resident', chosen, 'tie_breaker:' + step


def _classify(as_of, start, end, rs, facts):
    fields(facts, 'presence permanentHome centreOfVitalInterests habitualAbode nationality connectingFactors', 'facts')
    base = {k: v for k, v in facts.items() if k != 'connectingFactors'}
    stays, ties, withheld = s1._facts(base, rs, as_of)
    connecting, withheld_cf = _connecting(facts['connectingFactors'], rs, as_of, _fact_ids(base))
    withheld = sorted(withheld + withheld_cf)
    period_days, unaccounted, counts = s1._day_counts(stays, rs, start, end)
    trace, missing, status = [], [], {}
    for j in rs['jurisdictions']:
        steps = [{'step': 'day_count:' + j, 'unaccountedDays': len(unaccounted), **counts[j]}]
        for t in rs['tests']:
            if t['jurisdiction'] != j or t['kind'] == 'split_year':
                continue
            step = '%s:%s:%s' % (t['kind'], j, t['id'])
            if t['kind'] == 'weighted_day_count':
                lo, hi, windows, used = F(0), F(0), [], set()
                for k, w in t['weights'].items():
                    ws, we = _shift(start, k), _shift(end, k)
                    n, u = _window_counts(stays, j, rs['partial'], ws, we)
                    used |= {s['id'] for s in stays if s['jurisdiction'] == j
                             and s1._dates(s['arrival'], s['departure']) & s1._dates(ws, we)}
                    lo, hi = lo + w * n, hi + w * (n + u)
                    windows.append({'yearOffset': k, 'start': ws.isoformat(), 'end': we.isoformat(), 'weight': ratio(w),
                                    'countedDays': n, 'unaccountedDays': u})
                n0, u0, m = windows[0]['countedDays'], windows[0]['unaccountedDays'], t['minimum'] or 0
                result = ('met' if lo >= t['threshold'] and n0 >= m else
                          'indeterminate' if hi >= t['threshold'] and n0 + u0 >= m else 'not_met')
                steps.append({'step': step, 'windows': windows, 'weightedDays': ratio(lo), 'weightedDaysUpperBound': ratio(hi),
                              'thresholdDays': t['threshold'], 'minimumCurrentYearDays': t['minimum'], 'result': result,
                              'factsUsed': sorted(used)})
            else:
                present = [f for f in t['factors'] if (j, f) in connecting and connecting[(j, f)]['present']]
                absent = [f for f in t['factors'] if (j, f) in connecting and not connecting[(j, f)]['present']]
                unknown = [f for f in t['factors'] if (j, f) not in connecting]
                n, u, m = counts[j]['countedDays'], len(unaccounted), t['minimum'] or 0
                result = ('met' if len(present) >= t['required'] and n >= m else
                          'indeterminate' if len(present) + len(unknown) >= t['required'] and n + u >= m else 'not_met')
                cited = [connecting[(j, f)]['id'] for f in t['factors'] if (j, f) in connecting]
                if t['minimum']:
                    cited += counts[j]['factsUsed']
                steps.append({'step': step, 'presentFactors': present, 'absentFactors': absent,
                              'unknownFactors': unknown, 'requiredCount': t['required'], 'minimumDays': t['minimum'],
                              'countedDays': n, 'result': result, 'factsUsed': sorted(set(cited))})
        met = [s['step'] for s in steps if s['result'] == 'met']
        status[j] = {'result': 'met' if met else 'indeterminate' if any(s['result'] == 'indeterminate' for s in steps)
                     else 'not_met', 'metTests': met, 'indeterminateTests': [s['step'] for s in steps
                                                                             if s['result'] == 'indeterminate']}
        trace.extend(steps)
    met = [j for j in rs['jurisdictions'] if status[j]['result'] == 'met']
    indeterminate = [j for j in rs['jurisdictions'] if status[j]['result'] == 'indeterminate']
    windows = {}
    for j in met:
        t = next((t for t in rs['tests'] if t['kind'] == 'split_year' and t['jurisdiction'] == j), None)
        if t is None:
            windows[j] = {'status': 'whole_period', 'window': {'start': start.isoformat(), 'end': end.isoformat()}}
            continue
        row = _split(t, stays, j, start, end)
        trace.append(row)
        windows[j] = ({'status': 'split', 'window': row['window']} if row['result'] == 'split' else
                      {'status': 'undetermined', 'window': None} if row['result'] == 'indeterminate' else
                      {'status': 'whole_period', 'window': {'start': start.isoformat(), 'end': end.isoformat()}})
    undetermined = [j for j in met if windows[j]['status'] == 'undetermined']
    if undetermined:
        missing.append({'fact': 'presence', 'reason': 'unaccounted_days_could_change_split_year_window',
                        'jurisdictions': undetermined})
    outcome, resident, decisive = None, None, None
    if indeterminate:
        outcome = 'insufficient_information'
        missing.insert(0, {'fact': 'presence_or_connecting_factors', 'reason': 'unknown_facts_could_change_domestic_test',
                           'jurisdictions': indeterminate, 'unaccountedDays': len(unaccounted),
                           'unaccountedRanges': s1._ranges(unaccounted),
                           'tests': sorted(x for j in indeterminate for x in status[j]['indeterminateTests'])})
    elif not met:
        outcome, decisive = 'not_resident_in_declared_jurisdictions', 'domestic_tests'
    elif len(met) == 1:
        outcome, resident, decisive = 'resident', met[0], status[met[0]]['metTests'][0]
    elif undetermined:
        outcome = 'insufficient_information'
    else:
        w = sorted((windows[j]['window'] for j in met), key=lambda x: (x['start'], x['end']))
        if day(w[0]['end'], 'window') <= day(w[1]['start'], 'window'):
            outcome, decisive = 'split_year_sequential_residence', 'split_year'
        elif not rs['treaty']:
            outcome, decisive = 'dual_resident', 'domestic_tests'
        else:
            outcome, resident, decisive = _tie_breakers(rs, ties, trace, missing)
    in_period = s1._dates(start, end)
    return {'outcome': outcome, 'residentJurisdiction': resident,
            'domesticResidence': met if not indeterminate else None, 'domesticResults': status,
            'residenceWindows': {j: windows[j] for j in sorted(windows)} if not indeterminate else None,
            'decisiveRule': decisive, 'trace': trace,
            'factsUsed': sorted({i for t in trace for i in t['factsUsed']}),
            'staysInPeriod': sorted(s['id'] for s in stays if s1._dates(s['arrival'], s['departure']) & in_period),
            'missingFacts': missing, 'withheldFactIds': withheld, 'withheldFactCount': len(withheld),
            'periodDays': period_days, 'unaccountedDays': len(unaccounted)}


def _rule_set_out(rs):
    tests = []
    for t in rs['tests']:
        row = {'id': t['id'], 'kind': t['kind'], 'jurisdiction': t['jurisdiction']}
        if t['kind'] == 'weighted_day_count':
            row.update(weights=[{'yearOffset': k, 'weight': ratio(w)} for k, w in t['weights'].items()],
                       thresholdDays=t['threshold'], minimumCurrentYearDays=t['minimum'])
        elif t['kind'] == 'ties':
            row.update(factors=list(t['factors']), requiredCount=t['required'], minimumDays=t['minimum'])
        else:
            row.update(minimumWindowDays=t['minimum'])
        tests.append(row)
    return {**s1._rule_set_out(rs), 'domesticTests': tests}


def classify_with_domestic_tests(c):
    """Apply one selected rule set with its additional domestic tests and return an indication with its trace."""
    fields(c, 'asOfDate period ruleSets ruleSetRef facts requestedAssurance', 'taxResidencyTests')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = day(c['asOfDate'], 'asOfDate')
    start, end = s1._period(c['period'])
    rs = s1._select(_rule_sets(c['ruleSets']), c['ruleSetRef'], as_of)
    result = _classify(as_of, start, end, rs, c['facts'])
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': LIMITATION, 'notTaxAdvice': True, 'reportability': 'not_assessed',
            'slice1Version': s1.VERSION, 'asOfDate': c['asOfDate'],
            'period': {'start': c['period']['start'], 'end': c['period']['end']}, 'ruleSet': _rule_set_out(rs), **result}


def _lcs(a, b):
    n, m = len(a), len(b)
    t = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            t[i][j] = t[i + 1][j + 1] + 1 if a[i] == b[j] else max(t[i + 1][j], t[i][j + 1])
    keep, i, j = set(), 0, 0
    while i < n and j < m:
        if a[i] == b[j]:
            keep.add(a[i])
            i, j = i + 1, j + 1
        elif t[i][j + 1] >= t[i + 1][j]:
            j += 1
        else:
            i += 1
    return keep


def _compare(expert, model):
    """expert: list of (step, result); model: trace rows."""
    mres = {t['step']: t['result'] for t in model}
    eres = dict(expert)
    eorder, morder = [s for s, _ in expert], [t['step'] for t in model]
    common_e = [s for s in eorder if s in mres]
    common_m = [s for s in morder if s in eres]
    keep = _lcs(common_e, common_m)
    out = {'expertStepCount': len(eorder), 'modelStepCount': len(morder), 'commonStepCount': len(common_e),
           'missingSteps': [s for s in eorder if s not in mres], 'extraSteps': [s for s in morder if s not in eres],
           'outOfOrderSteps': [s for s in common_e if s not in keep],
           'resultMismatches': [{'step': s, 'expert': eres[s], 'model': mres[s]} for s in common_e if eres[s] != mres[s]]}
    out['complete'] = not (out['missingSteps'] or out['extraSteps'] or out['outOfOrderSteps'] or out['resultMismatches'])
    return out


def _aggregate(rows):
    tot = {k: sum(r[k] for r in rows) for k in ('expertStepCount', 'modelStepCount', 'commonStepCount')}
    miss, extra = sum(len(r['missingSteps']) for r in rows), sum(len(r['extraSteps']) for r in rows)
    ooo, mism = sum(len(r['outOfOrderSteps']) for r in rows), sum(len(r['resultMismatches']) for r in rows)
    return {**tot, 'missingStepCount': miss, 'extraStepCount': extra, 'outOfOrderStepCount': ooo,
            'resultMismatchCount': mism,
            'stepRecall': ratio(F(tot['commonStepCount'], tot['expertStepCount'])) if tot['expertStepCount'] else None,
            'stepPrecision': ratio(F(tot['commonStepCount'], tot['modelStepCount'])) if tot['modelStepCount'] else None,
            'completeTraceRate': ratio(F(sum(r['complete'] for r in rows), len(rows)))}


def evaluate_trace_completeness(c):
    """Compare model decision traces with expert-reviewed traces; the slice-1 trace is the declared baseline."""
    fields(c, 'informationCutoff ruleSets cases requestedAssurance', 'traceCompletenessEvaluation')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    sets = _rule_sets(c['ruleSets'])
    base_sets = s1._rule_sets([{k: v for k, v in r.items() if k != 'domesticTests'} for r in c['ruleSets']])
    cases = c['cases']
    if not isinstance(cases, list) or not 1 <= len(cases) <= s1.MAX_CASES:
        raise NumericalError('CASE_COUNT', 'cases')
    rows, base_rows, seen, withheld = [], [], set(), []
    for k in cases:
        fields(k, 'id asOfDate period ruleSetRef facts expertTrace', 'cases')
        cid = identity(k['id'], 'cases.id')
        if cid in seen:
            raise NumericalError('DUPLICATE_CASE_ID', 'cases.id')
        seen.add(cid)
        et = k['expertTrace']
        fields(et, 'reviewerId reviewedDate steps', 'cases.expertTrace')
        identity(et['reviewerId'], 'cases.expertTrace.reviewerId')
        steps = et['steps']
        if not isinstance(steps, list) or not 1 <= len(steps) <= MAX_TRACE_STEPS:
            raise NumericalError('TRACE_STEP_COUNT', 'cases.expertTrace.steps')
        expert = []
        for s in steps:
            fields(s, 'step result', 'cases.expertTrace.steps')
            expert.append((identity(s['step'], 'cases.expertTrace.steps.step'),
                           identity(s['result'], 'cases.expertTrace.steps.result')))
        if len({s for s, _ in expert}) != len(expert):
            raise NumericalError('DUPLICATE_TRACE_STEP', 'cases.expertTrace.steps')
        as_of = day(k['asOfDate'], 'cases.asOfDate')
        start, end = s1._period(k['period'])
        rs = s1._select(sets, k['ruleSetRef'], as_of)
        r = _classify(as_of, start, end, rs, k['facts'])
        if day(et['reviewedDate'], 'cases.expertTrace.reviewedDate') > cutoff:
            withheld.append(cid)
            continue
        brs = s1._select(base_sets, k['ruleSetRef'], as_of)
        b = s1._classify(as_of, start, end, brs, {x: v for x, v in k['facts'].items() if x != 'connectingFactors'})
        m, bm = _compare(expert, r['trace']), _compare(expert, b['trace'])
        rows.append({'caseId': cid, 'reviewerId': et['reviewerId'], 'predictedOutcome': r['outcome'],
                     'residentJurisdiction': r['residentJurisdiction'], **m})
        base_rows.append({'caseId': cid, 'predictedOutcome': b['outcome'], **bm})
    if not rows:
        raise NumericalError('EVALUATION_TOO_SMALL', 'cases')
    model, base = _aggregate(rows), _aggregate(base_rows)
    diff = {}
    for key in ('stepRecall', 'stepPrecision', 'completeTraceRate'):
        diff[key] = (ratio(F(int(model[key]['numerator']), int(model[key]['denominator'])) -
                           F(int(base[key]['numerator']), int(base[key]['denominator'])))
                     if model[key] is not None and base[key] is not None else None)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': LIMITATION, 'notTaxAdvice': True, 'informationCutoff': c['informationCutoff'],
            'caseCount': len(rows), 'withheldCaseIds': sorted(withheld), 'withheldCaseCount': len(withheld),
            'cases': rows, 'model': model, 'baseline': {**base, 'cases': base_rows,
                                                         'rule': RULES['traceBaseline']},
            'modelMinusBaseline': diff, 'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'step agreement with caller-supplied expert traces on synthetic cases; no benchmark '
                          'substitutes for professional assessment'}
