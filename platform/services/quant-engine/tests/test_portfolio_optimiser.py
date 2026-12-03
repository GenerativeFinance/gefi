import copy
from fractions import Fraction as F
import itertools
import json
from pathlib import Path
import unittest
from gefi_quant.portfolio_optimiser import portfolio_optimiser
from gefi_quant.portfolio_math import determinant
from gefi_quant.cash import NumericalError
from reference_study import execute, replay


def base():
    return {'market': {'currency': 'USD', 'minorDigits': 2, 'asOfDate': '2026-01-01',
        'period': {'start': '2026-01-01', 'endExclusive': '2026-02-01', 'returnType': 'simple'},
        'covarianceAsOfDate': '2025-12-31',
        'covariancePeriod': {'start': '2026-01-01', 'endExclusive': '2026-02-01', 'returnType': 'simple'},
        'returnUnit': 'decimal_return', 'covarianceUnit': 'decimal_return_squared',
        'assetIds': ['a', 'b'], 'assetCurrencies': ['USD', 'USD'],
        'expectedReturns': ['0.1', '0.2'], 'covarianceAssetIds': ['a', 'b'],
        'covariance': [['0.04', '0'], ['0', '0.09']],
        'expectedReturnsSourceId': 'supplied-mu-v1', 'covarianceSourceId': 'supplied-cov-v1', 'ridge': '0'},
        'capitalMinor': '1300', 'objective': 'minimum_variance', 'riskAversion': '2',
        'limits': {'lower': ['0', '0'], 'upper': ['1', '1'], 'groups': [], 'currentWeights': None, 'maxTurnover': None},
        'requestedAssurance': 'none'}


def weights(result):
    return [F(int(x['weight']['numerator']), int(x['weight']['denominator'])) for x in result['weights']]


