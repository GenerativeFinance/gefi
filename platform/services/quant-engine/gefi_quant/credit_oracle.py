"""GF-M06 interpretable PD scorecard with separate LGD/EAD, reason codes and escalation; evaluation helpers.

Supported subset: one caller-versioned logistic scorecard (intercept plus at
most 30 numeric features with declared reference values), one decision date,
one currency. PD, LGD and EAD stay separate and each is marked estimated or
assumed; expected loss is their product posted half-even in minor units.
Outputs are review inputs: every outcome requires a reviewer decision.
"""
from decimal import Decimal, localcontext
from fractions import Fraction as F
from .cash import NumericalError, amount, day, integer, format_money
from .reference_common import fields, identity, metadata, blocked, posted
from .glm_fit import fit_multinomial
from .forecast_common import number, rows, choice, text, mean, registration, evaluation_meta, utc, add_months

VERSION = 'credit-oracle-1.0.0'


def logistic(z):
    with localcontext() as ctx:
        ctx.prec = 40
        z = Decimal(z.numerator) / Decimal(z.denominator)
        return F(1 / (1 + (-z).exp()))


def _scorecard(s):
    fields(s, 'id version intercept horizonMonths defaultDefinition features', 'scorecard')
    identity(s['id'], 'scorecard.id'); identity(s['version'], 'scorecard.version'); identity(s['defaultDefinition'], 'scorecard.defaultDefinition')
    integer(s['horizonMonths'], 1, 120, 'scorecard.horizonMonths')
    out, names = [], set()
    for i, f in enumerate(rows(s['features'], 'scorecard.features', 30, 1)):
        fields(f, 'name coefficient reference required postOutcome', f'scorecard.features.{i}')
        if identity(f['name'], f'scorecard.features.{i}.name') in names:
            raise NumericalError('DUPLICATE_FEATURE', f'scorecard.features.{i}.name')
        names.add(f['name'])
        if type(f['required']) is not bool or type(f['postOutcome']) is not bool:
            raise NumericalError('INPUT_FIELDS', f'scorecard.features.{i}')
        if f['postOutcome']:
            raise NumericalError('POST_DEFAULT_FEATURE', f'scorecard.features.{i}.name')
        out.append((f['name'], number(f['coefficient'], f'scorecard.features.{i}.coefficient', -100, 100),
                    number(f['reference'], f'scorecard.features.{i}.reference'), f['required']))
    return number(s['intercept'], 'scorecard.intercept', -100, 100), out


def _component(x, field, kind):
    fields(x, 'value status sourceId' if kind == 'ratio' else 'amountMinor status sourceId', field)
    choice(x['status'], ('estimated', 'assumed'), field + '.status')
    identity(x['sourceId'], field + '.sourceId')
    return number(x['value'], field + '.value', 0, 1) if kind == 'ratio' else F(amount(x['amountMinor'], field + '.amountMinor'))


