"""GF-M32 vc-valuation-1.1.0: the exit multiple states its own basis, which must match the exit metric.

1.0.0 takes a bare multiple, so an EBITDA multiple applied to revenue is valued without complaint. The arithmetic is the
unchanged 1.0.0 producer's.
"""
from copy import deepcopy

from .cash import NumericalError
from .debt import _fields
from .vc_valuation import vc_valuation

VERSION = 'vc-valuation-1.1.0'
BASES = ('revenue', 'ebitda')


def vc_valuation_with_basis(config):
    _fields(config, {'currency', 'minorDigits', 'valuationDate', 'exitDate', 'investmentMinor', 'exitMetric', 'exitMultiple',
                     'exitNetDebtMinor', 'equityPolicy', 'target', 'dilutionRounds'}, 'vcValuation')
    metric, multiple = config['exitMetric'], config['exitMultiple']
    _fields(metric, {'amountMinor', 'basis'}, 'exitMetric')
    _fields(multiple, {'valuePpm', 'basis', 'valueKind'}, 'exitMultiple')
    for name, part in (('exitMetric', metric), ('exitMultiple', multiple)):
        if part['basis'] not in BASES:
            raise NumericalError('VALUATION_POLICY', name + '.basis')
    if multiple['valueKind'] != 'enterprise':
        # Net debt is subtracted later; an equity-value multiple would have it deducted twice.
        raise NumericalError('ENTERPRISE_MULTIPLE_REQUIRED', 'exitMultiple.valueKind')
    if metric['basis'] != multiple['basis']:
        raise NumericalError('MULTIPLE_BASIS_MISMATCH', 'exitMultiple.basis')
    base = {k: v for k, v in config.items() if k not in ('exitMetric', 'exitMultiple')}
    result = vc_valuation({**base, 'exitMetricMinor': metric['amountMinor'], 'metricBasis': metric['basis'],
                           'exitMultiplePpm': multiple['valuePpm']})
    return {**result, 'modelVersion': VERSION, 'exitMetric': deepcopy(metric), 'exitMultiple': deepcopy(multiple),
            'investmentMinor': config['investmentMinor'], 'targetKind': config['target']['kind'],
            'investmentTreatment': 'included_in_post_money_excluded_from_pre_money'}
