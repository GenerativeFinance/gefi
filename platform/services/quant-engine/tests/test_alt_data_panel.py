import copy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest
from gefi_quant.alt_data_panel import panel_drift, vendor_holdout, signal_portfolio
from gefi_quant.cash import NumericalError
from reference_study import execute

STUDIES = Path(__file__).with_name('reference_studies')


def q(r):
    return None if r is None else F(int(r['numerator']), int(r['denominator']))


def obs(key, value, published='2026-01-15', period='2025-12-31'):
    return {'entityKey': key, 'period': period, 'value': value, 'revisionPublishedOn': published}


def snap(sid, collected, observations, licence_id='L1', source='srcA'):
    return {'snapshotId': sid, 'sourceId': source, 'licenceId': licence_id, 'collectedAt': collected, 'use': 'research',
            'observations': observations}


def drift_admission():
    """Universe A1..A4. Vintages of srcA (collection order): v1 {A1,A2,A3}; v2 {A1,A2,A4} (E3 null);
    vR unlicensed; v3 {A1} plus unmapped EX; vL collected after the 2026-07-15 decision date."""
    licences = [{'licenceId': L, 'sourceId': s, 'permittedUses': ['research'], 'coverageStart': '2026-01-01',
                 'coverageEnd': '2026-12-31', 'expiresOn': '2026-12-31'} for L, s in (('L1', 'srcA'), ('LB', 'srcB'))]
    snapshots = [
        snap('v3', '2026-05-31', [obs('E1', '5', '2026-05-01'), obs('EX', '9', '2026-05-01')]),
        snap('v1', '2026-01-31', [obs('E1', '1'), obs('E2', '2'), obs('E3', '3')]),
        snap('v2', '2026-02-28', [obs('E1', '1'), obs('E2', '2'), obs('E3', None), obs('E4', '4')]),
        snap('vR', '2026-03-15', [obs('E1', '1'), obs('E2', '2'), obs('E3', '3'), obs('E4', '4')], licence_id=None),
        snap('vL', '2026-08-01', [obs('E1', '1', '2026-07-30')]),
        snap('b1', '2026-01-31', [obs('E1', '1')], licence_id='LB', source='srcB')]
    return {'licences': licences, 'snapshots': snapshots,
            'entityMap': [{'entityKey': 'E%d' % i, 'assetId': 'A%d' % i} for i in range(1, 5)],
            'universe': ['A1', 'A2', 'A3', 'A4'], 'decisionDate': '2026-07-15', 'outcomeDate': None, 'requestedAssurance': 'none'}


def drift(admission=None, threshold='0.5', drop='0.25', gap=31):
    return {'admission': admission or drift_admission(), 'sourceId': 'srcA', 'jaccardThreshold': threshold,
            'maxCoverageDrop': drop, 'maxRefreshGapDays': gap, 'requestedAssurance': 'none'}


def vrow(i, x, y, values, date, available='2025-12-01'):
    return {'assetId': 'A%d' % i, 'date': date, 'baselineFeatures': {'x': str(x)},
            'sourceFeatures': {k: (None if v is None else str(v)) for k, v in values.items()},
            'sourceAvailableAt': {k: available for k in values}, 'target': str(y)}


def vendor_rows(vendors=('vA', 'vB')):
    """Truth y = 1 + 2x + 3f. vA reports f, vB reports f + 1 (constant bias), vC reports a constant 7."""
    report = lambda f: {'vA': f, 'vB': f + 1, 'vC': 7}
    pts = [(0, 0, '2026-01-01'), (1, 1, '2026-01-02'), (2, 0, '2026-01-03'), (3, 1, '2026-01-04'),
           (4, 0, '2026-03-01'), (5, 1, '2026-03-02')]
    return [vrow(i, x, 1 + 2 * x + 3 * f, {v: report(f)[v] for v in vendors}, d) for i, (x, f, d) in enumerate(pts)]


def holdout(rows, vendors=('vA', 'vB')):
    return {'rows': rows, 'baselineFeatures': ['x'], 'vendors': list(vendors), 'featureName': 'f', 'trainEnd': '2026-01-31',
            'testStart': '2026-03-01', 'embargoDays': 20, 'requestedAssurance': 'none'}


