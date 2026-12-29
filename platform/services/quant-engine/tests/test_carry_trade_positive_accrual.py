from datetime import timedelta
import json
from pathlib import Path
import unittest

from gefi_quant.carry_trade import carry_trade as historical
from gefi_quant.carry_trade_110 import VERSION, carry_trade
from gefi_quant.cash import NumericalError
from test_carry_trade_accrual_boundary import AS_OF, config


class PositiveAccrualTests(unittest.TestCase):
    def test_the_recorded_1_0_0_study_reproduces_except_for_its_version(self):
        """Stored numbers, not a second call of the 1.0.0 code, which 1.1.0 itself calls."""
        study = Path(__file__).with_name('reference_studies') / 'carry-trade-2026-12-04-observed.json'
        cases = json.loads(study.read_text())['cases']
        self.assertEqual(len(cases), 4)
        for case in cases:
            with self.subTest(case=case['id']):
                self.assertEqual(case['observed']['modelVersion'], 'carry-trade-1.0.0')
                self.assertEqual(carry_trade(case['input']), {**case['observed'], 'modelVersion': VERSION})

    def test_exact_21_tenor_sweep_stops_at_zero(self):
        for days in range(3590, 3611):
            with self.subTest(days=days):
                request = config('-0.1', '-0.1', days)
                if days < 3600:
                    self.assertEqual(carry_trade(request), {**historical(request), 'modelVersion': VERSION})
                else:
                    with self.assertRaisesRegex(NumericalError, 'NONPOSITIVE_ACCRUAL_FACTOR: quote.baseRate@'):
                        carry_trade(request)

    def test_quote_leg_only_and_act365f_boundaries(self):
        with self.assertRaisesRegex(NumericalError, 'NONPOSITIVE_ACCRUAL_FACTOR: quote.quoteRate@2026-01-01'):
            carry_trade(config('0', '-0.1', 3600))
        with self.assertRaisesRegex(NumericalError, 'NONPOSITIVE_ACCRUAL_FACTOR: quote.baseRate@'):
            carry_trade(config('-0.1', '0', 3650, 'ACT/365F', 'ACT/365F'))
        positive = config('-0.1', '0', 3649, 'ACT/365F', 'ACT/365F')
        self.assertEqual(carry_trade(positive), {**historical(positive), 'modelVersion': VERSION})

    def test_rate_range_and_explicit_scenario_policy(self):
        with self.assertRaisesRegex(NumericalError, 'RATE_RANGE: quote.baseRate'):
            carry_trade(config('-0.1001', '0', 360))
        scenario = {'id': 'adverse', 'spotMove': '0', 'baseRateShiftBps': '-100',
                    'quoteRateShiftBps': '0', 'volatilityMultiplier': '1'}
        request = config('-0.1', '0', 360, scenarios=[scenario])
        self.assertEqual(carry_trade(request), {**historical(request), 'modelVersion': VERSION})
        for shift in ('-9000', '-9100'):
            with self.subTest(shift=shift):
                scenario['baseRateShiftBps'] = shift
                with self.assertRaisesRegex(NumericalError, 'NONPOSITIVE_ACCRUAL_FACTOR: scenarios.0.baseRateShiftBps@'):
                    carry_trade(request)

    def test_start_of_interval_mark_and_cumulative_simple_accrual(self):
        for intervals, amount, expected_field in [
            ([1, 3601], '-0.1', r'marks.0.baseRate@'),
            ([1, 1801, 3601], '-0.1', r'marks.2.baseCumulativeAccrual@'),
        ]:
            with self.subTest(intervals=intervals):
                request = config('0', '0', intervals[-1])
                request['marks'] = [
                    {'date': (AS_OF + timedelta(days=d)).isoformat(), 'spot': '100', 'baseRate': amount, 'quoteRate': '0'}
                    for d in intervals]
                with self.assertRaisesRegex(NumericalError, f'NONPOSITIVE_ACCRUAL_FACTOR: {expected_field}'):
                    carry_trade(request)

    def test_stale_infeasible_and_proof_refusals_remain_explicit(self):
        stale = config('0', '0', 360)
        stale['quote']['quotedOn'] = '2025-12-01'
        stale['marks'] = []
        self.assertEqual(carry_trade(stale), {**historical(stale), 'modelVersion': VERSION})
        leverage = config('0', '0', 360)
        leverage['position']['maxLeverage'] = '1'
        leverage['marks'] = []
        self.assertEqual(carry_trade(leverage), {**historical(leverage), 'modelVersion': VERSION})
        proof = config('-0.1', '-0.1', 3600)
        proof['requestedAssurance'] = 'proof_required'
        self.assertEqual(carry_trade(proof)['code'], 'UNSUPPORTED_CAPABILITY')
