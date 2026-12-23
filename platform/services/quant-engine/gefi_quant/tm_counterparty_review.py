"""GF-M11 claim review 1.1.0: check a counterparty named in a draft against the cited transactions.

tm-explainer-claim-review-1.0.0 compares two transactions' counterparties with each other, but accepts a
sentence that names the wrong, an invented or an unrecorded counterparty for one transaction. This version keeps
every 1.0.0 finding and adds two:

- counterparty_mismatch: the named party is not the recorded party of any transaction the clause is about;
- counterparty_claim_requires_review: the evidence cannot decide it (no recorded or a masked party, a transaction
  that is not cited, a negated or ambiguous clause).

A named party is accepted only when it is exactly the recorded party of every transaction it is attached to.
"""
from collections import Counter
import re

from .tm_claim_review import QUESTION, explain_alert_with_claim_review

VERSION = "tm-explainer-claim-review-1.1.0"
TOKEN = r"[A-Za-z0-9_](?:[A-Za-z0-9_.:&-]*[A-Za-z0-9_])?"
# A party position: after the word counterparty, after from/to/by/with in a clause that describes a movement, or
# as the subject of a payment verb.
AFTER_WORD = re.compile(rf"\bcounterpart(?:y|ies)\s+(?:(?:was|is|named|called|id)\s+)?({TOKEN})", re.IGNORECASE)
IS_PARTY = re.compile(rf"\bcounterparty\b[^;.!?]*?\b(?:was|is)\s+({TOKEN})", re.IGNORECASE)
MOVEMENT = re.compile(r"\b(?:receiv\w*|receipt\w*|sent|send\w*|paid|pay\w*|transfer\w*|credit\w*|debit\w*|deposit\w*|"
                      r"withdr\w*|came|went|remitt\w*|inbound|outbound|incoming|outgoing|transactions?)\b", re.IGNORECASE)
AFTER_PREPOSITION = re.compile(rf"\b(?:from|to|by|with)\s+(?:the\s+)?(?:counterparty\s+)?({TOKEN})", re.IGNORECASE)
BEFORE_VERB = re.compile(rf"({TOKEN})\s+(?:has\s+|had\s+)?(?:sent|paid|remitted|transferred|credited|deposited|received|withdrew)\b")
NEGATION = re.compile(r"\b(?:not|no|never|neither|nor|without|cannot)\b|n't\b", re.IGNORECASE)
MONTH = re.compile(r"(?:january|february|march|april|may|june|july|august|september|october|november|december)",
                   re.IGNORECASE)


def _occurrences(text, identifiers):
    """Non-overlapping exact identifiers in the text, longest first: [(start, identifier)]."""
    taken, found = [], []
    for identifier in sorted(identifiers, key=lambda i: (-len(i), i)):
        for match in re.finditer(r"(?<![A-Za-z0-9_.:-])" + re.escape(identifier) + r"(?![A-Za-z0-9_:-])", text):
            if all(match.end() <= a or match.start() >= b for a, b in taken):
                taken.append(match.span())
                found.append((match.start(), identifier))
    return sorted(found)


def _looks_like_a_name(token):
    """Free text names carry a capital, digit or joiner; an ordinary lower-case word does not."""
    return token != token.lower() or bool(re.search(r"[0-9_:&-]", token))


def _parties(clause, known, other_ids, currency):
    """[(start, token)] for every party the clause names: recorded identifiers anywhere, other names by position."""
    found = dict(_occurrences(clause, known - other_ids))
    patterns = [AFTER_WORD, IS_PARTY, BEFORE_VERB] + ([AFTER_PREPOSITION] if MOVEMENT.search(clause) else [])
    for pattern in patterns:
        for match in pattern.finditer(clause):
            start, token = match.start(1), match[1]
            by_word = pattern in (AFTER_WORD, IS_PARTY)
            if pattern is BEFORE_VERB and start == 0 and re.fullmatch(r"[A-Z][a-z]+", token):
                continue  # "Funds received ...": a capital that only opens the sentence names nobody
            if any(start <= a < match.end(1) or a <= start < a + len(t) for a, t in found.items()):
                continue
            if token in known and by_word:
                found[start] = token  # an identifier shared with a transaction or rule, named as a counterparty
            elif (token in other_ids or token == currency or MONTH.fullmatch(token)
                  or re.fullmatch(r"[0-9][0-9,.-]*", token) or not _looks_like_a_name(token)):
                continue
            else:
                found[start] = token
    return sorted(found.items())


