import copy
from fractions import Fraction as F
import unittest
from gefi_quant.alt_data import admit_snapshots, incremental_evaluation
from gefi_quant.cash import NumericalError


def q(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def row(i, x, y, sources, available='2025-12-01', date=None):
    """One evaluation row; dates 2026-01-0i are training, 2026-03-xx are test."""
    return {'assetId': 'A%d' % i, 'date': date or '2026-01-%02d' % (i + 1), 'baselineFeatures': {'x': str(x)},
            'sourceFeatures': {k: (None if v is None else str(v)) for k, v in sources.items()},
            'sourceAvailableAt': {k: available for k in sources}, 'target': str(y)}


def evaluation(rows, sources=('s',), lag=0):
    return {'rows': rows, 'baselineFeatures': ['x'], 'sources': list(sources), 'trainEnd': '2026-01-31',
            'testStart': '2026-03-01', 'embargoDays': 20, 'lagDays': lag, 'requestedAssurance': 'none'}


def exact_information_rows():
    # y = 1 + 2x + 3s exactly; baseline sees x only.
    train = [row(i, x, y, {'s': s}) for i, (x, s, y) in enumerate([(0, 0, 1), (1, 1, 6), (2, 0, 5), (3, 1, 10)])]
    test = [row(10 + i, x, y, {'s': s}, date='2026-03-%02d' % (i + 1)) for i, (x, s, y) in enumerate([(4, 0, 9), (5, 1, 14)])]
    return train + test


def licence(lid='L1', source='srcA', uses=('research',), start='2026-01-01', end='2026-12-31', expires='2026-12-31'):
    return {'licenceId': lid, 'sourceId': source, 'permittedUses': list(uses), 'coverageStart': start,
            'coverageEnd': end, 'expiresOn': expires}


def snapshot(sid, licence_id='L1', source='srcA', collected='2026-03-01', use='research', observations=()):
    return {'snapshotId': sid, 'sourceId': source, 'licenceId': licence_id, 'collectedAt': collected, 'use': use,
            'observations': list(observations)}


def obs(key, period, value, published):
    return {'entityKey': key, 'period': period, 'value': value, 'revisionPublishedOn': published}


def admission(licences, snapshots, outcome='2026-07-31'):
    return {'licences': licences, 'snapshots': snapshots, 'entityMap': [
        {'entityKey': 'E1', 'assetId': 'A1'}, {'entityKey': 'E2', 'assetId': 'A2'}, {'entityKey': 'E3', 'assetId': 'A3'}],
        'universe': ['A1', 'A2', 'A3'], 'decisionDate': '2026-07-15', 'outcomeDate': outcome, 'requestedAssurance': 'none'}


class AltDataAdmissionTests(unittest.TestCase):
    def test_licence_rejection_reasons_retained_and_unused(self):
        o = [obs('E1', '2026-03-31', '1', '2026-02-01')]
        c = admission([licence(), licence('L2', expires='2026-07-01'), licence('LB', source='srcB')], [
            snapshot('ok', observations=o), snapshot('none', None, observations=o), snapshot('unknown', 'L9'),
            snapshot('other', 'LB', observations=o), snapshot('use', use='commercial', observations=o),
            snapshot('cov', collected='2025-12-01', observations=[obs('E1', '2025-09-30', '1', '2025-11-01')]),
            snapshot('exp', 'L2', observations=o),
            snapshot('both', use='commercial', collected='2025-12-01')])
        r = admit_snapshots(c)
        got = {s['snapshotId']: (s['status'], s['reason'], s['detail']) for s in r['snapshots']}
        self.assertEqual(got['ok'], ('admitted', None, None))
        self.assertEqual(got['none'], ('rejected', 'unlicensed', 'no_licence_declared'))
        self.assertEqual(got['unknown'], ('rejected', 'unlicensed', 'licence_not_registered'))
        self.assertEqual(got['other'], ('rejected', 'unlicensed', 'licence_for_other_source'))
        self.assertEqual(got['use'][1], 'use_not_permitted')
        self.assertEqual(got['cov'][1], 'outside_coverage')
        self.assertEqual(got['exp'][1], 'expired_licence')  # expires 2026-07-01 < decision 2026-07-15
        both = next(s for s in r['snapshots'] if s['snapshotId'] == 'both')
        self.assertEqual(both['reasons'], ['use_not_permitted', 'outside_coverage'])
        self.assertEqual(len(r['snapshots']), 8)
        # Only the admitted snapshot feeds the panel: a single cell from 'ok'.
        self.assertEqual([(p['assetId'], p['snapshotIds']) for p in r['panel']], [('A1', ['ok'])])
        self.assertEqual(r['computationStatus'], 'computed_provisional')

    def test_vintage_selection_and_post_outcome_flag(self):
        # Revisions for E1/2026-03-31: 10 (Apr), 11 (May), 12 (18 Jul > decision), 13 (1 Aug > outcome).
        c = admission([licence()], [
            snapshot('s1', collected='2026-05-20', observations=[obs('E1', '2026-03-31', '10', '2026-04-10'),
                                                                 obs('E1', '2026-03-31', '11', '2026-05-10')]),
            snapshot('s2', collected='2026-08-05', observations=[obs('E1', '2026-03-31', '12', '2026-07-18'),
                                                                 obs('E1', '2026-03-31', '13', '2026-08-01')])])
        r = admit_snapshots(c)
        self.assertEqual(len(r['panel']), 1)
        cell = r['panel'][0]
        self.assertEqual((q(cell['value']), cell['revisionPublishedOn'], cell['status']), (F(11), '2026-05-10', 'observed'))
        self.assertEqual(r['revisionCounts'], {'afterDecisionRevisions': 1, 'postOutcomeRevisions': 1,
                                               'unmappedObservations': 0, 'supersededRevisions': 1})
        self.assertEqual(sorted(e['reason'] for e in r['excludedRevisions']), ['post_outcome_revision', 'published_after_decision'])
        r = admit_snapshots({**c, 'outcomeDate': None})
        self.assertEqual(r['revisionCounts']['afterDecisionRevisions'], 2)
        self.assertEqual(r['postOutcomeCheck'], 'not_declared')

    def test_coverage_missingness_unmapped_and_conflicts(self):
        c = admission([licence()], [
            snapshot('s1', observations=[obs('E1', '2026-03-31', '1', '2026-02-01'), obs('E1', '2026-06-30', '2', '2026-02-01'),
                                         obs('E2', '2026-03-31', None, '2026-02-01'), obs('EX', '2026-03-31', '9', '2026-02-01')]),
            snapshot('s2', observations=[obs('E2', '2026-06-30', '5', '2026-02-02')]),
            snapshot('s3', observations=[obs('E2', '2026-06-30', '6', '2026-02-02')])])
        r = admit_snapshots(c)
        src = r['sources'][0]
        # Universe 3 assets x 2 periods = 6 cells; values only at A1 x 2 (A2 null, A2/Jun conflicting) -> 4/6 missing.
        self.assertEqual(q(src['missingness']), F(2, 3))
        self.assertEqual(q(src['coverage']), F(1, 3))
        self.assertEqual(src['unmappedEntityKeys'], ['EX'])
        status = {(p['assetId'], p['period']): p['status'] for p in r['panel']}
        self.assertEqual(status[('A2', '2026-03-31')], 'reported_missing')
        self.assertEqual(status[('A2', '2026-06-30')], 'conflicting_revisions')
        c['snapshots'].pop()  # without the conflicting vendor copy A2/Jun = 5 -> 3/6 missing, 2/3 covered
        src = admit_snapshots(c)['sources'][0]
        self.assertEqual((q(src['missingness']), q(src['coverage'])), (F(1, 2), F(2, 3)))

    def test_no_admitted_snapshots_and_invalid_inputs(self):
        r = admit_snapshots(admission([], [snapshot('s', None)]))
        self.assertEqual(r['computationStatus'], 'unavailable_no_admitted_snapshots')
        self.assertEqual(r['sources'][0]['status'], 'no_admitted_snapshots')
        self.assertEqual((r['federatedPooling'], r['privacyFindings']), ('unavailable_requires_reviewed_protocol', 'not_run'))
        cases = [
            (admission([licence()], [snapshot('s', observations=[obs('E1', '2026-03-31', '1', '2026-03-02')])]), 'REVISION_AFTER_COLLECTION'),
            ({**admission([], []), 'outcomeDate': '2026-07-01'}, 'OUTCOME_BEFORE_DECISION'),
            ({**admission([], []), 'entityMap': [{'entityKey': 'E1', 'assetId': 'A1'}, {'entityKey': 'E2', 'assetId': 'A1'}]}, 'AMBIGUOUS_ENTITY_MAPPING'),
            (admission([licence(start='2026-05-01', end='2026-04-01')], []), 'COVERAGE_RANGE'),
            (admission([licence()], [snapshot('s', observations=[obs('E1', '2026-03-31', '1.5e3', '2026-02-01')])]), 'INVALID_DECIMAL'),
            ({**admission([], []), 'extra': 1}, 'INPUT_FIELDS')]
        for config, code in cases:
            with self.assertRaises(NumericalError) as e:
                admit_snapshots(config)
            self.assertEqual(e.exception.code, code)


class AltDataEvaluationTests(unittest.TestCase):
    def test_exact_line_coefficients_and_zero_mse(self):
        # y = 1 + 2x exactly on train and test; source s is noise but full rank.
        rows = [row(i, x, 1 + 2 * x, {'s': s}) for i, (x, s) in enumerate([(0, 1), (1, 0), (2, 0), (3, 1)])]
        rows += [row(10 + i, x, 1 + 2 * x, {'s': 1}, date='2026-03-%02d' % (i + 1)) for i, x in enumerate([4, 5])]
        r = incremental_evaluation(evaluation(rows))
        b = r['baseline']
        self.assertEqual({k: q(v) for k, v in b['coefficients'].items()}, {'intercept': F(1), 'x': F(2)})
        self.assertEqual((b['holdoutMse'], q(b['holdoutMseExact']), b['spearman']), (0.0, F(0), 1.0))
        self.assertEqual(q(r['sources'][0]['model']['coefficients']['s']), F(0))
        self.assertEqual(r['sources'][0]['incrementalLoss'], 0.0)
        # Reversed test targets: predictions 9, 11 vs targets 11, 9 -> errors +-2, MSE 4, rank correlation -1.
        rows[-2]['target'], rows[-1]['target'] = '11', '9'
        b = incremental_evaluation(evaluation(rows))['baseline']
        self.assertEqual((b['holdoutMse'], b['spearman']), (4.0, -1.0))

    def test_source_with_exact_information_reduces_holdout_mse_to_zero(self):
        r = incremental_evaluation(evaluation(exact_information_rows()))
        # Baseline OLS on x: xbar 1.5, ybar 5.5, Sxx 5, Sxy 13 -> slope 13/5, intercept 8/5.
        # Test predictions 12 and 14.6 vs 9 and 14 -> MSE (9 + 0.36)/2 = 4.68 = 117/25.
        self.assertEqual({k: q(v) for k, v in r['baseline']['coefficients'].items()}, {'intercept': F(8, 5), 'x': F(13, 5)})
        self.assertEqual(q(r['baseline']['holdoutMseExact']), F(117, 25))
        s = r['sources'][0]
        self.assertEqual({k: q(v) for k, v in s['model']['coefficients'].items()}, {'intercept': F(1), 'x': F(2), 's': F(3)})
        self.assertEqual(s['model']['holdoutMse'], 0.0)
        self.assertAlmostEqual(s['incrementalLoss'], 4.68, places=12)
        self.assertAlmostEqual(s['ablationLoss'], 4.68, places=12)  # all minus the only source = baseline
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        self.assertEqual((r['turnover'], r['federatedPooling'], r['privacyFindings']),
                         ('unavailable_requires_portfolio_construction', 'unavailable_requires_reviewed_protocol', 'not_run'))

    def test_singular_source_retained_and_others_computed(self):
        rows = exact_information_rows()
        for i, r in enumerate(rows):
            r['sourceFeatures']['flat'] = '7'  # constant on training rows: collinear with the intercept
            r['sourceAvailableAt']['flat'] = '2025-12-01'
        r = incremental_evaluation(evaluation(rows, ('s', 'flat')))
        got = {s['sourceId']: s for s in r['sources']}
        self.assertEqual([s['sourceId'] for s in r['sources']], ['s', 'flat'])
        self.assertEqual(got['flat']['status'], 'unavailable_singular_design')
        self.assertIsNone(got['flat']['incrementalLoss'])
        self.assertIsNone(got['flat']['model']['coefficients'])
        self.assertEqual(got['s']['status'], 'computed_provisional')
        self.assertAlmostEqual(got['s']['incrementalLoss'], 4.68, places=12)
        self.assertEqual(r['allSources']['status'], 'unavailable_singular_design')
        self.assertIsNone(got['s']['ablationLoss'])

    def test_common_complete_case_population_counts(self):
        rows = exact_information_rows()
        extra = [row(5, 1, 3, {'s': 0}), row(15, 6, 13, {'s': 0}, date='2026-03-09'), row(16, 6, 13, {'s': 0}, date='2026-02-05')]
        extra[0]['sourceFeatures']['s'] = None  # missing training value
        extra[1]['sourceAvailableAt']['s'] = '2026-03-10'  # published after the row date: not usable
        r = incremental_evaluation(evaluation(rows + extra))
        self.assertEqual(r['split'], {'trainEnd': '2026-01-31', 'testStart': '2026-03-01', 'embargoDays': 20,
                                      'trainRows': 5, 'testRows': 3, 'embargoRows': 1})
        self.assertEqual(r['population'], {'completeCaseTrain': 4, 'completeCaseTest': 2,
                                           'excludedIncompleteTrain': 1, 'excludedIncompleteTest': 1})
        s = r['sources'][0]
        self.assertEqual((s['missingRows'], s['notAvailableAtRowDate']), ({'train': 1, 'test': 1}, 1))
        # Baseline and baseline+source are compared on the same 4/2 rows, so the 4.68 reference is unchanged.
        self.assertEqual((r['baseline']['trainRows'], r['baseline']['testRows'], s['model']['trainRows']), (4, 2, 4))
        self.assertAlmostEqual(s['incrementalLoss'], 4.68, places=12)
        self.assertEqual(r['missingnessSensitivity']['baselineAllRows']['trainRows'], 5)

    def test_lag_stress_drops_late_observations(self):
        rows = exact_information_rows()
        late = row(5, 1, 3, {'s': 0}, available='2026-01-05')  # row date 2026-01-06: available only 1 day before
        # Unlagged train adds (1, 0, 3): xbar 7/5, ybar 5, Sxx 26/5, Sxy 14 -> slope 35/13, intercept 16/13.
        # Test predictions 12 and 191/13 -> MSE (9 + 81/169)/2 = 801/169 (source model stays exact).
        r = incremental_evaluation(evaluation(rows + [late], lag=5))
        self.assertEqual(q(r['baseline']['holdoutMseExact']), F(801, 169))
        s = r['sources'][0]
        self.assertAlmostEqual(s['incrementalLoss'], 801 / 169, places=12)
        # With a 5-day lag the late row drops, recovering the 4-row 117/25 reference: change = -252/4225.
        self.assertEqual(r['lagStress']['population']['completeCaseTrain'], 4)
        self.assertAlmostEqual(s['lagStress']['incrementalLoss'], 4.68, places=12)
        self.assertAlmostEqual(s['lagStress']['incrementalLossChange'], -252 / 4225, places=12)
        self.assertEqual(s['lagStress']['missingRows'], {'train': 1, 'test': 0})

    def test_invalid_inputs_proof_required_and_immutability(self):
        c = evaluation(exact_information_rows())
        frozen = copy.deepcopy(c)
        incremental_evaluation(c)
        self.assertEqual(c, frozen)
        a = admission([licence()], [snapshot('s', observations=[obs('E1', '2026-03-31', '1', '2026-02-01')])])
        frozen = copy.deepcopy(a)
        admit_snapshots(a)
        self.assertEqual(a, frozen)
        for fn, config in ((incremental_evaluation, c), (admit_snapshots, a)):
            r = fn({**config, 'requestedAssurance': 'proof_required'})
            self.assertEqual((r['computationStatus'], r['code'], r['experimentStatus']), ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run'))
        bad_row = copy.deepcopy(c['rows'])
        bad_row[0]['sourceFeatures'] = {}
        cases = [({**c, 'testStart': '2026-02-20'}, 'EMBARGO_VIOLATION'), ({**c, 'rows': bad_row}, 'FEATURE_SET_MISMATCH'),
                 ({**c, 'sources': ['x']}, 'FEATURE_NAME_COLLISION'), ({**c, 'rows': c['rows'] + c['rows'][:1]}, 'DUPLICATE_ROW'),
                 ({**c, 'lagDays': -1}, 'INVALID_INTEGER'), ({**c, 'requestedAssurance': 'maybe'}, 'ASSURANCE_POLICY')]
        for config, code in cases:
            with self.assertRaises(NumericalError) as e:
                incremental_evaluation(config)
            self.assertEqual(e.exception.code, code)


if __name__ == '__main__':
    unittest.main()
