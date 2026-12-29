"""Which dated input fields are proven to respect the cutoff, field by field (#2309).

``dated-field-inventory.json`` classifies every dated field of the reviewed model versions. Fields are found in the
version's own input schema, including lists and tagged alternatives, so a field that nobody classified is reported.
A tested field has cases here. A case adds or changes one record just before, at and just after the boundary that
applies, and names what each must do:

  changes          the answer differs: the record was used
  unchanged        the answer equals the one without the record, apart from the diagnostics the case names, whose exact
                   new value is checked as well
  refused:<code>   the model refuses the input with that code

Versions without an entry are listed as unreviewed. They are never counted as covered. Synthetic data only; nothing here
changes a model, a declaration or a recorded study. ``python evaluation/dated_fields.py`` prints the report.
"""
from collections import Counter
from copy import deepcopy
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from hashlib import sha256
from importlib import import_module
import json
from pathlib import Path
import re
import sys
from typing import Callable

EVALUATION = Path(__file__).resolve().parent
QUANT = EVALUATION.parent / 'services/quant-engine'
if str(QUANT) not in sys.path:
    sys.path.insert(0, str(QUANT))

from gefi_quant.cash import NumericalError  # noqa: E402

DECLARATIONS = QUANT / 'declarations'
INVENTORY = EVALUATION / 'dated-field-inventory.json'
CLASSES = ('cutoff', 'observation', 'publication', 'revision', 'effective', 'availability', 'scheduled', 'order',
           'duration', 'metadata')
# The last word of a field name that suggests a time, a place in a sequence or a length of time.
TIME_WORDS = {'date', 'time', 'at', 'on', 'days', 'hours', 'minutes', 'seconds', 'months', 'years', 'year', 'quarter', 'month', 'day',
              'period', 'periods', 'index', 'seq', 'sequence', 'ns', 'ms', 'horizon', 'maturity', 'expiry', 'deadline', 'cutoff',
              'start', 'end', 'from', 'to', 'through', 'until', 'checkpoint', 'checkpoints', 'timestamp', 'vintage'}


def words(name):
    return [w.lower() for w in re.findall(r'[A-Z]?[a-z]+|[A-Z]+(?![a-z])|[0-9]+', name)]


def dated(path, schema):
    """whether a schema leaf holds a date, a time, a position in time or a length of time"""
    pattern = schema.get('pattern', '')
    if schema.get('format') in ('date', 'date-time', 'time') or re.search(r'\{4\}\)?-|:\[0-5\]', pattern):
        return True
    names = [name for name in re.sub(r'\[[^]]*\]', '', path).split('.') if name]
    ends = lambda name: name.endswith('asOf') or (words(name) or [''])[-1] in TIME_WORDS
    # A length of time may be named one level up, as in ruleSet.evidenceMaxAgeDays.cyber.
    return ends(names[-1]) or (len(names) > 1 and words(names[-2])[-1:] in (['days'], ['seconds'], ['minutes'], ['months']))


def leaves(schema, path='', root=None):
    """(path, leaf schema) for every value the input may hold. Alternatives with a constant tag keep it: events[type=mid]."""
    root = root or schema
    if '$ref' in schema:
        target = root
        for step in schema['$ref'].removeprefix('#/').split('/'):
            target = target[step]
        schema = {**target, **{k: v for k, v in schema.items() if k != '$ref'}}
    inner = False
    for key in ('oneOf', 'anyOf', 'allOf'):
        for option in schema.get(key, []):
            if not {'type', 'properties', 'items', '$ref', 'enum', 'const', 'pattern', 'oneOf', 'anyOf', 'allOf'} & set(option):
                continue  # a condition such as "one of these is required"; it describes no value
            inner = True
            tag = next((f'{name}={part["const"]}' for name, part in option.get('properties', {}).items() if 'const' in part), None)
            yield from leaves(option, f'{path[:-1]}{tag}]' if tag and path.endswith('[]') else path, root)
    for name, part in schema.get('properties', {}).items():
        inner = True
        yield from leaves(part, f'{path}.{name}' if path else name, root)
    for part in [schema['items']] if isinstance(schema.get('items'), dict) else schema.get('prefixItems', []):
        inner = True
        yield from leaves(part, path + '[]', root)
    if isinstance(schema.get('additionalProperties'), dict):
        inner = True
        yield from leaves(schema['additionalProperties'], path + '.*', root)
    if not inner:
        yield path, schema


