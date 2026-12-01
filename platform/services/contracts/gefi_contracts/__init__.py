"""Strict service-contract v1 adapter; not a proof verifier."""
import hashlib
import json
from pathlib import Path
import re
import struct
from jsonschema import Draft7Validator

VERSION = "gefi.contracts.v1"
CONTRACT_DIR = Path(__file__).resolve().parents[3] / "contracts" / "v1"
SCHEMA = json.loads((CONTRACT_DIR / "service.schema.json").read_text())
Draft7Validator.check_schema(SCHEMA)


def validate(name, value):
    if name not in SCHEMA["$defs"]:
        raise ValueError("unknown contract: " + name)
    Draft7Validator({**SCHEMA, "$ref": "#/$defs/" + name}).validate(value)
    return value


def canonical_statement_bytes(value):
    s = validate("PublicStatement", value)
    out = b"FZKNUM01" + struct.pack("<HHIq", 1, 3, 16, int(s["weight"]))
    for c in s["clients"]:
        out += struct.pack("<qqI", int(c["x"]), int(c["y"]), int(c["count"]))
    return out + struct.pack("<q", int(s["output"]))


def canonical_statement_digest(value):
    return hashlib.sha256(b"gefi/statement/v1\0" + canonical_statement_bytes(value)).hexdigest()


def round_even_i64(numerator, denominator):
    for x in (numerator, denominator):
        if not isinstance(x, str) or re.fullmatch(r"(?:0|[1-9][0-9]*|-[1-9][0-9]*)", x) is None:
            raise ValueError("invalid rational encoding")
    n, d = int(numerator), int(denominator)
    if not -(2**127) <= n < 2**127 or not 0 < d <= 2**63 - 1:
        raise ValueError("rational out of range")
    q, r = divmod(n, d)
    if 2 * r > d or (2 * r == d and q % 2):
        q += 1
    return validate("Int64", str(q))


def quantize_fzknum(numerator, denominator):
    """Scale-16 rational export; real [-2,2] bounds apply before rounding."""
    n = int(validate("Int64", numerator))
    d = int(validate("Int64", denominator))
    if d <= 0 or n < -2 * d or n > 2 * d:
        raise ValueError("fzknum input out of range")
    return round_even_i64(str(16 * n), str(d))
