import copy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.fund_cash import fund_cash_flow
from gefi_quant.fund_cash_stress import fund_cash_reconciliation, fund_cash_stress
from reference_study import execute

TESTS = Path(__file__).parent
ZERO = {k: '0' for k in ('ordinaryCallMinor', 'recallCallMinor', 'investmentsMinor', 'recycledInvestmentMinor',
                         'feesMinor', 'expensesMinor', 'portfolioDistributionsMinor', 'lpDistributionsMinor',
                         'recallableLpDistributionsMinor', 'retainedForRecyclingMinor')}


def base():
    """lpA 60 / lpB 40. P0 call 50 inv 40 fee 5; P1 call 30 inv 30 fee 5;
    P2 receipt 50, LP dist 40 (10 recallable), retain 10; P3 invest 10, all recycled. Limit 10."""
    d = ['2026-01-01', '2027-01-01', '2028-01-01', '2029-01-01', '2030-01-01']
    periods = [{**ZERO, 'startDate': d[i], 'endExclusive': d[i + 1]} for i in range(4)]
    periods[0].update(ordinaryCallMinor='50', investmentsMinor='40', feesMinor='5')
    periods[1].update(ordinaryCallMinor='30', investmentsMinor='30', feesMinor='5')
    periods[2].update(portfolioDistributionsMinor='50', lpDistributionsMinor='40',
                      recallableLpDistributionsMinor='10', retainedForRecyclingMinor='10')
    periods[3].update(investmentsMinor='10', recycledInvestmentMinor='10')
    return {'currency': 'USD', 'minorDigits': 2, 'startDate': d[0], 'investmentPeriodEndExclusive': d[4],
            'recyclingEndExclusive': d[4], 'recyclingLimitMinor': '10',
            'allocationPolicy': 'remaining_uncalled_commitment_and_original_commitment_distributions',
            'openingPolicy': 'new_fund_zero_prior_activity',
            'lps': [{'id': 'lpA', 'commitmentMinor': '60', 'callFulfillmentPpm': 1000000},
                    {'id': 'lpB', 'commitmentMinor': '40', 'callFulfillmentPpm': 1000000}], 'periods': periods}


def stress(sid, advance=0, delay=0, limit=None, overrides=()):
    return {'id': sid, 'advanceInvestmentPeriods': advance, 'delayExitPeriods': delay, 'recyclingLimitMinor': limit,
            'fulfillmentOverrides': [{'lpId': lp, 'callFulfillmentPpm': ppm} for lp, ppm in overrides]}


def run(*stresses):
    return fund_cash_stress({'requestedAssurance': 'none', 'base': base(), 'stresses': list(stresses)})


def pacing(metrics, key):
    return [p[key] for p in metrics['pacing']]


