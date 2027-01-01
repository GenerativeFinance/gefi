"""GF-M17 measures of version 1.2.0 (protocol gfm_protocols/v2.GF-M17.json).

Review tasks, catalogue findings and event keys are built again here from the supplied documents. Cited texts, events,
repeated events and dates are checked by the code of v1, which knows the earlier keys: each key goes to it in that form
only if it is the key that the plan describes, so a wrong key stays wrong.
"""
import copy
from collections import Counter
from hashlib import sha256
from itertools import product
import json

from gfm_experiments import metric
import gfm_s03_grounding as first

OWNER, OPEN, CONFIRM = 'obligation_catalogue_owner', 'unassessed', 'unconfirmed_human_review_required'
NO_ACTION = 'no_policy_update_required_withdrawn'
OBLIGATION = ('passageId', 'obligationId', 'policyId')


def in_order(data):
    """The documents with their passages in the order of ids, for the pairing of renumbered passages."""
    data = copy.deepcopy(data)
    for document in (data['predecessor'], data['current']):
        if document:
            document['passages'].sort(key=lambda row: row['id'])
    return data


def keys(data):
    """{the key of the plan: the key of v1} for every change between the two documents."""
    before = data['predecessor'] and data['predecessor']['documentVersion']
    return {sha256(('gefi/domain/v1/regulatory-change-event-1.1\0' + json.dumps([before, old], separators=(',', ':'), ensure_ascii=False)).encode()).hexdigest(): old
            for old in first._m17_derive(in_order(data))}


def renamed(out, names):
    """A result, or an input, with other event keys."""
    out = copy.deepcopy(out)
    for name in ('emittedEventKeys', 'suppressedDuplicateEventKeys'):
        if name in out:
            out[name] = [names.get(key, key) for key in out[name]]
    for row in [*out.get('events', ()), *out.get('reviewTasks', ())]:
        row['eventKey'] = names.get(row['eventKey'], row['eventKey'])
    return out


def document_reason(events, was, status):
    for event in events:
        if event['kind'] == 'status_changed' and was == 'final' and status in ('withdrawn', 'superseded'):
            return 'rule_no_longer_applies', event
    for kind, reason in (('status_changed', 'became_final'), ('effective_date_changed', 'effective_date_changed')):
        for event in events:
            if event['kind'] == kind and status == 'final':
                return reason, event
    return None, None


def expected_tasks(data, out):
    before, current, entries = data['predecessor'], data['current'], data['obligationCatalogue']['entries']
    was, status = before and before['status'], current['status']
    moved = {row[2]: row[1] for row in first._m17_derive(in_order(data)).values() if row[0] == 'passage_renumbered'}
    tasks, asked = [], set()

    def review(entry, passage, event, kind, reason):
        asked.add((passage, entry['obligationId'], entry['policyId']))
        tasks.append(dict(kind=kind, reason=reason, assignee=entry['policyOwner'], policyId=entry['policyId'], obligationId=entry['obligationId'],
                          eventKey=event['eventKey'], passageId=passage, applicability=CONFIRM))

    def catalogue(kind, event, previous):
        tasks.append(dict(kind=kind, assignee=OWNER, eventKey=event['eventKey'], passageId=event['passageId'], previousPassageId=previous, applicability=OPEN))

    for event in out['events']:
        if event['kind'] == 'passage_renumbered' and any(entry['passageId'] == event['previousPassageId'] for entry in entries):
            catalogue('update_obligation_passage', event, event['previousPassageId'])
        if event['kind'] in first.PASSAGE_KINDS and not (status == 'withdrawn' and was != 'final'):
            mapped = [entry for entry in entries if entry['passageId'] == event['passageId']]
            for entry in mapped:
                review(entry, event['passageId'], event, 'monitor_consultation' if status == 'consultation' else 'policy_review', 'text_changed')
            if not mapped:
                catalogue('map_change_to_obligations', event, None)
    reason, cause = document_reason(out['events'], was, status)
    there = {row['id'] for row in current['passages']} | ({row['id'] for row in before['passages']} if reason == 'rule_no_longer_applies' else set())
    for entry in entries if reason else ():
        passage = moved.get(entry['passageId'], entry['passageId'])
        if passage in there and (passage, entry['obligationId'], entry['policyId']) not in asked:
            review(entry, passage, cause, 'policy_review', reason)
    return tasks


def task_errors(data, out):
    was, status = data['predecessor'] and data['predecessor']['status'], data['current']['status']
    wanted, got = (Counter(json.dumps(row, sort_keys=True) for row in rows) for rows in (expected_tasks(data, out), out['reviewTasks']))
    silent = status == 'withdrawn' and was != 'final'
    wrong = sum(event.get('policyAction') != (NO_ACTION if silent and event['kind'] in first.PASSAGE_KINDS else None) for event in out['events'])
    return ((wanted - got) + (got - wanted)).total() + wrong, max(wanted.total(), got.total()) + len(out['events'])


