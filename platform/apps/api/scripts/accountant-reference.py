"""Private stdin adapter to Session 04's pinned pure accountant; no sampler or I/O."""
from dataclasses import asdict
import json
import sys
from gefi_privacy_accountant import GaussianPolicy, Exposure, account

try:
    raw = sys.stdin.buffer.read(8 * 1024 * 1024 + 1)
    if len(raw) > 8 * 1024 * 1024:
        raise ValueError("history too large")
    request = json.loads(raw)
    if set(request) != {"protected_scope_id", "exposures", "delta"}:
        raise ValueError("unexpected request")
    history = []
    for item in request["exposures"]:
        if set(item) != {"exposure_id", "protected_scope_id", "model_id", "artifact_digest", "policy"}:
            raise ValueError("unexpected exposure")
        history.append(Exposure(item["exposure_id"], item["protected_scope_id"], item["model_id"], item["artifact_digest"], GaussianPolicy(**item["policy"])))
    result = account(request["protected_scope_id"], history, request["delta"])
    print(json.dumps(asdict(result), allow_nan=False, separators=(",", ":")))
except Exception:
    # Never return private IDs, input, dependency paths or stack traces.
    print('{"status":"blocked","reason":"accountant_unavailable_or_invalid_history"}')
    sys.exit(1)
