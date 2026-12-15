"""GF-M56 carry-trade-1.0.0 accrual-factor boundary: characterization of historical behaviour (#168).

These tests pin what the unchanged, SHA-256-pinned ``carry-trade-1.0.0`` producer does when a leg's
accrual factor ``1 + r * tau`` is positive, zero or negative, and when a scenario shift moves a rate
outside the input range or a factor to zero or below. They record the 1.0.0 defect described in the
13 Dec CI research comment on #168; they are NOT the desired behaviour. A successor version that
refuses these inputs is an owner decision (see CARRY-ACCRUAL-AND-MACRO-TIE-DECISION-PACKET.md) and must
ship as a new version with its own declaration; these 1.0.0 expectations stay as the historical record.

Each factor is recomputed independently here with exact rationals from day counts. The vectors are
model-local and parameterised; the shared catalogue regression fixtures (M78-M82, #1241) belong to S08.
Standard library only.
"""
import copy
import datetime as dt
import hashlib
import json
import traceback
import unittest
from fractions import Fraction as F
from pathlib import Path

from gefi_quant import carry_trade as producer
from gefi_quant.carry_trade import carry_trade
from gefi_quant.cash import NumericalError

ROOT = Path(__file__).resolve().parents[1]
AS_OF = dt.date(2026, 1, 1)
N, S = F(1_000_000), F(100)
BASIS = {'ACT/360': 360, 'ACT/365F': 365}


def sign(value):
    return (value > 0) - (value < 0)


def factor(rate, days, convention):
    """Independent per-leg accrual factor 1 + r * days / basis, exact."""
    return 1 + F(rate) * F(days, BASIS[convention])


def config(base_rate, quote_rate, days, base_dc='ACT/360', quote_dc='ACT/360', scenarios=None):
    maturity = (AS_OF + dt.timedelta(days=days)).isoformat()
    return {'pair': {'base': 'AUD', 'quote': 'JPY'}, 'dayCounts': {'base': base_dc, 'quote': quote_dc},
            'quote': {'asOf': AS_OF.isoformat(), 'quotedOn': AS_OF.isoformat(), 'maturity': maturity, 'spot': '100',
                      'forwardOutright': '100', 'baseRate': base_rate, 'quoteRate': quote_rate, 'maxQuoteAgeDays': 1,
                      'maxBasisBps': '1'},
            'position': {'baseNotional': '1000000', 'capitalQuote': '25000000', 'maxLeverage': '5', 'hedged': False,
                         'hedgeCostBps': '2', 'entryCostBps': '0', 'exitCostBps': '0'},
            'marks': [{'date': maturity, 'spot': '100', 'baseRate': base_rate, 'quoteRate': quote_rate}],
            'scenarios': scenarios or [{'id': 'unchanged', 'spotMove': '0', 'baseRateShiftBps': '0',
                                        'quoteRateShiftBps': '0', 'volatilityMultiplier': '1'}],
            'risk': {'annualVolatility': '0.12', 'tailZ': '2.326'}, 'minorDigits': 0, 'requestedAssurance': 'none'}


def zero_division_frame(case):
    """Run the producer, require ZeroDivisionError and return its innermost carry_trade.py frame (name, source line).

    assertRaises drops the traceback, so the exception is caught directly here.
    """
    try:
        carry_trade(case)
    except ZeroDivisionError as error:
        frames = [f for f in traceback.extract_tb(error.__traceback__) if Path(f.filename).name == 'carry_trade.py']
        return frames[-1].name, frames[-1].line
    raise AssertionError('expected ZeroDivisionError from carry-trade-1.0.0')


class ProducerPinTests(unittest.TestCase):
    def test_producer_bytes_still_match_the_1_0_0_declaration(self):
        declaration = json.loads((ROOT / 'declarations/carry-trade-1.0.0.json').read_text())['producer']
        self.assertEqual(declaration['version'], 'carry-trade-1.0.0')
        self.assertEqual(producer.VERSION, 'carry-trade-1.0.0')
        digest = hashlib.sha256((ROOT / 'gefi_quant/carry_trade.py').read_bytes()).hexdigest()
        # Any accrual-factor refusal changes these bytes, so it must be a successor version, not an edit of 1.0.0.
        self.assertEqual(digest, declaration['sha256'])


class AccrualFactorSweepTests(unittest.TestCase):
    """-10% on both legs, ACT/360, 3,590..3,610 days: each leg's factor is 1 - days/3,600."""

    def test_21_tenor_sweep_records_historical_1_0_0_behaviour(self):
        outcomes = {}
        for days in range(3590, 3611):
            fb, fq = factor('-0.1', days, 'ACT/360'), factor('-0.1', days, 'ACT/360')
            self.assertEqual(fb, fq)
            self.assertEqual(sign(fb), sign(3600 - days))
            c = config('-0.1', '-0.1', days)
            if fb == 0:
                name, line = zero_division_frame(c)
                self.assertEqual(name, 'cip_forward')
                self.assertIn('/ (1 + base_rate * tau_base)', line)
                outcomes[days] = 'ZeroDivisionError'
                continue
            r = carry_trade(c)
            outcomes[days] = r['computationStatus']
            tau = F(days, 360)
            theory = S * fb / fq
            # Equal factors cancel: the CIP forward is spot whether the factor is positive or negative.
            self.assertEqual(r['cip']['theoreticalForward'], float(theory))
            self.assertEqual(r['cip']['basisBps'], 0.0)
            self.assertTrue(r['cip']['withinTolerance'])
            self.assertEqual(r['horizon']['baseYearFraction'], {'numerator': str(tau.numerator), 'denominator': str(tau.denominator)})
            accrued = N * F('-0.1') * tau * S
            self.assertEqual(r['realised']['accruedCarry'], float(accrued))
            self.assertEqual(r['hedged']['netPnl'], float(N * fb * S - N * S * fq - N * S * 2 / 10000))
            # No refusal, warning or limitation names the factor in 1.0.0.
            self.assertNotIn('factor', json.dumps(r).lower())
            if fb < 0:
                # The base deposit plus accrued interest is worth less than nothing at maturity, yet numbers are returned.
                self.assertLess(N + N * F('-0.1') * tau, 0)
                self.assertLess(r['realised']['accruedCarry'], -float(N * S))
        self.assertEqual([d for d, o in outcomes.items() if o == 'computed_provisional' and d < 3600], list(range(3590, 3600)))
        self.assertEqual(outcomes[3600], 'ZeroDivisionError')
        self.assertEqual([d for d, o in outcomes.items() if o == 'computed_provisional' and d > 3600], list(range(3601, 3611)))
        self.assertEqual(len(outcomes), 21)


