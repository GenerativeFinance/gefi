"""What GF-M09, M44, M66, M77 and M92 refuse, the last value that each limit still allows, and a few rules of GF-M63 and M92 (#1236).

The versions that a project runs call gefi_quant.vendor_risk_coverage, renewable, hft_exact_clock, credit_memo_facts and reserving. Every refusal is given with its
code and its place, so that no other check can stand in for it. The input of GF-M92 is the one of test_reserving.
"""
import copy
from fractions import Fraction
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from gefi_quant import hft_exact_clock as clock
from gefi_quant.calendar_spread_130 import calendar_spread
from gefi_quant.cash import NumericalError
from gefi_quant.credit_memo_facts import credit_memo_facts
from gefi_quant.renewable import renewable_v1_1
from gefi_quant.reserving_110 import reserving
from gefi_quant.vendor_risk_120 import assess_vendors
from test_credit_memo_limits import by_id, check, covenant, document, request
from test_m44_renewable_acceptance import renewable_input
from test_m66_hft_exact_clock import supplied
from test_reserving import config, recovery_case
from test_runnable_version_limits import study

WHO = {'authorId': 'actuary', 'sourceId': 'note', 'rationale': 'r'}
RANGE = 'INVALID_INTEGER'


class Refusals(unittest.TestCase):
    def refused(self, run, data, code, field):
        with self.assertRaises(NumericalError) as caught:
            run(data)
        self.assertEqual((caught.exception.code, caught.exception.field), (code, field))


def recovery(year=2023, month=24, amount='10'):
    return {'accidentYear': year, 'developmentMonth': month, 'amountMinor': amount, **WHO}


def override(month=12, factor='1.5'):
    return {'developmentMonth': month, 'factor': factor, **WHO}


def empty(years, ages, cutoff='2025-12-31'):
    """A triangle of this size in which nothing is known."""
    nothing = [None] * len(years)
    return {**config(), 'valuationDate': cutoff, 'accidentYears': years, 'developmentMonths': ages, 'triangle': [[None] * len(ages) for _ in years],
            'paidToDateMinor': nothing, 'reportedToDateMinor': nothing, 'aPrioriUltimateMinor': nothing}


