"""Shared canonical encoding, digests and refusals for the local-runtime contracts (#1601).

Every contract value is JSON built from str, int, bool, None, lists and objects. Floats are refused: sizes are
integer bytes, times integer microseconds and energy integer millijoules, so a digest never depends on float
formatting. A digest is SHA-256 over a domain tag, a NUL byte and the canonical JSON.
"""
import hashlib
import json
import re

HEX64 = re.compile(r"^[a-f0-9]{64}$")
REVISION = re.compile(r"^[a-f0-9]{40}$")
IDENT = re.compile(r"^[a-z0-9][a-z0-9._-]{0,127}$")


class Refusal(Exception):
    """A named, machine-readable refusal. `reason` is the stable code; never a silent success."""

    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


def _check(value, path="$"):
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return
    if isinstance(value, int):
        return
    if isinstance(value, float):
        raise Refusal(f"float_not_allowed:{path}")
    if isinstance(value, list):
        for index, item in enumerate(value):
            _check(item, f"{path}[{index}]")
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str):
                raise Refusal(f"key_not_string:{path}")
            _check(item, f"{path}.{key}")
        return
    raise Refusal(f"type_not_allowed:{path}")


def canonical(value):
    _check(value)
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def digest(domain, value):
    return hashlib.sha256(domain.encode() + b"\0" + canonical(value)).hexdigest()


def require_int(value, name, minimum=0):
    if type(value) is not int or value < minimum:
        raise Refusal(f"{name}_invalid")
    return value


def require_str(value, name, pattern=None):
    if not isinstance(value, str) or not value or (pattern is not None and not pattern.fullmatch(value)):
        raise Refusal(f"{name}_invalid")
    return value


def ceil_div(numerator, denominator):
    return -(-numerator // denominator)
