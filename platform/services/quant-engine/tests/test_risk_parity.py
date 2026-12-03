import copy,json,math
from pathlib import Path
from fractions import Fraction as F
import unittest
from gefi_quant.risk_parity import risk_parity
from gefi_quant.cash import NumericalError
from test_portfolio_optimiser import base
from reference_study import execute,replay


def config():
    p=base()
    return dict(market=p['market'],capitalMinor='10000',riskBudgets=['0.5','0.5'],limits=p['limits'],
                targetVolatility=None,maxLeverage='2',solver=dict(maxIterations=10000,tolerance='0.00000000001'),requestedAssurance='none')


def weights(r):
    return [float(F(int(v['weight']['numerator']),int(v['weight']['denominator']))) for v in r['candidate']['composition']]


class RiskParityTests(unittest.TestCase):
    def test_diagonal_equal_and_unequal_budget_references(self):
        c=config();r=risk_parity(c)
        self.assertAlmostEqual(weights(r)[0],.6,places=9)
        self.assertAlmostEqual(r['candidate']['originalRisk']['variance'],.0288,places=10)
        self.assertTrue(all(abs(v)<1e-10 for v in r['candidate']['riskBudgetResiduals']))
        c['riskBudgets']=['0.8','0.2'];r=risk_parity(c)
        self.assertAlmostEqual(weights(r)[0],.75,places=9)

    def test_equal_volatility_symmetry_and_high_correlation(self):
        c=config();c['market']['covariance']=[['0.04','0.0396'],['0.0396','0.04']]
        self.assertAlmostEqual(weights(risk_parity(c))[0],.5,places=8)
        c['market']['covariance']=[['0.04','0.0594'],['0.0594','0.09']]
        r=risk_parity(c);self.assertAlmostEqual(weights(r)[0],.6,places=8)
        self.assertAlmostEqual(sum(r['candidate']['effectiveRisk']['volatilityContributions']),r['candidate']['effectiveRisk']['volatility'],places=10)

    def test_binding_limit_and_infeasible_risk_budget(self):
        c=config();c['limits']['upper'][0]='0.6'
        self.assertEqual(risk_parity(c)['computationStatus'],'computed_provisional')
        c['limits']['upper'][0]='0.5';r=risk_parity(c)
        self.assertEqual(r['computationStatus'],'infeasible_exact_risk_budgets_under_limits')
        self.assertIsNone(r['weights']);self.assertIsNotNone(r['candidate'])
        self.assertEqual(r['comparisons']['constrainedMinimumVariance']['weights'][0]['weight'],dict(numerator='1',denominator='2'))

    def test_scaling_retains_borrowing_and_exact_funding_identity(self):
        c=config();c['targetVolatility']='0.2';r=risk_parity(c);p=r['candidate']
        self.assertGreater(p['requiredLeverage'],1)
        gross = sum(F(int(v['weight']['numerator']),int(v['weight']['denominator'])) for v in r['weights'])
        self.assertGreater(gross,1)
        self.assertEqual(gross,F(int(p['grossExposure']['numerator']),int(p['grossExposure']['denominator'])))
        self.assertGreater(int(p['borrowingRequiredMinor']['numerator']),0)
        self.assertEqual(p['fundingIdentityResidualMinor'],dict(numerator='0',denominator='1'))
        self.assertAlmostEqual(p['achievedVolatility'],.2,places=12)
        c['maxLeverage']='1';r=risk_parity(c)
        self.assertEqual(r['computationStatus'],'infeasible_target_volatility_leverage')
        self.assertGreater(r['candidate']['requiredLeverage'],1)
        self.assertIsNone(r['weights'])
        c['maxLeverage']='2';c['targetVolatility']='0.1';r=risk_parity(c)
        self.assertGreater(int(r['candidate']['uninvestedCashMinor']['numerator']),0)

    def test_zero_singular_failure_and_regularization(self):
        c=config();c['market']['covariance']=[['0.04','0.04'],['0.04','0.04']]
        self.assertEqual(risk_parity(c)['computationStatus'],'unavailable_singular_covariance')
        c['market']['covariance']=[['0','0'],['0','0']]
        self.assertEqual(risk_parity(c)['computationStatus'],'unavailable_zero_risk')
        c['market']['ridge']='0.01';c['targetVolatility']='0.1'
        self.assertEqual(risk_parity(c)['computationStatus'],'unavailable_original_zero_risk')
        c=config();c['market']['covariance']=[['0.04','0.0594'],['0.0594','0.09']];c['solver']['maxIterations']=1
        r=risk_parity(c);self.assertEqual(r['computationStatus'],'solver_failed');self.assertIsNone(r['weights'])

    def test_invalid_configuration_zero_capital_and_immutability(self):
        for key,value in [('riskBudgets',['0','1']),('riskBudgets',['0.2','0.7']),('riskBudgets',[True,'1']),('maxLeverage','0'),('targetVolatility','-1'),('capitalMinor','-1')]:
            c=config();c[key]=value
            with self.subTest(key=key),self.assertRaises(NumericalError):risk_parity(c)
        c=config();c['capitalMinor']='0';before=copy.deepcopy(c);r=risk_parity(c)
        self.assertEqual(c,before);self.assertEqual(r['candidate']['fundingIdentityResidualMinor'],dict(numerator='0',denominator='1'))
        c['requestedAssurance']='proof_required';self.assertEqual(risk_parity(c)['code'],'UNSUPPORTED_CAPABILITY')

    def test_independent_versioned_reference_outputs(self):
        spec=json.loads(Path(__file__).with_name('reference_studies').joinpath('risk-parity-scaled-2026-12-03-inputs.json').read_text())
        self.assertEqual(len(execute(spec)),10)
        self.assertEqual(len(replay('risk-parity-scaled-2026-12-03')),10)
