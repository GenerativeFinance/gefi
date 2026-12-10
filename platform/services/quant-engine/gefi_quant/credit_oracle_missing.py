"""Explicit optional null/absent equivalence over the accepted logistic scorecard."""
from copy import deepcopy
from .cash import NumericalError
from .credit_oracle import VERSION as UPSTREAM_VERSION,_scorecard,score_borrower
from .reference_common import fields,metadata

VERSION='credit-oracle-missing-1.0.0'


def score_borrower_consistent_missing(c):
    fields(c,'scorecard applicant currency minorDigits lgd ead policy requestedAssurance','creditOracleMissing')
    if c['requestedAssurance']!='none':raise NumericalError('NUMERICAL_MODE_ONLY','requestedAssurance')
    _,features=_scorecard(c['scorecard'])
    fields(c['applicant'],'id lenderId decisionDate features','applicant')
    observations=c['applicant']['features']
    if not isinstance(observations,dict) or set(observations)-{n for n,*_ in features}:
        raise NumericalError('UNDECLARED_FEATURE','applicant.features')
    normalized=deepcopy(c);removed=[]
    for name,coefficient,reference,required in features:
        if not required and name in observations and observations[name] is None:
            del normalized['applicant']['features'][name];removed.append(name)
    out=score_borrower(normalized)
    # The accepted scorer binds its normalized computation; this new profile
    # additionally binds the ORIGINAL submitted input and exposes both hashes.
    normalized_digest=out['configurationSha256']
    out.update(metadata(c,'GF-M06',VERSION))
    out.update(upstreamModelVersion=UPSTREAM_VERSION,experimentScope='unregistered_missingness_controls_supplement',
        missingnessPolicy='optional_null_equivalent_to_absence_at_declared_reference',
        normalization={'optionalNullToAbsent':sorted(removed),'computationInputSha256':normalized_digest})
    return out
