"""GF-M01 two-step one-factor/Kalman quarterly-average research bridge.

Not maximum-likelihood EM, GDP temporal aggregation, calibrated intervals,
official data ingestion or an authorized application run. Existing OLS unchanged.
"""
from datetime import date
from fractions import Fraction as F
import math
from statistics import NormalDist

import numpy as np

from .cash import NumericalError, integer
from .forecast_common import choice, number, rows, text, utc
from .macro_nowcast import _target, monthp, months_of, nowcast as legacy_nowcast, quarter, snapshot
from .reference_common import blocked, fields, identity, metadata, ratio

VERSION='macro-factor-bridge-1.0.0'


class Unavailable(ValueError):
    def __init__(self, reason, diagnostics=None):
        self.reason,self.diagnostics=reason,diagnostics or {}


def rendered(value):
    if value is None:
        return None
    if not math.isfinite(float(value)):
        raise NumericalError('NONFINITE_ESTIMATE','factorBridge')
    return text(F(float(value)))


def month_index(period):
    year,month=period
    try:
        date(year,month,1)
    except ValueError as error:
        raise NumericalError('INVALID_PERIOD','month') from error
    return year*12+month-1


def quarter_months(period):
    return [month_index(m) for m in months_of(period)]


def kalman_month(mean, covariance, phi, process_variance, loadings, noise, observed):
    """Three AR lags, sequential scalar observations and Joseph-form covariance.

    None denotes absent evidence. An empty calendar month still advances state.
    Exposed for independent Gaussian-conditioning numerical checks, not a route.
    """
    transition=np.array([[phi,0.,0.],[1.,0.,0.],[0.,1.,0.]])
    mean=transition@mean
    covariance=transition@covariance@transition.T+np.diag([process_variance,0.,0.])
    likelihood=0.;count=0
    for loading,variance,value in zip(loadings,noise,observed):
        if value is None:
            continue
        h=np.array([loading,0.,0.]);innovation=float(value-h@mean)
        error_variance=float(h@covariance@h+variance)
        if not error_variance>0 or not math.isfinite(error_variance):
            raise Unavailable('NONPOSITIVE_FILTER_VARIANCE')
        gain=covariance@h/error_variance
        mean=mean+gain*innovation
        residual=np.eye(3)-np.outer(gain,h)
        covariance=residual@covariance@residual.T+variance*np.outer(gain,gain)
        covariance=(covariance+covariance.T)/2
        likelihood-=.5*(math.log(2*math.pi*error_variance)+innovation**2/error_variance)
        count+=1
    if not np.all(np.isfinite(mean)) or not np.all(np.isfinite(covariance)):
        raise Unavailable('NONFINITE_FILTER_STATE')
    return mean,covariance,likelihood,count