def _attached(parties, transactions):
    """Transactions each party is attached to: those named since the previous party, else those named after it.

    The second reading applies only to a clause that opens with a party ("CP1 sent T1"), so a party can never be
    matched to a later transaction while an earlier one contradicts it.
    """
    starts = [start for start, _ in parties]
    leading = bool(transactions) and transactions[0][0] > starts[0]
    groups = []
    for i, start in enumerate(starts):
        low, high = (start, starts[i + 1] if i + 1 < len(starts) else float("inf")) if leading else (
            starts[i - 1] if i else -1, start)
        groups.append([tid for at, tid in transactions if low < at < high])
    return groups


def _clause_finding(clause, facts, citations, known, transaction_ids, other_ids, currency):
    parties = _parties(clause, known, other_ids, currency)
    if not parties:
        return None
    if clause.endswith("?") and QUESTION.match(clause):
        return None
    named = _occurrences(clause, transaction_ids)
    cited = [key[3:] for key in citations if key.startswith("tx:") and key in facts]
    scope = [tid for _, tid in named] or cited
    recorded = {tid: facts[f"tx:{tid}"]["values"]["counterpartyId"] if tid in cited else None for tid in scope}
    if NEGATION.search(clause) or not scope or None in recorded.values():
        return "counterparty_claim_requires_review"
    if any(token not in recorded.values() for _, token in parties):
        return "counterparty_mismatch"
    groups = _attached(parties, named) if named else [scope for _ in parties]
    if all(group and all(recorded[tid] == token for tid in group) for (_, token), group in zip(parties, groups)):
        return None
    return "counterparty_claim_requires_review"


def explain_alert_with_counterparty_review(c):
    """The 1.0.0 result with a counterparty check added to every supplied draft sentence."""
    result = explain_alert_with_claim_review(c)
    result["modelVersion"] = VERSION
    if result["computationStatus"] == "blocked" or result["draftCheck"] is None:
        return result
    check = result["draftCheck"]
    facts = {fact["id"]: fact for fact in result["facts"]}
    known = {t["counterpartyId"] for t in c["transactions"] if t["counterpartyId"] is not None}
    transaction_ids = {t["id"] for t in c["transactions"]}
    other_ids = (transaction_ids | {t["sourceId"] for t in c["transactions"]} | {c["alert"]["id"]}
                 | {r["ruleId"] for r in c["alert"]["rules"]}
                 | {r["typology"] for r in c["alert"]["rules"] if r["typology"] is not None})
    counts = Counter(check["findingsByKind"])
    for raw, checked in zip(c["draft"]["sentences"], check["sentences"], strict=True):
        kinds = []
        for clause in re.split(r"(?<=[.!?])\s+|\s*;\s*", raw["text"]):
            kind = _clause_finding(clause.strip(), facts, checked["citations"], known, transaction_ids, other_ids,
                                   c["alert"]["currency"])
            if kind and kind not in kinds:
                kinds.append(kind)
        # The party text is not echoed: it may be a sensitive value the caller asked to mask.
        checked["findings"].extend({"kind": kind, "token": None} for kind in kinds)
        checked["accepted"] = not checked["findings"]
        checked["manualClaimReviewRequired"] = checked["manualClaimReviewRequired"] or bool(kinds)
        counts.update(kinds)
    rejected = sum(not sentence["accepted"] for sentence in check["sentences"])
    check.update(findingsByKind=dict(counts), rejectedSentences=rejected,
                 manualClaimReviewCount=sum(s["manualClaimReviewRequired"] for s in check["sentences"]),
                 status="rejected" if rejected else "accepted")
    return result