def scores(date, values):
    return [{'date': date, 'assetId': a, 'score': None if s is None else str(s)} for a, s in values.items()]


def portfolio_config():
    good = scores('2026-03-02', {'A': 4, 'B': 3, 'C': 2, 'D': 1}) + scores('2026-03-09', {'A': 1, 'B': 4, 'C': 3, 'D': 2})
    return {'sources': [
        {'sourceId': 'good', 'upstreamStatus': 'computed_provisional', 'scoreKind': 'holdout_prediction', 'scores': good},
        {'sourceId': 'failed', 'upstreamStatus': 'unavailable_singular_design', 'scoreKind': 'holdout_prediction', 'scores': []},
        {'sourceId': 'late', 'upstreamStatus': 'computed_provisional', 'scoreKind': 'source_value',
         'scores': scores('2026-03-02', {'A': 4, 'B': 3, 'C': 2, 'D': 1}) + scores('2026-03-16', {'A': 1, 'B': 2, 'C': 3, 'D': 4})}],
        'longFraction': '0.25', 'shortFraction': '0.25', 'costRate': '0.001', 'returns': [
            {'signalDate': '2026-03-02', 'realisedOn': '2026-03-09', 'assetReturns': {'A': '0.02', 'B': '0', 'C': '0', 'D': '-0.01'}},
            {'signalDate': '2026-03-09', 'realisedOn': '2026-03-16', 'assetReturns': {'A': '-0.01', 'B': '0.01', 'C': '0', 'D': '0'}}],
        'requestedAssurance': 'none'}


class PanelDriftTests(unittest.TestCase):
    def test_entries_exits_jaccard_coverage_and_breaks(self):
        r = panel_drift(drift())
        v = r['vintages']
        self.assertEqual([x['snapshotId'] for x in v], ['v1', 'v2', 'vR', 'v3', 'vL'])  # every srcA vintage, none dropped
        self.assertEqual([x['status'] for x in v], ['first_vintage', 'compared', 'excluded_rejected_by_admission',
                                                   'compared', 'excluded_collected_after_decision'])
        self.assertIsNone(v[0]['change'])
        self.assertEqual(q(v[0]['coverage']), F(3, 4))
        # v1 -> v2: A3 (null in v2) exits, A4 enters; Jaccard |{A1,A2}| / |{A1..A4}| = 1/2, coverage 3/4 -> 3/4.
        c2 = v[1]['change']
        self.assertEqual((c2['entries'], c2['exits'], q(c2['jaccard']), q(c2['coverageChange'])), (['A4'], ['A3'], F(1, 2), F(0)))
        self.assertEqual(v[1]['nullOnlyEntities'], ['A3'])
        # Jaccard exactly at the 0.5 threshold is not a break; 28 days <= 31.
        self.assertEqual((c2['gapDays'], c2['refreshGap'], c2['compositionBreak']), (28, False, False))
        # v2 -> v3 (vR skipped): {A1} vs {A1,A2,A4}: Jaccard 1/3, coverage 1/4 - 3/4 = -1/2, gap 31+30+31 = 92 days.
        c3 = v[3]['change']
        self.assertEqual((c3['previousSnapshotId'], c3['entries'], c3['exits']), ('v2', [], ['A2', 'A4']))
        self.assertEqual((q(c3['jaccard']), q(c3['coverageChange']), c3['gapDays'], c3['refreshGap']), (F(1, 3), F(-1, 2), 92, True))
        self.assertEqual(c3['breakReasons'], ['jaccard_below_threshold', 'coverage_drop_exceeds_limit'])
        self.assertEqual(v[3]['unmappedEntityKeys'], ['EX'])
        self.assertEqual((v[2]['admissionReason'], v[2]['entities'], v[4]['coverage']), ('unlicensed', None, None))
        # Decision 2026-07-15 minus last used vintage 2026-05-31 = 30 + 15 = 45 days > 31.
        self.assertEqual(r['summary'], {'vintages': 5, 'usedVintages': 3, 'comparisons': 2, 'compositionBreaks': 1, 'refreshGaps': 1,
                                        'excluded': 2, 'daysSinceLastVintageAtDecision': 45, 'staleAtDecision': True})
        self.assertEqual(r['computationStatus'], 'computed_provisional')

    def test_coverage_drop_equal_to_limit_is_not_a_break(self):
        # Drop 1/2 with maxCoverageDrop 0.5 is not "more than"; only the Jaccard reason remains.
        c3 = panel_drift(drift(drop='0.5'))['vintages'][3]['change']
        self.assertEqual(c3['breakReasons'], ['jaccard_below_threshold'])
        c3 = panel_drift(drift(threshold='0.3', drop='0.5', gap=92))['vintages'][3]['change']
        self.assertEqual((c3['compositionBreak'], c3['refreshGap']), (False, False))  # 1/3 >= 0.3; 92 <= 92

    def test_empty_entity_sets_and_fewer_than_two_vintages(self):
        a = drift_admission()
        a['snapshots'] = [snap('n1', '2026-01-31', [obs('E1', None)]), snap('n2', '2026-02-10', [obs('E2', None)])]
        r = panel_drift(drift(a))
        ch = r['vintages'][1]['change']
        self.assertEqual((ch['jaccard'], ch['jaccardStatus'], ch['compositionBreak']), (None, 'unavailable_empty_entity_sets', False))
        self.assertEqual(q(ch['coverageChange']), F(0))
        a['snapshots'] = a['snapshots'][:1]
        r = panel_drift(drift(a))
        self.assertEqual((r['computationStatus'], r['summary']['comparisons']), ('unavailable_fewer_than_two_admitted_vintages', 0))
        a['snapshots'] = []
        r = panel_drift(drift(a))
        self.assertEqual((r['vintages'], r['summary']['daysSinceLastVintageAtDecision']), ([], None))