def declaration(tag):
    return json.loads((DECLARATIONS / f'{tag}.json').read_text())


def discover(schema):
    return sorted({path for path, leaf in leaves(schema) if path and dated(path, leaf)})


def undescribed(schema):
    """places where the schema takes an object, a list or anything at all without saying what is inside"""
    plain = {'string', 'integer', 'number', 'boolean', 'null'}
    kinds = lambda leaf: {leaf['type']} if isinstance(leaf.get('type'), str) else set(leaf.get('type', ()))
    return sorted({path or '(the whole input)' for path, leaf in leaves(schema)
                   if not ({'const', 'enum'} & set(leaf) or (kinds(leaf) and kinds(leaf) <= plain))})


def engine(tag):
    module, entry = declaration(tag)['producer']['entry'].rsplit('.', 1)
    return getattr(import_module(module), entry)


def example(tag):
    return json.loads((DECLARATIONS / f'{tag}-example.json').read_text())['input']


# ------------------------------------------------------------------------------------------------ cases

MOMENTS = ('before', 'at', 'after')
CHANGES, UNCHANGED = 'changes', 'unchanged'


@dataclass(frozen=True)
class Case:
    id: str
    tag: str
    path: str
    moments: tuple            # the value just before, at and just after the boundary
    expect: tuple             # what each must do
    record: Callable          # moment -> the added record
    where: Callable           # input -> the list it goes into
    base: Callable = None     # (published example, moment) -> the input without the record
    reports: dict = field(default_factory=dict)  # {place: (value without the record, moment) -> the exact value when it is left out}
    view: Callable = None     # (answer, answer without the record) -> what must stay the same, when that is not all of it
    ordered: bool = False     # the input is a sequence: the record goes to `place(moment)` only
    place: Callable = None


def day(value, days):
    return (date.fromisoformat(value) + timedelta(days=days)).isoformat()


def second(value, seconds):
    return (datetime.fromisoformat(value.replace('Z', '+00:00')) + timedelta(seconds=seconds)).strftime('%Y-%m-%dT%H:%M:%SZ')


def days_around(value):
    return day(value, -1), value, day(value, 1)


def seconds_around(value):
    return second(value, -1), value, second(value, 1)


USED_THEN_OUT = (CHANGES, CHANGES, UNCHANGED)
one_more = lambda before, _moment: before + 1

# GF-M09 vendor risk. V3 has no evidence, no prior and no recent incident in the published example.
AS_OF = '2026-12-01'
WITHHELD_INCIDENT = {'withheld.incidentsReportedAfterAsOf': one_more}
INCIDENT = {'id': 'extra', 'vendorId': 'V3', 'occurredOn': '2026-11-20', 'reportedOn': AS_OF, 'severity': 'material'}
EVIDENCE = {'id': 'extra', 'vendorId': 'V3', 'component': 'cyber', 'observedOn': '2026-11-01', 'riskScore': '0.7', 'source': 'src-cyber'}
PRIOR = {'vendorId': 'V3', 'ruleVersion': 'r1', 'compositeScore': '0.9'}
FEED = {'vendorId': 'V3', 'source': 'feed-1', 'coveredFrom': '2026-01-01', 'coveredThrough': AS_OF}


