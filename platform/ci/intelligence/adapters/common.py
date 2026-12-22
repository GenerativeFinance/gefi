"""The `gefi-ci-evidence/v1` document shared by the evidence adapters (#1611). Stdlib only.

An adapter never upgrades evidence. Its `state` is one of:

- `passed`: the producer's evidence is present, bound to the expected commit, internally consistent and says passed;
- `failed`: the evidence is bound and says something failed (a test, a journey, a leak scan);
- `evidence_missing`: the evidence, or part of it, is not there, or a case was excluded. Never success;
- `rejected`: what is there cannot be trusted as this commit's evidence (stale, unbound, inconsistent, tampered).

Precedence: rejected, then failed, then evidence_missing, then passed. Items keep the producer's own outcome words
(`inconclusive`, `failed`, `excluded`, ...) verbatim; a failing or inconclusive financial result recorded by a passed
conformance run stays failing or inconclusive in its item.
"""
import hashlib
from pathlib import Path

from intelligence import canonical, manifest

SCHEMA = "gefi-ci-evidence/v1"
STATES = ("passed", "failed", "evidence_missing", "rejected")
MAX_SUMMARY_BYTES = 32 * 1024 * 1024


def read_json(path):
    """(value, sha256, bytes, error) for a JSON file; a symlink, oversized or malformed file is an error, not a value."""
    path = Path(path)
    if path.is_symlink():
        return None, None, None, "symlink"
    if not path.is_file():
        return None, None, None, "absent"
    raw = path.read_bytes()
    if len(raw) > MAX_SUMMARY_BYTES:
        return None, None, len(raw), "too_large"
    digest = hashlib.sha256(raw).hexdigest()
    try:
        return canonical.strict_loads(raw), digest, len(raw), None
    except canonical.CanonicalError as error:
        return None, digest, len(raw), f"malformed:{error}"


def state_of(reasons):
    """The document state from reason codes, each `<state>|<code>`."""
    states = {reason.split("|", 1)[0] for reason in reasons}
    for state in ("rejected", "failed", "evidence_missing"):
        if state in states:
            return state
    return "passed"


def document(adapter, version, attribution, source, binding, items, reasons):
    problem = manifest.attribution_error(attribution)
    if problem:
        raise manifest.AttributionError(problem)
    return {"schema": SCHEMA, "adapter": adapter, "adapter_version": version, "attribution": dict(attribution),
            "source": source, "binding": binding, "state": state_of(reasons),
            "reasons": sorted(set(reasons)), "items": sorted(items, key=lambda item: item["id"])}