def fit_factor(panel, ids, settings):
    """Observed-cell scaling; deterministic rank-one completion/PCA; bounded AR(1).

    This alternating completion is NOT the likelihood EM algorithm. No current
    target-quarter value or outcome is part of this training-only panel.
    """
    active=[];means=[];scales=[];excluded=[]
    floor=settings['floor']
    for j,name in enumerate(ids):
        visible=panel[:,j][np.isfinite(panel[:,j])]
        reason=('INSUFFICIENT_OBSERVED_TRAINING' if len(visible)<settings['minimumObserved'] else
                'CONSTANT_TRAINING_SERIES' if float(np.std(visible))<=np.finfo(float).eps*max(1.,float(np.max(np.abs(visible)))) else None)
        if reason:
            excluded.append({'id':name,'reason':reason,'observedMonths':len(visible)})
        else:
            active.append(j);means.append(float(np.mean(visible)));scales.append(float(np.std(visible)))
    if not active:
        raise Unavailable('NO_VARIABLE_TRAINING_INDICATORS',{'excludedIndicators':excluded})
    data=(panel[:,active]-means)/scales
    mask=np.isfinite(data);filled=np.where(mask,data,0.)
    difference=None;converged=False
    def leading_vector(matrix):
        _,singular,vectors=np.linalg.svd(matrix,full_matrices=False)
        if len(singular)>1 and singular[0]-singular[1]<=settings['tolerance']*max(1.,singular[0]):
            raise Unavailable('UNIDENTIFIED_SINGLE_FACTOR')
        vector=vectors[0]
        return -vector if vector[np.argmax(np.abs(vector))]<0 else vector
    for iteration in range(1,settings['iterations']+1):
        loading=leading_vector(filled)
        scores=filled@loading
        updated=np.where(mask,data,np.outer(scores,loading))
        difference=float(np.linalg.norm(updated-filled)/max(1.,np.linalg.norm(filled)))
        filled=updated
        if difference<=settings['tolerance']:
            converged=True;break
    if not converged:
        raise Unavailable('FACTOR_COMPLETION_NOT_CONVERGED',{'iterations':iteration,'relativeChange':rendered(difference)})
    #Recompute at the final completed panel, without modifying observed cells.
    loading=leading_vector(filled)
    scores=filled@loading
    denominator=float(scores[:-1]@scores[:-1])
    if denominator<=floor:
        raise Unavailable('DEGENERATE_FACTOR_DYNAMICS')
    unconstrained=float(scores[:-1]@scores[1:]/denominator)
    phi=float(np.clip(unconstrained,-settings['persistence'],settings['persistence']))
    q=max(floor,float(np.mean((scores[1:]-phi*scores[:-1])**2)))
    noise=np.array([max(floor,float(np.mean((data[mask[:,j],j]-loading[j]*scores[mask[:,j]])**2)))
                    for j in range(len(active))])
    return {'ids':[ids[j] for j in active],'means':np.array(means),'scales':np.array(scales),
            'loadings':loading,'phi':phi,'unconstrainedPhi':unconstrained,'q':q,'noise':noise,
            'iterations':iteration,'relativeChange':difference,'excluded':excluded,
            'missingTrainingCells':int(np.sum(~mask))}