class ReservingLimits(Refusals):
    def no(self, code, field, data=None, **change):
        self.refused(reserving, {**(data or config()), **change}, code, field)

    def test_each_choice_is_one_of_the_named_ones(self):
        for name in ('basis', 'representation', 'method'):
            self.no('RESERVING_POLICY', 'basis/representation/method', **{name: 'other'})

    def test_size_of_the_triangle(self):
        where = 'accidentYears/developmentMonths'
        years, ages = list(range(1976, 2026)), list(range(12, 156, 12))
        for changes in ({'accidentYears': (2023, 2024, 2025)}, {'developmentMonths': (12, 24, 36)}, {'accidentYears': []}, {'developmentMonths': []}):
            self.no('TRIANGLE_LIMIT', where, **changes)
        self.no('TRIANGLE_LIMIT', where, empty([1975, *years], ages))
        self.no('TRIANGLE_LIMIT', where, empty(years, [*ages, 156]))
        out = reserving(empty(years, ages))
        self.assertEqual((len(out['cohorts']), len(out['factors']), out['computationStatus']), (50, 11, 'unavailable'))
        self.assertEqual(len(reserving(empty([2025], [12]))['cohorts']), 1)

    def test_first_and_last_year_and_age(self):
        self.assertEqual(reserving(empty([1900], [1200]))['cohorts'][0]['developmentEndDates'], ['1999-12-31'])
        self.no(RANGE, 'accidentYears', empty([1899], [12]))
        self.no(RANGE, 'developmentMonths', empty([1900], [1212]))
        self.assertEqual(reserving(empty([9999], [12], '9999-12-31'))['cohorts'][0]['developmentEndDates'], ['9999-12-31'])
        self.no(RANGE, 'developmentMonths', empty([1900], [1201]))
        self.no('DATE_RANGE', 'developmentMonths', empty([9999], [24], '9999-12-31'))

    def test_every_row_and_balance_has_its_place(self):
        rows = config()['triangle']
        for triangle in (tuple(rows), rows[:2], [tuple(rows[0]), *rows[1:]], [rows[0][:2], *rows[1:]]):
            self.no('TRIANGLE_DIMENSION', 'triangle', triangle=triangle)
        for name in ('paidToDateMinor', 'reportedToDateMinor', 'aPrioriUltimateMinor'):
            self.no('BALANCE_DIMENSION', name, **{name: tuple(config()[name])})
            self.no('BALANCE_DIMENSION', name, **{name: config()[name][:2]})

    def test_recoveries(self):
        self.no('RECOVERY_LIMIT', 'recoveries', recoveries=())
        self.no('RECOVERY_LIMIT', 'recoveries', recoveries=[recovery()] * 10)
        every = [recovery(year, month) for year in (2023, 2024, 2025) for month in (12, 24, 36)]
        self.no('RECOVERY_CONTEXT', 'recoveries', recoveries=every)  # nine are allowed, but claims fell in no cell
        for year, month in ((1900, 24), (9999, 24), (2023, 1200)):  # inside the range, but not in this triangle
            self.no('RECOVERY_CONTEXT', 'recoveries', recoveries=[recovery(year, month)])
        for year in (1899, 10000):
            self.no(RANGE, 'accidentYear', recoveries=[recovery(year)])
        for month in (11, 1201):
            self.no(RANGE, 'developmentMonth', recoveries=[recovery(month=month)])
        self.no('RECOVERY_CONTEXT', 'recoveries', recovery_case(), recoveries=recovery_case()['recoveries'] * 2)
        # The place of a recovery is checked before the triangle, which is wrong here too.
        wrong = [['-1', '150', '180'], *config()['triangle'][1:]]
        for year, month in ((2022, 24), (2023, 48)):
            self.no('RECOVERY_CONTEXT', 'recoveries', triangle=wrong, recoveries=[recovery(year, month)])
        self.no('RECOVERY_CONTEXT', 'recoveries', recoveries=[recovery(month=12)])

    def test_claims_to_date_never_fall_below_zero(self):
        self.no('NEGATIVE_CUMULATIVE', 'triangle', triangle=[['-1', '150', '180'], *config()['triangle'][1:]])
        rest = {'representation': 'incremental', 'paidToDateMinor': ['50', '300', '300'], 'reportedToDateMinor': ['50', '350', '400']}
        later = [['200', '100', None], ['300', None, None]]
        self.no('NEGATIVE_CUMULATIVE', 'triangle', **rest, triangle=[['100', '-101', '51'], *later], recoveries=[recovery(amount='101')])
        out = reserving({**config(), **rest, 'triangle': [['100', '-100', '50'], *later], 'recoveries': [recovery(amount='100')]})
        self.assertEqual(out['cohorts'][0]['cumulativeMinor'], ['100', '0', '50'])

    def test_overrides(self):
        self.no('OVERRIDE_LIMIT', 'overrides', overrides=())
        self.no('OVERRIDE_LIMIT', 'overrides', overrides=[override(), override(24), override(24)])
        self.no('OVERRIDE_LIMIT', 'overrides', empty([2025], [12]), overrides=[override()])
        for rows in ([override(36)], [override(1200)], [override(), override()]):
            self.no('OVERRIDE_CONTEXT', 'overrides', overrides=rows)
        for month in (11, 1201):
            self.no(RANGE, 'developmentMonth', overrides=[override(month)])
        self.no('NEGATIVE_FACTOR', 'factor', overrides=[override(factor='-0.1')])
        # The claims of 2025 are 300 after one year: 300 x 0.5 x 2 = 300, and nothing with a factor of zero.
        for first, ultimate in (('0.5', '300'), ('0', '0')):
            out = reserving({**config(), 'overrides': [override(factor=first), override(24, '2')]})
            self.assertEqual(out['cohorts'][2]['ultimateMinor'], ultimate)

    def test_tail(self):
        for factor in ('0', '-1'):
            self.no('TAIL_FACTOR', 'tail.factor', tail={'factor': factor, **WHO})

    def test_a_reason_has_1_to_2048_characters(self):
        for text in ('x', 'x' * 2048):
            self.assertEqual(reserving({**config(), 'tail': {**WHO, 'factor': '1', 'rationale': text}})['computationStatus'], 'computed_provisional')
        for text in ('', '  ', 'x' * 2049, None):
            self.no('ACTUARIAL_RATIONALE', 'rationale', tail={**WHO, 'factor': '1', 'rationale': text})

    def test_a_balance_that_is_not_known_stays_unknown(self):
        for name in ('paidToDateMinor', 'reportedToDateMinor'):
            row = reserving({**config(), name: [None, *config()[name][1:]]})['cohorts'][0]
            self.assertEqual((row['status'], row[name]), ('unavailable_paid_or_reported_balance', None))
        row = reserving({**config(), 'aPrioriUltimateMinor': [None, '400', '600']})['cohorts'][0]
        self.assertEqual((row['status'], row['aPrioriUltimateMinor'], row['ultimateMinor']), ('computed_provisional', None, '180'))

    def test_inside_a_year_the_claims_of_the_year_before_are_due(self):
        for day, behind in (('2026-06-30', [2025]), ('2025-12-30', [])):
            rows = reserving(empty([2025], [12], day))['cohortsBehindValuationDate']
            self.assertEqual([row['accidentYear'] for row in rows], behind)

    def test_bornhuetter_ferguson_needs_a_development_of_at_least_one(self):
        # To the end, claims grow by 1.2 x 1.5 x 0.5 = 0.9 from the first year, by 0.6 from the second and by 0.5 from the third.
        for tail, status in (('0.5', 'unavailable_prior_or_bf_cdf_below_one'), ('1', 'computed_provisional')):
            out = reserving({**config(), 'method': 'bornhuetter_ferguson', 'tail': {**WHO, 'factor': tail}})
            self.assertEqual([row['status'] for row in out['cohorts']], [status] * 3)

    def test_paid_is_not_above_reported(self):
        self.no('PAID_REPORTED_ORDER', 'paidToDateMinor/reportedToDateMinor', reportedToDateMinor=['179', '350', '400'])


