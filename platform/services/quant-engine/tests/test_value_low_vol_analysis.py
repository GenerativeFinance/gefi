import copy
import json
from fractions import Fraction as F
from pathlib import Path
import unittest
from gefi_quant.value_low_vol_analysis import value_low_vol_analysis
from gefi_quant.value_low_vol import value_low_vol_screen
from gefi_quant.cash import NumericalError
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')
FRESH = ['2026-06-24', '2026-06-25', '2026-06-26', '2026-06-29', '2026-06-30']
OLD = ['2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19']  # latest close 11 days before asOf


def sec(sid, book, prices, dates=FRESH):
    return dict(id=sid, currency='USD', corporateActions=[], impliedVolatility=None,
                filings=[dict(publishedOn='2026-05-10', periodEnd='2026-03-31', currency='USD', bookEquityMinor=book,
                              sharesOutstanding='1000000', sharesAsOf='2026-03-31')],
                closes=[dict(date=d, priceMinor=p) for d, p in zip(dates, prices)])


def alt(step):
    return ['1000', step, '1000', step, '1000']


def screen():
    # 1,000,000 shares at a last close of 1000 minor: B/P = book / 1e9.
    # Alternating closes give vol proportional to ln(step), so low-vol order follows the step.
    return dict(asOf='2026-06-30', currency='USD', priceBasis='as_traded', maxFilingAgeDays=200, returnFrequency='daily',
                annualisationPeriods=252, lookbackReturns=4, volatilitySource='realised',
                impliedVolatility=dict(targetTenorDays=30, tenorToleranceDays=2, maxQuoteAgeDays=1), selectionFraction='0.5',
                securities=[sec('P', '10000000', alt('1010')), sec('Q', '50000000', alt('1020')),
                            sec('R', '-1', alt('1030')), sec('S', '20000000', alt('1040')),
                            # T: large early moves, calm last two returns (+-ln 1.001).
                            sec('T', '40000000', ['1000', '1100', '1000', '1001', '1000']),
                            sec('U', '60000000', alt('1005'), OLD)],
                requestedAssurance='none')


def config():
    return dict(screen=screen(), maxPriceAgeDays=5, requestedAssurance='none',
                characteristics=dict(sourceId='synthetic-chars-v1', asOf='2026-06-30', securities=dict(
                    P=dict(sector='tech', logMarketCap='20', beta='0.8'),
                    Q=dict(sector='tech', logMarketCap='21', beta='1.0'),
                    S=dict(sector='energy', logMarketCap=None, beta='0.9'),
                    T=dict(sector='utilities', logMarketCap='23', beta=None),
                    U=dict(sector='tech', logMarketCap='19', beta='0.7'))),  # R absent: all three missing
                lookbackVariants=[dict(lookbackReturns=2, annualisationPeriods=252, returnFrequency='daily'),
                                  dict(lookbackReturns=4, annualisationPeriods=260, returnFrequency='daily'),
                                  dict(lookbackReturns=4, annualisationPeriods=52, returnFrequency='weekly')])