def parse(c):
    fields(c,'target indicators releases origin previousOrigin targetPeriod trainingPeriods intervalLevel settings requestedAssurance','factorBridge')
    if isinstance(c['target'],dict) and c['target'].get('annualisationFactor') is not None and type(c['target']['annualisationFactor']) is not int:
        raise NumericalError('INVALID_INTEGER','target.annualisationFactor')
    target=_target(c['target']);indicators=rows(c['indicators'],'indicators',3,1)
    kinds={target['id']:'quarterly'};ids=[]
    for indicator in indicators:
        fields(indicator,'id geography frequency transform','indicators')
        name=identity(indicator['id'],'indicators.id')
        if name in kinds:
            raise NumericalError('DUPLICATE_SERIES','indicators.id')
        if indicator['geography']!=target['geography']:
            raise NumericalError('GEOGRAPHY_MISMATCH','indicators.geography')
        choice(indicator['frequency'],('monthly',),'indicators.frequency')
        choice(indicator['transform'],('level','mom','yoy','diffusion_index'),'indicators.transform')
        kinds[name]='monthly';ids.append(name)
    training=[quarter(q,'trainingPeriods') for q in rows(c['trainingPeriods'],'trainingPeriods',200,4)]
    target_period=quarter(c['targetPeriod'],'targetPeriod')
    target_months=quarter_months(target_period)
    indices=[y*4+q-1 for y,q in training]
    if (indices!=list(range(indices[0],indices[0]+len(indices)))
            or indices[-1]>=target_period[0]*4+target_period[1]-1):
        raise NumericalError('TRAINING_NOT_CONSECUTIVE_BEFORE_TARGET','trainingPeriods')
    first=quarter_months(training[0])[0];last=quarter_months(training[-1])[-1]
    origin=utc(c['origin'],'origin')
    if (origin.year,(origin.month-1)//3+1)!=target_period:
        raise NumericalError('ORIGIN_NOT_IN_TARGET_QUARTER','origin')
    if target_months[-1]-last>24:
        raise NumericalError('TRAINING_TOO_REMOTE','trainingPeriods')
    releases=rows(c['releases'],'releases',5000,1)
    for release in releases:
        fields(release,'seriesId geography period value publishedAt vintage','releases')
        if release['geography']!=target['geography']:
            raise NumericalError('GEOGRAPHY_MISMATCH','releases.geography')
        #Validate real calendar years even for later publications; snapshot checks IDs/order/values.
        if release['seriesId'] not in kinds:
            raise NumericalError('UNDECLARED_SERIES','releases.seriesId')
        reference=(quarter_months(quarter(release['period'],'releases.period'))[-1] if kinds[release['seriesId']]=='quarterly'
                   else month_index(monthp(release['period'],'releases.period')))
        published=utc(release['publishedAt'],'releases.publishedAt')
        if reference>month_index((published.year,published.month)):
            raise NumericalError('REFERENCE_AFTER_PUBLICATION_MONTH','releases.period')
    settings=c['settings']
    fields(settings,'maxImputationIterations tolerance varianceFloor maxPersistence minimumObservedPerIndicator','settings')
    parsed={'iterations':integer(settings['maxImputationIterations'],1,200,'settings.maxImputationIterations'),
            'tolerance':float(number(settings['tolerance'],'settings.tolerance',F(1,10**12),F(1,10))),
            'floor':float(number(settings['varianceFloor'],'settings.varianceFloor',F(1,10**12),F(1,10))),
            'persistence':float(number(settings['maxPersistence'],'settings.maxPersistence',F(1,100),F(999,1000))),
            'minimumObserved':integer(settings['minimumObservedPerIndicator'],3,600,'settings.minimumObservedPerIndicator')}
    level=float(number(c['intervalLevel'],'intervalLevel',F(1,2),F(99,100)))
    previous=None if c['previousOrigin'] is None else utc(c['previousOrigin'],'previousOrigin')
    if previous is not None and (previous>=origin or (previous.year,(previous.month-1)//3+1)!=target_period):
        raise NumericalError('ORIGIN_ORDER','previousOrigin')
    return target,ids,kinds,training,first,last,target_months,origin,previous,level,parsed


def estimate_at(c, parsed, origin):
    target,ids,kinds,training,first,last,target_months,_,_,level,settings=parsed
    frozen,ignored=snapshot(c['releases'],origin,kinds)
    last_release=[(p,v) for (sid,p),v in frozen.items() if sid==target['id'] and p<quarter(c['targetPeriod'],'targetPeriod')]
    benchmark=text(max(last_release)[1][2]) if last_release else None
    panel=np.array([[float(frozen[(sid,(m//12,m%12+1))][2]) if (sid,(m//12,m%12+1)) in frozen else np.nan
                     for sid in ids] for m in range(first,last+1)])
    fit=fit_factor(panel,ids,settings)
    phi,q=fit['phi'],fit['q'];stationary=q/(1-phi**2)
    mean=np.zeros(3);covariance=np.array([[stationary*phi**abs(i-j) for j in range(3)] for i in range(3)])
    historical={};updates=0;current_observations={sid:0 for sid in fit['ids']};loglik=0.
    for month in range(first,target_months[-1]+1):
        values=[]
        for j,sid in enumerate(fit['ids']):
            observation=frozen.get((sid,(month//12,month%12+1)))
            value=None if observation is None else (float(observation[2])-fit['means'][j])/fit['scales'][j]
            values.append(value)
            if month in target_months and observation is not None:
                current_observations[sid]+=1
        mean,covariance,ll,count=kalman_month(mean,covariance,phi,q,fit['loadings'],fit['noise'],values)
        updates+=count;loglik+=ll
        if month%3==2:
            historical[(month//12,month%12//3+1)]=float(np.mean(mean))
    pairs=[];excluded=[]
    for quarter_period in training:
        y=frozen.get((target['id'],quarter_period))
        if y is None:
            excluded.append(f'{quarter_period[0]}Q{quarter_period[1]}')
        else:
            pairs.append((historical[quarter_period],float(y[2])))
    if len(pairs)<4:
        raise Unavailable('INSUFFICIENT_VISIBLE_TRAINING_TARGETS',{'visibleTrainingTargets':len(pairs),'excludedTrainingPeriods':excluded})
    x,y=np.array(pairs).T
    centered=x-np.mean(x);sxx=float(centered@centered)
    if sxx<=settings['floor']:
        raise Unavailable('SINGULAR_QUARTERLY_FACTOR_BRIDGE')
    slope=float(centered@(y-np.mean(y))/sxx);intercept=float(np.mean(y)-slope*np.mean(x))
    residual_variance=max(0.,float(np.sum((y-intercept-slope*x)**2)/(len(y)-2)))
    factor_average=float(np.mean(mean));weights=np.ones(3)/3
    factor_variance=max(0.,float(weights@covariance@weights))
    parameter_term=residual_variance*(1/len(y)+(factor_average-float(np.mean(x)))**2/sxx)
    variance=slope**2*factor_variance+residual_variance+parameter_term
    if not math.isfinite(variance) or variance<=0:
        raise Unavailable('DEGENERATE_PREDICTIVE_VARIANCE')
    point=intercept+slope*factor_average;z=NormalDist().inv_cdf((1+level)/2)
    width=z*math.sqrt(max(0.,variance))
    used=[]
    for (sid,period),value in sorted(frozen.items()):
        relevant=(period in training if sid==target['id'] else first<=month_index(period)<=last)
        if relevant:
            used.append({'seriesId':sid,'period':list(period),'vintage':value[0],
                         'publishedAt':value[1].strftime('%Y-%m-%dT%H:%M:%SZ'),'value':ratio(value[2])})
    training_digest=metadata({'requestedAssurance':'none','selectedTrainingReleases':used},'GF-M01',VERSION)['configurationSha256']
    return {'estimate':point,'lower':point-width,'upper':point+width,'variance':variance,'benchmark':benchmark,
            'frozen':frozen,'diagnostics':{'laterPublicationsIgnored':ignored,'observationUpdates':updates,
             'trainingMonths':len(panel),'missingTrainingCells':fit['missingTrainingCells'],
             'bridgeTrainingQuarters':len(pairs),'excludedTrainingPeriods':excluded,
             'currentQuarterObservedMonths':current_observations,'predictionOnly':sum(current_observations.values())==0,
             'targetAlreadyReleasedAtOrigin':(target['id'],quarter(c['targetPeriod'],'targetPeriod')) in frozen,
             'standardizedIndicatorLogLikelihood':rendered(loglik)},
            'parameters':{'fitMethod':'training_only_rank_one_completion_PCA_then_bounded_AR1_not_likelihood_EM',
             'trainingInformationSha256':training_digest,'means':{sid:rendered(fit['means'][j]) for j,sid in enumerate(fit['ids'])},
             'scales':{sid:rendered(fit['scales'][j]) for j,sid in enumerate(fit['ids'])},
             'loadings':{sid:rendered(fit['loadings'][j]) for j,sid in enumerate(fit['ids'])},
             'idiosyncraticVariances':{sid:rendered(fit['noise'][j]) for j,sid in enumerate(fit['ids'])},
             'phi':rendered(phi),'unconstrainedPhi':rendered(fit['unconstrainedPhi']),
             'processVariance':rendered(q),'completionIterations':fit['iterations'],'excludedIndicators':fit['excluded'],
             'quarterBridge':{'intercept':rendered(intercept),'slope':rendered(slope),'residualVariance':rendered(residual_variance)}},
            'factor':{'quarterAverage':rendered(factor_average),'quarterAverageVariance':rendered(factor_variance),
                      'endQuarterState':[rendered(v) for v in mean],
                      'endQuarterCovariance':[[rendered(v) for v in row] for row in covariance]}}


def factor_nowcast(c):
    fields(c,'target indicators releases origin previousOrigin targetPeriod trainingPeriods intervalLevel settings requestedAssurance','factorBridge')
    meta=metadata(c,'GF-M01',VERSION)
    if c['requestedAssurance']=='proof_required':
        return blocked(meta)
    parsed=parse(c);target=parsed[0]
    frozen,_=snapshot(c['releases'],parsed[7],parsed[2])
    earlier=[(period,value) for (sid,period),value in frozen.items()
             if sid==target['id'] and period<quarter(c['targetPeriod'],'targetPeriod')]
    common={**meta,'target':{**target,'period':c['targetPeriod']},'origin':c['origin'],
            'method':'two_step_one_factor_monthly_AR1_Kalman_quarter_average_bridge',
            'numericPolicy':'NumPy_float64_estimation_12_place_half_even_display_not_exact_arithmetic',
            'benchmark':{'id':'last_release','value':text(max(earlier)[1][2]) if earlier else None},
            'intervalCalibration':'not_established','dataIdentity':'caller_declared_not_authenticated',
            'limitations':['No joint likelihood EM, serial idiosyncratic AR, Mariano-Murasawa GDP-growth aggregation or parameter-uncertainty calibration.',
                          'Quarterly factor average is a learned proxy, not an assertion that GDP growth averages monthly growth.',
                          'Latest as-of training revisions allowed; no target-quarter outcomes in fitting.',
                          'Conditional Gaussian plug-in intervals do not establish coverage; no empirical study scored or official forecast approval.']}
    try:
        now=estimate_at(c,parsed,parsed[7])
    except Unavailable as error:
        return {**common,'computationStatus':'unavailable','unavailableReason':error.reason,
                'estimate':None,'interval':None,'parameters':None,'factor':None,'informationSet':error.diagnostics,'news':None}
    except np.linalg.LinAlgError:
        return {**common,'computationStatus':'unavailable','unavailableReason':'NUMERICAL_FIT_FAILURE',
                'estimate':None,'interval':None,'parameters':None,'factor':None,'informationSet':{},'news':None}
    legacy={k:v for k,v in c.items() if k!='settings'}
    try:
        baseline=legacy_nowcast(legacy)
        bridge={'version':baseline['modelVersion'],'estimate':baseline['estimate'],'status':baseline['computationStatus']}
    except NumericalError as error:
        bridge={'version':'macro-nowcast-1.0.0','estimate':None,'status':'unavailable','reason':error.code}
    news=None
    if parsed[8] is not None:
        try:
            before=estimate_at(c,parsed,parsed[8])
            changed=[{'seriesId':key[0],'period':list(key[1]),'vintage':value[0]}
                     for key,value in now['frozen'].items() if before['frozen'].get(key)!=value]
            news={'previousEstimate':rendered(before['estimate']),'revision':rendered(now['estimate']-before['estimate']),
                  'newlyVisibleOrRevised':changed,'attribution':'total_revision_including_parameter_refit_no_additive_news_claim'}
        except (Unavailable,np.linalg.LinAlgError) as error:
            news={'previousEstimate':None,'revision':None,'reason':getattr(error,'reason','NUMERICAL_FIT_FAILURE')}
    return {**common,'computationStatus':'completed','unavailableReason':None,'estimate':rendered(now['estimate']),
            'interval':{'level':c['intervalLevel'],'lower':rendered(now['lower']),'upper':rendered(now['upper']),
                        'variance':rendered(now['variance']),'method':'conditional_Gaussian_plugin_not_calibrated'},
            'benchmark':{'id':'last_release','value':now['benchmark']},'legacyBridge':bridge,
            'parameters':now['parameters'],'factor':now['factor'],'informationSet':now['diagnostics'],'news':news}