class VendorLimits(Refusals):
    def setUp(self):
        self.data = {**study('vendor-risk-120-2026-12-28'), 'priorAssessments': []}
        self.names = sorted(vendor['id'] for vendor in self.data['vendors'])

    def no(self, code, field):
        self.refused(assess_vendors, self.data, code, field)

    def earlier(self, vendor='alpha', as_of='2026-06-29', score='0.5'):
        return {'vendorId': vendor, 'ruleVersion': 'v0', 'asOf': as_of, 'compositeScore': score}

    def test_earlier_scores(self):
        self.assertEqual(self.data['asOf'], '2026-06-30')
        for rows, code, field in (([self.earlier('nobody')], 'UNKNOWN_VENDOR', 'vendorId'), ([self.earlier()] * 2, 'DUPLICATE_PRIOR', 'vendorId'), ([self.earlier(as_of='2026-06-30')], 'PRIOR_NOT_BEFORE_ASOF', 'asOf'),
                                  ([self.earlier(score={'numerator': '3', 'denominator': '2'})], 'SCORE_RANGE', 'compositeScore'), ([self.earlier(score={'numerator': '1', 'denominator': '0'})], 'INVALID_RATIO', 'compositeScore')):
            self.data['priorAssessments'] = rows
            self.no(code, f'priorAssessments.{field}')
        self.data['priorAssessments'] = [self.earlier(score={'numerator': '2', 'denominator': '2'})]
        self.assertEqual(next(row for row in assess_vendors(self.data)['vendors'] if row['vendorId'] == 'alpha')['priorScore'], {'numerator': '1', 'denominator': '1'})

    def test_covered_days_and_ages(self):
        cover = {'vendorId': 'alpha', 'source': 'feed', 'coveredFrom': '2026-06-30', 'coveredThrough': '2026-06-30'}
        self.data['incidentCoverage'] = [cover]
        assess_vendors(self.data)  # one day
        for change, code, field in (({'coveredFrom': '2026-07-01'}, 'COVERAGE_ORDER', 'coveredThrough'), ({'coveredThrough': '2026-07-01'}, 'COVERAGE_AFTER_ASOF', 'coveredThrough')):
            self.data['incidentCoverage'] = [{**cover, **change}]
            self.no(code, f'incidentCoverage.{field}')
        self.data['incidentCoverage'] = []
        for age in (0, 3660):
            self.data['ruleSet'] = {**self.data['ruleSet'], 'evidenceMaxAgeDays': {**self.data['ruleSet']['evidenceMaxAgeDays'], 'operational': age}}
            assess_vendors(self.data)
        for age in (-1, 3661):
            self.data['ruleSet']['evidenceMaxAgeDays']['operational'] = age
            self.no(RANGE, 'ruleSet.evidenceMaxAgeDays.operational')

    def test_vendors_that_are_not_approved_are_listed_by_name(self):
        for vendor in self.data['vendors']:
            vendor['approvalStatus'] = 'pending'
        self.data['vendors'].reverse()
        self.assertEqual(assess_vendors(self.data)['excludedNotApprovedVendors'], self.names)


