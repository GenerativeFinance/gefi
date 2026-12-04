"""GF-M16 slice 3: rule coverage across a case set and a declared day-count boundary case generator.

Research reference only and not tax advice. Extends `tax-residency-1.0.0` and `tax-residency-tests-1.0.0`
(both unchanged); every classification is the slice-2 engine as-is. Rule sets stay synthetic configuration.
- `rule_coverage` lists, per declared rule set, every rule (day-count tests, domestic tests, split-year
  steps and tie-breaker steps), how often each was evaluated and decisive across a case set, the result
  distribution, and the rules never exercised.
- `generate_boundary_cases` deterministically builds synthetic presence facts around the day-count
  threshold (with optional unaccounted-day gaps), around 29 February (a leap year paired with the
  following non-leap year) and across year boundaries (stays entering from the prior year or continuing
  into the next), and classifies each case.
- `evaluate_boundary_cases` scores those cases against caller labels (agreement) and reports abstention
  frequency, with the slice-1 day-count-only rule as the declared baseline.
"""
from calendar import isleap
from datetime import date, timedelta
from fractions import Fraction as F
from .reference_common import fields, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day
from . import tax_residency as s1
from . import tax_residency_tests as s2

VERSION = 'tax-rule-coverage-1.0.0'
FAMILIES = ('day_count_threshold', 'leap_day', 'year_boundary')
MAX_OFFSETS = 11
MAX_LABELS = 1000
UNITS = {**s2.UNITS, 'coverage': 'fraction of declared rules (exact ratio); null when no rule is declared',
         'counts': 'integer case counts', 'offsets': 'integer days added to the declared thresholdDays',
         'rates': 'fraction of cases (exact ratio); null when the denominator is 0'}
RULES = {
    'engine': 'every case is classified by tax-residency-tests-1.0.0 unchanged (slice-1 rule selection, point in '
              'time, day counts and tie-breakers included)',
    'ruleUniverse': 'per rule set, in trace order: for each jurisdiction (sorted) day_count:<J> then its weighted / '
                    'ties tests <kind>:<J>:<id> in declared order; then split_year:<J>:<id>; then '
                    'tie_breaker:<step> for the five slice-1 steps when treatyTieBreaker is true (otherwise listed as '
                    'not applicable, never as unexercised)',
    'evaluated': 'a rule is evaluated in a case when its step id appears in the case trace (any result, including '
                 'missing_fact)',
    'decisive': 'a rule is decisive in a case when it equals the case decisiveRule; stage decisions (domestic_tests, '
                'split_year) and abstentions (no decisive rule) are counted separately',
    'neverExercised': 'declared rules evaluated in no case; evaluatedNeverDecisive lists rules evaluated but never '
                      'decisive',
    'generatorPeriod': 'calendar-year periods: day_count_threshold and year_boundary use year Y; leap_day uses the '
                       'declared leap year L and the following non-leap year L+1',
    'generatorTarget': 'n = thresholdDays(J) + offset counted days in the tested jurisdiction J; the other declared '
                       'jurisdiction K covers the remaining period days; every generated case is checked to count '
                       'exactly n days for J (GENERATOR_CONSISTENCY)',
    'generatorStays': 'J counted block [a, b]; partialDaysCount true: J stay a..b; false: (a-1)..(b+1) so the counted '
                      'days are still a..b; K stays fill the period before and after, sharing at most one boundary '
                      'travel day; all facts recordedDate = asOfDate; tie-breaker facts null; no connecting factors',
    'thresholdFamily': 'block starts on 1 January; variant complete (all days accounted) and, when gapDays > 0, '
                       'variant gap (the last gapDays period days are unaccounted); 1 <= n <= period days',
    'leapFamily': 'block 1 January..1 January + n - 1 in leap year L (60 <= n <= 366 so 29 February is inside); paired '
                  'variant following_non_leap: same end month/day in L+1 (29 February -> 28 February), counting n - 1',
    'yearBoundaryFamily': 'variant enters_from_prior_year: block 1 January..n, J stay starting crossingDays before the '
                          'period; variant continues_into_next_year: block ending 31 December, J stay ending '
                          'crossingDays after; only in-period days count (naiveWholeStayDays = n + crossingDays)',
    'skipped': 'a target outside its family range, or a gap with no room after the block, is listed as skipped',
    'labels': 'labels name generated caseIds; reviewedDate after informationCutoff -> withheld and counted; '
              'unlabelled cases are counted, not scored',
    'agreement': 'predicted (outcome, residentJurisdiction) equals the label exactly',
    'abstention': 'outcome insufficient_information; abstention frequency over all generated cases and over scored',
    'baseline': 'tax-residency-1.0.0 day-count-only rule: unaccounted days treated as absent; one met -> resident; '
                'both met -> dual_resident; none met -> not_resident_in_declared_jurisdictions; never abstains'}
