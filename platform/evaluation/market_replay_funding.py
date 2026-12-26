"""Synthetic market replay controls with exact cash sizing and a locked schedule."""
from fractions import Fraction
from hashlib import sha256
import json
from math import prod

from gefi_quant.cash import NumericalError, amount, integer
from gefi_quant.forecast_common import rows
from gefi_quant.reference_common import decimal, fields, identity, nonnegative, ratio

LIMIT_MS = 2**53 - 1
VERSION = 'market-replay-funding-reference-1.1.0'


def schedule_digest(plan):
    data = json.dumps(plan, sort_keys=True, separators=(',', ':'), allow_nan=False)
    return sha256(data.encode()).hexdigest()


def _schedule(rows_input, path):
    lookup = {}
    prior_end = None
    for i, window in enumerate(rows(rows_input, path, 5000)):
        field = f'{path}.{i}'
        fields(window, 'windowId startMs endMs openingMode', field)
        key = identity(window['windowId'], f'{field}.windowId')
        start = integer(window['startMs'], 0, LIMIT_MS, f'{field}.startMs')
        end = integer(window['endMs'], 0, LIMIT_MS, f'{field}.endMs')
        if key in lookup or end <= start or (prior_end is not None and start < prior_end):
            raise NumericalError('REPLAY_SCHEDULE_DUPLICATED_OR_OVERLAPPING', field)
        if window['openingMode'] not in ('cash_only', 'carry_confirmed_positions'):
            raise NumericalError('REPLAY_OPENING_MODE', f'{field}.openingMode')
        lookup[key] = window
        prior_end = end
    return lookup


def audit_replay_windows(plan, locked_sha256, observations):
    """Score distinct funded windows and retain missing or post-exhaustion slots."""
    fields(plan, 'studyId calibration replay', 'plan')
    study = identity(plan['studyId'], 'plan.studyId')
    digest = schedule_digest(plan)
    if digest != locked_sha256:
        raise NumericalError('REPLAY_SCHEDULE_CHANGED', 'lockedScheduleSha256')
    calibration = _schedule(plan['calibration'], 'plan.calibration')
    replay = _schedule(plan['replay'], 'plan.replay')
    if not replay:
        raise NumericalError('REPLAY_WINDOW_REQUIRED', 'plan.replay')
    if calibration and (calibration.keys() & replay.keys() or
                        list(calibration.values())[-1]['endMs'] > next(iter(replay.values()))['startMs']):
        raise NumericalError('REPLAY_CALIBRATION_LEAKAGE', 'plan.calibration')

    accepted = {}
    duplicates = 0
    for i, row in enumerate(rows(observations, 'observations', 10000)):
        field = f'observations.{i}'
        fields(row, 'windowId recordingReceiptId openingPositionReceiptId openingEquityMinor closingEquityMinor', field)
        key = identity(row['windowId'], f'{field}.windowId')
        identity(row['recordingReceiptId'], f'{field}.recordingReceiptId')
        if key not in replay:
            raise NumericalError('UNPLANNED_REPLAY_OBSERVATION', field)
        window = replay[key]
        position = row['openingPositionReceiptId']
        if window['openingMode'] == 'carry_confirmed_positions':
            identity(position, f'{field}.openingPositionReceiptId')
        elif position is not None:
            raise NumericalError('CASH_ONLY_HAS_OPENING_POSITIONS', field)
        if key in accepted:
            if row != accepted[key]:
                raise NumericalError('REPLAY_OBSERVATION_CONFLICT', field)
            duplicates += 1
        accepted[key] = row

    output, factors = [], []
    exhausted, previous_close, carried_gap = None, None, False
    for key, window in replay.items():
        row = accepted.get(key)
        report = {**window, 'observed': row is not None}
        if exhausted is not None:
            report['status'] = 'excluded_after_equity_exhaustion'
        elif row is None:
            report['status'] = 'missing'
        else:
            opening = nonnegative(row['openingEquityMinor'], f'{key}.openingEquityMinor')
            closing = amount(row['closingEquityMinor'], f'{key}.closingEquityMinor')
            report.update(recordingReceiptId=row['recordingReceiptId'], openingPositionReceiptId=row['openingPositionReceiptId'])
            if min(opening, closing) <= 0:
                equity = closing if opening > 0 else 0
                exhausted = key
                report.update(status='equity_exhausted', equityMinor=str(equity),
                              shortfallMinor=str(max(-equity, 0)))
            else:
                # A carried account opens with what the last window closed with. A change in between was seen by no window.
                if window['openingMode'] == 'carry_confirmed_positions' and previous_close not in (None, opening):
                    report['carriedEquityGapMinor'] = str(opening - previous_close)
                    carried_gap = True
                factor = Fraction(closing, opening)
                factors.append(factor)
                report.update(status='scored', returnFraction=ratio(factor - 1))
        previous_close = amount(row['closingEquityMinor'], f'{key}.closingEquityMinor') if row is not None else None
        output.append(report)
    complete = len(factors) == len(replay) and not carried_gap
    return {'version': VERSION, 'studyId': study, 'lockedScheduleSha256': digest,
            'scope': 'synthetic_window_linking', 'calibrationWindows': list(calibration),
            'plannedWindows': len(replay), 'distinctPopulatedWindows': len(accepted),
            'receivedRows': len(observations), 'duplicateRows': duplicates,
            'status': 'equity_exhausted' if exhausted is not None else 'carried_equity_unexplained' if carried_gap else 'complete' if complete else 'incomplete',
            'firstExhaustedWindow': exhausted,
            'linkedWindowReturnFraction': ratio(prod(factors) - 1) if complete else None,
            'windows': output}


def funded_buy_quantity(config):
    """Size one synthetic buy at observed executable ask with no credit or partial lot."""
    fields(config, 'availableCashMinor askMinor feeBps lotShares requestedShares displayedAskShares', 'paperBuy')
    cash = nonnegative(config['availableCashMinor'], 'availableCashMinor')
    price = nonnegative(config['askMinor'], 'askMinor')
    if price == 0:
        raise NumericalError('NONPOSITIVE_ASK', 'askMinor')
    fee = decimal(config['feeBps'], 'feeBps')
    if not 0 <= fee <= 10000:
        raise NumericalError('FEE_DOMAIN', 'feeBps')
    lot = integer(config['lotShares'], 1, 10**12, 'lotShares')
    request = integer(config['requestedShares'], 1, 10**12, 'requestedShares')
    depth = integer(config['displayedAskShares'], 0, 10**12, 'displayedAskShares')
    per_share = price * (1 + fee / 10000)
    shares = min(request, depth, cash // per_share) // lot * lot
    debit = shares * per_share
    return {'requestedShares': request, 'fundedShares': shares, 'residualShares': request - shares,
            'fullRequestFundedAtAsk': shares == request, 'debitMinor': ratio(debit),
            'feeMinor': ratio(shares * price * fee / 10000), 'cashAfterMinor': ratio(cash - debit)}
