"""GF-M01 factor bridge calendar boundaries: the previous origin, the publication month and the benchmark quarter.

Only the factor bridge's own declared input rules are asserted. Whether the direct and release-calendar
nowcasts should share them is an open policy question, so their current acceptance of a monthly value
published before its reference month is deliberately not pinned here.
"""
import importlib.util
from pathlib import Path
import sys
import unittest

ENGINE = Path(__file__).resolve().parents[2] / 'services/quant-engine'
sys.path.insert(0, str(ENGINE))
from gefi_quant.macro_factor_bridge import factor_nowcast  # noqa: E402
# Reuse the hand-worked direct-nowcast fixture (stdlib-only module) without collecting its tests here.
spec = importlib.util.spec_from_file_location('_gfm01_boundary_fixture', ENGINE / 'tests/test_macro_nowcast_boundaries.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
request, code = fixture.request, fixture.code


class FactorBridgeCalendarBoundaryTests(unittest.TestCase):
    # Settings mirror request() in test_gfm01_factor_bridge_numerics.py.
    SETTINGS = {'maxImputationIterations': 100, 'tolerance': '0.00000001', 'varianceFloor': '0.00000001',
                'maxPersistence': '0.98', 'minimumObservedPerIndicator': 6}

    def factor(self, **changes):
        return factor_nowcast(request(settings=dict(self.SETTINGS), **changes))

    def test_previous_origin_may_be_any_earlier_second_of_the_target_quarter(self):
        # Both origins must fall in 2024Q1: (month-1)//3+1 puts March in Q1, so 23:59:59 on 31 March still counts.
        for origin, previous in [('2024-03-31T23:59:59Z', '2024-03-31T23:59:58Z'),
                                 ('2024-03-01T00:00:00Z', '2024-01-01T00:00:00Z')]:
            with self.subTest(origin=origin, previous=previous):
                self.assertEqual(self.factor(origin=origin, previousOrigin=previous)['origin'], origin)
        # The previous origin must be strictly earlier and in the same quarter.
        for previous in ('2024-03-31T23:59:59Z', '2023-12-31T23:59:59Z'):
            with self.subTest(previous=previous):
                self.assertEqual(code(self.factor, origin='2024-03-31T23:59:59Z', previousOrigin=previous), 'ORIGIN_ORDER')

    def test_last_release_benchmark_excludes_the_target_quarter_once_released(self):
        # 2024Q1 published 20 March is visible at a 31 March origin; the benchmark stays the latest
        # earlier quarter (2023Q4 vintage 2 = 11, published 1 March), never the target's own outcome.
        c = request(settings=dict(self.SETTINGS), origin='2024-03-31T23:59:59Z')
        c['releases'].append(fixture.rel('gdp', '2024Q1', 50, '2024-03-20T00:00:00Z'))
        r = factor_nowcast(c)
        self.assertEqual((r['computationStatus'], r['benchmark']['value']), ('completed', '11.000000000000'))

    def test_monthly_observation_cannot_be_published_before_its_reference_month(self):
        c = request(settings=dict(self.SETTINGS))
        march = next(r for r in c['releases'] if r['period'] == '2024-03')
        march['publishedAt'] = '2024-03-01T00:00:00Z'
        self.assertEqual(factor_nowcast(c)['computationStatus'], 'completed')
        march['publishedAt'] = '2024-02-29T23:59:59Z'
        self.assertEqual(code(factor_nowcast, c), 'REFERENCE_AFTER_PUBLICATION_MONTH')


if __name__ == '__main__':
    unittest.main()
