"""GF-M14 payment arrivals 1.1.0: an arrival before the request is refused (#127)."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.payment_arrivals_110 import evaluate_arrivals_110
from gefi_quant.payment_calendar import evaluate_arrivals
from gefi_quant.reference_common import NumericalError

STORED = json.loads((Path(__file__).resolve().parents[1] / 'declarations/payment-calendar-arrivals-1.0.0-example.json').read_text())['input']


class PaymentArrivalsTests(unittest.TestCase):
    def observed(self, arrival):
        case = deepcopy(STORED)
        request = case['schedule']['payments'][0]
        self.assertEqual((request['paymentId'], request['requestTime']), ('P1', '2026-03-04T15:00:00Z'))
        case['observations'] = [{'paymentId': 'P1', 'observedArrival': arrival}]
        return case

    def test_one_second_before_the_request_is_refused(self):
        case = self.observed('2026-03-04T14:59:59Z')
        self.assertEqual(evaluate_arrivals(deepcopy(case))['pooled']['model']['onTimeRate'], {'numerator': '1', 'denominator': '1'})
        with self.assertRaises(NumericalError) as caught:
            evaluate_arrivals_110(case)
        self.assertEqual((caught.exception.code, caught.exception.field), ('ARRIVAL_BEFORE_REQUEST', 'observations[0].observedArrival'))

    def test_the_request_time_itself_and_the_stored_case_give_the_1_0_0_result(self):
        for case in (self.observed('2026-03-04T15:00:00Z'), STORED, {**STORED, 'requestedAssurance': 'proof_required'}):
            new = evaluate_arrivals_110(deepcopy(case))
            self.assertEqual(new.pop('modelVersion'), 'payment-arrivals-1.1.0')
            old = evaluate_arrivals(deepcopy(case))
            old.pop('modelVersion')
            self.assertEqual(new, old)


if __name__ == '__main__':
    unittest.main()
