"""Review a bounded set of relationship, threshold and speculative draft claims."""

from collections import Counter
import re

from .tm_explainer import explain_alert_attributed

VERSION = "tm-explainer-claim-review-1.0.0"
IDENTIFIER = r"[A-Za-z0-9_.:-]{1,128}"
PAIR = re.compile(
    rf"(?:transactions?\s+)?({IDENTIFIER})\s+and\s+(?:transaction\s+)?({IDENTIFIER})\s+"
    r"(?:have|had|involved|involve|used|use)\s+(?:the\s+)?(same|different)\s+counterpart(?:y|ies)\.?",
    re.IGNORECASE,
)
RELATIONSHIP = re.compile(
    r"\b(?:same|different|shared|common)\s+counterpart(?:y|ies)\b|\bbeneficial owner(?:ship)?\b"
    r"|\ball\b[^;.!?]*\b(?:payments|transfers|transactions)\b[^;.!?]*"
    r"\b(?:counterpart(?:y|ies)|went to|came from|were paid to|were received from)\b",
    re.IGNORECASE,
)
RULE_SCOPE = re.compile(rf"\brule\s+({IDENTIFIER})", re.IGNORECASE)
RULE_CONDITION = re.compile(
    rf"rule\s+({IDENTIFIER})\s+(met|did not meet)\s+(?:its |the )?threshold\.?",
    re.IGNORECASE,
)
RULE_WORDS = re.compile(r"\b(?:threshold|trigger(?:ed|s)?|fir(?:ed|es)|condition)\b", re.IGNORECASE)
SPECULATIVE_RISK = re.compile(
    r"\b(?:probably|likely|possibly|may|might|could|appears? to|suspected)\b[^;.!?]*"
    r"\b(?:shell compan(?:y|ies)|money mule[s]?|launder\w*|fraud\w*|illicit (?:funds|proceeds)|"
    r"terrorist financing|structuring|tax evasion)\b",
    re.IGNORECASE,
)
SPECULATIVE_DISPOSITION = re.compile(
    r"\balert\b[^;.!?]*\b(?:can|could|may|might) be (?:closed|cleared|dismissed|resolved|escalated)\b",
    re.IGNORECASE,
)
DESCRIPTION_CLAIM = re.compile(r"\bdescription\b[^;.!?]*\b(?:proves?|confirms?|shows?|establishes?)\b", re.IGNORECASE)
SOURCE_OF_FUNDS_CLAIM = re.compile(
    r"\bsource[- ]of[- ]funds (?:records?|documents?|evidence)\b[^;.!?]*"
    r"\b(?:confirm|confirms|prove|proves|show|shows|establish|establishes)\b",
    re.IGNORECASE,
)
QUESTION = re.compile(r"^(?:who|what|when|where|why|how|do|does|did|can|could|is|are|was|were|would|should|which)\b",
                      re.IGNORECASE)


def _relationship(text, facts, citations):
    pair = PAIR.fullmatch(text.strip())
    if not pair:
        return "relationship_claim_requires_review"
    left, right, relation = pair.groups()
    keys = [f"tx:{left}", f"tx:{right}"]
    if left == right or any(key not in citations or key not in facts for key in keys):
        return "relationship_claim_requires_review"
    counterparties = [facts[key]["values"]["counterpartyId"] for key in keys]
    if None in counterparties:
        return "relationship_claim_requires_review"
    actual = counterparties[0] == counterparties[1]
    claimed = relation.lower() == "same"
    return None if actual == claimed else "counterparty_relationship_mismatch"


def _rule(text, facts, citations):
    assertion = RULE_CONDITION.fullmatch(text.strip())
    if not assertion:
        return "rule_claim_requires_review"
    rule_id, condition = assertion.groups()
    key = f"rule:{rule_id}"
    if key not in citations or key not in facts:
        return "rule_claim_requires_review"
    actual = facts[key]["values"]["conditionReproduced"]
    claimed = condition.lower() == "met"
    return None if claimed == actual else "rule_condition_mismatch"


def _review_findings(text, facts, citations):
    found = {}
    for raw in re.split(r"(?<=[.!?])\s+|\s*;\s*", text):
        clause = raw.strip()
        question = clause.endswith("?") and QUESTION.match(clause)
        if RELATIONSHIP.search(clause) and not question:
            kind = _relationship(clause, facts, citations)
            if kind:
                found[kind] = None
        if RULE_SCOPE.search(clause) and RULE_WORDS.search(clause) and not question:
            kind = _rule(clause, facts, citations)
            if kind:
                found[kind] = None
        if SPECULATIVE_RISK.search(clause) or SPECULATIVE_DISPOSITION.search(clause):
            found["speculative_claim_requires_review"] = None
        if DESCRIPTION_CLAIM.search(clause) or SOURCE_OF_FUNDS_CLAIM.search(clause):
            found["unverified_source_claim"] = None
    return [{"kind": kind, "token": None} for kind in found]


def explain_alert_with_claim_review(c):
    """Keep the attributed findings and route additional unsupported claims to manual review."""
    result = explain_alert_attributed(c)
    result["modelVersion"] = VERSION
    if result["computationStatus"] == "blocked" or result["draftCheck"] is None:
        return result
    check = result["draftCheck"]
    facts = {fact["id"]: fact for fact in result["facts"]}
    counts = Counter(check["findingsByKind"])
    review_count = 0
    for raw, checked in zip(c["draft"]["sentences"], check["sentences"], strict=True):
        extra = _review_findings(raw["text"], facts, set(checked["citations"]))
        checked["findings"].extend(extra)
        checked["accepted"] = not checked["findings"]
        checked["manualClaimReviewRequired"] = bool(extra)
        counts.update(finding["kind"] for finding in extra)
        review_count += bool(extra)
    rejected = sum(not sentence["accepted"] for sentence in check["sentences"])
    check.update(findingsByKind=dict(counts), rejectedSentences=rejected, manualClaimReviewCount=review_count,
                 status="rejected" if rejected else "accepted")
    return result