LIMITATION = s2.LIMITATION + (' Generated cases are synthetic boundary probes of the declared rules, not real '
                              'travel histories; labels are caller-supplied and agreement describes those labels only.')


def _err(code, field):
    raise NumericalError(code, field)


def _universe(rs):
    out = []
    for j in rs['jurisdictions']:
        out.append('day_count:' + j)
        out += ['%s:%s:%s' % (t['kind'], j, t['id']) for t in rs['tests'] if t['jurisdiction'] == j
                and t['kind'] != 'split_year']
    for j in rs['jurisdictions']:
        out += ['split_year:%s:%s' % (j, t['id']) for t in rs['tests'] if t['jurisdiction'] == j
                and t['kind'] == 'split_year']
    ties = ['tie_breaker:' + s for s in s1.TIE_BREAKERS]
    return (out + ties, []) if rs['treaty'] else (out, ties)


def _case(k, sets, field):
    fields(k, 'caseId asOfDate period ruleSetRef facts', field)
    cid = identity(k['caseId'], field + '.caseId')
    as_of = day(k['asOfDate'], field + '.asOfDate')
    start, end = s1._period(k['period'])
    rs = s1._select(sets, k['ruleSetRef'], as_of)
    return cid, rs, s2._classify(as_of, start, end, rs, k['facts'])


