"""GF-M91 bounded technical-premium indication from frequency, severity, expenses and margin.

Model-local numerical interface. Supports one declared coverage form, rating cells keyed by
reviewed rating factors, ACT/365F earned exposure, a supplied rationale-bound development
factor, per-claim large-loss capping with a pooled excess load, and Buhlmann-style
credibility n/(n+k) against the portfolio pure premium. The output is a technical
indication with an exact component decomposition, not an approved, filed or fair rate.
"""
from datetime import date
from fractions import Fraction as F
from .reference_common import fields, identity, decimal, nonnegative, ratio, posted, metadata, blocked, day, integer, amount, NumericalError
from .cash import format_money

VERSION = 'underwriting-pricing-1.0.0'


def rationale(item, field):
    fields(item, 'factor authorId sourceId rationale', field)
    identity(item['authorId'], field + '.authorId'); identity(item['sourceId'], field + '.sourceId')
    if not isinstance(item['rationale'], str) or not 1 <= len(item['rationale'].strip()) <= 2048:
        raise NumericalError('ACTUARIAL_RATIONALE', field + '.rationale')
    return decimal(item['factor'], field + '.factor')


def overlap(start, end, window_start, window_end):
    return max(0, (min(end, window_end) - max(start, window_start)).days)


def underwriting_pricing(c):
    fields(c, 'currency minorDigits experienceWindow coverage ratingPolicy cells policies claims development largeLoss '
              'credibility expenses quote requestedAssurance', 'underwriting_pricing')
    meta = metadata(c, 'GF-M91', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    format_money('0', c['currency'], c['minorDigits'])
    fields(c['experienceWindow'], 'start endExclusive', 'experienceWindow')
    w_start, w_end = day(c['experienceWindow']['start'], 'experienceWindow.start'), day(c['experienceWindow']['endExclusive'], 'experienceWindow.endExclusive')
    if not w_start < w_end or (w_end - w_start).days > 3660:
        raise NumericalError('EXPERIENCE_WINDOW', 'experienceWindow')
    fields(c['coverage'], 'coverageId limitMinor deductibleMinor', 'coverage')
    coverage = (identity(c['coverage']['coverageId'], 'coverage.coverageId'), nonnegative(c['coverage']['limitMinor'], 'coverage.limitMinor'),
                nonnegative(c['coverage']['deductibleMinor'], 'coverage.deductibleMinor'))

    rp = c['ratingPolicy']
    fields(rp, 'policyId reviewedBy ratingFactors forbiddenFactors', 'ratingPolicy')
    identity(rp['policyId'], 'ratingPolicy.policyId'); identity(rp['reviewedBy'], 'ratingPolicy.reviewedBy')
    for key in ('ratingFactors', 'forbiddenFactors'):
        if not isinstance(rp[key], list) or len(rp[key]) > 20 or len(set(rp[key])) != len(rp[key]):
            raise NumericalError('RATING_POLICY', 'ratingPolicy.' + key)
        for name in rp[key]:
            identity(name, 'ratingPolicy.' + key)
    if not rp['ratingFactors']:
        raise NumericalError('RATING_POLICY', 'ratingPolicy.ratingFactors')
    if set(rp['ratingFactors']) & set(rp['forbiddenFactors']):
        raise NumericalError('FORBIDDEN_RATING_FACTOR', 'ratingPolicy.ratingFactors')

    if not isinstance(c['cells'], list) or not 1 <= len(c['cells']) <= 200:
        raise NumericalError('CELL_LIMIT', 'cells')
    cells, keys = {}, set()
    for cell in c['cells']:
        fields(cell, 'cellId factors', 'cells')
        cid = identity(cell['cellId'], 'cells.cellId')
        if not isinstance(cell['factors'], dict) or set(cell['factors']) != set(rp['ratingFactors']):
            raise NumericalError('FORBIDDEN_RATING_FACTOR' if isinstance(cell['factors'], dict) and set(cell['factors']) & set(rp['forbiddenFactors'])
                                 else 'CELL_FACTORS', 'cells.factors')
        for value in cell['factors'].values():
            identity(value, 'cells.factors')
        key = tuple(cell['factors'][n] for n in rp['ratingFactors'])
        if cid in cells or key in keys:
            raise NumericalError('DUPLICATE_CELL', 'cells')
        keys.add(key)
        cells[cid] = {'exposure': F(0), 'claims': 0, 'capped': F(0), 'excess': F(0), 'factors': dict(cell['factors'])}

    if not isinstance(c['policies'], list) or not 1 <= len(c['policies']) <= 20000:
        raise NumericalError('POLICY_LIMIT', 'policies')
    policies = {}
    for pol in c['policies']:
        fields(pol, 'policyId cellId start endExclusive exposureUnits coverageId limitMinor deductibleMinor', 'policies')
        pid = identity(pol['policyId'], 'policies.policyId')
        if pid in policies or pol['cellId'] not in cells:
            raise NumericalError('POLICY_CONTEXT', 'policies')
        if (pol['coverageId'], nonnegative(pol['limitMinor'], 'policies.limitMinor'), nonnegative(pol['deductibleMinor'], 'policies.deductibleMinor')) != coverage:
            raise NumericalError('UNSUPPORTED_COVERAGE', 'policies')
        start, end = day(pol['start'], 'policies.start'), day(pol['endExclusive'], 'policies.endExclusive')
        if not start < end or (end - start).days > 1830:
            raise NumericalError('POLICY_TERM', 'policies')
        units = integer(pol['exposureUnits'], 1, 1_000_000, 'policies.exposureUnits')
        earned = F(units * overlap(start, end, w_start, w_end), 365)
        cells[pol['cellId']]['exposure'] += earned
        policies[pid] = (pol['cellId'], start, end)

    ldf = rationale(c['development'], 'development')
    if ldf < 1:
        raise NumericalError('DEVELOPMENT_FACTOR', 'development.factor')
    fields(c['largeLoss'], 'thresholdMinor', 'largeLoss')
    threshold = nonnegative(c['largeLoss']['thresholdMinor'], 'largeLoss.thresholdMinor')
    if threshold == 0:
        raise NumericalError('LARGE_LOSS_THRESHOLD', 'largeLoss.thresholdMinor')
    fields(c['credibility'], 'k', 'credibility')
    k = decimal(c['credibility']['k'], 'credibility.k')
    if k <= 0:
        raise NumericalError('CREDIBILITY_K', 'credibility.k')
    e = c['expenses']
    fields(e, 'fixedPerExposureYearMinor variableRatio riskMarginRatio', 'expenses')
    fixed = nonnegative(e['fixedPerExposureYearMinor'], 'expenses.fixedPerExposureYearMinor')
    variable, margin = decimal(e['variableRatio'], 'expenses.variableRatio'), decimal(e['riskMarginRatio'], 'expenses.riskMarginRatio')
    if variable < 0 or margin < 0 or variable + margin >= 1:
        raise NumericalError('EXPENSE_LOADING', 'expenses')

    if not isinstance(c['claims'], list) or len(c['claims']) > 100000:
        raise NumericalError('CLAIM_LIMIT', 'claims')
    excluded, claim_ids, claim_rows = [], set(), []
    for cl in c['claims']:
        fields(cl, 'claimId policyId lossDate reportedIncurredMinor', 'claims')
        cid = identity(cl['claimId'], 'claims.claimId')
        if cid in claim_ids or cl['policyId'] not in policies:
            raise NumericalError('CLAIM_CONTEXT', 'claims')
        claim_ids.add(cid)
        cell_id, start, end = policies[cl['policyId']]
        loss_date = day(cl['lossDate'], 'claims.lossDate')
        incurred = nonnegative(cl['reportedIncurredMinor'], 'claims.reportedIncurredMinor')
        if not start <= loss_date < end:
            raise NumericalError('CLAIM_OUTSIDE_POLICY_TERM', 'claims.lossDate')
        if not w_start <= loss_date < w_end:
            excluded.append({'claimId': cid, 'reason': 'outside_experience_window'})
            continue
        ultimate = incurred * ldf
        capped = min(ultimate, threshold)
        cell = cells[cell_id]
        cell['claims'] += 1; cell['capped'] += capped; cell['excess'] += ultimate - capped
        claim_rows.append({'claimId': cid, 'cellId': cell_id, 'ultimateMinor': ratio(ultimate), 'cappedMinor': ratio(capped),
                           'excessMinor': ratio(ultimate - capped)})

    total_exposure = sum(x['exposure'] for x in cells.values())
    if total_exposure == 0:
        raise NumericalError('NO_EARNED_EXPOSURE', 'policies')
    total_capped, total_excess = sum(x['capped'] for x in cells.values()), sum(x['excess'] for x in cells.values())
    total_claims = sum(x['claims'] for x in cells.values())
    portfolio_pp = total_capped / total_exposure
    load = total_excess / total_capped if total_capped else None
    divisor = 1 - variable - margin

    rows, rates = [], {}
    for cid, x in cells.items():
        row = {'cellId': cid, 'factors': x['factors'], 'earnedExposureYears': ratio(x['exposure']), 'claimCount': x['claims'],
               'cappedUltimateMinor': ratio(x['capped']), 'excessUltimateMinor': ratio(x['excess'])}
        if x['exposure'] == 0:
            rows.append({**row, 'status': 'unavailable_no_earned_exposure'}); continue
        if load is None:
            rows.append({**row, 'status': 'unavailable_no_portfolio_losses'}); continue
        n = x['claims']
        z = F(n) / (n + k)
        cell_pp = x['capped'] / x['exposure']
        cred_pp = z * cell_pp + (1 - z) * portfolio_pp
        large = cred_pp * load
        rate = (cred_pp + large + fixed) / divisor
        components = {'cappedCredibilityRiskPremium': cred_pp, 'largeLossLoad': large, 'fixedExpense': F(fixed),
                      'variableExpense': rate * variable, 'riskMargin': rate * margin}
        if sum(components.values()) != rate:
            raise NumericalError('DECOMPOSITION_RESIDUAL', 'components')
        rates[cid] = rate
        rows.append({**row, 'status': 'technical_indication',
                     'frequencyPerExposureYear': ratio(F(n) / x['exposure']),
                     'frequencyPoissonVariance': ratio(F(n) / x['exposure'] ** 2),
                     'severityCappedMinor': ratio(x['capped'] / n) if n else None,
                     'cellCappedPurePremiumMinor': ratio(cell_pp), 'credibility': ratio(z),
                     'technicalRatePerExposureYearMinor': ratio(rate), 'technicalRatePerExposureYearPostedMinor': str(posted(rate)),
                     'components': {name: ratio(value) for name, value in components.items()},
                     'componentShares': {name: ratio(value / rate) for name, value in components.items()} if rate else None})

    q = c['quote']
    quote = None
    if q is not None:
        fields(q, 'cellId exposureUnits start endExclusive', 'quote')
        if q['cellId'] not in cells:
            raise NumericalError('QUOTE_CONTEXT', 'quote.cellId')
        q_start, q_end = day(q['start'], 'quote.start'), day(q['endExclusive'], 'quote.endExclusive')
        if not q_start < q_end or (q_end - q_start).days > 1830:
            raise NumericalError('POLICY_TERM', 'quote')
        units = integer(q['exposureUnits'], 1, 1_000_000, 'quote.exposureUnits')
        years = F(units * (q_end - q_start).days, 365)
        if q['cellId'] not in rates:
            quote = {'cellId': q['cellId'], 'status': 'unavailable_cell_rate', 'premiumMinor': None}
        else:
            raw = rates[q['cellId']] * years
            premium = posted(raw)
            quote = {'cellId': q['cellId'], 'status': 'technical_indication_not_approved_rate', 'exposureYears': ratio(years),
                     'rawPremiumMinor': ratio(raw), 'premiumMinor': str(premium), 'roundingAdjustmentMinor': ratio(premium - raw),
                     'display': format_money(str(premium), c['currency'], c['minorDigits'])}
    return {**meta, 'currency': c['currency'], 'minorDigits': c['minorDigits'],
            'computationStatus': 'technical_indication' if rates else 'unavailable',
            'exposureBasis': 'exposure_units_times_overlap_days_over_365_act365f_end_exclusive',
            'coverage': dict(c['coverage']), 'ratingPolicy': {'policyId': rp['policyId'], 'reviewedBy': rp['reviewedBy'],
                                                              'ratingFactors': list(rp['ratingFactors']), 'forbiddenFactorsChecked': sorted(rp['forbiddenFactors'])},
            'development': dict(c['development']), 'largeLossThresholdMinor': str(threshold),
            'portfolio': {'earnedExposureYears': ratio(total_exposure), 'claimCount': total_claims,
                          'cappedUltimateMinor': ratio(total_capped), 'excessUltimateMinor': ratio(total_excess),
                          'cappedPurePremiumMinor': ratio(portfolio_pp), 'largeLossLoadRatio': None if load is None else ratio(load)},
            'credibilityPolicy': 'buhlmann_style_n_over_n_plus_k_complement_portfolio_pure_premium', 'credibilityK': ratio(k),
            'cells': rows, 'claims': claim_rows, 'excludedClaims': excluded, 'quote': quote,
            'uncertainty': 'poisson_claim_count_variance_only_no_severity_parameter_or_process_uncertainty',
            'unsupportedRisks': ['other_coverage_forms_limits_or_deductibles', 'trend_and_on_level_adjustment_not_applied',
                                 'catastrophe_and_aggregate_exposure', 'jurisdictional_filing_and_fairness_review'],
            'rateStatus': 'technical_indication_not_approved_or_filed_rate',
            'statisticalEvaluation': 'not_run_permitted_policy_and_claims_data_required'}
