"""Input-bound review of credit-oracle-1.0.0 reasons, evidence and candidates.

No fitting, borrower scoring call, historical holdout access or credit decision.
Consumes the accepted omission-only profile. Optional-null normalization belongs
to the separately versioned profile in #758, not to this reader.
"""
from copy import deepcopy
from decimal import Decimal, DecimalException, ROUND_HALF_EVEN, localcontext
from fractions import Fraction
from hashlib import sha256
import json

from .cash import NumericalError, day, format_money
from .credit_oracle import _component, _scorecard
from .forecast_common import number
from .reference_common import fields, identity, metadata

VERSION = 'credit-decision-review-1.0.0'


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


def _decimal(value):
    value = Fraction(value)
    return Decimal(value.numerator)/Decimal(value.denominator)


def _text(value):
    if value is None:
        return None
    rounded = _decimal(value).quantize(Decimal('0.000000000001'), rounding=ROUND_HALF_EVEN)
    return format(abs(rounded) if rounded == 0 else rounded, 'f')


def _ratio(value):
    if value is None:
        return None
    value = Fraction(value)
    return {'numerator':str(value.numerator),'denominator':str(value.denominator)}


def _exact(actual, expected):
    if type(actual) is not type(expected):
        return False
    if isinstance(expected, dict):
        return actual.keys() == expected.keys() and all(_exact(actual[k], v) for k,v in expected.items())
    if isinstance(expected, list):
        return len(actual) == len(expected) and all(_exact(a,b) for a,b in zip(actual,expected))
    return actual == expected


def build_credit_review(expected_input, score):
    """Reconcile a supplied result to its independent expected configuration.

    Invalid/unsupported input raises NumericalError. A substituted/malformed score
    returns failed checks and no review. Source IDs are caller assertions, not
    source authentication. Passing conformance grants no approval or authority.
    """
    with localcontext() as context:
        context.prec = 70
        return _build(expected_input, score)


