"""GF-M08 competing-risk mortgage default/prepayment projection with exact mass and balance identities.

Supported subset: one fixed-rate level-payment loan, monthly periods, a
caller-versioned multinomial-logit hazard on loan age (months), updated LTV
(scheduled balance / shocked property value) and rate incentive (note rate
minus shocked market rate, percentage points). Within a month a defaulting
loan pays nothing and loses `lossSeverity` of its opening balance (recovery
in the same month; no lag); a prepaying loan repays its opening balance plus
interest; survivors pay the scheduled instalment. The scheduled
instalment and monthly interest are posted half-even in minor units and the
final instalment clears the balance; period event masses sit on a 1e-40 grid.
Survival and cumulative incidences are then exact rationals, so
S + CIF_default + CIF_prepay = 1 and every expected-balance roll-forward hold
exactly, with no allocation after a terminal event. Servicing actions remain
reviewer decisions.
"""
import re
from decimal import Decimal, localcontext
from fractions import Fraction as F
from .cash import NumericalError, amount, integer, format_money, round_even
from .reference_common import fields, identity, metadata, blocked, posted
from .forecast_common import number, rows, choice, text, mean, registration, evaluation_meta, utc

VERSION = 'mortgage-hazard-1.0.0'
TERMS = ('intercept', 'age', 'ltv', 'incentive')


def exp(z):
    with localcontext() as ctx:
        ctx.prec = 40
        return F((Decimal(z.numerator) / Decimal(z.denominator)).exp())


def _coefficients(x, field):
    fields(x, ' '.join(TERMS), field)
    return {k: number(x[k], f'{field}.{k}', -50, 50) for k in TERMS}


GRID = 10 ** 40


def grid(x):
    """Half-even onto the 1e-40 probability grid (keeps denominators bounded)."""
    return F(round_even(x.numerator * GRID, x.denominator), GRID)


def schedule(balance, monthly_rate, term):
    """Level instalment posted half-even in minor units; monthly interest posted; the final instalment clears the balance."""
    if monthly_rate == 0:
        payment = posted(F(balance, term))
    else:
        payment = posted(balance * monthly_rate / (1 - (1 + monthly_rate) ** -term))
    out, interest = [balance], []
    for t in range(term):
        b = out[-1]
        i = posted(b * monthly_rate)
        principal = b if t == term - 1 else min(b, payment - i)
        if principal < 0:
            raise NumericalError('NEGATIVE_AMORTISATION', 'schedule')
        interest.append(i)
        out.append(b - principal)
    return payment, out, interest