def findings(data, out):
    before, current, entries = data['predecessor'], data['current'], data['obligationCatalogue']['entries']
    moved = {row[2]: row[1] for row in first._m17_derive(in_order(data)).values() if row[0] == 'passage_renumbered'}
    now = {row['id'] for row in current['passages']}
    known = now | {row['id'] for row in (before['passages'] if before else ())}
    return {'passagesWithoutObligation': sorted(now - {moved.get(entry['passageId'], entry['passageId']) for entry in entries}),
            'obligationsWithoutPassage': sorted(({key: entry[key] for key in OBLIGATION} for entry in entries if entry['passageId'] not in known),
                                                key=lambda row: [row[key] for key in OBLIGATION]),
            'documentFindings': ['changed_without_new_version'] if before and before['documentVersion'] == current['documentVersion']
            and (out['events'] or out['suppressedDuplicateEventKeys']) else []}


def reversed_lists(data):
    data = copy.deepcopy(data)
    for rows in (data['predecessor'] and data['predecessor']['passages'], data['current']['passages'], data['obligationCatalogue']['entries'], data['emittedEventKeys']):
        if rows:
            rows.reverse()
    return data


def without_digest(out):
    return {key: value for key, value in out.items() if key != 'configurationSha256'}


def document_changes(grid, inputs):
    day = '2026-05-01'
    for was, status, effective, passage, version in product(grid['predecessor.status'], grid['current.status'], grid['current.effectiveDate'],
                                                            grid['passage p1 of the current document'], grid['current.documentVersion']):
        data = copy.deepcopy(inputs[grid['case']])
        data['predecessor'].update(status=was, adoptionDate=None if was == 'consultation' else day, effectiveDate=grid['predecessor.effectiveDate'])
        data['current'].update(status=status, adoptionDate=None if status == 'consultation' else day, effectiveDate=effective, documentVersion=version)
        rows = data['current']['passages']
        place = next(n for n, row in enumerate(rows) if row['id'] == 'p1')
        if passage == 'absent':
            del rows[place]
        elif passage != 'as supplied':
            rows[place].update({'text Report every month.': {'text': 'Report every month.'}, 'id p9': {'id': 'p9'}}[passage])
        yield data


def measure(protocol, spec, run, observed):
    counts = dict.fromkeys(('executions', 'computed', 'tasks', 'tasked', 'again', 'findings', 'order', 'document', 'silent'), 0)

    def checked(data, out):
        counts['executions'] += 1
        counts['order'] += without_digest(run(reversed_lists(data))) != without_digest(out)
        if first.computed(out):
            counts['computed'] += 1
            wrong, number = task_errors(data, out)
            counts['tasks'] += wrong
            counts['tasked'] += number
            reported = [event['eventKey'] for event in out['events']] + out['suppressedDuplicateEventKeys']
            again = run({**copy.deepcopy(data), 'emittedEventKeys': reported})
            counts['again'] += bool(again['events'] or again['reviewTasks'] or sorted(again['suppressedDuplicateEventKeys']) != sorted(reported))
            wanted = findings(data, out)
            counts['findings'] += {key: out[key] for key in wanted} != wanted
            counts['document'] += sum(task.get('reason', 'text_changed') != 'text_changed' for task in out['reviewTasks'])
            counts['silent'] += out['documentFindings'] == ['changed_without_new_version']
        return out

    def execute(data):
        """For the code of v1: its keys go in, and its keys come out."""
        names = keys(data)
        plan = renamed(data, {old: new for new, old in names.items()})
        return renamed(checked(plan, run(plan)), names)

    inputs = {case['id']: case['input'] for case in spec['cases']}
    points = [*document_changes(protocol['population']['perturbationGrid']['documentChanges'], inputs)]
    further = [{'id': f'grid-point-{n}', 'input': data} for n, data in enumerate(points)]
    translated = [{**case, 'input': in_order(renamed(case['input'], keys(case['input'])))} for case in [*spec['cases'], *further]]
    results = {name: renamed(checked(inputs[name], out), keys(inputs[name])) for name, out in observed.items()}
    results.update({row['id']: renamed(checked(row['input'], run(row['input'])), keys(row['input'])) for row in further})
    rows = {row['id']: row for row in first.gf_m17(protocol, {**spec, 'cases': translated}, execute, results)}
    # What v1 describes of the reference cases is about those alone.
    reference = [out for out in observed.values() if first.computed(out)]
    for name, unit, value in (('fresh-event-count', 'events', sum(len(out['events']) for out in reference)),
                              ('critical-effective-date-event-count', 'events', sum(event['kind'] == 'effective_date_changed' for out in reference for event in out['events'])),
                              ('review-task-count', 'tasks', sum(len(out['reviewTasks']) for out in reference))):
        rows[name] = metric(name, value, unit)
    rows['review-task-violation-count'] = metric('review-task-violation-count', counts['tasks'], 'tasks', counts['tasked'])
    return [*rows.values(),
            metric('recapture-output-count', counts['again'], 'executions', counts['computed']),
            metric('catalogue-finding-mismatch-count', counts['findings'], 'executions', counts['computed']),
            metric('list-order-change-count', counts['order'], 'executions', counts['executions']),
            metric('document-review-task-count', counts['document'], 'tasks', counts['computed']),
            metric('changed-without-new-version-count', counts['silent'], 'executions', counts['computed'])]
