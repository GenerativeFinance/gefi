"""#1244: one acceptance matrix for the three GF-M01 nowcast entry points over the same release tape.

Rows are the four inputs of #1244 plus the publication-month boundary; columns are the direct ``nowcast``,
the release-calendar wrapper and the factor bridge, each at its pinned 1.0.0 bytes. ``CURRENT`` records what
each entry point decides today and ``SHARED_RULE`` is #1244's acceptance target (one decision, one error code
per row). ``CURRENT`` is a record, not acceptance: the cells that differ from the target are listed explicitly,
so a new version that closes a gap must update both, deliberately. Producing those new versions waits on the
owner's release-convention and versioning decisions; no producer, declaration or retained evidence changes here.
The factor bridge estimate is a different estimator and is compared by accept/reject only.
"""
import importlib.util
from pathlib import Path
import sys
import unittest

ENGINE = Path(__file__).resolve().parents[2] / 'services/quant-engine'
sys.path.insert(0, str(ENGINE))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.macro_factor_bridge import factor_nowcast  # noqa: E402
from gefi_quant.macro_nowcast import nowcast  # noqa: E402
from gefi_quant.macro_release_calendar import VERSION, nowcast_release_calendar  # noqa: E402

spec = importlib.util.spec_from_file_location('_gfm01_matrix_fixture', ENGINE / 'tests/test_macro_nowcast_boundaries.py')
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)

SETTINGS = {'maxImputationIterations': 100, 'tolerance': '0.00000001', 'varianceFloor': '0.00000001',
            'maxPersistence': '0.98', 'minimumObservedPerIndicator': 6}
GEO, EARLY = 'GEOGRAPHY_MISMATCH', 'REFERENCE_AFTER_PUBLICATION_MONTH'


def release(c, period, vintage=1):
    return next(r for r in c['releases'] if r['period'] == period and r['vintage'] == vintage)


def feb_30(c):
    release(c, '2024-02')['value'] = '30'


def feb_30_ea(c):
    feb_30(c)
    release(c, '2024-02')['geography'] = 'EA'


def march_published(stamp):
    def mutate(c):
        release(c, '2024-03')['publishedAt'] = stamp
    return mutate


# name -> (mutation, origin)
INPUTS = {
    'original': (lambda c: None, '2024-02-15T00:00:00Z'),
    'february_30_us': (feb_30, '2024-02-15T00:00:00Z'),
    'february_30_labelled_ea': (feb_30_ea, '2024-02-15T00:00:00Z'),
    'march_published_2024_02_14': (march_published('2024-02-14T00:00:00Z'), '2024-02-15T00:00:00Z'),
    'march_published_first_second_of_march': (march_published('2024-03-01T00:00:00Z'), '2024-03-31T23:59:59Z'),
    'march_published_one_second_earlier': (march_published('2024-02-29T23:59:59Z'), '2024-03-31T23:59:59Z'),
}
ENTRY_POINTS = ('direct', 'calendar', 'factor')

# Accepted cells give the direct/calendar estimate (the factor bridge: 'accepted'); refused cells give (code, field).
CURRENT = {
    'original': ('12.550000000000', '12.550000000000', 'accepted'),
    'february_30_us': ('37.750000000000', '37.750000000000', 'accepted'),
    'february_30_labelled_ea': ('37.750000000000', (GEO, 'nowcast.releases.18.geography'), (GEO, 'releases.geography')),
    'march_published_2024_02_14': ('15.000000000000', '15.000000000000', (EARLY, 'releases.period')),
    'march_published_first_second_of_march': ('18.900000000000', '18.900000000000', 'accepted'),
    'march_published_one_second_earlier': ('18.900000000000', '18.900000000000', (EARLY, 'releases.period')),
}
# #1244 acceptance target: every entry point gives the same decision and, when refusing, the same code.
SHARED_RULE = {
    'original': 'accept', 'february_30_us': 'accept', 'february_30_labelled_ea': GEO,
    'march_published_2024_02_14': EARLY, 'march_published_first_second_of_march': 'accept',
    'march_published_one_second_earlier': EARLY,
}


def decide(entry, mutate, origin):
    c = fixture.request(origin=origin, **({'settings': dict(SETTINGS)} if entry == 'factor' else {}))
    mutate(c)
    try:
        if entry == 'direct':
            return nowcast(c)['estimate']
        if entry == 'calendar':
            return nowcast_release_calendar({'calendarVersion': VERSION, 'nowcast': c})['forecast']['estimate']
        return 'accepted' if factor_nowcast(c)['computationStatus'] == 'completed' else 'not_completed'
    except NumericalError as error:
        return (error.code, str(error).split(': ', 1)[1])


def outcome(cell):
    return cell[0] if isinstance(cell, tuple) else 'accept'


class Gfm01EntryPointMatrix(unittest.TestCase):
    def test_current_decisions_of_the_three_1_0_0_entry_points(self):
        observed = {name: tuple(decide(entry, *INPUTS[name]) for entry in ENTRY_POINTS) for name in INPUTS}
        self.assertEqual(observed, CURRENT)

    def test_known_gaps_against_the_shared_rule(self):
        # Cells where today's decision differs from #1244's target. A new version that closes one updates this list.
        gaps = sorted((name, entry) for name in INPUTS for entry, cell in zip(ENTRY_POINTS, CURRENT[name])
                      if outcome(cell) != SHARED_RULE[name])
        self.assertEqual(gaps, [
            ('february_30_labelled_ea', 'direct'),
            ('march_published_2024_02_14', 'calendar'), ('march_published_2024_02_14', 'direct'),
            ('march_published_one_second_earlier', 'calendar'), ('march_published_one_second_earlier', 'direct'),
        ])
        # The two entry points that refuse a foreign row name different fields for the same release.
        fields = {cell[1] for cell in CURRENT['february_30_labelled_ea'] if isinstance(cell, tuple)}
        self.assertEqual(fields, {'nowcast.releases.18.geography', 'releases.geography'})

    def test_direct_and_calendar_estimates_agree_whenever_both_accept(self):
        for name, (direct, calendar, _) in CURRENT.items():
            if not isinstance(direct, tuple) and not isinstance(calendar, tuple):
                self.assertEqual(direct, calendar, name)


if __name__ == '__main__':
    unittest.main()
