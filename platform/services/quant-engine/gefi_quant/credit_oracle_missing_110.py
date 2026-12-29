"""GF-M06 credit-oracle-missing-1.1.0: 1.0.0 with a typed refusal where its logistic overflows (#119).

A feature value of up to 18 digits can make the log-odds so negative that Decimal.exp raises decimal.Overflow. This
version refuses that input with LOG_ODDS_OUT_OF_RANGE and gives no probability for it, as credit-oracle-bounded-1.0.0
(#1477) does for the scorecard without this missing-value rule. Every other result is that of 1.0.0.
"""
from decimal import Overflow

from .cash import NumericalError
from .credit_oracle_missing import score_borrower_consistent_missing as score_100
from .reference_common import metadata

VERSION = 'credit-oracle-missing-1.1.0'


def score_borrower_consistent_missing(c):
    try:
        result = score_100(c)
    except Overflow as error:
        raise NumericalError('LOG_ODDS_OUT_OF_RANGE', 'logOdds') from error
    return {**result, **metadata(c, 'GF-M06', VERSION)}
