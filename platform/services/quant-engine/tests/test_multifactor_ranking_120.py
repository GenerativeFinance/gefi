"""GF-M67 multifactor-ranking-1.2.0: the hand study, and that no list order and no rounding decides."""
from copy import deepcopy
from fractions import Fraction as F
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.multifactor_ranking_110 import multifactor_ranking as ranking_110
from gefi_quant.multifactor_ranking_120 import multifactor_ranking
from reference_study import execute

STUDY = json.loads((Path(__file__).parent / 'reference_studies/multifactor-ranking-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}


def of(case, **change):
    return {**deepcopy(CASES[case]), **change}


def code(request):
    try:
        multifactor_ranking(request)
    except NumericalError as error:
        return error.code
    return None


class MultifactorRanking120(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(STUDY)), 15)

    def test_earlier_versions_ranked_equal_scores_apart(self):
        old = ranking_110(of('equal_scores_from_different_values'))
        self.assertEqual((old['rankedOrder'], old['tieGroups']), (['C', 'B', 'A'], []))

    def test_equal_scores_with_different_spreads(self):
        # The second factor is three times as large. Its spread is a separate root, so the last of its 60 digits may differ.
        for scale in (3, 7, 11):
            request = of('equal_scores_from_different_values')
            for report in request['observations'][3:]:
                report['value'] = str(scale * int(report['value']))
            out = multifactor_ranking(request)
            self.assertEqual((out['tieGroups'], out['ranking'][0]['score']), ([['A', 'B']], '1.019803902719'))

    def test_earlier_versions_used_the_last_publication(self):
        self.assertEqual(ranking_110(of('a_late_correction_of_an_old_period'))['rankedOrder'][-1], 'A')

    def test_the_order_of_every_list_has_no_meaning(self):
        for case in ('a_late_correction_of_an_old_period', 'inside_sectors_with_a_missing_factor', 'equal_scores_inside_a_bucket', 'a_last_period_that_is_too_old'):
            request, out = of(case), multifactor_ranking(of(case))
            turned = multifactor_ranking({**request, 'universe': request['universe'][::-1], 'observations': request['observations'][::-1], 'factors': request['factors'][::-1]})
            for key in ('ranking', 'rankedOrder', 'tieGroups', 'coverage', 'meanFactorContribution', 'sectorMeanScore', 'evaluation'):
                self.assertEqual(out[key], turned[key], (case, key))
        request = of('two_reports_with_equal_dates_after_a_newer_one')
        self.assertEqual(code({**request, 'observations': request['observations'][::-1]}), 'AMBIGUOUS_OBSERVATION')

    def test_the_date_of_a_report_that_is_just_young_enough(self):
        request = of('a_last_period_that_is_too_old')
        self.assertEqual(multifactor_ranking({**request, 'policy': {**request['policy'], 'maxObservationAgeDays': 213}})['coverage']['ranked'], 5)
        self.assertEqual(multifactor_ranking({**request, 'policy': {**request['policy'], 'maxObservationAgeDays': 212}})['coverage']['ranked'], 4)

    def test_a_report_on_the_date_of_the_ranking_is_seen(self):
        request = of('a_late_correction_of_an_old_period')
        request['observations'].append({**request['observations'][0], 'value': '-5', 'publishedDate': '2027-03-01'})
        self.assertEqual(multifactor_ranking(request)['rankedOrder'][-1], 'A')

    def test_every_missing_factor_can_exclude(self):
        request = of('inside_sectors_with_a_missing_factor')
        for policy in ({'missingPolicy': 'exclude_security'}, {'minimumFactorCoverage': 2}):
            out = multifactor_ranking({**request, 'policy': {**request['policy'], **policy}})
            self.assertEqual(out['excluded'], [{'id': 'A', 'reason': 'insufficient_factor_coverage', 'availableFactors': ['value']}])

    def test_buckets_of_different_sizes(self):
        request = of('an_outlier_is_cut')
        for at, value in enumerate(('1', '2', '3', '4', '5')):
            request['observations'][at]['value'] = value
        request['evaluation'] = {'forwardReturns': {'A': '0.1', 'B': '0.2', 'C': '0.4', 'D': '0.5', 'E': '0.7'}, 'buckets': 2, 'roundTripCost': '0', 'outcomeStartDate': '2027-03-02'}
        found = multifactor_ranking({**request, 'policy': {**request['policy'], 'winsorizeUpperQuantile': '1'}})['evaluation']
        self.assertEqual((found['quantiles']['bucketSizes'], found['quantiles']['bucketMeans'], found['rankInformationCoefficient']), ([3, 2], ['0.533333333333', '0.150000000000'], 1.0))

    def test_refusals(self):
        base = of('equal_scores_inside_a_bucket')
        evaluation, policy = base['evaluation'], base['policy']
        for expected, change in {
            'OUTCOME_NOT_AFTER_AS_OF': {'evaluation': {**evaluation, 'outcomeStartDate': '2027-03-01'}},
            'QUANTILE_SAMPLE': {'evaluation': {**evaluation, 'buckets': 5}},
            'EVALUATION_DOMAIN': {'evaluation': {**evaluation, 'forwardReturns': []}},
            'RANK_SAMPLE': {'evaluation': {**evaluation, 'forwardReturns': {'A': '0.1', 'B': '0.1'}}},
            'POLICY_DOMAIN': {'policy': {**policy, 'winsorizeLowerQuantile': '1'}},
            'INVALID_INTEGER': {'policy': {**policy, 'minimumFactorCoverage': 2}},
            'WEIGHTS_NOT_NORMALISED': {'factors': [{'id': 'value', 'direction': 'higher_better', 'weight': '0.9'}]},
            'FACTOR_DOMAIN': {'factors': [{'id': 'value', 'direction': 'up', 'weight': '1'}]},
            'FACTOR_LIMIT': {'factors': []},
            'UNKNOWN_FACTOR': {'factors': [{'id': 'other', 'direction': 'higher_better', 'weight': '1'}]},
            'UNIVERSE_LIMIT': {'universe': base['universe'][:1]},
            'DUPLICATE_ID': {'universe': [*base['universe'], {**base['universe'][0], 'eligibleTo': '2021-01-01'}]},
            'INSUFFICIENT_RANKED_SECURITIES': {'observations': base['observations'][:1]},
            'PUBLISHED_BEFORE_PERIOD_END': {'observations': [{**base['observations'][0], 'publishedDate': '2026-12-30'}]},
        }.items():
            self.assertEqual(code({**base, **change}), expected)
        self.assertEqual(code({**base, 'policy': {**policy, 'missingPolicy': 'zero'}}), 'POLICY_DOMAIN')

    def test_the_input_is_kept_and_not_changed(self):
        request = of('equal_scores_inside_a_bucket')
        self.assertEqual(multifactor_ranking(request)['input'], CASES['equal_scores_inside_a_bucket'])
        self.assertEqual(request, CASES['equal_scores_inside_a_bucket'])

    def test_many_values_keep_the_sum(self):
        # 40 companies and two factors with uneven values. Each score is the sum of its parts, up to the 12th decimal place.
        names = [f'N{i:02d}' for i in range(40)]
        request = {**of('equal_scores_from_different_values'), 'universe': [{'id': a, 'sector': 's', 'eligibleFrom': '2020-01-01', 'eligibleTo': None} for a in names]}
        first = request['observations'][0]
        request['observations'] = [{**first, 'securityId': a, 'factor': f, 'value': f'{(i * step) % 37 / 7:.6f}'} for f, step in (('value', 11), ('growth', 17)) for i, a in enumerate(names)]
        out = multifactor_ranking(request)
        for row in out['ranking']:
            self.assertLessEqual(abs(F(row['score']) - sum(map(F, row['contributions'].values()))), F(1, 10 ** 12))
        self.assertEqual([F(row['score']) for row in out['ranking']], sorted((F(row['score']) for row in out['ranking']), reverse=True))


if __name__ == '__main__':
    unittest.main()
