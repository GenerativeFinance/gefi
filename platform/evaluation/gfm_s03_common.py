"""Shared helpers for the Session 03 GF-M experiment measurements.

They mirror the helpers of ``gfm_experiments.py`` so the Session 03 measurement modules can be
imported by that runner without a circular import.
"""
import math
from fractions import Fraction as F

__all__ = ['F', 'metric', 'rational', 'cases_of', 'computed']


def metric(id, value, unit, denominator=None):
    value = float(value)
    if not math.isfinite(value):
        raise RuntimeError(f'{id}: non-finite measurement')
    return {'id': id, 'value': value, 'unit': unit, 'denominator': denominator, 'interval': None}


def rational(value):
    if isinstance(value, dict):
        return F(int(value['numerator']), int(value['denominator']))
    return F(value)


def cases_of(spec, ids):
    return {case['id']: case['input'] for case in spec['cases'] if case['id'] in ids}


def computed(observed):
    """True when an execution returned a result rather than a controlled rejection or a block."""
    return 'errorCode' not in observed and observed.get('computationStatus') != 'blocked'
