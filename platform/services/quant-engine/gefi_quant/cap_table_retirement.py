"""GF-M34 retirement of converted, expired or cancelled unresolved instruments.

Slice 1 (cap-table-1.0.0) records SAFEs, notes and warrants only as unresolved
instrument ids and refuses every priced round while any remain; it has no event
that removes them. This layer retires a declared batch of them on a copy of the
approved slice-2 ledger {ledgerId, version, config}: retired ids leave
`unresolvedInstruments`, and the #149 whole-share issuances that settle the
converted ones are appended as slice-1 `round` events through the unchanged
slice-2 `map_conversion_issuances`. `preview_retirement` never writes;
`commit_retirement` needs an approval carrying the expected ledger version and
the preview digest, and returns ledger version + 1 with conservation residuals.
"""
from copy import deepcopy
from hashlib import sha256
import re

from .cap_table import cap_table
from .cap_table_ledger import (APPROVAL_FIELDS, DENOMINATORS, UNITS as LEDGER_UNITS, _audit, _canonical,
                               _deltas, _price, _reconcile, map_conversion_issuances)
from .reference_common import NumericalError, blocked, day, fields, identity, integer, metadata, ratio

MODEL, VERSION = 'GF-M34', 'cap-table-retirement-1.0.0'
FIELDS = 'ledger settlementId retirementDate retirements issuanceLabel issuances requestedAssurance'
ISSUANCE_FIELDS = 'eventId date classId holderId wholeShares priceExact sourceInstrumentIds'
REASONS = ('converted', 'expired_unexercised', 'cancelled_without_issuance')
LIMIT = 100
UNITS = {**LEDGER_UNITS, 'conversionNotionalMinor': 'whole_shares_times_exact_conversion_price_minor',
         'unresolvedInstruments': 'count_of_instrument_ids'}
CASH_NOTE = 'slice1_cash_counter_includes_mapped_conversion_notional_not_new_cash'


def _retired_config(approved, retired, events, as_of):
    """Copy of the approved config without the retired ids, with `events` appended."""
    config = deepcopy(approved)
    config['asOfDate'] = as_of
    config['unresolvedInstruments'] = [r for r in config['unresolvedInstruments'] if r['id'] not in retired]
    config['events'] = config['events'] + deepcopy(events)
    return config


def _parse(c):
    """Validate shape and cross-references; map issuances with the unchanged slice-2 mapper."""
    ledger = c['ledger']
    fields(ledger, 'ledgerId version config', 'ledger')
    identity(ledger['ledgerId'], 'ledger.ledgerId')
    integer(ledger['version'], 0, 10**9, 'ledger.version')
    approved = ledger['config']
    before = cap_table(approved)  # an invalid approved ledger raises its slice-1 code
    identity(c['settlementId'], 'settlementId')
    if day(c['retirementDate'], 'retirementDate') < day(approved['asOfDate'], 'ledger.config.asOfDate'):
        raise NumericalError('DATE_ORDER', 'retirementDate')
    rows = c['retirements']
    if not isinstance(rows, list) or not 1 <= len(rows) <= LIMIT:
        raise NumericalError('RETIREMENT_LIMIT', 'retirements')
    retirements = {}
    for row in rows:
        fields(row, 'instrumentId kind reason', 'retirement')
        key = identity(row['instrumentId'], 'retirement.instrumentId')
        identity(row['kind'], 'retirement.kind')
        if row['reason'] not in REASONS:
            raise NumericalError('UNSUPPORTED_RETIREMENT_REASON', 'retirement.reason')
        if key in retirements:
            raise NumericalError('DUPLICATE_INSTRUMENT', key)
        retirements[key] = row
    items = c['issuances']
    if not isinstance(items, list) or len(items) > LIMIT:
        raise NumericalError('PROPOSAL_LIMIT', 'issuances')
    if c['issuanceLabel'] != 'neutral_conversion_issuance_v1_requires_gf_m34_mapping':
        raise NumericalError('UNSUPPORTED_ISSUANCE_LABEL', 'issuanceLabel')
    referenced, seen = set(), set()
    for item in items:
        fields(item, ISSUANCE_FIELDS, 'issuance')
        if identity(item['eventId'], 'issuance.eventId') in seen:
            raise NumericalError('DUPLICATE_EVENT', 'issuance.eventId')
        seen.add(item['eventId'])
        if item['date'] != c['retirementDate']:
            raise NumericalError('ISSUANCE_DATE_MISMATCH', 'issuance.date')
        sources = item['sourceInstrumentIds']
        if not isinstance(sources, list) or not sources or any(s not in retirements or retirements[s]['reason'] != 'converted' for s in sources):
            raise NumericalError('ISSUANCE_SOURCE_NOT_RETIRED', 'issuance.sourceInstrumentIds')
        referenced.update(sources)
    for key, row in retirements.items():
        if row['reason'] == 'converted' and key not in referenced:
            raise NumericalError('CONVERSION_WITHOUT_ISSUANCE', key)
    return approved, before, retirements, items