def score_borrower(c):
    fields(c, 'scorecard applicant currency minorDigits lgd ead policy requestedAssurance', 'creditOracle')
    meta = metadata(c, 'GF-M06', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    format_money('0', c['currency'], c['minorDigits'])
    intercept, features = _scorecard(c['scorecard'])
    a = c['applicant']
    fields(a, 'id lenderId decisionDate features', 'applicant')
    identity(a['id'], 'applicant.id'); identity(a['lenderId'], 'applicant.lenderId')
    decision = day(a['decisionDate'], 'applicant.decisionDate')
    if not isinstance(a['features'], dict) or set(a['features']) - {n for n, *_ in features}:
        raise NumericalError('UNDECLARED_FEATURE', 'applicant.features')
    lgd = _component(c['lgd'], 'lgd', 'ratio')
    ead = _component(c['ead'], 'ead', 'amount')
    if ead < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'ead.amountMinor')
    p = c['policy']
    fields(p, 'approveBelowPd declineAtOrAbovePd thinFileFeature thinFileMinimum', 'policy')
    approve, decline = number(p['approveBelowPd'], 'policy.approveBelowPd', 0, 1), number(p['declineAtOrAbovePd'], 'policy.declineAtOrAbovePd', 0, 1)
    if approve > decline:
        raise NumericalError('POLICY_ORDER', 'policy')
    z, contributions, missing, provenance = intercept, [], [], {}
    for name, coef, ref, required in features:
        obs = a['features'].get(name)
        if obs is None:
            if required:
                missing.append(name)
            provenance[name] = {'status': 'missing_required' if required else 'missing_reference_imputed'}
            continue
        fields(obs, 'value observedAt sourceId', f'applicant.features.{name}')
        if day(obs['observedAt'], f'applicant.features.{name}.observedAt') > decision:
            raise NumericalError('FEATURE_AFTER_DECISION', f'applicant.features.{name}')
        value = number(obs['value'], f'applicant.features.{name}.value')
        z += coef * value
        contributions.append((coef * (value - ref), name))
        provenance[name] = {'status': 'observed', 'observedAt': obs['observedAt'], 'sourceId': identity(obs['sourceId'])}
    for name, coef, ref, required in features:
        if name not in a['features'] and not required:
            z += coef * ref
    reasons = [{'feature': n, 'logOddsContribution': text(v)} for v, n in sorted(contributions, key=lambda t: (-t[0], t[1])) if v > 0][:4]
    thin = p['thinFileFeature']
    thin_file = False
    if thin is not None:
        min_lines = number(p['thinFileMinimum'], 'policy.thinFileMinimum', 0)
        thin_obs = a['features'].get(thin)
        thin_file = thin_obs is None or number(thin_obs['value'], 'thinFile') < min_lines
    pd = None if missing else logistic(z)
    escalations = (['MISSING_REQUIRED_FEATURE'] if missing else []) + (['THIN_FILE'] if thin_file else [])
    if pd is not None and approve <= pd < decline:
        escalations.append('GREY_BAND_PD')
    if escalations:
        candidate = 'manual_escalation'
    else:
        candidate = 'approve_candidate' if pd < approve else 'decline_candidate'
    el = None if pd is None else posted(pd * lgd * ead)
    return {**meta, 'computationStatus': 'completed' if pd is not None else 'unavailable',
            'scorecard': {'id': c['scorecard']['id'], 'version': c['scorecard']['version'], 'horizonMonths': c['scorecard']['horizonMonths'],
                          'defaultDefinition': c['scorecard']['defaultDefinition']},
            'applicantId': a['id'], 'lenderId': a['lenderId'], 'decisionDate': a['decisionDate'],
            'probabilityOfDefault': text(pd), 'logOdds': None if pd is None else text(z),
            'lossGivenDefault': {'value': text(lgd), 'status': c['lgd']['status'], 'sourceId': c['lgd']['sourceId']},
            'exposureAtDefault': {'amountMinor': str(int(ead)), 'status': c['ead']['status'], 'sourceId': c['ead']['sourceId']},
            'expectedLossMinor': None if el is None else str(el), 'currency': c['currency'],
            'reasonCodes': reasons, 'missingRequired': missing, 'featureProvenance': provenance,
            'policyCandidate': candidate, 'escalations': escalations, 'recommendationStatus': 'reviewer_decision_required',
            'limitations': ['scorecard coefficients are caller-supplied, not trained here', 'no fairness or underwriting-correctness claim',
                            'federated training is a proposed deployment mode only']}


def average_precision(pairs):
    """Exact step-wise AP; tied scores form one threshold."""
    positives = sum(y for _, y in pairs)
    if positives == 0:
        return None
    ap, tp, seen, last_recall = F(0), 0, 0, F(0)
    for score in sorted({p for p, _ in pairs}, reverse=True):
        group = [y for p, y in pairs if p == score]
        tp += sum(group); seen += len(group)
        recall = F(tp, positives)
        ap += (recall - last_recall) * F(tp, seen)
        last_recall = recall
    return ap


def _label_checks(r, i, window, evaluated):
    """Shared label/leakage rules; returns the origination date, or None while the label window is open."""
    origination = day(r['originationDate'], f'rows.{i}.originationDate')
    observed = day(r['featuresObservedBy'], f'rows.{i}.featuresObservedBy')
    if type(r['defaulted']) is not bool:
        raise NumericalError('INPUT_FIELDS', f'rows.{i}.defaulted')
    end = add_months(origination, window)
    if r['defaulted']:
        when = day(r['defaultDate'], f'rows.{i}.defaultDate')
        if observed >= when:
            raise NumericalError('POST_DEFAULT_FEATURE', f'rows.{i}.featuresObservedBy')
        if not origination < when <= end:
            raise NumericalError('LABEL_WINDOW', f'rows.{i}.defaultDate')
    elif r['defaultDate'] is not None:
        raise NumericalError('LABEL_WINDOW', f'rows.{i}.defaultDate')
    if observed > origination:
        raise NumericalError('FEATURE_AFTER_DECISION', f'rows.{i}.featuresObservedBy')
    return None if end > evaluated else origination


