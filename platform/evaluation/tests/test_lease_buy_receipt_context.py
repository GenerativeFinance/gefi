"""Fixed synthetic conformance for receipt-context reference inputs; no statistical score."""
import copy
import hashlib
import json
from pathlib import Path
import unittest
from gefi_quant.lease_buy import lease_vs_buy
from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
REFERENCE = json.loads((PLATFORM / 'evaluation/fixtures/lease-buy-receipt-context-v1.json').read_text())

class LeaseReceiptContext(unittest.TestCase):
    def test_unchanged_source_and_all_actual_outputs_replay(self):
        module = PLATFORM / 'services/quant-engine/gefi_quant/lease_buy.py'
        self.assertEqual(hashlib.sha256(module.read_bytes()).hexdigest(), REFERENCE['sourceSha256'])
        for row in REFERENCE['cases']:
            with self.subTest(case=row['id']):
                supplied = copy.deepcopy(row['input'])
                self.assertEqual(lease_vs_buy(supplied), row['output'])
                self.assertEqual(supplied, row['input'])

    def test_independent_one_period_discount_and_residual_arithmetic(self):
        # 110/1.1=100;100-22/1.1=80. At0 discount:110 and78.
        # With terminal residual0 and10%:100 and100.
        expected = {'receipt-base': ('100','80','20'), 'receipt-rate': ('110','78','32'),
                    'receipt-residual': ('100','100','0'), 'receipt-grid': ('100','80','20')}
        for row in REFERENCE['cases']:
            with self.subTest(case=row['id']):
                result = lease_vs_buy(row['input'])
                a,b,d = expected[row['id']]
                self.assertEqual((result['leasePresentCostMinor'],result['buyPresentCostMinor']), (a,b))
                self.assertEqual(result['leaseMinusBuyExactMinor'], {'numerator':d,'denominator':'1'})

    def test_rate_and_residual_each_change_one_raw_field_only(self):
        base = REFERENCE['cases'][0]['input']
        for row, field in [(REFERENCE['cases'][1], 'discountRatePpmPerPeriod'),
                           (REFERENCE['cases'][2], 'purchaseResidualMinor')]:
            self.assertEqual([k for k in base if base[k] != row['input'][k]], [field])

    def test_grid_change_is_explicit_and_inconsistent_date_is_refused(self):
        row = REFERENCE['cases'][3]
        self.assertEqual((row['input']['periodDays'],row['input']['periods'][0]['date']), (180,'2026-06-30'))
        broken = copy.deepcopy(row['input']); broken['periods'][0]['date'] = '2027-01-01'
        with self.assertRaises(NumericalError) as failure:
            lease_vs_buy(broken)
        self.assertEqual(failure.exception.code, 'REGULAR_DATE_GRID_REQUIRED')

if __name__ == '__main__':
    unittest.main()
