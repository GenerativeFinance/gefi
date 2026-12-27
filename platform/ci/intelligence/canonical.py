"""Canonical JSON bytes and digests shared by the intelligence contracts. Stdlib only.

Canonical form: UTF-8, keys sorted, no insignificant whitespace, no NaN or Infinity, and only JSON types
(dict with str keys, list, str, int, bool, None). Floats are refused so a digest never depends on float formatting;
the contracts carry counts, digests and identifiers, never measured values.
"""
import hashlib
import json
import re

SHA256 = re.compile(r"[0-9a-f]{64}")


class CanonicalError(ValueError):
    """A value that has no canonical form."""


def _check(value, where="$"):
    if value is None or isinstance(value, (bool, str)):
        return
    if isinstance(value, int):
        return
    if isinstance(value, float):
        raise CanonicalError(f"float_not_allowed:{where}")
    if isinstance(value, list):
        for index, item in enumerate(value):
            _check(item, f"{where}[{index}]")
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str):
                raise CanonicalError(f"non_string_key:{where}")
            _check(item, f"{where}.{key}")
        return
    raise CanonicalError(f"unsupported_type:{where}:{type(value).__name__}")


def dumps(value):
    """Canonical bytes for a JSON value."""
    _check(value)
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def digest(value):
    return hashlib.sha256(dumps(value)).hexdigest()


def strict_loads(raw):
    """Parse JSON bytes, refusing duplicate keys, NaN/Infinity and non-UTF-8 input (CanonicalError)."""
    def pairs(items):
        seen = {}
        for key, value in items:
            if key in seen:
                raise CanonicalError(f"duplicate_key:{key}")
            seen[key] = value
        return seen

    def constant(name):
        raise CanonicalError(f"non_finite_number:{name}")

    def number(text):
        value = float(text)
        if value in (float("inf"), float("-inf")):  # `1e999` overflows without reaching parse_constant
            raise CanonicalError("non_finite_number:overflow")
        return value

    try:
        text = raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else raw
        return json.loads(text, object_pairs_hook=pairs, parse_constant=constant, parse_float=number)
    except UnicodeDecodeError as error:
        raise CanonicalError("not_utf8") from error
    except json.JSONDecodeError as error:
        raise CanonicalError(f"invalid_json:{error.msg}") from error
    except RecursionError:
        raise CanonicalError("nesting_too_deep") from None
    except CanonicalError:
        raise
    except ValueError:  # an integer beyond the interpreter's digit limit
        raise CanonicalError("number_too_long") from None
