"""What a financial model page may show from GeFi's general financial AI or one of its specialists.

A page sends a question about one catalogue model version. An answering runtime returns claims, the specialist receipts
it relied on and its usage. `respond` decides whether the page may show those claims. It answers only when every one of
these holds; otherwise it abstains, names every reason, and withholds the claims:

- the page is a qualified catalogue version that the trusted caller lists, and this answerer may speak on it;
- the answering model is granted, and the registry, asked by the caller, routes it (an approved, measured qualification);
- the knowledge is a generation that verifies against the trusted keys and has not been revoked;
- every claim cites a candidate in that generation, by identity and digest, that has not been revoked;
- every number shown comes from an unaltered, completed specialist receipt under the granted policy and revision,
  for a tool this answerer may use, and claim text holds no digit of its own;
- the usage record keeps to the granted budget.

Request and answer content is data. The page grant, the model route and the knowledge trust come from the caller. An answer
is advisory: `authority` is always `advisory_synthetic`, never an approval, and nothing here runs a model, calls a tool or
changes a record. No model is qualified today, so every real answer abstains with `route_refused`.
"""

from collections.abc import Mapping
from dataclasses import dataclass
import re

from ..knowledge.admission import Refused
from ..knowledge.release import Signed, Trust, verify_generation, verify_revocations
from ..local_runtime.budget import BUDGET_SCHEMA, DIMENSIONS
from ..local_runtime.common import HEX64, IDENT, REVISION, Refusal, canonical, digest
from ..specialists import dispatch as specialists

REQUEST = "gefi.intel.page-assistance-request.v1"
RESPONSE = "gefi.intel.page-assistance-response.v1"
GENERAL = "general-financial"
ANSWERERS = (GENERAL, specialists.CORPORATE, specialists.QUANT, specialists.RISK, specialists.DATA, specialists.PLATFORM)
EXPERIMENT = re.compile(r"^GF-M[0-9]{2}$")
PLACEHOLDER = re.compile(r"\{([a-z0-9_]{1,64})\}")
POLICIES = {policy.digest: policy for policy in (specialists.POLICY_V1, specialists.POLICY_V2)}


@dataclass(frozen=True)
class Page:
    """A catalogue version whose evidence passed and that may run, with the answerers allowed on its page."""

    version_id: str
    declaration_sha256: str
    answerers: frozenset[str]


@dataclass(frozen=True)
class PageGrant:
    repository_revision: str
    pages: Mapping[str, Page]
    models: frozenset[tuple[str, str]]
    policy_digest: str
    budget: Mapping[str, int]
    trust: Trust


@dataclass(frozen=True)
class Knowledge:
    generation: Signed
    members: Mapping[str, bytes]
    revocations: Signed


def _fields(value, *names):
    if not isinstance(value, dict) or set(value) != set(names):
        raise Refusal("malformed")
    return value


def _walk(result, path):
    for step in path:
        if isinstance(result, dict) and isinstance(step, str) and step in result:
            result = result[step]
        elif isinstance(result, list) and type(step) is int and 0 <= step < len(result):
            result = result[step]
        else:
            return None
    return result


def _page(request, grant):
    _fields(request, "schema", "experiment_id", "version_id", "declaration_sha256", "answerer", "question_sha256")
    if request["schema"] != REQUEST or not all(isinstance(request[k], str) for k in request):
        raise Refusal("malformed")
    if not EXPERIMENT.fullmatch(request["experiment_id"]) or not HEX64.fullmatch(request["question_sha256"]):
        raise Refusal("malformed")
    reasons, page = [], grant.pages.get(request["experiment_id"])
    if page is None:
        reasons.append("page_not_qualified")
    elif (request["version_id"], request["declaration_sha256"]) != (page.version_id, page.declaration_sha256):
        reasons.append("page_version_differs")
    elif request["answerer"] not in page.answerers:
        reasons.append("answerer_not_permitted")
    if request["answerer"] not in ANSWERERS:
        reasons.append("answerer_unknown")
    return reasons


def _knowledge(knowledge, grant, now):
    try:
        data = verify_generation(knowledge.generation, knowledge.members, grant.trust)
        revoked = verify_revocations(knowledge.revocations, grant.trust, now)
    except Refused as exc:
        return None, None, [f"knowledge_unverified:{exc}"]
    identity = {key: data[key] for key in ("project", "policy_sha256", "issuer", "key_id", "generation", "epoch")}
    reasons = ["knowledge_generation_revoked"] if data["generation"] in revoked["generations"] else []
    cited = {entry["candidate"]["id"]: entry["candidate_sha256"] for entry in data["entries"]}
    return identity, (cited, set(revoked["candidate_digests"])), reasons


