import copy
import unittest
from gefi_quant.cash import NumericalError
from reference_study import replay
from gefi_quant.depeg_monitor import depeg_monitor
from depeg_monitor_cases import config, usd, warning

FLAT = ('0.9969', '0.9971')  # mid 0.997 -> -30 bp
DEEP = ('0.9849', '0.9851')  # mid 0.985 -> -150 bp
NEAR = ('0.9994', '0.9996')  # mid 0.9995 -> -5 bp


def decisions(result):
    return {row['venueId']: row['decision'] for row in result['venueDecisions']}


class DepegMonitorTests(unittest.TestCase):
    def test_hand_reference_aggregation_conversion_and_filters(self):
        r = depeg_monitor(config())
        # Retained mids 0.9992, 0.9983 and EUR 0.9202*1.085=0.998417; V6 0.9701 is 282.585 bp from the
        # preliminary median 0.9983585 and outside the 100 bp band.
        self.assertEqual(decisions(r), {'V1': 'eligible', 'V2': 'eligible', 'V3': 'eligible', 'V4': 'excluded_thin_depth',
                                        'V5': 'excluded_stale_quote', 'V6': 'excluded_outlier'})
        self.assertEqual(r['deviationBps'], {'numerator': '-1583', 'denominator': '100'})
        self.assertEqual(r['deviationBpsPosted'], '-15.83')
        self.assertEqual(r['crossVenueDispersionBpsPosted'], '9.00')
        self.assertEqual(r['retainedDepthPegPosted'], '3368000.00')
        self.assertEqual(r['venueDecisions'][2]['fx']['sourceId'], 'fx-feed')  # later FX print is after cutoff
        self.assertEqual(r['freshness']['oldestRetainedQuoteAgeSeconds'], 45)
        self.assertEqual(r['alert']['action'], 'none')
        self.assertIsNone(r['stressForecast'])

    def test_alert_open_deduplicate_renotify_escalate_hysteresis_resolve(self):
        r = depeg_monitor(usd(FLAT, FLAT, FLAT))
        self.assertEqual((r['deviationBpsPosted'], r['alert']['action'], r['alert']['alertId']),
                         ('-30.00', 'open', 'USDX-2026-12-01T12:00:00Z'))
        c = usd(FLAT, FLAT, FLAT); c['previousAlert'] = warning()
        self.assertEqual(depeg_monitor(c)['alert']['action'], 'continue_suppressed')
        self.assertFalse(depeg_monitor(c)['alert']['notify'])
        c['previousAlert'] = warning('2026-12-01T10:30:00Z')
        self.assertEqual(depeg_monitor(c)['alert']['action'], 'renotify')
        c = usd(DEEP, DEEP, DEEP); c['previousAlert'] = warning()
        r = depeg_monitor(c)
        self.assertEqual((r['deviationBpsPosted'], r['alert']['state'], r['alert']['action']), ('-150.00', 'alert', 'escalate'))
        c = config(); c['previousAlert'] = warning()
        self.assertEqual((depeg_monitor(c)['alert']['action'], depeg_monitor(c)['alert']['state']), ('continue_held_by_hysteresis', 'warning'))
        c = usd(NEAR, NEAR, NEAR); c['previousAlert'] = warning()
        r = depeg_monitor(c)
        self.assertEqual((r['deviationBpsPosted'], r['alert']['action'], r['alert']['alertId']), ('-5.00', 'resolve', 'USDX-2026-12-01T10:00:00Z'))

    def test_venue_outage_never_reports_no_alert(self):
        c = config(); del c['quotes'][0:2]
        r = depeg_monitor(c)
        self.assertEqual((r['computationStatus'], r['alert']['state'], r['deviationBps']), ('insufficient_coverage', 'data_unavailable', None))
        c['previousAlert'] = warning()
        self.assertEqual(depeg_monitor(c)['alert']['action'], 'data_unavailable_alert_held')

    def test_peg_currency_change_and_fx_staleness(self):
        c = config()
        c['pegHistory'].append(dict(effectiveFrom='2026-12-01T00:00:00Z', pegCurrency='EUR', referenceValue='1', sourceId='issuer-terms-v2'))
        r = depeg_monitor(c)
        self.assertEqual(r['peg']['pegCurrency'], 'EUR')
        self.assertEqual(decisions(r)['V1'], 'excluded_no_fx_rate')
        self.assertEqual(r['computationStatus'], 'insufficient_coverage')
        c['pegHistory'][1]['effectiveFrom'] = '2026-12-02T00:00:00Z'  # announced future change is not yet effective
        self.assertEqual(depeg_monitor(c)['peg']['pegCurrency'], 'USD')
        c = config(); c['policy']['maxFxAgeSeconds'] = 30
        self.assertEqual(decisions(depeg_monitor(c))['V3'], 'excluded_stale_fx_rate')

    def test_reserve_document_publication_and_freshness(self):
        r = depeg_monitor(config())
        self.assertEqual((r['reserve']['status'], r['reserve']['ageDays'], r['reserve']['notYetPublishedAtCutoff']), ('fresh', 31, ['D2']))
        c = config(); c['policy']['maxReserveAgeDays'] = 30
        self.assertEqual(depeg_monitor(c)['reserve']['status'], 'stale')
        c = config(); c['asOf'] = '2026-12-16T00:00:00Z'
        for row in c['quotes']:
            row['observedAt'] = '2026-12-15T23:59:30Z'
        c['fxRates'][0]['observedAt'] = '2026-12-15T23:59:30Z'
        r = depeg_monitor(c)
        self.assertEqual((r['reserve']['latestDocumentId'], r['reserve']['ageDays']), ('D2', 16))
        c = config(); c['reserveDocuments'] = []
        self.assertEqual(depeg_monitor(c)['reserve']['status'], 'missing')
        c = config(); c['redemption']['gated'] = True
        self.assertTrue(depeg_monitor(c)['redemption']['impaired'])

    def test_controlled_rejections_proof_and_immutability(self):
        c = config(); before = copy.deepcopy(c); depeg_monitor(c); self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(depeg_monitor(c)['code'], 'UNSUPPORTED_CAPABILITY')
        cases = [
            ('DUPLICATE_VENUE', lambda c: c['quotes'].append(dict(c['quotes'][0]))),
            ('INVALID_TIMESTAMP', lambda c: c.update(asOf='2026-12-01 12:00:00')),
            ('PEG_NOT_EFFECTIVE', lambda c: c['pegHistory'][0].update(effectiveFrom='2027-01-01T00:00:00Z')),
            ('INVALID_INTEGER', lambda c: c['policy'].update(clearBps=30)),
            ('DECIMAL_DOMAIN', lambda c: c['quotes'][0].update(bid='0')),
            ('RESERVE_DOCUMENT_DATES', lambda c: c['reserveDocuments'][0].update(publishedAt='2026-10-01T00:00:00Z')),
            ('ALERT_CHRONOLOGY', lambda c: c.update(previousAlert=warning('2026-12-01T12:30:00Z'))),
            ('INPUT_FIELDS', lambda c: c.pop('redemption')),
        ]
        for code, mutate in cases:
            c = config(); mutate(c)
            with self.assertRaisesRegex(NumericalError, code):
                depeg_monitor(c)
        c = config(); c['quotes'][0].update(bid='0.9995', ask='0.999')
        self.assertEqual(decisions(depeg_monitor(c))['V1'], 'excluded_crossed_quote')

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('depeg-monitor-2026-12-04')), 14)


if __name__ == '__main__':
    unittest.main()
