"""GF-M34 preview-versus-commit layer over the approved cap-table-1.0.0 ledger.

The approved ledger is {ledgerId, version, config}; config is a complete
slice-1 `cap_table` configuration whose events are the approved history.
`preview_events` replays copies of that history with and without proposed
events; `commit_events` additionally requires an approval record carrying the
expected ledger version and the digest of the preview it approves.
"""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
import re

from .cap_table import cap_table
from .reference_common import NumericalError, blocked, day, fields, identity, integer, metadata, ratio

MODEL, VERSION = 'GF-M34', 'cap-table-ledger-1.0.0'
MAX_PROPOSED = 100
PREVIEW_FIELDS = 'ledger proposedEvents asOfDate requestedAssurance'
APPROVAL_FIELDS = 'approvalId approvedBy approvedAt expectedLedgerVersion previewDigest'
UNITS = {'shares': 'whole_common_shares', 'money': 'minor_units_of_ledger_currency',
         'ownership': 'exact_fraction_of_named_denominator',
         'optionExerciseCostMinor': 'unexercised_option_shares_times_strike_minor_per_share'}
DENOMINATORS = {
    'outstandingOwnership': 'outstanding_common_shares',
    'knownFullyDilutedOwnership': 'outstanding_plus_unexercised_options_plus_unallocated_pool',
    'unallocatedPoolOwnership': 'outstanding_plus_unexercised_options_plus_unallocated_pool'}


def _canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False)


def _fraction(value):
    return None if value is None else Fraction(int(value['numerator']), int(value['denominator']))


def _with(approved, events, as_of):
    """Copy of the approved config with `events` appended and a new as-of date."""
    config = deepcopy(approved)
    config['asOfDate'] = as_of
    config['events'] = config['events'] + deepcopy(events)
    return config


def _proposal(c):
    """Validate the ledger and proposal; split proposed events into new and skipped."""
    ledger = c['ledger']
    fields(ledger, 'ledgerId version config', 'ledger')
    identity(ledger['ledgerId'], 'ledger.ledgerId')
    integer(ledger['version'], 0, 10**9, 'ledger.version')
    approved = ledger['config']
    before = cap_table(approved)  # an invalid approved ledger raises its slice-1 code
    as_of = day(c['asOfDate'], 'asOfDate')
    if as_of < day(approved['asOfDate'], 'ledger.config.asOfDate'):
        raise NumericalError('DATE_ORDER', 'asOfDate')
    proposed = c['proposedEvents']
    if not isinstance(proposed, list) or not 1 <= len(proposed) <= MAX_PROPOSED:
        raise NumericalError('PROPOSAL_LIMIT', 'proposedEvents')
    known = {}
    for event in approved['events']:
        known.setdefault(event['id'], _canonical(event))
    fresh, skipped = {}, []
    for event in proposed:
        fields(event, 'id date type payload', 'proposedEvent')
        key = identity(event['id'], 'proposedEvent.id')
        day(event['date'], 'proposedEvent.date')
        encoded = _canonical(event)
        if key in known or key in fresh:
            prior = known[key] if key in known else _canonical(fresh[key])
            if prior != encoded:
                raise NumericalError('EVENT_ID_CONFLICT', key)
            status = 'already_applied' if key in known else 'duplicate_in_proposal'
            skipped.append({'id': key, 'status': status})
            continue
        fresh[key] = event
    new = sorted(fresh.values(), key=lambda e: (e['date'], e['id']))
    return approved, before, new, skipped


def _holders(result):
    """Per-holder common/option counts, ownership fractions and option exercise cost."""
    cost = {}
    for a in result['awards']:
        cost[a['holder']] = cost.get(a['holder'], 0) + int(a['shares']) * int(a['exercisePriceMinorPerShare'])
    return {r['holder']: {'outstandingShares': int(r['outstandingShares']),
                          'optionShares': int(r['optionShares']),
                          'outstandingOwnership': _fraction(r['outstandingOwnership']),
                          'knownFullyDilutedOwnership': _fraction(r['knownFullyDilutedOwnership']),
                          'optionExerciseCostMinor': cost.get(r['holder'], 0)}
            for r in result['ownership']}


