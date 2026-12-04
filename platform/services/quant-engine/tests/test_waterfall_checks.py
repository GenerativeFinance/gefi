import copy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from unittest import mock

from gefi_quant.cash import NumericalError
from gefi_quant.waterfall import distribute_waterfall
from gefi_quant.waterfall_checks import check_waterfall
from gefi_quant.waterfall_grid import waterfall_grid
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')


def common(shares=100):
    return {'id': 'common', 'kind': 'common', 'seniority': 100, 'asConvertedShares': str(shares),
            'investedMinor': '0', 'preferenceMultiplePpm': 0, 'participationCapMultiplePpm': None,
            'conversionRight': 'already_common'}


def pref(key, kind='non_participating', shares=100, invested=100, cap=None, seniority=0, right='elect_common'):
    return {'id': key, 'kind': kind, 'seniority': seniority, 'asConvertedShares': str(shares),
            'investedMinor': str(invested), 'preferenceMultiplePpm': 1_000_000,
            'participationCapMultiplePpm': cap, 'conversionRight': right}


def at(key, numerator, kind, denominator=1):
    return {'id': key, 'proceedsMinor': {'numerator': str(numerator), 'denominator': str(denominator)}, 'type': kind}


def config(classes, declared, start=0, end=400, step=100, tolerance='1', bisections=64):
    return {'waterfall': {'currency': 'USD', 'minorDigits': 2, 'proceedsMinor': None,
                          'electionPolicy': 'class_best_response_preference_on_tie',
                          'roundingPolicy': 'largest_remainder_id_tie', 'classes': classes},
            'grid': {'startMinor': str(start), 'endMinor': str(end), 'stepMinor': str(step)},
            'breakpointSearch': {'maxBisections': bisections}, 'conversionRule': 'automatic_optimal',
            'declaredBreakpoints': declared, 'breakpointToleranceMinor': tolerance, 'requestedAssurance': 'none'}


