"""GF-M85 wallet-risk-1.1.0: the hand study, and that nothing that is left out counts as a silent pass."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.wallet_risk import wallet_risk as version_100
from gefi_quant.wallet_risk_110 import wallet_risk
from reference_study import execute

STUDY = json.loads((Path(__file__).parent / 'reference_studies/wallet-risk-110-2026-12-29-inputs.json').read_text())
CASES = {case['id']: case['input'] for case in STUDY['cases']}


def of(case, **change):
    return {**deepcopy(CASES[case]), **change}


def code(request):
    try:
        wallet_risk(request)
    except NumericalError as error:
        return error.code
    return None


COMPUTED = [case for case in CASES if case != 'proof_required_blocked' and code(of(case)) is None]


class WalletRisk110(unittest.TestCase):
    def test_every_hand_check_holds(self):
        self.assertEqual(len(execute(STUDY)), 16)

    def test_the_earlier_version_asked_for_no_review(self):
        silent = [case for case in COMPUTED if wallet_risk(of(case))['manualReviewRequired'] and not version_100(of(case))['manualReviewRequired']]
        self.assertEqual(len(silent), 9)

    def test_the_assessment_itself_is_that_of_the_earlier_version(self):
        for case in COMPUTED:
            old, new = version_100(of(case)), wallet_risk(of(case))
            for key in set(old) - {'modelVersion', 'manualReviewRequired', 'labelDecisions'}:
                self.assertEqual(old[key], new[key], (case, key))

    def test_the_order_of_every_list_has_no_meaning(self):
        for case in COMPUTED:
            request = of(case)
            turned = {**request, **{key: request[key][::-1] for key in ('transfers', 'labels', 'clusters', 'retractions')}}
            self.assertEqual({**wallet_risk(request), 'configurationSha256': ''}, {**wallet_risk(turned), 'configurationSha256': ''}, case)

    def test_a_weak_link_to_the_wallet_itself(self):
        request = of('a_weak_cluster_link')
        request['clusters'][0]['members'] = [request['subjectAddress']]
        self.assertEqual([(p['cause'], p['direction'], p['minimumHops']) for p in wallet_risk(request)['openPoints']], [('cluster_link_below_confidence', 'subject', 0)])

    def test_two_rules_that_each_hide_a_way(self):
        # A small direct payment and a larger one that is not final. Each is an open point, and lifting all rules adds nothing.
        request = of('a_transfer_that_is_not_final')
        request['transfers'].append({**request['transfers'][-1], 'id': 'small', 'amountBaseUnits': '9', 'blockNumber': 103, 'blockHash': request['transfers'][0]['blockHash']})
        self.assertEqual([p['cause'] for p in wallet_risk(request)['openPoints']], ['transfer_below_dust_threshold', 'transfer_not_final'])

    def test_a_policy_without_a_dust_limit_stays_as_it_is(self):
        request = of('a_transfer_of_nothing')
        request['policy']['dustThresholdBaseUnits'] = '0'
        result = wallet_risk(request)
        self.assertEqual((result['reasonCodes'], result['openPoints']), (['SANCTIONS_DIRECT_INBOUND_OBSERVED_ATTRIBUTION'], []))

    def test_lifting_all_rules_never_tightens_one(self):
        # The limit is already 0, so a transfer of 0 counts. It is not final, and the label is old.
        request = of('a_transfer_that_is_not_final')
        request['policy']['dustThresholdBaseUnits'], request['transfers'][-1]['amountBaseUnits'], request['labels'][1]['observedOn'] = '0', '0', '2025-01-01'
        self.assertEqual([p['cause'] for p in wallet_risk(request)['openPoints']], ['several_rules_together'])

    def test_a_label_from_the_future_is_no_open_point(self):
        request = of('an_old_sanctions_label')
        request['labels'][1]['observedOn'] = '2026-12-02'
        self.assertEqual(wallet_risk(request)['openPoints'], [])

    def test_refusals(self):
        base = of('a_direct_hit')
        policy = lambda **change: {**base, 'policy': {**base['policy'], **change}}  # noqa: E731
        first = lambda **change: {**base, 'transfers': [{**base['transfers'][0], **change}]}  # noqa: E731
        label = lambda **change: {**base, 'labels': [{**base['labels'][0], **change}]}  # noqa: E731
        for expected, request in (
            ('INPUT_FIELDS', []), ('INPUT_FIELDS', {key: value for key, value in base.items() if key != 'clusters'}), ('INPUT_FIELDS', {**base, 'note': ''}), ('INPUT_FIELDS', {**base, 'transfers': None}), ('INPUT_FIELDS', {**base, 'labels': [{}]}), ('ASSURANCE_POLICY', {**base, 'requestedAssurance': 'some'}),
            ('UNSUPPORTED_CHAIN', {**base, 'chain': 'solana'}), ('ADDRESS_CHAIN_MISMATCH', {**base, 'chain': 'bitcoin'}), ('INVALID_ADDRESS', {**base, 'subjectAddress': 1}), ('INVALID_ASSET', {**base, 'asset': {'symbol': 'usdc', 'decimals': 6}}),
            ('INVALID_BASE_UNITS', policy(dustThresholdBaseUnits='1.5')), ('INVALID_INTEGER', policy(maxHops=5)), ('INVALID_BASE_UNITS', first(amountBaseUnits='-1')), ('SELF_TRANSFER', first(to=base['transfers'][0]['from'])),
            ('TRANSFER_KIND', first(kind='swap')), ('BRIDGE_CONTEXT', first(kind='bridge_in')), ('INVALID_BLOCK_HASH', first(blockHash='00')), ('MISSING_CANONICAL_BLOCK', {**base, 'canonicalBlocks': {}}),
            ('DUPLICATE_ID', {**base, 'transfers': base['transfers'][:1] * 2}), ('LABEL_CONTEXT', label(category='tax')), ('LABEL_BASIS', label(basis='inferred_cluster')), ('INVALID_DATE', label(observedOn='2026-11-31')),
            ('INVALID_CANONICAL_BLOCK', {**base, 'canonicalBlocks': {'1': 'x'}}),
        ):
            self.assertEqual(code(request), expected, expected)

    def test_the_request_is_not_changed(self):
        request = of('an_old_sanctions_label')
        wallet_risk(request)
        self.assertEqual(request, CASES['an_old_sanctions_label'])


if __name__ == '__main__':
    unittest.main()