class CalendarDelta(unittest.TestCase):
    def test_a_call_less_a_put_moves_with_the_discounted_forward(self):
        # A call less a put pays forward - strike, so its delta is units x discount x forward. The two legs differ in both,
        # so that one leg cannot hide an error of the other.
        cases = json.loads((Path(__file__).parent / 'reference_studies/calendar-spread-130-2027-01-01-inputs.json').read_text())['cases']
        call = next(case['input'] for case in cases if case['id'] == 'option-calendar')
        call = {**call, 'near': {**call['near'], 'forward': '100', 'discountFactor': '0.99'}, 'far': {**call['far'], 'forward': '110', 'discountFactor': '0.95'}}
        put = {**call, **{leg: {**call[leg], 'optionType': 'put'} for leg in ('near', 'far')}}
        one, other = (calendar_spread(data)['sensitivities']['deltaPerUnitRelativeForward'] for data in (call, put))
        worth = sum(call[leg]['quantity'] * Fraction(call[leg]['multiplier']) * Fraction(call[leg]['discountFactor']) * Fraction(call[leg]['forward']) for leg in ('near', 'far'))
        self.assertNotEqual(worth, 0)
        self.assertAlmostEqual(one - other, float(worth), places=6)


class MemoLimits(Refusals):
    def test_places_lines_and_parts(self):
        # 600 / 200 = 3, and the room under 3.123456789124 has 12 places.
        for places, room in ((0, '0'), (12, '0.123456789124')):
            out = credit_memo_facts(request(ratioPlaces=places, covenants=[covenant(threshold='3.123456789124')]))
            self.assertEqual(by_id(out)['covenant-limit-headroom']['value'], room)
        for places in (-1, 13):
            self.refused(credit_memo_facts, request(ratioPlaces=places), RANGE, 'ratioPlaces')
        full = request(documents=[document(**{f'm{i}': 1 for i in range(64)})], identities=[check(total='m0', parts=[('m1', 1)] * 32)])
        self.assertEqual(credit_memo_facts(full)['identities'][0]['residualMinor'], str(1 - 32))

    def test_a_denominator_of_one_is_enough(self):
        out = credit_memo_facts(request(documents=[document(debt=2, ebitda=1)], covenants=[covenant()]))
        self.assertEqual(out['covenants'][0]['ratio'], {'numerator': '2', 'denominator': '1'})

    def test_documents_that_disagree_are_listed_by_name(self):
        out = credit_memo_facts(request(documents=[document('z', debt=1), document('a', debt=2)]))
        self.assertEqual([row['documentId'] for row in out['contradictions'][0]['values']], ['a', 'z'])


