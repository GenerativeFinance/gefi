import copy, math
from fractions import Fraction as F
import unittest
from gefi_quant.value_low_vol import value_low_vol_screen, compare_screen_history
from gefi_quant.cash import NumericalError

DATES = ['2026-06-24', '2026-06-25', '2026-06-26', '2026-06-29', '2026-06-30']


def closes(prices, extra=()):
    return [dict(date=d, priceMinor=p) for d, p in zip(DATES, prices)] + list(extra)


def filing(published, period_end, book, shares, currency='USD'):
    return dict(publishedOn=published, periodEnd=period_end, currency=currency, bookEquityMinor=book,
                sharesOutstanding=shares, sharesAsOf=period_end)


def quote(observed, tenor, vol):
    return dict(observedOn=observed, tenorDays=tenor, annualisedVol=vol)


def sec(sid, filings, prices, iv=None, actions=(), extra=()):
    return dict(id=sid, currency='USD', filings=filings, corporateActions=list(actions), closes=closes(prices, extra),
                impliedVolatility=iv)


def config():
    q1 = '2026-03-31'
    return dict(asOf='2026-06-30', currency='USD', priceBasis='as_traded', maxFilingAgeDays=200, returnFrequency='daily',
                annualisationPeriods=252, lookbackReturns=4, volatilitySource='realised',
                impliedVolatility=dict(targetTenorDays=30, tenorToleranceDays=2, maxQuoteAgeDays=1), selectionFraction='0.5',
                securities=[
                    # A: plain; a close after asOf (5000) must be ignored.
                    sec('A', [filing('2026-05-10', q1, '50000000', '1000000')], ['1000', '1100', '1000', '1100', '1000'],
                        quote('2026-06-30', 30, '0.25'), extra=[dict(date='2026-07-01', priceMinor='5000')]),
                    # B: 2-for-1 split effective 2026-06-29, inside the lookback; thin options (91d tenor only).
                    sec('B', [filing('2026-05-10', q1, '20000000', '500000')], ['2000', '2020', '2000', '1010', '1000'],
                        quote('2026-06-30', 91, '0.20'), actions=[dict(effectiveDate='2026-06-29', splitRatio='2')]),
                    # C: negative book equity; no option market.
                    sec('C', [filing('2026-05-10', q1, '-5000000', '1000000')], ['500', '505', '500', '505', '500']),
                    # D: only a stale filing (periodEnd one year before asOf); stale option quote.
                    sec('D', [filing('2025-08-15', '2025-06-30', '90000000', '1000000')], ['1000', '1200', '1000', '1200', '1000'],
                        quote('2026-06-20', 30, '0.15')),
                    # E: a later filing (earlier-looking period) is published after asOf and must not be used.
                    sec('E', [filing('2026-02-20', '2025-12-31', '30000000', '1000000'),
                              filing('2026-07-15', q1, '90000000', '1000000')], ['1000', '1050', '1000', '1050', '1000'],
                        quote('2026-06-30', 31, '0.30')),
                    # F: nothing published by asOf; only three closes.
                    dict(id='F', currency='USD', filings=[filing('2026-07-02', q1, '10000000', '1000000')],
                         corporateActions=[], closes=closes(['900', '910', '920']), impliedVolatility=None),
                    # G: 1-for-10 consolidation effective 2026-06-26 (after sharesAsOf, inside the lookback).
                    sec('G', [filing('2026-05-10', q1, '10000000', '10000000')], ['100', '120', '1000', '1200', '1000'],
                        quote('2026-06-29', 30, '0.40'), actions=[dict(effectiveDate='2026-06-26', splitRatio='0.1')]),
                ], requestedAssurance='none')


def by_id(result):
    return {r['id']: r for r in result['securities']}