def _count(before, after):
    return {'before': str(before), 'after': str(after), 'delta': str(after - before)}


def _share(before, after):
    if before is None or after is None:
        return {'before': None if before is None else ratio(before),
                'after': None if after is None else ratio(after),
                'delta': None, 'status': 'unavailable_zero_denominator'}
    return {'before': ratio(before), 'after': ratio(after), 'delta': ratio(after - before),
            'status': 'computed'}


def _deltas(before, after):
    """Holder and total deltas between two slice-1 results (absent holder = zero shares)."""
    b, a = _holders(before), _holders(after)
    zero = {'outstandingShares': 0, 'optionShares': 0, 'optionExerciseCostMinor': 0}
    denominators = {'outstandingOwnership': 'outstandingShares',
                    'knownFullyDilutedOwnership': 'knownFullyDilutedShares'}
    rows = []
    for holder in sorted(set(b) | set(a)):
        row = {'holder': holder}
        for key in zero:
            row[key] = _count(b.get(holder, zero)[key], a.get(holder, zero)[key])
        for key, total in denominators.items():
            empty_b = Fraction(0) if int(before[total]) else None
            empty_a = Fraction(0) if int(after[total]) else None
            row[key] = _share(b[holder][key] if holder in b else empty_b,
                              a[holder][key] if holder in a else empty_a)
        rows.append(row)
    totals = {key: _count(int(before[key]), int(after[key])) for key in
              ('outstandingShares', 'knownFullyDilutedShares', 'unallocatedPoolShares',
               'cashRaisedAndExerciseMinor')}
    totals['optionExerciseCostMinor'] = _count(
        sum(h['optionExerciseCostMinor'] for h in b.values()),
        sum(h['optionExerciseCostMinor'] for h in a.values()))
    pool = _share(_fraction(before['unallocatedPoolOwnership']), _fraction(after['unallocatedPoolOwnership']))
    return rows, totals, pool


def _preview(c):
    meta = metadata(c, MODEL, VERSION)
    approved, before, new, skipped = _proposal(c)
    result = {**meta, 'status': 'preview_not_committed', 'ledgerId': c['ledger']['ledgerId'],
              'baseLedgerVersion': c['ledger']['version'], 'asOfDate': c['asOfDate'],
              'eventsToApply': [{'id': e['id'], 'date': e['date'], 'type': e['type']} for e in new],
              'skippedEvents': skipped, 'rejection': None, 'denominators': DENOMINATORS,
              'units': UNITS}
    try:
        after = cap_table(_with(approved, new, c['asOfDate']))
    except NumericalError as error:
        result.update(computationStatus='rejected_slice1_validation',
                      rejection={'code': error.code, 'field': error.field},
                      holders=[], totals=None, unallocatedPoolOwnership=None, fullyDilutedStatus=None)
        after = None
    else:
        rows, totals, pool = _deltas(before, after)
        result.update(computationStatus='computed_provisional' if new else 'no_new_events',
                      holders=rows, totals=totals, unallocatedPoolOwnership=pool,
                      fullyDilutedStatus={'before': before['fullyDilutedStatus'],
                                          'after': after['fullyDilutedStatus']},
                      unresolvedInstrumentCount=after['unresolvedInstrumentCount'])
    result['previewDigest'] = sha256(_canonical(result).encode()).hexdigest()
    return result, approved, new


def preview_events(c):
    """Dilution preview of proposed events against a copy of the approved ledger."""
    fields(c, PREVIEW_FIELDS, 'previewEvents')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    return _preview(c)[0]


def _reconcile(result):
    """Holder sums minus class totals; every applied slice-1 event residual must be zero."""
    held = sum(int(r['outstandingShares']) for r in result['ownership'])
    options = sum(int(r['optionShares']) for r in result['ownership'])
    outstanding = held - int(result['outstandingShares'])
    diluted = held + options + int(result['unallocatedPoolShares']) - int(result['knownFullyDilutedShares'])
    events = [e['id'] for e in result['trace'] if e['status'] == 'applied'
              and (e['outstandingResidualShares'] != '0' or e['fullyDilutedResidualShares'] != '0')]
    ok = outstanding == 0 and diluted == 0 and result['ownershipResidualShares'] == '0' and not events
    return {'outstandingResidualShares': str(outstanding),
            'knownFullyDilutedResidualShares': str(diluted),
            'slice1OwnershipResidualShares': result['ownershipResidualShares'],
            'eventsWithNonzeroResidual': events, 'status': 'reconciled' if ok else 'unreconciled'}


