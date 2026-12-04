import copy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from unittest import mock

from gefi_quant.cash import NumericalError
from gefi_quant.waterfall import distribute_waterfall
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


def config(classes, start=0, end=400, step=100, bisections=64, rule='automatic_optimal'):
    return {'waterfall': {'currency': 'USD', 'minorDigits': 2, 'proceedsMinor': None,
                          'electionPolicy': 'class_best_response_preference_on_tie',
                          'roundingPolicy': 'largest_remainder_id_tie', 'classes': classes},
            'grid': {'startMinor': str(start), 'endMinor': str(end), 'stepMinor': str(step)},
            'breakpointSearch': {'maxBisections': bisections}, 'conversionRule': rule,
            'requestedAssurance': 'none'}


def frac(r):
    return F(int(r['numerator']), int(r['denominator']))


def brackets(result):
    return [(int(b['bracket']['loMinor']), int(b['bracket']['hiMinor'])) for b in result['breakpoints']]


def slopes(result):
    return [{s['classId']: frac(s['slope']) for s in seg['slopes']} for seg in result['segments']]


def jumps(breakpoint):
    return {j['classId']: frac(j['jumpMinor']) for j in breakpoint['payoutJumpMinor']}


ONE_X = [common(), pref('preferred')]


class WaterfallGridTests(unittest.TestCase):
    def test_grid_points_are_unchanged_slice1_calls(self):
        c = config(ONE_X)
        r = waterfall_grid(c)
        self.assertEqual((r['modelVersion'], r['baseModelVersion']), ('waterfall-grid-1.0.0', 'waterfall-1.0.0'))
        self.assertEqual((r['experimentStatus'], r['computationStatus']), ('not_run', 'computed_provisional'))
        self.assertEqual([p['proceedsMinor'] for p in r['points']], ['0', '100', '200', '300', '400'])
        for point in r['points']:
            direct = distribute_waterfall({**c['waterfall'], 'proceedsMinor': point['proceedsMinor']})
            self.assertEqual([(x['classId'], x['election'], x['payoutExactMinor'], x['payoutMinor']) for x in direct['classes']],
                             [(x['classId'], x['election'], x['payoutExactMinor'], x['payoutMinor']) for x in point['classes']])
            self.assertEqual(point['conservationResidualMinor'], '0')
            self.assertEqual(point['exactConservationResidualMinor']['numerator'], '0')

    def test_nonparticipating_1x_converts_above_preference_per_share(self):
        # Preference 100 on 100 of 200 shares: 1 minor/share. Below 100 the preference takes
        # everything; common takes P-100 up to P=200; converting pays P/2 > 100 only for P > 200
        # (the tie at 200 keeps the preference).
        r = waterfall_grid(config(ONE_X))
        self.assertEqual(brackets(r), [(99, 100), (200, 201)])
        first, second = r['breakpoints']
        self.assertEqual(first['types'], ['preference_exhausted'])
        self.assertEqual(second['types'], ['conversion_decision_change'])
        self.assertEqual([x['regime'] for x in first['regimeLeft']['classes']], ['residual_waiting', 'preference_receiving'])
        self.assertEqual([x['election'] for x in second['regimeRight']['classes']], ['common', 'converted_common'])
        self.assertEqual(slopes(r), [{'common': 0, 'preferred': 1}, {'common': 1, 'preferred': 0},
                                     {'common': F(1, 2), 'preferred': F(1, 2)}])
        self.assertEqual(jumps(second), {'common': F(1, 2), 'preferred': F(1, 2)})
        self.assertTrue(all(b['continuity'] == 'continuous_within_one_minor_unit' for b in r['breakpoints']))
        self.assertEqual(r['findings'], [])

    def test_non_integer_conversion_threshold(self):
        # 70 preferred shares of 170: convert when 70P/170 > 100, i.e. P > 1700/7 = 242.857...
        # At 243: preferred 243*7/17 = 1701/17 (from 100, jump 1/17); common 2430/17 (from 142, jump 16/17).
        r = waterfall_grid(config([common(), pref('preferred', shares=70)]))
        self.assertEqual(brackets(r), [(99, 100), (242, 243)])
        self.assertEqual(jumps(r['breakpoints'][1]), {'common': F(16, 17), 'preferred': F(1, 17)})
        self.assertEqual(slopes(r)[2], {'common': F(10, 17), 'preferred': F(7, 17)})

    def test_participating_capped_at_3x_then_converts(self):
        # Pref 100 + half of P-100 until total 300 (P=500); then common takes everything;
        # converting pays P/2 > 300 only for P > 600.
        r = waterfall_grid(config([common(), pref('preferred', 'participating', cap=3_000_000)], 0, 1000, 200))
        self.assertEqual(brackets(r), [(99, 100), (499, 500), (600, 601)])
        self.assertEqual([b['types'] for b in r['breakpoints']],
                         [['preference_exhausted'], ['cap_reached'], ['conversion_decision_change']])
        self.assertEqual(slopes(r), [{'common': 0, 'preferred': 1}, {'common': F(1, 2), 'preferred': F(1, 2)},
                                     {'common': 1, 'preferred': 0}, {'common': F(1, 2), 'preferred': F(1, 2)}])
        cap_side = r['breakpoints'][1]['regimeRight']['classes'][1]
        self.assertEqual(cap_side['regime'], 'cap_reached')

    def test_equal_ranking_classes_split_by_claim(self):
        # Equal seniority claims 100 and 300 share each unit 1:3 until both are paid at 400.
        classes = [common(), pref('a', right='never'), pref('b', invested=300, right='never')]
        r = waterfall_grid(config(classes, 0, 600, 200))
        self.assertEqual(brackets(r), [(399, 400)])
        self.assertEqual(slopes(r), [{'a': F(1, 4), 'b': F(3, 4), 'common': 0}, {'a': 0, 'b': 0, 'common': 1}])
        self.assertEqual(jumps(r['breakpoints'][0]), {'a': F(1, 4), 'b': F(3, 4), 'common': 0})

    def test_insufficient_proceeds_and_seniority(self):
        classes = [common(), pref('senior'), pref('junior', seniority=1)]
        r = waterfall_grid(config(classes, 0, 300, 50))
        self.assertEqual(brackets(r), [(99, 100), (199, 200)])
        at_150 = r['points'][3]['classes']
        self.assertEqual([(x['classId'], x['payoutMinor'], x['regime']) for x in at_150],
                         [('common', '0', 'residual_waiting'), ('junior', '50', 'preference_receiving'),
                          ('senior', '100', 'preference_paid')])
        # A grid entirely below the senior preference has no breakpoint and one segment.
        below = waterfall_grid(config(classes, 0, 80, 40))
        self.assertEqual(below['breakpoints'], [])
        self.assertEqual(slopes(below), [{'common': 0, 'junior': 0, 'senior': 1}])
        self.assertEqual(below['segments'][0]['slopeStatus'], 'computed_affine_verified')

    def test_bisection_limit_reports_wide_bracket_without_continuity_claim(self):
        # One grid interval [0, 400], three halvings: widths 400/8 = 50.
        r = waterfall_grid(config(ONE_X, 0, 400, 400, bisections=3))
        self.assertEqual(brackets(r), [(50, 100), (200, 250)])
        for b in r['breakpoints']:
            self.assertEqual((b['searchStatus'], b['bisections'], b['continuity']),
                             ('bisection_limit_reached', 3, 'not_assessed_bisection_limit'))
        self.assertEqual(slopes(r)[2], {'common': F(1, 2), 'preferred': F(1, 2)})

    def test_slopes_conserve_proceeds(self):
        classes = [common(50), pref('a', shares=30, invested=200), pref('b', 'participating', shares=20, cap=2_500_000, seniority=1)]
        r = waterfall_grid(config(classes, 0, 3000, 250))
        self.assertGreaterEqual(len(r['breakpoints']), 3)
        for segment in r['segments']:
            if segment['slopes'] is not None:
                self.assertEqual(segment['slopeStatus'], 'computed_affine_verified')
                self.assertEqual(sum(frac(s['slope']) for s in segment['slopes']), 1)
                self.assertTrue(all(0 <= frac(s['slope']) <= 1 for s in segment['slopes']))
        for b in r['breakpoints']:
            self.assertEqual(sum(jumps(b).values()), 1)

    def test_jump_at_conversion_is_reported_not_smoothed(self):
        # Synthetic stand-in for slice 1: above 200 the conversion also moves 10 from common
        # to preferred, a 10.5 / -9.5 jump across [200, 201]. Elective rules report it; optimal
        # conversion rules imply continuity, so the same jump is a finding.
        def jumpy(cfg):
            result = distribute_waterfall(cfg)
            if int(cfg['proceedsMinor']) > 200:
                for row in result['classes']:
                    shift = 10 if row['classId'] == 'preferred' else -10
                    row['payoutExactMinor'] = {'numerator': str(frac(row['payoutExactMinor']).numerator + shift * frac(row['payoutExactMinor']).denominator),
                                               'denominator': row['payoutExactMinor']['denominator']}
            return result
        with mock.patch('gefi_quant.waterfall_grid.distribute_waterfall', jumpy):
            elective = waterfall_grid(config(ONE_X, rule='elective'))
            optimal = waterfall_grid(config(ONE_X))
        b = elective['breakpoints'][1]
        self.assertEqual(jumps(b), {'common': F(-19, 2), 'preferred': F(21, 2)})
        self.assertEqual(b['continuity'], 'jump_at_elective_conversion')
        self.assertEqual(elective['findings'], [])
        self.assertEqual(optimal['breakpoints'][1]['continuity'], 'unexpected_discontinuity')
        self.assertEqual(optimal['findings'], [{'kind': 'unexpected_discontinuity',
                                                'bracket': {'loMinor': '200', 'hiMinor': '201'}}])

    def test_failed_points_are_retained(self):
        def failing(cfg):
            if 150 <= int(cfg['proceedsMinor']) <= 250:
                raise NumericalError('NO_UNIQUE_STABLE_ELECTION_PAYOUT', 'classes')
            return distribute_waterfall(cfg)
        with mock.patch('gefi_quant.waterfall_grid.distribute_waterfall', failing):
            r = waterfall_grid(config(ONE_X))
        self.assertEqual(r['computationStatus'], 'partial_points_failed')
        self.assertEqual(r['points'][2], {'proceedsMinor': '200', 'status': 'failed',
                                          'code': 'NO_UNIQUE_STABLE_ELECTION_PAYOUT', 'field': 'classes'})
        self.assertEqual(brackets(r), [(99, 100), (149, 150), (250, 251)])
        self.assertEqual([b['continuity'] for b in r['breakpoints'][1:]], ['not_assessed_point_failed'] * 2)
        self.assertEqual([s['slopeStatus'] for s in r['segments']],
                         ['computed_affine_verified', 'computed_affine_verified', 'unavailable_point_failed',
                          'computed_affine_verified'])
        self.assertIn({'kind': 'point_failed', 'proceedsMinor': '200', 'code': 'NO_UNIQUE_STABLE_ELECTION_PAYOUT'},
                      r['findings'])

    def test_invalid_inputs_raise_specific_codes(self):
        cases = [
            (lambda c: c['grid'].update(stepMinor='1', endMinor='500'), 'GRID_POINT_LIMIT'),
            (lambda c: c['grid'].update(stepMinor='150'), 'GRID_STEP_ALIGNMENT'),
            (lambda c: c['grid'].update(endMinor='0'), 'GRID_RANGE'),
            (lambda c: c['grid'].update(startMinor='-100'), 'NEGATIVE_DOMAIN'),
            (lambda c: c['breakpointSearch'].update(maxBisections=65), 'INVALID_INTEGER'),
            (lambda c: c['waterfall'].update(proceedsMinor='100'), 'GRID_TEMPLATE_PROCEEDS'),
            (lambda c: c.update(conversionRule='smoothed'), 'CONVERSION_RULE_POLICY'),
            (lambda c: c['waterfall']['classes'][1].update(participationCapMultiplePpm=2_000_000), 'UNRESOLVED_PREFERENCE_CLAUSE'),
            (lambda c: c.pop('conversionRule'), 'INPUT_FIELDS'),
        ]
        for mutate, code in cases:
            c = config(copy.deepcopy(ONE_X))
            mutate(c)
            with self.assertRaises(NumericalError) as error:
                waterfall_grid(c)
            self.assertEqual(error.exception.code, code)

    def test_input_not_mutated_and_deterministic(self):
        c = config([common(), pref('preferred', 'participating', cap=3_000_000)], 0, 1000, 200)
        before = copy.deepcopy(c)
        first = waterfall_grid(c)
        self.assertEqual(c, before)
        self.assertEqual(waterfall_grid(c), first)

    def test_proof_required_blocks(self):
        c = config(ONE_X)
        c['requestedAssurance'] = 'proof_required'
        r = waterfall_grid(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_reference_study_specs(self):
        for name, count in [('waterfall-s04-2026-12-04', 8), ('waterfall-grid-2026-12-04', 8)]:
            spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == '__main__':
    unittest.main()
