"""Disclosure1.1 model declaration; original GF-M80 receipt remains immutable."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator, FormatChecker, ValidationError
from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.disclosure_facts import disclosure_facts

PLATFORM=Path(__file__).resolve().parents[2]
ENGINE=PLATFORM/'services/quant-engine'
DECLARATION=json.loads((ENGINE/'declarations/disclosure-facts-1.1.0.json').read_text())
EXAMPLE=json.loads((PLATFORM/'docs/financial/examples/disclosure-approved-chain.json').read_text())


def facts(result):return {f['id']:f for f in result['financialsPayload']['facts']}


class DisclosureDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs,cls.outputs=(Draft202012Validator(DECLARATION[k],format_checker=FormatChecker()) for k in ('inputSchema','outputSchema'))
        for validator in (cls.inputs,cls.outputs):validator.check_schema(validator.schema)

    def test_source_identity_original_receipt_and_supersession_regression(self):
        producer=DECLARATION['producer'];evidence=DECLARATION['evidence'];original=evidence['originalRegistered'];regression=evidence['supersessionRegression']
        self.assertEqual(producer['entry'],f'{disclosure_facts.__module__}.{disclosure_facts.__name__}')
        for row in (producer,*producer['dependencies'],original['protocol'],original['inputs'],original['observations'],regression['inputs'],regression['observations']):
            self.assertEqual(sha256((PLATFORM/row['path']).read_bytes()).hexdigest(),row['sha256'])
        protocol=json.loads((PLATFORM/original['protocol']['path']).read_text())
        self.assertEqual(DECLARATION['modelDefinitionId'],protocol['modelDefinitionId'])
        original_archive=(PLATFORM/original['observations']['path']).read_bytes()
        for study,revision in [(original,tuple(original['replayVersionMapping'])),(regression,None)]:
            rows=replay(study['profile'],revision)
            specification=json.loads((PLATFORM/study['inputs']['path']).read_text())
            self.assertEqual([r['id'] for r in rows],[r['id'] for r in specification['cases']])
            for row in rows:
                supplied=deepcopy(row['input'])
                with self.subTest(study=study['profile'],case=row['id']):
                    if 'errorCode' in row['observed']:
                        with self.assertRaises(NumericalError) as error:disclosure_facts(supplied)
                        self.assertEqual(error.exception.code,row['observed']['errorCode'])
                    else:
                        self.inputs.validate(supplied);observed=disclosure_facts(supplied);self.outputs.validate(observed)
                        self.assertEqual(observed,row['observed'])
                    self.assertEqual(supplied,row['input'])
        self.assertEqual((PLATFORM/original['observations']['path']).read_bytes(),original_archive)
        archived=json.loads(original_archive)
        self.assertIn('disclosure-facts-1.0.0',json.dumps(archived))

    def test_complete_approved_chain_example_and_independent_figures(self):
        supplied=deepcopy(EXAMPLE['input']);self.inputs.validate(supplied)
        result=disclosure_facts(supplied);self.outputs.validate(result);self.assertEqual(result,EXAMPLE['expected'])
        self.assertEqual((result['priorVersionId'],result['currentVersionId']),('fy2025-v3','fy2026-v1'))
        self.assertIn('fy2025-v2',result['ignoredDraftVersionIds'])
        rows={v['versionId']:v for v in supplied['financials']}
        self.assertEqual(rows['fy2025-v3']['supersedes'],'fy2025-v2')
        self.assertEqual(rows['fy2025-v2']['supersedes'],'fy2025-v1')
        values=lambda version:{r['metric']:int(r['amountMinor']) for r in rows[version]['lines']}
        old,prior,current=values('fy2025-v1'),values('fy2025-v3'),values('fy2026-v1')
        selected=facts(result)
        self.assertEqual(Fraction(selected['restated-prior-net_income']['value']),Fraction(prior['net_income']-old['net_income'],100))
        self.assertEqual(Fraction(selected['current-net_income']['value']),Fraction(current['net_income'],100))
        self.assertEqual(Fraction(selected['comparative-net_income']['value']),Fraction(prior['net_income'],100))
        change=next(r for r in result['changes'] if r['metric']=='net_income')
        self.assertEqual(Fraction(int(change['relativePercent']['numerator']),int(change['relativePercent']['denominator'])),Fraction(100*(current['net_income']-prior['net_income']),prior['net_income']))
        self.assertEqual(result['restatements'][0]['supersededVersionId'],'fy2025-v1')

    def test_prior_text_hash_and_stated_figures_remain_distinct_from_comparative(self):
        result=disclosure_facts(EXAMPLE['input'])
        for source,paragraph in zip(EXAMPLE['input']['priorFiling']['paragraphs'],result['paragraphs']):
            self.assertEqual(paragraph['sha256'],sha256(source['text'].encode()).hexdigest())
            self.assertEqual(paragraph['trust'],'untrusted_prior_filing_data')
        stated=next(f for f in result['priorFilingPayload']['facts'] if f['metric']=='net_income')
        self.assertEqual(stated['value'],'400');self.assertEqual(facts(result)['comparative-net_income']['value'],'390')
        self.assertIn('restated_since_filing',stated['qualifiers'])
        self.assertTrue(any(p['instructionLikeText'] for p in result['paragraphs']))
        self.assertEqual((result['legalApplicability'],result['submission']),('professional_review_required','not_performed'))

    def test_missing_line_and_zero_or_negative_baseline_do_not_invent_relative_change(self):
        for metric,value in [('net_income','0'),('net_income','-100')]:
            supplied=deepcopy(EXAMPLE['input'])
            for row in supplied['financials']:
                if row['versionId']=='fy2025-v3':
                    next(line for line in row['lines'] if line['metric']==metric)['amountMinor']=value
            result=disclosure_facts(supplied);self.outputs.validate(result)
            self.assertIsNone(facts(result)['change-pct-net_income']['value'])
            self.assertIsNotNone(facts(result)['change-net_income']['value'])
        supplied=deepcopy(EXAMPLE['input'])
        for row in supplied['financials']:
            if row['versionId']=='fy2026-v1':row['lines']=[line for line in row['lines'] if line['metric']!='revenue']
        result=disclosure_facts(supplied);self.outputs.validate(result)
        self.assertEqual(facts(result)['change-revenue']['missingReason'],'metric_absent_in_current_period')
        self.assertEqual(facts(result)['change-revenue']['severity'],'critical')

    def test_broken_chain_and_overlapping_period_fail_without_completed_payload(self):
        for mutate,code in [(lambda c:next(v for v in c['financials'] if v['versionId']=='fy2025-v3').update(supersedes='missing'), 'SUPERSESSION_CHAIN'),
                            (lambda c:c['priorPeriod'].update(end=c['currentPeriod']['start']), 'PRIOR_PERIOD_ORDER')]:
            supplied=deepcopy(EXAMPLE['input']);mutate(supplied)
            self.inputs.validate(supplied)
            with self.assertRaises(NumericalError) as error:disclosure_facts(supplied)
            self.assertEqual(error.exception.code,code)

    def test_schema_rejects_missing_terms_false_approval_and_lost_fact_units(self):
        for mutate in [lambda c:c.pop('places'),lambda c:c.update(places=13),lambda c:c['financials'][0].update(status='verified')]:
            supplied=deepcopy(EXAMPLE['input']);mutate(supplied)
            with self.assertRaises(ValidationError):self.inputs.validate(supplied)
        original=disclosure_facts(EXAMPLE['input'])
        for mutate in [lambda r:r.update(legalApplicability='approved'),lambda r:r['financialsPayload']['facts'][0].update(unit='USD'),lambda r:r['financialsPayload']['facts'][0].update(value=None)]:
            result=deepcopy(original);mutate(result)
            with self.assertRaises(ValidationError):self.outputs.validate(result)
        supplied=deepcopy(EXAMPLE['input']);supplied['requestedAssurance']='proof_required'
        result=disclosure_facts(supplied);self.outputs.validate(result)
        self.assertEqual(result['code'],'UNSUPPORTED_CAPABILITY');self.assertNotIn('financialsPayload',result)


if __name__=='__main__':unittest.main()
