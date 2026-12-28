"""GF-M14 payment arrivals 1.1.0: an observed arrival before the payment request is refused.

payment-calendar-1.0.0 scored such a record as early and on time. The settlement evaluator in payment_route_eval already
refuses the equivalent record. The 1.0.0 function is called unchanged.
"""
from __future__ import annotations

from .payment_calendar import evaluate_arrivals
from .payment_router import instant
from .reference_common import NumericalError

VERSION = 'payment-arrivals-1.1.0'


def evaluate_arrivals_110(c):
    out = {**evaluate_arrivals(c), 'modelVersion': VERSION}
    if out['computationStatus'] != 'blocked':
        requested = {p['paymentId']: p['requestTime'] for p in c['schedule']['payments']}
        for i, row in enumerate(c['observations']):
            if instant(row['observedArrival'], 'observedArrival') < instant(requested[row['paymentId']], 'requestTime'):
                raise NumericalError('ARRIVAL_BEFORE_REQUEST', f'observations[{i}].observedArrival')
    return out
