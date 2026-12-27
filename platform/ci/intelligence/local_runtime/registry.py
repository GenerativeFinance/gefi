"""Rights-aware model registry (#1648): `gefi.intel-local.model-entry.v1`.

An entry names one exact model revision and its weights by SHA-256, with the weight format, quantization,
architecture (for the #1649 budget), licence and rights. Three decisions read it:

- `acquisition_decision(entry)`: may the weights be acquired at all? Unknown licence or unresolved rights block it.
  Even `eligible` is not authorization: acquisition always needs a separate authorization, which this code never
  grants (`authorization: "not_granted"`).
- `route_decision(entry, ...)`: may a request be routed to this model? It needs, all at once:
  - the current revocation state, with no matching revocation;
  - approved rights and a resolved licence that grant the requested use;
  - observed weights that equal the registered digests exactly;
  - a passed qualification bound to this entry's digest, from a run the adapter labels `measured`. A simulated
    run contains no inference, so it can exercise the harness but never open a route.

  Anything missing is a named refusal, never a default.

Dependency interfaces, not implemented here:
- Rights decisions come from the GEFI-INT-04.04 rights policy (#1623). Until it exists, an entry's `rights.decision`
  is recorded as `unresolved`, and that blocks both acquisition and routing.
- Revocations come from GEFI-INT-05.04 local synchronization and revocation (#1628) as `gefi.intel-local.revocations.v1`.
  If no revocation state is supplied, routing refuses with `revocation_state_unavailable:#1628`.
- Qualification comes from #1650 as a receipt whose `entry_digest` names this entry.
"""
from copy import deepcopy
import re

from .common import HEX64, IDENT, Refusal, digest, require_int, require_str

SCHEMA = "gefi.intel-local.model-entry.v1"
REVOCATIONS_SCHEMA = "gefi.intel-local.revocations.v1"
MEASURED = "measured"  # the adapter ran the registered weights; `MockAdapter` says "simulated"
FORMATS = ("gguf", "mlx", "safetensors")
USES = ("local_inference", "commercial_use", "redistribution", "training", "fine_tuning")
DECISIONS = ("approved", "denied", "unresolved")
PATH = re.compile(r"^(?!/)(?!.*(?:^|/)\.\.?(?:/|$))[A-Za-z0-9._/-]{1,255}$")
EXACT_REVISION = re.compile(r"^(?:[a-f0-9]{40}|sha256:[a-f0-9]{64})$")


def _architecture(raw):
    if not isinstance(raw, dict):
        raise Refusal("model_entry_malformed:architecture")
    total = require_int(raw.get("total_params"), "model_entry_malformed:architecture.total_params", 1)
    active = require_int(raw.get("active_params"), "model_entry_malformed:architecture.active_params", 1)
    if active > total:
        raise Refusal("model_entry_malformed:active_params_exceed_total")
    out = {"total_params": total, "active_params": active,
           "layers": require_int(raw.get("layers"), "model_entry_malformed:architecture.layers", 1),
           "kv_heads": require_int(raw.get("kv_heads"), "model_entry_malformed:architecture.kv_heads", 1),
           "head_dim": require_int(raw.get("head_dim"), "model_entry_malformed:architecture.head_dim", 1),
           "max_context_tokens": require_int(raw.get("max_context_tokens"), "model_entry_malformed:architecture.max_context_tokens", 1)}
    experts = raw.get("experts")
    if experts is None:
        if active != total:
            raise Refusal("model_entry_malformed:active_below_total_without_experts")
        out["experts"] = None
    else:
        count = require_int(experts.get("total") if isinstance(experts, dict) else None, "model_entry_malformed:experts.total", 2)
        routed = require_int(experts.get("active_per_token"), "model_entry_malformed:experts.active_per_token", 1)
        if routed >= count:
            raise Refusal("model_entry_malformed:experts.active_not_below_total")
        if active == total:
            raise Refusal("model_entry_malformed:moe_active_params_equal_total")
        out["experts"] = {"total": count, "active_per_token": routed}
    return out


