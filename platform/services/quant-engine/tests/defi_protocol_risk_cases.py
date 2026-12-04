"""Synthetic GF-M87 protocol evidence with hand-derived dimension tiers (no producer output copied)."""
import copy

A1, A2 = '0x' + 'a1' * 20, '0x' + 'a2' * 20
H1, H2, H3, H4 = ('1' * 64, '2' * 64, '3' * 64, '4' * 64)


def assessment(aid, kind, completed, scope, critical=0, high=0, medium=0):
    return dict(assessmentId=aid, kind=kind, reviewerId='reviewer-' + aid, completedOn=completed,
                scope=[dict(address=a, codeHash=h) for a, h in scope],
                openFindings=dict(critical=critical, high=high, medium=medium), sourceId='report-' + aid)


def config():
    return copy.deepcopy(dict(
        protocolId='lending-x', chain='ethereum', asOfDate='2026-12-01',
        contracts=[dict(address=A1, role='pool', codeHash=H2), dict(address=A2, role='oracle_adapter', codeHash=H3)],
        assessments=[
            assessment('AU1', 'external_audit', '2026-03-01', [(A1, H1), (A2, H3)]),
            assessment('AU2', 'external_audit', '2026-07-01', [(A1, H2)], high=1, medium=2),
            assessment('IR1', 'internal_review', '2025-01-01', [(A2, H3)]),
        ],
        upgrades=[dict(address=A1, fromCodeHash=H1, toCodeHash=H2, executedOn='2026-06-01', sourceId='chain-log-1')],
        governance=dict(upgradeability='timelock_multisig', timelockSeconds=172800, multisigThreshold=3, multisigSigners=5,
                        pauseAuthority=True, sourceId='gov-docs'),
        oracle=dict(design='twap', twapSeconds=900, independentSources=1, stalenessGuard=True, sourceId='oracle-docs'),
        incidents=[
            dict(incidentId='INC1', date='2026-02-01', kind='exploit', lossMinor='1000000', recoveredMinor='400000',
                 rootCauseFixed=True, sourceId='postmortem-1'),
            dict(incidentId='INC2', date='2024-01-01', kind='outage', lossMinor='0', recoveredMinor='0',
                 rootCauseFixed=True, sourceId='status-page'),
        ],
        dependencies=[dict(dependencyId='feed', kind='oracle', exposureMinor='600'),
                      dict(dependencyId='bridge', kind='bridge', exposureMinor='300'),
                      dict(dependencyId='stable', kind='stablecoin', exposureMinor='100')],
        stress=dict(currency='USD', minorDigits=2, tvlMinor='10000000',
                    positions=[dict(positionId='P1', collateralUnits='100', collateralPriceMinor='2000', debtMinor='150000',
                                    liquidationThresholdPpm=800000),
                               dict(positionId='P2', collateralUnits='50', collateralPriceMinor='2000', debtMinor='90000',
                                    liquidationThresholdPpm=850000)],
                    scenarios=[dict(scenarioId='drop20', priceShockPpm=200000), dict(scenarioId='drop50', priceShockPpm=500000)]),
        policy=dict(weightsPpm=dict(smart_contract=250000, governance=150000, oracle=150000, incidents=150000,
                                    dependencies=100000, economic=200000),
                    maxAssessmentAgeDays=365, incidentLookbackDays=365, dependencyHhiHighPpm=250000,
                    badDebtHighPpm=5000, badDebtCriticalPpm=50000, minTimelockSeconds=86400, minMultisigThreshold=3,
                    minTwapSeconds=1800, minOracleSources=3),
        requestedAssurance='none'))


def upgraded():
    """A later upgrade to H4 invalidates AU2 until the changed code is reviewed again."""
    c = config()
    c['contracts'][0]['codeHash'] = H4
    c['upgrades'].append(dict(address=A1, fromCodeHash=H2, toCodeHash=H4, executedOn='2026-11-01', sourceId='chain-log-2'))
    return c
