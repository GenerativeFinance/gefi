import unittest
from tax_saved_rule_context import run
class SavedTaxContextStudy(unittest.TestCase):
    def test_preregistered_context_results_and_two_actual_refusals(self):
        result=run();self.assertEqual(len(result['cases']),2);self.assertEqual(len(result['executedRefusals']),2)
        for key,value in result['checks'].items():self.assertEqual(value,2 if key in ('savedResults','expectedRefusals') else 0)
        self.assertEqual([r['error']['code'] for r in result['executedRefusals']],['RULE_SET_NOT_EFFECTIVE','RULE_PACK_NOT_AVAILABLE_AT_ASOF'])
    def test_amendment_and_future_hints_leave_original_and_reportability_unchanged(self):
        result=run();old=result['originalReadback']['saved']
        self.assertEqual(old,result['reopenedAfterAmendment']['saved']);self.assertEqual(old,result['reopenedWithFutureRule']['saved'])
        self.assertEqual(old['selectedRule']['version'],'v1');self.assertEqual(old['reportability'],'not_assessed')
        self.assertEqual(result['cases'][1]['saved']['selectedRule']['version'],'v2')
if __name__=='__main__':unittest.main()
