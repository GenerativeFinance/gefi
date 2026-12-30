"""GF-M87 defi-protocol-risk-1.2.0: the hand study, and that no known weakness, no list order and nothing later is lost or decides."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.defi_protocol_risk_110 import defi_protocol_risk as risk_110
from gefi_quant.defi_protocol_risk_120 import defi_protocol_risk
from reference_study import execute

STUDY = json.loads((Path(__file__).parent / 'reference_studies/defi-protocol-risk-120-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}
POOL, ADAPTER = (contract['address'] for contract in CASES['nothing_wrong']['contracts'])


def of(case, **change):
    return {**deepcopy(CASES[case]), **change}


def part(case, name, **change):
    request = of(case)
    return {**request, name: {**request[name], **change}}


def code(request, engine=defi_protocol_risk):
    try:
        engine(request)
    except NumericalError as error:
        return error.code
    return None


def tier(request, dimension):
    return defi_protocol_risk(request)['dimensions'][dimension]['tier']


class DefiProtocolRisk120(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(STUDY)), 16)

    def test_in_earlier_versions_a_critical_finding_disappeared(self):
        for case in ('one_of_two_audited_contracts_changed', 'changed_and_not_covered'):
            self.assertEqual(risk_110(of(case))['composite']['tier'], 'low')

    def test_in_earlier_versions_the_order_decided(self):
        request = of('two_upgrades_on_one_day')
        turned = {**request, 'upgrades': request['upgrades'][::-1]}
        self.assertEqual([code(request, risk_110), code(turned, risk_110)], ['UPGRADE_HISTORY_MISMATCH', None])
        self.assertEqual([code(request), code(turned)], [None, None])

    def test_in_earlier_versions_later_knowledge_was_refused(self):
        self.assertEqual(code(of('nothing_after_the_date_counts'), risk_110), 'UPGRADE_HISTORY_MISMATCH')

    def test_the_order_of_every_list_has_no_meaning(self):
        for case in CASES:
            if code(of(case)) is not None or case == 'proof_required_blocked':
                continue
            request = of(case)
            for rows in (request, request['stress'] or {}):
                for key, value in rows.items():
                    if isinstance(value, list):
                        rows[key] = value[::-1]
            for row in request['assessments']:
                row['scope'].reverse()
            out, turned = defi_protocol_risk(of(case)), defi_protocol_risk(request)
            self.assertEqual({**out, 'configurationSha256': ''}, {**turned, 'configurationSha256': ''}, case)

    def test_each_kind_of_finding(self):
        for kind, expected in (('critical', 'critical'), ('high', 'high'), ('medium', 'elevated')):
            request = of('nothing_wrong')
            request['assessments'][0]['openFindings'][kind] = 1
            self.assertEqual(tier(request, 'smart_contract'), expected)

    def test_the_last_day_that_is_allowed(self):
        request = of('an_old_assessment')
        request['assessments'][0]['completedOn'] = '2025-12-01'
        self.assertEqual(tier(request, 'smart_contract'), 'low')
        request['assessments'][0]['completedOn'] = request['asOfDate']
        self.assertEqual(defi_protocol_risk(request)['ignoredLaterRecords']['assessments'], 0)

    def test_records_of_the_date_itself_count(self):
        request = of('two_upgrades_on_one_day')
        for upgrade in request['upgrades']:
            upgrade['executedOn'] = request['asOfDate']
        self.assertEqual(len(defi_protocol_risk(request)['timeline']), 3)
        request = of('an_old_cause_that_was_never_fixed')
        request['incidents'][0]['date'] = request['asOfDate']
        self.assertEqual(tier(request, 'incidents'), 'critical')

    def test_a_circle_that_starts_from_known_code(self):
        # The code was 5 on an earlier day, so 5 to 2 came before 2 to 5, and 5 is deployed.
        request = of('no_single_order_on_one_day')
        two, five = request['upgrades'][0]['fromCodeHash'], request['upgrades'][0]['toCodeHash']
        request['upgrades'].append({**request['upgrades'][0], 'fromCodeHash': '1' * 64, 'executedOn': '2026-08-01'})
        request['contracts'][0]['codeHash'] = five
        self.assertEqual([row['toCodeHash'] for row in defi_protocol_risk(request)['timeline'] if row['event'] == 'upgrade'], [five, two, five])

    def test_a_history_that_does_not_fit(self):
        upgrade = of('no_single_order_on_one_day')['upgrades'][0]
        other = lambda **change: {**upgrade, **change}  # noqa: E731
        for expected, upgrades in (('AMBIGUOUS_UPGRADE_ORDER', [upgrade, other(toCodeHash='6' * 64)]), ('UPGRADE_HISTORY_MISMATCH', [upgrade]),
                                   ('UPGRADE_HISTORY_MISMATCH', [other(toCodeHash='2' * 64)]), ('UPGRADE_HISTORY_MISMATCH', [other(address='0x' + 'b1' * 20)]),
                                   ('AMBIGUOUS_UPGRADE_ORDER', [other(fromCodeHash='6' * 64, toCodeHash='2' * 64), other(fromCodeHash='7' * 64, toCodeHash='8' * 64)]),
                                   ('UPGRADE_HISTORY_MISMATCH', [other(fromCodeHash='1' * 64, toCodeHash='2' * 64, executedOn='2026-08-01'), other(fromCodeHash='6' * 64, toCodeHash='2' * 64)])):
            self.assertEqual(code(of('nothing_wrong', upgrades=upgrades)), expected)

    def test_upgrade_authority(self):
        for change, expected in (({}, 'low'), ({'timelockSeconds': 86400}, 'low'), ({'timelockSeconds': 86399}, 'elevated'), ({'multisigSigners': 6}, 'elevated'), ({'multisigThreshold': 2, 'multisigSigners': 3}, 'elevated'),
                                 ({'multisigThreshold': 1}, 'elevated'), ({'upgradeability': 'multisig'}, 'elevated'), ({'upgradeability': 'multisig', 'multisigThreshold': 2}, 'elevated'),
                                 ({'upgradeability': 'single_key'}, 'high'), ({'upgradeability': 'immutable', 'multisigThreshold': 0}, 'low')):
            self.assertEqual(tier(part('nothing_wrong', 'governance', **change), 'governance'), expected, change)

    def test_price_sources(self):
        for change, expected in (({'design': 'none'}, 'low'), ({'design': 'single_dex_spot'}, 'critical'), ({'design': 'centralized_signer'}, 'high'), ({'design': 'twap', 'twapSeconds': 1800}, 'elevated'),
                                 ({'design': 'twap', 'twapSeconds': 1799}, 'high'), ({'independentSources': 2}, 'elevated'), ({'stalenessGuard': False}, 'elevated')):
            self.assertEqual(tier(part('nothing_wrong', 'oracle', **change), 'oracle'), expected, change)

    def test_incident_kinds(self):
        for change, expected in (({}, 'high'), ({'kind': 'depeg'}, 'elevated'), ({'kind': 'outage', 'rootCauseFixed': False}, 'elevated'), ({'lossMinor': '0', 'recoveredMinor': '0'}, 'elevated'),
                                 ({'kind': 'governance_attack', 'rootCauseFixed': False}, 'critical'), ({'kind': 'oracle_manipulation'}, 'high')):
            request = of('incidents_with_a_fixed_cause')
            request['incidents'] = [{**request['incidents'][0], **change}]
            self.assertEqual(tier(request, 'incidents'), expected, change)

    def test_limits_of_concentration(self):
        row = CASES['bad_debt_and_concentration']['dependencies'][0]
        spread = lambda count: [{**row, 'dependencyId': f'd{i}'} for i in range(count)]  # noqa: E731
        for rows, expected in ((spread(4), 'high'), (spread(5), 'elevated'), (spread(8), 'elevated'), (spread(9), 'low'), ([], 'low')):
            self.assertEqual(tier(of('nothing_wrong', dependencies=rows), 'dependencies'), expected)
        found = lambda rows: defi_protocol_risk(of('nothing_wrong', dependencies=rows))['dimensions']['dependencies']  # noqa: E731
        self.assertEqual(found(spread(3))['largestDependencies'], {'dependencyIds': ['d0', 'd1', 'd2'], 'shareOfEach': {'numerator': '1', 'denominator': '3'}})
        self.assertEqual((found([{**row, 'exposureMinor': '0'}])['largestDependencies'], found([])['hhi']), (None, {'numerator': '0', 'denominator': '1'}))

    def test_limits_of_bad_debt(self):
        # The collateral is worth 10000 after the fall, and the total value is 1000000.
        for debt, expected in (('10000', 'low'), ('10001', 'elevated'), ('14999', 'elevated'), ('15000', 'high'), ('59999', 'high'), ('60000', 'critical')):
            request = of('nothing_wrong')
            request['stress']['positions'][0]['debtMinor'] = debt
            self.assertEqual(tier(request, 'economic'), expected, debt)
        request = of('nothing_wrong')
        request['stress']['positions'][0].update(collateralUnits='0.001', debtMinor='2')
        scenario = defi_protocol_risk(request)['dimensions']['economic']['scenarios'][0]
        self.assertEqual((scenario['rawBadDebtMinor'], scenario['badDebtMinor']), ({'numerator': '1', 'denominator': '1'}, '1'))
        request['stress']['positions'][0].update(debtMinor='8001', collateralUnits='10')
        self.assertEqual(defi_protocol_risk(request)['dimensions']['economic']['scenarios'][0]['liquidatablePositions'], ['P1'])

    def test_the_worst_scenario_counts_wherever_it_stands(self):
        request = of('bad_debt_and_concentration')
        for scenario in request['stress']['scenarios']:
            scenario['scenarioId'] = {500000: 'a', 200000: 'b'}[scenario['priceShockPpm']]
        self.assertEqual(defi_protocol_risk(request)['dimensions']['economic']['worstBadDebtShareOfTvl'], {'numerator': '9', 'denominator': '100'})

    def test_what_one_tier_changes(self):
        rows = {row['dimension']: row for row in defi_protocol_risk(of('bad_debt_and_concentration'))['scoreSensitivity']}
        self.assertEqual(rows['dependencies']['oneTierWorse'], {'score': {'numerator': '30', 'denominator': '1'}, 'delta': {'numerator': '10', 'denominator': '3'}})
        self.assertEqual(rows['economic']['oneTierBetter'], {'score': {'numerator': '20', 'denominator': '1'}, 'delta': {'numerator': '-20', 'denominator': '3'}})
        self.assertEqual((rows['economic']['oneTierWorse'], rows['governance']['oneTierBetter']), (None, None))

    def test_no_weight_on_what_is_known(self):
        request = of('most_evidence_is_missing')
        request['policy']['weightsPpm'].update(dependencies=0, economic=300000)
        out = defi_protocol_risk(request)
        self.assertEqual((out['composite']['score0To100'], out['composite']['score0To100Posted'], out['composite']['tier'], out['scoreSensitivity']), (None, None, 'low', []))
        out = defi_protocol_risk({**request, 'dependencies': None})
        self.assertEqual((out['composite']['tier'], out['sourceCoverage']['resolvedDimensions']), (None, 0))

    def test_refusals(self):
        base = of('one_of_two_audited_contracts_changed')
        first, scope = base['assessments'][0], base['assessments'][0]['scope']
        assessed = lambda **change: {**base, 'assessments': [{**first, **change}]}  # noqa: E731
        incident = CASES['incidents_with_a_fixed_cause']['incidents'][0]
        dependency = CASES['bad_debt_and_concentration']['dependencies'][0]
        limits = lambda **change: part('nothing_wrong', 'policy', **change)  # noqa: E731
        stressed = lambda **change: part('nothing_wrong', 'stress', **change)  # noqa: E731
        position, scenario = base['stress']['positions'][0], base['stress']['scenarios'][0]
        weights = base['policy']['weightsPpm']
        for expected, request in (
            ('INPUT_FIELDS', []), ('INPUT_FIELDS', {**base, 'note': ''}), ('ASSURANCE_POLICY', {**base, 'requestedAssurance': 'some'}), ('INVALID_ID', {**base, 'protocolId': 'a b'}),
            ('UNSUPPORTED_CHAIN', {**base, 'chain': 'solana'}), ('INVALID_DATE', {**base, 'asOfDate': '2026-11-31'}),
            ('WEIGHT_POLICY', limits(weightsPpm={**weights, 'oracle': 1})), ('WEIGHT_POLICY', limits(weightsPpm={'oracle': 1_000_000})), ('INVALID_INTEGER', limits(minTwapSeconds=0)), ('BAD_DEBT_POLICY', limits(badDebtCriticalPpm=4999)),
            ('CONTRACT_LIMIT', {**base, 'contracts': []}), ('DUPLICATE_CONTRACT', {**base, 'contracts': base['contracts'][:1] * 2}), ('INVALID_ADDRESS', {**base, 'contracts': [{**base['contracts'][0], 'address': 'pool'}]}),
            ('INVALID_HEX_IDENTITY', {**base, 'contracts': [{**base['contracts'][0], 'codeHash': '1'}]}), ('UPGRADE_LIMIT', {**base, 'upgrades': None}),
            ('ASSESSMENT_LIMIT', {**base, 'assessments': None}), ('ASSESSMENT_KIND', assessed(kind='opinion')), ('ASSESSMENT_SCOPE', assessed(scope=[])), ('ASSESSMENT_SCOPE', assessed(scope=scope[:1] * 2)),
            ('ASSESSMENT_SCOPE', assessed(scope=[{**scope[0], 'address': '0x' + 'b1' * 20}])), ('INVALID_INTEGER', assessed(openFindings={'critical': -1, 'high': 0, 'medium': 0})), ('DUPLICATE_ID', {**base, 'assessments': [first, first]}),
            ('GOVERNANCE_POLICY', part('nothing_wrong', 'governance', upgradeability='dao')), ('GOVERNANCE_POLICY', part('nothing_wrong', 'governance', multisigThreshold=0)), ('INVALID_INTEGER', part('nothing_wrong', 'governance', multisigThreshold=6)),
            ('ORACLE_POLICY', part('nothing_wrong', 'oracle', design='guess')), ('ORACLE_POLICY', part('nothing_wrong', 'oracle', stalenessGuard=1)),
            ('INCIDENT_LIMIT', {**base, 'incidents': {}}), ('INCIDENT_POLICY', {**base, 'incidents': [{**incident, 'kind': 'other'}]}), ('INCIDENT_AMOUNTS', {**base, 'incidents': [{**incident, 'recoveredMinor': '1001'}]}), ('DUPLICATE_ID', {**base, 'incidents': [incident, incident]}),
            ('DEPENDENCY_LIMIT', {**base, 'dependencies': ''}), ('DEPENDENCY_CONTEXT', {**base, 'dependencies': [{**dependency, 'kind': 'friend'}]}), ('NEGATIVE_DOMAIN', {**base, 'dependencies': [{**dependency, 'exposureMinor': '-1'}]}), ('DUPLICATE_ID', {**base, 'dependencies': [dependency, dependency]}),
            ('TVL_DOMAIN', stressed(tvlMinor='0')), ('STRESS_LIMIT', stressed(positions=[])), ('STRESS_LIMIT', stressed(scenarios=[])), ('DUPLICATE_ID', stressed(scenarios=[scenario, scenario])), ('NEGATIVE_DOMAIN', stressed(positions=[{**position, 'debtMinor': '-1'}])),
            ('INVALID_DECIMAL', stressed(positions=[{**position, 'collateralUnits': '1e3'}])), ('INVALID_INTEGER', stressed(positions=[{**position, 'liquidationThresholdPpm': 0}])),
        ):
            self.assertEqual(code(request), expected, expected)

    def test_the_request_is_not_changed(self):
        request = of('two_upgrades_on_one_day')
        defi_protocol_risk(request)
        self.assertEqual(request, CASES['two_upgrades_on_one_day'])


if __name__ == '__main__':
    unittest.main()