class VendorHoldoutTests(unittest.TestCase):
    def test_cross_vendor_bias_gives_mse_nine_each_direction(self):
        r = vendor_holdout(holdout(vendor_rows()))
        d = {(x['trainVendor'], x['testVendor']): x for x in r['directions']}
        # Within vA: exact y = 1 + 2x + 3f; within vB: y = -2 + 2x + 3(f + 1); both MSE 0.
        self.assertEqual({k: q(v) for k, v in d[('vA', 'vA')]['coefficients'].items()}, {'intercept': F(1), 'x': F(2), 'f': F(3)})
        self.assertEqual({k: q(v) for k, v in d[('vB', 'vB')]['coefficients'].items()}, {'intercept': F(-2), 'x': F(2), 'f': F(3)})
        self.assertEqual((d[('vA', 'vA')]['holdoutMse'], d[('vB', 'vB')]['holdoutMse']), (0.0, 0.0))
        # A->B predicts 3 too high on every test row, B->A 3 too low: MSE 9 both ways.
        for key in (('vA', 'vB'), ('vB', 'vA')):
            self.assertEqual(q(d[key]['holdoutMseExact']), F(9))
            self.assertEqual((q(d[key]['crossMinusWithinTrainVendor']), q(d[key]['crossMinusWithinTestVendor'])), (F(9), F(9)))
        self.assertIsNone(d[('vA', 'vA')]['crossMinusWithinTrainVendor'])
        # Baseline on x only, same four training rows as slice 1: holdout MSE 117/25.
        self.assertEqual(q(r['baseline']['holdoutMseExact']), F(117, 25))
        self.assertEqual((r['computationStatus'], r['summary']), ('computed_provisional', {'crossDirections': 2, 'computedCrossDirections': 2}))

    def test_singular_vendor_retained_other_directions_computed(self):
        r = vendor_holdout(holdout(vendor_rows(('vA', 'vB', 'vC')), ('vA', 'vB', 'vC')))
        d = {(x['trainVendor'], x['testVendor']): x for x in r['directions']}
        self.assertEqual(len(r['directions']), 9)
        for b in ('vA', 'vB', 'vC'):
            self.assertEqual(d[('vC', b)]['status'], 'unavailable_singular_design')  # constant 7 collinear with intercept
        # A->C predicts 1 + 2x + 21; truth 1 + 2x + 3f with f = 0, 1 -> errors 21, 18: (441 + 324)/2 = 765/2.
        self.assertEqual(q(d[('vA', 'vC')]['holdoutMseExact']), F(765, 2))
        # B->C predicts -2 + 2x + 21 -> errors 18, 15: (324 + 225)/2 = 549/2.
        self.assertEqual(q(d[('vB', 'vC')]['holdoutMseExact']), F(549, 2))
        self.assertEqual(q(d[('vA', 'vC')]['crossMinusWithinTrainVendor']), F(765, 2))
        self.assertIsNone(d[('vA', 'vC')]['crossMinusWithinTestVendor'])  # C->C unavailable
        self.assertEqual((r['computationStatus'], r['summary']['computedCrossDirections']), ('partially_computed_provisional', 4))

    def test_common_complete_case_population(self):
        rows = vendor_rows()
        rows.append(vrow(6, 1, 3, {'vA': 0, 'vB': None}, '2026-01-05'))  # vB missing in training
        late = vrow(7, 6, 13, {'vA': 0, 'vB': 1}, '2026-03-03')
        late['sourceAvailableAt']['vA'] = '2026-03-04'  # published after the row date
        rows += [late, vrow(8, 6, 13, {'vA': 0, 'vB': 1}, '2026-02-10')]  # embargo row
        r = vendor_holdout(holdout(rows))
        self.assertEqual(r['population'], {'completeCaseTrain': 4, 'completeCaseTest': 2,
                                           'excludedIncompleteTrain': 1, 'excludedIncompleteTest': 1})
        self.assertEqual(r['vendorMissingRows'], {'vA': {'train': 0, 'test': 1}, 'vB': {'train': 1, 'test': 0}})
        self.assertEqual(r['split']['embargoRows'], 1)
        self.assertEqual(q(r['directions'][1]['holdoutMseExact']), F(9))  # unchanged reference on the same rows


