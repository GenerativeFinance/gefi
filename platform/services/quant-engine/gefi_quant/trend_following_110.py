"""GF-M51 trend research 1.1.0: 1.0.0 signals and exposures, with a cost on every trade that holds them.

1.0.0 charges cost on the change in target exposure only. This version also charges the trades that bring a drifted
position back to its target, and both sides of a contract roll. Signals, timing and inputs are those of 1.0.0.
"""
from fractions import Fraction

from . import trend_following as base
from .cash import NumericalError, day
from .directional_common import cost_rate, dec, regimes, roll_aware_bars
from .position_accounting import between, run
from .reference_common import blocked, fields, identity, metadata

VERSION = 'trend-following-1.1.0'


def _account(c, when, returns, weights):
    contract = [bar['contractId'] for bar in c['bars']]
    # On a roll bar the holding is still in the old contract, so moving to the new one trades both.
    steps = [{'date': when[t + 1], 'target': {contract[t]: weights[t]}, 'returns': {contract[t]: returns[t + 1]}, 'end': ()}
             for t in range(len(when) - 1)]
    acc = run(steps, cost_rate(c['costBpsPerUnitTurnover']), Fraction(0), size_after_cost=False)
    gross, previous, changed = Fraction(1), Fraction(0), Fraction(0)
    for t, weight in enumerate(weights[:-1]):
        gross *= 1 + weight * returns[t + 1]
        changed += abs(weight - previous)
        previous = weight
    n = len(steps)
    summary = {'grossReturn': dec(gross - 1), 'netReturn': dec(acc['netReturn']), 'maxDrawdown': dec(acc['maxDrawdown']),
               'turnover': dec(acc['turnover']), 'targetChangeTurnover': dec(changed),
               'averageAbsoluteExposure': dec(sum(map(abs, weights[:-1])) / n), 'averageNetExposure': dec(sum(weights[:-1]) / n), 'intervals': n}
    return acc['rows'], summary


def _run(c, when, returns, index, params):
    signals, weights, _ = base._run({**c, 'costBpsPerUnitTurnover': 0}, when, returns, index, params)
    return (signals, weights, *_account(c, when, returns, weights))


def trend_following(c):
    fields(c, base.FIELDS, 'trendFollowing')
    meta = metadata(c, base.MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if c['breakoutHoldPolicy'] not in ('hold_until_opposite', 'signal_bar_only'):
        raise NumericalError('BREAKOUT_HOLD_POLICY', 'breakoutHoldPolicy')
    when, returns, index, _ = roll_aware_bars(c)
    signals, weights, rows, strategy = _run(c, when, returns, index, c['parameters'])
    hold_rows, hold = _account(c, when, returns, [Fraction(1)] * len(when))
    if not isinstance(c['sensitivityGrid'], list) or len(c['sensitivityGrid']) > 40:
        raise NumericalError('GRID_LIMIT', 'sensitivityGrid')
    regime_rows = []
    for rid, start, end in regimes(c['regimes'], when):
        value, count = between(rows, start, end)
        regime_rows.append({'id': rid, 'intervals': count, 'netReturn': dec(value), 'buyAndHoldNetReturn': dec(between(hold_rows, start, end)[0])})
    return {
        **meta, 'computationStatus': 'computed', 'output': 'research_simulation_no_orders',
        'signalTiming': 'closed_bar_then_lagged_exposure', 'costRule': 'every_trade_including_drift_and_both_sides_of_a_roll',
        'executionLagBars': c['executionLagBars'],
        'bars': [{'date': when[t], 'signal': signals[t], 'exposureOverNextInterval': dec(weights[t]),
                  'researchEquity': dec(rows[t - 1]['equity']) if t else dec(1)} for t in range(len(when))],
        'strategy': strategy, 'costTotal': dec(sum(row['cost'] for row in rows)), 'baseline': {'id': 'buy_and_hold_unit', **hold},
        'regimes': regime_rows,
        'sensitivity': {'scope': 'in_sample_full_series_descriptive_only',
                        'rows': [{'parameters': p, **_run(c, when, returns, index, p)[3]} for p in c['sensitivityGrid']]},
        'walkForward': _walk_forward(c, when, returns, index),
        'limitations': ['Historical research simulation; not evidence of future returns or a trading instruction.',
                        'No orders are placed. Cost is linear in the amount traded; market impact and slippage that varies with size are not modelled.',
                        'Statistical acceptance requires preregistered data, cutoff, baseline and thresholds.'],
    }


def _walk_forward(c, when, returns, index):
    wf = c['walkForward']
    if wf is None:
        return {'status': 'not_requested'}
    fields(wf, 'selectionCriterion candidates folds', 'walkForward')
    if wf['selectionCriterion'] != 'train_net_return_then_grid_order':
        raise NumericalError('SELECTION_CRITERION', 'selectionCriterion')
    if not isinstance(wf['candidates'], list) or not 1 <= len(wf['candidates']) <= 20:
        raise NumericalError('CANDIDATE_LIMIT', 'candidates')
    if not isinstance(wf['folds'], list) or not 1 <= len(wf['folds']) <= 20:
        raise NumericalError('FOLD_LIMIT', 'folds')
    runs, folds = [_run(c, when, returns, index, p)[2] for p in wf['candidates']], []
    for fold in wf['folds']:
        fields(fold, 'id trainStart trainEnd testStart testEnd', 'fold')
        fid = identity(fold['id'], 'fold.id')
        ts, te, vs, ve = (day(fold[k], k) for k in ('trainStart', 'trainEnd', 'testStart', 'testEnd'))
        if not ts <= te < vs <= ve:
            raise NumericalError('FOLD_OVERLAP_OR_ORDER', fid)
        scores = [between(rows, fold['trainStart'], fold['trainEnd'])[0] for rows in runs]
        if None in scores:
            raise NumericalError('EMPTY_TRAIN_WINDOW', fid)
        best = max(range(len(runs)), key=lambda i: (scores[i], -i))
        test, count = between(runs[best], fold['testStart'], fold['testEnd'])
        folds.append({'id': fid, 'selected': wf['candidates'][best], 'trainNetReturn': dec(scores[best]), 'testNetReturn': dec(test),
                      'testIntervals': count, 'testOutcome': None if test is None else 'loss' if test < 0 else 'gain_or_flat'})
    return {'status': 'computed', 'foldsRetainedIncludingLosses': len(folds), 'folds': folds}