def without_receipt(c):
    """the same synthetic vendors in the narrower input of 1.0.0"""
    ages = {k: v for k, v in c['ruleSet']['evidenceMaxAgeDays'].items() if k != 'operational'}
    return {**{k: v for k, v in c.items() if k != 'incidentCoverage'}, 'ruleSet': {**c['ruleSet'], 'evidenceMaxAgeDays': ages},
            'evidence': [{k: v for k, v in e.items() if k != 'receivedOn'} for e in c['evidence']],
            'priorAssessments': [{**p, 'compositeScore': '0.4'} for p in c['priorAssessments']]}


def vendor_cases(tag, short):
    received = {'receivedOn': AS_OF} if tag == 'vendor-risk-1.1.0' else {}
    after = 'evidenceReceivedAfterAsOf' if received else 'evidenceObservedAfterAsOf'
    base = None if received else lambda _c, _moment: without_receipt(example('vendor-risk-1.1.0'))
    at_cutoff = lambda c, moment: {**(base(c, moment) if base else c), 'asOf': moment}
    yield Case(f'{short}-incident-reported', tag, 'incidents[].reportedOn', days_around(AS_OF), USED_THEN_OUT,
               lambda m: {**INCIDENT, 'reportedOn': m}, lambda c: c['incidents'], base, reports=WITHHELD_INCIDENT)
    yield Case(f'{short}-incident-occurred', tag, 'incidents[].occurredOn', days_around(AS_OF), (CHANGES, CHANGES, 'refused:REPORTED_BEFORE_OCCURRED'),
               lambda m: {**INCIDENT, 'occurredOn': m}, lambda c: c['incidents'], base)
    yield Case(f'{short}-incident-same-day-as-another', tag, 'incidents[].reportedOn', days_around(AS_OF), USED_THEN_OUT,
               lambda m: {**INCIDENT, 'vendorId': 'V2', 'occurredOn': '2026-11-10', 'reportedOn': m}, lambda c: c['incidents'], base, reports=WITHHELD_INCIDENT)
    # A prior must be strictly older than the cutoff.
    yield Case(f'{short}-prior', tag, 'priorAssessments[].asOf', days_around(AS_OF), (CHANGES, *('refused:PRIOR_NOT_BEFORE_ASOF',) * 2),
               lambda m: {**PRIOR, 'asOf': m}, lambda c: c['priorAssessments'], base)
    # The same record while the cutoff moves past it. The published feed ends on 28 November, so no cutoff may be earlier.
    fixed = '2026-11-30'
    yield Case(f'{short}-cutoff', tag, 'asOf', days_around(fixed), (UNCHANGED, CHANGES, CHANGES),
               lambda _m: {**EVIDENCE, 'observedOn': fixed, **({'receivedOn': fixed} if received else {})}, lambda c: c['evidence'], at_cutoff,
               {f'withheld.{after}': one_more})
    if not received:
        yield Case(f'{short}-evidence-observed', tag, 'evidence[].observedOn', days_around(AS_OF), USED_THEN_OUT,
                   lambda m: {**EVIDENCE, 'observedOn': m}, lambda c: c['evidence'], base, reports={f'withheld.{after}': one_more})
        return
    yield Case(f'{short}-evidence-observed', tag, 'evidence[].observedOn', days_around(AS_OF), (CHANGES, CHANGES, 'refused:RECEIVED_BEFORE_OBSERVED'),
               lambda m: {**EVIDENCE, 'observedOn': m, **received}, lambda c: c['evidence'])
    late = {f'withheld.{after}': one_more}
    yield Case(f'{short}-evidence-delayed', tag, 'evidence[].receivedOn', days_around(AS_OF), USED_THEN_OUT,
               lambda m: {**EVIDENCE, 'receivedOn': m}, lambda c: c['evidence'], reports=late)
    # E1 again with another score: the day it describes is the same, only the day it arrived differs.
    yield Case(f'{short}-evidence-late-revision', tag, 'evidence[].receivedOn', days_around(AS_OF), (*('refused:EVIDENCE_DATE_CONFLICT',) * 2, UNCHANGED),
               lambda m: {**EVIDENCE, 'vendorId': 'V1', 'component': 'financial', 'observedOn': '2026-06-01', 'receivedOn': m}, lambda c: c['evidence'], reports=late)
    yield Case(f'{short}-feed-through', tag, 'incidentCoverage[].coveredThrough', days_around(AS_OF), (CHANGES, CHANGES, 'refused:COVERAGE_AFTER_ASOF'),
               lambda m: {**FEED, 'coveredThrough': m}, lambda c: c['incidentCoverage'])
    yield Case(f'{short}-feed-from', tag, 'incidentCoverage[].coveredFrom', days_around(AS_OF), (CHANGES, CHANGES, 'refused:COVERAGE_ORDER'),
               lambda m: {**FEED, 'coveredFrom': m}, lambda c: c['incidentCoverage'])


