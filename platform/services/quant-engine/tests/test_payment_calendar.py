import copy
import unittest
from fractions import Fraction as F
from gefi_quant.payment_calendar import schedule_payments, evaluate_arrivals
from gefi_quant.cash import NumericalError

# 2026-03-02 is a Monday; 2026-03-06 Friday; 2026-03-09 Monday (declared US-NY holiday);
# 2026-03-20 Friday (declared JP-TK holiday).


def calendars():
    return [{'calendarId': 'US-NY', 'version': 'cal-2026.1', 'utcOffsetMinutes': -300, 'weekendDays': [6, 7],
             'holidays': ['2026-03-09'], 'coverageStart': '2026-01-01', 'coverageEnd': '2026-12-31'},
            {'calendarId': 'JP-TK', 'version': 'cal-2026.1', 'utcOffsetMinutes': 540, 'weekendDays': [6, 7],
             'holidays': ['2026-03-20'], 'coverageStart': '2026-01-01', 'coverageEnd': '2026-03-31'},
            {'calendarId': 'GULF', 'version': 'cal-2026.1', 'utcOffsetMinutes': 240, 'weekendDays': [5, 6],
             'holidays': [], 'coverageStart': '2026-01-01', 'coverageEnd': '2026-12-31'}]


def corridor(cid, send, receive, lag=1, cutoff='16:00', opening='08:00', credit='10:00'):
    return {'corridorId': cid, 'sendCalendarId': send, 'receiveCalendarId': receive, 'cutoffLocalTime': cutoff,
            'openingLocalTime': opening, 'settlementBusinessDays': lag, 'creditLocalTime': credit}


def pay(pid, request, cid='C-USJP', quote=None):
    return {'paymentId': pid, 'corridorId': cid, 'requestTime': request, 'quote': quote}


def quote(qid, quoted, expires):
    return {'quoteId': qid, 'quotedAt': quoted, 'expiresAt': expires}


def config(payments):
    return {'calendars': calendars(),
            'corridors': [corridor('C-USJP', 'US-NY', 'JP-TK'), corridor('C-USJP0', 'US-NY', 'JP-TK', lag=0),
                          corridor('C-GULF', 'GULF', 'JP-TK')],
            'payments': payments, 'requestedAssurance': 'none'}


def run(payments):
    return {p['paymentId']: p for p in schedule_payments(config(payments))['payments']}


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


