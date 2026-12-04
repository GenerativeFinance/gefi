"""Synthetic GF-M91 experience with hand-derived exposures and loadings (no producer output copied)."""
import copy

COVER = dict(coverageId='home-basic', limitMinor='50000000', deductibleMinor='50000')


def policy(pid, cell, start, end, units):
    return dict(policyId=pid, cellId=cell, start=start, endExclusive=end, exposureUnits=units, **COVER)


def claim(cid, pid, when, incurred):
    return dict(claimId=cid, policyId=pid, lossDate=when, reportedIncurredMinor=str(incurred))


def config():
    return copy.deepcopy(dict(
        currency='USD', minorDigits=2, experienceWindow=dict(start='2025-01-01', endExclusive='2026-01-01'),
        coverage=dict(COVER),
        ratingPolicy=dict(policyId='rating-policy-v1', reviewedBy='pricing-committee', ratingFactors=['territory'],
                          forbiddenFactors=['gender', 'ethnicity', 'religion']),
        cells=[dict(cellId='A', factors=dict(territory='urban')), dict(cellId='B', factors=dict(territory='rural'))],
        policies=[policy('P1', 'A', '2025-01-01', '2026-01-01', 2),      # 2 x 365/365
                  policy('P2', 'A', '2025-10-20', '2026-10-20', 1),      # 73 days in window
                  policy('P3', 'B', '2024-03-01', '2025-03-15', 1),      # 73 days in window
                  policy('P4', 'B', '2025-01-01', '2026-01-01', 3)],
        claims=[claim('C1', 'P1', '2025-03-01', 8000), claim('C2', 'P1', '2025-08-01', 40000), claim('C3', 'P2', '2025-11-01', 4000),
                claim('C4', 'P4', '2025-05-01', 12000), claim('C5', 'P3', '2024-12-01', 9000)],
        development=dict(factor='1.25', authorId='actuary', sourceId='ldf-study-v1', rationale='Synthetic incurred-to-ultimate development'),
        largeLoss=dict(thresholdMinor='20000'), credibility=dict(k='3'),
        expenses=dict(fixedPerExposureYearMinor='1000', variableRatio='0.15', riskMarginRatio='0.05'),
        quote=dict(cellId='A', exposureUnits=1, start='2026-01-01', endExclusive='2026-07-01'),
        requestedAssurance='none'))
