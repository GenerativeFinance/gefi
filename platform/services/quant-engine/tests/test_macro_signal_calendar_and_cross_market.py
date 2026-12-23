"""GF-M55 (#167): release-calendar vintage timing and cross-market consistency of macro-signal-1.0.0.

Read-only checks of the pinned producer (its bytes are pinned by declarations/macro-signal-1.0.0.json and are not
edited). They cover what the existing kernel, replay and declaration tests leave implicit:

- Release calendar: a release published on the signal date is visible and one published the next day is not; the
  staleness limit is inclusive; and, for every event of seeded calendars, rewriting every release value and consensus
  value that becomes available only after that event's signal date leaves that event's row byte-identical
  ("CI rejects revised values unavailable at signal time").
- Cross-market consistency: one set of theme scores drives every market. Positions do not depend on the order in which
  currencies, rates and index assets are listed; an asset's position depends only on its own exposures while the gross
  cap is slack; mirrored exposures give exactly opposite positions; a binding gross cap scales every market by one
  common factor; re-expressing a series in other units (values, consensus and scale together) changes nothing.

The calendars are synthetic. Nothing here changes the retained failed replay attempt, its rank-tie diagnosis or the
owner decisions in CARRY-ACCRUAL-AND-MACRO-TIE-DECISION-PACKET.md, and a pass is not evidence of predictive value.
"""
import copy
from datetime import date, timedelta
import hashlib
from pathlib import Path
import random
import unittest

from gefi_quant import macro_signal as macro_module
from gefi_quant.macro_signal import macro_signal
from test_macro_signal import config

PINNED_PRODUCER_SHA256 = 'f4adf1c63eceac99c4d5df0791f0d01d0dee26ab672cd51fec38b8e9fdb35fcb'
THEMES = ('growth', 'inflation', 'policy')


def iso(d):
    return d.isoformat()


def calendar(seed):
    """A seeded monthly release calendar with first prints, later revisions, pre-release consensus and three
    asset classes (currencies, rates, equity indices). Revisions of a period land up to 70 days after its first print."""
    rng = random.Random(seed)
    series = [{'id': 's%d' % i, 'theme': THEMES[i % 3], 'sign': rng.choice([1, -1]), 'scale': str(rng.choice([1, 2, 5]))}
              for i in range(rng.randint(3, 6))]
    releases, consensus = [], []
    start = date(2027, 1, 1)
    for k, s in enumerate(series):
        for m in range(6):
            period = '2027-%02d' % (m + 1)
            first = start + timedelta(days=31 * m + 10 + 3 * k + rng.randint(0, 5))
            releases.append({'series': s['id'], 'period': period, 'value': str(rng.randint(-40, 40)), 'publishedOn': iso(first)})
            for r in range(rng.randint(0, 2)):
                releases.append({'series': s['id'], 'period': period, 'value': str(rng.randint(-40, 40)),
                                 'publishedOn': iso(first + timedelta(days=rng.randint(1, 70) + r * 71))})
            consensus.append({'series': s['id'], 'period': period, 'value': str(rng.randint(-10, 10)),
                              'snapshotOn': iso(first - timedelta(days=rng.randint(1, 6)))})
    assets = []
    for kind in ('ccy', 'rate', 'index'):
        for j in range(rng.randint(1, 2)):
            assets.append({'id': '%s%d' % (kind, j),
                           'exposures': {t: str(rng.randint(-20, 20) / 10) for t in THEMES if rng.random() < 0.8}})
    events = []
    for m in range(1, 8):
        signal = start + timedelta(days=31 * m + rng.randint(-8, 8))
        events.append({'id': 'e%d' % m, 'signalOn': iso(signal), 'tradeOn': iso(signal + timedelta(days=2)),
                       'forwardReturns': {a['id']: str(rng.randint(-60, 60) / 1000) for a in assets}})
    return {'series': series, 'releases': releases, 'consensus': consensus, 'assets': assets, 'events': events,
            'policy': {'tradeLagDays': 2, 'maxStalenessDays': 45, 'positionScale': '0.05',
                       'maxGrossPosition': rng.choice(['0.2', '1', '50']), 'costPerUnitTurnover': '0.0005'},
            'baselines': {'unchangedExposure': {a['id']: '0' for a in assets}, 'simpleSurpriseSeries': series[0]['id']},
            'requestedAssurance': 'none'}


def payrolls(result, event):
    return [u for u in result['events'][event]['inputsUsed'] if u['series'] == 'payrolls']


