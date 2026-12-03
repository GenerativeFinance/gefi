"""Bounded model-local numerical validation; not a shared application schema."""
from fractions import Fraction
from hashlib import sha256
import json
import re
from .cash import NumericalError, amount, checked, day, integer, format_money, round_even


def fields(c, names, field):
    if not isinstance(c, dict) or set(c) != set(names.split()):
        raise NumericalError('INPUT_FIELDS', field)


def identity(value, field='id'):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_.:-]{1,128}', value):
        raise NumericalError('INVALID_ID', field)
    return value


def decimal(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?', value):
        raise NumericalError('INVALID_DECIMAL', field)
    result = Fraction(value)
    if abs(result) > 1_000_000:
        raise NumericalError('DECIMAL_RANGE', field)
    return result


def nonnegative(value, field):
    result = amount(value, field)
    if result < 0:
        raise NumericalError('NEGATIVE_DOMAIN', field)
    return result


def ratio(value):
    value = Fraction(value)
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


def posted(value):
    value = Fraction(value)
    return checked(round_even(value.numerator, value.denominator))


def metadata(c, model, version):
    if c.get('requestedAssurance') not in ('none', 'proof_required'):
        raise NumericalError('ASSURANCE_POLICY', 'requestedAssurance')
    try:
        digest = sha256(json.dumps(c, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()
    except (TypeError, ValueError) as error:
        raise NumericalError('INVALID_JSON_INPUT', 'config') from error
    return {'model': model, 'modelVersion': version, 'configurationSha256': digest,
            'experimentStatus': 'not_run', 'assurance': 'unsupported_complete_workload',
            'sourceIdentityStatus': 'caller_declared_not_registry_verified'}


def blocked(meta):
    return {**meta, 'computationStatus': 'blocked', 'code': 'UNSUPPORTED_CAPABILITY'}
