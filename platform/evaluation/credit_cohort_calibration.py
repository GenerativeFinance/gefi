"""Cohort calibration readback over an admitted credit population. Refs #1561.

It scores supplied horizon default probabilities on the holdout rows `credit_vintage_admission` admits, one origination
month at a time, against a constant baseline: the admitted training default rate. Too few borrowers, withheld rows or
several loans per borrower make a cohort inconclusive. Nothing here fits a model or decides credit.
"""
from collections import defaultdict
from fractions import Fraction
from statistics import NormalDist

from credit_vintage_admission import audit_credit_vintages
from gefi_quant.cash import NumericalError, integer
from gefi_quant.forecast_common import number, rows, sqrt_text, text
from gefi_quant.reference_common import fields, identity, ratio

VERSION = 'credit-cohort-calibration-1.0.0'
MEASURE = 'probability_of_default_within_horizon'
Z = Fraction('1.959963984540054')  # two-sided 95%
LEVEL = Fraction(1, 20)  # nominal chance that a calibrated cohort falls outside that interval


def corrected_z(tested):
    """Two-sided critical value at LEVEL / tested (Bonferroni), to 12 places; one cohort needs no correction."""
    return Z if tested == 1 else Fraction(f'{NormalDist().inv_cdf(1 - float(LEVEL) / (2 * tested)):.12f}')


def wilson_contains(defaults, count, probability, z=Z):
    """Whether `probability` lies in the closed Wilson interval for `z`, decided without a square root."""
    return count * (Fraction(defaults, count) - probability) ** 2 <= z ** 2 * probability * (1 - probability)


def _wilson(defaults, count):
    rate, spread = Fraction(defaults, count), Z ** 2 / count
    centre, scale = rate + spread / 2, 1 + spread
    # half-width = Z * sqrt(rate(1-rate)/n + Z^2/4n^2), rounded to 12 places for display only.
    half = Fraction(sqrt_text(Z ** 2 * (rate * (1 - rate) / count + spread / (4 * count)), 18))
    return {'lower': text((centre - half) / scale), 'upper': text((centre + half) / scale)}


