import copy
import unittest
from fractions import Fraction as F
from gefi_quant.tax_residency import classify_tax_residency, evaluate_residency_cases, TIE_BREAKERS
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rule_set(version='v1', start='2020-01-01', end='2030-12-31', partial=True, treaty=True, aa=183, bb=183):
    # Synthetic configuration: jurisdictions AA/BB are placeholders, not real states.
    return {'id': 'SYN-AB', 'version': version, 'effectiveFrom': start, 'effectiveTo': end, 'jurisdictions': ['AA', 'BB'],
            'dayCountTests': [{'jurisdiction': 'AA', 'thresholdDays': aa}, {'jurisdiction': 'BB', 'thresholdDays': bb}],
            'partialDaysCount': partial, 'treatyTieBreaker': treaty, 'tieBreakerOrder': list(TIE_BREAKERS)}


def stay(i, j, a, d, recorded='2027-01-15'):
    return {'id': i, 'jurisdiction': j, 'arrival': a, 'departure': d, 'sourceId': 'travel-log', 'recordedDate': recorded}


def fact(i, value, recorded='2027-01-15'):
    return {'id': i, 'value': value, 'sourceId': 'questionnaire', 'recordedDate': recorded}


def facts(stays, ph=None, covi=None, abode=None, nat=None):
    return {'presence': stays, 'permanentHome': ph, 'centreOfVitalInterests': covi, 'habitualAbode': abode,
            'nationality': nat}


def config(stays, year=2026, as_of='2027-02-01', rule_sets=None, ref='v1', **ties):
    return {'asOfDate': as_of, 'period': {'start': f'{year}-01-01', 'end': f'{year}-12-31'},
            'ruleSets': rule_sets or [rule_set()], 'ruleSetRef': {'id': 'SYN-AB', 'version': ref},
            'facts': facts(stays, **ties), 'requestedAssurance': 'none'}


# Shared travel day 07-02: AA Jan..Jun = 181 + Jul 1-2 = 183; BB Jul 2..31 = 30 + Aug..Dec 153 = 183.
DUAL = [stay('s1', 'AA', '2026-01-01', '2026-07-02'), stay('s2', 'BB', '2026-07-02', '2026-12-31')]