def _build(c, score):
    fields(c, 'scorecard applicant currency minorDigits lgd ead policy requestedAssurance', 'creditReviewInput')
    if c['requestedAssurance'] != 'none':
        raise NumericalError('UNSUPPORTED_REVIEW_PROFILE', 'requestedAssurance')
    if len(json.dumps(c, allow_nan=False)) > 1_048_576:
        raise NumericalError('REVIEW_INPUT_LIMIT', 'input')
    format_money('0', c['currency'], c['minorDigits'])
    intercept, features = _scorecard(c['scorecard'])
    applicant, policy = c['applicant'], c['policy']
    fields(applicant, 'id lenderId decisionDate features', 'applicant')
    identity(applicant['id']); identity(applicant['lenderId'])
    decision = day(applicant['decisionDate'], 'applicant.decisionDate')
    names = {f[0] for f in features}
    if not isinstance(applicant['features'], dict) or set(applicant['features'])-names:
        raise NumericalError('UNDECLARED_FEATURE', 'applicant.features')
    fields(policy, 'approveBelowPd declineAtOrAbovePd thinFileFeature thinFileMinimum', 'policy')
    approve = number(policy['approveBelowPd'], 'approveBelowPd', 0, 1)
    decline = number(policy['declineAtOrAbovePd'], 'declineAtOrAbovePd', 0, 1)
    if approve > decline:
        raise NumericalError('POLICY_ORDER', 'policy')
    thin = policy['thinFileFeature']
    if thin is not None and thin not in names:
        raise NumericalError('UNDECLARED_FEATURE', 'policy.thinFileFeature')
    minimum = number(policy['thinFileMinimum'], 'thinFileMinimum', 0)
    lgd, ead = _component(c['lgd'], 'lgd', 'ratio'), _component(c['ead'], 'ead', 'amount')
    if ead < 0:
        raise NumericalError('NEGATIVE_DOMAIN', 'ead')
    z, baseline, relative_sum = intercept, intercept, Fraction(0)
    missing, evidence, provenance, adverse = [], [], {}, []
    for name, coefficient, reference, required in features:
        present = name in applicant['features']
        obs = applicant['features'].get(name)
        if present and obs is None:
            raise NumericalError('NULL_OBSERVATION_REQUIRES_SEPARATE_PROFILE', 'applicant.features.'+name)
        observed = obs is not None
        if observed:
            fields(obs, 'value observedAt sourceId', 'applicant.features.'+name)
            if day(obs['observedAt'], 'applicant.features.'+name+'.observedAt') > decision:
                raise NumericalError('FEATURE_AFTER_DECISION', 'applicant.features.'+name)
            identity(obs['sourceId'])
            value = number(obs['value'], 'applicant.features.'+name+'.value')
            term, relative = coefficient*value, coefficient*(value-reference)
            z += term; relative_sum += relative
            provenance[name] = {'status':'observed','observedAt':obs['observedAt'],'sourceId':obs['sourceId']}
            if relative > 0:
                adverse.append((relative, name))
            state, message = 'supplied_observation', 'An observation was supplied; its source and date are caller assertions.'
        elif required:
            missing.append(name); value = term = relative = None
            provenance[name] = {'status':'missing_required'}
            state, message = 'missing_required', 'No observation was supplied. The score is unavailable and requires manual escalation.'
        else:
            value, term, relative = reference, coefficient*reference, Fraction(0)
            z += term
            provenance[name] = {'status':'missing_reference_imputed'}
            state, message = 'declared_reference_imputed', 'No observation was supplied. The declared reference was used for computation.'
        baseline += coefficient*reference
        evidence.append({'feature':name,'required':required,'evidenceState':state,
                         'observedValue':obs['value'] if observed else None,
                         'observedAt':obs['observedAt'] if observed else None,'sourceId':obs['sourceId'] if observed else None,
                         'declaredReference':_text(reference),'coefficient':_text(coefficient),
                         'valueUsed':_text(value),'scoreTermLogOdds':_text(term),
                         'relativeContributionLogOdds':_text(relative),
                         'exactTerms':{'coefficient':_ratio(coefficient),'reference':_ratio(reference),'valueUsed':_ratio(value),
                                       'scoreTermLogOdds':_ratio(term),'relativeContributionLogOdds':_ratio(relative)},'message':message})
    thin_obs = applicant['features'].get(thin) if thin else None
    thin_file = thin is not None and (thin_obs is None or number(thin_obs['value'], 'thinFile') < minimum)
    try:
        if missing:
            pd = loss = None
        else:
            # Independent high-precision exponential, not credit_oracle.logistic.
            pd = Decimal(1)/(Decimal(1)+(-_decimal(z)).exp())
            loss = int((pd*_decimal(lgd)*_decimal(ead)).quantize(Decimal(1), rounding=ROUND_HALF_EVEN))
    except DecimalException as error:
        raise NumericalError('UNSUPPORTED_REVIEW_NUMERICS', 'scorecard') from error
    escalations = (['MISSING_REQUIRED_FEATURE'] if missing else [])+(['THIN_FILE'] if thin_file else [])
    if pd is not None and _decimal(approve) <= pd < _decimal(decline):
        escalations.append('GREY_BAND_PD')
    candidate = 'manual_escalation' if escalations else 'approve_candidate' if pd < _decimal(approve) else 'decline_candidate'
    ranked = sorted(adverse, key=lambda row:(-row[0],row[1]))
    reasons = [{'feature':name,'logOddsContribution':_text(value)} for value,name in ranked[:4]]
    meta = metadata(c, 'GF-M06', 'credit-oracle-1.0.0')
    # Legacy assurance/limitations are preserved in the score artifact digest but
    # are not interpreted or elevated to a capability claim by this review.
    expected = {k:v for k,v in meta.items() if k != 'assurance'}
    expected.update(computationStatus='unavailable' if missing else 'completed',
                    scorecard={k:c['scorecard'][k] for k in ('id','version','horizonMonths','defaultDefinition')},
                    applicantId=applicant['id'],lenderId=applicant['lenderId'],decisionDate=applicant['decisionDate'],
                    probabilityOfDefault=_text(pd),logOdds=None if missing else _text(z),
                    lossGivenDefault={'value':_text(lgd),'status':c['lgd']['status'],'sourceId':c['lgd']['sourceId']},
                    exposureAtDefault={'amountMinor':str(int(ead)),'status':c['ead']['status'],'sourceId':c['ead']['sourceId']},
                    expectedLossMinor=None if loss is None else str(loss),currency=c['currency'],reasonCodes=reasons,
                    missingRequired=missing,featureProvenance=provenance,policyCandidate=candidate,escalations=escalations,
                    recommendationStatus='reviewer_decision_required')
    checks = []
    def check(path, actual, wanted):
        checks.append({'path':path,'expected':wanted,'observed':actual,
                       'matches':_exact(actual,wanted)})
    try:
        if len(json.dumps(score, allow_nan=False)) > 1_048_576:
            raise ValueError('score too large')
        if not isinstance(score,dict):
            raise TypeError('score must be an object')
        check('unexpectedFields',sorted(set(score)-set(expected)-{'assurance','limitations'}),[])
        for key,value in expected.items():
            check(key,score.get(key),value)
            if key not in score:
                check(key+'.present',False,True)
        artifact = digest(score)
    except (TypeError, ValueError, RecursionError):
        check('finiteBoundedScore','invalid','valid');artifact = None
    failed = [check['path'] for check in checks if not check['matches']]
    review = None
    if not failed:
        by_name = {f['feature']:f for f in evidence}
        supported = [{'feature':r['feature'],'relativeLogOdds':r['logOddsContribution'],
                      'evidence':deepcopy(by_name[r['feature']]),
                      'methodLabel':'Relative log-odds contribution',
                      'explanation':f"Supplied {r['feature']}={by_name[r['feature']]['observedValue']} is compared with declared reference {by_name[r['feature']]['declaredReference']}; its relative contribution is +{r['logOddsContribution']} log-odds."+
                                    (' This is a partial contribution; the complete score is unavailable.' if missing else ''),
                      'scope':'partial_contribution_only_score_unavailable' if missing else 'positive_contribution_against_declared_reference'} for r in reasons]
        review = {'inputSha256':digest(c),'scoreArtifactSha256':artifact,'scorecardSha256':digest(c['scorecard']),
                  'policySha256':digest(policy),'producerVersion':'credit-oracle-1.0.0','scorecard':deepcopy(expected['scorecard']),
                  'applicantId':applicant['id'],'lenderId':applicant['lenderId'],'decisionDate':applicant['decisionDate'],
                  'score':{k:deepcopy(expected[k]) for k in ('computationStatus','probabilityOfDefault','logOdds','lossGivenDefault','exposureAtDefault','expectedLossMinor','currency')},
                  'minorDigits':c['minorDigits'],'featureEvidence':evidence,'supportedReasons':supported,
                  'reasonMethod':'positive_coefficient_times_observation_minus_reference_not_shap_or_causal',
                  'reasonDisplay':{'limit':4,'totalPositiveContributions':len(ranked),'undisplayedCount':max(0,len(ranked)-4)},
                  'scoreReconciliation':{'declaredReferenceLogOdds':_text(baseline),'observedRelativeContributionSum':_text(relative_sum),
                                         'complete':not missing,'reconstructedLogOdds':None if missing else _text(z),
                                         'exactTerms':{'declaredReferenceLogOdds':_ratio(baseline),'observedRelativeContributionSum':_ratio(relative_sum),
                                                       'reconstructedLogOdds':None if missing else _ratio(z)},
                                         'scope':'Baseline is a declared-reference score, not observed borrower evidence; all favorable and undisplayed terms retained in featureEvidence.'},
                  'missingRequired':missing,'manualEscalations':escalations,'policyCandidate':candidate,
                  'policyRule':{'approve':'pd_strictly_below_approveBelowPd','grey':'approveBelowPd_inclusive_declineAtOrAbovePd_exclusive',
                                'decline':'pd_at_or_above_declineAtOrAbovePd','thresholds':deepcopy(policy),'comparison':'unrounded_probability'},
                  'reviewerDecision':{'status':'required_not_recorded','approved':None},
                  'individualProbabilityInterval':{'status':'unavailable','reason':'not_supplied_by_this_scoring_profile'},
                  'limitations':['Synthetic reason-fidelity conformance is not empirical calibration, fairness or a credit decision.',
                                 'Reason codes are relative log-odds contributions, not SHAP, causal effects or a legal adverse-action notice.',
                                 'Missing/reference-imputed features are not observations. Supplied observation sources are not independently authenticated.',
                                 'The original retained synthetic calibration result remains inconclusive; no final cohort was rescored.',
                                 'Current source rights, model activation, authorized result/receipt binding and reviewer authority remain service gates.']}
    return {'version':VERSION,'validationStatus':'failed' if failed else 'passed','checks':checks,'failedChecks':failed,'review':review}
