"""GF-M12 localisation quality and perceptual-hash robustness, with the decision authority stated on both.

claim-image-eval-1.1.0 is claim-image-eval-1.0.0 (gefi_quant.claim_image_eval, left unchanged) with one
change: evaluate_hash_robustness now carries decisionAuthority human_investigator, as
evaluate_localisation already did (#125). Every other value is 1.0.0's; slice 1 (claim-anomaly-1.0.0)
is still reused unchanged. The field records who decides; an evaluation result is not a decision.
"""
from . import claim_image_eval as v100
from .reference_common import metadata

VERSION = 'claim-image-eval-1.1.0'
DECISION_AUTHORITY = 'human_investigator'


def _restamp(c, out, state_authority):
    out.update(metadata(c, v100.MODEL, VERSION))  # 1.0.0 already validated c; the digest does not depend on version
    if state_authority and out['computationStatus'] != 'blocked':
        out['decisionAuthority'] = DECISION_AUTHORITY
    return out


def evaluate_localisation(c):
    """1.0.0's localisation evaluation; decisionAuthority was already stated."""
    return _restamp(c, v100.evaluate_localisation(c), False)


def evaluate_hash_robustness(c):
    """1.0.0's hash-robustness evaluation, with decisionAuthority stated."""
    return _restamp(c, v100.evaluate_hash_robustness(c), True)
