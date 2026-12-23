"""GF-M11 claim review 1.1.0: check a counterparty named in a draft against the cited transactions.

tm-explainer-claim-review-1.0.0 compares two transactions' counterparties with each other, but accepts a
sentence that names the wrong, an invented or an unrecorded counterparty for one transaction. This version keeps
every 1.0.0 finding and adds two:

- counterparty_mismatch: the named party is not the recorded party of any transaction the clause is about;
- counterparty_claim_requires_review: the evidence cannot decide it (no recorded or a masked party, a transaction
  that is not cited, a negated or ambiguous clause, the recorded party written in another letter case).

A named party is accepted only when it is exactly the recorded party of every transaction it is attached to.
"""
from collections import Counter
import re

from .tm_claim_review import QUESTION, explain_alert_with_claim_review

VERSION = "tm-explainer-claim-review-1.1.0"
TOKEN = r"[A-Za-z0-9_](?:[A-Za-z0-9_.:&-]*[A-Za-z0-9_])?"
OPEN, CLOSE = r"""["'`*“”„‘’«»(\[]*""", r"""["'`*“”‘’«»)\]]*"""
# Lower-case words between a party position and a name ("the shell company Zeta9"). A function word ends the phrase.
WORDS = (r"(?:(?!(?:in|on|at|of|for|from|to|by|with|without|via|per|through|under|over|against|into|onto|after|before|"
         r"during|since|until|as|and|or|but|nor|that|which|who|whom|whose|where|when|while|is|are|was|were|be|been|has|"
         r"have|had|will|would|may|might|can|could|should|than|if|because|so|not|no)\b)(?-i:[a-z]+)\s+)")
ARTICLE = r"(?:the|an?)\s+"
# A party position: after the word counterparty, after from/to/by/with in a clause that describes a movement, after
# "on behalf of", or as the subject of a payment verb.
AFTER_WORD = re.compile(rf"\bcounterpart(?:y|ies)\s+(?:(?:was|is|named|called|id)\s+)?{OPEN}({TOKEN})", re.IGNORECASE)
IS_PARTY = re.compile(rf"\bcounterparty\b[^;.!?]*?\b(?:was|is)\s+{OPEN}({TOKEN})", re.IGNORECASE)
IS_PHRASE = re.compile(rf"\bcounterparty\b[^;.!?]*?\b(?:was|is)\s+{ARTICLE}{WORDS}{{0,6}}{OPEN}({TOKEN})",
                       re.IGNORECASE)
MOVEMENT = re.compile(r"\b(?:receiv\w*|receipt\w*|sent|send\w*|paid|pay\w*|transfer\w*|credit\w*|debit\w*|deposit\w*|"
                      r"withdr\w*|came|went|remitt\w*|inbound|outbound|incoming|outgoing|transactions?)\b", re.IGNORECASE)
AFTER_PREPOSITION = re.compile(rf"\b(?:from|to|by|with)\s+(?:the\s+)?(?:counterparty\s+)?{OPEN}({TOKEN})",
                               re.IGNORECASE)
AFTER_PHRASE = re.compile(rf"\b(?:(?:from|to)\s+(?:{ARTICLE})?|(?:by|with)\s+{ARTICLE}){WORDS}{{0,6}}{OPEN}({TOKEN})",
                          re.IGNORECASE)
ON_BEHALF = re.compile(rf"\bon\s+behalf\s+of\s+(?:{ARTICLE})?{WORDS}{{0,6}}{OPEN}({TOKEN})", re.IGNORECASE)
# "by a SEPA transfer": the capitals name the payment method, not a party.
METHOD = re.compile(r"\s+(?:transfers?|payments?|transactions?|deposits?|credits?|debits?|withdrawals?|wires?)\b")
BEFORE_VERB = re.compile(rf"({TOKEN}){CLOSE}\s+(?:has\s+|had\s+)?(?:sent|paid|remitted|transferred|credited|deposited|received|withdrew)\b")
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
    """[(start, token)] for every party the clause names: recorded identifiers anywhere, other names by position.

    A recorded identifier in another letter case is found too: anywhere when it holds a digit or joiner, by position
    when it is only letters and could be an ordinary word.
    """
    found = dict(_occurrences(clause, known - other_ids))
    folded = {identifier.casefold() for identifier in known - other_ids}
    for match in re.finditer(TOKEN, clause):
        token = match[0]
        if (token.casefold() in folded and not token.isalpha() and token not in other_ids
                and not any(match.start() < a + len(t) and a < match.end() for a, t in found.items())):
            found[match.start()] = token
    patterns = [AFTER_WORD, IS_PARTY, IS_PHRASE, BEFORE_VERB, ON_BEHALF]
    patterns += [AFTER_PREPOSITION, AFTER_PHRASE] if MOVEMENT.search(clause) else []
    for pattern in patterns:
        for match in pattern.finditer(clause):
            start, token = match.start(1), match[1]
            by_word = pattern in (AFTER_WORD, IS_PARTY)
            if pattern is BEFORE_VERB and start == 0 and re.fullmatch(r"[A-Z][a-z]+", token):
                continue  # "Funds received ...": a capital that only opens the sentence names nobody
            if pattern is AFTER_PHRASE and METHOD.match(clause, match.end(1)):
                continue
            if any(start <= a < match.end(1) or a <= start < a + len(t) for a, t in found.items()):
                continue
            if token in known and by_word:
                found[start] = token  # an identifier shared with a transaction or rule, named as a counterparty
            elif (token in other_ids or token == currency or MONTH.fullmatch(token)
                  or re.fullmatch(r"[0-9][0-9,.-]*", token)
                  or not (_looks_like_a_name(token) or token.casefold() in folded)):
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
    folded = {party.casefold() for party in recorded.values()}
    if any(token not in recorded.values() and (token in known or token.casefold() not in folded)
           for _, token in parties):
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
