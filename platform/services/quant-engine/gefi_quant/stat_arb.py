"""GF-M57 cross-sectional residual reversal with nested walk-forward selection.

Bounded numerical slice. Market loadings and residual scales are fitted on each
fold's training range only. The entry threshold is selected inside the training
range (inner-train / inner-validation), never on the test range. Weights are
dollar-neutral and gross-normalised. Delisted names exit at the supplied
delisting return; shorts pay declared borrow; turnover pays declared cost.
Per-name lag-1 residual autocorrelation tests feed Bonferroni and
Benjamini-Hochberg universes so results can be compared across controls.
"""
import math
from .reference_common import fields, identity, decimal, metadata, blocked, integer, NumericalError
from .strategy_common import bounded, index_range, ols, mean_se, cumulative, max_drawdown

VERSION = 'stat-arb-1.0.0'
CONTROLS = ('none', 'bonferroni', 'benjamini_hochberg')


def _prices(raw, field, n):
    if not isinstance(raw, list) or len(raw) != n:
        raise NumericalError('SERIES_DIMENSION', field)
    out, ended = [], False
    for v in raw:
        if v is None:
            ended = True
            out.append(None)
            continue
        if ended:
            raise NumericalError('RELISTING_NOT_SUPPORTED', field)
        p = float(decimal(v, field))
        if p <= 0:
            raise NumericalError('NONPOSITIVE_PRICE', field)
        out.append(p)
    return out


def returns(prices):
    """r[t] = p[t]/p[t-1]-1 for t>=1; None where either price is missing."""
    return [None] + [None if a is None or b is None else b / a - 1 for a, b in zip(prices, prices[1:])]


def normal_cdf(z):
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def benjamini_hochberg(pvalues, alpha):
    order = sorted(range(len(pvalues)), key=lambda i: pvalues[i])
    m, cutoff = len(pvalues), -1
    for rank, i in enumerate(order, 1):
        if pvalues[i] <= alpha * rank / m:
            cutoff = rank
    return {order[k] for k in range(cutoff)} if cutoff > 0 else set()


def fit_names(names, rets, market, start, end):
    """OLS loadings, residual std and lag-1 residual autocorrelation test on [start, end)."""
    fits = {}
    for name in names:
        bars = [t for t in range(max(start, 1), end) if rets[name][t] is not None and market[t] is not None]
        if len(bars) < 10:
            continue
        fit = ols([market[t] for t in bars], [rets[name][t] for t in bars])
        if fit is None:
            continue
        resid = [rets[name][t] - fit['intercept'] - fit['slope'] * market[t] for t in bars]
        sd = math.sqrt(sum(e * e for e in resid) / (len(resid) - 2))
        if sd <= 1e-12:
            continue
        rho = sum(a * b for a, b in zip(resid, resid[1:])) / sum(e * e for e in resid)
        z = rho * math.sqrt(len(resid))
        fits[name] = {'alpha': fit['intercept'], 'beta': fit['slope'], 'residualStd': sd, 'lag1Autocorrelation': rho,
                      'pValueMeanReversion': normal_cdf(z), 'observations': len(resid)}
    return fits


def weights_at(t, fits, rets, market, window, threshold):
    """Dollar-neutral, gross-1 weights from standardised trailing residual sums (bars t-window+1..t)."""
    scores = {}
    for name, f in fits.items():
        rs = [rets[name][u] for u in range(t - window + 1, t + 1)]
        ms = [market[u] for u in range(t - window + 1, t + 1)]
        if any(v is None for v in rs + ms):
            continue
        z = sum(r - f['alpha'] - f['beta'] * m for r, m in zip(rs, ms)) / (f['residualStd'] * math.sqrt(window))
        if abs(z) >= threshold:
            scores[name] = -z
    if len(scores) < 2:
        return {}
    mean = sum(scores.values()) / len(scores)
    raw = {k: v - mean for k, v in scores.items()}
    gross = sum(abs(v) for v in raw.values())
    if gross <= 1e-15:
        return {}
    return {k: v / gross for k, v in raw.items()}