class SignalPortfolioTests(unittest.TestCase):
    def test_turnover_costs_and_net_returns(self):
        r = signal_portfolio(portfolio_config())
        good = r['sources'][0]
        d1, d2 = good['dates']
        # Day 1: long A (+1), short D (-1); turnover from flat 2, cost 0.002; gross 0.02 + 0.01 = 0.03, net 0.028.
        self.assertEqual({a: q(w) for a, w in d1['weights'].items()}, {'A': F(1), 'D': F(-1)})
        self.assertEqual((q(d1['turnover']), q(d1['cost']), q(d1['grossReturn']), q(d1['netReturn'])),
                         (F(2), F(2, 1000), F(3, 100), F(28, 1000)))
        # Day 2: long B, short A. |-1-1| + |1-0| + |0-(-1)| = 4, cost 0.004; gross 0.01 + 0.01 = 0.02, net 0.016.
        self.assertEqual({a: q(w) for a, w in d2['weights'].items()}, {'A': F(-1), 'B': F(1)})
        self.assertEqual((q(d2['turnover']), q(d2['cost']), q(d2['netReturn'])), (F(4), F(4, 1000), F(16, 1000)))
        # 1.028 * 1.016 - 1 = 0.044448.
        self.assertEqual(q(good['compoundedNetReturn']), F(44448, 1000000))
        self.assertEqual((q(good['totalTurnover']), q(good['totalCost']), good['status']), (F(6), F(6, 1000), 'computed_provisional'))

    def test_failed_and_partial_sources_retained(self):
        r = signal_portfolio(portfolio_config())
        self.assertEqual([s['sourceId'] for s in r['sources']], ['good', 'failed', 'late'])
        failed, late = r['sources'][1], r['sources'][2]
        self.assertEqual((failed['status'], failed['reason'], failed['dates']), ('excluded_upstream_status', 'unavailable_singular_design', []))
        self.assertEqual([x['status'] for x in late['dates']], ['computed_provisional', 'unavailable_missing_returns'])
        self.assertEqual((late['status'], late['computedDates'], late['compoundedNetReturn']), ('computed_with_unavailable_dates', 1, None))
        # Late day 2 reverses the book: long D, short A; turnover |-1-1| + |1-(-1)| = 4 even without returns.
        self.assertEqual(q(late['dates'][1]['turnover']), F(4))
        self.assertEqual(r['computationStatus'], 'computed_provisional')
        c = portfolio_config()
        c['sources'] = c['sources'][1:2]
        self.assertEqual(signal_portfolio(c)['computationStatus'], 'unavailable_no_constructed_source')

    def test_fraction_floor_ties_missing_scores_and_asset_returns(self):
        c = portfolio_config()
        c['longFraction'], c['shortFraction'] = '0.5', '0'
        # Five scored assets: floor(0.5 * 5) = 2 longs at 1/2. Ascending (score, id): D1 C2 E2 A3 B3 -> long A, B; E null.
        c['sources'] = [{'sourceId': 's', 'upstreamStatus': 'computed_provisional', 'scoreKind': 'source_value',
                         'scores': scores('2026-03-02', {'A': 3, 'B': 3, 'C': 2, 'D': 1, 'E': 2, 'F': None})}]
        d = signal_portfolio(c)['sources'][0]['dates'][0]
        self.assertEqual({a: q(w) for a, w in d['weights'].items()}, {'A': F(1, 2), 'B': F(1, 2)})
        self.assertEqual((d['longCount'], d['shortCount'], d['missingScores'], d['boundaryTies']), (2, 0, 1, []))
        # Return 0.02 * 1/2 + 0 * 1/2 = 0.01, turnover 1, cost 0.001 -> net 0.009.
        self.assertEqual(q(d['netReturn']), F(9, 1000))
        c['longFraction'] = '0.2'  # one long: A and B tie at 3, assetId puts B last -> long B, tie flagged
        d = signal_portfolio(c)['sources'][0]['dates'][0]
        self.assertEqual((list(d['weights']), d['boundaryTies']), (['B'], ['long']))
        c['returns'][0]['assetReturns'].pop('B')
        d = signal_portfolio(c)['sources'][0]['dates'][0]
        self.assertEqual((d['status'], d['missingAssetReturns'], d['netReturn']), ('unavailable_missing_asset_return', ['B'], None))


