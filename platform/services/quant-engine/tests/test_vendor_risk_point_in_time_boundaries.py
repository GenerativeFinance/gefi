"""GF-M09 point-in-time boundaries of the released vendor-risk-1.0.0 producer.

Read-only checks: no producer behaviour is changed. Each test pins one inclusive/exclusive date edge of
`assess_vendors` or `replay_incidents` with a one-day neighbour, so a regression that moves an edge by one
day (for example `<` instead of `<=`) is detected. Synthetic fixtures only; no utility claim.
"""
import unittest
from fractions import Fraction as F

from gefi_quant.cash import NumericalError
from gefi_quant.vendor_risk import assess_vendors, replay_incidents

AS_OF = '2026-12-01'


def fr(r):
    return F(int(r['numerator']), int(r['denominator']))


def rules():
    return {'version': 'r1', 'weights': {'financial': '1', 'operational': '1', 'cyber': '1', 'concentration': '1'},
            'evidenceMaxAgeDays': {'financial': 365, 'cyber': 180}, 'incidentLookbackDays': 90,
            'incidentPoints': {'material': '0.5', 'minor': '0.1'}, 'reviewThreshold': '0.5', 'materialChangeDelta': '0.1'}


def vendor(i, cat='cloud', spend='1000'):
    return {'id': i, 'legalName': 'Vendor ' + i, 'taxId': 'TX-' + i, 'country': 'US', 'category': cat,
            'approvalStatus': 'approved', 'annualSpendMinor': spend}


def ev(i, v, comp, on, score):
    return {'id': i, 'vendorId': v, 'component': comp, 'observedOn': on, 'riskScore': score, 'source': 'src-' + comp}


def inc(i, v, occurred, reported, sev='material'):
    return {'id': i, 'vendorId': v, 'occurredOn': occurred, 'reportedOn': reported, 'severity': sev}


def assess(evidence=(), incidents=(), priors=()):
    return assess_vendors({'asOf': AS_OF, 'currency': 'USD', 'minorDigits': 2, 'ruleSet': rules(),
                           'vendors': [vendor('V1')], 'evidence': list(evidence), 'incidents': list(incidents),
                           'priorAssessments': list(priors), 'requestedAssurance': 'none'})


def v1(result):
    (row,) = result['vendors']
    return row


class AssessAsOfBoundaryTests(unittest.TestCase):
    def test_evidence_observed_on_as_of_is_current_and_one_day_later_is_withheld(self):
        on = assess([ev('E', 'V1', 'cyber', AS_OF, '0.3')])
        self.assertEqual(on['withheld']['evidenceObservedAfterAsOf'], 0)
        fresh = v1(on)['evidenceFreshness']['cyber']
        self.assertEqual((fresh['status'], fresh['ageDays']), ('current', 0))
        self.assertEqual(fr(v1(on)['components']['cyber']['score']), F(3, 10))

        later = assess([ev('E', 'V1', 'cyber', '2026-12-02', '0.3')])
        self.assertEqual(later['withheld']['evidenceObservedAfterAsOf'], 1)
        self.assertEqual(v1(later)['evidenceFreshness']['cyber']['status'], 'missing')
        self.assertIsNone(v1(later)['components']['cyber']['score'])
        self.assertIn('evidence_refresh:cyber', v1(later)['actions'])

    def test_later_observation_never_replaces_an_admitted_one_before_it_is_available(self):
        # The withheld observation would be fresher and riskier; the as-of view keeps the earlier one.
        r = assess([ev('E-old', 'V1', 'cyber', '2026-11-01', '0.2'), ev('E-new', 'V1', 'cyber', '2026-12-02', '0.9')])
        self.assertEqual(v1(r)['evidenceFreshness']['cyber']['evidenceId'], 'E-old')
        self.assertEqual(fr(v1(r)['components']['cyber']['score']), F(1, 5))
        self.assertEqual(r['withheld']['evidenceObservedAfterAsOf'], 1)

    def test_incident_reported_on_as_of_counts_and_one_day_later_is_withheld(self):
        on = assess(incidents=[inc('I', 'V1', '2026-11-20', AS_OF)])
        self.assertEqual(on['withheld']['incidentsReportedAfterAsOf'], 0)
        self.assertEqual(v1(on)['incidentCounts'], {'material': 1, 'minor': 0})
        self.assertEqual(fr(v1(on)['components']['operational']['score']), F(1, 2))

        # Occurred before asOf but not yet reported: withheld, never counted.
        later = assess(incidents=[inc('I', 'V1', '2026-11-20', '2026-12-02')])
        self.assertEqual(later['withheld']['incidentsReportedAfterAsOf'], 1)
        self.assertEqual(v1(later)['incidentCounts'], {'material': 0, 'minor': 0})
        self.assertEqual(fr(v1(later)['components']['operational']['score']), F(0))

    def test_incident_lookback_window_is_open_at_its_start(self):
        # Window is (asOf - 90 days, asOf]: 2026-09-02 is exactly 90 days before 2026-12-01.
        edge = assess(incidents=[inc('I', 'V1', '2026-09-02', '2026-09-02')])
        self.assertEqual(v1(edge)['incidentCounts'], {'material': 0, 'minor': 0})
        inside = assess(incidents=[inc('I', 'V1', '2026-09-03', '2026-09-03')])
        self.assertEqual(v1(inside)['incidentCounts'], {'material': 1, 'minor': 0})

    def test_prior_assessment_must_precede_as_of(self):
        prior = {'vendorId': 'V1', 'ruleVersion': 'r1', 'asOf': AS_OF, 'compositeScore': '0.1'}
        with self.assertRaises(NumericalError) as ctx:
            assess(priors=[prior])
        self.assertEqual(ctx.exception.code, 'PRIOR_NOT_BEFORE_ASOF')
        prior['asOf'] = '2026-11-30'
        self.assertEqual(assess(priors=[prior])['vendors'][0]['vendorId'], 'V1')