def frac(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def fracs(d):
    return {k: frac(v) for k, v in d.items()}


def by_id(out):
    return {r['id']: r for r in out['securities']}


class ValueLowVolAnalysisTests(unittest.TestCase):
    def test_staleness_gate_removes_and_reranks(self):
        out = value_low_vol_analysis(config()); r = by_id(out)
        # U's latest close 2026-06-19 is 11 days before asOf > 5 -> stale and removed.
        self.assertEqual((r['U']['priceStatus'], r['U']['priceAgeDays'], r['U']['inAnalysis']), ('stale_price', 11, False))
        self.assertEqual((r['U']['valueRank'], r['U']['lowVolRank'], r['U']['agreement']), (None, None, 'removed_stale_price'))
        self.assertEqual(out['priceGate'], dict(maxPriceAgeDays=5, removed=['U'], retained=5))
        # Slice 1 (embedded unchanged) ranks U first on both screens.
        base = by_id(out['base'])
        self.assertEqual((base['U']['valueRank'], base['U']['lowVolRank']), (1, 1))
        # Gated value: Q .05 > T .04 > S .02 > P .01 (R nonpositive book); ceil(.5*4) = 2 selected.
        self.assertEqual([r[i]['valueRank'] for i in 'QTSP'], [1, 2, 3, 4])
        self.assertEqual([r[i]['valueSelected'] for i in 'QTSP'], [True, True, False, False])
        # Gated low vol: P(1.01) < Q < R < S < T; ceil(.5*5) = 3 selected.
        self.assertEqual([r[i]['lowVolRank'] for i in 'PQRST'], [1, 2, 3, 4, 5])
        self.assertEqual([r[i]['lowVolSelected'] for i in 'PQRST'], [True, True, True, False, False])
        self.assertEqual(out['screens']['value'], dict(status='ranked', eligible=4, selected=2, excluded=2,
                         exclusionReasons=dict(nonpositive_book_equity=1, stale_price=1)))
        self.assertEqual(out['screens']['lowVolatility']['exclusionReasons'], dict(stale_price=1))
        self.assertEqual(out['screens']['intersection'], dict(comparable=4, selected=['Q']))

    def test_gate_boundary_and_disabled_gate_matches_slice1(self):
        c = config(); c['maxPriceAgeDays'] = 11  # age 11 is not > 11
        out = value_low_vol_analysis(c); r = by_id(out)
        self.assertEqual((r['U']['priceStatus'], out['priceGate']['removed']), ('fresh', []))
        base = by_id(value_low_vol_screen(screen()))
        for sid, row in r.items():
            for k in ('valueRank', 'valueSelected', 'lowVolRank', 'lowVolSelected', 'agreement'):
                self.assertEqual(row[k], base[sid][k], (sid, k))
        c['maxPriceAgeDays'] = 10
        self.assertEqual(value_low_vol_analysis(c)['priceGate']['removed'], ['U'])

    def test_value_exposures_hand_computed(self):
        e = value_low_vol_analysis(config())['exposures']['value']
        self.assertEqual((e['status'], e['selectedCount'], e['universeCount']), ('computed', 2, 4))
        # Selection {Q tech, T utilities}; universe {P tech, Q tech, S energy, T utilities}.
        s = e['sector']
        self.assertEqual(fracs(s['selectionShares']), dict(energy=0, tech=F(1, 2), utilities=F(1, 2)))
        self.assertEqual(fracs(s['universeShares']), dict(energy=F(1, 4), tech=F(1, 2), utilities=F(1, 4)))
        self.assertEqual(fracs(s['activeShares']), dict(energy=F(-1, 4), tech=0, utilities=F(1, 4)))
        self.assertEqual(frac(s['sectorActiveShare']), F(1, 4))  # (1/4 + 0 + 1/4) / 2
        # Size: selection (21+23)/2 = 22; universe (20+21+23)/3 = 64/3 (S missing); difference 2/3.
        m = e['logMarketCap']
        self.assertEqual([frac(m[k]) for k in ('selectionMean', 'universeMean', 'difference')], [22, F(64, 3), F(2, 3)])
        self.assertEqual(m['missing'], dict(selection=0, universe=1))
        # Beta: selection Q 1.0 only (T missing); universe (0.8+1.0+0.9)/3 = 0.9; difference 0.1.
        b = e['beta']
        self.assertEqual([frac(b[k]) for k in ('selectionMean', 'universeMean', 'difference')], [1, F(9, 10), F(1, 10)])
        self.assertEqual(b['missing'], dict(selection=1, universe=1))

    def test_low_vol_and_intersection_exposures_with_missing_not_imputed(self):
        e = value_low_vol_analysis(config())['exposures']
        lv = e['lowVolatility']
        # Selection {P, Q, R}: R has no characteristics -> sector known for P, Q only (both tech).
        self.assertEqual(lv['sector']['missing'], dict(selection=1, universe=1))
        self.assertEqual(fracs(lv['sector']['activeShares']), dict(energy=F(-1, 4), tech=F(1, 2), utilities=F(-1, 4)))
        self.assertEqual(frac(lv['sector']['sectorActiveShare']), F(1, 2))
        # Size 41/2 - 64/3 = -5/6; beta (0.8+1.0)/2 - 0.9 = 0.
        self.assertEqual(frac(lv['logMarketCap']['difference']), F(-5, 6))
        self.assertEqual((frac(lv['beta']['selectionMean']), frac(lv['beta']['difference'])), (F(9, 10), 0))
        it = e['intersection']
        # Intersection {Q} versus comparable {P, Q, S, T}: size 21 - 64/3 = -1/3, beta 1 - 0.9 = 1/10.
        self.assertEqual((it['selectedCount'], it['universeCount']), (1, 4))
        self.assertEqual((frac(it['logMarketCap']['difference']), frac(it['beta']['difference'])), (F(-1, 3), F(1, 10)))
        # A selection whose only member lacks the characteristic is null with a status, not zero.
        c = config(); c['characteristics']['securities']['Q']['beta'] = None
        b = value_low_vol_analysis(c)['exposures']['intersection']['beta']
        self.assertEqual((b['status'], b['difference'], b['missing']),
                         ('unavailable_all_missing_in_selection', None, dict(selection=1, universe=2)))

    def test_empty_selection_and_no_eligible_universe(self):
        c = config(); c['screen']['selectionFraction'] = '0.2'
        out = value_low_vol_analysis(c)
        # Value ceil(.2*4) = 1 -> {Q}; low vol ceil(.2*5) = 1 -> {P}; intersection empty.
        self.assertEqual(out['screens']['intersection']['selected'], [])
        it = out['exposures']['intersection']
        self.assertEqual((it['status'], it['sector'], it['logMarketCap'], it['beta']), ('unavailable_empty_selection', None, None, None))
        c = config(); c['maxPriceAgeDays'] = 0
        for s in c['screen']['securities']:
            s['closes'] = s['closes'][:-1]  # every latest close >= 1 day old -> all stale
        out = value_low_vol_analysis(c)
        self.assertEqual(out['priceGate']['retained'], 0)
        self.assertEqual(out['screens']['value']['status'], 'unavailable_no_eligible_securities')
        self.assertEqual(out['exposures']['value']['status'], 'unavailable_no_eligible_securities')

    def test_lookback_sensitivity_spearman_overlap_and_turnover_names(self):
        v2, v260, weekly = value_low_vol_analysis(config())['lookbackSensitivity']
        lv = v2['lowVolatility']
        # Lookback 2 uses the last two returns: T +-ln1.001 becomes lowest. Variant ranks T1 P2 Q3 R4 S5 versus
        # base P1 Q2 R3 S4 T5: d^2 = 1+1+1+1+16 = 20, rho = 1 - 6*20/(5*24) = 0.
        self.assertEqual((frac(lv['spearman']), lv['spearmanStatus'], lv['commonEligible']), (0, 'computed', 5))
        # Selections {P,Q,R} -> {P,Q,T}: overlap 2/4.
        self.assertEqual((lv['selected'], frac(lv['overlap']), lv['entering'], lv['leaving']),
                         (['P', 'Q', 'T'], F(1, 2), ['T'], ['R']))
        it = v2['intersection']  # value {Q,T} unchanged: {Q} -> {Q,T}
        self.assertEqual((it['selected'], frac(it['overlap']), it['entering'], it['leaving']), (['Q', 'T'], F(1, 2), ['T'], []))
        # Annualisation 260 scales every vol equally: identical ranks and selection.
        self.assertEqual((frac(v260['lowVolatility']['spearman']), frac(v260['lowVolatility']['overlap'])), (1, 1))
        # Weekly: daily spacing fails for all names -> nothing eligible, rho null, overlap 0/3.
        w = weekly['lowVolatility']
        self.assertEqual((w['spearman'], w['spearmanStatus'], w['commonEligible']), (None, 'insufficient_common_names', 0))
        self.assertEqual((frac(w['overlap']), w['leaving']), (0, ['P', 'Q', 'R']))
        self.assertEqual(weekly['variant'], dict(lookbackReturns=4, annualisationPeriods=52, returnFrequency='weekly'))

    def test_both_selections_empty_overlap_is_null(self):
        c = config(); c['screen']['returnFrequency'], c['screen']['annualisationPeriods'] = 'weekly', 52
        c['lookbackVariants'] = [dict(lookbackReturns=3, annualisationPeriods=52, returnFrequency='weekly')]
        lv = value_low_vol_analysis(c)['lookbackSensitivity'][0]['lowVolatility']
        self.assertEqual((lv['overlap'], lv['overlapStatus']), (None, 'unavailable_empty_selections'))

    def test_no_close_on_or_before_as_of_is_reported_not_removed(self):
        c = config()
        c['screen']['securities'].append(sec('V', '10000000', ['1000', '1000'], ['2026-07-01', '2026-07-02']))
        r = by_id(value_low_vol_analysis(c))['V']
        self.assertEqual((r['priceStatus'], r['latestCloseDate'], r['inAnalysis'], r['agreement']),
                         ('no_close_on_or_before_as_of', None, True, 'not_comparable'))

    def test_invalid_inputs(self):
        def edit(f):
            c = config(); f(c); return c
        cases = [(edit(lambda c: c['characteristics'].update(asOf='2026-07-01')), 'LOOK_AHEAD'),
                 (edit(lambda c: c['characteristics']['securities'].update(Z=dict(sector=None, logMarketCap=None, beta=None))), 'UNKNOWN_SECURITY'),
                 (edit(lambda c: c['characteristics']['securities']['P'].update(beta=0.8)), 'INVALID_DECIMAL'),
                 (edit(lambda c: c['characteristics']['securities']['P'].update(sector='tech sector')), 'INVALID_ID'),
                 (edit(lambda c: c['screen'].update(requestedAssurance='proof_required')), 'SCREEN_ASSURANCE'),
                 (edit(lambda c: c['lookbackVariants'].append(dict(lookbackReturns=4, annualisationPeriods=12, returnFrequency='daily'))), 'ANNUALISATION_MISMATCH'),
                 (edit(lambda c: c['lookbackVariants'][0].update(volatilitySource='realised')), 'INPUT_FIELDS'),
                 (edit(lambda c: c.update(maxPriceAgeDays=-1)), 'INVALID_INTEGER'),
                 (edit(lambda c: c['screen'].update(priceBasis='adjusted')), 'PRICE_BASIS')]
        for c, code in cases:
            with self.subTest(code=code), self.assertRaises(NumericalError) as e:
                value_low_vol_analysis(c)
            self.assertEqual(e.exception.code, code)

    def test_immutability_metadata_and_proof_required(self):
        c = config(); before = copy.deepcopy(c)
        out = value_low_vol_analysis(c)
        self.assertEqual(c, before)
        self.assertEqual((out['model'], out['modelVersion'], out['experimentStatus'], out['computationStatus']),
                         ('GF-M69', 'value-low-vol-analysis-1.0.0', 'not_run', 'computed_provisional'))
        self.assertEqual(out['base'], value_low_vol_screen(screen()))
        self.assertEqual(out['characteristicsSource'], dict(sourceId='synthetic-chars-v1', asOf='2026-06-30'))
        c['requestedAssurance'] = 'proof_required'
        out = value_low_vol_analysis(c)
        self.assertEqual((out['computationStatus'], out['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_reference_study_inputs_execute(self):
        for profile, n in (('value-low-vol-2026-12-04', 6), ('value-low-vol-analysis-2026-12-04', 6)):
            spec = json.loads((STUDIES / f'{profile}-inputs.json').read_text())
            with self.subTest(profile=profile):
                self.assertEqual(spec['profile'], profile)
                self.assertEqual(len(execute(spec)), n)


if __name__ == '__main__':
    unittest.main()
