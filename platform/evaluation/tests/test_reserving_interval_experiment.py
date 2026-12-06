import copy
import json
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.reserving_intervals import reserve_interval
from reserving_interval_experiment import PROTOCOL, basis_at, population, run


class ReserveIntervalTests(unittest.TestCase):
    def setUp(self):
        self.config = {'currency': 'USD', 'minorDigits': 2, 'method': 'chain_ladder', 'targetAccidentYear': 2020,
                       'maturityMonths': 36, 'valuationDate': '2022-12-31', 'outstandingMinor': '-4',
                       'requestedAssurance': 'none', 'calibration': [
                           {'accidentYear': 1990 + i, 'resolvedDate': f'{1993 + i}-12-31', 'maturityMonths': 36,
                            'method': 'chain_ladder', 'signedErrorMinor': str(-i)} for i in range(12)]}

    def test_exact_rank_and_signed_bounds(self):
        result = reserve_interval(self.config)
        self.assertEqual(result['orderStatisticRank'], 12)
        self.assertEqual((result['lowerMinor'], result['upperMinor'], result['widthMinor']), ('-15', '7', '22'))

    def test_sparse_and_unsupported_proof_have_no_bounds(self):
        self.config['calibration'].pop()
        sparse = reserve_interval(self.config)
        self.assertEqual((sparse['reason'], sparse['lowerMinor'], sparse['upperMinor']),
                         ('insufficient_resolved_cohorts', None, None))
        proof = reserve_interval({**self.config, 'requestedAssurance': 'proof_required'})
        self.assertEqual(proof['code'], 'UNSUPPORTED_CAPABILITY')
        self.assertNotIn('lowerMinor', proof)

    def test_wrong_maturity_reused_cohort_and_lookahead_rejected(self):
        for patch in ({'maturityMonths': 24}, {'accidentYear': 1991},
                      {'accidentYear': 2019, 'resolvedDate': '2023-12-31'}, {'method': 'bornhuetter_ferguson'}):
            with self.subTest(patch=patch), self.assertRaisesRegex(NumericalError, 'CALIBRATION_CONTEXT'):
                changed = copy.deepcopy(self.config)
                changed['calibration'][0].update(patch)
                reserve_interval(changed)

    def test_truncation_hides_future_and_dependencies_are_scoped(self):
        protocol = json.loads(PROTOCOL.read_text())
        rows = population(protocol['population'], 2010)
        truncated = basis_at(rows, [12, 24, 36, 48], 2000, 'chain_ladder', '200000', '1', {'currency': 'USD', 'minorDigits': 2})
        self.assertEqual(truncated['triangle'][-1][1:], [None, None, None])
        self.assertTrue(all(recovery['accidentYear'] + 3 <= 2000 for recovery in truncated['recoveries']))
        report = run(protocol, 'development')
        self.assertTrue(report['integrity'])
        self.assertEqual({obs['accidentYear'] for obs in report['observations']}, set(range(2007, 2011)))
        self.assertEqual(len(report['sparseStress']), 6)
        self.assertTrue(all(obs['covered'] is None for obs in report['sparseStress']))