# GF-M03 filings. A filing is compared with the latest strictly earlier one of the same issuer.
FILING_AT, PRIOR_AT = '2040-03-01T12:00:00Z', '2039-03-01T12:00:00Z'
SIMULTANEOUS = {'previousExcluded.futureOrSimultaneous': one_more}


def filing(at, version=1):
    return {'id': 'extra', 'issuerId': 'synthetic-acme', 'version': version, 'language': 'en', 'publishedAt': at, 'sourceFormat': 'text',
            'sections': [{'id': 'mdna', 'title': 'Synthetic discussion', 'text': 'Litigation may adversely affect us.'}]}


FILING = 'filing-sentiment-1.0.0'
FILING_CASES = [
    Case('m03-previous', FILING, 'previousFilings[].publishedAt', seconds_around(FILING_AT), (CHANGES, UNCHANGED, UNCHANGED),
         filing, lambda c: c['previousFilings'], reports=SIMULTANEOUS),
    Case('m03-previous-corrected', FILING, 'previousFilings[].publishedAt', seconds_around(FILING_AT), (CHANGES, UNCHANGED, UNCHANGED),
         lambda m: {**filing(m, 2), 'id': 'prior'}, lambda c: c['previousFilings'], reports=SIMULTANEOUS),
    # Two filings with one publication time: the higher version is the one compared. A second earlier it is not the latest.
    Case('m03-same-time-as-another', FILING, 'previousFilings[].publishedAt', seconds_around(PRIOR_AT), (UNCHANGED, CHANGES, CHANGES),
         lambda m: filing(m, 2), lambda c: c['previousFilings']),
    Case('m03-cutoff', FILING, 'filing.publishedAt', seconds_around('2039-09-01T00:00:00Z'), (UNCHANGED, UNCHANGED, CHANGES),
         lambda _m: filing('2039-09-01T00:00:00Z'), lambda c: c['previousFilings'],
         lambda c, m: {**c, 'filing': {**c['filing'], 'publishedAt': m}}, SIMULTANEOUS)]

# GF-M14 routes. H9 is a direct route with the best rate. It starts at the request time.
REQUEST = '2026-06-30T09:00:00Z'
ROUTER = 'payment-router-1.0.0'


def hop(cutoff='16:00', **quote):
    return {'hopId': 'H9', 'provider': 'prov-h9', 'fromNode': 'US', 'toNode': 'DE', 'fromCurrency': 'USD', 'toCurrency': 'EUR', 'fixedFeeMinor': '0', 'percentageFee': '0',
            'fxQuote': {'quoteId': 'q9', 'baseCurrency': 'USD', 'quoteCurrency': 'EUR', 'rate': '0.99', 'quotedAt': '2026-06-30T08:50:00Z', 'expiresAt': '2026-06-30T12:00:00Z', **quote},
            'cutoffTime': cutoff, 'settlementMinutes': 10, 'complianceEligible': True, 'sanctionsCleared': True, 'available': True, 'maxAmountMinor': None}


def rejected_for(reason):
    """H9 appears once more among the rejected routes, for this reason alone, and nowhere else."""
    def routes(before, _moment, after):
        extra = [route for route in after if route['routeId'] == 'H9']
        assert [r['reason'] for route in extra for r in route['rejectionReasons']] == [reason], extra
        assert [leg['amountOutMinor'] is None for route in extra for leg in route['hops']] == [reason != 'missed_cutoff'], extra
        return sorted([*before, *extra], key=lambda route: route['routeId'])
    return {'search.candidatesEvaluated': one_more, 'rejectedRoutes': routes}


