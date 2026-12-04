import copy
import unittest
from fractions import Fraction as F
from gefi_quant.tax_residency import TIE_BREAKERS
from gefi_quant.tax_residency_tests import classify_with_domestic_tests
from gefi_quant.tax_rule_coverage import rule_coverage, generate_boundary_cases, evaluate_boundary_cases
from gefi_quant.cash import NumericalError


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rule_set(tests=(), version='v1', partial=True, treaty=True):
    # Synthetic configuration: AA/BB are placeholders, not any real jurisdiction or treaty.
    return {'id': 'SYN-AB', 'version': version, 'effectiveFrom': '2020-01-01', 'effectiveTo': None,
            'jurisdictions': ['AA', 'BB'],
            'dayCountTests': [{'jurisdiction': 'AA', 'thresholdDays': 183}, {'jurisdiction': 'BB', 'thresholdDays': 183}],
            'partialDaysCount': partial, 'treatyTieBreaker': treaty, 'tieBreakerOrder': list(TIE_BREAKERS),
            'domesticTests': [copy.deepcopy(t) for t in tests]}


TIES = {'id': 't1', 'jurisdiction': 'AA', 'kind': 'ties', 'factors': ['family', 'accommodation', 'work', 'ninety_day'],
        'requiredCount': 2, 'minimumDays': None}


def stay(i, j, a, d):
    return {'id': i, 'jurisdiction': j, 'arrival': a, 'departure': d, 'sourceId': 'travel-log', 'recordedDate': '2027-01-15'}


def facts(stays, ph=None, cf=()):
    return {'presence': stays, 'permanentHome': ph, 'centreOfVitalInterests': None, 'habitualAbode': None,
            'nationality': None, 'connectingFactors': list(cf)}


def case(cid, f):
    return {'caseId': cid, 'asOfDate': '2027-02-01', 'period': {'start': '2026-01-01', 'end': '2026-12-31'},
            'ruleSetRef': {'id': 'SYN-AB', 'version': 'v1'}, 'facts': f}


def coverage_config():
    cf = [{'id': 'f1', 'jurisdiction': 'AA', 'factor': 'family', 'present': True, 'sourceId': 'q', 'recordedDate': '2027-01-15'},
          {'id': 'f2', 'jurisdiction': 'AA', 'factor': 'accommodation', 'present': True, 'sourceId': 'q',
           'recordedDate': '2027-01-15'}]
    ph = {'id': 'ph', 'value': ['AA'], 'sourceId': 'q', 'recordedDate': '2027-01-15'}
    return {'ruleSets': [rule_set([TIES]), rule_set(version='v2', treaty=False)],
            'cases': [
                # K1: AA 90 days (not met) but two ties present -> resident AA via ties:AA:t1.
                case('K1', facts([stay('s1', 'AA', '2026-01-01', '2026-03-31'), stay('s2', 'XX', '2026-04-01', '2026-12-31')],
                                 cf=cf)),
                # K2: AA 183 and BB 183 (shared travel day 07-02) -> permanent home AA decides.
                case('K2', facts([stay('s1', 'AA', '2026-01-01', '2026-07-02'), stay('s2', 'BB', '2026-07-02', '2026-12-31')],
                                 ph=ph)),
                # K3: whole year in AA -> day_count:AA is the first met test.
                case('K3', facts([stay('s1', 'AA', '2026-01-01', '2026-12-31')]))],
            'requestedAssurance': 'none'}


def generator(**changes):
    g = {'generatorId': 'G', 'ruleSetRef': {'id': 'SYN-AB', 'version': 'v1'}, 'jurisdiction': 'AA',
         'asOfDate': '2030-01-31', 'year': 2026, 'leapYear': 2028, 'thresholdOffsets': [-1, 0, 1], 'gapDays': 1,
         'crossingDays': 10, 'families': ['day_count_threshold', 'leap_day', 'year_boundary']}
    g.update(changes)
    return g


def label(cid, outcome, j=None, reviewed='2030-01-31'):
    return {'caseId': cid, 'outcome': outcome, 'residentJurisdiction': j, 'reviewerId': 'rev-1', 'reviewedDate': reviewed}


def eval_config():
    return {'ruleSets': [rule_set()], 'generator': generator(), 'informationCutoff': '2030-01-31',
            'labels': [label('G:day_count_threshold:complete:m1', 'resident', 'BB'),
                       label('G:day_count_threshold:gap:m1', 'insufficient_information'),
                       label('G:leap_day:leap:0', 'insufficient_information'),
                       label('G:leap_day:following_non_leap:0', 'resident', 'BB'),
                       label('G:year_boundary:enters_from_prior_year:m1', 'resident', 'AA'),
                       label('G:year_boundary:continues_into_next_year:0', 'resident', 'AA', reviewed='2030-02-01')],
            'requestedAssurance': 'none'}


