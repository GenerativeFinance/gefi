import copy
import unittest
from fractions import Fraction as F
from gefi_quant.tax_residency import classify_tax_residency, TIE_BREAKERS
from gefi_quant.tax_residency_tests import classify_with_domestic_tests, evaluate_trace_completeness
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rule_set(tests=(), version='v1', partial=True, treaty=True, aa=183, bb=183):
    # Synthetic configuration: AA/BB are placeholders and the tests are patterns, not any real statute.
    return {'id': 'SYN-AB', 'version': version, 'effectiveFrom': '2020-01-01', 'effectiveTo': None,
            'jurisdictions': ['AA', 'BB'],
            'dayCountTests': [{'jurisdiction': 'AA', 'thresholdDays': aa}, {'jurisdiction': 'BB', 'thresholdDays': bb}],
            'partialDaysCount': partial, 'treatyTieBreaker': treaty, 'tieBreakerOrder': list(TIE_BREAKERS),
            'domesticTests': [copy.deepcopy(t) for t in tests]}


def weighted(i='w1', j='AA', weights=((0, 1, 1), (1, 1, 3), (2, 1, 6)), threshold=183, minimum=31):
    return {'id': i, 'jurisdiction': j, 'kind': 'weighted_day_count', 'thresholdDays': threshold,
            'minimumCurrentYearDays': minimum,
            'weights': [{'yearOffset': k, 'numerator': n, 'denominator': d} for k, n, d in weights]}


def ties(i='t1', j='AA', factors=('family', 'accommodation', 'work', 'ninety_day'), required=2, minimum=46):
    return {'id': i, 'jurisdiction': j, 'kind': 'ties', 'factors': list(factors), 'requiredCount': required,
            'minimumDays': minimum}


def split(i, j, minimum=30):
    return {'id': i, 'jurisdiction': j, 'kind': 'split_year', 'minimumWindowDays': minimum}


def stay(i, j, a, d, recorded='2027-01-15'):
    return {'id': i, 'jurisdiction': j, 'arrival': a, 'departure': d, 'sourceId': 'travel-log', 'recordedDate': recorded}


def fact(i, value, recorded='2027-01-15'):
    return {'id': i, 'value': value, 'sourceId': 'questionnaire', 'recordedDate': recorded}


def factor(i, name, present, j='AA', recorded='2027-01-15'):
    return {'id': i, 'jurisdiction': j, 'factor': name, 'present': present, 'sourceId': 'questionnaire',
            'recordedDate': recorded}


def config(stays, tests=(), cf=(), as_of='2027-02-01', period=('2026-01-01', '2026-12-31'), rs=None, ph=None, covi=None):
    return {'asOfDate': as_of, 'period': {'start': period[0], 'end': period[1]},
            'ruleSets': [rs or rule_set(tests)], 'ruleSetRef': {'id': 'SYN-AB', 'version': 'v1'},
            'facts': {'presence': [dict(s) for s in stays], 'permanentHome': ph, 'centreOfVitalInterests': covi,
                      'habitualAbode': None, 'nationality': None, 'connectingFactors': [dict(f) for f in cf]},
            'requestedAssurance': 'none'}


# 2026 AA 01-01..04-30 = 31+28+31+30 = 120; 2025 same = 120; 2024 AA 01-01..06-30 = 31+29+31+30+31+30 = 182.
MULTI = [stay('a26', 'AA', '2026-01-01', '2026-04-30'), stay('x26', 'XX', '2026-05-01', '2026-12-31'),
         stay('a25', 'AA', '2025-01-01', '2025-04-30'), stay('x25', 'XX', '2025-05-01', '2025-12-31'),
         stay('a24', 'AA', '2024-01-01', '2024-06-30'), stay('x24', 'XX', '2024-07-01', '2024-12-31')]