class AltDataPanelValidationTests(unittest.TestCase):
    def test_invalid_inputs_proof_required_and_immutability(self):
        configs = [(panel_drift, drift()), (vendor_holdout, holdout(vendor_rows())), (signal_portfolio, portfolio_config())]
        for fn, config in configs:
            frozen = copy.deepcopy(config)
            fn(config)
            self.assertEqual(config, frozen)
            r = fn({**config, 'requestedAssurance': 'proof_required'})
            self.assertEqual((r['computationStatus'], r['code'], r['experimentStatus'], r['modelVersion']),
                             ('blocked', 'UNSUPPORTED_CAPABILITY', 'not_run', 'alt-data-panel-1.0.0'))
        p, h = portfolio_config(), holdout(vendor_rows())
        look = copy.deepcopy(p)
        look['returns'][0]['realisedOn'] = '2026-03-02'
        dup = copy.deepcopy(p)
        dup['sources'][0]['scores'].append(dup['sources'][0]['scores'][0])
        cases = [(panel_drift, drift(threshold='1.5'), 'THRESHOLD_RANGE'), (panel_drift, drift(gap=0), 'INVALID_INTEGER'),
                 (panel_drift, {**drift(), 'admission': {**drift_admission(), 'outcomeDate': '2026-01-01'}}, 'OUTCOME_BEFORE_DECISION'),
                 (vendor_holdout, {**h, 'vendors': ['vA']}, 'INVALID_LIST'),
                 (vendor_holdout, {**h, 'featureName': 'x'}, 'FEATURE_NAME_COLLISION'),
                 (vendor_holdout, {**h, 'testStart': '2026-02-15'}, 'EMBARGO_VIOLATION'),
                 (signal_portfolio, look, 'LOOK_AHEAD'), (signal_portfolio, dup, 'DUPLICATE_SCORE'),
                 (signal_portfolio, {**p, 'longFraction': '0.6', 'shortFraction': '0.6'}, 'FRACTION_RANGE'),
                 (signal_portfolio, {**p, 'returns': p['returns'] + p['returns'][:1]}, 'DUPLICATE_RETURN_PERIOD')]
        for fn, config, code in cases:
            with self.assertRaises(NumericalError) as e:
                fn(config)
            self.assertEqual(e.exception.code, code)

    def test_reference_study_inputs_execute(self):
        for name, count in (('alt-data-2026-12-04', 6), ('alt-data-panel-2026-12-04', 6)):
            spec = json.loads((STUDIES / (name + '-inputs.json')).read_text())
            self.assertEqual(spec['profile'], name)
            self.assertEqual(len(execute(spec)), count)


if __name__ == '__main__':
    unittest.main()
