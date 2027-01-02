"""The registered experiment of wallet-risk-1.1.0 (#197): it passes, and it fails for an engine that is wrong."""
from copy import deepcopy
import unittest
from unittest.mock import patch

import gfm_protocol_versions as versions
from gefi_quant import wallet_risk_110 as engine


def failed(other=None):
    with patch.object(engine, 'wallet_risk', other or engine.wallet_risk):
        report = versions.run_experiment('GF-M85')
    return report, {name for name, outcome in report['criterionOutcomes'].items() if outcome != 'passed'}


class OpenPointsExperiment(unittest.TestCase):
    def altered(self, change):
        true = engine.wallet_risk

        def other(data):
            out = deepcopy(true(data))
            if 'openPoints' in out:
                change(out)
            return out
        return failed(other)[1]

    def test_it_passes_as_recorded(self):
        report, wrong = failed()
        self.assertEqual((report['status'], report['experimentVersion'], wrong), ('passed', 'v2', set()))
        self.assertLessEqual({('open-point-execution-count', 495), ('newly-required-review-count', 1277)}, {(m['id'], m['value']) for m in report['metrics']})

    def test_a_hidden_finding_that_is_not_named_fails(self):
        # The rarest of the five causes. Each run takes several seconds, so one stands for all.
        self.assertEqual(self.altered(lambda out: out.update(openPoints=[p for p in out['openPoints'] if p['cause'] != 'several_rules_together'])),
                         {'reference-check-agreement', 'open-point-mismatch-count'})

    def test_a_review_that_is_not_asked_for_fails(self):
        # The first version asked for a review only for an applied label.
        self.assertEqual(self.altered(lambda out: out.update(manualReviewRequired=bool(out['reasonCodes']))), {'reference-check-agreement', 'review-reason-mismatch-count'})

    def test_one_base_unit_too_much_fails(self):
        def more(out):
            amounts = out['inboundReconciliation']
            amounts['finalizedInboundBaseUnits'] = str(int(amounts['finalizedInboundBaseUnits']) + 1)
        self.assertLessEqual({'exposure-reconciliation-residual-max', 'first-version-mismatch-count'}, self.altered(more))

    def test_an_answer_that_follows_the_order_of_a_list_fails(self):
        true = engine.wallet_risk

        def other(data):
            out = true(data)
            return {**out, 'openPoints': out['openPoints'][::-1]} if 'openPoints' in out and data['transfers'][0]['id'] == 't13' else out
        self.assertEqual(failed(other)[1], {'open-point-mismatch-count', 'list-order-change-count'})


if __name__ == '__main__':
    unittest.main()
