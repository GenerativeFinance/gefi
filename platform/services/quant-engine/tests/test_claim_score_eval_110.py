"""GF-M12 claim score evaluation 1.1.0: one claim in both partitions is leakage (#125)."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.claim_score_eval import evaluate_claim_scores
from gefi_quant.claim_score_eval_110 import evaluate_claim_scores_110

STORED = json.loads((Path(__file__).resolve().parents[1] / 'declarations/claim-score-eval-1.0.0-example.json').read_text())['input']


def rest(out, *changed):
    out = {k: v for k, v in deepcopy(out).items() if k not in ('modelVersion', *changed)}
    out.get('rules', {}).pop('claimHoldout', None)
    out.get('splitCheck', {}).pop('sharedClaimIds', None)
    return out


class ClaimSplitTests(unittest.TestCase):
    def shared(self):
        case = deepcopy(STORED)
        side = {name: [r for r in case['records'] if r['partition'] == name] for name in ('train', 'test')}
        for i in range(2):
            side['train'][i]['claimId'] = side['test'][i]['claimId'] = f'SHARED-{1 - i}'
        self.assertNotEqual(side['train'][0]['claimantId'], side['test'][0]['claimantId'])
        return case

    def test_a_shared_claim_blocks_the_metrics(self):
        case = self.shared()
        old, new = evaluate_claim_scores(deepcopy(case)), evaluate_claim_scores_110(case)
        self.assertEqual((old['splitCheck']['status'], old['evaluationStatus'], old['splitVerified']), ('clean', 'evaluated', True))
        self.assertEqual((new['splitCheck']['status'], new['evaluationStatus'], new['splitVerified'], new['metrics']),
                         ('leakage_detected', 'blocked_split_leakage', False, None))
        self.assertEqual(new['splitCheck']['sharedClaimIds'], ['SHARED-0', 'SHARED-1'])
        self.assertFalse({'baseline', 'robustnessStrata'} & set(new))
        self.assertEqual(new['counts'], old['counts'])

    def test_shared_claims_are_listed_in_order(self):
        case = deepcopy(STORED)
        case['records'] = [{**row, 'id': f'{side}{i}', 'claimId': f'C{i}', 'partition': side}
                           for i in range(10) for side, row in (('train', STORED['records'][0]), ('test', STORED['records'][1]))]
        self.assertEqual(evaluate_claim_scores_110(case)['splitCheck']['sharedClaimIds'], [f'C{i}' for i in range(10)])

    def test_a_claim_repeated_on_one_side_is_allowed(self):
        case = deepcopy(STORED)
        for row in case['records']:
            row['claimId'] = row['partition']
        new = evaluate_claim_scores_110(deepcopy(case))
        self.assertEqual((new['splitCheck']['status'], new['splitCheck']['sharedClaimIds']), ('clean', []))
        self.assertEqual(rest(new), rest(evaluate_claim_scores(case)))

    def test_other_input_gives_the_1_0_0_result(self):
        device = deepcopy(STORED)
        for row in device['records']:
            row['deviceId'] = 'D'
        for case in (STORED, device, {**STORED, 'requestedAssurance': 'proof_required'}):
            new = evaluate_claim_scores_110(deepcopy(case))
            self.assertEqual(new['modelVersion'], 'claim-score-eval-1.1.0')
            self.assertEqual(rest(new), rest(evaluate_claim_scores(deepcopy(case))))


if __name__ == '__main__':
    unittest.main()