def _already_applied(approved, before, retirements, items):
    """True if every issuance is already in history as the same slice-1 round; raise on partial overlap.

    Compared with the recorded slice-1 trace (holder, issued shares, exact price), not by re-mapping,
    because pre-money amounts depend on the denominator at the time the issuance was applied.
    """
    history = {e['id']: e for e in approved['events']}
    trace = {row['id']: row for row in before['trace'] if row['status'] == 'applied'}
    present = [item for item in items if item['eventId'] in history]
    for item in present:
        old, row = history[item['eventId']], trace[item['eventId']]
        shares = integer(item['wholeShares'], 1, 2**63 - 1, 'issuance.wholeShares')
        price = _price(item['priceExact'], 'issuance.priceExact')
        if (old['type'], old['date'], old['payload'].get('investor'), row.get('newShares'),
                row.get('priceExactMinorPerShare'), item['classId']) != (
                'round', item['date'], item['holderId'], str(shares), ratio(price), 'common'):
            raise NumericalError('EVENT_ID_CONFLICT', item['eventId'])
    unresolved = {r['id'] for r in approved['unresolvedInstruments']}
    if present and (len(present) != len(items) or unresolved & set(retirements)):
        raise NumericalError('SETTLEMENT_PARTIALLY_APPLIED', 'issuances')
    return bool(present)


def _conservation(before, after, events, mappings, retired_count):
    """Residuals of the retirement against hand-checkable conservation identities (all zero when reconciled)."""
    issued = sum(int(m['wholeShares']) for m in mappings)
    notional = sum(int(e['payload']['investmentMinor']) for e in events)
    rows, totals, _ = _deltas(before, after)
    per_holder = {}
    for m in mappings:
        per_holder[m['holderId']] = per_holder.get(m['holderId'], 0) + int(m['wholeShares'])
    holders = [{'holder': r['holder'], 'residualShares': str(int(r['outstandingShares']['delta'])
                                                            - per_holder.get(r['holder'], 0))}
               for r in rows if int(r['outstandingShares']['delta']) != per_holder.get(r['holder'], 0)]
    option_pool = sum(int(r['optionShares']['delta']) for r in rows) + int(totals['unallocatedPoolShares']['delta'])
    residuals = {
        'outstandingResidualShares': str(int(totals['outstandingShares']['delta']) - issued),
        'knownFullyDilutedResidualShares': str(int(totals['knownFullyDilutedShares']['delta']) - issued),
        'optionAndPoolResidualShares': str(option_pool),
        'unresolvedCountResidual': str(before['unresolvedInstrumentCount'] - retired_count
                                       - after['unresolvedInstrumentCount']),
        'cashCounterResidualMinor': str(int(totals['cashRaisedAndExerciseMinor']['delta']) - notional),
        'holdersWithNonzeroResidual': holders}
    ok = not holders and all(v == '0' for k, v in residuals.items() if k != 'holdersWithNonzeroResidual')
    return {'issuedShares': str(issued), 'conversionNotionalMinor': str(notional), 'cashCounterTreatment': CASH_NOTE,
            **residuals, 'status': 'reconciled' if ok else 'unreconciled'}