def simulate(fits, rets, market, delist, start, end, window, threshold, cost, borrow):
    w_prev, rows, removed = {}, [], set()
    for t in range(start, end - 1):
        live = {k: v for k, v in fits.items() if k not in removed and rets[k][t] is not None}
        w = weights_at(t, live, rets, market, window, threshold)
        turnover = sum(abs(w.get(k, 0) - w_prev.get(k, 0)) for k in sorted(set(w) | set(w_prev)))
        pnl, delisted = 0.0, []
        for k, wk in w.items():
            r = rets[k][t + 1]
            if r is None:
                r = delist[k]
                delisted.append(k)
                if r is None:
                    raise NumericalError('DELISTING_RETURN_REQUIRED', 'assets.delistingReturn')
            pnl += wk * r
        short = sum(-v for v in w.values() if v < 0)
        net = pnl - cost * turnover - borrow * short
        removed |= set(delisted)
        if abs(sum(w.values())) > 1e-12 or w and abs(sum(abs(v) for v in w.values()) - 1) > 1e-12:
            raise AssertionError('weight identity')
        rows.append({'bar': t, 'names': len(w), 'grossReturn': pnl, 'turnover': turnover, 'borrowCost': borrow * short,
                     'netReturn': net, 'betaExposure': sum(v * fits[k]['beta'] for k, v in w.items()), 'delisted': delisted})
        # Delisted names are closed at their delisting return; no position is carried.
        w_prev = {k: v for k, v in w.items() if k not in delisted}
    return rows