def rule_coverage(c):
    """Which declared rules were evaluated and decisive across a case set, with never-exercised rules listed."""
    fields(c, 'ruleSets cases requestedAssurance', 'ruleCoverage')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    sets = s2._rule_sets(c['ruleSets'])
    if not isinstance(c['cases'], list) or not 1 <= len(c['cases']) <= s1.MAX_CASES:
        _err('CASE_COUNT', 'cases')
    results, seen = {}, set()
    for i, k in enumerate(c['cases']):
        cid, rs, r = _case(k, sets, f'cases[{i}]')
        if cid in seen:
            _err('DUPLICATE_CASE_ID', 'cases.caseId')
        seen.add(cid)
        results.setdefault((rs['id'], rs['version']), []).append((cid, r))
    out = []
    for key in sorted(sets):
        rs, cases = sets[key], sorted(results.get(key, []), key=lambda t: t[0])
        universe, not_applicable = _universe(rs)
        rules = []
        for step in universe:
            hits = [(cid, next(t['result'] for t in r['trace'] if t['step'] == step)) for cid, r in cases
                    if any(t['step'] == step for t in r['trace'])]
            dist = {}
            for _, res in hits:
                dist[res] = dist.get(res, 0) + 1
            decisive = sorted(cid for cid, r in cases if r['decisiveRule'] == step)
            rules.append({'rule': step, 'evaluatedCount': len(hits), 'decisiveCount': len(decisive),
                          'resultCounts': dict(sorted(dist.items())), 'evaluatedCaseIds': [cid for cid, _ in hits],
                          'decisiveCaseIds': decisive})
        stage, outcomes = {}, {}
        for cid, r in cases:
            outcomes[r['outcome']] = outcomes.get(r['outcome'], 0) + 1
            if r['decisiveRule'] not in universe:
                name = r['decisiveRule'] or 'none_abstained'
                stage[name] = stage.get(name, 0) + 1
        n = len(universe)
        evaluated = [x['rule'] for x in rules if x['evaluatedCount']]
        decisive = [x['rule'] for x in rules if x['decisiveCount']]
        out.append({'ruleSet': {'id': rs['id'], 'version': rs['version']}, 'casesUsingRuleSet': len(cases),
                    'caseIds': [cid for cid, _ in cases], 'declaredRuleCount': n, 'rules': rules,
                    'notApplicableRules': not_applicable,
                    'evaluatedRuleCount': len(evaluated), 'decisiveRuleCount': len(decisive),
                    'evaluatedShare': ratio(F(len(evaluated), n)) if n else None,
                    'decisiveShare': ratio(F(len(decisive), n)) if n else None,
                    'neverExercisedRules': [x['rule'] for x in rules if not x['evaluatedCount']],
                    'evaluatedNeverDecisiveRules': [x['rule'] for x in rules if x['evaluatedCount'] and not x['decisiveCount']],
                    'stageDecisions': dict(sorted(stage.items())), 'outcomeCounts': dict(sorted(outcomes.items())),
                    'abstentions': outcomes.get('insufficient_information', 0)})
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': LIMITATION, 'notTaxAdvice': True, 'reportability': 'not_assessed',
            'engineVersions': [s1.VERSION, s2.VERSION], 'caseCount': len(seen), 'ruleSets': out,
            'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'coverage of declared synthetic rules by the supplied cases; not a completeness claim about '
                          'any real jurisdiction\'s law'}


def _spec(g, sets):
    fields(g, 'generatorId ruleSetRef jurisdiction asOfDate year leapYear thresholdOffsets gapDays crossingDays families',
           'generator')
    gid = identity(g['generatorId'], 'generator.generatorId')
    as_of = day(g['asOfDate'], 'generator.asOfDate')
    rs = s1._select(sets, g['ruleSetRef'], as_of)
    if g['jurisdiction'] not in rs['jurisdictions']:
        _err('GENERATOR_JURISDICTION', 'generator.jurisdiction')
    year = integer(g['year'], 1901, 2998, 'generator.year')
    leap = integer(g['leapYear'], 1904, 2996, 'generator.leapYear')
    if not isleap(leap):
        _err('NOT_LEAP_YEAR', 'generator.leapYear')
    offs = g['thresholdOffsets']
    if not isinstance(offs, list) or not 1 <= len(offs) <= MAX_OFFSETS:
        _err('OFFSET_COUNT', 'generator.thresholdOffsets')
    offs = [integer(o, -5, 5, 'generator.thresholdOffsets') for o in offs]
    if len(set(offs)) != len(offs):
        _err('DUPLICATE_OFFSET', 'generator.thresholdOffsets')
    fams = g['families']
    if not isinstance(fams, list) or not fams or any(f not in FAMILIES for f in fams):
        _err('INVALID_FAMILY', 'generator.families')
    if len(set(fams)) != len(fams):
        _err('DUPLICATE_FAMILY', 'generator.families')
    return {'id': gid, 'ref': {'id': rs['id'], 'version': rs['version']}, 'rs': rs, 'asOf': as_of,
            'asOfText': g['asOfDate'], 'j': g['jurisdiction'], 'k': next(x for x in rs['jurisdictions'] if x != g['jurisdiction']),
            'year': year, 'leap': leap, 'offsets': sorted(offs),
            'gap': integer(g['gapDays'], 0, 30, 'generator.gapDays'),
            'crossing': integer(g['crossingDays'], 1, 30, 'generator.crossingDays'),
            'families': [f for f in FAMILIES if f in fams]}


