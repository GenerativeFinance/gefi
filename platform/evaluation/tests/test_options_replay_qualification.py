from copy import deepcopy
from datetime import datetime, timezone
import unittest

from gefi_quant.cash import NumericalError
from options_replay_qualification import qualify_options_replay


def frame(split, year, quotes):
    t = datetime(year, 1, 1, tzinfo=timezone.utc)
    # The fixture years are not leap years. Annual ACT/365F is exactly 1.
    normalized = [dict(id=id_, sourceId='synthetic-book', contractType='european_forward_option',
                       expiryDate=f'{year + 1}-01-01', yearFraction='1', strike=str(strike), optionType=kind,
                       forward='100', discountFactor='0.95', bid=bid, ask=ask)
                  for id_, strike, kind, bid, ask in quotes]
    return dict(split=split, timestampMs=int(t.timestamp()) * 1000, economicTermsId='same-size-cash-settled',
                displayedContracts={q['id']: {'bid': 1, 'ask': 1} for q in normalized}, quoteInput={
                    'underlyingId': 'SYN-INDEX', 'currency': 'USD', 'minorDigits': 2, 'valuationDate': t.date().isoformat(),
                    'pricingConvention': 'european_black76_forward', 'volatilityUnit': 'annualized_decimal',
                    'dayCount': 'ACT/365F', 'solver': {'maxVolatility': '5', 'priceTolerance': '0.00000001',
                                                      'volatilityTolerance': '0.00000001', 'minimumVega': '0.00001',
                                                      'maxIterations': 100, 'parityTolerance': '0.00000001'},
                    'quotes': normalized, 'requestedAssurance': 'none',
                })


def fixtures():
    calibration = frame('calibration', 2025, [('c', 100, 'call', '5', '6'), ('p', 100, 'put', '5', '6')])
    holdout = frame('holdout', 2026, [('out', 100, 'call', '8', '9'), ('at-bound', 110, 'call', '95', '95')])
    holdout['quoteInput']['quotes'][1].update(expiryDate='2028-01-01', yearFraction='2')
    return [calibration, holdout]


class OptionsReplayQualificationTests(unittest.TestCase):
    def test_separate_price_observation_and_successful_inversion_counts(self):
        result = qualify_options_replay(fixtures())['frames']
        self.assertEqual(result[0]['parityLinkedQuoteIds'], [['c', 'p']])
        self.assertEqual((result[0]['priceObservations'], result[0]['successfulInversions']), (2, 2))
        self.assertEqual((result[1]['priceObservations'], result[1]['successfulInversions']), (2, 1))
        self.assertEqual(result[1]['ivStatuses']['at-bound'], 'no_finite_implied_volatility')
        self.assertEqual((result[1]['eligibleInversions'], result[1]['violations']), (1, []))

    def test_parity_linked_frame_cannot_straddle_calibration_and_holdout(self):
        calibration, _ = fixtures()
        call, put = deepcopy(calibration), deepcopy(calibration)
        call['quoteInput']['quotes'].pop()
        del call['displayedContracts']['p']
        put['split'] = 'holdout'
        put['quoteInput']['quotes'].pop(0)
        del put['displayedContracts']['c']
        with self.assertRaisesRegex(NumericalError, 'PARITY_FRAME_CROSSES_SPLIT'):
            qualify_options_replay([call, put])

    def test_executable_credit_above_discounted_strike_gap_is_withheld(self):
        calibration, _ = fixtures()
        holdout = frame('holdout', 2026, [('near', 100, 'call', '15', '16'), ('far', 110, 'call', '4', '5')])
        result = qualify_options_replay([calibration, holdout])['frames'][-1]
        self.assertEqual(result['status'], 'rejected_executable_vertical')
        self.assertEqual(result['violations'][0], {
            'reason': 'EXECUTABLE_CREDIT_ABOVE_DISCOUNTED_STRIKE_GAP', 'quoteIds': ['near', 'far'],
            'executableCredit': {'numerator': '10', 'denominator': '1'},
            'discountedStrikeGap': {'numerator': '19', 'denominator': '2'},
        })
        self.assertEqual((result['successfulInversions'], result['eligibleInversions']), (2, 0))
        holdout['displayedContracts']['near']['bid'] = 0
        no_depth = qualify_options_replay([calibration, holdout])['frames'][-1]
        self.assertEqual(no_depth['violations'], [])

    def test_expensive_displayed_ask_without_executable_credit_is_allowed_by_this_bound(self):
        calibration, _ = fixtures()
        holdout = frame('holdout', 2026, [('near', 100, 'call', '14.5', '17'), ('far', 110, 'call', '4', '5')])
        result = qualify_options_replay([calibration, holdout])['frames'][-1]
        self.assertEqual(result['violations'], [])  # Executable credit equals 9.50, rather than the ask-minus-bid 13.
        self.assertEqual(result['eligibleInversions'], 2)

    def test_out_of_order_fold_and_mismatched_valuation_date_fail(self):
        calibration = frame('calibration', 2026, [('c', 100, 'call', '5', '6')])
        holdout = frame('holdout', 2025, [('p', 100, 'put', '5', '6')])
        with self.assertRaisesRegex(NumericalError, 'OPTION_REPLAY_CHRONOLOGY'):
            qualify_options_replay([calibration, holdout])
        holdout['quoteInput']['valuationDate'] = '2025-01-02'
        with self.assertRaisesRegex(NumericalError, 'OPTION_REPLAY_CLOCK'):
            qualify_options_replay([calibration, holdout])

    def test_put_vertical_has_the_opposite_strike_direction(self):
        calibration, _ = fixtures()
        holdout = frame('holdout', 2026, [('low-put', 100, 'put', '4', '5'), ('high-put', 110, 'put', '15', '16')])
        result = qualify_options_replay([calibration, holdout])['frames'][-1]
        self.assertEqual(result['violations'][0]['quoteIds'], ['high-put', 'low-put'])
        self.assertEqual(result['eligibleInversions'], 0)
