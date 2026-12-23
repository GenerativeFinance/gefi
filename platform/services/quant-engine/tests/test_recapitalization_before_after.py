from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
from random import Random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.recapitalization import recapitalization_funding_priority
from gefi_quant.recapitalization_before_after import recapitalization_before_after

FIXTURE = Path(__file__).with_name('recapitalization-fixtures.json')


def config():
    """Old loan 100 at 8% with 5 accrued, against the fixture's new loan of 200 at 10%, over 2026."""
    recap = json.loads(FIXTURE.read_text())['cases'][0]['input']
    kept = deepcopy(recap['proposedDebt'])
    kept['openingCashMinor'] = recap['openingCashMinor']
    kept['facilities'][0].update(id='old', openingPrincipalMinor='100', commitmentMinor='100', openingUnpaidInterestMinor='5',
                                 maturityDate='2028-01-01', ratePath=[{'effectiveDate': '2020-01-01', 'referenceRatePpm': 80_000}])
    kept['periods'][0]['actions'][0]['facilityId'] = 'old'
    return {'recapitalization': recap, 'keptDebt': kept, 'requestedAssurance': 'none'}


def exact(v):
    return F(int(v['numerator']), int(v['denominator']))


class BeforeAfterTests(unittest.TestCase):
    def test_hand_worked_comparison(self):
        r = recapitalization_before_after(config()); b, a, c = r['before'], r['after'], r['comparison']
        # Before: due 5 + 8 = 13, cash 20 + 50 - 13 = 57, net debt 43. After: retained 5, due 20, cash 35, net debt 165.
        self.assertEqual((b['endingPrincipalMinor'], b['endingCashMinor'], b['endingNetDebtMinor']), ('100', '57', '43'))
        self.assertEqual((a['endingPrincipalMinor'], a['endingCashMinor'], a['endingNetDebtMinor']), ('200', '35', '165'))
        # Coverage counts each side's own 8 and 20. This test once expected 50/13 before: the 5 of old arrears was in the
        # kept side's service, while the refinanced side pays the same 5 at closing, outside every period.
        self.assertEqual((exact(b['lowestDebtServiceCoverage']), exact(a['lowestDebtServiceCoverage'])), (F(25, 4), F(5, 2)))
        self.assertEqual(exact(c['lowestDebtServiceCoverageChange']), F(-15, 4))
        self.assertEqual([(s['periods'][0]['scheduledDebtServiceMinor'], s['periods'][0]['openingArrearsDueMinor']) for s in (b, a)],
                         [('8', '5'), ('20', '0')])
        self.assertEqual(c['openingArrearsPaidMinor'], '5')
        # Interest 20 - 8 = 12; one-time costs 5 + 5 = 10. The 100 paid to owners is not a financing cost.
        self.assertEqual((c['interestChangeMinor'], c['oneTimeCostsMinor'], c['financingCostChangeMinor']), ('12', '10', '22'))
        self.assertEqual(c['netDebtBridge'], {'transactionFeesMinor': '5', 'prepaymentFeesMinor': '5', 'distributionMinor': '100',
            'equityInjectionMinor': '0', 'interestChangeMinor': '12', 'recurringFeeChangeMinor': '0',
            'endingNetDebtChangeMinor': '122', 'residualMinor': '0'})
        self.assertEqual((exact(b['openingMaturities']['weightedAverageTermDays']), exact(a['openingMaturities']['weightedAverageTermDays'])),
                         (730, 1461))

    def test_identical_terms_change_no_coverage(self):
        # 100,000 at 8% on both sides, 5,000 accrued, no fees. 13,000 of cash covers 8,000 of interest and fees 13/8 times.
        c = config(); recap, kept = c['recapitalization'], c['keptDebt']; new = recap['proposedDebt']
        recap.update(openingCashMinor='6000', requestedDistributionMinor='0', transactionFeesMinor='0')
        recap['oldFacilities'][0].update(principalMinor='100000', accruedInterestMinor='5000', prepaymentFeeMinor='0')
        kept['openingCashMinor'] = '6000'; kept['facilities'][0]['openingUnpaidInterestMinor'] = '5000'
        new['facilities'][0]['ratePath'] = deepcopy(kept['facilities'][0]['ratePath'])
        for debt in (kept, new):
            debt['facilities'][0].update(openingPrincipalMinor='100000', commitmentMinor='100000', maturityDate='2028-01-01')
            debt['periods'][0]['operatingCashFlowMinor'] = '13000'
        r = recapitalization_before_after(c); b, a, d = r['before'], r['after'], r['comparison']
        for side in (b, a):
            [row] = side['periods']
            self.assertEqual((exact(row['interestAndFeeCoverage']), exact(row['debtServiceCoverage'])), (F(13, 8), F(13, 8)))
        # Both sides pay the 5,000 and end alike: 6,000 + 13,000 - 5,000 - 8,000 = 6,000.
        self.assertEqual((exact(d['lowestDebtServiceCoverageChange']), d['openingArrearsPaidMinor']), (0, '5000'))
        self.assertEqual((b['endingCashMinor'], a['endingCashMinor'], d['financingCostChangeMinor']), ('6000', '6000', '0'))

    def test_only_arrears_due_leaves_coverage_undefined(self):
        c = config(); c['keptDebt']['facilities'][0]['ratePath'][0]['referenceRatePpm'] = 0
        r = recapitalization_before_after(c); [row] = r['before']['periods']
        self.assertEqual((row['scheduledDebtServiceMinor'], row['openingArrearsDueMinor'], row['debtServiceCoverage']), ('0', '5', None))
        self.assertEqual((r['before']['endingCashMinor'], r['comparison']['lowestDebtServiceCoverageChange']), ('65', None))

    def test_refinancing_concentration(self):
        c = config(); debt = c['recapitalization']['proposedDebt']; second = deepcopy(debt['facilities'][0])
        debt['facilities'][0].update(openingPrincipalMinor='150'); second.update(id='note', priority=1, openingPrincipalMinor='50', maturityDate='2029-01-01')
        debt['facilities'].append(second); debt['periods'][0]['actions'].append({**debt['periods'][0]['actions'][0], 'facilityId': 'note'})
        m = recapitalization_before_after(c)['after']['openingMaturities']
        self.assertEqual(m['ladder'], [{'maturityDate': '2029-01-01', 'principalMinor': '50'}, {'maturityDate': '2030-01-01', 'principalMinor': '150'}])
        self.assertEqual(exact(m['largestMaturityShare']), F(3, 4))

    def test_old_debt_that_cannot_be_repaid_has_no_comparison(self):
        c = config(); c['keptDebt']['facilities'][0]['maturityDate'] = '2027-01-01'
        r = recapitalization_before_after(c)
        # 13 + 100 due at maturity against 70 of cash.
        self.assertEqual((r['computationStatus'], r['unfundedSides'], r['comparison']), ('comparison_unavailable_unfunded', ['before'], None))
        self.assertEqual(r['before']['periods'][0]['fundingShortfallMinor'], '43')
        self.assertEqual(r['after']['fundingStatus'], 'covered')

    def test_refinancing_that_does_not_close_has_no_after_side(self):
        c = config(); c['recapitalization']['proposedDebt']['facilities'][0]['openingPrincipalMinor'] = '80'
        r = recapitalization_before_after(c)
        self.assertEqual((r['recapitalization']['computationStatus'], r['after'], r['unfundedSides']),
                         ('blocked_insufficient_refinancing', None, ['after']))

    def test_net_debt_bridge_closes_over_random_terms(self):
        rng, compared = Random(140), 0
        for _ in range(300):
            c = config(); recap, kept = c['recapitalization'], c['keptDebt']; new = recap['proposedDebt']
            cash = str(rng.randrange(0, 200_000)); principal, accrued = str(rng.randrange(1, 500_000)), str(rng.randrange(0, 9_000))
            recap.update(openingCashMinor=cash, equityInjectionMinor=str(rng.randrange(0, 200_000)),
                         requestedDistributionMinor=str(rng.randrange(0, 200_000)), transactionFeesMinor=str(rng.randrange(0, 9_000)))
            recap['oldFacilities'][0].update(principalMinor=principal, accruedInterestMinor=accrued, prepaymentFeeMinor=str(rng.randrange(0, 9_000)))
            kept['openingCashMinor'] = cash
            kept['facilities'][0].update(openingPrincipalMinor=principal, commitmentMinor=str(int(principal) + 10_000), openingUnpaidInterestMinor=accrued, undrawnFeePpm=5_000)
            new['facilities'][0].update(openingPrincipalMinor=str(rng.randrange(0, 700_000)), commitmentMinor='700000', undrawnFeePpm=7_000)
            years = [('2026-01-01', '2027-01-01'), ('2027-01-01', '2028-01-01')]; flows = [str(rng.randrange(-20_000, 90_000)) for _ in years]
            for debt, rate in ((kept, 8), (new, 10)):
                debt['sweepPpm'] = rng.choice([0, 400_000, 1_000_000]); debt['facilities'][0]['ratePath'][0]['referenceRatePpm'] = rng.randrange(0, 200_000)
                debt['facilities'][0]['maturityDate'] = '2031-01-01'
                action = debt['periods'][0]['actions'][0]
                debt['periods'] = [{'startDate': a, 'endExclusive': b, 'operatingCashFlowMinor': f,
                                    'actions': [{**action, 'scheduledPrincipalMinor': str(rng.randrange(0, 9_000))}]} for (a, b), f in zip(years, flows)]
            r = recapitalization_before_after(c)
            self.assertEqual(r['recapitalization'], recapitalization_funding_priority(recap))
            if r['comparison']:
                compared += 1
                self.assertEqual([p['openingArrearsDueMinor'] for p in r['before']['periods']], [accrued, '0'])
                self.assertEqual(r['comparison']['openingArrearsPaidMinor'], accrued)
                self.assertEqual(r['comparison']['netDebtBridge']['residualMinor'], '0')
        self.assertGreater(compared, 100)

    def test_typed_refusals_and_unchanged_input(self):
        def kept(**kw): return lambda c: c['keptDebt'].update(kw)
        def facility(**kw): return lambda c: c['keptDebt']['facilities'][0].update(kw)
        def period(**kw): return lambda c: c['keptDebt']['periods'][0].update(kw)
        cases = [('KEPT_DEBT_CONTEXT', kept(openingCashMinor='21')), ('KEPT_DEBT_CONTEXT', kept(currency='EUR')),
                 ('KEPT_DEBT_FACILITIES', facility(openingPrincipalMinor='99')), ('KEPT_DEBT_FACILITIES', facility(openingUnpaidInterestMinor='4')),
                 ('KEPT_DEBT_FACILITIES', facility(openingUnpaidFeesMinor='1')),
                 ('KEPT_DEBT_FACILITIES', lambda c: c['recapitalization'].update(oldFacilities=[])),
                 ('KEPT_DEBT_PERIODS', period(operatingCashFlowMinor='51')), ('KEPT_DEBT_PERIODS', period(endExclusive='2026-12-31')),
                 ('INPUT_FIELDS', lambda c: c.pop('keptDebt')), ('MISSING_OPENING_RATE', facility(ratePath=[{'effectiveDate': '2026-06-01', 'referenceRatePpm': 1}])),
                 ('DUPLICATE_PAYOFF', lambda c: c['recapitalization']['oldFacilities'].append(c['recapitalization']['oldFacilities'][0]))]
        for code, change in cases:
            c = config(); change(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught: recapitalization_before_after(c)
            self.assertEqual(caught.exception.code, code)
        c = config(); before = deepcopy(c); recapitalization_before_after(c); self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(recapitalization_before_after(c)['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
