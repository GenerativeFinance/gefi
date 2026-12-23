"""Qualification gates around the existing European forward option quote solver."""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from itertools import combinations

from gefi_quant.cash import NumericalError, format_money, integer
from gefi_quant.forecast_common import rows
from gefi_quant.quote_iv import quote_iv
from gefi_quant.reference_common import decimal, fields, identity, ratio

VERSION = 'options-replay-qualification-1.0.0'
PARTITIONS = ('calibration', 'holdout')
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
NOT_USABLE = {'excluded_invalid_quote', 'inconsistent_tenor_market_context', 'duplicate_contract_quote',
              'put_call_spread_parity_failed'}


def _vertical_checks(supplied, by_id, sizes):
    groups = defaultdict(list)
    for q in supplied:
        key = q['id']
        if by_id[key]['status'] not in NOT_USABLE:
            context = (q['expiryDate'], q['optionType'], decimal(q['forward'], 'forward'),
                       decimal(q['discountFactor'], 'discountFactor'))
            groups[context].append(q)
    violations = []
    for (_, kind, _, discount), quotes in groups.items():
        by_strike = sorted(quotes, key=lambda q: decimal(q['strike'], 'strike'))
        for low, high in combinations(by_strike, 2):
            strike_gap = decimal(high['strike'], 'strike') - decimal(low['strike'], 'strike')
            upper = discount * strike_gap
            rich, cheap = (low, high) if kind == 'call' else (high, low)
            long_id, short_id = rich['id'], cheap['id']
            credit = decimal(rich['bid'], 'bid') - decimal(cheap['ask'], 'ask')
            debit = decimal(rich['ask'], 'ask') - decimal(cheap['bid'], 'bid')
            if sizes[long_id]['bid'] and sizes[short_id]['ask'] and credit > upper:
                violations.append({'reason': 'EXECUTABLE_CREDIT_ABOVE_DISCOUNTED_STRIKE_GAP',
                                   'quoteIds': [long_id, short_id], 'executableCredit': ratio(credit),
                                   'discountedStrikeGap': ratio(upper)})
            if sizes[long_id]['ask'] and sizes[short_id]['bid'] and debit < 0:
                violations.append({'reason': 'EXECUTABLE_DEBIT_BELOW_ZERO',
                                   'quoteIds': [long_id, short_id], 'executableDebit': ratio(debit)})
    return violations


def qualify_options_replay(frames):
    """Keep a complete economic quote frame intact across chronological folds."""
    prepared = []
    identities = {}
    instants = defaultdict(list)
    for i, frame in enumerate(rows(frames, 'frames', 200, 2)):
        path = f'frames.{i}'
        fields(frame, 'split timestampMs economicTermsId quoteInput displayedContracts', path)
        split = frame['split']
        if split not in PARTITIONS:
            raise NumericalError('OPTION_REPLAY_SPLIT', f'{path}.split')
        millis = integer(frame['timestampMs'], 0, 253402300799999, f'{path}.timestampMs')
        terms = identity(frame['economicTermsId'], f'{path}.economicTermsId')
        request = frame['quoteInput']
        fields(request, 'currency minorDigits underlyingId valuationDate pricingConvention volatilityUnit dayCount '
               'solver quotes requestedAssurance', f'{path}.quoteInput')
        if request['requestedAssurance'] != 'none':
            raise NumericalError('OPTION_REPLAY_SCOPE', f'{path}.quoteInput.requestedAssurance')
        if (EPOCH + timedelta(milliseconds=millis)).date().isoformat() != request['valuationDate']:
            raise NumericalError('OPTION_REPLAY_CLOCK', f'{path}.quoteInput.valuationDate')
        # For conservative split handling we require the entire same-time market
        # frame, including all strikes and call/put counterparts, to stay together.
        format_money('0', request['currency'], request['minorDigits'])
        frame_key = (identity(request['underlyingId'], 'underlyingId'), request['currency'], terms, millis)
        if frame_key in identities:
            code = 'PARITY_FRAME_CROSSES_SPLIT' if identities[frame_key] != split else 'DUPLICATE_OPTION_FRAME'
            raise NumericalError(code, path)
        identities[frame_key] = split
        instants[split].append(millis)

        quotes = rows(request['quotes'], f'{path}.quotes', 64, 1)
        ids = set()
        for q in quotes:
            if not isinstance(q, dict):
                raise NumericalError('INPUT_FIELDS', f'{path}.quotes')
            key = identity(q.get('id'), f'{path}.quotes.id')
            if key in ids:
                raise NumericalError('DUPLICATE_QUOTE_ID', f'{path}.quotes.id')
            ids.add(key)
        sizes = frame['displayedContracts']
        if not isinstance(sizes, dict) or sizes.keys() != ids:
            raise NumericalError('OPTION_REPLAY_DEPTH_SCOPE', f'{path}.displayedContracts')
        for key, size in sizes.items():
            fields(size, 'bid ask', f'{path}.displayedContracts.{key}')
            for side in ('bid', 'ask'):
                integer(size[side], 0, 10**9, f'{path}.displayedContracts.{key}.{side}')
        prepared.append((split, millis, terms, request, sizes))

    if not all(instants[split] for split in PARTITIONS) or max(instants['calibration']) >= min(instants['holdout']):
        raise NumericalError('OPTION_REPLAY_CHRONOLOGY', 'frames')
    reports = []
    for split, millis, terms, request, sizes in prepared:
        replay = quote_iv(request)
        by_id = {row['id']: row for row in replay['quotes']}
        violations = _vertical_checks(request['quotes'], by_id, sizes)
        rejected = {key for violation in violations for key in violation['quoteIds']}
        linked = defaultdict(list)
        for row in request['quotes']:
            if by_id[row['id']]['status'] != 'excluded_invalid_quote':
                linked[(row['expiryDate'], decimal(row['strike'], 'strike'))].append(row['id'])
        reports.append({
            'split': split, 'timestampMs': millis, 'economicTermsId': terms, 'underlyingId': request['underlyingId'],
            'status': 'rejected_executable_vertical' if violations else 'screened',
            'priceObservations': len(by_id),
            'successfulInversions': sum(row['acceptedForCalibration'] for row in by_id.values()),
            'eligibleInversions': sum(row['acceptedForCalibration'] and key not in rejected for key, row in by_id.items()),
            'eligibleQuoteIds': [key for key, row in by_id.items() if row['acceptedForCalibration'] and key not in rejected],
            'parityLinkedQuoteIds': sorted(sorted(keys) for keys in linked.values()),
            'quoteIvArtifactSha256': replay['artifactSha256'], 'violations': violations,
            'ivStatuses': {key: row['status'] for key, row in by_id.items()},
        })
    return {'version': VERSION, 'scope': 'synthetic_european_forward_options', 'frames': reports}