def validate_entry(raw):
    if not isinstance(raw, dict) or raw.get("schema") != SCHEMA:
        raise Refusal("model_entry_malformed:schema")
    allowed = {"schema", "model_id", "revision", "format", "quantization", "weights", "architecture", "license", "rights"}
    extra = sorted(set(raw) - allowed)
    if extra:
        raise Refusal(f"model_entry_malformed:unknown_field:{extra[0]}")
    model_id = require_str(raw.get("model_id"), "model_entry_malformed:model_id", IDENT)
    revision = raw.get("revision")
    if not isinstance(revision, str) or not EXACT_REVISION.fullmatch(revision):
        raise Refusal("model_revision_not_exact")
    if raw.get("format") not in FORMATS:
        raise Refusal("model_entry_malformed:format")
    quant = raw.get("quantization")
    if not isinstance(quant, dict):
        raise Refusal("model_entry_malformed:quantization")
    quantization = {"scheme": require_str(quant.get("scheme"), "model_entry_malformed:quantization.scheme", IDENT),
                    "bits_per_weight_milli": require_int(quant.get("bits_per_weight_milli"), "model_entry_malformed:quantization.bits", 1000)}
    if quantization["bits_per_weight_milli"] > 32000:
        raise Refusal("model_entry_malformed:quantization.bits")
    weights = raw.get("weights")
    if not isinstance(weights, list) or not weights:
        raise Refusal("model_entry_malformed:weights")
    files = []
    for index, item in enumerate(weights):
        if not isinstance(item, dict):
            raise Refusal(f"model_entry_malformed:weights[{index}]")
        files.append({"path": require_str(item.get("path"), f"model_entry_malformed:weights[{index}].path", PATH),
                      "sha256": require_str(item.get("sha256"), f"model_entry_malformed:weights[{index}].sha256", HEX64),
                      "bytes": require_int(item.get("bytes"), f"model_entry_malformed:weights[{index}].bytes", 1)})
    files.sort(key=lambda f: f["path"])
    if len({f["path"] for f in files}) != len(files):
        raise Refusal("model_entry_malformed:weights_duplicate_path")
    licence = raw.get("license")
    if not isinstance(licence, dict) or licence.get("status") not in ("resolved", "unresolved"):
        raise Refusal("model_entry_malformed:license")
    spdx = licence.get("spdx")
    if licence["status"] == "resolved":
        require_str(spdx, "model_entry_malformed:license.spdx")
        require_str(licence.get("evidence_ref"), "model_entry_malformed:license.evidence_ref")
    rights = raw.get("rights")
    if not isinstance(rights, dict) or rights.get("decision") not in DECISIONS:
        raise Refusal("model_entry_malformed:rights")
    grants = rights.get("grants")
    if not isinstance(grants, dict) or set(grants) != set(USES) or any(type(v) is not bool for v in grants.values()):
        raise Refusal("model_entry_malformed:rights.grants")
    if rights["decision"] != "unresolved":
        require_str(rights.get("decision_ref"), "model_entry_malformed:rights.decision_ref")
    if rights["decision"] != "approved" and any(grants.values()):
        raise Refusal("model_entry_malformed:grants_without_approval")
    return {"schema": SCHEMA, "model_id": model_id, "revision": revision, "format": raw["format"],
            "quantization": quantization, "weights": files, "architecture": _architecture(raw.get("architecture")),
            "license": {"status": licence["status"], "spdx": spdx if licence["status"] == "resolved" else None,
                        "evidence_ref": licence.get("evidence_ref") if licence["status"] == "resolved" else None},
            "rights": {"decision": rights["decision"], "decision_ref": rights.get("decision_ref"), "grants": dict(sorted(grants.items()))}}


def weight_digest(entry):
    return digest("gefi.intel-local.weights.v1", validate_entry(entry)["weights"])


def entry_digest(entry):
    return digest(SCHEMA, validate_entry(entry))


def _rights_reasons(entry, use):
    reasons = []
    if entry["license"]["status"] != "resolved":
        reasons.append("license_unresolved")
    decision = entry["rights"]["decision"]
    if decision == "unresolved":
        reasons.append("rights_unresolved:#1623")
    elif decision == "denied":
        reasons.append("rights_denied")
    elif not entry["rights"]["grants"][use]:
        reasons.append(f"use_not_granted:{use}")
    return reasons


def acquisition_decision(raw):
    entry = validate_entry(raw)
    reasons = _rights_reasons(entry, "local_inference")
    return {"status": "blocked" if reasons else "eligible", "reasons": reasons, "authorization": "not_granted",
            "entry_digest": entry_digest(entry)}


