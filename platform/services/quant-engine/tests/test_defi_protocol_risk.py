import copy
import unittest
from gefi_quant.cash import NumericalError
from reference_study import replay
from gefi_quant.defi_protocol_risk import defi_protocol_risk
from defi_protocol_risk_cases import config, upgraded, A1, H4


def tiers(result):
    return {k: v['tier'] for k, v in result['dimensions'].items()}


class DefiProtocolRiskTests(unittest.TestCase):
    def test_hand_reference_dimensions_and_composite(self):
        r = defi_protocol_risk(config())
        self.assertEqual(tiers(r), {'smart_contract': 'high', 'governance': 'low', 'oracle': 'high', 'incidents': 'high',
                                    'dependencies': 'high', 'economic': 'high'})
        self.assertEqual({a['assessmentId']: a['status'] for a in r['dimensions']['smart_contract']['assessments']},
                         {'AU1': 'invalidated_code_changed_requires_review', 'AU2': 'current', 'IR1': 'stale'})
        # Points (2,0,2,2,2,2) weighted by (.25,.15,.15,.15,.10,.20) -> 1.7 of 3 -> 170/3.
        self.assertEqual(r['composite']['score0To100'], {'numerator': '170', 'denominator': '3'})
        self.assertEqual((r['composite']['score0To100Posted'], r['composite']['tier']), ('57', 'high'))
        gov = next(s for s in r['scoreSensitivity'] if s['dimension'] == 'governance')
        self.assertIsNone(gov['oneTierBetter'])
        self.assertEqual(gov['oneTierWorse']['delta'], {'numerator': '5', 'denominator': '1'})
        self.assertFalse(r['composite']['isSecurityAssurance'])

    def test_dependency_concentration_and_stress_bad_debt(self):
        r = defi_protocol_risk(config())
        dep = r['dimensions']['dependencies']
        self.assertEqual(dep['hhi'], {'numerator': '23', 'denominator': '50'})  # .36+.09+.01
        self.assertEqual(dep['largestDependency'], {'dependencyId': 'feed', 'share': {'numerator': '3', 'denominator': '5'}})
        econ = r['dimensions']['economic']['scenarios']
        # 20%: P1 160000 vs 150000 -> 0; P2 80000 vs 90000 -> 10000. 50%: 50000 + 40000.
        self.assertEqual([s['badDebtMinor'] for s in econ], ['10000', '90000'])
        self.assertEqual(econ[0]['liquidatablePositions'], ['P1', 'P2'])
        self.assertEqual(r['dimensions']['economic']['worstBadDebtShareOfTvl'], {'numerator': '9', 'denominator': '1000'})

    def test_upgrade_invalidates_assessment_and_leaves_dimension_unresolved(self):
        r = defi_protocol_risk(upgraded())
        sc = r['dimensions']['smart_contract']
        self.assertEqual((sc['tier'], sc['uncoveredAddresses']), ('unresolved', [A1]))
        self.assertEqual(sc['assessments'][1]['changedAddresses'], [A1])
        self.assertEqual(r['computationStatus'], 'computed_partial_unresolved_evidence')
        self.assertEqual(r['unresolvedDimensions'], ['smart_contract'])
        # Resolved weights .75: (0+.3+.3+.2+.4)/(3*.75) -> 160/3.
        self.assertEqual(r['composite']['score0To100'], {'numerator': '160', 'denominator': '3'})
        self.assertEqual(r['sourceCoverage']['resolvedWeightShare'], {'numerator': '3', 'denominator': '4'})
        self.assertEqual(r['codeIdentity'][A1], H4)

    def test_critical_floor_cannot_be_averaged_away(self):
        c = config()
        c['oracle']['design'] = 'single_dex_spot'
        c['assessments'][1]['openFindings'] = dict(critical=0, high=0, medium=0)
        c['assessments'][2]['completedOn'] = '2026-10-01'
        c['incidents'] = []
        c['dependencies'] = [dict(dependencyId=f'd{i}', kind='protocol', exposureMinor='100') for i in range(10)]
        c['stress']['scenarios'] = [dict(scenarioId='flat', priceShockPpm=0)]
        r = defi_protocol_risk(c)
        self.assertEqual([k for k, v in tiers(r).items() if v != 'low'], ['oracle'])
        self.assertEqual(r['composite']['score0To100'], {'numerator': '15', 'denominator': '1'})
        self.assertEqual((r['composite']['tier'], r['composite']['criticalFloorApplied']), ('critical', True))

    def test_missing_evidence_stays_unresolved(self):
        c = config(); c.update(governance=None, oracle=None, incidents=None, dependencies=None, stress=None)
        c['assessments'] = []
        r = defi_protocol_risk(c)
        self.assertEqual(set(tiers(r).values()), {'unresolved'})
        self.assertIsNone(r['composite']['score0To100'])
        self.assertIsNone(r['composite']['tier'])

    def test_timeline_and_incident_lookback(self):
        r = defi_protocol_risk(config())
        self.assertEqual([(e['date'], e['event']) for e in r['timeline']],
                         [('2024-01-01', 'incident'), ('2025-01-01', 'assessment'), ('2026-02-01', 'incident'),
                          ('2026-03-01', 'assessment'), ('2026-06-01', 'upgrade'), ('2026-07-01', 'assessment')])
        self.assertEqual(r['dimensions']['incidents']['incidentsInLookback'], ['INC1'])
        c = config(); c['incidents'][0]['rootCauseFixed'] = False
        self.assertEqual(defi_protocol_risk(c)['dimensions']['incidents']['tier'], 'critical')

    def test_controlled_rejections_proof_and_immutability(self):
        c = config(); before = copy.deepcopy(c); defi_protocol_risk(c); self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(defi_protocol_risk(c)['code'], 'UNSUPPORTED_CAPABILITY')
        cases = [
            ('UPGRADE_HISTORY_MISMATCH', lambda c: c['contracts'][0].update(codeHash=H4)),
            ('UPGRADE_HISTORY_MISMATCH', lambda c: c['upgrades'][0].update(executedOn='2026-12-02')),
            ('ASSESSMENT_SCOPE', lambda c: c['assessments'][0]['scope'][0].update(address='0x' + 'ff' * 20)),
            ('WEIGHT_POLICY', lambda c: c['policy']['weightsPpm'].update(economic=1)),
            ('INVALID_HEX_IDENTITY', lambda c: c['contracts'][1].update(codeHash='XYZ')),
            ('INCIDENT_AMOUNTS', lambda c: c['incidents'][0].update(recoveredMinor='2000000')),
            ('INVALID_INTEGER', lambda c: c['governance'].update(multisigThreshold=6)),
            ('INPUT_FIELDS', lambda c: c.pop('stress')),
        ]
        for code, mutate in cases:
            c = config(); mutate(c)
            with self.assertRaisesRegex(NumericalError, code):
                defi_protocol_risk(c)

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('defi-protocol-risk-2026-12-04')), 6)


if __name__ == '__main__':
    unittest.main()
