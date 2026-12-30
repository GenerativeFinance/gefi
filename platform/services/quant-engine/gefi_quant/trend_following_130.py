"""GF-M51 trend research 1.3.0: 1.2.0, and rounding no longer decides which rule a walk-forward fold selects.

Equity is kept to 30 decimal places. Two rules with equal training returns can therefore differ by a last digit, and 1.1.0
and 1.2.0 then took whichever was larger, although list order must decide between equals. Here the first rule within
TIE of the best training return is taken. A test result is a loss only when the reported return is below zero.
Everything else is that of 1.2.0, which is called unchanged.
"""
from fractions import Fraction

from .cash import NumericalError, day
from .directional_common import dec, roll_aware_bars
from .position_accounting import between
from .reference_common import blocked, fields, identity, metadata
from .trend_following import FIELDS, MODEL
from .trend_following_110 import _run
from .trend_following_120 import trend_following as trend_following_120

VERSION = 'trend-following-1.3.0'
TIE = Fraction(1, 10 ** 12)


def trend_following(c):
    fields(c, f'{FIELDS} decisionDate maxAgeDays', 'trendFollowing')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    result = trend_following_120({**c, 'walkForward': None})
    return {**result, **meta, 'walkForward': _walk_forward(c)}


def _walk_forward(c):
    wf = c['walkForward']
    if wf is None:
        return {'status': 'not_requested'}
    fields(wf, 'selectionCriterion candidates folds', 'walkForward')
    if wf['selectionCriterion'] != 'train_net_return_then_grid_order':
        raise NumericalError('SELECTION_CRITERION', 'selectionCriterion')
    for key, code in (('candidates', 'CANDIDATE_LIMIT'), ('folds', 'FOLD_LIMIT')):
        if not isinstance(wf[key], list) or not 1 <= len(wf[key]) <= 20:
            raise NumericalError(code, key)
    when, returns, index, _ = roll_aware_bars(c)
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
        best = next(i for i, score in enumerate(scores) if score >= max(scores) - TIE)
        value, count = between(runs[best], fold['testStart'], fold['testEnd'])
        test = dec(value)
        folds.append({'id': fid, 'selected': wf['candidates'][best], 'trainNetReturn': dec(scores[best]), 'testNetReturn': test,
                      'testIntervals': count, 'testOutcome': None if test is None else 'loss' if Fraction(test) < 0 else 'gain_or_flat'})
    return {'status': 'computed', 'selectionTolerance': dec(TIE), 'foldsRetainedIncludingLosses': len(folds), 'folds': folds}
