"""Versioned memo requirements; never relabel original GF-M77 as1.1 evidence."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import unittest
from jsonschema import Draft202012Validator, FormatChecker, ValidationError
from frozen_owner_study import replay
from gefi_quant.cash import NumericalError
from gefi_quant.credit_memo_facts import credit_memo_facts
from gefi_quant.credit_memo_thresholds import credit_memo_thresholds

PLATFORM=Path(__file__).resolve().parents[2];ENGINE=PLATFORM/'services/quant-engine'
DECLARATION=json.loads((ENGINE/'declarations/credit-memo-facts-1.1.0.json').read_text())
EXAMPLE=json.loads((PLATFORM/'docs/financial/examples/credit-memo-threshold-case.json').read_text())


def facts(result):return {f['id']:f for f in result['groundingPayload']['facts']}


class CreditMemoDeclaration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs,cls.outputs=(Draft202012Validator(DECLARATION[k],format_checker=FormatChecker()) for k in ('inputSchema','outputSchema'))
        for validator in (cls.inputs,cls.outputs):validator.check_schema(validator.schema)

    def test_source_protocol_and_original_eight_case_receipt_remain_bound(self):
        producer=DECLARATION['producer'];evidence=DECLARATION['evidence']['originalRegistered']
        self.assertEqual(producer['entry'],f'{credit_memo_thresholds.__module__}.{credit_memo_thresholds.__name__}')
        for item in (producer,*producer['dependencies'],evidence['protocol'],evidence['inputs'],evidence['observations']):
            self.assertEqual(sha256((PLATFORM/item['path']).read_bytes()).hexdigest(),item['sha256'])
        protocol=json.loads((PLATFORM/evidence['protocol']['path']).read_text())
        self.assertEqual(DECLARATION['modelDefinitionId'],protocol['modelDefinitionId'])
        rows=replay(evidence['profile']);self.assertEqual(sorted(r['id'] for r in rows),sorted(protocol['population']['caseIds']))
        for row in rows:
            supplied=deepcopy(row['input'])
            if 'errorCode' in row['observed']:
                with self.assertRaises(NumericalError) as error:credit_memo_thresholds(supplied)
                self.assertEqual(error.exception.code,row['observed']['errorCode']);continue
            self.inputs.validate(supplied);result=credit_memo_thresholds(supplied);self.outputs.validate(result)
            self.assertEqual(supplied,row['input'])
            if result['computationStatus']=='computed':
                original=credit_memo_facts(supplied)
                self.assertEqual(result['groundingPayload']['facts'][:len(original['groundingPayload']['facts'])],original['groundingPayload']['facts'])
                for key in ('covenants','identities','documents','contradictions','reconciliationStatus'):
                    self.assertEqual(result[key],original[key])
                self.assertEqual(original,row['observed'])
            self.assertEqual(result['modelVersion'],'credit-memo-facts-1.1.0')
        self.assertIn('credit-memo-facts-1.0.0',(PLATFORM/evidence['observations']['path']).read_text())

    def test_complete_breach_packet_recomputes_exact_ratio_threshold_and_headroom(self):
        data=deepcopy(EXAMPLE['input']);self.inputs.validate(data);result=credit_memo_thresholds(data);self.outputs.validate(result)
        self.assertEqual(result,EXAMPLE['expected'])
        lines={r['metric']:int(r['amountMinor']) for r in data['documents'][0]['lines']}
        actual=Fraction(lines['net_debt'],lines['ebitda']);limit=Fraction(data['covenants'][0]['threshold'])
        self.assertEqual((actual,limit,limit-actual),(4,Fraction(7,2),Fraction(-1,2)))
        selected=facts(result);term=selected['covenant-max-leverage-limit']
        self.assertEqual((term['value'],term['basis'],term['severity']),('3.5','requirement','critical'))
        self.assertEqual(selected['covenant-max-leverage']['basis'],'historical')
        self.assertIn('adverse',selected['covenant-max-leverage']['qualifiers'])
        self.assertNotIn('adverse',term['qualifiers'])
        self.assertEqual(result['judgment'],'professional_review_required')

    def test_offperiod_and_conflicting_values_remain_explicit_not_preferred(self):
        data=deepcopy(EXAMPLE['input']);prior=deepcopy(data['documents'][0]);prior.update(id='previous',period={'start':'2025-01-01','end':'2025-12-31'})
        prior['lines'][0]['amountMinor']='999999999';data['documents'].append(prior)
        result=credit_memo_thresholds(data);self.outputs.validate(result);selected=facts(result)
        self.assertIsNone(selected['excluded-previous']['value']);self.assertEqual(selected['excluded-previous']['severity'],'critical')
        self.assertFalse(any(i.startswith('previous-') for i in selected))
        conflicting=deepcopy(data['documents'][0]);conflicting['id']='conflicting'
        next(r for r in conflicting['lines'] if r['metric']=='ebitda')['amountMinor']='20000000';data['documents'].append(conflicting)
        result=credit_memo_thresholds(data);self.outputs.validate(result);selected=facts(result)
        self.assertIsNone(selected['covenant-max-leverage']['value'])
        self.assertEqual(selected['covenant-max-leverage-limit']['value'],'3.5')
        self.assertTrue(result['contradictions']);self.assertEqual(result['reconciliationStatus'],'unavailable')

    def test_precision_and_missing_operand_keep_supplied_terms(self):
        data=deepcopy(EXAMPLE['input']);data['ratioPlaces']=0;data['covenants'][0]['threshold']='3.500000000001'
        result=credit_memo_thresholds(data);self.outputs.validate(result)
        self.assertEqual(facts(result)['covenant-max-leverage-limit']['value'],'3.500000000001')
        for document in data['documents']:document['lines']=[r for r in document['lines'] if r['metric']!='net_debt']
        result=credit_memo_thresholds(data);self.outputs.validate(result)
        self.assertIsNone(facts(result)['covenant-max-leverage']['value'])
        self.assertEqual(facts(result)['covenant-max-leverage-limit']['value'],'3.500000000001')

    def test_schema_does_not_allow_a_requirement_to_become_historical_or_approved(self):
        original=credit_memo_thresholds(EXAMPLE['input'])
        for mutate in [lambda r:facts(r)['covenant-max-leverage-limit'].update(basis='historical'),lambda r:r.update(judgment='approved'),lambda r:facts(r)['covenant-max-leverage-limit'].update(value=None)]:
            result=deepcopy(original);mutate(result)
            with self.assertRaises(ValidationError):self.outputs.validate(result)
        data=deepcopy(EXAMPLE['input']);data['covenants'][0]['threshold']='3.5e0'
        with self.assertRaises(ValidationError):self.inputs.validate(data)
        with self.assertRaises(NumericalError):credit_memo_thresholds(data)
        data=deepcopy(EXAMPLE['input']);data['requestedAssurance']='proof_required'
        result=credit_memo_thresholds(data);self.outputs.validate(result)
        self.assertEqual(result['code'],'UNSUPPORTED_CAPABILITY');self.assertNotIn('groundingPayload',result)


if __name__=='__main__':unittest.main()