def cohort_calibration(config):
    """Per-cohort evidence and a verdict of `inconclusive`, `calibration_rejected` or `not_rejected`."""
    fields(config, 'population predictions acceptance', 'cohortCalibration')
    acceptance = config['acceptance']
    fields(acceptance, 'minimumBorrowerGroups minimumOutcomeCompletenessPpm registeredBeforeScoring', 'acceptance')
    minimum = integer(acceptance['minimumBorrowerGroups'], 1, 20000, 'acceptance.minimumBorrowerGroups')
    completeness = Fraction(integer(acceptance['minimumOutcomeCompletenessPpm'], 0, 1_000_000, 'acceptance.minimumOutcomeCompletenessPpm'), 1_000_000)
    if acceptance['registeredBeforeScoring'] is not True:
        raise NumericalError('ACCEPTANCE_NOT_REGISTERED', 'acceptance.registeredBeforeScoring')
    population = audit_credit_vintages(config['population'])

    predicted = {}
    for i, row in enumerate(rows(config['predictions'], 'predictions', 20000)):
        path = f'predictions.{i}'
        fields(row, 'facilityId measure horizonMonths probability', path)
        key = identity(row['facilityId'], f'{path}.facilityId')
        # A bare probability could be a marginal, conditional, annualised or net rate. Only this one is comparable.
        if row['measure'] != MEASURE or row['horizonMonths'] != population['horizonMonths']:
            raise NumericalError('AMBIGUOUS_PROBABILITY', path)
        if key in predicted:
            raise NumericalError('DUPLICATE_PREDICTION', path)
        predicted[key] = number(row['probability'], f'{path}.probability', 0, 1)

    observed = [r for r in population['records'] if r['status'] == 'observed']
    training = [r['label'] for r in observed if r['split'] == 'training']
    baseline = Fraction(sum(training), len(training)) if training else None
    missing = sorted(r['facilityId'] for r in observed if r['split'] == 'holdout' and r['facilityId'] not in predicted)
    if missing:
        raise NumericalError('PREDICTION_MISSING', missing[0])
    unknown = sorted(set(predicted) - {r['facilityId'] for r in population['records']})
    if unknown:
        raise NumericalError('PREDICTION_UNKNOWN_FACILITY', unknown[0])

    by_vintage = defaultdict(list)
    for record in population['records']:
        if record['split'] == 'holdout':
            by_vintage[record['vintage']].append(record)
    cohorts = [_cohort(vintage, records, predicted, baseline, minimum, completeness) for vintage, records in sorted(by_vintage.items())]
    # The number tested is fixed by sample size and completeness, never by a rejection, so it can set the correction.
    tested = [c for c in cohorts if not c['inconclusiveReasons']]
    z = corrected_z(len(tested)) if tested else None
    for c in tested:
        defaults, count, mean = c['defaults'], c['labels'], c['meanPredicted']
        mean = Fraction(int(mean['numerator']), int(mean['denominator']))
        c['rejectedAtPlainLevel'] = not wilson_contains(defaults, count, mean)
        c['verdict'] = 'not_rejected' if wilson_contains(defaults, count, mean, z) else 'calibration_rejected'
    verdicts = {c['verdict'] for c in cohorts}
    return {'version': VERSION, 'scope': 'research_calibration_readback', 'measure': MEASURE, 'horizonMonths': population['horizonMonths'],
            'populationVersion': population['version'], 'trainingCutoff': population['trainingCutoff'], 'dataAsOf': population['dataAsOf'],
            'baseline': {'kind': 'admitted_training_default_rate', 'labels': len(training), 'rate': ratio(baseline) if training else None},
            'acceptance': dict(acceptance), 'cohorts': cohorts,
            # The corrected level decides the verdicts. The plain counts show what 5% per cohort would have flagged.
            'multipleCohorts': {'cohortsTested': len(tested), 'method': 'bonferroni',
                                'plain': {'levelPerCohort': ratio(LEVEL), 'cohortsRejected': sum(c['rejectedAtPlainLevel'] for c in tested),
                                          'expectedFalseRejections': ratio(len(tested) * LEVEL)},
                                'corrected': {'levelPerCohort': ratio(LEVEL / len(tested)) if tested else None,
                                              'criticalValue': text(z) if tested else None,
                                              'cohortsRejected': sum(c['verdict'] == 'calibration_rejected' for c in tested),
                                              'expectedFalseRejectionsAtMost': ratio(LEVEL) if tested else ratio(Fraction(0))}},
            # One rejected cohort is a finding. Otherwise a single inconclusive cohort keeps the whole result open.
            'status': 'calibration_rejected' if 'calibration_rejected' in verdicts
            else 'not_rejected' if verdicts == {'not_rejected'} else 'inconclusive',
            'use': 'research only; no lending decision, approval or regulatory filing'}


def _cohort(vintage, records, predicted, baseline, minimum, completeness):
    withheld = defaultdict(int)
    for record in records:
        if record['status'] != 'observed':
            withheld[record['status']] += 1
    labelled = [r for r in records if r['status'] == 'observed']
    count, defaults = len(labelled), sum(r['label'] for r in labelled)
    groups = len({r['borrowerGroupId'] for r in labelled})
    # Whatever the reason, a withheld row can bias the rows that remain, so each one counts against completeness.
    known = Fraction(count, len(records))
    result = {'vintage': vintage, 'sourceRows': len(records), 'labels': count, 'defaults': defaults, 'borrowerGroups': groups,
              'withheld': dict(sorted((k, v) for k, v in withheld.items() if v)), 'outcomeCompleteness': ratio(known)}
    reasons = []
    if groups < minimum:
        reasons.append('too_few_borrower_groups')
    if known < completeness:
        reasons.append('outcomes_incomplete')
    if count > groups:
        reasons.append('several_loans_per_borrower')  # the interval assumes independent labels
    if baseline is None:
        reasons.append('no_training_baseline')
    if count:
        scores = [(predicted[r['facilityId']], r['label']) for r in labelled]
        mean = sum((p for p, _ in scores), Fraction(0)) / count
        brier = sum(((p - y) ** 2 for p, y in scores), Fraction(0)) / count
        reference = sum(((baseline - y) ** 2 for _, y in scores), Fraction(0)) / count if baseline is not None else None
        result.update(observedRate=ratio(Fraction(defaults, count)), wilson95=_wilson(defaults, count), meanPredicted=ratio(mean),
                      brier=ratio(brier), baselineBrier=ratio(reference) if reference is not None else None,
                      brierImprovement=ratio(reference - brier) if reference is not None else None)
    # A cohort without a reason here is tested once the number of tested cohorts is known.
    return {**result, 'rejectedAtPlainLevel': None, 'verdict': 'inconclusive', 'inconclusiveReasons': reasons}