def replay(incidents, checkpoints=('2026-01-01',), horizon=30):
    # A: financial .9 and cyber .6 current, concentration 1/2 -> composite >= .5 -> model alert at every checkpoint.
    # B: never alerts under the model (financial .1, concentration 1/2 -> .3).
    return replay_incidents({'currency': 'USD', 'minorDigits': 2, 'ruleSet': rules(),
                             'vendors': [vendor('A'), vendor('B')],
                             'evidence': [ev('A-F', 'A', 'financial', '2025-12-15', '0.9'),
                                          ev('A-C', 'A', 'cyber', '2025-12-20', '0.6'),
                                          ev('B-F', 'B', 'financial', '2025-12-15', '0.1')],
                             'incidents': list(incidents), 'checkpoints': list(checkpoints), 'horizonDays': horizon,
                             'requestedAssurance': 'none'})


class ReplayCheckpointBoundaryTests(unittest.TestCase):
    def test_true_positive_horizon_is_open_at_the_checkpoint_and_closed_at_its_end(self):
        # Alert (A, 2026-01-01); horizon 30 -> (2026-01-01, 2026-01-31].
        end = replay([inc('X', 'A', '2026-01-31', '2026-01-31')])['policies']['model']
        self.assertEqual((end['truePositiveAlerts'], end['missedMaterialIncidents']), (1, 0))
        self.assertEqual(fr(end['meanLeadDays']), 30)

        past = replay([inc('X', 'A', '2026-02-01', '2026-02-01')])
        # Outside the evaluation window entirely: no material incident is scored, the alert is a false positive.
        self.assertEqual(past['evaluationWindow'], {'afterExclusive': '2026-01-01', 'throughInclusive': '2026-01-31'})
        m = past['policies']['model']
        self.assertEqual((m['materialIncidents'], m['truePositiveAlerts'], fr(m['alertPrecision'])), (0, 0, F(0)))

    def test_incident_on_a_checkpoint_is_not_predicted_by_that_checkpoint(self):
        # X occurs on the second checkpoint. The alert there is not "before" it; the first checkpoint's alert is.
        r = replay([inc('X', 'A', '2026-01-15', '2026-01-15')], checkpoints=('2026-01-01', '2026-01-15'))
        (detail,) = r['policies']['model']['incidents']
        self.assertEqual((detail['detectedBeforeOccurrence'], detail['leadDays']), (True, 14))
        only_on = replay([inc('X', 'A', '2026-01-15', '2026-01-15')], checkpoints=('2025-12-31', '2026-01-15'), horizon=10)
        (d,) = only_on['policies']['model']['incidents']
        # 2025-12-31 is 15 days before X (> horizon 10); the 2026-01-15 alert coincides with X -> reactive delay 0.
        self.assertEqual((d['detectedBeforeOccurrence'], d['leadDays'], d['reactiveDetectionDelayDays']), (False, None, 0))

    def test_baseline_uses_incidents_reported_on_the_checkpoint_only(self):
        on = replay([inc('M', 'B', '2025-12-20', '2026-01-01', 'minor')])
        self.assertEqual(on['perCheckpoint'][0]['alerts']['incident_history_baseline'], ['B'])
        self.assertEqual(on['perCheckpoint'][0]['withheld']['incidentsReportedAfterAsOf'], 0)
        late = replay([inc('M', 'B', '2025-12-20', '2026-01-02', 'minor')])
        self.assertEqual(late['perCheckpoint'][0]['alerts']['incident_history_baseline'], [])
        self.assertEqual(late['perCheckpoint'][0]['withheld']['incidentsReportedAfterAsOf'], 1)


if __name__ == '__main__':
    unittest.main()