class RenewableLimits(Refusals):
    def setUp(self):
        self.data = renewable_input()

    def no(self, code, field):
        self.refused(renewable_v1_1, self.data, code, field)

    def generation(self):
        """The energy rows. The financing has its own tests and its own limits."""
        with patch('gefi_quant.renewable.project_finance', return_value={'computationStatus': 'computed', 'debtTailMinor': '0'}):
            return renewable_v1_1(copy.deepcopy(self.data))['generation']

    def test_one_interval_for_each_of_1_to_120_periods(self):
        where, given = ('RENEWABLE_INTERVAL_LIMIT', 'intervals'), copy.deepcopy(self.data)
        (period,), (interval,) = given['project']['periods'], given['intervals']
        for project, intervals in ((None, [interval]), ({**given['project'], 'periods': (period,)}, [interval]), (given['project'], (interval,)),
                                   (given['project'], [interval] * 2), ({**given['project'], 'periods': []}, []), ({**given['project'], 'periods': [period] * 121}, [interval] * 121)):
            self.data = {**given, 'project': project, 'intervals': intervals}
            self.no(*where)
        self.data = {**given, 'project': {**given['project'], 'periods': [dict(period) for _ in range(120)]}, 'intervals': [interval] * 120}
        self.assertEqual(len(self.generation()), 120)

    def test_a_period_has_1_to_366_days_and_no_revenue_of_its_own(self):
        period = self.data['project']['periods'][0]
        for end in ('2024-01-01', '2025-01-02'):
            period['endExclusive'] = end
            self.no('RENEWABLE_INTERVAL_CONTEXT', 'period')
        period.update(endExclusive='2025-01-01', revenueMinor='1')
        self.no('RENEWABLE_INTERVAL_CONTEXT', 'period')
        period.update(endExclusive='2024-01-02', revenueMinor='0')
        self.assertEqual(self.generation()[0]['activeHours'], 24)

    def test_the_loss_of_output_is_followed_for_100_years(self):
        self.data['commercialOperationDate'] = '1924-01-01'
        self.assertEqual(self.generation()[0]['completedDegradationYears'], 100)
        self.data['commercialOperationDate'] = '1923-01-01'
        self.no('DEGRADATION_HORIZON', 'period')

    def test_capacity_and_contract_share(self):
        # 8,760 hours run at half of the capacity, less a tenth: 3,942 hours at full power.
        for capacity, energy in ((1, Fraction(3942, 1000)), (1_000_000_000, 3_942_000_000)):
            self.data['capacityMilliMw'] = capacity
            found = self.generation()[0]['generationMwh']
            self.assertEqual(Fraction(int(found['numerator']), int(found['denominator'])), energy)
        for capacity in (0, 1_000_000_001):
            self.data['capacityMilliMw'] = capacity
            self.no(RANGE, 'capacityMilliMw')
        self.data['capacityMilliMw'] = 1000
        self.data['intervals'][0]['contractSharePpm'] = 1_000_001
        self.no(RANGE, 'contractSharePpm')


def trade(number, at='0'):
    return {'seq': str(number), 'timestampNs': at, 'type': 'trade'}


def snapshot(levels):
    return {'seq': '1', 'timestampNs': '0', 'type': 'snapshot', 'bids': [{'price': '1', 'size': 1}] * (levels - 1), 'asks': [{'price': '2', 'size': 1}]}


