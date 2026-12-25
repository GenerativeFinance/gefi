"""GF-M17 regulatory change detection, version 1.1.0.

Version 1.0.0 recognises a repeated event by its content only. When a rule is
changed, changed back and changed again, the last change looks like the first
one, so it is dropped as a duplicate and nobody is asked to review it. Here an
event key also contains the version of the document that was changed. Capturing
the same change twice still gives the same key. Everything else is version
1.0.0, which stays unchanged.

Keys emitted by version 1.0.0 are not recognised.
"""
from .cash import NumericalError
from .grounding import domain_digest
from .reference_common import fields, metadata
from .regulatory_change import regulatory_change as change_100, score_change_summary as score_100

VERSION = "regulatory-change-1.1.0"
FIELDS = "requestedAssurance sourceId jurisdiction asOfDate predecessor current obligationCatalogue emittedEventKeys"


def _compare(c):
    """The result, and the 1.0.0 keys of the events that were emitted before."""
    fields(c, FIELDS, "regulatoryChange")
    result = {**change_100({**c, "emittedEventKeys": []}), **metadata(c, "GF-M17", VERSION)}
    if result["computationStatus"] == "blocked":
        return result, []
    emitted = c["emittedEventKeys"]
    if not isinstance(emitted, list) or len(set(emitted)) != len(emitted):
        raise NumericalError("EMITTED_KEYS", "emittedEventKeys")
    before = c["predecessor"] and c["predecessor"]["documentVersion"]
    keys = {e["eventKey"]: domain_digest("regulatory-change-event-1.1", [before, e["eventKey"]]) for e in result["events"]}
    known = [old for old, new in keys.items() if new in emitted]

    def fresh(rows):
        return [{**r, "eventKey": keys[r["eventKey"]]} for r in rows if r["eventKey"] not in known]

    result.update(events=fresh(result["events"]), reviewTasks=fresh(result["reviewTasks"]),
                  suppressedDuplicateEventKeys=[keys[k] for k in known])
    return result, known


def regulatory_change(c):
    return _compare(c)[0]


def score_change_summary(c):
    """Score a summary against the changes that version 1.1.0 reports."""
    fields(c, "comparison candidate", "scoreChangeSummary")
    reference, known = _compare(c["comparison"])
    if reference["computationStatus"] == "blocked":
        return reference
    comparison = {**c["comparison"], "emittedEventKeys": known}
    return {**score_100({**c, "comparison": comparison}), "scorerVersion": VERSION}
