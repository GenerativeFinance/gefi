"""One dated paper ledger (#1545). Synthetic; every expected value is worked by hand in the comments."""
from copy import deepcopy
from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from paper_ledger import read_ledger


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def event(key, kind, date, sequence=1, **rest):
    return dict(id=key, kind=kind, effectiveOn=date, availableOn=date, sequence=sequence, **rest)


def paid(date, key):
    return dict(settledOn=date, receiptId=key)


def base():
    return dict(
        reportingCurrency='USD', currencies=[dict(currency='USD', minorDigits=2), dict(currency='EUR', minorDigits=2)],
        assets=[dict(assetId='ABC', currency='USD', openingShareBasisId='abc-0'), dict(assetId='DEF', currency='EUR', openingShareBasisId='def-0')],
        openingDate='2026-02-01', asOf='2026-02-06', eventsCompleteThrough='2026-02-06',
        openingHoldings=[dict(assetId='ABC', shares='10')], openingCash=[dict(currency='USD', amountMinor='100000')],
        events=[
            event('to-eur', 'fx', '2026-02-02', sellCurrency='USD', sellMinor='22000', buyCurrency='EUR', buyMinor='20000', settlesOn='2026-02-04', settlement=paid('2026-02-04', 'r1')),
            event('buy-def', 'trade', '2026-02-03', assetId='DEF', side='buy', quantity='4', unitPriceMinor='2500', considerationMinor='10000', feeMinor='50', settlesOn='2026-02-05', settlement=paid('2026-02-05', 'r2')),
            event('split', 'split', '2026-02-04', assetId='ABC', newShares=2, oldShares=1, outputShareBasisId='abc-1'),
            event('dividend', 'dividend', '2026-02-05', assetId='ABC', perShareMinor='30', settlesOn='2026-02-10', settlement=None),
            event('sell-abc', 'trade', '2026-02-06', assetId='ABC', side='sell', quantity='5', unitPriceMinor='4900', considerationMinor='24500', feeMinor='100', settlesOn='2026-02-09', settlement=None),
            event('deposit', 'flow', '2026-02-06', 2, currency='USD', amountMinor='50000'),
            event('custody', 'fee', '2026-02-06', 3, currency='USD', amountMinor='500')],
        marks=[dict(assetId='ABC', unitPriceMinor='4900', shareBasisId='abc-1', observedOn='2026-02-06', availableOn='2026-02-06'),
               dict(assetId='DEF', unitPriceMinor='2600', shareBasisId='def-0', observedOn='2026-02-06', availableOn='2026-02-06')],
        rates=[dict(currency='EUR', reportingPerUnit='1.12', observedOn='2026-02-06', availableOn='2026-02-06')],
        maxMarkAgeDays=1, maxRateAgeDays=1, statement=None)


def by(rows, key):
    return {row[key]: row for row in rows}


