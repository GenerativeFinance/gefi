"""GF-M69 value-low-vol-1.2.0: the hand study, and that no name, no rounding and nothing later decides."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.value_low_vol_110 import value_low_vol_screen as screen_110
from gefi_quant.value_low_vol_120 import value_low_vol_screen
from reference_study import execute

STUDY = json.loads((Path(__file__).parent / 'reference_studies/value-low-vol-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}


def of(case, **change):
    return {**deepcopy(CASES[case]), **change}


def first(request, **change):
    return {**request, 'securities': [{**request['securities'][0], **change}, *request['securities'][1:]]}


def code(request):
    try:
        value_low_vol_screen(request)
    except NumericalError as error:
        return error.code
    return None


class ValueLowVol120(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(STUDY)), 15)

    def test_in_earlier_versions_a_name_decided(self):
        chosen = lambda screen, request: {s['id'] for s in screen(request)['securities'] if s['valueSelected']}  # noqa: E731
        request = of('equal_values_at_the_edge')
        renamed = first(request, id='Z')
        self.assertEqual((chosen(screen_110, request), chosen(screen_110, renamed)), ({'D', 'A'}, {'D', 'B'}))
        self.assertEqual((chosen(value_low_vol_screen, request), chosen(value_low_vol_screen, renamed)), ({'D', 'A', 'B'}, {'D', 'Z', 'B'}))

    def test_earlier_versions_used_the_last_publication(self):
        self.assertEqual(screen_110(of('a_late_correction_of_an_old_period'))['securities'][0]['filing']['periodEnd'], '2026-09-30')

    def test_equal_movements_are_equal_when_the_price_also_grows(self):
        # Every second change is larger by the factor 1.2. An additional steady growth does not change the movement.
        request = of('equal_values_at_the_edge')
        for security, prices in zip(request['securities'], (('100', '100', '120'), ('100', '110', '145.2'), ('100', '130', '202.8'), ('100', '700', '5880'))):
            for close, price in zip(security['closes'], prices):
                close['priceMinor'] = price
        self.assertEqual(value_low_vol_screen(request)['screens']['lowVolatility']['tieGroups'], [['A', 'B', 'C', 'D']])
        self.assertEqual(sorted(s['lowVolRank'] for s in screen_110(request)['securities']), [1, 2, 3, 4])
        self.assertGreater(len({s['screenVolatility']['decimal'] for s in screen_110(request)['securities']}), 1)

    def test_book_values_that_differ_after_the_last_place(self):
        # 1 / 1000000000000 and 1 / 1000000000100 are both shown as 0.000000000001, and the first is larger.
        request = of('equal_values_at_the_edge')
        for security, shares in zip(request['securities'], ('10000000000', '10000000001')):
            security['filings'][0].update(bookEquityMinor='1', sharesOutstanding=shares)
        request['securities'][1]['closes'] = request['securities'][0]['closes']
        found = value_low_vol_screen(request)['securities'][:2]
        self.assertEqual([(s['bookToPriceDecimal'], s['valueRank']) for s in found], [('0.000000000001', 3), ('0.000000000001', 4)])

    def test_nothing_later_can_refuse(self):
        self.assertEqual(self.refused_before('nothing_after_the_date_is_seen'), 'DUPLICATE_FILING_PUBLICATION')

    def refused_before(self, case):
        with self.assertRaises(NumericalError) as raised:
            screen_110(of(case))
        return raised.exception.code

    def test_two_periods_can_come_out_on_one_day(self):
        request = of('a_late_correction_of_an_old_period')
        request['securities'][0]['filings'][1]['publishedOn'] = request['securities'][0]['filings'][0]['publishedOn']
        self.assertEqual(value_low_vol_screen(request)['securities'][0]['filing']['periodEnd'], '2026-12-31')

    def test_the_order_of_every_list_has_no_meaning(self):
        for case in CASES:
            if code(of(case)) is not None or case == 'proof_required_blocked':
                continue
            out, request = value_low_vol_screen(of(case)), of(case)
            for security in request['securities']:
                security['filings'].reverse()
                security['corporateActions'].reverse()
            request['securities'].reverse()
            turned = value_low_vol_screen(request)
            self.assertEqual((out['screens'], out['securities'], out['staleSecurities']), (turned['screens'], turned['securities'][::-1], turned['staleSecurities']), case)

    def test_the_last_day_that_is_allowed(self):
        row = lambda case, **change: value_low_vol_screen(of(case, **change))['securities'][0]  # noqa: E731
        for days, status in ((244, 'eligible'), (243, 'stale_filing')):
            self.assertEqual(row('the_last_period_is_too_old', maxFilingAgeDays=days)['valueStatus'], status)
        for days, status in ((17, 'fresh'), (16, 'stale')):
            self.assertEqual(row('an_old_price_is_used_and_marked', maxPriceAgeDays=days)['priceFreshness']['status'], status)
        request = of('movements_implied_by_options')
        near = lambda **change: [s['lowVolStatus'] for s in value_low_vol_screen({**request, 'impliedVolatility': {**request['impliedVolatility'], **change}})['securities'][1:3]]  # noqa: E731
        self.assertEqual(near(), ['implied_tenor_mismatch', 'stale_implied_volatility'])
        self.assertEqual(near(tenorToleranceDays=6, maxQuoteAgeDays=4), ['eligible', 'eligible'])

    def test_accounts_that_come_out_on_the_date_count(self):
        request = of('the_last_publication_of_the_last_period')
        request['securities'][0]['filings'][0]['publishedOn'] = '2027-03-01'
        self.assertEqual(value_low_vol_screen(request)['securities'][0]['bookToPrice'], {'numerator': '1', 'denominator': '2'})

    def test_shares_that_were_counted_on_the_day_of_a_split(self):
        request = of('splits_change_shares_and_prices')
        request['securities'][0]['filings'][0].update(sharesAsOf='2027-02-10')
        request['securities'][0]['corporateActions'][0].update(effectiveDate='2027-02-10')
        self.assertEqual(value_low_vol_screen(request)['securities'][0]['adjustedShares'], {'numerator': '10', 'denominator': '1'})

    def test_the_part_that_is_kept_is_rounded_up(self):
        wanted = lambda part: value_low_vol_screen(of('four_kinds_of_agreement', selectionFraction=part))['screens']['value']  # noqa: E731
        for part, count in (('0.000001', 1), ('0.25', 1), ('0.250000000001', 2), ('0.75', 3), ('1', 4)):
            self.assertEqual((wanted(part)['wanted'], wanted(part)['selected']), (count, count))

    def test_the_longest_gap_that_is_allowed(self):
        request = of('prices_with_gaps')
        request['securities'][0]['closes'][1]['date'] = '2027-02-24'
        self.assertEqual(value_low_vol_screen(request)['securities'][0]['lowVolStatus'], 'eligible')

    def test_refusals(self):
        base = of('four_kinds_of_agreement')
        filing, close = base['securities'][0]['filings'][0], base['securities'][0]['closes'][0]
        splits = lambda *ratios: first(base, corporateActions=[{'effectiveDate': '2027-02-26', 'splitRatio': r} for r in ratios])  # noqa: E731
        for expected, request in (
            ('INPUT_FIELDS', []), ('INPUT_FIELDS', {**base, 'note': ''}), ('ASSURANCE_POLICY', {**base, 'requestedAssurance': 'some'}),
            ('INVALID_DATE', {**base, 'asOf': '2027-02-30'}), ('PRICE_BASIS', {**base, 'priceBasis': 'adjusted'}),
            ('INVALID_FREQUENCY', {**base, 'returnFrequency': 'yearly'}), ('ANNUALISATION_MISMATCH', {**base, 'annualisationPeriods': 52}),
            ('VOLATILITY_SOURCE', {**base, 'volatilitySource': 'both'}), ('SELECTION_FRACTION', {**base, 'selectionFraction': '0'}),
            ('SELECTION_FRACTION', {**base, 'selectionFraction': '1.01'}), ('INVALID_CURRENCY', {**base, 'currency': 'usd'}),
            ('INVALID_INTEGER', {**base, 'lookbackReturns': 1}), ('INVALID_INTEGER', {**base, 'maxPriceAgeDays': -1}), ('SECURITIES', {**base, 'securities': []}),
            ('DUPLICATE_ID', first(base, id='B')), ('CURRENCY_MISMATCH', first(base, currency='EUR')), ('INVALID_LIST', first(base, closes=None)),
            ('FILING_DATES', first(base, filings=[{**filing, 'publishedOn': '2026-12-30'}])), ('FILING_DATES', first(base, filings=[{**filing, 'sharesAsOf': '2027-02-11'}])),
            ('NONPOSITIVE_SHARES', first(base, filings=[{**filing, 'sharesOutstanding': '0'}])), ('NONPOSITIVE_PRICE', first(base, closes=[{**close, 'priceMinor': '0'}])),
            ('PRICE_DATES_ORDER', first(base, closes=[close, close])), ('INVALID_SPLIT_RATIO', splits('0')), ('DUPLICATE_CORPORATE_ACTION', splits('2', '3')),
            ('INVALID_VOLATILITY', first(base, impliedVolatility={'observedOn': '2027-03-01', 'tenorDays': 30, 'annualisedVol': '0'})),
        ):
            self.assertEqual(code(request), expected)

    def test_the_request_is_not_changed(self):
        request = of('splits_change_shares_and_prices')
        value_low_vol_screen(request)
        self.assertEqual(request, CASES['splits_change_shares_and_prices'])


if __name__ == '__main__':
    unittest.main()