def _preview(c):
    meta = metadata(c, MODEL, VERSION)
    approved, before, retirements, items = _parse(c)
    ledger_kinds = {r['id']: r['kind'] for r in approved['unresolvedInstruments']}
    applied = _already_applied(approved, before, retirements, items)
    events, mappings = [], []
    if applied:  # show the recorded events; re-mapping against the current ledger is not meaningful
        events = [e for e in approved['events'] if e['id'] in {i['eventId'] for i in items}]
    elif items:
        mapped = map_conversion_issuances({'ledger': c['ledger'], 'precedingEvents': [], 'label': c['issuanceLabel'],
                                           'issuances': items, 'requestedAssurance': 'none'})
        events, mappings = mapped['proposedEvents'], mapped['mappings']
    records = []
    for key, row in retirements.items():
        status = ('already_retired' if applied else 'not_unresolved_in_ledger' if key not in ledger_kinds else
                  'kind_mismatch' if ledger_kinds[key] != row['kind'] else 'to_retire')
        records.append({'instrumentId': key, 'kind': row['kind'], 'reason': row['reason'],
                        'ledgerKind': ledger_kinds.get(key),
                        'issuanceEventIds': sorted(i['eventId'] for i in items if key in i['sourceInstrumentIds']),
                        'status': status})
    remaining = [k for k in ledger_kinds if k not in retirements]
    result = {**meta, 'status': 'preview_not_committed', 'ledgerId': c['ledger']['ledgerId'],
              'baseLedgerVersion': c['ledger']['version'], 'settlementId': c['settlementId'],
              'retirementDate': c['retirementDate'], 'retirements': records,
              'conversionEvents': events,
              'issuances': [{k: v for k, v in m.items() if k != 'sourceInstrumentStatus'} for m in mappings],
              'remainingUnresolvedInstrumentIds': remaining, 'rejection': None,
              'holders': [], 'totals': None, 'unallocatedPoolOwnership': None, 'conservation': None,
              'ledgerReconciliation': None, 'denominators': DENOMINATORS, 'units': UNITS}
    counts = {'before': before['unresolvedInstrumentCount'], 'retired': None, 'after': None}
    diluted_status = {'before': before['fullyDilutedStatus'], 'after': None}
    if applied:
        computation = 'already_applied'
    elif any(r['status'] != 'to_retire' for r in records):
        computation = 'rejected_instrument_records'
    elif events and remaining:  # slice 1 refuses any round while an unresolved instrument remains
        computation = 'unavailable_remaining_unresolved_instruments'
    else:
        try:
            after = cap_table(_retired_config(approved, retirements, events, c['retirementDate']))
        except NumericalError as error:
            computation = 'rejected_slice1_validation'
            result['rejection'] = {'code': error.code, 'field': error.field}
        else:
            computation = 'computed_provisional'
            rows, totals, pool = _deltas(before, after)
            counts.update(retired=len(retirements), after=after['unresolvedInstrumentCount'])
            diluted_status['after'] = after['fullyDilutedStatus']
            result.update(holders=rows, totals=totals, unallocatedPoolOwnership=pool,
                          conservation=_conservation(before, after, events, mappings, len(retirements)),
                          ledgerReconciliation=_reconcile(after))
    result.update(computationStatus=computation, unresolvedInstruments=counts, fullyDilutedStatus=diluted_status)
    result['previewDigest'] = sha256(_canonical(result).encode()).hexdigest()
    return result, approved, retirements, events


def preview_retirement(c):
    """Preview retiring unresolved instruments (and issuing conversion shares) on a copy of the ledger."""
    fields(c, FIELDS, 'previewRetirement')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    return _preview(c)[0]


def _refusal(preview):
    """NumericalError for a preview that cannot be committed."""
    status = preview['computationStatus']
    if status == 'rejected_instrument_records':
        row = next(r for r in preview['retirements'] if r['status'] != 'to_retire')
        code = 'INSTRUMENT_NOT_UNRESOLVED' if row['status'] == 'not_unresolved_in_ledger' else 'INSTRUMENT_KIND_MISMATCH'
        return NumericalError(code, row['instrumentId'])
    if status == 'unavailable_remaining_unresolved_instruments':
        return NumericalError('REMAINING_UNRESOLVED_INSTRUMENTS', 'retirements')
    return NumericalError(preview['rejection']['code'], preview['rejection']['field'])


def commit_retirement(c):
    """Write the approved retirement as ledger version + 1, or refuse with a specific code."""
    fields(c, FIELDS + ' approval', 'commitRetirement')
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
    preview, approved, retirements, events = _preview({k: c[k] for k in FIELDS.split()})
    result = {**meta, 'approval': {k: approval[k] for k in ('approvalId', 'approvedBy', 'approvedAt')},
              'settlementId': c['settlementId'], 'baseLedgerVersion': ledger['version'], 'units': UNITS}
    if preview['computationStatus'] == 'already_applied':  # nothing to write
        return {**result, 'computationStatus': 'already_applied', 'ledger': deepcopy(ledger),
                'retiredInstruments': [], 'auditTrace': [], 'conservation': None,
                'ledgerReconciliation': _reconcile(cap_table(approved))}
    if expected != ledger['version']:
        raise NumericalError('LEDGER_VERSION_CONFLICT', 'approval.expectedLedgerVersion')
    if digest != preview['previewDigest']:
        raise NumericalError('PREVIEW_DIGEST_MISMATCH', 'approval.previewDigest')
    if preview['computationStatus'] != 'computed_provisional':
        raise _refusal(preview)
    date = c['retirementDate']
    runs = [cap_table(_retired_config(approved, retirements, events[:k], date)) for k in range(len(events) + 1)]
    retired = [{**{k: r[k] for k in ('instrumentId', 'kind', 'reason', 'issuanceEventIds')},
                'status': 'retired', 'retiredOn': date, 'settlementId': c['settlementId'],
                'approvalId': approval['approvalId']} for r in preview['retirements']]
    return {**result, 'computationStatus': 'committed', 'previewDigest': digest,
            'ledger': {'ledgerId': ledger['ledgerId'], 'version': ledger['version'] + 1,
                       'config': _retired_config(approved, retirements, events, date)},
            'retiredInstruments': retired, 'unresolvedInstruments': preview['unresolvedInstruments'],
            'fullyDilutedStatus': preview['fullyDilutedStatus'],
            'auditTrace': [_audit(e, runs[k], runs[k + 1]) for k, e in enumerate(events)],
            'conservation': preview['conservation'], 'ledgerReconciliation': _reconcile(runs[-1])}