def evaluate_scorecard(c):
    fields(c, 'registration labelWindowMonths evaluationDate calibrationEdges approvalCutoffs rows', 'evaluation')
    window = integer(c['labelWindowMonths'], 1, 120, 'labelWindowMonths')
    evaluated = day(c['evaluationDate'], 'evaluationDate')
    edges = [number(e, f'calibrationEdges.{i}', 0, 1) for i, e in enumerate(rows(c['calibrationEdges'], 'calibrationEdges', 50, 2))]
    if edges[0] != 0 or edges[-1] != 1 or any(a >= b for a, b in zip(edges, edges[1:])):
        raise NumericalError('CALIBRATION_EDGES', 'calibrationEdges')
    cutoffs = [number(x, f'approvalCutoffs.{i}', 0, 1) for i, x in enumerate(rows(c['approvalCutoffs'], 'approvalCutoffs', 50, 1))]
    data, immature, seen = [], 0, set()
    for i, r in enumerate(rows(c['rows'], 'rows', 200000, 1)):
        fields(r, 'loanId lenderId cohort originationDate pd defaulted defaultDate featuresObservedBy group', f'rows.{i}')
        if identity(r['loanId'], f'rows.{i}.loanId') in seen:
            raise NumericalError('DUPLICATE_LOAN', f'rows.{i}.loanId')
        seen.add(r['loanId'])
        identity(r['lenderId']); identity(r['group'])
        choice(r['cohort'], ('train', 'test'), f'rows.{i}.cohort')
        try:
            pd = number(r['pd'], f'rows.{i}.pd', 0, 1)
        except NumericalError as error:
            raise NumericalError('INVALID_PROBABILITY', f'rows.{i}.pd') from error
        origination = _label_checks(r, i, window, evaluated)
        if origination is None:
            immature += 1
            continue
        data.append({'lender': r['lenderId'], 'cohort': r['cohort'], 'origination': origination, 'pd': pd, 'y': int(r['defaulted']), 'group': r['group']})
    train = [d for d in data if d['cohort'] == 'train']
    test = [d for d in data if d['cohort'] == 'test']
    if not train or not test:
        raise NumericalError('SPLIT_REQUIRED', 'rows.cohort')
    if {d['lender'] for d in train} & {d['lender'] for d in test}:
        raise NumericalError('LENDER_LEAKAGE', 'rows.lenderId')
    if max(d['origination'] for d in train) >= min(d['origination'] for d in test):
        raise NumericalError('OUT_OF_TIME', 'rows.originationDate')
    registration(c['registration'], [utc(c['evaluationDate'] + 'T00:00:00Z', 'evaluationDate')])

    def summary(group):
        return {'count': len(group), 'defaults': sum(d['y'] for d in group), 'meanPd': text(mean(d['pd'] for d in group)),
                'observedRate': text(F(sum(d['y'] for d in group), len(group))),
                'brier': text(mean((d['pd'] - d['y']) ** 2 for d in group)),
                'calibrationInTheLarge': text(mean(d['pd'] for d in group) - F(sum(d['y'] for d in group), len(group)))}

    bins = []
    for k, (lo, hi) in enumerate(zip(edges, edges[1:])):
        inside = [d for d in test if lo <= d['pd'] < hi or (k == len(edges) - 2 and d['pd'] == hi)]
        bins.append({'lower': text(lo), 'upper': text(hi), 'count': len(inside),
                     'meanPd': text(mean(d['pd'] for d in inside)), 'observedRate': text(F(sum(d['y'] for d in inside), len(inside))) if inside else None})
    policy = []
    for cut in cutoffs:
        approved = [d for d in test if d['pd'] < cut]
        declined = [d for d in test if d['pd'] >= cut]
        bad = sum(d['y'] for d in test)
        policy.append({'approveBelowPd': text(cut), 'approvalRate': text(F(len(approved), len(test))),
                       'badRateApproved': text(F(sum(d['y'] for d in approved), len(approved))) if approved else None,
                       'defaultsDeclinedShare': text(F(sum(d['y'] for d in declined), bad)) if bad else None})
    return {**evaluation_meta('GF-M06', 'credit-oracle-evaluation-1.0.0'), 'registrationId': c['registration']['id'],
            'immatureExcluded': immature, 'test': summary(test),
            'prAuc': text(average_precision([(d['pd'], d['y']) for d in test])), 'prevalence': text(F(sum(d['y'] for d in test), len(test))),
            'calibration': bins, 'approvalPolicy': policy,
            'bySubgroup': {g: summary([d for d in test if d['group'] == g]) for g in sorted({d['group'] for d in test})},
            'byLender': {g: summary([d for d in test if d['lender'] == g]) for g in sorted({d['lender'] for d in test})},
            'separateTests': ['reason-code fidelity', 'manual escalation'],
            'scope': 'discrimination and calibration of supplied PDs; not fairness or approval-policy endorsement'}


