"""One ledger feeding performance, risk and the rebalance check (#1545). Synthetic; expected values are worked by hand."""
from copy import deepcopy
from fractions import Fraction
import unittest

from gefi_quant.cash import NumericalError
from paper_portfolio import check_rebalance, read_portfolio
from test_paper_funded_replay import config as proposal_config, review


def exact(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


def event(key, kind, date, sequence=1, **rest):
    return dict(id=key, kind=kind, effectiveOn=date, availableOn=date, sequence=sequence, **rest)


def valuation(date, abc, basis, held, rate):
    row = dict(observedOn=date, availableOn=date)
    return dict(date=date, snapshotId=f'v-{date}', marks=[dict(assetId='ABC', unitPriceMinor=abc, shareBasisId=basis, **row), dict(assetId='DEF', unitPriceMinor=held, shareBasisId='def-0', **row)],
                rates=[dict(currency='EUR', reportingPerUnit=rate, **row)])


def side(date, end, rows, snapshot):
    return dict(start=date, end=end, snapshotId=snapshot, openingBoundaryFlowMinor='0', groups=[dict(id=k, openingMinor=str(a), closingMinor=str(b)) for k, a, b in rows])


def base():
    """2 Feb: 10 ABC x 10,000 + 10 DEF x 1,000 x 1.10 + 89,000 cash = 200,000.
    3 Feb: deposit 50,000, buy 5 ABC at 10,900 with a fee of 100. 15 x 11,000 + 12,000 + 84,400 = 261,400.
    4 Feb: ABC splits two for one; DEF pays 50 a share, then all 10 are sold at 960 while marked at 950.
           30 x 5,600 + 84,400 + 1.2 x (500 + 9,600) = 264,520."""
    return dict(
        id='paper-1', groups={'ABC': 'us', 'DEF': 'europe'}, issuers={'ABC': 'abc-inc', 'DEF': 'def-sa'}, statement=None,
        ledger=dict(reportingCurrency='USD', currencies=[dict(currency='USD', minorDigits=2), dict(currency='EUR', minorDigits=2)],
                    assets=[dict(assetId='ABC', currency='USD', openingShareBasisId='abc-0'), dict(assetId='DEF', currency='EUR', openingShareBasisId='def-0')],
                    openingDate='2026-02-02', eventsCompleteThrough='2026-02-04', openingHoldings=[dict(assetId='ABC', shares='10'), dict(assetId='DEF', shares='10')],
                    openingCash=[dict(currency='USD', amountMinor='89000')], maxMarkAgeDays=0, maxRateAgeDays=0, events=[
                        event('deposit', 'flow', '2026-02-03', currency='USD', amountMinor='50000'),
                        event('buy', 'trade', '2026-02-03', 2, assetId='ABC', side='buy', quantity='5', unitPriceMinor='10900', considerationMinor='54500', feeMinor='100', settlesOn='2026-02-04', settlement=dict(settledOn='2026-02-04', receiptId='r1')),
                        event('split', 'split', '2026-02-04', assetId='ABC', newShares=2, oldShares=1, outputShareBasisId='abc-1'),
                        event('dividend', 'dividend', '2026-02-04', 2, assetId='DEF', perShareMinor='50', settlesOn='2026-02-06', settlement=None),
                        event('sell', 'trade', '2026-02-04', 3, assetId='DEF', side='sell', quantity='10', unitPriceMinor='960', considerationMinor='9600', feeMinor='0', settlesOn='2026-02-06', settlement=None)]),
        valuations=[valuation('2026-02-02', '10000', 'abc-0', '1000', '1.1'), valuation('2026-02-03', '11000', 'abc-0', '1000', '1.2'), valuation('2026-02-04', '5600', 'abc-1', '950', '1.2')],
        benchmark=[side('2026-02-02', '2026-02-03', [('us', 50, 54), ('europe', 25, 26), ('cash_and_trading', 25, 25)], 'b1'),
                   side('2026-02-03', '2026-02-04', [('us', 54, 55), ('europe', 26, 26), ('cash_and_trading', 25, 25)], 'b2')],
        confidencePpm=500_000, stress=[dict(id='fall', modelVersion='shock-1', changePpm={'ABC': -100_000})],
        mandate=dict(id='m', version='1', limits=dict(maxIssuerPpm=700_000, maxDrawdownPpm=0, maxShortfallPpm=0, maxStressLossPpm=50_000)))


TWR = Fraction(211_400, 200_000) * Fraction(264_520, 261_400) - 1


class PaperPortfolio(unittest.TestCase):
    def test_worked_performance_reconciles_to_the_ledger(self):
        config = base()
        before = deepcopy(config)
        result = read_portfolio(config)
        self.assertEqual(config, before)
        self.assertEqual([row['navMinor'] for row in result['valuations']], ['200000', '261400', '264520'])
        performance = result['performance']
        self.assertEqual((performance['status'], exact(performance['timeWeightedReturn'])), ('computed', TWR))
        detail = performance['detail']
        self.assertEqual((exact(detail['portfolioTimeWeightedReturn']), detail['attribution']['status']), (TWR, 'computed'))
        self.assertEqual(exact(detail['attribution']['activeReturn']), TWR - (Fraction(105, 100) * Fraction(106, 105) - 1))

    def test_each_group_keeps_its_opening_holding_and_dealing_falls_in_cash(self):
        config, seen = base(), {}
        import paper_portfolio
        original = paper_portfolio.read_paper_performance
        self.addCleanup(setattr, paper_portfolio, 'read_paper_performance', original)
        paper_portfolio.read_paper_performance = lambda request: seen.update(request) or original(request)
        read_portfolio(config)
        self.assertEqual([(p['openingBoundaryFlowMinor'], {g['id']: (g['openingMinor'], g['closingMinor']) for g in p['groups']}) for p in seen['portfolio']], [
            # Cash gains 400: five shares bought 100 below the mark, less the fee of 100.
            ('0', {'us': ('100000', '110000'), 'europe': ('11000', '12000'), 'cash_and_trading': ('89000', '89400')}),
            # Europe: 9,500 + 500 dividend at 1.2. Cash gains 120: ten shares sold 10 above the mark at 1.2.
            ('50000', {'us': ('165000', '168000'), 'europe': ('12000', '12000'), 'cash_and_trading': ('84400', '84520')})])

    def test_risk_uses_the_last_ledger_and_a_history_without_deposits(self):
        report = read_portfolio(base())['risk']['report']
        self.assertEqual((report['netAssetValueMinor'], report['concentration']['issuers'], report['concentration']['sharePpm']), ('264520', {'abc-inc': '168000'}, 635_113))
        # Both days gained, so there is no drawdown, and the worst day is a gain of 3,120 on 261,400.
        self.assertEqual((report['drawdown']['lossPpm'], report['expectedShortfall']['lossPpm']), (0, -11_936))
        self.assertEqual((report['stress'][0]['changeMinor'], report['mandate']['state']), ('-16800', 'breach'))

    def test_an_older_rate_makes_a_converted_holding_stale_for_risk(self):
        config = base()
        config['ledger']['events'].pop()
        config['ledger']['maxRateAgeDays'] = 1
        config['valuations'][2]['rates'] = config['valuations'][1]['rates']
        result = read_portfolio(config)
        self.assertIsNotNone(result['ledger']['navMinor'])
        self.assertEqual(result['risk']['report']['notCurrentlyPriced'], [{'id': 'DEF', 'state': 'stale', 'markDate': '2026-02-03'}])

    def test_a_date_uses_only_what_was_known_then(self):
        config = base()
        config['ledger']['events'][0]['availableOn'] = '2026-02-04'
        config['ledger']['openingCash'][0]['amountMinor'] = '189000'
        result = read_portfolio(config)
        self.assertEqual([row['navMinor'] for row in result['valuations']], ['300000', '311400', '364520'])
        self.assertEqual((result['performance']['status'], result['performance']['reason']), ('unavailable', 'EVENT_LEARNED_LATE'))
        self.assertEqual(result['risk']['report']['drawdown'], {'status': 'at_least', 'basis': 'measured', 'lossPpm': 0})

    def test_a_missing_middle_date(self):
        config = base()
        config['valuations'][1]['marks'] = config['valuations'][1]['marks'][:1]
        result = read_portfolio(config)
        self.assertEqual((result['valuations'][1]['navMinor'], result['valuations'][1]['reasons']), (None, [{'item': 'DEF', 'reason': 'MISSING_MARK'}]))
        self.assertEqual(result['performance']['reason'], 'EVENT_ON_UNVALUED_DATE')
        # Without dealing on that date the return is still exact: 10 x 2 x 5,600 + 12,120 + 89,000 = 213,120.
        config['ledger']['events'] = config['ledger']['events'][2:]
        result = read_portfolio(config)
        self.assertEqual((exact(result['performance']['timeWeightedReturn']), result['performance']['periods']), (Fraction(213_120, 200_000) - 1, 1))
        self.assertEqual(result['performance']['detail']['attribution']['reason'], 'BENCHMARK_PERIODS_MISMATCH')
        self.assertEqual((result['risk']['report']['window']['observedDays'], result['risk']['report']['expectedShortfall']['status']), (2, 'unavailable'))

    def test_missing_first_or_last_value_withholds_performance(self):
        for position in (0, 2):
            config = base()
            config['valuations'][position]['rates'] = []
            with self.subTest(position=position):
                self.assertEqual(read_portfolio(config)['performance']['reason'], 'FIRST_OR_LAST_DATE_NOT_VALUED')
        # DEF is fully sold, so only euro cash lacks a rate; a total without it would look complete.
        self.assertEqual(read_portfolio(config)['risk'], {'status': 'unavailable', 'reason': 'CASH_NOT_VALUED'})

    def test_a_sold_holding_still_needs_a_closing_price(self):
        config = base()
        config['valuations'][2]['marks'].pop()
        result = read_portfolio(config)
        self.assertEqual((result['valuations'][2]['navMinor'], result['performance']['reason']), ('264520', 'OPENING_HOLDING_NOT_PRICED'))

    def test_no_opening_cash_keeps_the_return_but_not_the_detail(self):
        config = base()
        config['ledger'].update(events=[], openingCash=[])
        config['ledger']['openingHoldings'].pop()
        config['valuations'][2]['marks'][0].update(unitPriceMinor='12100', shareBasisId='abc-0')
        result = read_portfolio(config)['performance']
        self.assertEqual((exact(result['timeWeightedReturn']), result['detail']['attribution']['reason']), (Fraction(21, 100), 'BENCHMARK_GROUPS_MISMATCH'))
        # Buying with money not yet paid makes the cash group negative.
        config['ledger']['events'] = [event('buy', 'trade', '2026-02-03', assetId='ABC', side='buy', quantity='1', unitPriceMinor='11000', considerationMinor='11000', feeMinor='0', settlesOn='2026-02-09', settlement=None)]
        full = read_portfolio(config)
        # 110,000 of 100,000; then 11 x 12,100 - 11,000 = 122,100 of 110,000.
        self.assertEqual((exact(full['performance']['timeWeightedReturn']), full['performance']['detail'], full['performance']['detailReason']), (Fraction(221, 1000), None, 'GROUP_NOT_ATTRIBUTABLE'))
        self.assertEqual(full['risk'], {'status': 'unavailable', 'reason': 'NET_CASH_NEGATIVE'})

    def test_refusals(self):
        def edit(**change):
            return base() | change
        early = base()
        early['valuations'] = early['valuations'][::-1]
        for code, config in (('DATE_ORDER', early), ('EVERY_ASSET_REQUIRED', edit(groups={'ABC': 'us'})), ('EVERY_ASSET_REQUIRED', edit(issuers=[])),
                             ('RESERVED_GROUP', edit(groups={'ABC': 'cash_and_trading', 'DEF': 'x'})), ('ROW_LIMIT', edit(valuations=base()['valuations'][:1]))):
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                read_portfolio(config)
            self.assertEqual(caught.exception.code, code)

    def test_incomplete_events_stop_the_report(self):
        config = base()
        config['ledger']['eventsCompleteThrough'] = '2026-02-03'
        result = read_portfolio(config)
        self.assertEqual((result['status'], result['reason']), ('unavailable', 'EVENT_COVERAGE_INCOMPLETE'))
        self.assertNotIn('performance', result)


class Rebalance(unittest.TestCase):
    def ledger(self, change=lambda config: None):
        config = base()
        config['ledger'].update(events=[], assets=[dict(assetId=k, currency='USD', openingShareBasisId=k) for k in ('sale', 'purchase')],
                                openingHoldings=[dict(assetId='sale', shares='5')], openingCash=[dict(currency='USD', amountMinor='100')])
        config.update(groups={'sale': 'a', 'purchase': 'b'}, issuers={'sale': 'a', 'purchase': 'b'}, stress=[dict(id='s', modelVersion='1', changePpm={'sale': 0})])
        for row in config['valuations']:
            row.update(rates=[], marks=[dict(assetId='sale', unitPriceMinor='98', shareBasisId='sale', observedOn=row['date'], availableOn=row['date'])])
        change(config)
        return read_portfolio(config)['ledger']

    def test_a_matching_proposal_replays_with_its_partial_fill_and_no_orders(self):
        proposal = proposal_config()
        result = check_rebalance(self.ledger(), proposal, review(proposal))
        self.assertEqual((result['status'], result['liveOrderCount'], result['positions'][1]['residualTargetShares']), ('funded_paper_readback', 0, 1))

    def test_a_proposal_that_does_not_start_from_the_ledger_is_blocked(self):
        ledger = self.ledger()
        ledger['cash'][0]['availableMinor'], ledger['holdings'][0]['shares'] = '99', {'numerator': '6', 'denominator': '1'}
        ledger['holdings'][1]['currency'] = 'EUR'
        proposal = proposal_config()
        result = check_rebalance(ledger, proposal, review(proposal))
        self.assertEqual((result['status'], result['reason'], result['liveOrderCount']), ('blocked', 'PROPOSAL_DOES_NOT_MATCH_LEDGER', 0))
        self.assertEqual([row['reason'] for row in result['differences']], ['AVAILABLE_CASH_DIFFERS', 'OPENING_SHARES_DIFFER', 'ASSET_NOT_IN_LEDGER_CURRENCY'])
        self.assertNotIn('positions', result)

    def test_a_book_without_a_usable_price_or_rate_is_not_rebalanced(self):
        def euro(config):
            config['ledger']['openingCash'].append(dict(currency='EUR', amountMinor='1'))
        def unpriced(config):
            config['valuations'][-1]['marks'] = []
        def stale(config):
            config['valuations'][-1]['marks'][0].update(observedOn='2026-02-03', availableOn='2026-02-03')
        # Shares and spendable dollars still match the proposal exactly; only the valuation is missing.
        for change, item, reason in ((unpriced, 'sale', 'MISSING_MARK'), (stale, 'sale', 'STALE_MARK'), (euro, 'EUR', 'MISSING_RATE')):
            with self.subTest(reason=reason):
                proposal = proposal_config()
                result = check_rebalance(self.ledger(change), proposal, review(proposal))
                self.assertEqual((result['status'], result['reason'], result['differences'], result['liveOrderCount']), ('blocked', 'LEDGER_NOT_VALUED', [{'item': item, 'reason': reason}], 0))
                self.assertNotIn('positions', result)

    def test_any_difference_from_the_custodian_blocks_the_rebalance(self):
        def statement(shares, cash):
            return lambda config: config.update(statement=dict(
                statementId='s1', holdings=[dict(assetId='sale', shares=shares)], settledCash=[dict(currency='USD', amountMinor=cash)]))
        proposal = proposal_config()
        for shares, cash in (('4', '100'), ('5', '99')):
            with self.subTest(shares=shares, cash=cash):
                ledger = self.ledger(statement(shares, cash))
                self.assertEqual(ledger['status'], 'valued_paper')
                result = check_rebalance(ledger, proposal, review(proposal))
                self.assertEqual((result['status'], result['reason'], result['liveOrderCount']), ('blocked', 'CUSTODIAN_STATEMENT_DIFFERS', 0))
                self.assertEqual(result['differences'], ledger['reconciliation']['differences'])
                self.assertEqual(len(result['differences']), 1)
                self.assertNotIn('positions', result)
        agreed = check_rebalance(self.ledger(statement('5', '100')), proposal, review(proposal))
        self.assertEqual((agreed['status'], agreed['custodianStatement']), ('funded_paper_readback', 'agrees'))
        self.assertEqual(check_rebalance(self.ledger(), proposal, review(proposal))['custodianStatement'], 'no_statement')

    def test_the_result_names_the_ledger_date(self):
        proposal = proposal_config()
        self.assertEqual(check_rebalance(self.ledger(), proposal, review(proposal))['ledgerAsOf'], '2026-02-04')

    def test_an_unreviewed_proposal_stays_blocked(self):
        proposal = proposal_config()
        self.assertEqual(check_rebalance(self.ledger(), proposal, review(proposal, 'planner'))['reason'], 'INDEPENDENT_BOUND_PAPER_REVIEW_REQUIRED')


if __name__ == '__main__':
    unittest.main()