def _stay(sid, j, a, d, as_of):
    return {'id': sid, 'jurisdiction': j, 'arrival': a.isoformat(), 'departure': d.isoformat(),
            'sourceId': 'synthetic-generator', 'recordedDate': as_of}


def _stays(sp, start, end, a, b, before=0, after=0, gap=0):
    """Presence facts with J counted days exactly a..b inside [start, end]; None when the gap does not fit."""
    one, partial = timedelta(days=1), sp['rs']['partial']
    ja = a - timedelta(days=before) - (timedelta(0) if partial else one)
    jd = b + timedelta(days=after) + (timedelta(0) if partial else one)
    out = [_stay('j-block', sp['j'], ja, jd, sp['asOfText'])]
    if a > start:
        out.insert(0, _stay('k-before', sp['k'], start if partial else start - one, a - one, sp['asOfText']))
    if b < end:
        kd = end - timedelta(days=gap) if gap else (end if partial else end + one)
        if kd < b + one:
            return None
        out.append(_stay('k-after', sp['k'], b + one, kd, sp['asOfText']))
    elif gap:
        return None
    return out


def _tag(offset):
    return '0' if offset == 0 else ('p%d' % offset if offset > 0 else 'm%d' % -offset)


def _generate(sp):
    t = sp['rs']['thresholds'][sp['j']]
    cases, skipped = [], []

    def add(family, variant, offset, start, end, stays, target, naive):
        if stays is None:
            skipped.append({'family': family, 'variant': variant, 'thresholdOffset': offset, 'reason': 'no_room_for_gap'})
            return
        facts = {'presence': stays, 'permanentHome': None, 'centreOfVitalInterests': None, 'habitualAbode': None,
                 'nationality': None, 'connectingFactors': []}
        cases.append({'caseId': '%s:%s:%s:%s' % (sp['id'], family, variant, _tag(offset)), 'family': family,
                      'variant': variant, 'thresholdOffset': offset, 'jurisdiction': sp['j'],
                      'thresholdDays': t, 'targetCountedDays': target, 'naiveWholeStayDays': naive,
                      'asOfDate': sp['asOfText'], 'period': {'start': start.isoformat(), 'end': end.isoformat()},
                      'ruleSetRef': dict(sp['ref']), 'facts': facts})

    y0, y1 = date(sp['year'], 1, 1), date(sp['year'], 12, 31)
    p = (y1 - y0).days + 1
    for fam in sp['families']:
        for off in sp['offsets']:
            n = t + off
            if fam == 'leap_day':
                l0, l1 = date(sp['leap'], 1, 1), date(sp['leap'], 12, 31)
                if not 60 <= n <= 366:
                    skipped.append({'family': fam, 'variant': None, 'thresholdOffset': off,
                                    'reason': 'block_does_not_include_29_february'})
                    continue
                b = l0 + timedelta(days=n - 1)
                add(fam, 'leap', off, l0, l1, _stays(sp, l0, l1, l0, b), n, n)
                f0, f1 = date(sp['leap'] + 1, 1, 1), date(sp['leap'] + 1, 12, 31)
                fb = date(f0.year, b.month, 28 if (b.month, b.day) == (2, 29) else b.day)
                m = (fb - f0).days + 1
                add(fam, 'following_non_leap', off, f0, f1, _stays(sp, f0, f1, f0, fb), m, m)
                continue
            if not 1 <= n <= p:
                skipped.append({'family': fam, 'variant': None, 'thresholdOffset': off, 'reason': 'target_outside_period'})
                continue
            if fam == 'day_count_threshold':
                b = y0 + timedelta(days=n - 1)
                add(fam, 'complete', off, y0, y1, _stays(sp, y0, y1, y0, b), n, n)
                if sp['gap']:
                    add(fam, 'gap', off, y0, y1, _stays(sp, y0, y1, y0, b, gap=sp['gap']), n, n)
            else:
                c = sp['crossing']
                add(fam, 'enters_from_prior_year', off, y0, y1,
                    _stays(sp, y0, y1, y0, y0 + timedelta(days=n - 1), before=c), n, n + c)
                add(fam, 'continues_into_next_year', off, y0, y1,
                    _stays(sp, y0, y1, y1 - timedelta(days=n - 1), y1, after=c), n, n + c)
    for k in cases:
        start, end = day(k['period']['start'], 'period'), day(k['period']['end'], 'period')
        r = s2._classify(sp['asOf'], start, end, sp['rs'], k['facts'])
        counted = {x['step'][len('day_count:'):]: x['countedDays'] for x in r['trace'] if x['step'].startswith('day_count:')}
        if counted[sp['j']] != k['targetCountedDays']:
            _err('GENERATOR_CONSISTENCY', k['caseId'])
        k['classification'] = {'outcome': r['outcome'], 'residentJurisdiction': r['residentJurisdiction'],
                               'decisiveRule': r['decisiveRule'], 'countedDays': dict(sorted(counted.items())),
                               'unaccountedDays': r['unaccountedDays'], 'missingFacts': [m['fact'] for m in r['missingFacts']]}
        k['_r'] = r
    return cases, skipped


