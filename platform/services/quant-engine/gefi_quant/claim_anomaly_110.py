"""GF-M12 claim-image anomaly screening, with the decision authority stated on every computed output.

claim-anomaly-1.1.0 is claim-anomaly-1.0.0 (gefi_quant.claim_anomaly, left unchanged) with one change:
check_split_leakage and evaluate_screening now carry decisionAuthority human_investigator, as
screen_claims already did. In 1.0.0 the field is absent from those two outputs, so a reader of either
cannot see from the output itself who decides (#125). Every other value is 1.0.0's: the same inputs are
validated and refused in the same order, and no rule, metric or status changes. The field records who
decides; it does not mean any screening or evaluation result is a decision.
"""
from . import claim_anomaly as v100
from .reference_common import metadata

VERSION = 'claim-anomaly-1.1.0'
DECISION_AUTHORITY = 'human_investigator'


def _restamp(c, out, state_authority):
    out.update(metadata(c, 'GF-M12', VERSION))  # 1.0.0 already validated c; the digest does not depend on version
    if state_authority and out['computationStatus'] != 'blocked':
        out['decisionAuthority'] = DECISION_AUTHORITY
    return out


def screen_claims(c):
    """1.0.0's screening and referral queue; decisionAuthority was already stated."""
    return _restamp(c, v100.screen_claims(c), False)


def check_split_leakage(c):
    """1.0.0's train/test leakage guard, with decisionAuthority stated."""
    return _restamp(c, v100.check_split_leakage(c), True)


def evaluate_screening(c):
    """1.0.0's retrieval and referral metrics, with decisionAuthority stated."""
    return _restamp(c, v100.evaluate_screening(c), True)
