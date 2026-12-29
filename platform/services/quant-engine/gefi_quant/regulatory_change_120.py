"""GF-M17 regulatory change detection 1.2.0: 1.1.0, and a change of the whole document also asks for a review (#130).

1.0.0 and 1.1.0 created review tasks for changed passages only. A draft that became final with the same wording, a final rule
that was withdrawn or replaced, and a final rule with a new effective date were recorded, and nobody was asked to look at a
policy. Here every obligation of the document then gets a task, unless its own passage already gave one.

The other rules of this version:
- An obligation follows a passage that only got a new number, and the owner of the catalogue is asked to update the reference.
- Passages are read in the order of their ids, so the order of a list no longer decides which of two equal passages moved.
- A document that changed under the same version name is reported in documentFindings.
- Passages without an obligation, and obligations that point to no passage, are listed.

Events, dates and event keys are those of 1.1.0, which is called unchanged. A key that 1.1.0 emitted is recognised.
The scorer of summaries is not part of this version.
"""
from .cash import NumericalError
from .reference_common import fields, metadata
from .regulatory_change_110 import regulatory_change as version_110

VERSION = 'regulatory-change-1.2.0'
FIELDS = 'requestedAssurance sourceId jurisdiction asOfDate predecessor current obligationCatalogue emittedEventKeys'
TEXT = ('passage_added', 'passage_removed', 'passage_modified')
CONFIRM, OWNER = 'unconfirmed_human_review_required', 'obligation_catalogue_owner'
OBLIGATION = ('passageId', 'obligationId', 'policyId')


def _sorted(rows, *keys):
    """Rows in the order of their ids. A malformed list stays as it is, and the earlier version refuses it."""
    if isinstance(rows, list) and all(isinstance(row, dict) and all(isinstance(row.get(key), str) for key in keys) for row in rows):
        return sorted(rows, key=lambda row: [row[key] for key in keys])
    return rows


def _snapshot(snapshot):
    return {**snapshot, 'passages': _sorted(snapshot['passages'], 'id')} if isinstance(snapshot, dict) and 'passages' in snapshot else snapshot


def _document_reason(events, was, status):
    """Why every obligation of the document needs a look, with the event that says so."""
    changed = {event['kind']: event for event in events}
    if 'status_changed' in changed and was == 'final' and status in ('withdrawn', 'superseded'):
        return 'rule_no_longer_applies', changed['status_changed']
    if 'status_changed' in changed and status == 'final':
        return 'became_final', changed['status_changed']
    if 'effective_date_changed' in changed and status == 'final':
        return 'effective_date_changed', changed['effective_date_changed']
    return None, None


def _tasks(events, entries, moved, status, reason, cause, present):
    tasks, done = [], set()

    def review(entry, passage, event, kind, why):
        done.add((passage, entry['obligationId'], entry['policyId']))
        tasks.append({'kind': kind, 'reason': why, 'assignee': entry['policyOwner'], 'policyId': entry['policyId'], 'obligationId': entry['obligationId'],
                      'eventKey': event['eventKey'], 'passageId': passage, 'applicability': CONFIRM})

    def catalogue(kind, event, passage, previous=None):
        tasks.append({'kind': kind, 'assignee': OWNER, 'eventKey': event['eventKey'], 'passageId': passage, 'previousPassageId': previous, 'applicability': 'unassessed'})

    for event in events:
        passage = event.get('passageId')
        if event['kind'] == 'passage_renumbered' and any(entry['passageId'] == event['previousPassageId'] for entry in entries):
            catalogue('update_obligation_passage', event, passage, event['previousPassageId'])
        if event['kind'] in TEXT and 'policyAction' not in event:
            mapped = [entry for entry in entries if entry['passageId'] == passage]
            for entry in mapped:
                review(entry, passage, event, 'monitor_consultation' if status == 'consultation' else 'policy_review', 'text_changed')
            if not mapped:
                catalogue('map_change_to_obligations', event, passage)
    for entry in entries if reason else ():
        passage = moved.get(entry['passageId'], entry['passageId'])
        if passage in present and (passage, entry['obligationId'], entry['policyId']) not in done:
            review(entry, passage, cause, 'policy_review', reason)
    return tasks


def regulatory_change(c):
    fields(c, FIELDS, 'regulatoryChange')
    meta, catalogue, emitted = metadata(c, 'GF-M17', VERSION), c['obligationCatalogue'], c['emittedEventKeys']
    if c['requestedAssurance'] != 'proof_required':
        if not isinstance(catalogue, dict) or not isinstance(catalogue.get('entries'), list):
            raise NumericalError('INPUT_FIELDS', 'obligationCatalogue')
        if not isinstance(emitted, list) or not all(isinstance(key, str) for key in emitted) or len(set(emitted)) != len(emitted):
            raise NumericalError('EMITTED_KEYS', 'emittedEventKeys')
        entries = _sorted(catalogue['entries'], *OBLIGATION)
        c = {**c, 'predecessor': _snapshot(c['predecessor']), 'current': _snapshot(c['current']), 'obligationCatalogue': {**catalogue, 'entries': entries}}
    result = {**version_110({**c, 'emittedEventKeys': []}), **meta}
    if result['computationStatus'] == 'blocked':
        return result
    if len({tuple(entry[key] for key in OBLIGATION) for entry in entries}) != len(entries):
        raise NumericalError('DUPLICATE_OBLIGATION', 'obligationCatalogue')

    current, before = c['current'], c['predecessor']
    status, was = current['status'], before and before['status']
    changes = result['events']
    if status == 'withdrawn' and was == 'final':
        changes = [{key: value for key, value in event.items() if key != 'policyAction'} for event in changes]
    events = [event for event in changes if event['eventKey'] not in emitted]
    moved = {event['previousPassageId']: event['passageId'] for event in changes if event['kind'] == 'passage_renumbered'}
    now = {passage['id'] for passage in current['passages']}
    known = now | {passage['id'] for passage in (before['passages'] if before else [])}
    reason, cause = _document_reason(events, was, status) if before else (None, None)
    places = {moved.get(entry['passageId'], entry['passageId']) for entry in entries}
    return {**result, 'events': events, 'suppressedDuplicateEventKeys': [event['eventKey'] for event in changes if event['eventKey'] in emitted],
            'reviewTasks': _tasks(events, entries, moved, status, reason, cause, known if reason == 'rule_no_longer_applies' else now),
            'documentFindings': ['changed_without_new_version'] if before and changes and before['documentVersion'] == current['documentVersion'] else [],
            'passagesWithoutObligation': sorted(now - places),
            'obligationsWithoutPassage': [{key: entry[key] for key in OBLIGATION} for entry in entries if entry['passageId'] not in known]}