WITHHELD_QUOTE = {**rejected_for('quote_withheld_after_request'), 'withheldQuotes.count': one_more,
                  'withheldQuotes.quoteIds': lambda before, _moment: sorted([*before, 'q9'])}
hops = lambda c: c['hops']
at_request = lambda c, m: {**c, 'payment': {**c['payment'], 'requestTime': m}}
ROUTER_CASES = [
    Case('m14-quoted', ROUTER, 'hops[].fxQuote.quotedAt', seconds_around(REQUEST), USED_THEN_OUT, lambda m: hop(quotedAt=m), hops, reports=WITHHELD_QUOTE),
    Case('m14-request', ROUTER, 'payment.requestTime', seconds_around('2026-06-30T08:52:00Z'), (UNCHANGED, CHANGES, CHANGES),
         lambda _m: hop(quotedAt='2026-06-30T08:52:00Z'), hops, at_request, WITHHELD_QUOTE),
    # A quote may end in the future. It is over at the very second it expires.
    Case('m14-expires', ROUTER, 'hops[].fxQuote.expiresAt', seconds_around(REQUEST), (UNCHANGED, UNCHANGED, CHANGES),
         lambda m: hop(expiresAt=m), hops, reports=rejected_for('expired_quote')),
    Case('m14-cutoff-time', ROUTER, 'hops[].cutoffTime', ('08:59', '09:00', '09:01'), (UNCHANGED, CHANGES, CHANGES),
         lambda m: hop(m), hops, reports=rejected_for('missed_cutoff'))]


def missed_deadline(before, _moment, after):
    extra = [route for route in after if route['routeId'] == 'H9']
    assert [route['rejectionReasons'] for route in extra] == [[{'hopId': None, 'reason': 'misses_deadline'}]], extra
    return sorted([*before, *extra], key=lambda route: route['routeId'])


# H9 arrives at 09:10. The payer sets the deadline, which lies in the future; a route may use it up to the second.
ROUTER_CASES.append(
    Case('m14-deadline', ROUTER, 'payment.deadline', seconds_around('2026-06-30T09:10:00Z'), (UNCHANGED, CHANGES, CHANGES),
         lambda _m: hop(), hops, lambda c, m: {**c, 'payment': {**c['payment'], 'deadline': m}},
         {'search.candidatesEvaluated': one_more, 'rejectedRoutes': missed_deadline}))

# GF-M65 replay. Events at 0, 1 and 2 seconds, renumbered so that one fits between. The boundary is the event at 2 seconds.
REPLAY = 'avellaneda-stoikov-replay-1.0.0'
MID, TRADE = {'type': 'mid', 'price': '99'}, {'type': 'trade', 'price': '98', 'side': 'sell', 'quantity': 1}
QUOTE = ('id', 'side', 'price', 'size', 'postedAt', 'reservationPrice', 'optimalSpread')


def decided(answer, reference):
    """Every quote and fill up to the last event of the input without the record, with its time. A quote is still open then,
    so how it ended is not part of the decision."""
    out = []
    for run, other in zip(answer['variants'], reference['variants'], strict=True):
        out.append({'id': run['id'], 'quotes': [{k: q[k] for k in QUOTE} for q in run['quotes'][:len(other['quotes'])]],
                    'fills': [f for f in run['fills'] if f['eventSeq'] <= 30]})
    return out


def posted(answer, _reference):
    return [{'id': run['id'], 'quotes': [{k: q[k] for k in QUOTE} for q in run['quotes']]} for run in answer['variants']]


def renumbered(c, _moment=None):
    return {**c, 'events': [{**e, 'seq': 10 * e['seq']} for e in c['events']]}