class PortfolioTests(unittest.TestCase):
    def test_independent_two_asset_minimum_and_mean_variance(self):
        c = base(); r = portfolio_optimiser(c)
        self.assertEqual(weights(r), [F(9, 13), F(4, 13)])
        self.assertEqual(r['variance'], {'numerator': '9', 'denominator': '325'})
        self.assertEqual(r['weights'][0]['exposureMinor'], {'numerator': '900', 'denominator': '1'})
        c['objective'] = 'mean_variance'; r = portfolio_optimiser(c)
        self.assertEqual(weights(r), [F(4, 13), F(9, 13)])
        self.assertEqual(r['objective'], {'numerator': '-159', 'denominator': '1300'})

    def test_diagonal_three_asset_and_permutation_identity(self):
        c = base(); m = c['market']
        m.update(assetIds=['a','b','c'], covarianceAssetIds=['a','b','c'], assetCurrencies=['USD']*3,
                 expectedReturns=['0.1']*3, covariance=[['0.01','0','0'],['0','0.04','0'],['0','0','0.04']])
        c['limits'].update(lower=['0']*3, upper=['1']*3)
        self.assertEqual(weights(portfolio_optimiser(c)), [F(2,3), F(1,6), F(1,6)])
        self.assertEqual(portfolio_optimiser(c)['variance'], {'numerator':'1','denominator':'150'})
        for order in itertools.permutations(range(3)):
            d=copy.deepcopy(c); mm=d['market']
            for key in ['assetIds','assetCurrencies','expectedReturns','covarianceAssetIds']:
                mm[key]=[m[key][i] for i in order]
            mm['covariance']=[[m['covariance'][i][j] for j in order] for i in order]
            actual={x['assetId']:x['weight'] for x in portfolio_optimiser(d)['weights']}
            self.assertEqual(actual,{x['assetId']:x['weight'] for x in portfolio_optimiser(c)['weights']})

    def test_binding_bounds_groups_and_one_way_turnover(self):
        for mode in ['upper','group','turnover','zero_turnover']:
            c=base()
            if mode=='upper': c['limits']['upper'][0]='0.6'
            if mode=='group': c['limits']['groups']=[{'id':'sector','assetIds':['a'],'maxWeight':'0.6'}]
            if mode in ('turnover','zero_turnover'): c['limits'].update(currentWeights=['0.5','0.5'],maxTurnover='0.1' if mode=='turnover' else '0')
            r=portfolio_optimiser(c)
            self.assertEqual(weights(r),[F(1,2),F(1,2)] if mode=='zero_turnover' else [F(3,5),F(2,5)])
            self.assertTrue(all(F(int(x['slack']['numerator']),int(x['slack']['denominator']))>=0 for x in r['constraintReport']))

    def test_singular_zero_risk_and_explicit_regularization(self):
        c=base(); c['market']['covariance']=[['0.04']*2]*2
        self.assertEqual(weights(portfolio_optimiser(c)), [0,1])
        c['market']['covariance']=[['0','0'],['0','0']]
        self.assertEqual(portfolio_optimiser(c)['volatility'],0)
        c['market']['ridge']='0.1'
        self.assertEqual(weights(portfolio_optimiser(c)),[F(1,2),F(1,2)])
        self.assertEqual(portfolio_optimiser(c)['volatility'],0)
        c['market']['ridge']='0'; c['market']['covariance']=[['0','0'],['0','0.09']]
        self.assertEqual(weights(portfolio_optimiser(c)),[1,0])

    def test_infeasibility_is_preserved(self):
        for change in [dict(upper=['0.4','0.4']),dict(lower=['0.7','0.7']),dict(lower=['0.8','0'],groups=[{'id':'g','assetIds':['a'],'maxWeight':'0.5'}])]:
            c=base();c['limits'].update(change)
            self.assertEqual(portfolio_optimiser(c)['computationStatus'],'infeasible')
            self.assertIsNone(portfolio_optimiser(c)['weights'])

    def test_exact_covariance_units_dates_identity_and_invalid_inputs(self):
        mutations=[('covariance', [['0.04','0.2'],['0.2','0.09']]),('covariance',[['-0.000000000001','0'],['0','1']]),
                   ('covariance',[['1','0.1'],['0','1']]),('covariance',[['1']]),('covarianceAssetIds',['b','a']),
                   ('assetIds',['a','a']),('assetCurrencies',['USD','EUR']),('expectedReturns',['NaN','0']),
                   ('expectedReturns',[True,'0']),('expectedReturns',['-1.1','0']),('returnUnit','percent'),
                   ('covarianceUnit','percent_squared'),('covarianceAsOfDate','2026-01-02'),('ridge','-1')]
        for key,value in mutations:
            c=base();c['market'][key]=value
            with self.subTest(key=key,value=value),self.assertRaises(NumericalError): portfolio_optimiser(c)
        c=base();c['market']['covariancePeriod']['endExclusive']='2026-03-01'
        with self.assertRaises(NumericalError):portfolio_optimiser(c)
        c=base();c['limits']['currentWeights']=['0.5','0.4']
        with self.assertRaises(NumericalError):portfolio_optimiser(c)
        c=base();c['capitalMinor']='-1'
        with self.assertRaises(NumericalError):portfolio_optimiser(c)

    def test_four_asset_scope_zero_capital_proof_and_immutability(self):
        c=base();c['capitalMinor']='0'; before=copy.deepcopy(c)
        self.assertTrue(all(x['exposureMinor']['numerator']=='0' for x in portfolio_optimiser(c)['weights']))
        self.assertEqual(c,before)
        c['requestedAssurance']='proof_required';self.assertEqual(portfolio_optimiser(c)['code'],'UNSUPPORTED_CAPABILITY')
        c=base();m=c['market'];m.update(assetIds=list('abcd'),covarianceAssetIds=list('abcd'),assetCurrencies=['USD']*4,expectedReturns=['0']*4,covariance=[['1' if i==j else '0' for j in range(4)] for i in range(4)])
        c['limits'].update(lower=['0']*4,upper=['1']*4)
        self.assertEqual(weights(portfolio_optimiser(c)),[F(1,4)]*4)

    def test_versioned_independent_references(self):
        spec=json.loads(Path(__file__).with_name('reference_studies').joinpath('portfolio-2026-12-03-inputs.json').read_text())
        self.assertGreaterEqual(len(execute(spec)),10)
        self.assertEqual(len(replay('portfolio-2026-12-03')),10)
