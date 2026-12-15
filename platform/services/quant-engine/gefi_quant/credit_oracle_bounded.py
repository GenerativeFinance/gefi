"""GF-M06 credit-oracle-bounded-1.0.0: the accepted scorecard with a typed refusal where its logistic overflows (#119).

credit-oracle-1.0.0 evaluates the PD as 1 / (1 + exp(-z)) with a 40-digit Decimal
context. Its input schema admits feature values and references of up to 18 integer
digits, so a schema-valid input can make -z so large that Decimal.exp raises an
untyped decimal.Overflow. This producer runs the unchanged 1.0.0 scorer and:

- returns its output, re-stamped with this version, wherever 1.0.0 completes,
  is unavailable or is blocked; every other field is 1.0.0's own;
- re-raises 1.0.0's typed refusals unchanged;
- raises NumericalError('LOG_ODDS_OUT_OF_RANGE', 'logOdds') where 1.0.0 raised
  decimal.Overflow. No PD is invented for that input.

1.0.0's bytes, declaration and GF-M06 evidence are not changed.
"""
from decimal import Overflow
from .cash import NumericalError
from .credit_oracle import VERSION as UPSTREAM_VERSION, score_borrower
from .reference_common import fields, metadata

VERSION = 'credit-oracle-bounded-1.0.0'


def score_borrower_bounded(c):
    fields(c, 'scorecard applicant currency minorDigits lgd ead policy requestedAssurance', 'creditOracleBounded')
    try:
        out = score_borrower(c)
    except Overflow as error:
        raise NumericalError('LOG_ODDS_OUT_OF_RANGE', 'logOdds') from error
    out.update(metadata(c, 'GF-M06', VERSION))
    out['upstreamModelVersion'] = UPSTREAM_VERSION
    return out