def frac(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def errors(result):
    return [(e['id'], e['status'], frac(e['distanceMinor']), frac(e['errorBoundMinor'])) for e in result['breakpointErrors']]


def recovery(result, proceeds):
    point = next(p for p in result['recoveries'] if p['proceedsMinor'] == str(proceeds))
    return {r['classId']: (r['election'], frac(r['recoveryExactMinor']), r['recoveryMinor'], frac(r['recoveryMultiple']))
            for r in point['classes']}


ONE_X = [common(), pref('preferred')]
ONE_X_DECLARED = [at('exhaust', 100, 'preference_exhausted'), at('convert', 200, 'conversion_decision_change')]


class WaterfallChecksTests(unittest.TestCase):
    def test_declared_integer_breakpoints_are_bracketed(self):
        # Pref 100 on 100/200 shares: exhausted at 100 (bracket [99, 100]); converts for P > 200
        # (tie keeps preference, bracket [200, 201]). Both contain the declared value; the
        # farthest bracket end is 1 minor unit away, within tolerance 1.
        r = check_waterfall(config(ONE_X, ONE_X_DECLARED))
        self.assertEqual((r['modelVersion'], r['gridModelVersion'], r['baseModelVersion']),
                         ('waterfall-checks-1.0.0', 'waterfall-grid-1.0.0', 'waterfall-1.0.0'))
        self.assertEqual((r['experimentStatus'], r['computationStatus'], r['checkOutcome']),
                         ('not_run', 'computed_provisional', 'all_declared_checks_satisfied'))
        self.assertEqual(errors(r), [('exhaust', 'within_tolerance', 0, 1), ('convert', 'within_tolerance', 0, 1)])
        self.assertEqual([e['bracket'] for e in r['breakpointErrors']],
                         [{'loMinor': '99', 'hiMinor': '100'}, {'loMinor': '200', 'hiMinor': '201'}])
        self.assertEqual(r['unexpectedBreakpoints'], [])
        self.assertEqual(r['continuityCounts'], {'continuous_within_one_minor_unit': 2})

    def test_class_recoveries_and_conversion_decisions(self):
        # P=100: preference 100 on invested 100 -> multiple 1, common 0 (no capital -> no multiple).
        # P=400: converted, 200 each -> preferred multiple 2.
        r = check_waterfall(config(ONE_X, ONE_X_DECLARED))
        self.assertEqual(recovery(r, 100), {'common': ('common', 0, '0', None),
                                            'preferred': ('preference', 100, '100', 1)})
        self.assertEqual(recovery(r, 400), {'common': ('common', 200, '200', None),
                                            'preferred': ('converted_common', 200, '200', 2)})
        statuses = {c['classId']: c['recoveryMultipleStatus'] for c in r['recoveries'][0]['classes']}
        self.assertEqual(statuses, {'common': 'not_applicable_no_invested_capital', 'preferred': 'computed'})

    def test_non_integer_declared_breakpoint(self):
        # 70 of 170 shares converts when 70P/170 > 100, P* = 1700/7 = 242 6/7: bracket [242, 243],
        # error bound max(6/7, 1/7) = 6/7. At P=300 converted: 300*70/170 = 2100/17 = 123.53
        # (multiple 21/17); common 3000/17 = 176.47; largest remainder gives 124 / 176.
        r = check_waterfall(config([common(), pref('preferred', shares=70)],
                                   [at('exhaust', 100, 'preference_exhausted'),
                                    at('convert', 1700, 'conversion_decision_change', 7)]))
        self.assertEqual(errors(r)[1], ('convert', 'within_tolerance', 0, F(6, 7)))
        self.assertEqual(recovery(r, 300), {'common': ('common', F(3000, 17), '176', None),
                                            'preferred': ('converted_common', F(2100, 17), '124', F(21, 17))})
        self.assertEqual(r['checkOutcome'], 'all_declared_checks_satisfied')

    def test_misdeclared_breakpoint_is_an_error_not_a_match(self):
        # A wrong hand value 250 for the 1700/7 switch: nearest conversion bracket [242, 243] is
        # 250 - 243 = 7 away, farthest end 250 - 242 = 8 > tolerance 1.
        r = check_waterfall(config([common(), pref('preferred', shares=70)],
                                   [at('exhaust', 100, 'preference_exhausted'),
                                    at('convert', 250, 'conversion_decision_change')]))
        self.assertEqual(errors(r)[1], ('convert', 'outside_tolerance', 7, 8))
        self.assertEqual(r['checkOutcome'], 'checks_violated')
        self.assertEqual(r['summary']['breakpointStatusCounts'], {'outside_tolerance': 1, 'within_tolerance': 1})

    def test_missing_and_wrongly_typed_declarations(self):
        # Declaring only a cap that does not exist: it is not located, and both real
        # breakpoints are listed as unexpected rather than silently ignored.
        r = check_waterfall(config(ONE_X, [at('cap', 300, 'cap_reached')]))
        self.assertEqual(errors(r), [('cap', 'not_located', None, None)])
        self.assertEqual([(u['bracket']['loMinor'], u['types']) for u in r['unexpectedBreakpoints']],
                         [('99', ['preference_exhausted']), ('200', ['conversion_decision_change'])])
        self.assertEqual(r['checkOutcome'], 'checks_violated')

    def test_outside_grid_and_bisection_limit_are_incomplete(self):
        r = check_waterfall(config(ONE_X, ONE_X_DECLARED + [at('beyond', 500, 'slope_change')]))
        self.assertEqual(errors(r)[2], ('beyond', 'unavailable_outside_grid', None, None))
        self.assertEqual(r['checkOutcome'], 'checks_incomplete')
        # Three halvings of [0, 400] leave [50, 100] and [200, 250]: both contain the declared
        # value but the farthest end is 50 away, so the location is unresolved, not wrong.
        coarse = check_waterfall(config(ONE_X, ONE_X_DECLARED, 0, 400, 400, bisections=3))
        self.assertEqual(errors(coarse), [('exhaust', 'not_resolved_bisection_limit', 0, 50),
                                          ('convert', 'not_resolved_bisection_limit', 0, 50)])
        self.assertEqual(coarse['continuityCounts'], {'not_assessed_bisection_limit': 2})
        self.assertEqual(coarse['checkOutcome'], 'checks_incomplete')

    def test_participating_cap_is_permitted_at_equality(self):
        # 1x participating capped at 3x: 100 + (P-100)/2 reaches 300 at P=500, converts for P>600.
        # At P=600 the payout equals the cap (permitted); at P=800 converted P/2 = 400, multiple 4.
        r = check_waterfall(config([common(), pref('preferred', 'participating', cap=3_000_000)],
                                   [at('exhaust', 100, 'preference_exhausted'), at('cap', 500, 'cap_reached'),
                                    at('convert', 600, 'conversion_decision_change')], 0, 1000, 200))
        self.assertEqual([e[1] for e in errors(r)], ['within_tolerance'] * 3)
        self.assertEqual(recovery(r, 600)['preferred'], ('preference', 300, '300', 3))
        self.assertEqual(recovery(r, 800)['preferred'], ('converted_common', 400, '400', 4))
        self.assertTrue(all(i['status'] == 'all_satisfied' for i in r['invariantChecks']))
        self.assertEqual(r['checkOutcome'], 'all_declared_checks_satisfied')

    def test_equal_ranking_tie_is_order_independent(self):
        # Equal-rank claims of 100 each at P=101: 101/2 each; the half-unit tie goes to the
        # lexicographically first id 'a' (51 / 50) whichever order the classes are listed in.
        classes = [common(), pref('b', right='never'), pref('a', right='never')]
        r = check_waterfall(config(classes, [at('exhaust', 200, 'preference_exhausted')], 0, 202, 101))
        self.assertEqual(recovery(r, 101), {'a': ('preference', F(101, 2), '51', F(101, 200)),
                                            'b': ('preference', F(101, 2), '50', F(101, 200)),
                                            'common': ('common', 0, '0', None)})
        self.assertEqual(r['invariantChecks'][1], {'proceedsMinor': '101', 'status': 'all_satisfied', 'violations': []})
        reversed_direct = distribute_waterfall({**config(classes[::-1], [])['waterfall'], 'proceedsMinor': '101'})
        self.assertEqual({x['classId']: x['payoutMinor'] for x in reversed_direct['classes']},
                         {'a': '51', 'b': '50', 'common': '0'})
        self.assertEqual(errors(r), [('exhaust', 'within_tolerance', 0, 1)])

    def test_invariants_hold_on_mixed_stack(self):
        # Property check without hand breakpoints: exact and rounded conservation, nonnegative
        # payouts, caps/claims, order independence and slopes in [0, 1] summing to 1.
        classes = [common(50), pref('a', shares=30, invested=200),
                   pref('b', 'participating', shares=20, cap=2_500_000, seniority=1)]
        r = check_waterfall(config(classes, [], 0, 3000, 250))
        self.assertEqual(r['summary']['pointsChecked'], 13)
        self.assertEqual(r['summary']['pointsWithViolations'], 0)
        self.assertEqual(r['summary']['segmentsMarginalViolated'], 0)
        self.assertEqual(len(r['unexpectedBreakpoints']), r['summary']['locatedBreakpoints'])
        self.assertEqual(r['checkOutcome'], 'checks_violated')

    def test_injected_violations_are_listed_not_repaired(self):
        # Stand-in grid result: at P=100 move 10 exact units from common to preferred (rounded
        # payouts unchanged) and double one segment slope. Expected: common negative and 10 away
        # from its rounded value; preferred 110 > claim 100 and 10 away; the reversed-order
        # recomputation (100 / 0) differs; the altered segment sums to 3/2.
        real = waterfall_grid

        def altered(cfg):
            result = copy.deepcopy(real(cfg))
            for row in result['points'][1]['classes']:
                row['payoutExactMinor'] = {'numerator': '-10' if row['classId'] == 'common' else '110', 'denominator': '1'}
            result['segments'][2]['slopes'][0]['slope'] = {'numerator': '1', 'denominator': '1'}
            return result
        with mock.patch('gefi_quant.waterfall_checks.waterfall_grid', altered):
            r = check_waterfall(config(ONE_X, ONE_X_DECLARED))
        self.assertEqual(r['invariantChecks'][1]['violations'], [
            {'check': 'nonnegative', 'classId': 'common'},
            {'check': 'rounding_within_one_minor_unit', 'classId': 'common'},
            {'check': 'rounding_within_one_minor_unit', 'classId': 'preferred'},
            {'check': 'permitted_cap_or_claim', 'classId': 'preferred'},
            {'check': 'order_independent_tie_handling', 'classId': None}])
        self.assertEqual([m['status'] for m in r['marginalConservation']], ['satisfied', 'satisfied', 'violated'])
        self.assertEqual((r['summary']['pointsWithViolations'], r['checkOutcome']), (1, 'checks_violated'))

    def test_failed_points_make_declarations_unavailable(self):
        def failing(cfg):
            if 150 <= int(cfg['proceedsMinor']) <= 250:
                raise NumericalError('NO_UNIQUE_STABLE_ELECTION_PAYOUT', 'classes')
            return distribute_waterfall(cfg)
        with mock.patch('gefi_quant.waterfall_grid.distribute_waterfall', failing):
            r = check_waterfall(config(ONE_X, ONE_X_DECLARED))
        self.assertEqual(r['computationStatus'], 'partial_points_failed')
        self.assertEqual(errors(r), [('exhaust', 'within_tolerance', 0, 1), ('convert', 'unavailable_point_failed', None, None)])
        self.assertEqual(r['recoveries'][2], {'proceedsMinor': '200', 'status': 'unavailable_point_failed', 'classes': None})
        self.assertEqual(r['invariantChecks'][2]['status'], 'unavailable_point_failed')
        self.assertEqual(r['unexpectedBreakpoints'], [])
        self.assertEqual(r['checkOutcome'], 'checks_incomplete')

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [
            (lambda c: c['declaredBreakpoints'][0]['proceedsMinor'].update(denominator='0'), 'INVALID_RATIO'),
            (lambda c: c['declaredBreakpoints'][0]['proceedsMinor'].update(numerator='-5'), 'NEGATIVE_DOMAIN'),
            (lambda c: c['declaredBreakpoints'][0].update(type='kink'), 'BREAKPOINT_TYPE'),
            (lambda c: c['declaredBreakpoints'][1].update(id='exhaust'), 'DUPLICATE_BREAKPOINT'),
            (lambda c: c.update(declaredBreakpoints={}), 'DECLARED_BREAKPOINT_LIMIT'),
            (lambda c: c.update(breakpointToleranceMinor='1.5'), 'INVALID_AMOUNT'),
            (lambda c: c.update(breakpointToleranceMinor='-1'), 'NEGATIVE_DOMAIN'),
            (lambda c: c.pop('breakpointToleranceMinor'), 'INPUT_FIELDS'),
            (lambda c: c.update(requestedAssurance='maybe'), 'ASSURANCE_POLICY'),
            (lambda c: c['waterfall'].update(proceedsMinor='100'), 'GRID_TEMPLATE_PROCEEDS'),
        ]
        for mutate, code in cases:
            c = config(copy.deepcopy(ONE_X), copy.deepcopy(ONE_X_DECLARED))
            mutate(c)
            with self.assertRaises(NumericalError) as error:
                check_waterfall(c)
            self.assertEqual(error.exception.code, code)

    def test_input_not_mutated_deterministic_and_proof_blocks(self):
        c = config([common(), pref('preferred', 'participating', cap=3_000_000)], ONE_X_DECLARED, 0, 1000, 200)
        before = copy.deepcopy(c)
        first = check_waterfall(c)
        self.assertEqual(c, before)
        self.assertEqual(check_waterfall(c), first)
        c['requestedAssurance'] = 'proof_required'
        blocked = check_waterfall(c)
        self.assertEqual((blocked['computationStatus'], blocked['code'], blocked['experimentStatus']),
                         ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run'))

    def test_reference_study_spec(self):
        spec = json.loads((STUDIES / 'waterfall-checks-2026-12-04-inputs.json').read_text())
        self.assertEqual((spec['profile'], spec['module'], spec['entry']),
                         ('waterfall-checks-2026-12-04', 'waterfall_checks', 'check_waterfall'))
        self.assertEqual(len(execute(spec)), 8)


if __name__ == '__main__':
    unittest.main()