class PaymentCalendarTests(unittest.TestCase):
    def test_same_day_value_date_hand_computed(self):
        r = schedule_payments(config([pay('A', '2026-03-02T15:00:00Z'), pay('EARLY', '2026-03-02T12:00:00Z')]))
        self.assertEqual(r['modelVersion'], 'payment-calendar-1.0.0')
        self.assertEqual(r['experimentStatus'], 'not_run')
        self.assertEqual(r['paymentInitiation'], 'not_supported_recommendation_only')
        a = {p['paymentId']: p for p in r['payments']}['A']
        # 15:00Z at UTC-5 = Mon 10:00 NY <= 16:00 cut-off: same day; execution max(15:00Z, 08:00 NY = 13:00Z).
        self.assertEqual(a['requestLocalTime'], '2026-03-02T10:00:00-05:00')
        self.assertFalse(a['rolled'])
        self.assertEqual((a['processingDate'], a['executionTime']), ('2026-03-02', '2026-03-02T15:00:00Z'))
        self.assertEqual(a['sameDayCutoffUtc'], '2026-03-02T21:00:00Z')
        # Lag 1 joint business day -> Tue 03-03; credit 10:00 JST = 01:00Z.
        self.assertEqual((a['valueDate'], a['predictedArrival']), ('2026-03-03', '2026-03-03T01:00:00Z'))
        self.assertEqual(a['predictedArrivalLocal'], '2026-03-03T10:00:00+09:00')
        self.assertEqual(a['noRolloverBaseline']['predictedArrival'], '2026-03-03T01:00:00Z')
        # 12:00Z = 07:00 NY, before opening: same processing date, execution at opening 13:00Z, not rolled.
        e = {p['paymentId']: p for p in r['payments']}['EARLY']
        self.assertEqual((e['rolled'], e['executionTime']), (False, '2026-03-02T13:00:00Z'))

    def test_after_cutoff_rollover_makes_quote_expiry_explicit(self):
        b = run([pay('B', '2026-03-02T21:30:00Z',
                     quote=quote('Q-B', '2026-03-02T21:00:00Z', '2026-03-03T00:00:00Z'))])['B']
        # 21:30Z = 16:30 NY > 16:00: rolls to Tue 03-03, execution 08:00 NY = 13:00Z; value Wed 03-04 01:00Z.
        self.assertEqual((b['rolled'], b['rolloverReasons']), (True, ['after_cutoff']))
        self.assertEqual((b['processingDate'], b['executionTime']), ('2026-03-03', '2026-03-03T13:00:00Z'))
        self.assertEqual(b['predictedArrival'], '2026-03-04T01:00:00Z')
        self.assertEqual(b['noRolloverBaseline']['predictedArrival'], '2026-03-03T01:00:00Z')
        # Quote expires 00:00Z: valid at the request (no-rollover execution), expired at the rolled execution.
        self.assertEqual(b['quote']['status'], 'expires_before_execution')
        self.assertEqual(b['quote']['consequence'], 'requote_required')
        self.assertTrue(b['quote']['rolloverCausesExpiry'])

    def test_weekend_and_holiday_skipped(self):
        r = run([pay('C', '2026-03-06T22:00:00Z'), pay('D', '2026-03-07T15:00:00Z')])
        c, d = r['C'], r['D']
        # Fri 17:00 NY after cut-off; Sat, Sun and the declared Mon 03-09 holiday skipped -> Tue 03-10.
        self.assertEqual(c['rolloverReasons'], ['after_cutoff'])
        self.assertEqual(c['skippedNonBusinessDates'], ['2026-03-07', '2026-03-08', '2026-03-09'])
        self.assertEqual((c['processingDate'], c['valueDate'], c['predictedArrival']),
                         ('2026-03-10', '2026-03-11', '2026-03-11T01:00:00Z'))
        # Saturday request: non_business_day, skips Sun and the holiday.
        self.assertEqual(d['rolloverReasons'], ['non_business_day'])
        self.assertEqual(d['skippedNonBusinessDates'], ['2026-03-08', '2026-03-09'])
        self.assertIsNone(d['sameDayCutoffUtc'])
        self.assertEqual(d['processingDate'], '2026-03-10')

    def test_cutoff_boundary_to_the_second(self):
        r = run([pay('AT', '2026-03-02T21:00:00Z'), pay('AFTER', '2026-03-02T21:00:01Z')])
        self.assertEqual((r['AT']['rolled'], r['AT']['processingDate']), (False, '2026-03-02'))
        self.assertEqual((r['AFTER']['rolled'], r['AFTER']['processingDate']), (True, '2026-03-03'))

    def test_credit_time_passed_and_receiving_holiday(self):
        r = run([pay('E', '2026-03-02T15:00:00Z', cid='C-USJP0'), pay('F', '2026-03-19T14:00:00Z')])
        # Lag 0: value 03-02 would credit at 10:00 JST = 03-02T01:00Z, before execution 15:00Z -> next joint day.
        self.assertEqual(r['E']['creditTimePassedDates'], ['2026-03-02'])
        self.assertEqual((r['E']['valueDate'], r['E']['predictedArrival']), ('2026-03-03', '2026-03-03T01:00:00Z'))
        # Thu 03-19 processing, lag 1: Fri 03-20 is a JP holiday, weekend skipped -> Mon 03-23.
        self.assertFalse(r['F']['rolled'])
        self.assertEqual((r['F']['valueDate'], r['F']['predictedArrival']), ('2026-03-23', '2026-03-23T01:00:00Z'))

    def test_friday_saturday_weekend_sender(self):
        g = run([pay('G', '2026-03-06T06:00:00Z', cid='C-GULF')])['G']
        # 06:00Z = Fri 10:00 at UTC+4, a declared weekend day; Sat also weekend -> Sun 03-08, execution 04:00Z.
        self.assertEqual(g['requestLocalTime'], '2026-03-06T10:00:00+04:00')
        self.assertEqual((g['rolloverReasons'], g['skippedNonBusinessDates']), (['non_business_day'], ['2026-03-07']))
        self.assertEqual((g['processingDate'], g['executionTime']), ('2026-03-08', '2026-03-08T04:00:00Z'))
        # Sun 03-08 is not a JP business day; first joint business day after it is Mon 03-09.
        self.assertEqual((g['valueDate'], g['predictedArrival']), ('2026-03-09', '2026-03-09T01:00:00Z'))

    def test_calendar_coverage_exceeded_not_assumed(self):
        r = schedule_payments(config([pay('Z', '2026-03-31T15:00:00Z'), pay('A', '2026-03-02T15:00:00Z')]))
        z = {p['paymentId']: p for p in r['payments']}['Z']
        # Value date would be 04-01, outside the JP-TK coverage window ending 03-31.
        self.assertEqual(z['status'], 'calendar_coverage_exceeded')
        self.assertEqual(z['coverageGap'], {'calendarId': 'JP-TK', 'date': '2026-04-01'})
        self.assertNotIn('predictedArrival', z)
        self.assertEqual((r['counts']['scheduled'], r['counts']['coverageExceeded']), (1, 1))

    def test_quote_statuses(self):
        r = run([pay('W', '2026-03-02T15:00:00Z', quote=quote('Q-W', '2026-03-02T15:00:01Z', '2026-03-02T18:00:00Z')),
                 pay('X', '2026-03-02T15:00:00Z', quote=quote('Q-X', '2026-03-02T14:00:00Z', '2026-03-02T15:00:00Z')),
                 pay('V', '2026-03-02T15:00:00Z', quote=quote('Q-V', '2026-03-02T14:00:00Z', '2026-03-02T15:30:00Z')),
                 pay('N', '2026-03-02T15:00:00Z')])
        self.assertEqual(r['W']['quote']['status'], 'withheld_after_request')
        self.assertEqual(r['X']['quote']['status'], 'expired_at_request')
        self.assertFalse(r['X']['quote']['rolloverCausesExpiry'])
        # Execution 15:00Z, expiry 15:30Z: 1,800 seconds remain.
        self.assertEqual((r['V']['quote']['status'], r['V']['quote']['secondsRemainingAtExecution']),
                         ('valid_at_execution', 1800))
        self.assertEqual(r['N']['quote'], {'status': 'no_quote_declared', 'consequence': None})

    def test_evaluation_against_no_rollover_baseline(self):
        sched = config([pay('A', '2026-03-02T15:00:00Z'), pay('B', '2026-03-02T21:30:00Z'),
                        pay('C', '2026-03-06T22:00:00Z'), pay('D', '2026-03-07T15:00:00Z'),
                        pay('G', '2026-03-06T06:00:00Z', cid='C-GULF'), pay('Z', '2026-03-31T15:00:00Z')])
        obs = [{'paymentId': 'A', 'observedArrival': '2026-03-03T01:30:00Z'},
               {'paymentId': 'B', 'observedArrival': '2026-03-04T00:50:00Z'},
               {'paymentId': 'C', 'observedArrival': '2026-03-11T01:00:00Z'},
               {'paymentId': 'G', 'observedArrival': '2026-03-09T01:00:00Z'},
               {'paymentId': 'Z', 'observedArrival': '2026-04-02T01:00:00Z'}]
        r = evaluate_arrivals({'schedule': sched, 'observations': obs, 'onTimeToleranceSeconds': 900,
                               'baseline': 'no_rollover', 'requestedAssurance': 'none'})
        us = r['byCorridor']['C-USJP']
        # Model lateness: A +1800, B 03-04T00:50 - 01:00 = -600, C 0.
        # Baseline (no rollover): A +1800, B vs 03-03T01:00 = 86400 - 600 = 85800, C vs 03-10T01:00 = 86400.
        self.assertEqual(us['model']['latenessSeconds'], [-600, 0, 1800])
        self.assertEqual(us['baseline']['latenessSeconds'], [1800, 85800, 86400])
        self.assertEqual((us['payments'], us['unobserved'], us['notPredicted'], us['rolledObserved']), (5, 1, 1, 2))
        self.assertEqual(fr(us['model']['onTimeRate']), F(2, 3))
        self.assertEqual(fr(us['baseline']['onTimeRate']), 0)
        self.assertEqual(fr(us['model']['medianSeconds']), 0)
        self.assertEqual(fr(us['model']['meanSeconds']), 400)          # 1200 / 3
        self.assertEqual(fr(us['model']['meanAbsoluteSeconds']), 800)  # 2400 / 3
        self.assertEqual(fr(us['baseline']['meanAbsoluteSeconds']), 58000)  # 174000 / 3
        self.assertEqual(fr(us['modelMinusBaseline']['onTimeRate']), F(2, 3))
        self.assertEqual(fr(us['modelMinusBaseline']['meanAbsoluteSeconds']), -57200)
        self.assertEqual(us['model']['distribution'], [{'seconds': -600, 'count': 1}, {'seconds': 0, 'count': 1},
                                                       {'seconds': 1800, 'count': 1}])
        gulf = r['byCorridor']['C-GULF']
        self.assertEqual((gulf['model']['latenessSeconds'], gulf['baseline']['latenessSeconds']), ([0], [0]))
        # Pooled model [-600, 0, 0, 1800]: 3/4 on time; baseline [0, 1800, 85800, 86400]: 1/4, median 43800.
        self.assertEqual(fr(r['pooled']['model']['onTimeRate']), F(3, 4))
        self.assertEqual(fr(r['pooled']['baseline']['onTimeRate']), F(1, 4))
        self.assertEqual(fr(r['pooled']['baseline']['medianSeconds']), 43800)
        self.assertEqual(r['pooled']['model']['distribution'][1], {'seconds': 0, 'count': 2})
        self.assertEqual(r['thresholds'], 'none_declared: metrics are descriptive only')

    def test_invalid_inputs_raise_specific_codes(self):
        def code(mutate, fn=schedule_payments):
            c = config([pay('A', '2026-03-02T15:00:00Z')])
            mutate(c)
            with self.assertRaises(NumericalError) as e:
                fn(c)
            return e.exception.code
        self.assertEqual(code(lambda c: c.pop('payments')), 'INPUT_FIELDS')
        self.assertEqual(code(lambda c: c['calendars'][0].update(weekendDays=[1, 2, 3, 4, 5, 6, 7])), 'WEEKEND_POLICY')
        self.assertEqual(code(lambda c: c['calendars'][0].update(weekendDays=[6, 6])), 'WEEKEND_POLICY')
        self.assertEqual(code(lambda c: c['calendars'][0].update(holidays=['2026-03-09', '2026-03-09'])), 'DUPLICATE_HOLIDAY')
        self.assertEqual(code(lambda c: c['calendars'][1].update(holidays=['2026-05-05'])), 'HOLIDAY_OUTSIDE_COVERAGE')
        self.assertEqual(code(lambda c: c['calendars'][0].update(coverageEnd='2025-12-31')), 'COVERAGE_WINDOW')
        self.assertEqual(code(lambda c: c['calendars'][0].update(utcOffsetMinutes=900)), 'INVALID_INTEGER')
        self.assertEqual(code(lambda c: c['calendars'].append(calendars()[0])), 'DUPLICATE_CALENDAR_ID')
        self.assertEqual(code(lambda c: c['corridors'][0].update(sendCalendarId='XX')), 'UNKNOWN_CALENDAR')
        self.assertEqual(code(lambda c: c['corridors'][0].update(cutoffLocalTime='24:00')), 'INVALID_TIME')
        self.assertEqual(code(lambda c: c['corridors'][0].update(openingLocalTime='17:00')), 'OPENING_AFTER_CUTOFF')
        self.assertEqual(code(lambda c: c['payments'][0].update(corridorId='C-NONE')), 'UNKNOWN_CORRIDOR')
        self.assertEqual(code(lambda c: c['payments'][0].update(requestTime='2026-03-02 15:00')), 'INVALID_TIMESTAMP')
        self.assertEqual(code(lambda c: c['payments'].append(pay('A', '2026-03-02T16:00:00Z'))), 'DUPLICATE_PAYMENT_ID')
        self.assertEqual(code(lambda c: c['payments'][0].update(
            quote=quote('Q', '2026-03-02T15:00:00Z', '2026-03-02T15:00:00Z'))), 'QUOTE_WINDOW')
        self.assertEqual(code(lambda c: c.update(requestedAssurance='maybe')), 'ASSURANCE_POLICY')

        def ev(mutate):
            e = {'schedule': config([pay('A', '2026-03-02T15:00:00Z')]), 'onTimeToleranceSeconds': 0,
                 'observations': [{'paymentId': 'A', 'observedArrival': '2026-03-03T01:00:00Z'}],
                 'baseline': 'no_rollover', 'requestedAssurance': 'none'}
            mutate(e)
            with self.assertRaises(NumericalError) as x:
                evaluate_arrivals(e)
            return x.exception.code
        self.assertEqual(ev(lambda e: e.update(baseline='calendar_days')), 'BASELINE_POLICY')
        self.assertEqual(ev(lambda e: e['observations'].append(dict(e['observations'][0]))), 'DUPLICATE_OBSERVATION')
        self.assertEqual(ev(lambda e: e['observations'][0].update(paymentId='Q')), 'OBSERVATION_UNKNOWN_PAYMENT')
        self.assertEqual(ev(lambda e: e['schedule'].update(requestedAssurance='proof_required')), 'ASSURANCE_POLICY')
        self.assertEqual(ev(lambda e: e.update(onTimeToleranceSeconds=-1)), 'INVALID_INTEGER')

    def test_proof_required_blocked(self):
        c = config([pay('A', '2026-03-02T15:00:00Z')])
        c['requestedAssurance'] = 'proof_required'
        r = schedule_payments(c)
        self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))
        e = evaluate_arrivals({'schedule': config([pay('A', '2026-03-02T15:00:00Z')]), 'observations': [],
                               'onTimeToleranceSeconds': 0, 'baseline': 'no_rollover', 'requestedAssurance': 'proof_required'})
        self.assertEqual((e['computationStatus'], e['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_inputs_not_mutated_and_order_independent(self):
        payments = [pay('C', '2026-03-06T22:00:00Z'), pay('A', '2026-03-02T15:00:00Z'),
                    pay('B', '2026-03-02T21:30:00Z', quote=quote('Q-B', '2026-03-02T21:00:00Z', '2026-03-03T00:00:00Z'))]
        c = config(payments)
        before = copy.deepcopy(c)
        r1 = schedule_payments(c)
        self.assertEqual(c, before)
        shuffled = copy.deepcopy(c)
        shuffled['payments'].reverse()
        shuffled['calendars'].reverse()
        shuffled['corridors'].reverse()
        r2 = schedule_payments(shuffled)
        self.assertEqual(r1['payments'], r2['payments'])
        self.assertEqual([p['paymentId'] for p in r1['payments']], ['A', 'B', 'C'])
        self.assertEqual(r1['counts']['rolloverCausesExpiry'], 1)


if __name__ == '__main__':
    unittest.main()
