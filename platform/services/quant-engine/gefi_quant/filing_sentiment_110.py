"""GF-M03 filing-sentiment-1.1.0: word counts and sentences of supplied filing texts, each sentence read by itself.

The input is that of version 1.0.0, which stays unchanged. That version ends a sentence at every point, so "$3.5 million"
is cut in two. It also lets "not" at the end of one sentence turn a word of the next one, and joins words across sentences.
Here:
- a sentence ends at . ! or ? (and closing quotes or brackets) before a space or the end of the text, or at an empty line;
- terms and negations count within one sentence only, so every counted term lies in exactly one sentence;
- a curly apostrophe counts as a straight one;
- a change against the previous filing is stated only when both filings could be measured;
- the previous filing does not depend on the order of the list, and two with the same id and version are refused.
"""
from fractions import Fraction as F
import re

from .cash import NumericalError
from .filing_sentiment import CATEGORIES, TOKEN, _filing, lexicon, quality
from .forecast_common import rows, text
from .reference_common import blocked, fields, integer, metadata

VERSION = "filing-sentiment-1.1.0"
# A run of end signs with its closing quotes or brackets, or an empty line. Only a run before a space or the end is a sentence end.
STOP = re.compile("[.!?]+[\"')\\]\u201d\u2019]*|\\n[ \\t\\r]*\\n")


def sentences(body):
    """(start, end) of each sentence, without the space around it."""
    start = 0
    ends = [m.end() for m in STOP.finditer(body) if m.group()[0] == "\n" or m.end() == len(body) or body[m.end()].isspace()]
    for end in [*ends, len(body)]:
        part = body[start:end]
        first = start + len(part) - len(part.lstrip())
        if part.strip():
            yield first, first + len(part.strip())
        start = end


def terms(body, plain, start, end, owner, negations, window, longest):
    """The number of words of one sentence, and its terms: the longest one at each place, none of them overlapping."""
    words = [(m.start(), m.end(), m.group().lower()) for m in TOKEN.finditer(plain, start, end)]
    found, i = [], 0
    while i < len(words):
        for n in range(min(longest, len(words) - i), 0, -1):
            term = tuple(word for _, _, word in words[i:i + n])
            if term in owner:
                negated = owner[term] == "positive" and any(word in negations for _, _, word in words[max(0, i - window):i])
                a, b = words[i][0], words[i + n - 1][1]
                found.append({"start": a, "end": b, "term": " ".join(term), "category": "negative" if negated else owner[term], "negated": negated, "quote": body[a:b]})
                i += n
                break
        else:
            i += 1
    return len(words), found


def labels(count):
    if count["positive"] != count["negative"]:
        yield "tone_positive" if count["positive"] > count["negative"] else "tone_negative"
    if count["uncertainty"] or count["litigious"]:
        yield "risk"
    if count["forward_looking"]:
        yield "forward_looking"


def measure(filing, owner, negations, window, language):
    longest = max(map(len, owner), default=1)
    sections, spans, total = [], [], dict.fromkeys(CATEGORIES, 0)
    words = covered = 0
    for section in filing["sections"]:
        body, before = section["text"], len(spans)
        reason = "UNSUPPORTED_LANGUAGE" if filing["language"] != language else quality(body, filing["sourceFormat"])
        if reason:
            sections.append({"sectionId": section["id"], "status": "abstained", "reason": reason})
            continue
        here, plain = 0, body.replace("\u2019", "'")
        for start, end in sentences(body):
            n, found = terms(body, plain, start, end, owner, negations, window, longest)
            count = {key: sum(hit["category"] == key for hit in found) for key in CATEGORIES}
            here += n
            for key in CATEGORIES:
                total[key] += count[key]
            spans += [{"sectionId": section["id"], "start": start, "end": end, "label": label, "quote": body[start:end], "evidence": found} for label in labels(count)]
        words += here
        covered += len(body)
        sections.append({"sectionId": section["id"], "status": "measured", "words": here, "spans": len(spans) - before})
    tone = total["positive"] + total["negative"]
    length = sum(len(section["text"]) for section in filing["sections"])
    net = F(total["positive"] - total["negative"], tone) if tone else None
    status = "measured" if any(section["status"] == "measured" for section in sections) else "abstained"
    return net, {"measurementStatus": status, "sections": sections, "spans": spans, "aggregates": {
        "termCounts": total, "words": words, "netTone": text(net), "per1000Words": {key: text(F(1000 * n, words)) for key, n in total.items()} if words else None,
        "sourceCoverage": text(F(covered, length)) if length else None}}


def analyse_filing(c):
    fields(c, "filing lexicon previousFilings negationWindow requestedAssurance", "filingSentiment")
    meta = metadata(c, "GF-M03", VERSION)
    if c["requestedAssurance"] == "proof_required":
        return blocked(meta)
    owner, negations = lexicon(c["lexicon"])
    window = integer(c["negationWindow"], 0, 10, "negationWindow")
    filing, language = c["filing"], c["lexicon"]["language"]
    published = _filing(filing, "filing")
    net, now = measure(filing, owner, negations, window, language)
    earlier, seen, excluded = {}, set(), {"futureOrSimultaneous": 0, "otherIssuer": 0}
    for i, previous in enumerate(rows(c["previousFilings"], "previousFilings", 50)):
        when = _filing(previous, f"previousFilings.{i}")
        name = previous["id"], previous["version"]
        if name in seen:
            raise NumericalError("DUPLICATE_FILING", f"previousFilings.{i}")
        seen.add(name)
        if previous["issuerId"] != filing["issuerId"]:
            excluded["otherIssuer"] += 1
        elif when >= published:
            excluded["futureOrSimultaneous"] += 1
        else:
            earlier[when, previous["version"], previous["id"]] = previous
    comparison = None
    if earlier:
        prior = earlier[max(earlier)]
        net_before, before = measure(prior, owner, negations, window, language)
        both = now["measurementStatus"] == before["measurementStatus"] == "measured"
        counts = now["aggregates"]["termCounts"], before["aggregates"]["termCounts"]
        comparison = {"filingId": prior["id"], "version": prior["version"], "publishedAt": prior["publishedAt"],
                      "relation": "amendment" if prior["id"] == filing["id"] else "prior_filing", "status": before["measurementStatus"],
                      "termCountChange": {key: counts[0][key] - counts[1][key] for key in CATEGORIES} if both else None,
                      "netToneChange": None if net is None or net_before is None else text(net - net_before)}
    return {**meta, "computationStatus": "completed", **now,
            "filing": {key: filing[key] for key in ("id", "issuerId", "version", "language", "publishedAt", "sourceFormat")},
            "lexicon": {key: c["lexicon"][key] for key in ("id", "version")},
            "classProbabilities": None, "calibrationStatus": "unavailable_unscored_lexicon", "previousComparison": comparison, "previousExcluded": excluded,
            "limitations": ["lexicon counts, not a validated classifier", "no generated explanations", "no return prediction"]}
