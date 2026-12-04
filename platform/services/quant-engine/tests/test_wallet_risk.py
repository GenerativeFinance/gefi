import copy
import unittest
from gefi_quant.cash import NumericalError
from reference_study import replay
from gefi_quant.wallet_risk import wallet_risk, address
from wallet_risk_cases import config, bitcoin, h, BITCOIN_VALID, BITCOIN_INVALID, Z, S, X


def dim(result, category):
    return next(d for d in result['dimensions'] if d['category'] == category)


class WalletRiskTests(unittest.TestCase):
    def test_hand_reference_exposures_and_reason_codes(self):
        r = wallet_risk(config())
        sanctions, mixer, scam = dim(r, 'sanctions'), dim(r, 'mixer'), dim(r, 'scam')
        # X->I 1000@101, X->I 200@104, I->S 300@103, I->S 700@110: time-ordered bottlenecks 300, 700, 200.
        self.assertEqual(sanctions['inbound']['sources'][0]['evidencePath'], ['t2', 't5'])
        self.assertEqual(sanctions['inbound']['indirectLargestSinglePathUpperBoundBaseUnits'], '700')
        self.assertEqual(sanctions['inbound']['nearestHops'], 2)
        self.assertEqual(sanctions['exposureState'], 'indirect')
        self.assertEqual(mixer['inbound']['directObservedBaseUnitsByAttributionBasis']['observed_attribution'], '500')
        self.assertEqual(mixer['outbound']['directObservedBaseUnitsByAttributionBasis']['observed_attribution'], '100')
        self.assertEqual(scam['inbound']['directObservedBaseUnitsByAttributionBasis'],
                         {'verified_identity': '0', 'observed_attribution': '0', 'inferred_cluster': '400'})
        self.assertEqual(r['reasonCodes'], ['SANCTIONS_INDIRECT_INBOUND_VERIFIED_IDENTITY', 'MIXER_DIRECT_INBOUND_OBSERVED_ATTRIBUTION',
                                            'MIXER_DIRECT_OUTBOUND_OBSERVED_ATTRIBUTION', 'SCAM_DIRECT_INBOUND_INFERRED_CLUSTER'])
        self.assertTrue(all(item['decision'] == 'manual_review_required' for item in r['reviewQueue']))
        self.assertIsNone(r['compositeScore'])
        self.assertEqual(r['travelRuleReadiness'], 'not_assessed_separate_operational_workflow')

    def test_reconciliation_finality_reorg_dust_and_bridge(self):
        r = wallet_risk(config())
        self.assertEqual(r['inboundReconciliation'], {'finalizedInboundBaseUnits': '2200', 'attributedCounterpartyBaseUnits': '900',
                                                      'unattributedCounterpartyBaseUnits': '1300', 'dustExcludedBaseUnits': '1'})
        self.assertEqual({x['transferId']: x['reason'] for x in r['excludedTransfers']},
                         {'t7': 'dust_below_threshold', 't10': 'unfinalized', 't11': 'orphaned_reorg', 't13': 'outside_block_range'})
        self.assertEqual([(b['transferId'], b['counterpartChain']) for b in r['unresolvedBridgeBoundaries']], [('t12', 'polygon')])
        c = config(); c['canonicalBlocks']['110'] = h(9999)  # reorg removes I->S 700
        r = wallet_risk(c)
        self.assertEqual(dim(r, 'sanctions')['inbound']['indirectLargestSinglePathUpperBoundBaseUnits'], '300')
        self.assertEqual(dim(r, 'sanctions')['inbound']['sources'][0]['evidencePath'], ['t2', 't3'])
        c = config(); c['finality']['confirmations'] = 30  # head 130: only blocks <=101 final
        r = wallet_risk(c)
        self.assertEqual(r['reasonCodes'], [])
        self.assertFalse(r['manualReviewRequired'])

    def test_label_cutoff_freshness_retraction_reuse_and_uncertain_cluster(self):
        r = wallet_risk(config())
        self.assertEqual({x['labelId']: x['status'] for x in r['labelDecisions']},
                         {'L1': 'applied', 'L2': 'applied', 'L3': 'applied', 'L4': 'uncertain_cluster_link_not_applied',
                          'L5': 'excluded_other_chain_address_reuse', 'L6': 'excluded_stale', 'L7': 'excluded_retracted',
                          'L8': 'excluded_after_cutoff'})
        self.assertEqual(r['uncertainClusterLinks'][0]['members'], [Z])
        self.assertEqual(r['attributionFreshness']['oldestAppliedAgeDays'], 183)
        c = config(); c['retractions'][0]['retractedOn'] = '2026-12-05'  # retraction after cutoff is not yet visible
        self.assertIn('SCAM_DIRECT_INBOUND_OBSERVED_ATTRIBUTION', wallet_risk(c)['reasonCodes'])
        c = config(); c['policy']['minClusterConfidencePpm'] = 500000
        self.assertEqual(dim(wallet_risk(c), 'darknet_market')['inbound']['sources'][0]['attribution']['clusterId'], 'C2')
        c = config(); c['labels'].append(dict(c['labels'][1], labelId='L9', target=dict(type='address', value=S)))
        self.assertEqual(wallet_risk(c)['reasonCodes'][0], 'SUBJECT_LABELED_SANCTIONS_VERIFIED_IDENTITY')

    def test_hop_limit_and_strongest_basis(self):
        c = config(); c['policy']['maxHops'] = 1
        self.assertEqual(dim(wallet_risk(c), 'sanctions')['exposureState'], 'none')
        c = config(); c['labels'].append(dict(c['labels'][0], labelId='L10', basis='verified_identity', observedOn='2026-11-30'))
        source = dim(wallet_risk(c), 'mixer')['inbound']['sources'][0]
        self.assertEqual((source['attribution']['labelId'], source['attribution']['basis']), ('L10', 'verified_identity'))

    def test_chain_address_compatibility(self):
        for value in BITCOIN_VALID:
            self.assertTrue(address('bitcoin', value, 'x').startswith('bitcoin_'))
        for value in BITCOIN_INVALID + ['0x' + '1' * 40]:
            with self.assertRaises(NumericalError):
                address('bitcoin', value, 'x')
        with self.assertRaisesRegex(NumericalError, 'ADDRESS_CASE_UNSUPPORTED'):
            address('ethereum', '0x' + 'AB' * 20, 'x')
        with self.assertRaisesRegex(NumericalError, 'ADDRESS_CHAIN_MISMATCH'):
            address('ethereum', BITCOIN_VALID[0], 'x')
        r = wallet_risk(bitcoin())
        self.assertEqual(r['addressValidation'], 'bitcoin_bech32_bip173_bip350')
        self.assertEqual(r['reasonCodes'], ['MIXER_DIRECT_INBOUND_OBSERVED_ATTRIBUTION', 'RANSOMWARE_DIRECT_INBOUND_OBSERVED_ATTRIBUTION'])

    def test_controlled_rejections_proof_and_immutability(self):
        c = config(); before = copy.deepcopy(c); wallet_risk(c); self.assertEqual(c, before)
        c['requestedAssurance'] = 'proof_required'
        self.assertEqual(wallet_risk(c)['code'], 'UNSUPPORTED_CAPABILITY')
        cases = [
            ('MISSING_CANONICAL_BLOCK', lambda c: c['canonicalBlocks'].pop('105')),
            ('UNSUPPORTED_CHAIN', lambda c: c.update(chain='solana')),
            ('ADDRESS_CHAIN_MISMATCH', lambda c: c['transfers'][0].update(to=BITCOIN_VALID[0])),
            ('BRIDGE_CONTEXT', lambda c: c['transfers'][0].update(counterpartChain='polygon')),
            ('INVALID_BASE_UNITS', lambda c: c['transfers'][0].update(amountBaseUnits='-1')),
            ('LABEL_BASIS', lambda c: c['labels'][0].update(basis='inferred_cluster')),
            ('DUPLICATE_ID', lambda c: c['transfers'].append(dict(c['transfers'][0]))),
            ('INVALID_INTEGER', lambda c: c['policy'].update(maxHops=5)),
            ('INPUT_FIELDS', lambda c: c.pop('retractions')),
        ]
        for code, mutate in cases:
            c = config(); mutate(c)
            with self.assertRaisesRegex(NumericalError, code):
                wallet_risk(c)

    def test_uint256_amounts_are_exact(self):
        c = config(); c['transfers'][0]['amountBaseUnits'] = str(2 ** 255)
        r = wallet_risk(c)
        self.assertEqual(dim(r, 'mixer')['inbound']['directObservedBaseUnitsByAttributionBasis']['observed_attribution'], str(2 ** 255))
        self.assertEqual(r['inboundReconciliation']['finalizedInboundBaseUnits'], str(2 ** 255 + 1700))
        self.assertEqual(X, '0x' + format(4, '040x'))

    def test_versioned_reference_study_replays(self):
        self.assertEqual(len(replay('wallet-risk-2026-12-04')), 10)


if __name__ == '__main__':
    unittest.main()