class FundCashStressTests(unittest.TestCase):
    def test_baseline_hand_metrics(self):
        # Calls 50 -> 30/20, 30 -> 18/12 (remaining uncalled 30/20). Cash: 50-40-5 = 5; 5+30-30-5 = 0;
        # 0+50-40 = 10 with reserve 10 (gap 0); 10-10 = 0, reserve 0. Unfunded 100-80 = 20, recallable 10.
        r = run(stress('lpB-half', overrides=[('lpB', 500000)]))
        b = r['baseline']
        self.assertEqual(pacing(b, 'closingCashMinor'), ['5', '0', '10', '0'])
        self.assertEqual((b['planStatus'], b['maxFundingGapMinor'], b['totalCalledMinor'], b['totalPaidMinor'],
                          b['endingUnfundedOriginalCommitmentMinor'], b['endingRecallableUncalledMinor'],
                          b['recyclingHeadroomMinor'], b['firstFundingGapPeriod']),
                         ('funded_plan', '0', '80', '80', '20', '10', '0', None))
        self.assertEqual(r['baselineReconciliation']['status'], 'passed')
        self.assertEqual((r['experimentStatus'], r['callNotices']), ('not_run', 'not_issued_forecast_only'))

    def test_defaulting_participant_hand_cash_and_deltas(self):
        # lpB pays 50%: P0 30+10 = 40, cash -5 (gap 5); P1 18+6 = 24, cash -5+24-35 = -16;
        # P2 -16+50-40 = -6 vs reserve 10 -> gap 16; P3 -6-10 = -16, gap 16. lpB unpaid 32-16 = 16.
        s = run(stress('lpB-half', overrides=[('lpB', 500000)]))['stresses'][0]
        m = s['metrics']
        self.assertEqual(pacing(m, 'paidMinor'), ['40', '24', '0', '0'])
        self.assertEqual(pacing(m, 'fundingGapMinor'), ['5', '16', '16', '16'])
        self.assertEqual((m['planStatus'], m['fundingGapPeriodCount'], m['endingUnpaidCallsMinor'],
                          m['endingUnfundedOriginalCommitmentMinor']), ('unfunded_plan', 4, '16', '36'))
        self.assertEqual((s['deltas']['maxFundingGapMinor'], s['deltas']['totalPaidMinor'],
                          s['deltas']['endingUnfundedOriginalCommitmentMinor'], s['deltas']['totalCalledMinor']),
                         ('16', '-16', '16', '0'))
        self.assertEqual(s['reconciliation']['status'], 'passed')

    def test_accelerated_deployment_clamps_and_moves_recycling(self):
        # Advance 1: P0 bundle clamps (1 item), P1 -> P0 (call 80, inv 70), P3 recycled bundle -> P2.
        # P0 80-70-5 = 5; P1 0; P2 0+50-10-40 = 0, reserve 0+10-10 = 0.
        s = run(stress('advance-1', advance=1))['stresses'][0]
        self.assertEqual(s['shift']['clampedToFirstPeriodItems'], 1)
        self.assertEqual(pacing(s['metrics'], 'calledMinor'), ['80', '0', '0', '0'])
        self.assertEqual(pacing(s['metrics'], 'closingCashMinor'), ['5', '0', '0', '0'])
        self.assertEqual(set(s['deltas'].values()), {'0'})

    def test_over_acceleration_retained_as_infeasible(self):
        # Advance 2: recycled 10 lands in P1 before the P2 retention -> pool -10 -> slice 1 rejects.
        r = run(stress('advance-2', advance=2), stress('lpB-half', overrides=[('lpB', 500000)]))
        s = r['stresses'][0]
        self.assertEqual((s['status'], s['errorCode'], s['metrics'], s['deltas'], s['reconciliation']),
                         ('infeasible_stressed_plan', 'RECYCLING_SOURCE_EXHAUSTED', None, None, None))
        self.assertEqual(s['shift']['clampedToFirstPeriodItems'], 2)
        self.assertEqual((r['computedStressCount'], r['infeasibleStressCount']), (1, 1))
        self.assertEqual(r['liquidityRequirement']['excludedInfeasibleStressIds'], ['advance-2'])

    def test_delayed_exits_and_beyond_term(self):
        # Delay 1: exit P2 -> P3, P3 cash 0+50-10-40 = 0. Delay 2: target index 4 >= 4 -> dropped
        # (receipt 50, LP dist 40) and P3 recycles from an empty pool -> infeasible.
        one, two = run(stress('delay-1', delay=1), stress('delay-2', delay=2))['stresses']
        self.assertEqual(pacing(one['metrics'], 'distributedMinor'), ['0', '0', '0', '40'])
        self.assertEqual(pacing(one['metrics'], 'closingCashMinor'), ['5', '0', '0', '0'])
        shift = two['shift']
        self.assertEqual((two['status'], two['errorCode'], shift['beyondTermExitItems'],
                          shift['droppedPortfolioDistributionsMinor'], shift['droppedLpDistributionsMinor']),
                         ('infeasible_stressed_plan', 'RECYCLING_SOURCE_EXHAUSTED', 1, '50', '40'))

    def test_recycling_limit_override(self):
        # Cumulative recycled 10: limit 5 rejects (RECYCLING_LIMIT); limit 20 leaves headroom 10.
        low, high = run(stress('limit-5', limit='5'), stress('limit-20', limit='20'))['stresses']
        self.assertEqual((low['status'], low['errorCode']), ('infeasible_stressed_plan', 'RECYCLING_LIMIT'))
        self.assertEqual((high['metrics']['recyclingHeadroomMinor'], high['axes']), ('10', ['recycling_limit']))

    def test_combined_stress_sets_liquidity_requirement(self):
        # Advance 1 + lpB pays 0: P0 call 80 -> 48/32, paid 48, cash 48-70-5 = -27; P1 -32; P2 -32; gap 32.
        r = run(stress('lpB-half', overrides=[('lpB', 500000)]), stress('combo', advance=1, overrides=[('lpB', 0)]))
        m = r['stresses'][1]['metrics']
        self.assertEqual(pacing(m, 'fundingGapMinor'), ['27', '32', '32', '32'])
        self.assertEqual((m['totalPaidMinor'], m['endingUnpaidCallsMinor'], m['endingUnfundedOriginalCommitmentMinor']),
                         ('48', '32', '52'))
        self.assertEqual((r['liquidityRequirement']['maxFundingGapMinor'], r['liquidityRequirement']['attainedBy']),
                         ('32', ['combo']))