class PerLegFactorTests(unittest.TestCase):
    def test_quote_leg_only_zero_factor_raises_at_basis_step(self):
        self.assertEqual(factor('0', 3600, 'ACT/360'), 1)
        self.assertEqual(factor('-0.1', 3600, 'ACT/360'), 0)
        name, line = zero_division_frame(config('0', '-0.1', 3600))
        self.assertEqual(name, 'carry_trade')
        self.assertIn('basis_bps = (fwd / theory - 1) * 10000', line)

    def test_base_leg_only_zero_factor_raises_in_cip_forward(self):
        self.assertEqual(factor('-0.1', 3600, 'ACT/360'), 0)
        self.assertEqual(zero_division_frame(config('-0.1', '0', 3600))[0], 'cip_forward')

    def test_mixed_sign_factors_return_a_negative_forward_without_refusal(self):
        fb, fq = factor('-0.1', 3601, 'ACT/360'), factor('0', 3601, 'ACT/360')
        self.assertLess(fb, 0)
        self.assertGreater(fq, 0)
        r = carry_trade(config('-0.1', '0', 3601))
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        theory = S * fq / fb
        self.assertEqual(r['cip']['theoreticalForward'], float(theory))
        self.assertEqual(r['cip']['theoreticalForward'], -360000.0)
        self.assertEqual(r['cip']['basisBps'], float((S / theory - 1) * 10000))
        self.assertFalse(r['cip']['withinTolerance'])

    def test_act_365f_zero_factor_at_3650_days(self):
        self.assertEqual(factor('-0.1', 3650, 'ACT/365F'), 0)
        self.assertEqual(zero_division_frame(config('-0.1', '-0.1', 3650, 'ACT/365F', 'ACT/365F'))[0], 'cip_forward')
        self.assertGreater(factor('-0.1', 3649, 'ACT/365F'), 0)
        self.assertEqual(carry_trade(config('-0.1', '-0.1', 3649, 'ACT/365F', 'ACT/365F'))['computationStatus'],
                         'computed_provisional')

    def test_rate_range_refusal_is_unchanged(self):
        for field, rates in (('quote.baseRate', ('-0.1001', '-0.1')), ('quote.quoteRate', ('-0.1', '-0.1001'))):
            with self.assertRaises(NumericalError) as caught:
                carry_trade(config(*rates, 360))
            self.assertEqual((caught.exception.code, caught.exception.field), ('RATE_RANGE', field))
        # The floor itself is accepted.
        self.assertEqual(carry_trade(config('-0.1', '-0.1', 360))['computationStatus'], 'computed_provisional')

    def test_positive_rate_control_at_zero_boundary_tenor(self):
        self.assertGreater(factor('0.03', 3600, 'ACT/360'), 0)
        r = carry_trade(config('0.03', '0.03', 3600))
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        self.assertEqual(r['cip']['theoreticalForward'], 100.0)


class ScenarioShiftTests(unittest.TestCase):
    """Scenario-shifted rates (line 156) are used with the full-horizon year fractions and are not range-checked."""

    def test_scenario_rates_below_floor_and_nonpositive_factors_are_accepted(self):
        shifts = (('below_floor_positive_factor', '-100', F('-0.11')),
                  ('zero_factor', '-9000', F(-1)),
                  ('negative_factor', '-9100', F('-1.01')))
        scenarios = [{'id': i, 'spotMove': '0', 'baseRateShiftBps': bps, 'quoteRateShiftBps': '0',
                      'volatilityMultiplier': '1'} for i, bps, _ in shifts]
        c = config('-0.1', '-0.1', 360, scenarios=scenarios)
        before = copy.deepcopy(c)
        r = carry_trade(c)
        self.assertEqual(c, before)
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        tau = F(360, 360)
        expected_signs = (1, 0, -1)
        for (sid, _, shifted), want, row in zip(shifts, expected_signs, r['scenarios']):
            self.assertEqual(row['id'], sid)
            self.assertLess(shifted, F('-0.1'))  # outside the RATE_RANGE floor applied to quote inputs
            self.assertEqual(sign(1 + shifted * tau), want)
            carry = N * shifted * tau * S - N * S * F('-0.1') * tau
            self.assertEqual(row['carry'], float(carry))
            self.assertEqual(row['netPnl'], float(carry))
        # The same shifted rate as a quote input is refused.
        with self.assertRaises(NumericalError) as caught:
            carry_trade(config('-0.11', '-0.1', 360))
        self.assertEqual(caught.exception.code, 'RATE_RANGE')


if __name__ == '__main__':
    unittest.main()
