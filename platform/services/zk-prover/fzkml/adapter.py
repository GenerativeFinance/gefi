"""Bounded local FZKML adapter; no service wire format or production acceptance."""
from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
import importlib
import json
from pathlib import Path
import sys

PLATFORM = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PLATFORM / "services/contracts"))
from gefi_contracts import canonical_statement_bytes, canonical_statement_digest, validate

HERE = Path(__file__).resolve().parent
PIN = json.loads((HERE / "upstream.lock.json").read_text())
CAPABILITY = json.loads((HERE / "capabilities.json").read_text())


class CapabilityUnavailable(ValueError):
    pass


def capability(request: dict | None = None) -> dict:
    """Validate operator configuration before importing/allocating the backend."""
    if request is not None:
        expected = {"relation": "fzknum-1.0.0", "features": 1, "clients": 3,
                    "scale": 16, "optimizer": "one_sgd_step", "steps": 1}
        if (type(request) is not dict or request != expected or
                any(type(request[k]) is not type(v) for k, v in expected.items())):
            raise CapabilityUnavailable("unsupported relation, shape, encoding or optimizer")
    # A copy prevents a caller mutating the process's capability policy.
    return json.loads(json.dumps(CAPABILITY))


def reference_output(statement: dict) -> int:
    """Independent exact rational reference; no native/circuit invocation."""
    s = validate("PublicStatement", statement)
    w = int(s["weight"])
    updates = []
    for c in s["clients"]:
        x, y = int(c["x"]), int(c["y"])
        prediction = round(Fraction(w * x, 16))
        gradient = round(Fraction((prediction - y) * x, 16))
        updates.append(w - round(Fraction(gradient, 4)))
    numerator = sum(int(c["count"]) * u for c, u in zip(s["clients"], updates))
    return round(Fraction(numerator, sum(int(c["count"]) for c in s["clients"])))


def checked_statement(statement: dict) -> tuple[bytes, str]:
    validate("PublicStatement", statement)
    if int(statement["output"]) != reference_output(statement):
        raise ValueError("declared output does not match the exact supported relation")
    encoded = canonical_statement_bytes(statement)
    if len(encoded) != 92:
        raise CapabilityUnavailable("canonical statement length mismatch")
    return encoded, canonical_statement_digest(statement)


def native_backend():
    try:
        module = importlib.import_module("fzkml_native")
    except ImportError as exc:
        raise CapabilityUnavailable("pinned FZKML native wheel unavailable") from exc
    if (module.CONTRACT_VERSION != "fzknum-1.0.0" or
            module.CONTRACT_SHA256 != PIN["sha256"]["specs/numeric-contract-v1.json"]):
        raise CapabilityUnavailable("native numerical contract does not match source pin")
    return module


@dataclass(frozen=True)
class LocalProof:
    """In-process artifact handle; not a second application wire contract."""
    statement_hash: str
    key_id: str
    parameters_id: str
    result: object


class Adapter:
    """One operator-local research keypair; cannot import caller-supplied keys.

    The public relation binds only public scalar inputs/counts/output. It does
    not bind application tenant/round/roster policy or provide durable replay
    protection. Such requests must remain blocked at the acceptance boundary.
    """
    def __init__(self, configuration: dict):
        capability(configuration)
        self._native = None
        self._session = None

    def prove(self, statement: dict) -> LocalProof:
        encoded, digest = checked_statement(statement)
        if self._session is None:
            self._native = native_backend()
            self._session = self._native.ResearchSession()
        batch = self._native.CanonicalBatch(encoded[:84])
        result = self._session.prove(batch)
        if result.output != int(statement["output"]) or len(result.proof) != 128:
            raise CapabilityUnavailable("native result violates supported relation or proof size")
        return LocalProof(digest, self._session.key_id, self._session.parameters_id, result)

    def verify(self, expected_statement: dict, artifact: LocalProof) -> bool:
        # expected_statement is supplied by the trusted operator context, never
        # reconstructed from the proof, URI, caller verified flag or output.
        encoded, expected_hash = checked_statement(expected_statement)
        if self._session is None:
            raise CapabilityUnavailable("research verification key/session unavailable")
        if (artifact.statement_hash != expected_hash or artifact.key_id != self._session.key_id
                or artifact.parameters_id != self._session.parameters_id):
            return False
        result = artifact.result
        if (result.output != int(expected_statement["output"]) or
                type(result.proof) is not bytes or len(result.proof) != 128):
            return False
        try:
            return self._session.verify(self._native.CanonicalBatch(encoded[:84]), result) is True
        except (ValueError, TypeError, OverflowError):
            return False