def _receipts(receipts, grant, answerer):
    if not isinstance(receipts, list):
        raise Refusal("malformed")
    usable, reasons = {}, []
    policy = POLICIES.get(grant.policy_digest)
    for index, receipt in enumerate(receipts):
        if not isinstance(receipt, dict) or "receipt_digest" not in receipt:
            raise Refusal("malformed")
        body = {key: value for key, value in receipt.items() if key != "receipt_digest"}
        if digest(specialists.RECEIPT, body) != receipt["receipt_digest"]:
            reasons.append(f"receipt_altered:{index}")
            continue
        tool = policy.tools.get(body.get("tool")) if policy else None
        if body.get("policy_digest") != grant.policy_digest or policy is None:
            reasons.append(f"receipt_policy_differs:{index}")
        elif body.get("source_revision") != grant.repository_revision:
            reasons.append(f"receipt_revision_differs:{index}")
        elif body.get("status") != "completed":
            reasons.append(f"receipt_not_completed:{index}:{body.get('reason')}")
        elif tool is None or (answerer != GENERAL and tool.role != answerer):
            reasons.append(f"receipt_tool_outside_answerer:{index}")
        else:
            usable[receipt["receipt_digest"]] = body["result"]
    return usable, reasons


def _claims(claims, cited, revoked, results):
    if not isinstance(claims, list):
        raise Refusal("malformed")
    if not claims:
        return ["no_claims"]
    reasons = []
    for i, claim in enumerate(claims):
        _fields(claim, "text", "citations", "figures")
        if not isinstance(claim["text"], str) or not claim["text"] or not isinstance(claim["citations"], list) \
                or not isinstance(claim["figures"], list):
            raise Refusal("malformed")
        if not claim["citations"]:
            reasons.append(f"citation_missing:{i}")
        for citation in claim["citations"]:
            _fields(citation, "candidate_id", "candidate_sha256")
            if cited.get(citation["candidate_id"]) != citation["candidate_sha256"]:
                reasons.append(f"citation_unknown:{i}")
            elif citation["candidate_sha256"] in revoked:
                reasons.append(f"citation_revoked:{i}")
        names = set()
        for k, figure in enumerate(claim["figures"]):
            _fields(figure, "name", "receipt_digest", "path", "value")
            if not isinstance(figure["path"], list) or not isinstance(figure["name"], str):
                raise Refusal("malformed")
            names.add(figure["name"])
            found = _walk(results[figure["receipt_digest"]], figure["path"]) if figure["receipt_digest"] in results else None
            if found is None or canonical(found) != canonical(figure["value"]):
                reasons.append(f"figure_unvalidated:{i}:{k}")
        # A number on the page comes only from a validated figure, through its placeholder.
        if re.search(r"[0-9]", PLACEHOLDER.sub("", claim["text"])):
            reasons.append(f"number_without_figure:{i}")
        if set(PLACEHOLDER.findall(claim["text"])) != names:
            reasons.append(f"figure_placeholders_differ:{i}")
    return reasons


def _budget(usage, grant):
    try:
        _fields(usage, "schema", "limits", "spent", "exhausted")
    except Refusal:
        return ["usage_record_invalid"]
    limits = dict(grant.budget)
    if usage["schema"] != BUDGET_SCHEMA or set(limits) - set(DIMENSIONS) or usage["limits"] != limits \
            or not isinstance(usage["spent"], dict) or set(usage["spent"]) != set(limits):
        return ["usage_not_under_granted_budget"]
    if usage["exhausted"] is not None:
        return [f"budget_exhausted:{usage['exhausted']}"]
    if any(type(usage["spent"][k]) is not int or not 0 <= usage["spent"][k] <= limits[k] for k in limits):
        return ["usage_record_invalid"]
    return []


def respond(request, *, grant, model, route, answer, knowledge, now):
    """`grant`, `model`, `route` (from `Registry.route_decision`) and `knowledge` come from the caller; the rest is data."""
    if not REVISION.fullmatch(grant.repository_revision) or not HEX64.fullmatch(grant.policy_digest):
        raise Refusal("page_grant_invalid")
    body = {"schema": RESPONSE, "source_revision": grant.repository_revision, "request_sha256": None, "answerer": None,
            "authority": "advisory_synthetic", "status": "abstained", "reasons": [], "model": None,
            "knowledge_generation": None, "policy_digest": grant.policy_digest, "usage": None, "receipts": [],
            "claims": [], "escalation": "model-page-owner"}
    try:
        reasons = _page(request, grant)
        body.update(request_sha256=digest(REQUEST, request), answerer=request["answerer"])
        model_id, revision = model
        if not IDENT.fullmatch(model_id) or not isinstance(revision, str):
            raise Refusal("malformed")
        body["model"] = {"model_id": model_id, "revision": revision}
        if (model_id, revision) not in grant.models:
            reasons.append("model_not_granted")
        if not isinstance(route, dict) or route.get("status") != "route":
            detail = ",".join(route.get("reasons", [])) if isinstance(route, dict) else "missing"
            reasons.append(f"route_refused:{detail}")
        _fields(answer, "claims", "receipts", "usage")
        identity, evidence, found = _knowledge(knowledge, grant, now)
        reasons += found
        body["knowledge_generation"] = identity
        results, found = _receipts(answer["receipts"], grant, request["answerer"])
        reasons += found
        body["receipts"] = sorted(results)
        if evidence is not None:
            reasons += _claims(answer["claims"], *evidence, results)
        reasons += _budget(answer["usage"], grant)
        body["usage"] = answer["usage"]
        body["reasons"] = sorted(set(reasons))
        if not reasons:
            body.update(status="answered", claims=answer["claims"], escalation=None)
    except (Refusal, KeyError, TypeError, ValueError, RecursionError):
        body.update(reasons=["answer_malformed"], claims=[], usage=None)
    return {**body, "response_digest": digest(RESPONSE, body)}
