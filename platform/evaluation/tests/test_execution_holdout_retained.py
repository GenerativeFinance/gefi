"""Readonly final-attempt binding; never trains or retunes the registered policy."""
import copy
import json
import unittest
from unittest.mock import patch

import execution_holdout_readback as readback
import execution_holdout_study as study
# Loaded before the patches below: a first import inside them would keep the patched trainer in this module for every later test.
import gefi_quant.execution_stress  # noqa: F401


class ExecutionHoldoutRetainedTests(unittest.TestCase):
    def test_all_declared_attempts_validate_without_training_or_rescoring_models(self):
        with patch('gefi_quant.execution_policy.train_and_evaluate_policy',side_effect=AssertionError('must not train')), \
             patch('gefi_quant.execution_stress.evaluate_execution_stress',side_effect=AssertionError('must not score')):
            r=readback.verify()
        self.assertFalse(r['retrained']);self.assertEqual(r['attempts'],5)
        self.assertEqual(r['allAttemptStatuses'],['failed']*5)
        self.assertEqual(r['durableAdmission'],'not_performed')

    def test_modified_seed_config_population_and_summary_cannot_borrow_a_result_identity(self):
        spec,base=study.load_registered();summary=json.loads((study.RESULTS/'summary.json').read_bytes())
        aid=spec['attemptIds'][0];seed=spec['learningSeeds'][0]
        original=json.loads((study.RESULTS/(aid+'.json')).read_bytes())
        mutations=[lambda r:r.update(attemptId='winning-retry'),lambda r:r.update(seed=7305),
            lambda r:r['input']['learnedPolicy']['learning'].update(seed=999),lambda r:r.update(inputDigest='0'*64),
            lambda r:r['split']['splits']['test'].pop(),lambda r:r['observed']['policies']['learned']['runs'].reverse(),
            lambda r:r.update(protocolDigest='0'*64),lambda r:r['expectedCriteria'][0].update(threshold=10),
            lambda r:r['observed'].update(experimentStatus='passed'),lambda r:r['trainedPolicy']['training'].update(seed=999)]
        for mutate in mutations:
            record=copy.deepcopy(original);mutate(record)
            with self.assertRaises(ValueError):readback.verify_record(spec,base,summary,record,aid,seed)
        s=copy.deepcopy(summary);s['attempts'][0]['status']='passed'
        with self.assertRaisesRegex(ValueError,'summary'):readback.verify_record(spec,base,s,original,aid,seed)

    def test_expected_failure_is_completion_and_cost_not_a_cash_or_constraint_error(self):
        summary=json.loads((study.RESULTS/'summary.json').read_bytes())
        for attempt in summary['attempts']:
            values=attempt['metrics']
            for key in ['population-mismatch-count','ledger-mismatch-count','tail-mismatch-count','executed-constraint-violation-count','training-leakage-count']:
                self.assertEqual(values[key],0)
            self.assertEqual(values['feasible-completion-rate'],0)
            self.assertGreater(values['paired-penalised-vs-twap-bps'],0)
            self.assertGreater(values['paired-penalised-vs-vwap-bps'],0)


if __name__=='__main__':unittest.main()