def _audit(event, before, after):
    b, a = _holders(before), _holders(after)
    holders = [{'holder': h,
                'outstandingSharesBefore': str(b[h]['outstandingShares'] if h in b else 0),
                'outstandingSharesAfter': str(a[h]['outstandingShares'] if h in a else 0),
                'optionSharesBefore': str(b[h]['optionShares'] if h in b else 0),
                'optionSharesAfter': str(a[h]['optionShares'] if h in a else 0)}
               for h in sorted(set(b) | set(a))]
    return {'id': event['id'], 'date': event['date'], 'type': event['type'], 'holders': holders,
            'unallocatedPoolShares': _count(int(before['unallocatedPoolShares']), int(after['unallocatedPoolShares'])),
            'outstandingShares': _count(int(before['outstandingShares']), int(after['outstandingShares'])),
            'knownFullyDilutedShares': _count(int(before['knownFullyDilutedShares']),
                                              int(after['knownFullyDilutedShares'])),
            'slice1Trace': after['trace'][-1]}


def _price(value, field):
    fields(value, 'numerator denominator', field)
    parts = [value['numerator'], value['denominator']]
    if not all(isinstance(p, str) and re.fullmatch('[1-9][0-9]{0,18}', p) for p in parts):
        raise NumericalError('INVALID_PRICE', field)
    return Fraction(int(parts[0]), int(parts[1]))


def _minor(value, field):
    if value.denominator != 1:
        raise NumericalError('NONINTEGER_MINOR_AMOUNT', field)
    return str(value.numerator)


def map_conversion_issuances(c):
    """Map #149 neutral whole-share issuances to slice-1 post-money `round` events.

    Issuing N shares at exact price P (minor per share) is a round with
    preMoney = P x known fully diluted shares just before it and investment = N x P,
    so slice-1 prices at P and issues exactly N. Denominators replay the approved
    ledger plus `precedingEvents`, then each earlier mapped issuance (+N each).
    """
    fields(c, 'ledger precedingEvents label issuances requestedAssurance', 'mapConversionIssuances')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['label'] != 'neutral_conversion_issuance_v1_requires_gf_m34_mapping':
        raise NumericalError('UNSUPPORTED_ISSUANCE_LABEL', 'label')
    items = c['issuances']
    if not isinstance(items, list) or not 1 <= len(items) <= MAX_PROPOSED:
        raise NumericalError('PROPOSAL_LIMIT', 'issuances')
    parsed = []
    for item in items:
        fields(item, 'eventId date classId holderId wholeShares priceExact sourceInstrumentIds', 'issuance')
        key = identity(item['eventId'], 'issuance.eventId')
        day(item['date'], 'issuance.date')
        if item['classId'] != 'common':  # slice 1 supports one common class only
            raise NumericalError('UNSUPPORTED_SECURITY_RIGHTS', 'issuance.classId')
        identity(item['holderId'], 'issuance.holderId')
        shares = integer(item['wholeShares'], 1, 2**63 - 1, 'issuance.wholeShares')
        price = _price(item['priceExact'], 'issuance.priceExact')
        sources = item['sourceInstrumentIds']
        if not isinstance(sources, list):
            raise NumericalError('INVALID_ID', 'issuance.sourceInstrumentIds')
        for source in sources:
            identity(source, 'issuance.sourceInstrumentIds')
        parsed.append((item['date'], key, item, shares, price))
    parsed.sort(key=lambda row: (row[0], row[1]))
    preceding = c['precedingEvents']
    if not isinstance(preceding, list):
        raise NumericalError('PROPOSAL_LIMIT', 'precedingEvents')
    for event in preceding:
        fields(event, 'id date type payload', 'precedingEvent')
        identity(event['id'], 'precedingEvent.id')
        day(event['date'], 'precedingEvent.date')
        if (event['date'], event['id']) > (parsed[0][0], parsed[0][1]):
            raise NumericalError('ISSUANCE_ORDER', event['id'])  # preview sorts by (date, id)
    ledger = c['ledger']
    fields(ledger, 'ledgerId version config', 'ledger')
    approved = ledger['config']
    cap_table(approved)  # validates the approved ledger before reading its as-of date
    as_of = max([approved['asOfDate']] + [e['date'] for e in preceding])
    diluted = int(cap_table(_with(approved, preceding, as_of))['knownFullyDilutedShares'])
    events, mappings = [], []
    for when, key, item, shares, price in parsed:
        pre, investment = _minor(price * diluted, key), _minor(price * shares, key)
        events.append({'id': key, 'date': when, 'type': 'round', 'payload': {
            'investor': item['holderId'], 'preMoneyMinor': pre, 'investmentMinor': investment,
            'poolTopupShares': '0', 'poolTiming': 'post_money',
            'pricingBasis': 'known_fully_diluted_including_unallocated'}})
        mappings.append({'eventId': key, 'holderId': item['holderId'], 'wholeShares': str(shares),
                         'priceExactMinorPerShare': ratio(price), 'knownFullyDilutedBefore': str(diluted),
                         'preMoneyMinor': pre, 'investmentMinor': investment,
                         'sourceInstrumentIds': list(item['sourceInstrumentIds']),
                         'sourceInstrumentStatus': 'retained_not_retired_by_slice1'})
        diluted += shares
    return {**meta, 'computationStatus': 'mapped_not_previewed', 'proposedEvents': events,
            'mappings': mappings, 'units': UNITS}


