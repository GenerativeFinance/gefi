"""Independent Gaussian references and as-of invariants; not forecasting performance."""
from copy import deepcopy
from fractions import Fraction as F
import importlib.util
from pathlib import Path
import sys
import unittest

import numpy as np

# Canonical evaluation discovery installs ci/requirements.lock. The separate
# calc package intentionally discovers the stdlib-only quant/tests directly.
ENGINE=Path(__file__).resolve().parents[2]/'services/quant-engine'
sys.path.insert(0,str(ENGINE))
from gefi_quant.cash import NumericalError
from gefi_quant.macro_factor_bridge import factor_nowcast, kalman_month, fit_factor, Unavailable
spec=importlib.util.spec_from_file_location('_macro_reference_fixture',ENGINE/'tests/test_macro_nowcast.py')
fixture=importlib.util.module_from_spec(spec);spec.loader.exec_module(fixture)
config,rel=fixture.config,fixture.rel


def request():
    c=config()
    c['settings']={'maxImputationIterations':100,'tolerance':'0.00000001',
                   'varianceFloor':'0.00000001','maxPersistence':'0.98','minimumObservedPerIndicator':6}
    return c


class MacroFactorBridge(unittest.TestCase):
    def test_full_scalar_bridge_against_independent_exact_rational_reference(self):
        #Work in unstandardized u=x-2.5, avoiding the irrational PCA scale.
        #Known observed training x=1,1,1,2,2,2,3,3,3,4,4,4. Scalar loading=1.
        training=[F(x)-F(5,2) for x in [1,1,1,2,2,2,3,3,3,4,4,4]]
        phi=sum(a*b for a,b in zip(training,training[1:]))/sum(a*a for a in training[:-1])
        self.assertEqual(phi,F(15,17))
        q=sum((b-phi*a)**2 for a,b in zip(training,training[1:]))/11
        noise=F(1,10**8)*F(5,4) #standardized noise floor converted to raw units.
        m=[F(0)]*3
        p=[[q/(1-phi**2)*phi**abs(i-j) for j in range(3)] for i in range(3)]
        quarter_means=[]
        for index,observation in enumerate(training+[F(5,2),F(7,2),None]):
            m=[phi*m[0],m[0],m[1]]
            p=[[phi**2*p[0][0]+q,phi*p[0][0],phi*p[0][1]],
               [phi*p[0][0],p[0][0],p[0][1]],
               [phi*p[1][0],p[1][0],p[1][1]]]
            if observation is not None:
                error=observation-m[0];variance=p[0][0]+noise
                m=[m[i]+p[i][0]*error/variance for i in range(3)]
                #Exact Gaussian conditioning, independent of production's Joseph update.
                p=[[p[i][j]-p[i][0]*p[0][j]/variance for j in range(3)] for i in range(3)]
            if index<12 and index%3==2:
                quarter_means.append(sum(m)/3)
        labels=list(map(F,[3,5,8,9]));xmean=sum(quarter_means)/4;ymean=sum(labels)/4
        sxx=sum((x-xmean)**2 for x in quarter_means)
        b=sum((x-xmean)*(y-ymean) for x,y in zip(quarter_means,labels))/sxx
        a=ymean-b*xmean;current=sum(m)/3
        residual=sum((y-a-b*x)**2 for x,y in zip(quarter_means,labels))/2
        expected=a+b*current
        uncertainty=b*b*sum(sum(row) for row in p)/9+residual*(1+F(1,4)+(current-xmean)**2/sxx)
        out=factor_nowcast(request())
        self.assertLess(abs(F(out['estimate'])-expected),F(1,10**10))
        self.assertLess(abs(F(out['interval']['variance'])-uncertainty),F(1,10**10))

    def test_filter_against_independent_dense_gaussian_conditioning(self):
        phi=.5;q=.75
        prior=np.array([[phi**abs(i-j) for j in range(3)] for i in range(3)])
        mean=np.zeros(3);cov=prior.copy()
        mean,cov,_,_=kalman_month(mean,cov,phi,q,[1.],[1.],[1.])
        self.assertAlmostEqual(mean[0],.5,places=14)
        self.assertAlmostEqual(cov[0,0],.5,places=14)
        mean,cov,_,_=kalman_month(mean,cov,phi,q,[1.],[1.],[2.])
        #Independent batch posterior of [f2,f1,f0] given y=[f1+e1,f2+e2], e~N(0,I).
        h=np.array([[0.,1.,0.],[1.,0.,0.]])
        innovation=h@prior@h.T+np.eye(2)
        expected_mean=prior@h.T@np.linalg.solve(innovation,np.array([1.,2.]))
        expected_cov=prior-prior@h.T@np.linalg.solve(innovation,h@prior)
        np.testing.assert_allclose(mean,expected_mean,atol=1e-14,rtol=0)
        np.testing.assert_allclose(cov,expected_cov,atol=1e-14,rtol=0)
        self.assertAlmostEqual(mean[0],float(F(16,15)),places=14)
        self.assertAlmostEqual(np.mean(mean),float(F(13,18)),places=14)
        self.assertGreaterEqual(float(np.min(np.linalg.eigvalsh(cov))),0)

    def test_missing_calendar_month_advances_ar_state_without_fake_update(self):
        mean=np.array([2.,1.,.5]);cov=np.eye(3)
        new,p,likelihood,count=kalman_month(mean,cov,.5,.75,[1.],[1.],[None])
        np.testing.assert_array_equal(new,[1.,2.,1.])
        self.assertEqual((count,likelihood),(0,0))
        self.assertEqual(p[0,0],1.)
        self.assertGreaterEqual(float(np.min(np.linalg.eigvalsh(p))),0)

    def test_multivariate_updates_match_batch_posterior_in_either_order(self):
        phi=-.5;q=.75
        prior=np.array([[phi**abs(i-j) for j in range(3)] for i in range(3)])
        h=np.array([[1.,0.,0.],[-2.,0.,0.]])
        r=np.diag([.5,2.]);values=np.array([.7,-1.2])
        expected=prior@h.T@np.linalg.solve(h@prior@h.T+r,values)
        expected_cov=prior-prior@h.T@np.linalg.solve(h@prior@h.T+r,h@prior)
        for indices in ([0,1],[1,0]):
            m,p,_,count=kalman_month(np.zeros(3),prior,phi,q,
                                    h[indices,0],np.diag(r)[indices],values[indices])
            np.testing.assert_allclose(m,expected,rtol=0,atol=1e-14)
            np.testing.assert_allclose(p,expected_cov,rtol=0,atol=1e-14)
            self.assertEqual(count,2)

    def test_actual_target_transform_benchmarks_and_input_immutability(self):
        c=request();before=deepcopy(c);out=factor_nowcast(c)
        self.assertEqual(c,before)
        self.assertEqual(out['computationStatus'],'completed')
        self.assertEqual(out['modelVersion'],'macro-factor-bridge-1.0.0')
        self.assertEqual(out['benchmark']['value'],'9.000000000000')
        self.assertEqual(out['legacyBridge']['estimate'],'12.550000000000')
        self.assertEqual(out['target']['transform'],'qoq_saar')
        self.assertEqual(out['target']['unit'],'percent')
        self.assertEqual(out['parameters']['means'],{'ism':'2.500000000000'})
        self.assertEqual(out['informationSet']['currentQuarterObservedMonths'],{'ism':2})
        self.assertFalse(out['informationSet']['predictionOnly'])
        self.assertEqual(out['intervalCalibration'],'not_established')
        self.assertEqual(out['experimentStatus'],'not_run')
        self.assertLessEqual(F(out['interval']['lower']),F(out['estimate']))
        self.assertGreaterEqual(F(out['interval']['upper']),F(out['estimate']))

    def test_current_quarter_never_fits_scaling_loadings_ar_or_bridge(self):
        c=request();before=factor_nowcast(c)
        for r in c['releases']:
            if r['seriesId']=='ism' and r['period'].startswith('2024'):
                r['value']='100'
        after=factor_nowcast(c)
        self.assertEqual(before['parameters'],after['parameters'])
        self.assertNotEqual(before['estimate'],after['estimate'])

    def test_later_publications_change_no_forecast_or_fitted_parameter(self):
        c=request();before=factor_nowcast(c)
        c['releases'].append(rel('ism','2023-01',999,'2025-01-01T00:00:00Z',2))
        after=factor_nowcast(c)
        for key in ('estimate','interval','parameters','factor','benchmark','legacyBridge','news'):
            self.assertEqual(before[key],after[key],key)
        self.assertEqual(after['informationSet']['laterPublicationsIgnored'],before['informationSet']['laterPublicationsIgnored']+1)
        self.assertNotEqual(before['configurationSha256'],after['configurationSha256'])

    def test_newly_available_revision_changes_only_after_release(self):
        c=request();old=factor_nowcast(c)
        c['releases'].append(rel('ism','2023-01',2,'2024-02-20T00:00:00Z',2))
        self.assertEqual(factor_nowcast(c)['parameters'],old['parameters'])
        c['origin']='2024-02-25T00:00:00Z'
        revised=factor_nowcast(c)
        self.assertNotEqual(revised['parameters']['trainingInformationSha256'],old['parameters']['trainingInformationSha256'])
        self.assertNotEqual(revised['parameters']['means'],old['parameters']['means'])

    def test_target_quarter_outcome_is_never_a_training_label(self):
        c=request();c['origin']='2024-03-20T00:00:00Z'
        before=factor_nowcast(c)
        c['releases'].append(rel('gdp','2024Q1',999,'2024-03-15T00:00:00Z'))
        after=factor_nowcast(c)
        self.assertEqual(after['estimate'],before['estimate'])
        self.assertEqual(after['parameters'],before['parameters'])
        self.assertTrue(after['informationSet']['targetAlreadyReleasedAtOrigin'])

    def test_prediction_without_current_data_is_labelled_model_only(self):
        c=request();c['previousOrigin']=None
        c['releases']=[r for r in c['releases'] if r['seriesId']!='ism' or not r['period'].startswith('2024')]
        out=factor_nowcast(c)
        self.assertEqual(out['computationStatus'],'completed')
        self.assertTrue(out['informationSet']['predictionOnly'])
        self.assertEqual(out['informationSet']['currentQuarterObservedMonths'],{'ism':0})
        self.assertEqual(out['legacyBridge']['status'],'unavailable')
        self.assertIsNone(out['legacyBridge']['estimate'])

    def test_ragged_multivariate_training_and_missing_current_indicator(self):
        c=request();c['indicators'].append({'id':'second','geography':'US','frequency':'monthly','transform':'level'})
        for r in list(c['releases']):
            if r['seriesId']=='ism' and (not r['period'].startswith('2024')) and not r['period'].endswith('-02'):
                row={**r,'seriesId':'second','value':str(F(r['value'])*2)}
                c['releases'].append(row)
        c['settings']['maxImputationIterations']=200
        out=factor_nowcast(c)
        self.assertEqual(out['computationStatus'],'completed')
        self.assertGreater(out['informationSet']['missingTrainingCells'],0)
        self.assertEqual(out['informationSet']['currentQuarterObservedMonths']['second'],0)
        self.assertEqual(set(out['parameters']['loadings']),{'ism','second'})
        np.testing.assert_allclose(np.array(out['factor']['endQuarterCovariance'],dtype=float),
                                   np.array(out['factor']['endQuarterCovariance'],dtype=float).T,atol=1e-12)

    def test_constant_training_and_invisible_targets_are_unavailable(self):
        c=request()
        for r in c['releases']:
            if r['seriesId']=='ism' and r['period'].startswith('2023'):
                r['value']='1'
        out=factor_nowcast(c)
        self.assertEqual(out['unavailableReason'],'NO_VARIABLE_TRAINING_INDICATORS')
        self.assertIsNone(out['estimate']);self.assertIsNone(out['interval'])
        c=request();c['releases']=[r for r in c['releases'] if r['seriesId']!='gdp' or r['period']!='2023Q3']
        out=factor_nowcast(c)
        self.assertEqual(out['unavailableReason'],'INSUFFICIENT_VISIBLE_TRAINING_TARGETS')
        self.assertIsNone(out['parameters'])
        c=request()
        for row in c['releases']:
            if row['seriesId']=='gdp':
                row['value']='9'
        out=factor_nowcast(c)
        self.assertEqual(out['unavailableReason'],'DEGENERATE_PREDICTIVE_VARIANCE')
        self.assertIsNone(out['interval'])

    def test_nonconvergent_completion_is_explicitly_unavailable(self):
        panel=np.array([[1.,np.nan],[2.,4.],[3.,6.],[4.,8.],[5.,10.],[6.,12.]])
        settings={'iterations':1,'tolerance':1e-12,'floor':1e-8,'minimumObserved':3,'persistence':.98}
        with self.assertRaises(Unavailable) as error:
            fit_factor(panel,['A','B'],settings)
        self.assertEqual(error.exception.reason,'FACTOR_COMPLETION_NOT_CONVERGED')
        self.assertEqual(error.exception.diagnostics['iterations'],1)

    def test_equal_leading_singular_values_do_not_pick_an_arbitrary_factor(self):
        panel=np.array([[-1.,-1.],[-1.,1.],[1.,-1.],[1.,1.]])
        settings={'iterations':20,'tolerance':1e-8,'floor':1e-8,'minimumObserved':3,'persistence':.98}
        with self.assertRaises(Unavailable) as error:
            fit_factor(panel,['A','B'],settings)
        self.assertEqual(error.exception.reason,'UNIDENTIFIED_SINGLE_FACTOR')

    def test_calendar_geography_annualisation_and_asof_refusals(self):
        cases=[]
        c=request();c['releases'][0]['geography']='EA';cases.append((c,'GEOGRAPHY_MISMATCH'))
        c=request();c['releases'][0]['period']='0000-01';cases.append((c,'INVALID_PERIOD'))
        c=request();c['target']['annualisationFactor']=1;cases.append((c,'INCONSISTENT_ANNUALISATION'))
        c=request();c['target'].update(transform='qoq',annualisationFactor=True,compounding='none');cases.append((c,'INVALID_INTEGER'))
        c=request();c['origin']='2024-04-01T00:00:00Z';cases.append((c,'ORIGIN_NOT_IN_TARGET_QUARTER'))
        c=request();c['releases'].append(deepcopy(c['releases'][0]));cases.append((c,'DUPLICATE_VINTAGE'))
        c=request();c['trainingPeriods'][1]='2023Q4';cases.append((c,'TRAINING_NOT_CONSECUTIVE_BEFORE_TARGET'))
        c=request();c['releases'][0]['period']='2025-01';cases.append((c,'REFERENCE_AFTER_PUBLICATION_MONTH'))
        for c,code in cases:
            with self.subTest(code=code),self.assertRaises(NumericalError) as error:
                factor_nowcast(c)
            self.assertEqual(error.exception.code,code)

    def test_proof_refusal_and_repeatability(self):
        c=request();self.assertEqual(factor_nowcast(c),factor_nowcast(c))
        c['requestedAssurance']='proof_required'
        out=factor_nowcast(c)
        self.assertEqual((out['computationStatus'],out['code'],out['assurance']),
                         ('blocked','UNSUPPORTED_CAPABILITY','unsupported_complete_workload'))


if __name__=='__main__':
    unittest.main()