class ReleaseCalendarTests(unittest.TestCase):
    def test_pinned_producer_is_unchanged(self):
        self.assertEqual(hashlib.sha256(Path(macro_module.__file__).read_bytes()).hexdigest(), PINNED_PRODUCER_SHA256)

    def test_publication_day_is_visible_and_the_next_day_is_not(self):
        # The January signal is 2026-01-15; December CPI is first printed 2026-01-14 in the fixture.
        for published, visible in [('2026-01-15', True), ('2026-01-16', False)]:
            c = config()
            c['releases'][0]['publishedOn'] = published
            used = [u['series'] for u in macro_signal(c)['events'][0]['inputsUsed']]
            with self.subTest(published=published):
                self.assertEqual('cpi' in used, visible)

    def test_staleness_limit_is_inclusive(self):
        # December payrolls are first printed 2026-01-09, six days before the January signal.
        for limit, visible in [(6, True), (5, False)]:
            c = config()
            c['policy']['maxStalenessDays'] = limit
            with self.subTest(limit=limit):
                self.assertEqual(bool(payrolls(macro_signal(c), 0)), visible)

    def test_values_unavailable_at_signal_time_cannot_move_that_event(self):
        checked = 0
        for seed in range(25):
            c = calendar(seed)
            base = macro_signal(copy.deepcopy(c))
            self.assertEqual(len(base['events']), len(c['events']))
            for k, event in enumerate(c['events']):
                signal = date.fromisoformat(event['signalOn'])
                poisoned = copy.deepcopy(c)
                touched = 0
                for r in poisoned['releases']:
                    if date.fromisoformat(r['publishedOn']) > signal:
                        r['value'] = str(-int(r['value']) * 7 + 911)
                        touched += 1
                for x in poisoned['consensus']:
                    if date.fromisoformat(x['snapshotOn']) > signal:
                        x['value'] = str(-int(x['value']) * 7 - 911)
                        touched += 1
                if not touched:
                    continue
                after = macro_signal(poisoned)
                with self.subTest(seed=seed, event=event['id']):
                    # Every row up to and including this event is identical; later rows may change.
                    self.assertEqual(after['events'][:k + 1], base['events'][:k + 1])
                    for u in base['events'][k]['inputsUsed']:
                        self.assertLessEqual(u['firstPublishedOn'], event['signalOn'])
                        self.assertLessEqual(u['latestVintageOn'], event['signalOn'])
                checked += 1
        self.assertGreater(checked, 100)

    def test_out_of_order_calendar_uses_the_most_recent_first_print(self):
        # Historical 1.0.0 behaviour, pinned so a successor cannot change it silently: when an older period is first
        # printed after a newer one (a delayed release), the period whose first print is most recent is used.
        c = config()
        c['releases'].append({'series': 'payrolls', 'period': '2025-11', 'value': '400', 'publishedOn': '2026-01-12'})
        c['consensus'].append({'series': 'payrolls', 'period': '2025-11', 'value': '200', 'snapshotOn': '2026-01-05'})
        self.assertEqual([(u['period'], u['firstReleaseValue']) for u in payrolls(macro_signal(c), 0)], [('2025-11', 400.0)])


class CrossMarketConsistencyTests(unittest.TestCase):
    def test_asset_order_does_not_change_any_market(self):
        for seed in range(40):
            c = calendar(seed)
            base = macro_signal(copy.deepcopy(c))
            rng = random.Random(1000 + seed)
            rng.shuffle(c['assets'])
            shuffled = macro_signal(c)
            for e, f in zip(base['events'], shuffled['events']):
                with self.subTest(seed=seed, event=e['id']):
                    self.assertEqual(e['positions'], f['positions'])
                    self.assertEqual(e['themeScores'], f['themeScores'])
                    self.assertAlmostEqual(e['netReturn'], f['netReturn'], places=15)
                    self.assertAlmostEqual(e['grossScaleFactor'], f['grossScaleFactor'], places=15)
                    for t in e['themeAttribution']:
                        self.assertAlmostEqual(e['themeAttribution'][t], f['themeAttribution'][t], places=15)

    def test_positions_are_local_while_the_cap_is_slack_and_mirrors_are_opposite(self):
        for seed in range(40):
            c = calendar(seed)
            c['policy']['maxGrossPosition'] = '100'
            base = macro_signal(copy.deepcopy(c))
            mirror = copy.deepcopy(c['assets'][0])
            mirror['id'] = 'mirror'
            mirror['exposures'] = {t: str(-float(v)) for t, v in mirror['exposures'].items()}
            c['assets'].append(mirror)
            c['baselines']['unchangedExposure']['mirror'] = '0'
            for e in c['events']:
                e['forwardReturns']['mirror'] = '0'
            more = macro_signal(c)
            first = c['assets'][0]['id']
            for e, f in zip(base['events'], more['events']):
                with self.subTest(seed=seed, event=e['id']):
                    self.assertEqual(f['grossScaleFactor'], 1.0)
                    self.assertEqual({a: f['positions'][a] for a in e['positions']}, e['positions'])
                    self.assertEqual(f['positions']['mirror'], -f['positions'][first])

    def test_a_binding_cap_scales_every_market_by_one_common_factor(self):
        bound = 0
        for seed in range(40):
            c = calendar(seed)
            c['policy']['maxGrossPosition'] = '100'
            free = macro_signal(copy.deepcopy(c))
            c['policy']['maxGrossPosition'] = '0.05'
            capped = macro_signal(c)
            for e, f in zip(free['events'], capped['events']):
                if e['grossExposure'] <= 0.05:
                    continue
                bound += 1
                with self.subTest(seed=seed, event=e['id']):
                    self.assertAlmostEqual(f['grossExposure'], 0.05, places=12)
                    for a, v in e['positions'].items():
                        self.assertAlmostEqual(f['positions'][a], f['grossScaleFactor'] * v, places=15)
                    self.assertEqual(f['themeScores'], e['themeScores'])
        self.assertGreater(bound, 50)

    def test_units_of_a_series_do_not_change_any_market(self):
        # Re-expressing a series in units 1000 times smaller (values, consensus and scale together) is the same signal.
        for seed in range(25):
            c = calendar(seed)
            base = macro_signal(copy.deepcopy(c))
            target = c['series'][-1]
            for row in c['releases'] + c['consensus']:
                if row['series'] == target['id']:
                    row['value'] = str(int(row['value']) * 1000)
            target['scale'] = str(int(target['scale']) * 1000)
            scaled = macro_signal(c)
            for e, f in zip(base['events'], scaled['events']):
                with self.subTest(seed=seed, event=e['id']):
                    for a in e['positions']:
                        self.assertAlmostEqual(e['positions'][a], f['positions'][a], places=14)


if __name__ == '__main__':
    unittest.main()