def project_mortgage(c):
    fields(c, 'loan model scenario horizonMonths requestedAssurance', 'mortgage')
    meta = metadata(c, 'GF-M08', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    loan = c['loan']
    fields(loan, 'id servicerId vintage currency minorDigits balanceMinor noteRatePercent remainingTermMonths loanAgeMonths propertyValueMinor', 'loan')
    for k in ('id', 'servicerId'):
        identity(loan[k], 'loan.' + k)
    if not isinstance(loan['vintage'], str) or not re.fullmatch(r'[0-9]{4}', loan['vintage']):
        raise NumericalError('INVALID_PERIOD', 'loan.vintage')
    format_money('0', loan['currency'], loan['minorDigits'])
    balance = amount(loan['balanceMinor'], 'loan.balanceMinor')
    value = amount(loan['propertyValueMinor'], 'loan.propertyValueMinor')
    if balance <= 0 or value <= 0:
        raise NumericalError('NONPOSITIVE_DOMAIN', 'loan.balanceMinor/propertyValueMinor')
    note = number(loan['noteRatePercent'], 'loan.noteRatePercent', 0, 30)
    term = integer(loan['remainingTermMonths'], 1, 480, 'loan.remainingTermMonths')
    age0 = integer(loan['loanAgeMonths'], 0, 480, 'loan.loanAgeMonths')
    m = c['model']
    fields(m, 'id version default prepay', 'model')
    identity(m['id'], 'model.id'); identity(m['version'], 'model.version')
    coef = {'default': _coefficients(m['default'], 'model.default'), 'prepay': _coefficients(m['prepay'], 'model.prepay')}
    s = c['scenario']
    fields(s, 'id marketRatePercent rateShockBp hpiShockPercent hpiMonthlyChangePercent lossSeverity', 'scenario')
    identity(s['id'], 'scenario.id')
    market = number(s['marketRatePercent'], 'scenario.marketRatePercent', -5, 30) + F(integer(s['rateShockBp'], -1000, 1000, 'scenario.rateShockBp'), 100)
    shock = number(s['hpiShockPercent'], 'scenario.hpiShockPercent', -90, 200) / 100
    drift = number(s['hpiMonthlyChangePercent'], 'scenario.hpiMonthlyChangePercent', -10, 10) / 100
    severity = number(s['lossSeverity'], 'scenario.lossSeverity', 0, 1)
    horizon = integer(c['horizonMonths'], 1, 480, 'horizonMonths')
    if horizon > term:
        raise NumericalError('HORIZON_BEYOND_TERM', 'horizonMonths')
    r = note / 1200
    payment, sched, sched_interest = schedule(balance, r, term)
    survival, cif_d, cif_p = F(1), F(0), F(0)
    periods, totals = [], {k: F(0) for k in ('interest', 'scheduledPrincipal', 'prepaidPrincipal', 'defaultedBalance', 'recovery', 'loss')}
    incentive = note - market
    for t in range(1, horizon + 1):
        b0, b1 = sched[t - 1], sched[t]
        house = posted(value * (1 + shock) * (1 + drift) ** (t - 1))
        if house <= 0:
            raise NumericalError('NONPOSITIVE_DOMAIN', 'propertyValue')
        ltv = F(b0, house)
        x = {'intercept': F(1), 'age': F(age0 + t), 'ltv': ltv, 'incentive': incentive}
        ed = exp(sum(coef['default'][k] * x[k] for k in TERMS))
        ep = exp(sum(coef['prepay'][k] * x[k] for k in TERMS))
        hd, hp = ed / (1 + ed + ep), ep / (1 + ed + ep)
        d, p = grid(survival * hd), grid(survival * hp)
        s1 = survival - d - p
        flows = {'interest': (survival - d) * sched_interest[t - 1], 'scheduledPrincipal': s1 * (b0 - b1), 'prepaidPrincipal': p * b0,
                 'defaultedBalance': d * b0, 'recovery': d * b0 * (1 - severity), 'loss': d * b0 * severity}
        if survival * b0 != s1 * b1 + flows['scheduledPrincipal'] + flows['prepaidPrincipal'] + flows['defaultedBalance']:
            raise NumericalError('BALANCE_IDENTITY', f'period.{t}')
        cif_d, cif_p, survival = cif_d + d, cif_p + p, s1
        if survival + cif_d + cif_p != 1 or survival < 0:
            raise NumericalError('PROBABILITY_MASS', f'period.{t}')
        for k in totals:
            totals[k] += flows[k]
        periods.append({'month': t, 'loanAgeMonths': age0 + t, 'ltv': text(ltv), 'defaultHazard': text(hd), 'prepayHazard': text(hp),
                        'survival': text(survival), 'cumulativeDefault': text(cif_d), 'cumulativePrepay': text(cif_p),
                        'expectedSurvivingBalanceMinor': str(posted(survival * b1)),
                        'cashFlowsMinor': {k: str(posted(v)) for k, v in flows.items()},
                        'investorCashMinor': str(posted(flows['interest'] + flows['scheduledPrincipal'] + flows['prepaidPrincipal'] + flows['recovery']))})
    return {**meta, 'computationStatus': 'completed', 'loanId': loan['id'], 'servicerId': loan['servicerId'], 'vintage': loan['vintage'],
            'currency': loan['currency'], 'scenario': {'id': s['id'], 'marketRatePercent': text(market), 'rateShockBp': s['rateShockBp'],
                                                       'hpiShockPercent': s['hpiShockPercent'], 'incentivePercentagePoints': text(incentive)},
            'scheduledPaymentMinor': str(payment), 'periods': periods,
            'terminal': {'survival': text(survival), 'cumulativeDefault': text(cif_d), 'cumulativePrepay': text(cif_p),
                         'massConserved': survival + cif_d + cif_p == 1, 'survivorsMatured': horizon == term},
            'totalsMinor': {k: str(posted(v)) for k, v in totals.items()},
            'servicingActions': 'reviewer_decision_required',
            'limitations': ['hazard coefficients are caller-supplied, not estimated here', 'no recovery lag, modification or cure states',
                            'per-period minor-unit rounding is presentation only; identities are checked on exact values']}


def _month_index(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{4}-(0[1-9]|1[0-2])', value):
        raise NumericalError('INVALID_PERIOD', field)
    return int(value[:4]) * 12 + int(value[5:]) - 1


def evaluate_hazards(c):
    """Vintage/servicer/time-split evaluation: censoring, terminal events, cause-specific Brier, calibration, cash-flow error."""
    fields(c, 'registration split horizons loans cashFlows', 'evaluation')
    sp = c['split']
    fields(sp, 'testVintagesFrom testServicers testPeriodsFrom', 'split')
    vintage_from = sp['testVintagesFrom']
    if not isinstance(vintage_from, str) or not re.fullmatch(r'[0-9]{4}', vintage_from):
        raise NumericalError('INVALID_PERIOD', 'split.testVintagesFrom')
    servicers = {identity(x) for x in rows(sp['testServicers'], 'split.testServicers', 100)}
    period_from = _month_index(sp['testPeriodsFrom'], 'split.testPeriodsFrom')
    horizons = rows(c['horizons'], 'horizons', 40, 1)
    for i, h in enumerate(horizons):
        integer(h, 1, 480, f'horizons.{i}')
    if sorted(set(horizons)) != horizons:
        raise NumericalError('HORIZON_ORDER', 'horizons')
    test, ends, seen = [], [], set()
    for i, ln in enumerate(rows(c['loans'], 'loans', 100000, 1)):
        fields(ln, 'loanId servicerId vintage cohort history predicted', f'loans.{i}')
        if identity(ln['loanId'], f'loans.{i}.loanId') in seen:
            raise NumericalError('DUPLICATE_LOAN', f'loans.{i}.loanId')
        seen.add(ln['loanId'])
        identity(ln['servicerId'])
        choice(ln['cohort'], ('train', 'test'), f'loans.{i}.cohort')
        hist = rows(ln['history'], f'loans.{i}.history', 600, 1)
        idx = []
        for j, rec in enumerate(hist):
            fields(rec, 'period status', f'loans.{i}.history.{j}')
            idx.append(_month_index(rec['period'], f'loans.{i}.history.{j}.period'))
            choice(rec['status'], ('current', 'default', 'prepaid', 'censored'), f'loans.{i}.history.{j}.status')
            if j and idx[j] != idx[j - 1] + 1:
                raise NumericalError('NON_CONSECUTIVE_PERIODS', f'loans.{i}.history.{j}')
            if j < len(hist) - 1 and rec['status'] != 'current':
                raise NumericalError('EVENT_AFTER_TERMINAL', f'loans.{i}.history.{j + 1}')
        if ln['cohort'] == 'train':
            if ln['vintage'] >= vintage_from or ln['servicerId'] in servicers or idx[-1] >= period_from:
                raise NumericalError('SPLIT_LEAKAGE', f'loans.{i}')
            continue
        if not isinstance(ln['predicted'], dict) or set(ln['predicted']) != {str(h) for h in horizons}:
            raise NumericalError('PREDICTION_HORIZONS', f'loans.{i}.predicted')
        pred = {}
        for h in horizons:
            fields(ln['predicted'][str(h)], 'default prepay', f'loans.{i}.predicted.{h}')
            pd, pp = (number(ln['predicted'][str(h)][k], f'loans.{i}.predicted.{h}.{k}', 0, 1) for k in ('default', 'prepay'))
            if pd + pp > 1:
                raise NumericalError('DOUBLE_ALLOCATION', f'loans.{i}.predicted.{h}')
            pred[h] = (pd, pp)
        for a, b in zip(horizons, horizons[1:]):
            if pred[b][0] < pred[a][0] or pred[b][1] < pred[a][1]:
                raise NumericalError('CUMULATIVE_DECREASE', f'loans.{i}.predicted.{b}')
        test.append({'loan': ln['loanId'], 'pred': pred, 'months': len(hist) - 1, 'last': hist[-1]['status']})
        ends.append(utc('%04d-%02d-01T00:00:00Z' % (idx[-1] // 12, idx[-1] % 12 + 1), f'loans.{i}.history'))
    if not test:
        raise NumericalError('SPLIT_REQUIRED', 'loans.cohort')
    registration(c['registration'], ends)
    by_horizon, exact = {}, []
    for h in horizons:
        included, censored = [], 0
        for t in test:
            # first record is month 0 (observation start); event at index k happened by month k
            if t['last'] in ('default', 'prepaid') and t['months'] <= h:
                outcome = t['last']
            elif t['months'] >= h:
                outcome = 'surviving'
            else:
                censored += 1
                continue
            included.append((t['pred'][h], outcome))
        if not included:
            by_horizon[str(h)] = {'included': 0, 'censoredBeforeHorizon': censored}
            continue
        yd = [(p[0], int(o == 'default')) for p, o in included]
        yp = [(p[1], int(o == 'prepaid')) for p, o in included]
        bd, bp = mean((p - y) ** 2 for p, y in yd), mean((p - y) ** 2 for p, y in yp)
        exact.append((bd, bp))
        by_horizon[str(h)] = {'included': len(included), 'censoredBeforeHorizon': censored,
                              'brierDefault': text(bd), 'brierPrepay': text(bp),
                              'meanPredictedDefault': text(mean(p for p, _ in yd)), 'observedDefault': text(F(sum(y for _, y in yd), len(yd))),
                              'meanPredictedPrepay': text(mean(p for p, _ in yp)), 'observedPrepay': text(F(sum(y for _, y in yp), len(yp)))}
    flows, unmatched = [], 0
    for i, x in enumerate(rows(c['cashFlows'], 'cashFlows', 1000000)):
        fields(x, 'loanId period predictedMinor actualMinor scenarioMatched', f'cashFlows.{i}')
        if type(x['scenarioMatched']) is not bool:
            raise NumericalError('INPUT_FIELDS', f'cashFlows.{i}.scenarioMatched')
        if not x['scenarioMatched']:
            unmatched += 1
            continue
        flows.append(abs(amount(x['predictedMinor'], f'cashFlows.{i}.predictedMinor') - amount(x['actualMinor'], f'cashFlows.{i}.actualMinor')))
    return {**evaluation_meta('GF-M08', 'mortgage-hazard-evaluation-1.0.0'), 'registrationId': c['registration']['id'],
            'testLoans': len(test), 'byHorizon': by_horizon,
            'integratedBrier': {'default': text(mean(b for b, _ in exact)), 'prepay': text(mean(b for _, b in exact)),
                                'method': 'unweighted mean over declared horizons, complete-case; IPCW not implemented'},
            'cashFlowMaeMinor': text(mean(F(v) for v in flows)), 'cashFlowUnmatchedExcluded': unmatched}