def replay_cases():
    for kind, event in (('mid', MID), ('trade', TRADE)):
        path = f'events[type={kind}]'
        yield Case(f'm65-{kind}-time', REPLAY, f'{path}.time', ('1.999999999999', '2', '2.000000000001'), (CHANGES, UNCHANGED, UNCHANGED),
                   lambda m, event=event: {**event, 'time': m, 'seq': 25 if m.startswith('1') else 40}, lambda c: c['events'], renumbered,
                   view=decided, ordered=True, place=lambda m: 2 if m.startswith('1') else 3)
        yield Case(f'm65-{kind}-out-of-order', REPLAY, f'{path}.time', ('1.999999999999', '2', '2.000000000001'), ('refused:EVENT_ORDER', UNCHANGED, UNCHANGED),
                   lambda m, event=event: {**event, 'time': m, 'seq': 40}, lambda c: c['events'], renumbered, view=decided, ordered=True, place=lambda _m: 3)
        yield Case(f'm65-{kind}-seq', REPLAY, f'{path}.seq', (29, 30, 31), (CHANGES, 'refused:EVENT_ORDER', UNCHANGED),
                   lambda m, event=event: {**event, 'time': '2', 'seq': m}, lambda c: c['events'], renumbered,
                   view=decided, ordered=True, place=lambda m: 2 if m < 30 else 3)
    # New prices are quoted only before the horizon.
    yield Case('m65-horizon', REPLAY, 'horizonSeconds', ('9.999999999999', '10', '10.000000000001'), (CHANGES, UNCHANGED, UNCHANGED),
               lambda m: {**MID, 'time': m, 'seq': 40}, lambda c: c['events'], renumbered, view=posted, ordered=True, place=lambda _m: 3)


CASES = [*vendor_cases('vendor-risk-1.0.0', 'm09-v100'), *vendor_cases('vendor-risk-1.1.0', 'm09-v110'), *FILING_CASES, *ROUTER_CASES, *replay_cases()]


# ---------------------------------------------------------------------------------------------- running

def at_place(out, place):
    for step in place.split('.'):
        out = out[step]
    return out


def answer(run, data):
    try:
        out = json.loads(json.dumps(run(deepcopy(data))))
    except NumericalError as error:
        return f'refused:{error.code}'
    out.pop('configurationSha256', None)  # a digest of the input, so it always differs
    return out