def _public(k):
    return {x: v for x, v in k.items() if not x.startswith('_')}


def _spec_out(sp):
    return {'generatorId': sp['id'], 'ruleSetRef': dict(sp['ref']), 'jurisdiction': sp['j'], 'otherJurisdiction': sp['k'],
            'asOfDate': sp['asOfText'], 'year': sp['year'], 'leapYear': sp['leap'], 'followingNonLeapYear': sp['leap'] + 1,
            'thresholdOffsets': sp['offsets'], 'gapDays': sp['gap'], 'crossingDays': sp['crossing'],
            'families': sp['families'], 'partialDaysCount': sp['rs']['partial']}


def generate_boundary_cases(c):
    """Deterministic synthetic cases around the day-count threshold, 29 February and year boundaries."""
    fields(c, 'ruleSets generator requestedAssurance', 'boundaryGenerator')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    sp = _spec(c['generator'], s2._rule_sets(c['ruleSets']))
    cases, skipped = _generate(sp)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': LIMITATION, 'notTaxAdvice': True, 'reportability': 'not_assessed',
            'engineVersions': [s1.VERSION, s2.VERSION], 'generator': _spec_out(sp), 'caseCount': len(cases),
            'cases': [_public(k) for k in cases], 'skipped': skipped}


def _rate(num, den):
    return ratio(F(num, den)) if den else None


def _summary(rows):
    scored = [r for r in rows if r['status'] == 'scored']
    n = len(scored)
    abst = sum(r['predicted']['outcome'] == 'insufficient_information' for r in rows)
    agree, base = sum(r['agrees'] for r in scored), sum(r['baselineAgrees'] for r in scored)
    return {'generated': len(rows), 'scored': n, 'withheld': sum(r['status'] == 'withheld_after_cutoff' for r in rows),
            'unlabelled': sum(r['status'] == 'unlabelled' for r in rows),
            'agreement': agree, 'agreementRate': _rate(agree, n),
            'abstentions': abst, 'abstentionRate': _rate(abst, len(rows)),
            'scoredAbstentionRate': _rate(sum(r['predicted']['outcome'] == 'insufficient_information' for r in scored), n),
            'labelledAbstentionRate': _rate(sum(r['label']['outcome'] == 'insufficient_information' for r in scored), n),
            'baseline': {'agreement': base, 'agreementRate': _rate(base, n),
                         'abstentionRate': _rate(sum(r['baseline']['outcome'] == 'insufficient_information'
                                                     for r in rows), len(rows))},
            'modelMinusBaselineAgreementRate': _rate(agree - base, n)}


