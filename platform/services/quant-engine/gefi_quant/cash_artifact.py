"""Producer for Session 02's existing CashFlowArtifactV1 contract (#65).

Only serializes supplied bindings plus the strict accepted Python cash core.
It neither creates admitted run/receipt identities nor authorizes a caller.
Session 01/02's trusted admission and actual-byte receipt remain authoritative.
"""

from copy import deepcopy
import re
from .cash import NumericalError, project_cash
from .debt import _fields


def _text(value, pattern, field):
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        raise NumericalError("CASH_ARTIFACT_BINDING", field)
    return value


def cash_flow_artifact(c):
    _fields(c, {"input", "bindings"}, "cashArtifactProducer")
    b = c["bindings"]
    _fields(b, {"scope", "runId", "attemptId", "manifestId", "sourceRevision", "engineDigest", "environmentDigest"}, "cashArtifactBindings")
    _fields(b["scope"], {"tenantId", "projectId"}, "scope")
    for key in ("tenantId", "projectId"):
        _text(b["scope"][key], r"[A-Za-z0-9_-]{1,128}", key)
    for key in ("runId", "attemptId"):
        _text(b[key], r"[A-Za-z0-9_-]{1,128}", key)
    for key in ("manifestId", "engineDigest", "environmentDigest"):
        _text(b[key], r"[a-f0-9]{64}", key)
    _text(b["sourceRevision"], r"[a-f0-9]{40}", "sourceRevision")
    result = project_cash(c["input"])
    return {"schemaVersion": "gefi.financial-result.v1", **deepcopy(b), "input": deepcopy(c["input"]), "result": result}