def outcome(case, run, moment, shape):
    """What the model did with the record. `shape` puts the record at a place in the list and may turn the list around."""
    data = deepcopy(example(case.tag))
    data = case.base(data, moment) if case.base else data
    without, given = deepcopy(data), deepcopy(data)
    rows = case.where(given)
    rows.insert(case.place(moment) if case.ordered else {'first': 0, 'middle': len(rows) // 2, 'last': len(rows), 'reversed': len(rows) // 2}[shape], deepcopy(case.record(moment)))
    if shape == 'reversed':
        rows.reverse()
        case.where(without).reverse()
    before, after = answer(run, without), answer(run, given)
    if isinstance(before, str):
        return f'no answer without the record: {before}'
    if isinstance(after, str):
        return after
    if case.view:
        return UNCHANGED if case.view(after, before) == case.view(before, before) else CHANGES
    # Put the exact expected diagnostics into the answer without the record, then nothing at all may differ.
    expected = deepcopy(before)
    for place, value in case.reports.items():
        *way, last = place.split('.')
        holder, old = at_place(expected, '.'.join(way)) if way else expected, at_place(before, place)
        try:
            holder[last] = value(old, moment) if value.__code__.co_argcount == 2 else value(old, moment, at_place(after, place))
        except AssertionError:
            return CHANGES
    return UNCHANGED if after == expected else CHANGES


def run_case(case, run=None):
    """[(moment name, shape, wanted, got)] for each check of the case"""
    run = run or engine(case.tag)
    shapes = ('as_given',) if case.ordered else ('first', 'middle', 'last', 'reversed')
    return [(name, shape, wanted, outcome(case, run, moment, shape))
            for name, moment, wanted in zip(MOMENTS, case.moments, case.expect, strict=True) for shape in shapes]


# ------------------------------------------------------------------------------------------------ report

def inventory():
    return json.loads(INVENTORY.read_text())


def digest(tag):
    return sha256((DECLARATIONS / f'{tag}.json').read_bytes()).hexdigest()


def problems(book, cases=CASES, schema_of=lambda tag: declaration(tag)['inputSchema'], digest_of=digest):
    """What makes the inventory out of date or incomplete, in words that name the version and the field."""
    out = []
    for tag, entry in book['versions'].items():
        if entry['declarationSha256'] != digest_of(tag):
            out.append(f'{tag}: the declaration changed. Review its fields again')
        found, listed, tested = set(discover(schema_of(tag))), entry['fields'], {case.path for case in cases if case.tag == tag}
        out += [f'{tag}: {path} is not classified' for path in sorted(found - set(listed))]
        out += [f'{tag}: {path} is not in the input schema any more' for path in sorted(set(listed) - found)]
        for path, row in listed.items():
            if row['class'] not in CLASSES:
                out.append(f'{tag}: {path} has the unknown class {row["class"]}')
            if row['status'] not in ('tested', 'exempt', 'untested') or (row['status'] == 'tested') != (path in tested):
                out.append(f'{tag}: {path} is listed as {row["status"]}, which its cases do not support')
            if not row.get('rationale') or row.get('review') not in ('proposed', 'accepted'):
                out.append(f'{tag}: {path} needs a reason and a review status')
        out += [f'{tag}: the schema does not say what {path} holds' for path in undescribed(schema_of(tag))]
        out += [f'{tag}: a case names {path}, which is not listed' for path in sorted(tested - set(listed))]
    return out


def report(book=None):
    book = book or inventory()
    versions = {}
    for tag, entry in sorted(book['versions'].items()):
        cases = [case for case in CASES if case.tag == tag]
        results = {case.id: run_case(case) for case in cases}
        by = lambda status: sorted(path for path, row in entry['fields'].items() if row['status'] == status)
        failed = sorted(name for name, checks in results.items() if any(wanted != got for _m, _s, wanted, got in checks))
        covered = [path for path in by('tested') if not any(case.id in failed for case in cases if case.path == path)]
        versions[tag] = {
            'definition': declaration(tag)['modelDefinitionId'], 'declarationSha256': entry['declarationSha256'],
            'datedFields': len(entry['fields']), 'mustBeTested': len(entry['fields']) - len(by('exempt')), 'covered': len(covered),
            'classes': dict(sorted(Counter(row['class'] for row in entry['fields'].values()).items())),
            'cases': {case.id: {'field': case.path, **dict(zip(MOMENTS, case.expect, strict=True)), 'checks': len(results[case.id])} for case in cases},
            'failed': failed, 'untested': by('untested'), 'exempt': by('exempt'), 'cannotExpress': entry['cannotExpress'],
            'exemptionsAccepted': sum(entry['fields'][path]['review'] == 'accepted' for path in by('exempt'))}
    unreviewed = {}
    for file in sorted(DECLARATIONS.glob('*.json')):
        tag = file.stem
        if tag.endswith('-example') or tag in versions:
            continue
        schema = json.loads(file.read_text())['inputSchema']
        unreviewed[tag] = {'datedFields': discover(schema), 'undescribed': undescribed(schema)}
    return {'about': book['about'], 'versions': versions, 'problems': problems(book),
            'unreviewed': {'versions': len(unreviewed), 'datedFields': sum(len(one['datedFields']) for one in unreviewed.values()),
                           'withUndescribedParts': sum(bool(one['undescribed']) for one in unreviewed.values()), 'fields': unreviewed}}


if __name__ == '__main__':
    result = report()
    print(json.dumps(result, indent=1, sort_keys=True))
    sys.exit(bool(result['problems'] or any(entry['failed'] for entry in result['versions'].values())))
