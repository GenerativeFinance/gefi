"""Exact missingness parity plus an independent high precision logistic oracle."""
from copy import deepcopy
from decimal import Decimal,localcontext,ROUND_HALF_EVEN
from hashlib import sha256
import json
import unittest
from gefi_quant.cash import NumericalError
from gefi_quant.credit_oracle import score_borrower
from gefi_quant.credit_oracle_missing import score_borrower_consistent_missing
from test_credit_oracle import config,feat


def oracle(c):
    with localcontext() as ctx:
        ctx.prec=70
        z=Decimal(c['scorecard']['intercept'])
        for f in c['scorecard']['features']:
            observation=c['applicant']['features'].get(f['name'])
            if observation is None and f['required']:return {'logOdds':None,'probabilityOfDefault':None,'expectedLossMinor':None}
            v=Decimal(f['reference'] if observation is None else observation['value'])
            z+=Decimal(f['coefficient'])*v
        p=1/(1+(-z).exp());loss=p*Decimal(c['lgd']['value'])*Decimal(c['ead']['amountMinor'])
        fixed=lambda v:format(v.quantize(Decimal('0.000000000001'),rounding=ROUND_HALF_EVEN),'f')
        return {'logOdds':fixed(z),'probabilityOfDefault':fixed(p),'expectedLossMinor':str(loss.quantize(Decimal('1'),rounding=ROUND_HALF_EVEN))}


def reference_cases():
    out=[]
    for i in range(36):
        c=config();c['scorecard']['intercept']=['-4','0','2'][i%3]
        c['scorecard']['features'][2].update(coefficient=['-1','0','0.5','3'][i//3%4],reference=['0','5','7'][i//12])
        if i%2:c['applicant']['features']['tradelines']=None
        out.append({'id':f'authored-{i:02}','input':c,'expected':oracle(c)})
    return out


class CreditMissingnessTests(unittest.TestCase):
    def test_concrete_optional_null_bug_and_correction(self):
        c=config();absent=score_borrower(c);c['applicant']['features']['tradelines']=None;old=score_borrower(c)
        self.assertEqual((absent['logOdds'],old['logOdds']),('-2.000000000000','-1.500000000000'))
        self.assertEqual((absent['expectedLossMinor'],old['expectedLossMinor']),('53641','82091'))
        out=score_borrower_consistent_missing(c)
        for key in ('logOdds','probabilityOfDefault','expectedLossMinor','reasonCodes','escalations','featureProvenance'):self.assertEqual(out[key],absent[key])
        self.assertEqual(out['normalization']['optionalNullToAbsent'],['tradelines'])

    def test_independent_70_digit_oracle_grid_and_immutability(self):
        for row in reference_cases():
            before=deepcopy(row['input']);out=score_borrower_consistent_missing(row['input'])
            self.assertEqual(row['input'],before)
            for key,value in row['expected'].items():self.assertEqual(out[key],value)

    def test_original_input_and_normalized_input_have_distinct_explicit_digests(self):
        c=config();c['applicant']['features']['tradelines']=None;r=score_borrower_consistent_missing(c)
        digest=lambda v:sha256(json.dumps(v,sort_keys=True,separators=(',',':')).encode()).hexdigest()
        self.assertEqual(r['configurationSha256'],digest(c));n=deepcopy(c);del n['applicant']['features']['tradelines']
        self.assertEqual(r['normalization']['computationInputSha256'],digest(n));self.assertNotEqual(digest(c),digest(n))

    def test_required_null_or_absence_stays_unavailable_and_escalated(self):
        for explicit in (False,True):
            c=config();c['applicant']['features'].pop('dti')
            if explicit:c['applicant']['features']['dti']=None
            out=score_borrower_consistent_missing(c)
            self.assertEqual((out['computationStatus'],out['probabilityOfDefault'],out['expectedLossMinor']),('unavailable',None,None))
            self.assertIn('MISSING_REQUIRED_FEATURE',out['escalations']);self.assertEqual(out['normalization']['optionalNullToAbsent'],[])

    def test_explicit_zero_and_observed_optional_are_never_replaced(self):
        for value in ('0','8'):
            c=config();c['applicant']['features']['tradelines']=feat(value)
            old=score_borrower(c);out=score_borrower_consistent_missing(c)
            self.assertEqual(out['normalization']['optionalNullToAbsent'],[])
            for key,value in old.items():
                if key!='modelVersion':self.assertEqual(out[key],value)

    def test_monetary_zero_negative_overflow_and_half_even(self):
        for ead,expected in [('0','0'),('1','0'),('3','2')]:
            c=config();c['scorecard']['intercept']='0'
            for f in c['scorecard']['features']:f['coefficient']='0'
            c['lgd']['value']='1';c['ead']['amountMinor']=ead
            self.assertEqual(score_borrower_consistent_missing(c)['expectedLossMinor'],expected)
        for ead in ('-1',str(2**63)):
            c=config();c['ead']['amountMinor']=ead
            with self.assertRaises(NumericalError):score_borrower_consistent_missing(c)

    def test_future_post_default_missing_and_contradictory_inputs_refused(self):
        changes=[lambda c:c['applicant']['features'].update(undeclared=None),lambda c:c['applicant']['features'].update(tradelines={'value':None,'sourceId':'x','observedAt':'2024-01-01'}),
            lambda c:c['applicant']['features'].update(tradelines=feat('5','2024-06-02')),
            lambda c:c['scorecard']['features'][2].update(postOutcome=True),lambda c:c.pop('applicant'),
            lambda c:c['policy'].update(approveBelowPd='0.7'),lambda c:c['applicant'].update(features=None)]
        for change in changes:
            c=config();change(c);before=deepcopy(c)
            with self.assertRaises(NumericalError):score_borrower_consistent_missing(c)
            self.assertEqual(c,before)

if __name__=='__main__':unittest.main()