def gen(partial=True, **changes):
    return generate_boundary_cases({'ruleSets': [rule_set(partial=partial)], 'generator': generator(**changes),
                                    'requestedAssurance': 'none'})


def outcome(k):
    return (k['classification']['outcome'], k['classification']['residentJurisdiction'])


class TaxRuleCoverageTests(unittest.TestCase):
    def test_rule_coverage_evaluated_decisive_and_never_exercised(self):
        r = rule_coverage(coverage_config())
        self.assertEqual(r['modelVersion'], 'tax-rule-coverage-1.0.0')
        self.assertEqual((r['experimentStatus'], r['notTaxAdvice'], r['reportability']), ('not_run', True, 'not_assessed'))
        v1 = r['ruleSets'][0]
        rules = {x['rule']: x for x in v1['rules']}
        # Universe (trace order): day_count:AA, ties:AA:t1, day_count:BB and the five tie-breaker steps = 8.
        self.assertEqual(list(rules), ['day_count:AA', 'ties:AA:t1', 'day_count:BB'] +
                         ['tie_breaker:' + s for s in TIE_BREAKERS])
        self.assertEqual({k: (x['evaluatedCount'], x['decisiveCount']) for k, x in rules.items() if x['evaluatedCount']},
                         {'day_count:AA': (3, 1), 'ties:AA:t1': (3, 1), 'day_count:BB': (3, 0),
                          'tie_breaker:permanent_home': (1, 1)})
        # ties:AA:t1 met in K1; indeterminate in K2/K3 (no connecting facts: 4 unknown >= 2 required).
        self.assertEqual(rules['ties:AA:t1']['resultCounts'], {'indeterminate': 2, 'met': 1})
        self.assertEqual(rules['ties:AA:t1']['decisiveCaseIds'], ['K1'])
        self.assertEqual(v1['neverExercisedRules'], ['tie_breaker:' + s for s in TIE_BREAKERS[1:]])
        self.assertEqual(v1['evaluatedNeverDecisiveRules'], ['day_count:BB'])
        self.assertEqual((fr(v1['evaluatedShare']), fr(v1['decisiveShare'])), (F(1, 2), F(3, 8)))
        self.assertEqual((v1['abstentions'], v1['stageDecisions']), (0, {}))

    def test_unused_rule_set_listed_and_tie_breakers_not_applicable_without_treaty(self):
        v2 = rule_coverage(coverage_config())['ruleSets'][1]
        self.assertEqual((v2['ruleSet'], v2['casesUsingRuleSet']), ({'id': 'SYN-AB', 'version': 'v2'}, 0))
        self.assertEqual(v2['neverExercisedRules'], ['day_count:AA', 'day_count:BB'])
        self.assertEqual(v2['notApplicableRules'], ['tie_breaker:' + s for s in TIE_BREAKERS])
        self.assertEqual(fr(v2['evaluatedShare']), 0)

    def test_coverage_counts_abstentions_and_stage_decisions(self):
        c = coverage_config()
        # K3 with no stays at all: AA 0 counted + 365 unaccounted >= 183 -> indeterminate -> abstains.
        c['cases'][2]['facts']['presence'] = []
        # K4: whole year in XX and three AA ties declared absent (0 present + 1 unknown < 2) -> not resident.
        absent = [{'id': 'f%d' % i, 'jurisdiction': 'AA', 'factor': f, 'present': False, 'sourceId': 'q',
                   'recordedDate': '2027-01-15'} for i, f in enumerate(('family', 'accommodation', 'work'))]
        c['cases'].append(case('K4', facts([stay('s1', 'XX', '2026-01-01', '2026-12-31')], cf=absent)))
        v1 = rule_coverage(c)['ruleSets'][0]
        self.assertEqual(v1['abstentions'], 1)
        self.assertEqual(v1['stageDecisions'], {'domestic_tests': 1, 'none_abstained': 1})
        self.assertEqual(v1['outcomeCounts'], {'insufficient_information': 1, 'not_resident_in_declared_jurisdictions': 1,
                                               'resident': 2})

    def test_threshold_family_hand_computed(self):
        cases = {k['caseId']: k for k in gen()['cases']}
        # 2026 has 365 days. n = 182: AA 01-01..07-01, BB 07-02..12-31 = 183 -> BB.
        self.assertEqual(cases['G:day_count_threshold:complete:m1']['classification']['countedDays'], {'AA': 182, 'BB': 183})
        self.assertEqual(outcome(cases['G:day_count_threshold:complete:m1']), ('resident', 'BB'))
        self.assertEqual(outcome(cases['G:day_count_threshold:complete:0']), ('resident', 'AA'))
        # Gap 1: AA 182 + 1 unaccounted = 183 could meet the threshold -> abstain (never guessed).
        g = cases['G:day_count_threshold:gap:m1']
        self.assertEqual((g['classification']['unaccountedDays'], outcome(g)), (1, ('insufficient_information', None)))
        # Gap at n = 183: AA met, BB 181 + 1 = 182 < 183 -> resident AA.
        self.assertEqual(outcome(cases['G:day_count_threshold:gap:0']), ('resident', 'AA'))

    def test_leap_day_pair_flips_at_threshold(self):
        cases = {k['caseId']: k for k in gen()['cases']}
        leap, plain = cases['G:leap_day:leap:0'], cases['G:leap_day:following_non_leap:0']
        # 2028: 01-01..07-01 = 31+29+31+30+31+30+1 = 183 (met) and BB 07-02..12-31 = 183 (met): dual, no
        # tie-breaker facts -> insufficient_information. 2029: same end date 07-01 = 182 -> BB only.
        self.assertEqual((leap['period']['start'], leap['targetCountedDays']), ('2028-01-01', 183))
        self.assertEqual(outcome(leap), ('insufficient_information', None))
        self.assertEqual(leap['classification']['missingFacts'], ['permanentHome'])
        self.assertEqual((plain['period']['start'], plain['targetCountedDays'], outcome(plain)),
                         ('2029-01-01', 182, ('resident', 'BB')))
        # A block ending on 29 February maps to 28 February in the non-leap year (n = 60 -> 59).
        rs = rule_set()
        rs['dayCountTests'][0]['thresholdDays'] = 60
        g = generate_boundary_cases({'ruleSets': [rs], 'generator': generator(thresholdOffsets=[-1, 0], families=['leap_day']),
                                     'requestedAssurance': 'none'})
        ks = {k['caseId']: k for k in g['cases']}
        self.assertEqual(ks['G:leap_day:leap:0']['facts']['presence'][0]['departure'], '2028-02-29')
        self.assertEqual(ks['G:leap_day:following_non_leap:0']['facts']['presence'][0]['departure'], '2029-02-28')
        self.assertEqual(ks['G:leap_day:following_non_leap:0']['targetCountedDays'], 59)
        self.assertEqual(g['skipped'], [{'family': 'leap_day', 'variant': None, 'thresholdOffset': -1,
                                         'reason': 'block_does_not_include_29_february'}])

    def test_year_boundary_counts_only_in_period_days(self):
        cases = {k['caseId']: k for k in gen()['cases']}
        e = cases['G:year_boundary:enters_from_prior_year:m1']
        # AA stay 2025-12-22..2026-07-01: 192 days in total, only 182 inside 2026 -> BB (183) is resident.
        self.assertEqual(e['facts']['presence'][0]['arrival'], '2025-12-22')
        self.assertEqual((e['targetCountedDays'], e['naiveWholeStayDays'], outcome(e)), (182, 192, ('resident', 'BB')))
        n = cases['G:year_boundary:continues_into_next_year:m1']
        self.assertEqual(n['facts']['presence'][-1]['departure'], '2027-01-10')
        self.assertEqual(outcome(n), ('resident', 'BB'))

    def test_generated_cases_reproduce_through_slice2_with_non_partial_day_rule(self):
        g = gen(partial=False)
        self.assertEqual((g['caseCount'], g['skipped'], g['generator']['partialDaysCount']), (18, [], False))
        k = {x['caseId']: x for x in g['cases']}['G:day_count_threshold:gap:0']
        # Travel days not counted: AA stay 2025-12-31..2026-07-03 counts 01-01..07-02 = 183 exactly; BB shares the
        # 07-03 travel day and stops at 12-30, leaving 12-31 unaccounted (gap 1).
        self.assertEqual([(s['arrival'], s['departure']) for s in k['facts']['presence']],
                         [('2025-12-31', '2026-07-03'), ('2026-07-03', '2026-12-30')])
        self.assertEqual(k['classification']['countedDays'], {'AA': 183, 'BB': 179})
        rs = rule_set(partial=False)
        for x in g['cases']:
            r = classify_with_domestic_tests({'asOfDate': x['asOfDate'], 'period': x['period'], 'ruleSets': [rs],
                                              'ruleSetRef': x['ruleSetRef'], 'facts': x['facts'],
                                              'requestedAssurance': 'none'})
            self.assertEqual((r['outcome'], r['residentJurisdiction']), outcome(x))

    def test_boundary_evaluation_agreement_and_abstention_hand_computed(self):
        r = evaluate_boundary_cases(eval_config())
        o = r['overall']
        # 18 generated; abstentions: threshold gap:m1 and leap:0 -> 2/18 = 1/9.
        self.assertEqual((o['generated'], o['abstentions'], fr(o['abstentionRate'])), (18, 2, F(1, 9)))
        # 5 scored (1 withheld, 12 unlabelled). Model agrees on 4 (the wrong enters:m1 label disagrees).
        self.assertEqual((o['scored'], o['withheld'], o['unlabelled']), (5, 1, 12))
        self.assertEqual((o['agreement'], fr(o['agreementRate'])), (4, F(4, 5)))
        self.assertEqual((fr(o['scoredAbstentionRate']), fr(o['labelledAbstentionRate'])), (F(2, 5), F(2, 5)))
        # Baseline (day counts only, never abstains): gap:m1 -> not resident, leap:0 -> dual; agrees on 2 of 5.
        self.assertEqual((o['baseline']['agreement'], fr(o['baseline']['abstentionRate'])), (2, 0))
        self.assertEqual(fr(o['modelMinusBaselineAgreementRate']), F(2, 5))
        fam = r['byFamily']
        self.assertEqual((fam['day_count_threshold']['abstentions'], fr(fam['day_count_threshold']['abstentionRate'])),
                         (1, F(1, 6)))
        self.assertEqual((fam['year_boundary']['abstentions'], fam['year_boundary']['agreement']), (0, 0))
        rows = {x['caseId']: x for x in r['cases']}
        self.assertEqual(rows['G:leap_day:leap:0']['baseline'], {'outcome': 'dual_resident', 'residentJurisdiction': None})

    def test_errors(self):
        checks = ((lambda c: c['generator'].update(leapYear=2027), 'NOT_LEAP_YEAR'),
                  (lambda c: c['generator'].update(jurisdiction='XX'), 'GENERATOR_JURISDICTION'),
                  (lambda c: c['generator'].update(thresholdOffsets=[0, 0]), 'DUPLICATE_OFFSET'),
                  (lambda c: c['generator'].update(thresholdOffsets=[6]), 'INVALID_INTEGER'),
                  (lambda c: c['generator'].update(families=['month_end']), 'INVALID_FAMILY'),
                  (lambda c: c['generator'].update(ruleSetRef={'id': 'SYN-AB', 'version': 'v9'}), 'UNKNOWN_RULE_SET'),
                  (lambda c: c['generator'].update(asOfDate='2019-12-31'), 'RULE_SET_NOT_EFFECTIVE'),
                  (lambda c: c['labels'].append(label('G:nope:x:0', 'resident', 'AA')), 'UNKNOWN_CASE_LABEL'),
                  (lambda c: c['labels'].append(label('G:leap_day:leap:0', 'dual_resident')), 'DUPLICATE_LABEL'),
                  (lambda c: c['labels'][0].update(residentJurisdiction=None), 'EXPECTED_JURISDICTION'),
                  (lambda c: c['labels'][0].update(outcome='maybe'), 'INVALID_OUTCOME'),
                  (lambda c: c.update(extra=1), 'INPUT_FIELDS'))
        for change, code in checks:
            c = eval_config()
            change(c)
            with self.assertRaises(NumericalError) as e:
                evaluate_boundary_cases(c)
            self.assertEqual(e.exception.code, code)
        c = coverage_config()
        c['cases'][1]['caseId'] = 'K1'
        with self.assertRaises(NumericalError) as e:
            rule_coverage(c)
        self.assertEqual(e.exception.code, 'DUPLICATE_CASE_ID')

    def test_proof_required_blocked(self):
        for fn, c in ((rule_coverage, coverage_config()), (evaluate_boundary_cases, eval_config()),
                      (generate_boundary_cases, {'ruleSets': [rule_set()], 'generator': generator()})):
            c['requestedAssurance'] = 'proof_required'
            r = fn(c)
            self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_inputs_not_mutated_and_order_independent(self):
        c, e = coverage_config(), eval_config()
        c0, e0 = copy.deepcopy(c), copy.deepcopy(e)
        rc, re_ = rule_coverage(c), evaluate_boundary_cases(e)
        self.assertEqual((c, e), (c0, e0))
        c['cases'].reverse()
        c['ruleSets'].reverse()
        e['labels'].reverse()
        e['generator']['thresholdOffsets'].reverse()
        drop = ('configurationSha256',)
        self.assertEqual({k: v for k, v in rule_coverage(c).items() if k not in drop},
                         {k: v for k, v in rc.items() if k not in drop})
        r2 = evaluate_boundary_cases(e)
        self.assertEqual({k: v for k, v in r2.items() if k not in drop}, {k: v for k, v in re_.items() if k not in drop})


if __name__ == '__main__':
    unittest.main()