class FundCashReconciliationTests(unittest.TestCase):
    def audit(self, config, plan):
        return fund_cash_reconciliation({'requestedAssurance': 'none', 'config': config, 'plan': plan})

    def test_session03_fixtures_reconcile(self):
        # Covers recalls, a defaulting LP and accelerated deployment from the slice-1 fixtures.
        for case in json.loads((TESTS / 'fund-cash-fixtures.json').read_text())['cases']:
            result = self.audit(case['input'], fund_cash_flow(case['input']))
            self.assertEqual(result['reconciliationStatus'], 'passed', case['id'])
            self.assertEqual(len(result['reconciliation']['checks']), 9)

    def test_tampered_outputs_fail_named_checks(self):
        plan = fund_cash_flow(base())
        cash = copy.deepcopy(plan)
        cash['periods'][0]['closingCashMinor'] = '7'  # expected 5 -> residual 2
        recycled = copy.deepcopy(plan)
        recycled['periods'][3]['cumulativeRecycledInvestmentMinor'] = '20'  # recycled counted twice -> residual 10
        call = copy.deepcopy(plan)
        call['periods'][0]['lps'][0]['ordinaryCallMinor'] = '31'  # allocation sums 51 vs 50
        for tampered, check, residual in ((cash, 'cash_roll_forward', '2'),
                                          (recycled, 'recycling_no_double_count', '10'),
                                          (call, 'call_allocation_conservation', '1')):
            result = self.audit(base(), tampered)
            failed = {c['check']: c['absoluteResidualMinor'] for c in result['reconciliation']['checks']
                      if c['status'] == 'failed'}
            self.assertEqual(result['reconciliationStatus'], 'failed')
            self.assertEqual(failed[check], residual)
        self.assertEqual(set(failed) - {'call_allocation_conservation'},
                         {'fulfillment_rule', 'called_paid_unpaid_reconciliation', 'commitment_reconciliation'})

    def test_structure_errors(self):
        plan = fund_cash_flow(base())
        short = {**plan, 'periods': plan['periods'][:3]}
        renamed = copy.deepcopy(plan)
        renamed['periods'][1]['lps'][0]['lpId'] = 'lpZ'
        for bad, code in ((short, 'PLAN_STRUCTURE'), ({**plan, 'modelVersion': 'x'}, 'PLAN_STRUCTURE'),
                          (renamed, 'PLAN_STRUCTURE')):
            with self.assertRaises(NumericalError) as caught:
                self.audit(base(), bad)
            self.assertEqual(caught.exception.code, code)


class ValidationTests(unittest.TestCase):
    def test_invalid_stress_inputs(self):
        for stresses, code in [
            ([], 'STRESS_LIMIT'),
            ([stress('none')], 'EMPTY_STRESS'),
            ([stress('a', delay=1), stress('a', delay=2)], 'DUPLICATE_STRESS'),
            ([stress('ghost', overrides=[('lpC', 0)])], 'UNKNOWN_LP'),
            ([stress('dup', overrides=[('lpA', 0), ('lpA', 1)])], 'DUPLICATE_LP'),
            ([stress('far', advance=120)], 'INVALID_INTEGER'),
            ([stress('ppm', overrides=[('lpA', 1000001)])], 'INVALID_INTEGER'),
            ([stress('neg', limit='-1')], 'NEGATIVE_DOMAIN'),
        ]:
            with self.assertRaises(NumericalError) as caught:
                run(*stresses)
            self.assertEqual(caught.exception.code, code)

    def test_immutability_and_proof_required(self):
        combo = stress('combo', advance=1, overrides=[('lpB', 0)])
        c = {'requestedAssurance': 'none', 'base': base(), 'stresses': [combo]}
        r = {'requestedAssurance': 'none', 'config': base(), 'plan': fund_cash_flow(base())}
        before = copy.deepcopy((c, r))
        fund_cash_stress(c)
        fund_cash_reconciliation(r)
        self.assertEqual((c, r), before)
        for entry, config in ((fund_cash_stress, c), (fund_cash_reconciliation, r)):
            result = entry({**config, 'requestedAssurance': 'proof_required'})
            self.assertEqual((result['computationStatus'], result['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_reference_study_spec_executes(self):
        name = 'fund-cash-stress-2026-12-04'
        spec = json.loads((TESTS / 'reference_studies' / (name + '-inputs.json')).read_text())
        self.assertEqual(spec['profile'], name)
        self.assertEqual(len(execute(spec)), 8)


if __name__ == '__main__':
    unittest.main()
