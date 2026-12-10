from copy import deepcopy
import json
from pathlib import Path
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.tax_saved_rule_context import save_tax_result, read_saved_tax_result, validate_saved_tax_result

FIXTURE=Path(__file__).resolve().parents[3]/'evaluation/fixtures/tax-saved-rule-context-v1.json'
class SavedTaxRuleContext(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.rows={r['id']:r for r in json.loads(FIXTURE.read_text())['cases']}
    def saved(self,name='saved-original'):
        row=self.rows[name];return save_tax_result(row['configuration'],row['ruleSource'])
    def hint(self,name):
        row=self.rows[name];return {'ruleSource':deepcopy(row['ruleSource']),'ruleSet':deepcopy(row['configuration']['ruleSets'][0])}

    def test_saved_result_identifies_assessment_revision_full_body_and_paragraph_evidence(self):
        saved=self.saved();self.assertEqual(saved['applicabilityDate'],'2027-02-01');self.assertEqual(saved['period'],{'start':'2026-01-01','end':'2026-12-31'})
        self.assertEqual(saved['applicabilityBasis'],'assessment_asOfDate_not_historical_travel_period_law')
        self.assertEqual(saved['selectedRule']['version'],'v1');self.assertEqual(saved['ruleSource']['revision'],'revision-1')
        self.assertEqual(saved['ruleSource']['paragraphRefs'],['synthetic-day-count-AA','synthetic-day-count-BB'])
        self.assertEqual(saved['selectedRule'],self.rows['saved-original']['configuration']['ruleSets'][0])
        self.assertEqual(saved['result']['outcome'],'resident');self.assertEqual(saved['result']['residentJurisdiction'],'AA')

    def test_supplied_used_and_withheld_facts_remain_distinct(self):
        saved=self.saved();rows={r['factId']:r for r in saved['suppliedEvidence']}
        self.assertEqual(rows['stay-AA']['sourceId'],'synthetic-travel-log-r1');self.assertTrue(rows['stay-AA']['usedByTrace'])
        self.assertEqual(rows['home-later']['recordedDate'],'2027-02-15');self.assertEqual(rows['home-later']['availability'],'withheld_after_asOfDate');self.assertFalse(rows['home-later']['usedByTrace'])
        self.assertEqual(saved['result']['factsUsed'],['stay-AA','stay-BB']);self.assertEqual(saved['result']['withheldFactIds'],['home-later'])
        self.assertEqual(rows['home-later']['suppliedFact'],self.rows['saved-original']['configuration']['facts']['permanentHome'])

    def test_future_effective_rule_is_refused_and_never_replaces_saved_rule(self):
        row=self.rows['future-effective-rule']
        with self.assertRaises(NumericalError) as err:save_tax_result(row['configuration'],row['ruleSource'])
        self.assertEqual((err.exception.code,err.exception.field),('RULE_SET_NOT_EFFECTIVE','asOfDate'))
        old=self.saved();read=read_saved_tax_result(old,old['savedResultId'],self.hint('future-effective-rule'))
        self.assertEqual(read['saved'],old);self.assertEqual(read['suppliedCurrentRuleComparison']['relation'],'future_effective_rule_not_applied')
        self.assertFalse(read['suppliedCurrentRuleComparison']['appliedToSavedResult'])

    def test_later_published_amendment_cannot_enter_old_assessment_even_when_retroactively_effective(self):
        row=self.rows['later-amendment-at-old-assessment'];self.assertLess(row['configuration']['ruleSets'][0]['effectiveFrom'],row['configuration']['asOfDate'])
        with self.assertRaises(NumericalError) as err:save_tax_result(row['configuration'],row['ruleSource'])
        self.assertEqual((err.exception.code,err.exception.field),('RULE_PACK_NOT_AVAILABLE_AT_ASOF','ruleSource.publishedOn'))
        new=self.saved('new-assessment-after-amendment');self.assertEqual(new['result']['outcome'],'not_resident_in_declared_jurisdictions')
        self.assertEqual(new['applicabilityDate'],'2027-03-02');self.assertNotEqual(new['savedResultId'],self.saved()['savedResultId'])

    def test_old_result_reopens_exactly_after_amendment_without_transferring_signoff_or_reportability(self):
        old=self.saved();before=deepcopy(old);self.saved('new-assessment-after-amendment')
        read=read_saved_tax_result(old,old['savedResultId'],self.hint('new-assessment-after-amendment'))
        self.assertEqual(read['saved'],before);self.assertEqual(old,before)
        self.assertEqual(read['suppliedCurrentRuleComparison']['relation'],'later_published_amendment_not_applied')
        self.assertEqual(read['reportability'],'not_assessed');self.assertEqual(read['saved']['result']['reportability'],'not_assessed');self.assertEqual(read['practitionerSignOff'],'not_performed')
        read['saved']['result']['outcome']='mutated-local-copy';self.assertEqual(read_saved_tax_result(old,old['savedResultId'])['saved'],before)

    def test_altered_revision_date_rule_facts_trace_or_reporting_status_cannot_reuse_saved_identity(self):
        old=self.saved()
        for change in [lambda s:s.update(applicabilityDate='2027-03-02'),lambda s:s['ruleSource'].update(revision='revision-2'),lambda s:s['selectedRule']['dayCountTests'][0].update(thresholdDays=184),lambda s:s['suppliedEvidence'][0].update(usedByTrace=True),lambda s:s['configuration']['facts']['presence'][0].update(sourceId='other-source'),lambda s:s['result'].update(outcome='dual_resident'),lambda s:s.update(reportability='reportable'),lambda s:s['result'].update(reportability='not_reportable')]:
            candidate=deepcopy(old);change(candidate)
            with self.assertRaises(ValueError):validate_saved_tax_result(candidate,old['savedResultId'])
        with self.assertRaises(ValueError):validate_saved_tax_result(old,'0'*64)

    def test_unrelated_current_document_or_rule_reference_is_refused(self):
        old=self.saved();hint=self.hint('new-assessment-after-amendment')
        for change in [lambda h:h['ruleSource'].update(documentId='another-pack'),lambda h:h['ruleSource']['ruleSetRef'].update(version='other')]:
            other=deepcopy(hint);change(other)
            with self.assertRaisesRegex(ValueError,'document_or_reference_mismatch'):read_saved_tax_result(old,old['savedResultId'],other)

    def test_changed_rule_body_under_reused_version_does_not_relabel_historical_result(self):
        old=self.saved();hint=self.hint('saved-original');hint['ruleSet']['dayCountTests'][0]['thresholdDays']=184
        read=read_saved_tax_result(old,old['savedResultId'],hint)
        self.assertEqual(read['saved'],old);self.assertEqual(read['suppliedCurrentRuleComparison']['relation'],'different_supplied_rule_not_applied')
        self.assertTrue(read['suppliedCurrentRuleComparison']['requiresIndependentReassessment'])

    def test_missing_decisive_presence_is_saved_as_insufficient_without_reporting_conclusion(self):
        row=deepcopy(self.rows['saved-original']);row['configuration']['facts']['presence']=[]
        saved=save_tax_result(row['configuration'],row['ruleSource'])
        self.assertEqual(saved['result']['outcome'],'insufficient_information');self.assertTrue(saved['result']['missingFacts'])
        self.assertEqual(saved['reportability'],'not_assessed');self.assertEqual(saved['reviewStatus'],'unreviewed')
        self.assertTrue(all(not e['usedByTrace'] for e in saved['suppliedEvidence']))

    def test_source_scope_reference_and_extra_claimed_signoff_are_not_accepted(self):
        row=deepcopy(self.rows['saved-original'])
        for change in [lambda s:s.update(scope='approved_jurisdiction_law'),lambda s:s['ruleSetRef'].update(version='different')]:
            source=deepcopy(row['ruleSource']);change(source)
            with self.assertRaises(ValueError):save_tax_result(row['configuration'],source)
        source=deepcopy(row['ruleSource']);source['practitionerSignOff']='approved'
        with self.assertRaises(NumericalError):save_tax_result(row['configuration'],source)

if __name__=='__main__':unittest.main()