def evaluate_boundary_cases(c):
    """Agreement with labels and abstention frequency on generated boundary cases vs the day-count-only baseline."""
    fields(c, 'ruleSets generator labels informationCutoff requestedAssurance', 'boundaryEvaluation')
    meta = metadata(c, 'GF-M16', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    sp = _spec(c['generator'], s2._rule_sets(c['ruleSets']))
    base_rs = s1._select(s1._rule_sets([{k: v for k, v in r.items() if k != 'domesticTests'} for r in c['ruleSets']]),
                         c['generator']['ruleSetRef'], sp['asOf'])
    cases, skipped = _generate(sp)
    ids = {k['caseId'] for k in cases}
    if not isinstance(c['labels'], list) or len(c['labels']) > MAX_LABELS:
        _err('LABEL_COUNT', 'labels')
    labels = {}
    for i, lab in enumerate(c['labels']):
        f = f'labels[{i}]'
        fields(lab, 'caseId outcome residentJurisdiction reviewerId reviewedDate', f)
        if lab['caseId'] not in ids:
            _err('UNKNOWN_CASE_LABEL', f + '.caseId')
        if lab['caseId'] in labels:
            _err('DUPLICATE_LABEL', f + '.caseId')
        if lab['outcome'] not in s2.OUTCOMES:
            _err('INVALID_OUTCOME', f + '.outcome')
        if (lab['outcome'] == 'resident') != (lab['residentJurisdiction'] is not None) or (
                lab['residentJurisdiction'] is not None and lab['residentJurisdiction'] not in sp['rs']['jurisdictions']):
            _err('EXPECTED_JURISDICTION', f + '.residentJurisdiction')
        identity(lab['reviewerId'], f + '.reviewerId')
        labels[lab['caseId']] = {'outcome': lab['outcome'], 'residentJurisdiction': lab['residentJurisdiction'],
                                 'late': day(lab['reviewedDate'], f + '.reviewedDate') > cutoff}
    rows = []
    for k in cases:
        start, end = day(k['period']['start'], 'period'), day(k['period']['end'], 'period')
        b = s1._classify(sp['asOf'], start, end, base_rs,
                         {x: v for x, v in k['facts'].items() if x != 'connectingFactors'})
        bo = s1._baseline(b['_counts'], base_rs)
        pred = (k['classification']['outcome'], k['classification']['residentJurisdiction'])
        lab = labels.get(k['caseId'])
        status = 'unlabelled' if lab is None else 'withheld_after_cutoff' if lab['late'] else 'scored'
        want = None if lab is None else (lab['outcome'], lab['residentJurisdiction'])
        rows.append({'caseId': k['caseId'], 'family': k['family'], 'variant': k['variant'],
                     'thresholdOffset': k['thresholdOffset'], 'status': status,
                     'predicted': {'outcome': pred[0], 'residentJurisdiction': pred[1],
                                   'decisiveRule': k['classification']['decisiveRule']},
                     'baseline': {'outcome': bo[0], 'residentJurisdiction': bo[1]},
                     'label': None if lab is None else {'outcome': want[0], 'residentJurisdiction': want[1]},
                     'agrees': status == 'scored' and pred == want, 'baselineAgrees': status == 'scored' and bo == want})
    by_family = {}
    for fam in sp['families']:
        fr_ = [r for r in rows if r['family'] == fam]
        by_family[fam] = _summary(fr_)
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'limitation': LIMITATION, 'notTaxAdvice': True, 'reportability': 'not_assessed',
            'engineVersions': [s1.VERSION, s2.VERSION], 'informationCutoff': c['informationCutoff'],
            'generator': _spec_out(sp), 'skipped': skipped, 'cases': rows, 'byFamily': by_family,
            'overall': _summary(rows), 'baselineRule': RULES['baseline'],
            'thresholds': 'none declared; no pass/fail is inferred',
            'notClaimed': 'agreement with caller labels on synthetic boundary cases; no benchmark substitutes for '
                          'professional assessment'}
