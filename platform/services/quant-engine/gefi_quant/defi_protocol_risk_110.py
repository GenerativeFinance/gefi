"""GF-M87 DeFi protocol risk dimensions, version 1.1.0.

Version 1.0.0 leaves the smart contract dimension out of the overall tier when
any deployed contract has no assessment. An open critical finding on another
contract then disappears, and the protocol can be rated low. Here the overall
tier is never better than the worst finding already known. Everything else is
version 1.0.0, which stays unchanged.
"""
from .defi_protocol_risk import defi_protocol_risk as version_100, worst

VERSION = 'defi-protocol-risk-1.1.0'
POLICY = 'weighted_tier_points_over_resolved_dimensions_with_worst_known_tier_floor'


def known_tier(assessments):
    """Worst open finding in assessments of the deployed code; None when there is none."""
    rows = [a['openFindings'] for a in assessments if a['status'] in ('current', 'stale')]
    for finding, tier in (('critical', 'critical'), ('high', 'high'), ('medium', 'elevated')):
        if any(r[finding] for r in rows):
            return tier
    return None


def defi_protocol_risk(c):
    result = {**version_100(c), 'modelVersion': VERSION}
    if result['computationStatus'] == 'blocked':
        return result
    composite = result['composite'] = {**result['composite'], 'policy': POLICY}
    contracts = result['dimensions']['smart_contract']
    known = known_tier(contracts['assessments']) if contracts['tier'] == 'unresolved' else None
    result['dimensions']['smart_contract'] = {**contracts, 'knownFindingTier': known}
    if known is not None:
        tier = worst([known] + ([composite['tier']] if composite['tier'] else []))
        composite.update(tier=tier, criticalFloorApplied=tier == 'critical')
    return result