def small(**change):
    return {**supplied(), 'hawkes': None, 'messages': [snapshot(2)], 'sampleTimesNs': ['0'], 'observationDelaysNs': ['0'], **change}


class ClockLimits(Refusals):
    def no(self, code, field, **change):
        self.refused(clock.hft_exact_clock, small(**change), code, field)

    def test_number_of_messages_times_and_delays(self):
        for name, code, most, item in (('messages', 'MESSAGE_LIMIT', 20_000, trade(1)), ('sampleTimesNs', 'SAMPLE_LIMIT', 1_000, '0'), ('observationDelaysNs', 'DELAY_LIMIT', 16, '0')):
            for rows in ((item,), [], [item] * (most + 1)):
                self.no(code, name, **{name: rows})
            self.assertEqual(len(clock._prepare(small(**{name: [item] * most}))[0][name]), most)

    def test_messages_and_price_levels(self):
        self.no('MESSAGE_TYPE', 'messages', messages=['trade'])
        for side in ('bids', 'asks'):
            self.no('SNAPSHOT_LEVELS', f'messages.{side}', messages=[{**snapshot(2), side: {}}])
        self.no('SNAPSHOT_LEVEL_LIMIT', 'messages', messages=[snapshot(20_001)])
        self.assertEqual(clock._prepare(small(messages=[snapshot(20_000)]))[3], 20_000)

    def test_the_work_is_counted_as_declared(self):
        # Five messages with two price levels: 7. Two times and three delays are 12 looks at the book.
        # 7 x (1 + 12) + 12 x 7 x 3 = 343, where 3 is the number of binary digits of 7.
        data = small(messages=[snapshot(2), {'seq': '2', 'timestampNs': '0', 'type': 'level', 'side': 'bid', 'price': '1', 'size': 2}, *map(trade, (3, 4, 5))],
                     sampleTimesNs=['0', '1'], observationDelaysNs=['0', '1', '2'])
        self.assertEqual(clock._prepare(data)[2:], (343, 2))
        data['hawkes'] = {'mu': '1', 'alpha': '0', 'beta': '1', 'windowStartNs': '0', 'windowEndNs': '0', 'timeUnitNs': '1'}
        self.assertEqual(clock._prepare(data)[2:], (343 + 3 * (2 + 2), 2))
        self.assertEqual(clock.MAX_WORK, 2_000_000)
        with patch.object(clock, 'MAX_WORK', 355):
            clock._prepare(data)
        with patch.object(clock, 'MAX_WORK', 354):
            self.refused(clock._prepare, data, 'REPLAY_WORK_LIMIT', 'messages/sampleTimesNs/observationDelaysNs')

    def test_first_and_last_times(self):
        most, hawkes = 10**12, {'mu': '1', 'alpha': '0', 'beta': '1', 'windowStartNs': '0', 'windowEndNs': '0', 'timeUnitNs': str(10**12)}
        normal = clock._prepare(small(dataCoverageEndNs='0', labelHorizonNs=str(most), observationDelaysNs=[str(most)], hawkes=hawkes))[0]
        self.assertEqual((normal['labelHorizonNs'], normal['observationDelaysNs'], normal['hawkes']['timeUnitNs'], normal['hawkes']['windowEndNs']), (most, [most], most, 0))
        self.no('CLOCK_RANGE', 'labelHorizonNs', labelHorizonNs=str(most + 1))
        self.no('CLOCK_RANGE', 'observationDelaysNs', observationDelaysNs=[str(most + 1)])
        self.no('CLOCK_RANGE', 'hawkes.timeUnitNs', hawkes={**hawkes, 'timeUnitNs': str(most + 1)})
        self.no('CLOCK_RANGE', 'hawkes.timeUnitNs', hawkes={**hawkes, 'timeUnitNs': '0'})


if __name__ == '__main__':
    unittest.main()