def fit_scorecard(c):
    """Fit the logistic scorecard that `score_borrower` consumes, from matured, leakage-checked training loans."""
    fields(c, 'id version horizonMonths defaultDefinition features ridge maxIterations tolerance evaluationDate rows requestedAssurance', 'fitScorecard')
    meta = metadata(c, 'GF-M06', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    identity(c['id'], 'id'); identity(c['version'], 'version'); identity(c['defaultDefinition'], 'defaultDefinition')
    window = integer(c['horizonMonths'], 1, 120, 'horizonMonths')
    evaluated = day(c['evaluationDate'], 'evaluationDate')
    ridge = float(number(c['ridge'], 'ridge', 0, 1000))
    tolerance = float(number(c['tolerance'], 'tolerance', F(1, 10 ** 15), F(1, 100)))
    iterations = integer(c['maxIterations'], 1, 200, 'maxIterations')
    spec = rows(c['features'], 'features', 30, 1)
    names = []
    for i, f in enumerate(spec):
        fields(f, 'name required', f'features.{i}')
        if identity(f['name'], f'features.{i}.name') in names or type(f['required']) is not bool:
            raise NumericalError('DUPLICATE_FEATURE', f'features.{i}')
        names.append(f['name'])
    xs, ys, immature, seen, lenders = [], [], 0, set(), set()
    for i, r in enumerate(rows(c['rows'], 'rows', 200000, 2)):
        fields(r, 'loanId lenderId originationDate featuresObservedBy defaulted defaultDate features', f'rows.{i}')
        if identity(r['loanId'], f'rows.{i}.loanId') in seen:
            raise NumericalError('DUPLICATE_LOAN', f'rows.{i}.loanId')
        seen.add(r['loanId'])
        lenders.add(identity(r['lenderId'], f'rows.{i}.lenderId'))
        if _label_checks(r, i, window, evaluated) is None:
            immature += 1
            continue
        if not isinstance(r['features'], dict) or set(r['features']) != set(names):
            raise NumericalError('TRAINING_FEATURES', f'rows.{i}.features')
        xs.append([float(number(r['features'][n], f'rows.{i}.features.{n}')) for n in names])
        ys.append(int(r['defaulted']))
    fit = fit_multinomial(xs, ys, 1, ridge, iterations, tolerance)
    coef, se = fit['coefficients'][0], fit['standardErrors'][0]
    usable = fit['status'] == 'converged' and all(abs(v) <= 100 for v in coef)
    card = None if not usable else {
        'id': c['id'], 'version': c['version'], 'intercept': text(F(coef[0])), 'horizonMonths': window,
        'defaultDefinition': c['defaultDefinition'],
        'features': [{'name': n, 'coefficient': text(F(b)), 'reference': text(F(m)), 'required': f['required'], 'postOutcome': False}
                     for n, b, m, f in zip(names, coef[1:], fit['means'], spec)]}
    n = len(ys)
    return {**meta, 'computationStatus': 'completed' if usable else 'unavailable', 'fitStatus': fit['status'],
            'unavailableReason': None if usable else ('NOT_CONVERGED' if fit['status'] != 'converged' else 'COEFFICIENT_RANGE'),
            'iterations': fit['iterations'], 'trainingRows': n, 'defaults': sum(ys), 'immatureExcluded': immature, 'lenders': sorted(lenders),
            'trainingLogLoss': text(F(-fit['logLikelihood'] / n)),
            'standardErrors': None if se is None else {'intercept': text(F(se[0])), **{nm: text(F(e)) for nm, e in zip(names, se[1:])}},
            'scorecard': card,
            'limitations': ['ridge applies on the training-standardised scale', 'standard errors use the penalised information',
                            'in-sample fit only; out-of-time and lender-separated evaluation is evaluate_scorecard']}
