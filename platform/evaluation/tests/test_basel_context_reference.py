import copy
from fractions import Fraction
import unittest
from gefi_quant.basel_rwa import basel_rwa
from gefi_quant.cash import NumericalError
from basel_context_reference import build_reference,inputs

class BaselContextReference(unittest.TestCase):
    def test_independent_positive_SA_and_aggregate_equations(self):
        rows=build_reference()['cases']
        for row,rwa,headroom in [(rows[0],'78',Fraction(677,50)),(rows[1],'114',Fraction(209,20))]:
            out=row['creditOutput'];aggregate=row['aggregateOutput']
            self.assertEqual(out['totalRwaMinor'],rwa)
            self.assertEqual(aggregate['preFloorRwaMinor'],rwa)
            self.assertEqual(aggregate['rwaDenominatorMinor'],{'numerator':rwa,'denominator':'1'})
            h=aggregate['bufferHeadroomMinor'];self.assertEqual(Fraction(int(h['numerator']),int(h['denominator'])),headroom)
            self.assertEqual((out['currency'],aggregate['currency']),('EUR','EUR'))
            self.assertEqual(out['regulatoryStatus'],'rule_pack_supplied_not_reviewed')
            self.assertEqual(aggregate['regulatoryStatus'],'research_assumptions_unreviewed')

    def test_exclusive_effective_end_and_unsupported_per_exposure_currency(self):
        old=inputs()[0]['creditInput']
        bad=copy.deepcopy(old);bad['reportingDate']='2026-07-01'
        with self.assertRaisesRegex(NumericalError,'RULE_PACK_NOT_EFFECTIVE'):basel_rwa(bad)
        bad=copy.deepcopy(old);bad['exposures'][0]['currency']='USD'
        with self.assertRaisesRegex(NumericalError,'INPUT_FIELDS'):basel_rwa(bad)

    def test_original_input_and_both_pack_contexts_are_retained(self):
        rows=inputs();before=copy.deepcopy(rows)
        for row in rows:
            result=basel_rwa(row['creditInput'])
            for key in ['id','version','jurisdiction','effectiveFrom','effectiveUntil']:
                self.assertEqual(result['rulePack'][key],row['creditInput']['rulePack'][key])
        self.assertEqual(rows,before)
        self.assertNotEqual(rows[0]['creditInput']['rulePack'],rows[1]['creditInput']['rulePack'])

if __name__=='__main__':unittest.main()