# Shared travel day 07-02: AA 01-01..07-02 = 183, BB 07-02..12-31 = 183.
DUAL = [stay('s1', 'AA', '2026-01-01', '2026-07-02'), stay('s2', 'BB', '2026-07-02', '2026-12-31')]
# AA 01-01..03-31 = 90 days, then a third state for the rest of the year.
SHORT = [stay('s1', 'AA', '2026-01-01', '2026-03-31'), stay('s2', 'XX', '2026-04-01', '2026-12-31')]


class TaxResidencyDomesticTests(unittest.TestCase):
    def test_weighted_multi_year_day_count_hand_computed(self):
        # Weighted = 120*1 + 120*(1/3) + 182*(1/6) = 120 + 40 + 91/3 = 571/3 (~190.33) >= 183 -> met,
        # although the single-year day count (120 < 183) is not met.
        r = classify_with_domestic_tests(config(MULTI, [weighted()]))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']),
                         ('resident', 'AA', 'weighted_day_count:AA:w1'))
        w = r['trace'][1]
        self.assertEqual((fr(w['weightedDays']), fr(w['weightedDaysUpperBound']), w['result']), (F(571, 3), F(571, 3), 'met'))
        self.assertEqual([(x['start'], x['countedDays'], fr(x['weight'])) for x in w['windows']],
                         [('2026-01-01', 120, 1), ('2025-01-01', 120, F(1, 3)), ('2024-01-01', 182, F(1, 6))])
        self.assertEqual(w['factsUsed'], ['a24', 'a25', 'a26'])
        self.assertEqual([t['result'] for t in r['trace']], ['not_met', 'met', 'not_met'])
        self.assertEqual((r['modelVersion'], r['slice1Version'], r['experimentStatus']),
                         ('tax-residency-tests-1.0.0', 'tax-residency-1.0.0', 'not_run'))
        self.assertTrue(r['notTaxAdvice'])
        # Current-year minimum 121 > 120 -> not met -> not resident.
        r = classify_with_domestic_tests(config(MULTI, [weighted(minimum=121)]))
        self.assertEqual(r['outcome'], 'not_resident_in_declared_jurisdictions')
        # Drop x25 and shorten 2024 to 01-01..02-29 (60 days): 2025 has 365 - 120 = 245 unaccounted days.
        # 2024 also has 03-01..06-30 = 122 unaccounted days (x24 still covers 07-01..12-31).
        # lower = 120 + 40 + 60/6 = 170 < 183; upper = 120 + 365/3 + (60 + 122)/6 = 120 + 152 = 272 -> indeterminate.
        gap = [s for s in MULTI if s['id'] not in ('x25', 'a24')] + [stay('a24', 'AA', '2024-01-01', '2024-02-29')]
        r = classify_with_domestic_tests(config(gap, [weighted()]))
        w = r['trace'][1]
        self.assertEqual((fr(w['weightedDays']), fr(w['weightedDaysUpperBound']), w['result']),
                         (F(170), F(272), 'indeterminate'))
        self.assertEqual(r['outcome'], 'insufficient_information')
        self.assertEqual(r['missingFacts'][0]['tests'], ['weighted_day_count:AA:w1'])

    def test_prior_window_date_arithmetic_and_leap_shift(self):
        # Period 2028-02-29..2029-02-27 (365 days, inside the 366-day limit); shifted back 29 Feb -> 28 Feb.
        r = classify_with_domestic_tests(config([stay('s1', 'AA', '2028-02-29', '2029-02-27')], [weighted()],
                                                as_of='2029-03-01', period=('2028-02-29', '2029-02-27')))
        self.assertEqual([(x['start'], x['end']) for x in r['trace'][1]['windows']],
                         [('2028-02-29', '2029-02-27'), ('2027-02-28', '2028-02-27'), ('2026-02-28', '2027-02-27')])
        # Prior windows have no stays: 365 unaccounted days each; current window fully counted (365).
        self.assertEqual([(x['countedDays'], x['unaccountedDays']) for x in r['trace'][1]['windows']],
                         [(365, 0), (0, 365), (0, 365)])
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']), ('resident', 'AA', 'day_count:AA'))
        # partialDaysCount false applies inside prior windows too: 2025 AA 01-01..04-30 -> 118 full days.
        r = classify_with_domestic_tests(config(MULTI, [weighted()], rs=rule_set([weighted()], partial=False)))
        self.assertEqual([x['countedDays'] for x in r['trace'][1]['windows']], [118, 118, 180])

    def test_ties_test_counted_connecting_factors(self):
        # 90 days in AA (>= 46) and two present factors (>= 2) -> ties met, single-year day count not met.
        cf = [factor('f1', 'family', True), factor('f2', 'accommodation', True), factor('f3', 'work', False)]
        r = classify_with_domestic_tests(config(SHORT, [ties()], cf))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']), ('resident', 'AA', 'ties:AA:t1'))
        t = r['trace'][1]
        self.assertEqual((t['presentFactors'], t['absentFactors'], t['unknownFactors']),
                         (['family', 'accommodation'], ['work'], ['ninety_day']))
        self.assertEqual(t['factsUsed'], ['f1', 'f2', 'f3', 's1'])
        # One present, one absent, two unknown: 1 < 2 but 1 + 2 >= 2 -> indeterminate -> insufficient.
        cf2 = [factor('f1', 'family', True), factor('f2', 'accommodation', False)]
        r = classify_with_domestic_tests(config(SHORT, [ties()], cf2))
        self.assertEqual((r['trace'][1]['result'], r['outcome']), ('indeterminate', 'insufficient_information'))
        # A factor recorded after the as-of date is withheld and counted as unknown.
        late = [factor('f1', 'family', True), factor('f2', 'accommodation', True, recorded='2027-03-01'),
                factor('f3', 'work', False), factor('f4', 'ninety_day', False)]
        r = classify_with_domestic_tests(config(SHORT, [ties()], late))
        self.assertEqual((r['withheldFactIds'], r['trace'][1]['unknownFactors'], r['outcome']),
                         (['f2'], ['accommodation'], 'insufficient_information'))
        # Every factor known, only one present -> not met -> not resident.
        known = [factor('f1', 'family', True), factor('f2', 'accommodation', False), factor('f3', 'work', False),
                 factor('f4', 'ninety_day', False)]
        r = classify_with_domestic_tests(config(SHORT, [ties()], known))
        self.assertEqual(r['outcome'], 'not_resident_in_declared_jurisdictions')
        # Day minimum: AA 01-01..02-14 = 45 < 46 with two factors present -> not met (no unaccounted days).
        r = classify_with_domestic_tests(config([stay('s1', 'AA', '2026-01-01', '2026-02-14'),
                                                 stay('s2', 'XX', '2026-02-15', '2026-12-31')], [ties()], cf))
        self.assertEqual((r['trace'][1]['countedDays'], r['trace'][1]['result']), (45, 'not_met'))
        # AA resident by ties and BB by day count (AA 90, BB 04-01..12-31 = 275) -> both met -> tie-breakers.
        both = [stay('s1', 'AA', '2026-01-01', '2026-03-31'), stay('s2', 'BB', '2026-04-01', '2026-12-31')]
        r = classify_with_domestic_tests(config(both, [ties()], cf, ph=fact('ph', ['BB'])))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']),
                         ('resident', 'BB', 'tie_breaker:permanent_home'))
        self.assertEqual(r['domesticResults']['AA']['metTests'], ['ties:AA:t1'])

    def test_split_year_windows_before_tie_breakers(self):
        # Both met (183/183). AA departure split [01-01, 07-02]; BB arrival split [07-02, 12-31]; the windows
        # share only the travel day -> sequential residence, no tie-breaker consulted.
        r = classify_with_domestic_tests(config(DUAL, [split('sa', 'AA'), split('sb', 'BB')], ph=fact('ph', ['AA'])))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']),
                         ('split_year_sequential_residence', None, 'split_year'))
        self.assertEqual(r['residenceWindows'], {'AA': {'status': 'split', 'window': {'start': '2026-01-01', 'end': '2026-07-02'}},
                                                 'BB': {'status': 'split', 'window': {'start': '2026-07-02', 'end': '2026-12-31'}}})
        self.assertEqual([t['step'] for t in r['trace']], ['day_count:AA', 'day_count:BB', 'split_year:AA:sa', 'split_year:BB:sb'])
        self.assertEqual([t['reason'] for t in r['trace'][2:]], ['departure', 'arrival'])
        self.assertNotIn('ph', r['factsUsed'])
        # Only AA has a split test -> BB window is the whole period -> overlap -> slice-1 tie-breakers.
        r = classify_with_domestic_tests(config(DUAL, [split('sa', 'AA')], ph=fact('ph', ['AA'])))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']),
                         ('resident', 'AA', 'tie_breaker:permanent_home'))
        # AA 01-01..07-10 = 191 met; gap 07-11..07-20 (10 days); BB 07-21..12-31 = 164, 164 + 10 < 183 -> not met.
        # AA is resident, but unaccounted days outside its window leave the split window undetermined.
        gap = [stay('s1', 'AA', '2026-01-01', '2026-07-10'), stay('s2', 'BB', '2026-07-21', '2026-12-31')]
        r = classify_with_domestic_tests(config(gap, [split('sa', 'AA')]))
        self.assertEqual((r['outcome'], r['residentJurisdiction']), ('resident', 'AA'))
        self.assertEqual(r['residenceWindows']['AA'], {'status': 'undetermined', 'window': None})
        self.assertEqual(r['trace'][-1]['reason'], 'unaccounted_days_outside_window')
        self.assertEqual(r['missingFacts'], [{'fact': 'presence', 'reason': 'unaccounted_days_could_change_split_year_window',
                                              'jurisdictions': ['AA']}])
        # AA 01-01..05-31 (151) + 06-06..07-10 (35) = 186 met, interrupted by XX 06-01..06-05 -> not continuous.
        broken = [stay('s1', 'AA', '2026-01-01', '2026-05-31'), stay('s2', 'XX', '2026-06-01', '2026-06-05'),
                  stay('s3', 'AA', '2026-06-06', '2026-07-10'), stay('s4', 'BB', '2026-07-11', '2026-12-31')]
        r = classify_with_domestic_tests(config(broken, [split('sa', 'AA')]))
        self.assertEqual((r['trace'][-1]['result'], r['trace'][-1]['reason']), ('not_split', 'presence_not_continuous'))
        self.assertEqual(r['residenceWindows']['AA']['status'], 'whole_period')
        # A 186-day window with minimumWindowDays 200 -> window_too_short.
        r = classify_with_domestic_tests(config(gap[:1] + [stay('s2', 'BB', '2026-07-11', '2026-12-31')],
                                                [split('sa', 'AA', minimum=200)]))
        self.assertEqual(r['trace'][-1]['reason'], 'window_too_short')

    def test_undetermined_split_window_blocks_dual_outcome(self):
        # Thresholds 100/100: AA 01-01..05-31 = 151 met, gap 06-01..06-10 (10 days), BB 06-11..12-31 = 204 met.
        # Both met; AA's split window is undetermined (unaccounted days outside it) -> no sequential/tie-breaker guess.
        stays = [stay('s1', 'AA', '2026-01-01', '2026-05-31'), stay('s2', 'BB', '2026-06-11', '2026-12-31')]
        tests = [split('sa', 'AA'), split('sb', 'BB'), weighted(weights=((0, 1, 1), (1, 1, 2)))]
        r = classify_with_domestic_tests(config(stays, rs=rule_set(tests, aa=100, bb=100), ph=fact('ph', ['AA'])))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']), ('insufficient_information', None, None))
        self.assertEqual(r['domesticResidence'], ['AA', 'BB'])
        self.assertEqual({j: w['status'] for j, w in r['residenceWindows'].items()}, {'AA': 'undetermined', 'BB': 'undetermined'})
        self.assertEqual(r['missingFacts'][0]['jurisdictions'], ['AA', 'BB'])
        self.assertFalse(any(t['step'].startswith('tie_breaker') for t in r['trace']))
        # The selected rule set echoes its declared tests with exact weights.
        self.assertEqual([(t['id'], t['kind']) for t in r['ruleSet']['domesticTests']],
                         [('sa', 'split_year'), ('sb', 'split_year'), ('w1', 'weighted_day_count')])
        self.assertEqual([fr(w['weight']) for w in r['ruleSet']['domesticTests'][2]['weights']], [1, F(1, 2)])

    def test_no_additional_tests_matches_slice_one(self):
        # With domesticTests [] and connectingFactors [], outcome and trace equal tax-residency-1.0.0.
        for stays, ph, covi in ((DUAL, fact('ph', ['AA', 'BB']), fact('cv', 'BB')), (DUAL, None, None), (SHORT, None, None),
                                ([stay('s1', 'AA', '2026-01-01', '2026-06-20'), stay('s2', 'BB', '2026-07-15', '2026-12-31')],
                                 None, None)):
            c = config(stays, ph=ph, covi=covi)
            r = classify_with_domestic_tests(c)
            base = copy.deepcopy(c)
            base['ruleSets'][0].pop('domesticTests')
            base['facts'].pop('connectingFactors')
            b = classify_tax_residency(base)
            for k in ('outcome', 'residentJurisdiction', 'trace', 'factsUsed', 'domesticResidence', 'unaccountedDays'):
                self.assertEqual(r[k], b[k], k)
            if b['outcome'] == 'resident':
                self.assertEqual(r['decisiveRule'], b['decisiveRule'])

    def test_trace_completeness_hand_computed_with_baseline(self):
        tests = [weighted(), split('sa', 'AA'), split('sb', 'BB')]

        def case(i, stays, steps, reviewed='2027-03-01'):
            k = config(stays)
            return {'id': i, 'asOfDate': k['asOfDate'], 'period': k['period'], 'ruleSetRef': k['ruleSetRef'],
                    'facts': k['facts'], 'expertTrace': {'reviewerId': 'rev1', 'reviewedDate': reviewed,
                                                         'steps': [{'step': s, 'result': x} for s, x in steps]}}
        dca, dcb, w1, sya, syb = 'day_count:AA', 'day_count:BB', 'weighted_day_count:AA:w1', 'split_year:AA:sa', 'split_year:BB:sb'
        # c1 model trace: dcA not_met, w1 met, dcB not_met, syA split. Expert lists dcB before w1:
        # common 4; LCS([dcA,dcB,w1,syA],[dcA,w1,dcB,syA]) = 3 -> one out of order (w1; tie keeps earlier dcB).
        c1 = case('c1', MULTI, [(dca, 'not_met'), (dcb, 'not_met'), (w1, 'met'), (sya, 'split')])
        # c2 DUAL model trace: dcA met, w1 met (183 + prior windows unaccounted), dcB met, syA split, syB split.
        # Expert: syA not_split (mismatch), adds tie_breaker:permanent_home (missing), omits syB (extra).
        c2 = case('c2', DUAL, [(dca, 'met'), (w1, 'met'), (dcb, 'met'), (sya, 'not_split'),
                               ('tie_breaker:permanent_home', 'decided')])
        c3 = case('c3', MULTI, [(dca, 'not_met'), (w1, 'met'), (dcb, 'not_met'), (sya, 'split')])  # exact
        c4 = case('c4', MULTI, [(dca, 'met')], reviewed='2027-09-01')  # reviewed after cutoff -> withheld
        c = {'informationCutoff': '2027-06-30', 'ruleSets': [rule_set(tests)], 'cases': [c1, c2, c3, c4],
             'requestedAssurance': 'none'}
        r = evaluate_trace_completeness(c)
        self.assertEqual((r['caseCount'], r['withheldCaseIds']), (3, ['c4']))
        rows = {x['caseId']: x for x in r['cases']}
        self.assertEqual(rows['c1']['outOfOrderSteps'], [w1])
        self.assertEqual((rows['c2']['missingSteps'], rows['c2']['extraSteps']), (['tie_breaker:permanent_home'], [syb]))
        self.assertEqual(rows['c2']['resultMismatches'], [{'step': sya, 'expert': 'not_split', 'model': 'split'}])
        self.assertEqual(rows['c2']['predictedOutcome'], 'split_year_sequential_residence')
        self.assertTrue(rows['c3']['complete'])
        m = r['model']
        # Expert steps 4+5+4 = 13, model steps 4+5+4 = 13, common 4+4+4 = 12.
        self.assertEqual((m['expertStepCount'], m['modelStepCount'], m['commonStepCount']), (13, 13, 12))
        self.assertEqual((m['missingStepCount'], m['extraStepCount'], m['outOfOrderStepCount'], m['resultMismatchCount']),
                         (1, 1, 1, 1))
        self.assertEqual((fr(m['stepRecall']), fr(m['stepPrecision']), fr(m['completeTraceRate'])),
                         (F(12, 13), F(12, 13), F(1, 3)))
        # Baseline slice-1 traces: c1 [dcA, dcB] (common 2), c2 [dcA, dcB, tb:permanent_home missing_fact]
        # (common 3, mismatch 1), c3 [dcA, dcB] (common 2): recall 7/13, precision 7/7, complete 0.
        b = r['baseline']
        self.assertEqual((b['modelStepCount'], b['commonStepCount'], b['missingStepCount'], b['resultMismatchCount']),
                         (7, 7, 6, 1))
        self.assertEqual((fr(b['stepRecall']), fr(b['stepPrecision']), fr(b['completeTraceRate'])), (F(7, 13), 1, 0))
        d = r['modelMinusBaseline']
        self.assertEqual((fr(d['stepRecall']), fr(d['stepPrecision']), fr(d['completeTraceRate'])),
                         (F(5, 13), F(-1, 13), F(1, 3)))
        self.assertEqual(r['thresholds'], 'none declared; no pass/fail is inferred')

    def test_invalid_inputs_raise_specific_codes(self):
        def rs_mut(f):
            def go(c):
                f(c['ruleSets'][0]['domesticTests'])
            return go
        cases = [(rs_mut(lambda t: t.append({'id': 'q', 'jurisdiction': 'AA', 'kind': 'domicile'})), 'INVALID_TEST_KIND'),
                 (rs_mut(lambda t: t.append(weighted('w9', 'CC'))), 'TEST_JURISDICTION'),
                 (rs_mut(lambda t: t.append(weighted('t1'))), 'DUPLICATE_TEST_ID'),
                 (rs_mut(lambda t: t.extend([split('sa', 'AA'), split('sb', 'AA')])), 'SPLIT_YEAR_TEST_COUNT'),
                 (rs_mut(lambda t: t.append(weighted('w9', weights=((1, 1, 1),)))), 'WEIGHTS'),
                 (rs_mut(lambda t: t.append(weighted('w9', weights=((0, 1, 1), (0, 1, 2))))), 'DUPLICATE_YEAR_OFFSET'),
                 (rs_mut(lambda t: t.append(weighted('w9', weights=((0, 1, 0),)))), 'INVALID_INTEGER'),
                 (rs_mut(lambda t: t.append(ties('t9', required=5))), 'INVALID_INTEGER'),
                 (rs_mut(lambda t: t.append(ties('t9', factors=('a', 'a')))), 'DUPLICATE_FACTOR'),
                 (lambda c: c['ruleSets'][0].pop('domesticTests'), 'INPUT_FIELDS'),
                 (lambda c: c['facts'].pop('connectingFactors'), 'INPUT_FIELDS'),
                 (lambda c: c['facts']['connectingFactors'].append(factor('f9', 'pets', True)), 'UNKNOWN_CONNECTING_FACTOR'),
                 (lambda c: c['facts']['connectingFactors'].append(factor('f9', 'family', False)), 'DUPLICATE_CONNECTING_FACTOR'),
                 (lambda c: c['facts']['connectingFactors'].append(factor('s1', 'work', False)), 'DUPLICATE_FACT_ID'),
                 (lambda c: c['facts']['connectingFactors'][0].update(present='yes'), 'INVALID_BOOLEAN'),
                 (lambda c: c['ruleSetRef'].update(version='v9'), 'UNKNOWN_RULE_SET')]
        for mutate, code in cases:
            c = config(SHORT, [ties()], [factor('f1', 'family', True)])
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                classify_with_domestic_tests(c)
            self.assertEqual(e.exception.code, code, code)
        k = config(SHORT)
        case = {'id': 'c1', 'asOfDate': k['asOfDate'], 'period': k['period'], 'ruleSetRef': k['ruleSetRef'], 'facts': k['facts'],
                'expertTrace': {'reviewerId': 'rev1', 'reviewedDate': '2027-03-01',
                                'steps': [{'step': 'day_count:AA', 'result': 'not_met'}]}}
        ev = {'informationCutoff': '2027-06-30', 'ruleSets': [rule_set()], 'cases': [case], 'requestedAssurance': 'none'}
        self.assertTrue(evaluate_trace_completeness(ev)['cases'][0]['complete'] is False)  # model also has day_count:BB
        for mutate, code in ((lambda e: e['cases'][0]['expertTrace']['steps'].append({'step': 'day_count:AA', 'result': 'met'}),
                              'DUPLICATE_TRACE_STEP'),
                             (lambda e: e['cases'][0]['expertTrace'].update(steps=[]), 'TRACE_STEP_COUNT'),
                             (lambda e: e['cases'][0]['expertTrace'].update(reviewedDate='2027-07-01',
                                                                            steps=[{'step': 'day_count:AA', 'result': 'met'}]),
                              'EVALUATION_TOO_SMALL'),
                             (lambda e: e['cases'].append(copy.deepcopy(e['cases'][0])), 'DUPLICATE_CASE_ID')):
            e2 = copy.deepcopy(ev)
            mutate(e2)
            with self.assertRaises(NumericalError) as e:
                evaluate_trace_completeness(e2)
            self.assertEqual(e.exception.code, code, code)

    def test_proof_required_blocked(self):
        c = config(DUAL)
        c['requestedAssurance'] = 'proof_required'
        r = classify_with_domestic_tests(c)
        self.assertEqual((r['computationStatus'], r['code'], r['modelVersion']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'tax-residency-tests-1.0.0'))
        r = evaluate_trace_completeness({'informationCutoff': '2027-01-01', 'ruleSets': [], 'cases': [],
                                         'requestedAssurance': 'proof_required'})
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_inputs_not_mutated_and_order_independent(self):
        cf = [factor('f1', 'family', True), factor('f2', 'accommodation', True)]
        c = config(MULTI, [weighted(), ties(), split('sa', 'AA')], cf)
        before = copy.deepcopy(c)
        first = classify_with_domestic_tests(c)
        self.assertEqual(c, before)
        c2 = copy.deepcopy(c)
        c2['facts']['presence'].reverse()
        c2['facts']['connectingFactors'].reverse()
        second = classify_with_domestic_tests(c2)
        for k in ('outcome', 'residentJurisdiction', 'decisiveRule', 'trace', 'factsUsed', 'residenceWindows'):
            self.assertEqual(first[k], second[k], k)
        # Declared test order is kept: day count, weighted, ties, then split year.
        self.assertEqual([t['step'] for t in first['trace']],
                         ['day_count:AA', 'weighted_day_count:AA:w1', 'ties:AA:t1', 'day_count:BB', 'split_year:AA:sa'])
        self.assertEqual(first['decisiveRule'], 'weighted_day_count:AA:w1')
        self.assertIn('ties', first['rules'])
        self.assertIn('weightedDays', first['units'])


if __name__ == '__main__':
    unittest.main()
