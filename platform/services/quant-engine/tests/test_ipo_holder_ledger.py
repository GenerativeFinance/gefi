import copy
from fractions import Fraction
import json
from pathlib import Path
import random
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.ipo import ipo
from gefi_quant.ipo_holder_ledger import ipo_holder_ledger

OFFERING = json.loads(Path(__file__).with_name('ipo-fixtures.json').read_text())['cases'][0]['input']


def config():
    """60 common and 20 preferred at 2:1 make 100 shares. 23 are issued and 12 sold: 123 after the offering."""
    return {'offering': copy.deepcopy(OFFERING), 'requestedAssurance': 'none', 'holders': [
        {'id': 'founder', 'positions': [{'securityId': 'common', 'units': '50'}], 'secondaryShares': '4', 'extraSecondaryShares': '1',
         'lockups': [{'expiryDate': '2026-04-01', 'shares': '15'}, {'expiryDate': '2026-07-01', 'shares': '30'}]},
        {'id': 'fund', 'positions': [{'securityId': 'common', 'units': '10'}, {'securityId': 'preferred', 'units': '20'}],
         'secondaryShares': '6', 'extraSecondaryShares': '1', 'lockups': [{'expiryDate': '2026-07-01', 'shares': '40'}]}]}


def exact(v):
    return Fraction(int(v['numerator']), int(v['denominator']))


class HolderLedgerTests(unittest.TestCase):
    def test_hand_worked_ledger(self):
        r = ipo_holder_ledger(config())
        self.assertEqual([(h['id'], h['preOfferingShares'], h['soldShares'], h['retainedShares'], h['lockedShares'], h['notLockedRetainedShares'])
                          for h in r['holders']], [('founder', '50', '5', '45', '45', '0'), ('fund', '50', '7', '43', '40', '3')])
        self.assertEqual([exact(h['postOfferingOwnership']) for h in r['holders']], [Fraction(45, 123), Fraction(43, 123)])
        self.assertEqual((r['newInvestors']['shares'], exact(r['newInvestors']['postOfferingOwnership'])), ('35', Fraction(35, 123)))
        self.assertEqual(r['lockupTimeline'], [{'date': '2026-04-01', 'releasedShares': '15', 'stillLockedShares': '70'},
                                               {'date': '2026-07-01', 'releasedShares': '70', 'stillLockedShares': '0'}])
        # At 10 a share the fund sells 7 for 70, with 7% underwriting of 4.9; the total of 8.4 posts as 8.
        self.assertEqual(r['holders'][1]['saleByPrice'][0]['grossMinor'], '70')
        self.assertEqual(exact(r['holders'][1]['saleByPrice'][0]['underwritingExactMinor']), Fraction(49, 10))
        self.assertEqual(exact(r['sellerReconciliation'][0]['underwritingPostingDifferenceExactMinor']), Fraction(-2, 5))

    def test_the_100_result_is_carried_unchanged_and_reconciles(self):
        c = config(); before = copy.deepcopy(c); r = ipo_holder_ledger(c)
        self.assertEqual(c, before)
        self.assertEqual(r['offering'], ipo(OFFERING))
        self.assertEqual((r['shareResidual'], {t['grossResidualMinor'] for t in r['sellerReconciliation']}), ('0', {'0'}))

    def test_seeded_ledgers_conserve_shares_and_ownership(self):
        rng = random.Random(143)
        for case in range(150):
            c = config(); c['holders'] = []; units = [rng.randint(1, 50) for _ in range(rng.randint(1, 6))]
            offering = c['offering']; offering['securities'] = offering['securities'][:1]; offering['securities'][0]['units'] = str(sum(units))
            offering['splitNumerator'] = rng.randint(1, 3); base = extra = 0
            for n, u in enumerate(units):
                owned = u * offering['splitNumerator']; a = rng.randint(0, owned); b = rng.randint(0, owned - a); left = owned - a - b
                base, extra = base + a, extra + b
                c['holders'].append({'id': f'h{n}', 'positions': [{'securityId': 'common', 'units': str(u)}], 'secondaryShares': str(a),
                                     'extraSecondaryShares': str(b), 'lockups': [{'expiryDate': '2026-05-01', 'shares': str(left)}] if left else []})
            offering['secondaryShares'], offering['extraSecondaryShares'] = str(base), str(extra)
            r = ipo_holder_ledger(c)
            with self.subTest(case=case):
                self.assertEqual(sum(exact(h['postOfferingOwnership']) for h in r['holders']) + exact(r['newInvestors']['postOfferingOwnership']), 1)
                self.assertEqual(sum(int(h['retainedShares']) for h in r['holders']), int(r['offering']['retainedExistingShares']))
                self.assertEqual(r['shareResidual'], '0')

    def test_typed_refusals(self):
        def h(n, **k): return lambda c: c['holders'][n].update(k)
        half = lambda c: (c['offering']['securities'][1].update(commonNumerator=1, commonDenominator=2, units='20'),
                          c['holders'][1]['positions'][1].update(units='19'),
                          c['holders'][0]['positions'].append({'securityId': 'preferred', 'units': '1'}))
        cases = [('HOLDER_UNITS_UNRECONCILED', h(0, positions=[{'securityId': 'common', 'units': '49'}], lockups=[])),
                 ('HOLDER_UNITS_UNRECONCILED', lambda c: c['holders'][0]['positions'][0].update(units='51')),
                 ('HOLDER_SALES_UNRECONCILED', h(0, secondaryShares='3')), ('HOLDER_SALES_UNRECONCILED', h(0, secondaryShares='5', extraSecondaryShares='0')),
                 ('HOLDER_OVERSALE', h(0, secondaryShares='51')), ('LOCKUP_EXCEEDS_RETAINED', h(0, lockups=[{'expiryDate': '2026-07-01', 'shares': '46'}])),
                 ('LOCKUP_DATE_ORDER', h(0, lockups=[{'expiryDate': '2026-01-01', 'shares': '1'}])),
                 ('LOCKUP_DATE_ORDER', h(0, lockups=[{'expiryDate': '2026-07-02', 'shares': '1'}])),
                 ('LOCKUP_DATE_ORDER', h(0, lockups=[{'expiryDate': '2026-04-01', 'shares': '1'}] * 2)),
                 ('EMPTY_LOCKUP', h(0, lockups=[{'expiryDate': '2026-07-01', 'shares': '0'}])),
                 ('DUPLICATE_HOLDER', h(1, id='founder')), ('UNKNOWN_SECURITY', h(0, positions=[{'securityId': 'warrant', 'units': '1'}])),
                 ('DUPLICATE_POSITION', h(0, positions=[{'securityId': 'common', 'units': '25'}] * 2)),
                 ('FRACTIONAL_HOLDER_CONVERSION', half), ('IPO_HOLDER_LIMIT', lambda c: c.update(holders=[])),
                 ('IPO_SHARE_DOMAIN', lambda c: c['offering'].update(secondaryShares='101'))]
        for code, change in cases:
            c = config(); change(c)
            with self.subTest(code=code), self.assertRaises(NumericalError) as caught:
                ipo_holder_ledger(c)
            self.assertEqual(caught.exception.code, code)

    def test_proof_requests_are_blocked(self):
        c = config(); c['requestedAssurance'] = 'proof_required'
        self.assertEqual(ipo_holder_ledger(c)['computationStatus'], 'blocked')


if __name__ == '__main__':
    unittest.main()