def commit_events(c):
    """Append approved proposed events to a new ledger version, or refuse with a specific code."""
    fields(c, PREVIEW_FIELDS + ' approval', 'commitEvents')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    approval = c['approval']
    fields(approval, APPROVAL_FIELDS, 'approval')
    identity(approval['approvalId'], 'approval.approvalId')
    identity(approval['approvedBy'], 'approval.approvedBy')
    day(approval['approvedAt'], 'approval.approvedAt')
    expected = integer(approval['expectedLedgerVersion'], 0, 10**9, 'approval.expectedLedgerVersion')
    digest = approval['previewDigest']
    if not isinstance(digest, str) or not re.fullmatch('[0-9a-f]{64}', digest):
        raise NumericalError('INVALID_DIGEST', 'approval.previewDigest')
    ledger = c['ledger']
    preview, approved, new = _preview({k: c[k] for k in PREVIEW_FIELDS.split()})
    result = {**meta, 'approval': {k: approval[k] for k in ('approvalId', 'approvedBy', 'approvedAt')},
              'baseLedgerVersion': ledger['version'], 'skippedEvents': preview['skippedEvents'],
              'units': UNITS}
    if not new:  # nothing to write: an idempotent re-commit leaves the ledger untouched
        return {**result, 'computationStatus': 'already_applied', 'ledger': deepcopy(ledger),
                'appliedEventIds': [], 'auditTrace': [], 'reconciliation': _reconcile(cap_table(approved))}
    if expected != ledger['version']:
        raise NumericalError('LEDGER_VERSION_CONFLICT', 'approval.expectedLedgerVersion')
    if digest != preview['previewDigest']:
        raise NumericalError('PREVIEW_DIGEST_MISMATCH', 'approval.previewDigest')
    if preview['rejection']:
        raise NumericalError(preview['rejection']['code'], preview['rejection']['field'])
    runs = [cap_table(_with(approved, new[:k], c['asOfDate'])) for k in range(len(new) + 1)]
    return {**result, 'computationStatus': 'committed', 'previewDigest': digest,
            'ledger': {'ledgerId': ledger['ledgerId'], 'version': ledger['version'] + 1,
                       'config': _with(approved, new, c['asOfDate'])},
            'appliedEventIds': [e['id'] for e in new],
            'auditTrace': [_audit(e, runs[k], runs[k + 1]) for k, e in enumerate(new)],
            'reconciliation': _reconcile(runs[-1])}