def validate_revocations(raw):
    if not isinstance(raw, dict) or raw.get("schema") != REVOCATIONS_SCHEMA:
        raise Refusal("revocations_malformed:schema")
    epoch = require_int(raw.get("epoch"), "revocations_malformed:epoch", 0)
    revoked = raw.get("revoked")
    if not isinstance(revoked, list):
        raise Refusal("revocations_malformed:revoked")
    for index, item in enumerate(revoked):
        where = f"revocations_malformed:revoked[{index}]"
        if (not isinstance(item, dict) or not set(item) <= {"weight_digest", "file_sha256", "model_id", "revision", "reason"}
                or not {"weight_digest", "file_sha256", "model_id"} & set(item)):
            raise Refusal(where)
        require_str(item.get("reason"), f"{where}.reason")
        # A value that cannot match anything would look like a revocation and revoke nothing.
        if "weight_digest" in item:
            require_str(item["weight_digest"], f"{where}.weight_digest", HEX64)
        if "file_sha256" in item:
            if not isinstance(item["file_sha256"], list) or not item["file_sha256"]:
                raise Refusal(f"{where}.file_sha256")
            for value in item["file_sha256"]:
                require_str(value, f"{where}.file_sha256", HEX64)
        if "model_id" in item:
            require_str(item["model_id"], f"{where}.model_id", IDENT)
        if item.get("revision") is not None:
            require_str(item["revision"], f"{where}.revision", EXACT_REVISION)
            if "model_id" not in item:
                raise Refusal(f"{where}.revision")
    return {"epoch": epoch, "revoked": revoked}


def _files(entry):
    return {item["sha256"] for item in entry["weights"]}


def _named(entry, item):
    """Whether a revocation names this entry by its weights or by its model identity."""
    return (item.get("weight_digest") == digest("gefi.intel-local.weights.v1", entry["weights"])
            or ("model_id" in item and item["model_id"] == entry["model_id"]
                and item.get("revision") in (None, entry["revision"])))


def _revoked(entry, revocations, registered):
    """The reason this entry is revoked, or None.

    Bytes are revoked, not names: an entry that shares a weight file with a revoked entry in the registry is revoked
    too, whatever its model id, revision or file names are. A revoked `weight_digest` that no registered entry has
    cannot be traced to files; such a revocation should also list `file_sha256`.
    """
    for item in revocations["revoked"]:
        files = set(item.get("file_sha256", ())).union(*(_files(other) for other in registered if _named(other, item)))
        if _named(entry, item) or files & _files(entry):
            return item["reason"]
    return None


class Registry:
    """Entries keyed by (model_id, revision). Re-registering the same key with different content is refused."""

    def __init__(self):
        self._entries = {}

    def register(self, raw):
        entry = validate_entry(raw)
        key = (entry["model_id"], entry["revision"])
        existing = self._entries.get(key)
        if existing is not None and existing != entry:
            raise Refusal("revision_content_conflict")
        self._entries[key] = entry
        return entry_digest(entry)

    def get(self, model_id, revision):
        entry = self._entries.get((model_id, revision))
        if entry is None:
            raise Refusal("model_not_registered")
        return deepcopy(entry)

    def prereview(self, model_id, revision, *, revocations, observed_weights, use="local_inference"):
        """Check model rights and artifact provenance ahead of a qualification attempt."""
        if use not in USES:
            raise Refusal("use_unknown")
        entry = self.get(model_id, revision)
        this = entry_digest(entry)
        reasons = []
        epoch = None
        if revocations is None:
            reasons.append("revocation_state_unavailable:#1628")
        else:
            state = validate_revocations(revocations)
            epoch = state["epoch"]
            why = _revoked(entry, state, self._entries.values())
            if why is not None:
                reasons.append(f"model_revoked:{why}")
        reasons += _rights_reasons(entry, use)
        if observed_weights is None:
            reasons.append("weights_unverified")
        elif not isinstance(observed_weights, list) or not all(isinstance(w, dict) for w in observed_weights):
            raise Refusal("observed_weights_malformed")
        else:
            observed = sorted(({"path": w.get("path"), "sha256": w.get("sha256"), "bytes": w.get("bytes")} for w in observed_weights),
                              key=lambda w: str(w["path"]))
            if observed != entry["weights"]:
                reasons.append("weight_digest_mismatch")
        return {"status": "refused" if reasons else "eligible", "reasons": reasons,
                "entry_digest": this, "revocation_epoch": epoch}

    def route_decision(self, model_id, revision, *, revocations, observed_weights, qualification, use="local_inference"):
        decision = self.prereview(model_id, revision, revocations=revocations,
                                  observed_weights=observed_weights, use=use)
        reasons = decision["reasons"]
        if qualification is None:
            reasons.append("qualification_missing")
        elif not isinstance(qualification, dict) or qualification.get("entry_digest") != decision["entry_digest"]:
            reasons.append("qualification_not_for_this_entry")
        elif qualification.get("status") != "passed":
            reasons.append(f"qualification_not_passed:{qualification.get('status')}")
        elif qualification.get("measurement") != MEASURED:
            reasons.append(f"qualification_not_measured:{qualification.get('measurement')}")
        return {**decision, "status": "refused" if reasons else "route"}
