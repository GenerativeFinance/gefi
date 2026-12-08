"""Synthetic quote decisions only: no credentials or payment transmission."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.payment_quote_decision import recommend_payment_quote as decide, validate_payment_quote as validate

FIXTURE=Path(__file__).resolve().parents[3]/'evaluation/fixtures/gfm14-quote-decision-v1.json'


class PaymentQuoteDecisionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):cls.cases={c['id']:c for c in json.loads(FIXTURE.read_text())['cases']}
    def result(self,cid):return decide(self.cases[cid]['input'])

    def test_nested_principal_fees_and_per_currency_ledger(self):
        r=self.result('base-nested-fees');route=r['recommendedRoute'];h1,h2=route['hops']
        self.assertEqual((h1['amountInMinor'],h1['feeMinor'],h1['netMinor'],h1['amountOutMinor']),('10000','20','9980','4990'))
        self.assertEqual((h2['amountInMinor'],h2['feeMinor'],h2['netMinor'],h2['amountOutMinor']),('4990','15','4975','7960'))
        self.assertEqual(route['feesByCurrency'],{'GBP':'15','USD':'20'})
        self.assertEqual(route['totalCostDestinationMinor'],{'numerator':'40','denominator':'1'})

    def test_forward_inverse_and_minor_digit_scaling(self):
        a=self.result('forward-quote')['recommendedRoute'];b=self.result('inverse-quote')['recommendedRoute']
        self.assertEqual(a['landedAmountMinor'],b['landedAmountMinor']);self.assertEqual(a['landedAmountMinor'],'7912')
        self.assertEqual(b['hops'][0]['quote']['effectiveRate'],{'numerator':'4','denominator':'5'})
        self.assertEqual(self.result('different-minor-digits')['recommendedRoute']['landedAmountMinor'],'14835')

    def test_expiry_at_request_or_later_leg_cannot_be_successful(self):
        self.assertIsNone(self.result('quote-expiry-at-request')['recommendedRoute'])
        r=self.result('later-hop-expiry-exact')
        self.assertEqual(r['recommendedRoute']['routeId'],'D')
        self.assertEqual([x['routeId'] for x in r['feasibleRoutes']],['D'])
        self.assertIn('expired_quote',{x['reason'] for x in r['rejectedRoutes'][0]['rejectionReasons']})
        self.assertEqual(self.result('quote-valid-one-second')['result'],'route_recommended')

    def test_future_and_stale_quotes_are_excluded_at_declared_cutoff(self):
        for cid in ('quote-after-information-cutoff','stale-expired-fx'):
            r=self.result(cid)
            self.assertEqual(r['recommendedRoute']['routeId'],'H1>H2')
            self.assertEqual([x['routeId'] for x in r['feasibleRoutes']],['H1>H2'])
        self.assertEqual(self.result('quote-after-information-cutoff')['withheldQuotes']['quoteIds'],['QD'])

    def test_partial_outage_composes_actual_surviving_route_body_and_rank(self):
        r=self.result('partial-hop-outage')
        self.assertEqual(r['recommendationWithoutOutages'],'H1>H2')
        self.assertEqual(r['recommendedRoute']['routeId'],'D')
        self.assertEqual(r['recommendedRoute']['landedAmountMinor'],'7912')
        self.assertEqual(r['recommendedRoute']['rank'],1)
        removed=next(x for x in r['rejectedRoutes'] if x['routeId']=='H1>H2')
        self.assertEqual(removed['rejectionReasons'],[{'hopId':'H2','reason':'declared_outage','outageId':'out-h2'}])

    def test_provider_window_and_both_outage_endpoints(self):
        self.assertEqual(self.result('partial-provider-outage')['recommendedRoute']['routeId'],'D')
        self.assertEqual(self.result('outage-end-exclusive')['recommendedRoute']['routeId'],'H1>H2')
        self.assertEqual(self.result('outage-start-at-arrival')['recommendedRoute']['routeId'],'D')

    def test_no_survivor_and_truncated_search_never_look_successful(self):
        for cid,status in [('all-routes-out','no_feasible_route'),('truncated-no-survivor','undetermined_search_truncated')]:
            r=self.result(cid);self.assertEqual(r['result'],status)
            self.assertIsNone(r['recommendedRoute']);self.assertEqual(r['feasibleRoutes'],[])
        self.assertEqual(self.result('truncated-no-survivor')['selectionOptimality'],'bounded_candidates_only')

    def test_caller_selected_fee_tier_boundary_and_ceiling(self):
        for n,fee,landed in [(9999,'110','7911'),(10000,'110','7912'),(10001,'56','7956')]:
            with self.subTest(amount=n):
                r=self.result('fee-tier-'+str(n));route=r['recommendedRoute']
                self.assertEqual(route['hops'][0]['feeMinor'],fee);self.assertEqual(route['landedAmountMinor'],landed)
                self.assertEqual(r['feeTierSelection'],'caller_selected_flat_quote_terms_only')

    def test_liquidity_checked_before_fees_at_every_leg(self):
        self.assertEqual(self.result('liquidity-exact-boundaries')['recommendedRoute']['routeId'],'H1>H2')
        for cid in ('first-hop-insufficient-liquidity','second-hop-insufficient-liquidity'):
            self.assertEqual(self.result(cid)['recommendedRoute']['routeId'],'D')
        self.assertEqual(self.result('all-liquidity-insufficient')['result'],'no_feasible_route')
        self.assertIsNone(self.result('all-liquidity-insufficient')['recommendedRoute'])

    def test_excess_fees_and_unsupported_quote_contracts_fail_closed(self):
        self.assertIsNone(self.result('fees-exceed-principal')['recommendedRoute'])
        for cid in ('invalid-quote-direction','unsupported-tier-table'):
            with self.subTest(case=cid),self.assertRaises(NumericalError) as e:self.result(cid)
            self.assertEqual({'code':e.exception.code,'field':e.exception.field},self.cases[cid]['expectedError'])

    def test_readback_cannot_reuse_other_payment_quote_or_outage_context(self):
        c=deepcopy(self.cases['base-nested-fees']['input']);r=decide(c)
        for mutate in (lambda x:x['router']['payment'].update(paymentId='other-payment'),
                       lambda x:x['router']['hops'][1]['fxQuote'].update(quoteId='other-offer'),
                       lambda x:x.update(outages=self.cases['partial-hop-outage']['input']['outages']),
                       lambda x:x['router']['payment'].update(requestTime='2026-03-02T11:00:00Z')):
            changed=deepcopy(c);mutate(changed)
            with self.assertRaises(ValueError):validate(changed,r)

    def test_valid_old_quote_is_not_mislabeled_as_independently_fresh_or_executed(self):
        c=deepcopy(self.cases['forward-quote']['input']);c['router']['hops'][0]['fxQuote']['quotedAt']='2025-01-01T00:00:00Z'
        r=decide(c)
        self.assertEqual(r['fxStalenessPolicy'],'quoted_at_and_expires_at_only')
        self.assertEqual(r['quoteAuthenticity'],'not_assessed')
        self.assertEqual(r['executionStatus'],'not_requested')
        self.assertEqual(r['paymentInitiation'],'not_supported_recommendation_only')
        c['router']['payment']['requestTime']='2026-03-02T11:00:00Z'
        self.assertIsNone(decide(c)['recommendedRoute'])
        with self.assertRaises(ValueError):validate(c,r)

    def test_inputs_immutable_and_accepted_ranking_independent_of_hop_order(self):
        c=deepcopy(self.cases['base-nested-fees']['input']);before=deepcopy(c);a=decide(c);self.assertEqual(c,before)
        c['router']['hops'].reverse();b=decide(c)
        self.assertEqual(a['feasibleRoutes'],b['feasibleRoutes']);self.assertEqual(a['rejectedRoutes'],b['rejectedRoutes'])


if __name__=='__main__':unittest.main()