class PaperLedger(unittest.TestCase):
    def refused(self, code, config):
        with self.assertRaises(NumericalError) as caught:
            read_ledger(config)
        self.assertEqual(caught.exception.code, code)

    def test_worked_ledger(self):
        config = base()
        before = deepcopy(config)
        result = read_ledger(config)
        self.assertEqual((config, result), (before, read_ledger(config)))
        cash, held = by(result['cash'], 'currency'), by(result['holdings'], 'assetId')
        self.assertEqual({k: exact(v['shares']) for k, v in held.items()}, {'ABC': 15, 'DEF': 4})
        self.assertEqual({k: v['dividendsMinor'] for k, v in held.items()}, {'ABC': '600', 'DEF': '0'})
        # USD: 100,000 - 22,000 + 50,000 - 500. The dividend (20 x 30) and the sale (24,500 - 100) are owed, not cash.
        self.assertEqual((cash['USD']['settledMinor'], cash['USD']['receivableMinor'], cash['USD']['payableMinor'], cash['USD']['availableMinor']), ('127500', '25000', '0', '127500'))
        self.assertEqual((cash['USD']['flowsMinor'], cash['USD']['feesMinor'], cash['USD']['dividendsMinor'], cash['USD']['tradesMinor'], cash['USD']['fxMinor']), ('50000', '-600', '600', '24500', '-22000'))
        self.assertEqual((cash['EUR']['settledMinor'], cash['EUR']['feesMinor'], cash['EUR']['tradesMinor'], cash['EUR']['fxMinor']), ('9950', '-50', '-10000', '20000'))
        # 15 x 4,900 + 127,500 + 25,000 + 1.12 x (4 x 2,600 + 9,950)
        self.assertEqual((result['status'], exact(result['navMinor']), result['navRoundedMinor']), ('valued_paper', 248_792, '248792'))

    def test_settling_a_receivable_moves_cash_but_not_value(self):
        config = base()
        config['events'][4].update(settlesOn='2026-02-06', settlement=paid('2026-02-06', 'r3'))
        result = read_ledger(config)
        self.assertEqual((by(result['cash'], 'currency')['USD']['settledMinor'], exact(result['navMinor'])), ('151900', 248_792))

    def test_an_unsettled_purchase_reduces_available_cash_only(self):
        config = base()
        config['events'][1]['settlement'] = None
        result = read_ledger(config)
        euro = by(result['cash'], 'currency')['EUR']
        self.assertEqual((euro['settledMinor'], euro['payableMinor'], euro['availableMinor'], exact(result['navMinor'])), ('20000', '10050', '9950', 248_792))
        self.assertEqual([(row['eventId'], row['overdue']) for row in result['pending']], [('buy-def', True), ('dividend', False), ('sell-abc', False)])

    def test_an_item_due_on_the_cutoff_date_is_not_yet_overdue(self):
        for due, overdue in (('2026-02-05', True), ('2026-02-06', False)):
            config = base()
            config['events'][3]['settlesOn'] = due
            with self.subTest(due=due):
                self.assertEqual(by(read_ledger(config)['pending'], 'eventId')['dividend']['overdue'], overdue)

    def test_split_dividend_and_conversion_conserve_value(self):
        plain = base() | {'events': [], 'marks': [dict(assetId='ABC', unitPriceMinor='10000', shareBasisId='abc-0', observedOn='2026-02-06', availableOn='2026-02-06')]}
        self.assertEqual(exact(read_ledger(plain)['navMinor']), 200_000)
        # Two for one halves the price; 100 a share is then paid out of it; 11,200 converts to 10,000 at the valuation rate.
        moved = base()
        moved['events'] = [moved['events'][2], moved['events'][3] | {'perShareMinor': '100'}, moved['events'][0] | {'sellMinor': '11200', 'buyMinor': '10000'}]
        moved['marks'] = [moved['marks'][0] | {'unitPriceMinor': '4900'}]
        self.assertEqual(exact(read_ledger(moved)['navMinor']), 200_000)

    def test_currencies_with_different_minor_units(self):
        config = base() | {'events': [], 'openingHoldings': [], 'marks': [], 'openingCash': [dict(currency='JPY', amountMinor='1001')],
                           'currencies': [dict(currency='USD', minorDigits=2), dict(currency='JPY', minorDigits=0), dict(currency='EUR', minorDigits=2)],
                           'rates': [dict(currency='JPY', reportingPerUnit='0.0065', observedOn='2026-02-06', availableOn='2026-02-06')]}
        # 1,001 yen x 0.0065 = 6.5065 dollars.
        result = read_ledger(config)
        self.assertEqual((exact(result['navMinor']), result['navRoundedMinor']), (Fraction(65065, 100), '651'))

    def test_every_missing_or_stale_input_is_named_and_value_withheld(self):
        config = base()
        config['marks'], config['rates'] = [config['marks'][0] | {'observedOn': '2026-02-04', 'availableOn': '2026-02-04'}], []
        result = read_ledger(config)
        self.assertEqual({(row['item'], row['reason']) for row in result['reasons']}, {('EUR', 'MISSING_RATE'), ('ABC', 'STALE_MARK'), ('DEF', 'MISSING_MARK')})
        self.assertEqual((result['status'], result['navMinor'], result['navRoundedMinor']), ('unavailable', None, None))
        self.assertEqual(by(result['cash'], 'currency')['USD']['settledMinor'], '127500')

    def test_unusable_observations(self):
        for table, index, change, item, reason in (
                ('marks', 0, {'shareBasisId': 'abc-0'}, 'ABC', 'MARK_SHARE_BASIS_MISMATCH'), ('marks', 0, {'availableOn': '2026-02-07'}, 'ABC', 'MARK_NOT_AVAILABLE_AT_CUTOFF'),
                ('rates', 0, {'observedOn': '2026-02-04', 'availableOn': '2026-02-04'}, 'EUR', 'STALE_RATE'), ('rates', 0, {'availableOn': '2026-02-07'}, 'EUR', 'RATE_NOT_AVAILABLE_AT_CUTOFF')):
            config = base()
            config[table][index].update(change)
            with self.subTest(reason=reason):
                self.assertEqual(read_ledger(config)['reasons'], [{'item': item, 'reason': reason}])
        config = base() | {'maxMarkAgeDays': 10}
        config['marks'][0].update(observedOn='2026-02-03', availableOn='2026-02-03')
        self.assertEqual(read_ledger(config)['reasons'], [{'item': 'ABC', 'reason': 'MARK_BEFORE_SHARE_BASIS'}])

    def test_incomplete_events_withhold_everything(self):
        result = read_ledger(base() | {'eventsCompleteThrough': '2026-02-05'})
        self.assertEqual((result['status'], result['reasons'][0]['reason'], result['navMinor']), ('unavailable', 'EVENT_COVERAGE_INCOMPLETE', None))
        self.assertNotIn('holdings', result)

    def test_statement_differences_are_reported_and_never_adjusted(self):
        agreed = dict(statementId='custodian-1', holdings=[dict(assetId='ABC', shares='15'), dict(assetId='DEF', shares='4')],
                      settledCash=[dict(currency='USD', amountMinor='127500'), dict(currency='EUR', amountMinor='9950')])
        self.assertEqual(read_ledger(base() | {'statement': agreed})['reconciliation']['status'], 'agrees')
        other = agreed | {'holdings': [dict(assetId='ABC', shares='20'), dict(assetId='XYZ', shares='1')], 'settledCash': [dict(currency='USD', amountMinor='127501')]}
        result = read_ledger(base() | {'statement': other})
        self.assertEqual({(row['item'], exact(row['difference'])) for row in result['reconciliation']['differences']}, {('ABC', -5), ('DEF', 4), ('XYZ', -1), ('EUR', 9950), ('USD', -1)})
        self.assertEqual((result['reconciliation']['status'], exact(result['navMinor'])), ('differences', 248_792))

    def test_a_declared_future_event_is_not_booked(self):
        config = base()
        config['events'].append(event('later', 'split', '2026-02-06', 4, assetId='DEF', newShares=3, oldShares=1, outputShareBasisId='def-1') | {'effectiveOn': '2026-02-20'})
        self.assertEqual(read_ledger(config), read_ledger(base()))

    def test_refusals(self):
        def edit(index, **change):
            config = base()
            config['events'][index].update(change)
            return config
        for code, config in (
                ('CONSIDERATION_NOT_RECONCILED', edit(1, considerationMinor='10001')), ('LONG_HOLDING_REQUIRED', edit(4, quantity='21', considerationMinor='102900')),
                ('CASH_OVERDRAWN', edit(0, settlement=None)), ('CASH_OVERDRAWN', edit(0, settlement=paid('2026-02-06', 'r1'))), ('DUPLICATE_SETTLEMENT_RECEIPT', edit(1, settlement=paid('2026-02-05', 'r1'))),
                ('SETTLEMENT_OUTSIDE_SNAPSHOT', edit(3, settlement=paid('2026-02-07', 'r9'))), ('SETTLEMENT_ORDER', edit(3, settlesOn='2026-02-04')),
                ('EVENT_OUTSIDE_SNAPSHOT', edit(6, availableOn='2026-02-07')), ('EVENT_OUTSIDE_SNAPSHOT', edit(0, effectiveOn='2026-01-31')), ('DUPLICATE_EVENT_OR_SEQUENCE', edit(5, sequence=1)),
                ('DUPLICATE_EVENT_OR_SEQUENCE', edit(5, id='custody')), ('SAME_CURRENCY', edit(0, buyCurrency='USD')), ('UNKNOWN_ASSET', edit(2, assetId='XYZ')), ('INVALID_SIDE', edit(1, side='short')),
                ('DUPLICATE_SHARE_BASIS', edit(2, outputShareBasisId='def-0')), ('UNSUPPORTED_EVENT', base() | {'events': [dict(kind='merger')]}), ('UNSUPPORTED_EVENT', base() | {'events': [dict(kind=['fx'])]}),
                ('UNEXPECTED_RATE', base() | {'rates': [base()['rates'][0] | {'currency': 'USD'}]}), ('DUPLICATE_ROW', base() | {'marks': [base()['marks'][0]] * 2})):
            with self.subTest(code=code):
                self.refused(code, config)


if __name__ == '__main__':
    unittest.main()