class TaxResidencyTests(unittest.TestCase):
    def test_day_count_boundary_hand_computed(self):
        # AA 01-01..07-02 = 183 (met); BB 07-03..12-31 = 182 (not met) -> resident AA.
        r = classify_tax_residency(config([stay('s1', 'AA', '2026-01-01', '2026-07-02'),
                                           stay('s2', 'BB', '2026-07-03', '2026-12-31')]))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']), ('resident', 'AA', 'day_count:AA'))
        self.assertEqual([(t['countedDays'], t['result']) for t in r['trace']], [(183, 'met'), (182, 'not_met')])
        self.assertEqual((r['periodDays'], r['unaccountedDays']), (365, 0))
        self.assertEqual(r['factsUsed'], ['s1', 's2'])
        self.assertTrue(r['notTaxAdvice'])
        self.assertIn('Not tax advice', r['limitation'])
        self.assertEqual(r['experimentStatus'], 'not_run')
        # One day earlier: AA 182 (not met), BB 07-02..12-31 = 183 -> resident BB.
        r = classify_tax_residency(config([stay('s1', 'AA', '2026-01-01', '2026-07-01'),
                                           stay('s2', 'BB', '2026-07-02', '2026-12-31')]))
        self.assertEqual((r['outcome'], r['residentJurisdiction']), ('resident', 'BB'))

    def test_leap_year_day_arithmetic(self):
        # 2028: Jan 31 + Feb 29 + Mar 31 + Apr 30 + May 31 + Jun 30 = 182, + Jul 1 = 183 -> met; period 366 days.
        # Same calendar dates in 2026 give 182 (Feb 28) -> not met.
        def case(y):
            return config([stay('s1', 'AA', f'{y}-01-01', f'{y}-07-01'), stay('s2', 'BB', f'{y}-07-02', f'{y}-12-31')], year=y,
                          as_of=f'{y + 1}-02-01', rule_sets=[rule_set(bb=200)])
        r = classify_tax_residency(case(2028))
        self.assertEqual((r['periodDays'], r['trace'][0]['countedDays'], r['outcome']), (366, 183, 'resident'))
        r = classify_tax_residency(case(2026))
        self.assertEqual((r['trace'][0]['countedDays'], r['outcome']), (182, 'not_resident_in_declared_jurisdictions'))
        with self.assertRaises(NumericalError) as e:
            classify_tax_residency(config([stay('s1', 'AA', '2026-02-29', '2026-03-01')]))
        self.assertEqual(e.exception.code, 'INVALID_DATE')

    def test_partial_days_rule(self):
        # partialDaysCount false: AA 01-01..07-02 counts only 01-02..07-01 = 181 full days -> not met;
        # travel days are accounted (not unknown), so the result is determinate.
        r = classify_tax_residency(config([stay('s1', 'AA', '2026-01-01', '2026-07-02'),
                                           stay('s2', 'BB', '2026-07-03', '2026-12-31')],
                                          rule_sets=[rule_set(partial=False)]))
        self.assertEqual([t['countedDays'] for t in r['trace']], [181, 180])
        self.assertEqual(r['outcome'], 'not_resident_in_declared_jurisdictions')

    def test_tie_breaker_order_and_decisive_rule(self):
        # Dual 183/183; permanent home in both -> not decisive; centre of vital interests BB -> resident BB.
        r = classify_tax_residency(config(DUAL, ph=fact('ph', ['AA', 'BB']), covi=fact('cv', 'BB')))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']),
                         ('resident', 'BB', 'tie_breaker:centre_of_vital_interests'))
        self.assertEqual([(t['step'], t['result']) for t in r['trace']],
                         [('day_count:AA', 'met'), ('day_count:BB', 'met'),
                          ('tie_breaker:permanent_home', 'not_decisive'), ('tie_breaker:centre_of_vital_interests', 'decided')])
        self.assertEqual(r['factsUsed'], ['cv', 'ph', 's1', 's2'])
        self.assertEqual(r['domesticResidence'], ['AA', 'BB'])
        # Permanent home only in AA decides first, even though later facts point to BB.
        r = classify_tax_residency(config(DUAL, ph=fact('ph', ['AA']), covi=fact('cv', 'BB'), nat=fact('n', ['BB'])))
        self.assertEqual((r['residentJurisdiction'], r['decisiveRule']), ('AA', 'tie_breaker:permanent_home'))
        self.assertNotIn('cv', r['factsUsed'])
        # Nothing decisive -> mutual agreement, never a guess.
        r = classify_tax_residency(config(DUAL, ph=fact('ph', []), covi=fact('cv', 'undeterminable'),
                                          abode=fact('ha', 'both'), nat=fact('n', ['AA', 'BB'])))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']),
                         ('unresolved_mutual_agreement_required', None, 'tie_breaker:mutual_agreement'))
        self.assertEqual(len(r['trace']), 7)
        # Treaty tie-breaker not declared -> dual_resident.
        r = classify_tax_residency(config(DUAL, rule_sets=[rule_set(treaty=False)], ph=fact('ph', ['AA'])))
        self.assertEqual((r['outcome'], r['decisiveRule']), ('dual_resident', 'day_count_tests'))

    def test_missing_tie_breaker_fact_blocks_conclusion(self):
        # Permanent home in both, centre of vital interests not supplied -> stop; habitual abode is not consulted.
        r = classify_tax_residency(config(DUAL, ph=fact('ph', ['AA', 'BB']), abode=fact('ha', 'AA')))
        self.assertEqual((r['outcome'], r['residentJurisdiction'], r['decisiveRule']), ('insufficient_information', None, None))
        self.assertEqual(r['missingFacts'], [{'fact': 'centreOfVitalInterests', 'reason': 'not_supplied'}])
        self.assertNotIn('ha', r['factsUsed'])

    def test_unaccounted_days_insufficient_only_when_they_matter(self):
        # AA 01-01..06-20 = 171, BB 07-15..12-31 = 17 + 153 = 170; gap 06-21..07-14 = 10 + 14 = 24 days.
        # 171 + 24 >= 183 and 170 + 24 >= 183 -> both indeterminate -> insufficient_information.
        r = classify_tax_residency(config([stay('s1', 'AA', '2026-01-01', '2026-06-20'),
                                           stay('s2', 'BB', '2026-07-15', '2026-12-31')]))
        self.assertEqual(r['outcome'], 'insufficient_information')
        self.assertIsNone(r['domesticResidence'])
        self.assertEqual(r['missingFacts'], [{'fact': 'presence', 'reason': 'unaccounted_days_could_change_day_count_test',
                                              'jurisdictions': ['AA', 'BB'], 'unaccountedDays': 24,
                                              'unaccountedRanges': [{'start': '2026-06-21', 'end': '2026-07-14'}]}])
        # AA 01-01..03-31 = 90, third state XX 04-01..10-31, gap Nov+Dec = 61: 90+61 < 183 and 0+61 < 183
        # -> unknown days cannot change either test -> determinate not resident.
        r = classify_tax_residency(config([stay('s1', 'AA', '2026-01-01', '2026-03-31'),
                                           stay('s2', 'XX', '2026-04-01', '2026-10-31')]))
        self.assertEqual((r['outcome'], r['unaccountedDays']), ('not_resident_in_declared_jurisdictions', 61))

    def test_rule_set_effective_dates_and_unknown_versions(self):
        sets = [rule_set('v1', '2020-01-01', '2026-12-31'), rule_set('v2', '2027-01-01', None, aa=90)]
        r = classify_tax_residency(config(DUAL, as_of='2026-12-31', rule_sets=sets, ph=fact('ph', ['AA']),
                                          covi=None))
        self.assertEqual((r['ruleSet']['version'], r['ruleSet']['effectiveTo']), ('v1', '2026-12-31'))
        for as_of, ref, code in (('2027-01-01', 'v1', 'RULE_SET_NOT_EFFECTIVE'), ('2026-12-31', 'v2', 'RULE_SET_NOT_EFFECTIVE'),
                                 ('2019-12-31', 'v1', 'RULE_SET_NOT_EFFECTIVE'), ('2027-02-01', 'v3', 'UNKNOWN_RULE_SET')):
            with self.assertRaises(NumericalError) as e:
                classify_tax_residency(config(DUAL, as_of=as_of, rule_sets=sets, ref=ref))
            self.assertEqual(e.exception.code, code)
        # Open-ended v2 applies far ahead with its own 90-day AA test.
        r = classify_tax_residency(config([stay('s1', 'AA', '2026-01-01', '2026-03-31'),
                                           stay('s2', 'XX', '2026-04-01', '2026-12-31')], as_of='2099-01-01', rule_sets=sets, ref='v2'))
        self.assertEqual((r['outcome'], r['residentJurisdiction']), ('resident', 'AA'))

    def test_facts_recorded_after_as_of_are_withheld(self):
        # The BB stay is recorded after the as-of date -> withheld; its 183 days become unaccounted.
        r = classify_tax_residency(config([stay('s1', 'AA', '2026-01-01', '2026-07-01'),
                                           stay('s2', 'BB', '2026-07-02', '2026-12-31', recorded='2027-03-01')]))
        self.assertEqual((r['withheldFactIds'], r['withheldFactCount']), (['s2'], 1))
        self.assertEqual((r['outcome'], r['unaccountedDays']), ('insufficient_information', 183))
        r = classify_tax_residency(config(DUAL, ph=fact('ph', ['AA'], recorded='2027-05-01')))
        self.assertEqual(r['missingFacts'], [{'fact': 'permanentHome', 'reason': 'recorded_after_as_of_date'}])

    def test_invalid_inputs_raise_specific_codes(self):
        def bad_order(c):
            c['ruleSets'][0]['tieBreakerOrder'] = ['centre_of_vital_interests', 'permanent_home', 'habitual_abode',
                                                   'nationality', 'mutual_agreement']
        cases = [(lambda c: c['facts']['presence'].append(stay('s3', 'XX', '2026-07-01', '2026-07-05')), 'OVERLAPPING_STAYS'),
                 (lambda c: c['facts']['presence'].append(stay('s3', 'XX', '2027-02-05', '2027-02-01')), 'STAY_DATES'),
                 (lambda c: c['facts'].update(permanentHome=fact('s1', ['AA'])), 'DUPLICATE_FACT_ID'),
                 (lambda c: c['facts'].update(permanentHome=fact('ph', ['CC'])), 'INVALID_FACT_VALUE'),
                 (lambda c: c['facts'].update(habitualAbode=fact('ha', 'AA-ish')), 'INVALID_FACT_VALUE'),
                 (lambda c: c['facts'].update(nationality=fact('n', ['AA', 'AA'])), 'INVALID_FACT_VALUE'),
                 (bad_order, 'TIE_BREAKER_ORDER'),
                 (lambda c: c['ruleSets'][0]['dayCountTests'].pop(), 'DAY_COUNT_TESTS'),
                 (lambda c: c['ruleSets'].append(rule_set()), 'DUPLICATE_RULE_SET'),
                 (lambda c: c['ruleSets'][0].update(effectiveTo='2019-01-01'), 'RULE_SET_DATES'),
                 (lambda c: c['ruleSets'][0].update(jurisdictions=['AA', 'AA']), 'DUPLICATE_JURISDICTION'),
                 (lambda c: c['ruleSets'][0].update(treatyTieBreaker=1), 'INVALID_BOOLEAN'),
                 (lambda c: c['ruleSets'][0]['dayCountTests'][0].update(thresholdDays=0), 'INVALID_INTEGER'),
                 (lambda c: c.update(period={'start': '2026-01-01', 'end': '2027-01-02'}), 'PERIOD_RANGE'),
                 (lambda c: c.update(asOfDate='2026-13-01'), 'INVALID_DATE'),
                 (lambda c: c['facts'].pop('nationality'), 'INPUT_FIELDS'),
                 (lambda c: c.update(extra=1), 'INPUT_FIELDS')]
        for mutate, code in cases:
            c = config(copy.deepcopy(DUAL))
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                classify_tax_residency(c)
            self.assertEqual(e.exception.code, code, code)

    def test_evaluation_agreement_and_insufficient_rates(self):
        def case(i, stays, expected, jur=None, **ties):
            k = config(stays, **ties)
            return {'id': i, 'asOfDate': k['asOfDate'], 'period': k['period'], 'ruleSetRef': k['ruleSetRef'],
                    'facts': k['facts'], 'expected': {'outcome': expected, 'residentJurisdiction': jur}}
        aa = [stay('s1', 'AA', '2026-01-01', '2026-07-02'), stay('s2', 'BB', '2026-07-03', '2026-12-31')]
        gap = [stay('s1', 'AA', '2026-01-01', '2026-06-20'), stay('s2', 'BB', '2026-07-15', '2026-12-31')]
        cases = [case('c1', aa, 'resident', 'AA'),
                 case('c2', gap, 'insufficient_information'),
                 case('c3', DUAL, 'resident', 'BB', ph=fact('ph', ['AA', 'BB']), covi=fact('cv', 'BB')),
                 case('c4', aa, 'resident', 'BB')]  # deliberately disagreeing label
        c = {'ruleSets': [rule_set()], 'cases': cases, 'requestedAssurance': 'none'}
        r = evaluate_residency_cases(c)
        # Model agrees on c1, c2, c3 -> 3/4; abstains on c2 only -> 1/4.
        # Baseline: c1 agree; c2 171/170 < 183 -> not_resident (disagree); c3 dual (disagree); c4 AA (disagree) -> 1/4.
        self.assertEqual([x['agrees'] for x in r['cases']], [True, True, True, False])
        self.assertEqual(fr(r['agreementRate']), F(3, 4))
        self.assertEqual(fr(r['insufficientInformationRate']), F(1, 4))
        self.assertEqual(fr(r['labelledInsufficientInformationRate']), F(1, 4))
        self.assertEqual(fr(r['abstentionRecallOnLabelledInsufficient']), 1)
        self.assertEqual(fr(r['baseline']['agreementRate']), F(1, 4))
        self.assertEqual(r['cases'][1]['baseline']['outcome'], 'not_resident_in_declared_jurisdictions')
        self.assertEqual(r['decisiveRuleCounts'], {'day_count:AA': 2, 'none_insufficient_information': 1,
                                                   'tie_breaker:centre_of_vital_interests': 1})
        self.assertEqual(r['experimentStatus'], 'not_run')
        c['cases'][3]['id'] = 'c1'
        with self.assertRaises(NumericalError) as e:
            evaluate_residency_cases(c)
        self.assertEqual(e.exception.code, 'DUPLICATE_CASE_ID')
        c['cases'][3]['id'] = 'c4'
        c['cases'][3]['expected'] = {'outcome': 'resident', 'residentJurisdiction': None}
        with self.assertRaises(NumericalError) as e:
            evaluate_residency_cases(c)
        self.assertEqual(e.exception.code, 'EXPECTED_JURISDICTION')

    def test_proof_required_blocked(self):
        c = config(DUAL)
        c['requestedAssurance'] = 'proof_required'
        r = classify_tax_residency(c)
        self.assertEqual((r['computationStatus'], r['code'], r['modelVersion']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'tax-residency-1.0.0'))
        r = evaluate_residency_cases({'ruleSets': [], 'cases': [], 'requestedAssurance': 'proof_required'})
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_inputs_not_mutated_and_order_independent(self):
        c = config(copy.deepcopy(DUAL), ph=fact('ph', ['BB', 'AA']), covi=fact('cv', 'AA'))
        before = copy.deepcopy(c)
        first = classify_tax_residency(c)
        self.assertEqual(c, before)
        c2 = copy.deepcopy(c)
        c2['facts']['presence'].reverse()
        second = classify_tax_residency(c2)
        for k in ('outcome', 'residentJurisdiction', 'trace', 'factsUsed', 'missingFacts'):
            self.assertEqual(first[k], second[k])
        self.assertEqual(first['trace'][2]['value'], ['AA', 'BB'])


if __name__ == '__main__':
    unittest.main()