def frac(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def alternating_vol(step):
    # Four returns +x,-x,+x,-x with x=ln(step): mean 0, sample variance 4x^2/3, annualised by sqrt(252).
    return math.log(step) * 2 / math.sqrt(3) * math.sqrt(252)


class ValueLowVolScreenTests(unittest.TestCase):
    def test_book_to_price_exact_with_point_in_time_filing(self):
        r = by_id(value_low_vol_screen(config()))
        # A: 50,000,000 / (1,000,000 shares * 1000 minor) = 1/20.
        self.assertEqual(frac(r['A']['bookToPrice']), F(1, 20))
        # E: must use the 2026-02-20 filing (30,000,000) -> 3/100, not the 2026-07-15 one (9/100).
        self.assertEqual(frac(r['E']['bookToPrice']), F(3, 100))
        self.assertEqual(r['E']['filing']['publishedOn'], '2026-02-20')
        self.assertEqual(r['E']['filingsIgnoredPublishedAfterAsOf'], 1)
        self.assertEqual(r['F']['valueStatus'], 'no_published_filing')
        self.assertIsNone(r['F']['bookToPrice'])

    def test_look_ahead_filing_alone_would_change_the_rank(self):
        c = config()
        r = by_id(value_low_vol_screen(c))
        self.assertEqual(r['E']['valueRank'], 2)
        # If the post-asOf filing were the only change in asOf, E (9/100) would rank first.
        c['asOf'] = '2026-07-15'
        later = by_id(value_low_vol_screen(c))
        self.assertEqual(frac(later['E']['bookToPrice']), F(9, 100))
        self.assertEqual(later['E']['valueRank'], 1)

    def test_split_and_consolidation_adjust_shares_and_prices(self):
        r = by_id(value_low_vol_screen(config()))
        # B: 500,000 shares * 2 = 1,000,000; B/P = 20,000,000 / (1,000,000 * 1000) = 1/50.
        self.assertEqual(frac(r['B']['adjustedShares']), 1000000)
        self.assertEqual(frac(r['B']['bookToPrice']), F(1, 50))
        # G: 10,000,000 * 0.1 = 1,000,000 shares; B/P = 10,000,000 / 1e9 = 1/100.
        self.assertEqual(frac(r['G']['shareAdjustmentFactor']), F(1, 10))
        self.assertEqual(frac(r['G']['bookToPrice']), F(1, 100))
        # Adjusted B closes 1000,1010,1000,1010,1000 -> +-ln(1.01): no fake -50% split return.
        self.assertAlmostEqual(r['B']['realisedVolatility']['decimal'], alternating_vol(1.01), places=12)
        # Adjusted G closes 1000,1200,1000,1200,1000 -> +-ln(1.2): no fake +900% consolidation return.
        self.assertAlmostEqual(r['G']['realisedVolatility']['decimal'], alternating_vol(1.2), places=12)
        # Applying an unrelated action after asOf must change nothing.
        c = config(); c['securities'][0]['corporateActions'] = [dict(effectiveDate='2026-07-01', splitRatio='2')]
        self.assertEqual(by_id(value_low_vol_screen(c))['A']['bookToPrice'], r['A']['bookToPrice'])

    def test_realised_vol_reference_and_post_as_of_close_ignored(self):
        r = by_id(value_low_vol_screen(config()))
        a = r['A']['realisedVolatility']
        # ln(1.1)*2/sqrt(3)*sqrt(252) = 1.7470...; the 2026-07-01 close at 5000 is excluded.
        self.assertAlmostEqual(a['decimal'], alternating_vol(1.1), places=12)
        self.assertAlmostEqual(a['percent'], 100 * alternating_vol(1.1), places=10)
        self.assertEqual((a['returns'], a['windowStart'], r['A']['priceDate']), (4, '2026-06-24', '2026-06-30'))
        self.assertEqual(r['F']['realisedVolatility']['status'], 'insufficient_price_history')
        self.assertEqual(r['F']['lowVolStatus'], 'insufficient_price_history')

    def test_negative_equity_and_stale_filing_are_excluded_not_extreme(self):
        out = value_low_vol_screen(config()); r = by_id(out)
        self.assertEqual((r['C']['valueStatus'], r['C']['bookToPrice'], r['C']['valueRank']), ('nonpositive_book_equity', None, None))
        self.assertEqual(r['C']['bookEquityMinor'], '-5000000')
        self.assertEqual((r['D']['valueStatus'], r['D']['filing']['ageDays']), ('stale_filing', 365))
        self.assertEqual(out['screens']['value'], dict(status='ranked', eligible=4, selected=2, excluded=3,
                         exclusionReasons=dict(no_published_filing=1, nonpositive_book_equity=1, stale_filing=1)))
        c = config(); c['securities'][2]['filings'][0]['bookEquityMinor'] = '0'
        self.assertEqual(by_id(value_low_vol_screen(c))['C']['valueStatus'], 'nonpositive_book_equity')

    def test_ranks_selection_tie_break_and_agreement(self):
        out = value_low_vol_screen(config()); r = by_id(out)
        # Value: A 1/20 > E 3/100 > B 1/50 > G 1/100; ceil(0.5*4)=2 selected.
        self.assertEqual([r[i]['valueRank'] for i in 'AEBG'], [1, 2, 3, 4])
        # Low vol: B and C tie exactly (+-ln1.01) -> id order; D and G tie (+-ln1.2) -> D first; ceil(0.5*6)=3.
        self.assertEqual([r[i]['lowVolRank'] for i in 'BCEADG'], [1, 2, 3, 4, 5, 6])
        self.assertEqual([r[i]['lowVolSelected'] for i in 'BCEADG'], [True, True, True, False, False, False])
        self.assertEqual({i: r[i]['agreement'] for i in 'ABCDEFG'},
                         dict(A='value_only', B='low_vol_only', C='not_comparable', D='not_comparable', E='both',
                              F='not_comparable', G='neither'))
        self.assertEqual(out['comparable'], 4)
        self.assertEqual(out['screens']['lowVolatility']['exclusionReasons'], dict(insufficient_price_history=1))

    def test_implied_source_flags_thin_option_markets_without_substitution(self):
        c = config(); c['volatilitySource'] = 'implied_if_available_else_unavailable'
        out = value_low_vol_screen(c); r = by_id(out)
        self.assertEqual({i: r[i]['lowVolStatus'] for i in 'ABCDEFG'},
                         dict(A='eligible', B='implied_tenor_mismatch', C='missing_implied_volatility',
                              D='stale_implied_volatility', E='eligible', F='missing_implied_volatility', G='eligible'))
        # Realised B exists but is not substituted; screen vol is null.
        self.assertIsNotNone(r['B']['realisedVolatility']['decimal']); self.assertIsNone(r['B']['screenVolatility'])
        # Implied ranks: A .25, E .30, G .40 (G observed one day before asOf, within maxQuoteAgeDays=1).
        self.assertEqual([r[i]['lowVolRank'] for i in 'AEG'], [1, 2, 3])
        self.assertEqual(r['A']['screenVolatility'], dict(decimal=0.25, percent=25.0))
        self.assertEqual((r['A']['agreement'], r['E']['agreement'], r['G']['agreement']), ('both', 'both', 'neither'))
        c['impliedVolatility']['maxQuoteAgeDays'] = 0
        self.assertEqual(by_id(value_low_vol_screen(c))['G']['lowVolStatus'], 'stale_implied_volatility')

    def test_annualisation_and_spacing_consistency(self):
        for freq, periods in [('daily', 52), ('weekly', 252), ('monthly', 52), ('hourly', 252)]:
            c = config(); c['returnFrequency'], c['annualisationPeriods'] = freq, periods
            with self.subTest(freq=freq, periods=periods), self.assertRaises(NumericalError) as e:
                value_low_vol_screen(c)
            self.assertIn(e.exception.code, ('ANNUALISATION_MISMATCH', 'INVALID_FREQUENCY'))
        c = config(); c['returnFrequency'], c['annualisationPeriods'] = 'weekly', 52
        r = by_id(value_low_vol_screen(c))
        self.assertEqual(r['A']['realisedVolatility']['status'], 'price_spacing_inconsistent_with_frequency')
        self.assertEqual(value_low_vol_screen(c)['screens']['lowVolatility']['status'], 'unavailable_no_eligible_securities')
        c = config(); c['annualisationPeriods'] = 260
        self.assertAlmostEqual(by_id(value_low_vol_screen(c))['A']['realisedVolatility']['decimal'],
                               alternating_vol(1.1) * math.sqrt(260 / 252), places=12)

    def test_invalid_inputs_immutability_and_proof_required(self):
        cases = [('priceBasis', 'split_adjusted', 'PRICE_BASIS'), ('selectionFraction', '0', 'SELECTION_FRACTION'),
                 ('volatilitySource', 'implied_else_realised', 'VOLATILITY_SOURCE'), ('lookbackReturns', 1, 'INVALID_INTEGER')]
        for key, value, code in cases:
            c = config(); c[key] = value
            with self.subTest(key=key), self.assertRaises(NumericalError) as e:
                value_low_vol_screen(c)
            self.assertEqual(e.exception.code, code)
        mutations = [(lambda s: s['closes'].reverse(), 'PRICE_DATES_ORDER'),
                     (lambda s: s['filings'][0].update(publishedOn='2026-03-01'), 'FILING_DATES'),
                     (lambda s: s['corporateActions'].append(dict(effectiveDate='2026-06-01', splitRatio='0')), 'INVALID_SPLIT_RATIO'),
                     (lambda s: s.update(currency='EUR'), 'CURRENCY_MISMATCH')]
        for mutate, code in mutations:
            c = config(); mutate(c['securities'][0])
            with self.subTest(code=code), self.assertRaises(NumericalError) as e:
                value_low_vol_screen(c)
            self.assertEqual(e.exception.code, code)
        c = config(); before = copy.deepcopy(c); value_low_vol_screen(c)
        self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        out = value_low_vol_screen(c)
        self.assertEqual((out['computationStatus'], out['code'], out['experimentStatus']), ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run'))


def screen(as_of, value_ranks, vol_ranks, value_sel, vol_sel):
    rows = []
    for i in sorted(value_ranks):
        v, l = i in value_sel, i in vol_sel
        rows.append(dict(id=i, valueRank=value_ranks[i], lowVolRank=vol_ranks[i], valueSelected=v, lowVolSelected=l,
                         agreement={(True, True): 'both', (True, False): 'value_only', (False, True): 'low_vol_only',
                                    (False, False): 'neither'}[(v, l)]))
    return dict(model='GF-M69', modelVersion='value-low-vol-1.0.0', computationStatus='computed_provisional', asOf=as_of,
                securities=rows)


def history():
    s1 = screen('2026-01-31', dict(a=1, b=2, c=3, d=4), dict(a=4, b=3, c=2, d=1), 'ab', 'cd')
    s2 = screen('2026-02-28', dict(a=1, b=3, c=2, d=4), dict(a=3, b=4, c=1, d=2), 'ac', 'cd')
    f1 = dict(screenAsOf='2026-01-31', startDate='2026-01-31', endDate='2026-02-28', returns=dict(a='0.10', b='0.02', c='-0.04', d='0'))
    f2 = dict(screenAsOf='2026-02-28', startDate='2026-02-28', endDate='2026-03-31', returns=dict(a='0.05', b='0.01', c='0.03', d='-0.01'))
    return dict(screens=[s1, s2], forwardReturns=[f1, f2], costRate='0.001', requestedAssurance='none')


class ScreenHistoryTests(unittest.TestCase):
    def test_hand_computed_turnover_stability_and_cost_adjusted_returns(self):
        out = compare_screen_history(history()); p1, p2 = (p['rules'] for p in out['periods'])
        # Value: {a,b} from cash traded 1 -> gross .06, net .06-.001 = .059; then {a,c}: traded 1, one-way .5,
        # gross .04, net .039. Spearman: rank diffs 0,1,1,0 -> 1-6*2/(4*15) = 4/5.
        self.assertEqual([frac(p1['value'][k]) for k in ('grossReturn', 'costAdjustedReturn', 'tradedFraction')], [F('0.06'), F('0.059'), 1])
        self.assertEqual([frac(p2['value'][k]) for k in ('oneWayTurnover', 'grossReturn', 'costAdjustedReturn', 'rankStability')],
                         [F(1, 2), F('0.04'), F('0.039'), F(4, 5)])
        # Low vol: {c,d} both dates -> -.02/-.021 then turnover 0, .01/.01; diffs 1,1,1,1 -> 1-24/60 = 3/5.
        self.assertEqual([frac(p1['lowVolatility'][k]) for k in ('grossReturn', 'costAdjustedReturn')], [F('-0.02'), F('-0.021')])
        self.assertEqual([frac(p2['lowVolatility'][k]) for k in ('oneWayTurnover', 'costAdjustedReturn', 'rankStability')], [0, F('0.01'), F(3, 5)])
        # Compounded: value 1.06*1.04-1 = .1024, net 1.059*1.039-1 = .100301; low vol .98*1.01-1 = -.0102.
        agg = out['aggregate']
        self.assertEqual(frac(agg['value']['cumulativeGrossReturn']), F('0.1024'))
        self.assertEqual(frac(agg['value']['cumulativeCostAdjustedReturn']), F('0.100301'))
        self.assertEqual(frac(agg['lowVolatility']['cumulativeGrossReturn']), F('-0.0102'))

    def test_empty_intersection_is_null_not_zero(self):
        out = compare_screen_history(history()); p1, p2 = (p['rules']['intersection'] for p in out['periods'])
        self.assertEqual((p1['selectedCount'], p1['grossReturn'], p1['returnStatus']), (0, None, 'unavailable_empty_selection'))
        # Date 2 {c} built from cash: traded 1, gross .03, net .029; turnover undefined after an empty selection.
        self.assertEqual((frac(p2['grossReturn']), frac(p2['costAdjustedReturn'])), (F('0.03'), F('0.029')))
        self.assertEqual((p2['oneWayTurnover'], p2['turnoverStatus'], p2['rankStabilityStatus']),
                         (None, 'unavailable_empty_selection', 'not_applicable_no_rank'))
        agg = out['aggregate']['intersection']
        self.assertEqual((agg['cumulativeGrossReturn'], agg['cumulativeStatus'], agg['periodsWithReturn']),
                         (None, 'unavailable_incomplete_periods', 1))
        h = history(); del h['forwardReturns'][0]['returns']['b']
        self.assertEqual(compare_screen_history(h)['periods'][0]['rules']['value']['returnStatus'], 'unavailable_missing_forward_return')

    def test_look_ahead_and_ordering_are_rejected(self):
        h = history(); h['forwardReturns'][1]['startDate'] = '2026-02-27'
        cases = [(h, 'LOOK_AHEAD')]
        h = history(); h['screens'].reverse(); h['forwardReturns'].reverse(); cases.append((h, 'SCREEN_DATES_ORDER'))
        h = history(); h['forwardReturns'][0]['endDate'] = '2026-03-02'; cases.append((h, 'OVERLAPPING_PERIODS'))
        h = history(); h['screens'][0]['modelVersion'] = 'other'; cases.append((h, 'SCREEN_RESULT'))
        for h, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as e:
                compare_screen_history(h)
            self.assertEqual(e.exception.code, code)

    def test_real_screen_outputs_compose_and_inputs_unchanged(self):
        s1 = value_low_vol_screen(config())
        c = config(); c['asOf'] = '2026-07-01'
        c['securities'][0]['closes'][-1]['priceMinor'] = '1100'  # A's 2026-07-01 close
        s2 = value_low_vol_screen(c)
        rets = {i: '0.01' for i in 'ABCDEFG'}
        h = dict(screens=[s1, s2], requestedAssurance='none', costRate='0', forwardReturns=[
            dict(screenAsOf='2026-06-30', startDate='2026-06-30', endDate='2026-07-01', returns=rets),
            dict(screenAsOf='2026-07-01', startDate='2026-07-01', endDate='2026-07-02', returns=rets)])
        before = copy.deepcopy(h); out = compare_screen_history(h)
        self.assertEqual(h, before)
        self.assertEqual(out['periods'][0]['rules']['intersection']['selected'], ['E'])
        self.assertEqual(frac(out['aggregate']['value']['cumulativeGrossReturn']), F('1.01') ** 2 - 1)
        h['requestedAssurance'] = 'proof_required'
        self.assertEqual(compare_screen_history(h)['code'], 'UNSUPPORTED_CAPABILITY')


if __name__ == '__main__':
    unittest.main()