def stat_arb(c):
    fields(c, 'market assets folds signalBars thresholdCandidates innerValidationBars costPerTurnover borrowPerBar multipleTesting requestedAssurance', 'statArb')
    meta = metadata(c, 'GF-M57', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    if not isinstance(c['market'], list) or not 30 <= len(c['market']) <= 10000:
        raise NumericalError('SERIES_LENGTH', 'market')
    n = len(c['market'])
    market = returns(_prices(c['market'], 'market', n))
    if None in market[1:]:
        raise NumericalError('MARKET_GAP', 'market')
    if not isinstance(c['assets'], list) or not 3 <= len(c['assets']) <= 200:
        raise NumericalError('ASSET_COUNT', 'assets')
    rets, delist = {}, {}
    for a in c['assets']:
        fields(a, 'id prices delistingReturn', 'assets')
        aid = identity(a['id'], 'assets.id')
        if aid in rets:
            raise NumericalError('DUPLICATE_ID', 'assets.id')
        prices = _prices(a['prices'], 'assets.prices', n)
        if prices[0] is None:
            raise NumericalError('LISTING_AFTER_START_NOT_SUPPORTED', 'assets.prices')
        if None in prices and a['delistingReturn'] is None:
            raise NumericalError('DELISTING_RETURN_REQUIRED', 'assets.delistingReturn')
        rets[aid] = returns(prices)
        delist[aid] = None if a['delistingReturn'] is None else bounded(a['delistingReturn'], 'assets.delistingReturn', -1, 10)
    names = list(rets)
    window = integer(c['signalBars'], 1, 60, 'signalBars')
    if not isinstance(c['thresholdCandidates'], list) or not 1 <= len(c['thresholdCandidates']) <= 10:
        raise NumericalError('CANDIDATE_COUNT', 'thresholdCandidates')
    candidates = [bounded(v, 'thresholdCandidates', 0, 10) for v in c['thresholdCandidates']]
    inner = integer(c['innerValidationBars'], 5, 5000, 'innerValidationBars')
    cost = bounded(c['costPerTurnover'], 'costPerTurnover', 0, 0.1)
    borrow = bounded(c['borrowPerBar'], 'borrowPerBar', 0, 0.01)
    fields(c['multipleTesting'], 'alpha control', 'multipleTesting')
    alpha = bounded(c['multipleTesting']['alpha'], 'multipleTesting.alpha', 0, 0.5, open_lower=True)
    control = c['multipleTesting']['control']
    if control not in CONTROLS:
        raise NumericalError('MULTIPLE_TESTING_CONTROL', 'multipleTesting.control')
    if not isinstance(c['folds'], list) or not 1 <= len(c['folds']) <= 20:
        raise NumericalError('FOLD_COUNT', 'folds')

    folds, last_test_end = [], 0
    for f in c['folds']:
        fields(f, 'train test', 'folds')
        tr0, tr1 = index_range(f['train'], n, 'folds.train')
        te0, te1 = index_range(f['test'], n, 'folds.test')
        if te0 < tr1:
            raise NumericalError('TRAIN_TEST_OVERLAP', 'folds')
        if te0 < last_test_end:
            raise NumericalError('TEST_RANGES_OVERLAP', 'folds')
        if tr1 - tr0 <= inner + 10 or te1 - te0 < 2 or tr0 < window:
            raise NumericalError('FOLD_TOO_SHORT', 'folds')
        last_test_end = te1
        listed = [k for k in names if all(rets[k][t] is not None for t in range(max(tr0, 1), te0 + 1))]
        # Nested selection: fit on inner-train, score candidates on inner-validation (both inside train).
        inner_fits = fit_names(listed, rets, market, tr0, tr1 - inner)
        scored = []
        for th in candidates:
            rows = simulate(inner_fits, rets, market, delist, tr1 - inner, tr1, window, th, cost, borrow)
            scored.append({'threshold': th, 'innerValidationNetReturn': sum(r['netReturn'] for r in rows)})
        chosen = max(scored, key=lambda s: (s['innerValidationNetReturn'], -s['threshold']))['threshold']
        fits = fit_names(listed, rets, market, tr0, tr1)
        ordered = sorted(fits)
        p = [fits[k]['pValueMeanReversion'] for k in ordered]
        universes = {'none': set(ordered), 'bonferroni': {k for k in ordered if fits[k]['pValueMeanReversion'] <= alpha / max(1, len(ordered))},
                     'benjamini_hochberg': {ordered[i] for i in benjamini_hochberg(p, alpha)}}
        by_control = {}
        for name, universe in universes.items():
            # Sorted iteration keeps float summation order independent of string hash randomisation.
            rows = simulate({k: fits[k] for k in sorted(universe)}, rets, market, delist, te0, te1, window, chosen, cost, borrow)
            nets = [r['netReturn'] for r in rows]
            by_control[name] = {'candidates': len(universe), 'netReturn': sum(nets), 'perBar': mean_se(nets),
                                'maxDrawdown': max_drawdown(cumulative(nets)), 'turnover': sum(r['turnover'] for r in rows)}
            if name == control:
                selected_rows = rows
        exposures = [r['betaExposure'] for r in selected_rows]
        folds.append({'train': [tr0, tr1], 'innerTrain': [tr0, tr1 - inner], 'innerValidation': [tr1 - inner, tr1],
                      'test': [te0, te1], 'listedNames': len(listed), 'fittedNames': len(fits),
                      'candidateScores': scored, 'selectedThreshold': chosen, 'fits': fits,
                      'multipleTesting': by_control, 'control': control,
                      'outOfSample': {'bars': selected_rows,
                                      'grossReturn': sum(r['grossReturn'] for r in selected_rows),
                                      'netReturn': sum(r['netReturn'] for r in selected_rows),
                                      'turnover': sum(r['turnover'] for r in selected_rows),
                                      'meanAbsBetaExposure': sum(abs(v) for v in exposures) / len(exposures) if exposures else None,
                                      'betaExposureDrift': (max(exposures) - min(exposures)) if exposures else None,
                                      'delistings': sorted({k for r in selected_rows for k in r['delisted']})}})
    nets = [r['netReturn'] for f in folds for r in f['outOfSample']['bars']]
    return {**meta, 'computationStatus': 'computed_provisional',
            'units': {'returns': 'fraction_per_bar', 'weights': 'fraction_of_gross_capital', 'borrow': 'fraction_per_bar_on_short_gross'},
            'separation': {'loadingsFittedOn': 'train_only', 'thresholdSelectedOn': 'inner_validation_inside_train',
                           'testRanges': [f['test'] for f in folds]},
            'weightIdentities': {'sumWeights': 0, 'grossWeights': 1, 'tolerance': 1e-12},
            'permittedUse': 'research_replay_only_not_execution',
            'folds': folds, 'summary': {'outOfSampleBars': len(nets), 'netReturn': sum(nets), 'perBar': mean_se(nets),
                                        'maxDrawdown': max_drawdown(cumulative(nets))},
            'limitations': ['Single market factor; no sector, style or structural-break model beyond fold refits',
                            'Lag-1 autocorrelation p-values use a normal approximation',
                            'Full GF-M57 experiment not_run; complete-workload proof unsupported']}
