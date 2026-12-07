"""GF-M75 model-local boundary, independently reconciled proposals; no trade execution."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
sys.path.insert(0, str(ENGINE))
from gefi_quant.cash import NumericalError
from gefi_quant.strategy_nonlinear_costs import VERSION, construct_with_convex_costs


def fraction(value):
    return Fraction(int(value['numerator']), int(value['denominator']))


class StrategyDeclaration(unittest.TestCase):
    def setUp(self):
        folder = ENGINE / 'declarations'
        self.declaration = json.loads((folder / (VERSION+'.json')).read_bytes())
        self.example = json.loads((folder / (VERSION+'-example.json')).read_bytes())
        self.cases = {c['id']: c for c in self.example['cases']}
        self.input = Draft202012Validator(self.declaration['inputSchema'], format_checker=FormatChecker())
        self.output = Draft202012Validator(self.declaration['outputSchema'], format_checker=FormatChecker())

    def test_closed_schemas_complete_source_closure_and_frozen_evidence(self):
        for schema in (self.input.schema, self.output.schema):
            Draft202012Validator.check_schema(schema)
        producer = self.declaration['producer']
        self.assertEqual(producer['entry'], construct_with_convex_costs.__module__+'.'+construct_with_convex_costs.__name__)
        self.assertEqual(producer['modelVersionId'], VERSION.replace('.', '_'))
        for pin in [producer, *producer['dependencies']]:
            self.assertEqual(sha256((PLATFORM / pin['path']).read_bytes()).hexdigest(), pin['sha256'])
        spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
        closure = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(closure)
        self.assertEqual(closure.closure(ENGINE, PLATFORM / producer['path']),
                         sorted(p['path'].removeprefix('services/quant-engine/') for p in producer['dependencies']))
        evidence = self.declaration['evidence']
        for key in ('referenceInput', 'referenceObservations'):
            self.assertEqual(sha256((PLATFORM / evidence[key]).read_bytes()).hexdigest(), evidence[key+'Sha256'])
        frozen = json.loads((PLATFORM / evidence['referenceObservations']).read_bytes())
        for case in frozen['cases']:
            if 'computationStatus' in case['observed']:
                self.assertEqual(construct_with_convex_costs(case['input']), case['observed'])

    def test_all_nineteen_worked_interfaces_and_state_branches_reexecute(self):
        self.assertEqual(len(self.cases), 19)
        states = set()
        for case in self.cases.values():
            with self.subTest(case=case['id']):
                supplied = deepcopy(case['input'])
                self.input.validate(supplied)
                observed = construct_with_convex_costs(supplied)
                self.output.validate(observed)
                self.assertEqual(observed, case['output'])
                self.assertEqual(supplied, case['input'])
                self.assertEqual(observed['configurationSha256'], sha256(json.dumps(
                    supplied, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest())
                states.add(observed['computationStatus'])
        self.assertEqual(states, {'blocked', 'computed_provisional', 'infeasible_cost_aware_constraints',
                                 'unavailable_candidate_limit', 'not_run_baseline_infeasible_constraints',
                                 'not_run_baseline_unavailable_no_eligible_signal'})

    def test_independent_lot_cash_turnover_and_nonlinear_cost_identity(self):
        out = self.example['output']
        aware = out['costAware']
        targets = {r['assetId']: r['targetShares'] for r in aware['targets']}
        self.assertEqual(targets, {'A':140, 'B':-40, 'C':0, 'D':0})
        # 140*3000 - 40*7000 = 140000 invested; residual 860000, total NAV 1e6.
        self.assertEqual(sum(fraction(r['targetExposureMinor']) for r in aware['targets']), 140000)
        self.assertEqual(fraction(aware['residualCashMinor']), 860000)
        self.assertEqual(fraction(aware['oneWayTurnover']), Fraction(31,100))
        costs = aware['stages']['costs']
        # A:40*.001*3000+40*.01*3000=1320; B:20*.001*7000+20*.01*7000=1540;
        # D:10*.001*4000+10*.01*4000+5*.05*4000=1440; C=0.
        self.assertEqual({r['assetId']:fraction(r['costMinor']) for r in costs['assets']},
                         {'A':1320, 'B':1540, 'C':0, 'D':1440})
        self.assertEqual(fraction(costs['totalCostMinor']), 4300)
        self.assertEqual([fraction(s['costChargedMinor']) for s in aware['stages'].values()].count(0), 2)
        self.assertEqual(fraction(aware['objective']['net']), Fraction(1866,100000))
        self.assertEqual(fraction(out['comparison']['baselineUnderConvexCost']['repricedCostMinor']), 13250)
        self.assertEqual(out['comparison']['baselineUnderConvexCost']['costUse'], 'evaluation_only_not_charged')
        self.assertEqual([(r['run'],fraction(r['chargedMinor'])) for r in out['costChargeLedger']],
                         [('baseline',799),('costAware',4300)])

    def test_proof_blocked_and_failed_outputs_cannot_be_upgraded(self):
        blocked = self.cases['proof_required']['output']
        self.assertEqual(blocked['code'], 'UNSUPPORTED_CAPABILITY')
        for key, value in [('experimentStatus','passed'), ('assurance','verified'), ('code','ACCEPTED')]:
            forged = {**blocked, key:value}
            with self.assertRaises(ValidationError):
                self.output.validate(forged)
        for name in ('candidate_limit','lot_grid_has_no_candidate','baseline_infeasible_retained'):
            failed = deepcopy(self.cases[name]['output'])
            failed['costAware']['targets'] = self.example['output']['costAware']['targets']
            with self.assertRaises(ValidationError):
                self.output.validate(failed)
        forged = deepcopy(self.example['output'])
        forged['baseline']['executionStatus'] = 'executed'
        with self.assertRaises(ValidationError):
            self.output.validate(forged)

    def test_unknown_fields_absence_boolean_and_numeric_money_are_rejected(self):
        for alter in (
            lambda c:c.update(tenantOverride='other'),
            lambda c:c.pop('requestedAssurance'),
            lambda c:c['construction']['portfolio'].update(navMinor=1000000),
            lambda c:c['construction']['signalPolicy'].update(horizonDays=True),
            lambda c:c['convexCostModel'].update(impactExponent='3'),
        ):
            c = deepcopy(self.example['input'])
            alter(c)
            with self.assertRaises(ValidationError):
                self.input.validate(c)
        c = deepcopy(self.example['input'])
        c['construction']['signals'][0]['score'] = None
        with self.assertRaises(ValidationError):
            self.input.validate(c)

    def test_calendar_alignment_convexity_and_signed_limits_are_runtime_checks(self):
        for alter, code in (
            (lambda c:c['construction']['signals'][0].update(asOf='2026-12-02'),'LOOK_AHEAD'),
            (lambda c:c['construction']['signals'][0].update(asOf='2026-02-30'),'INVALID_DATE'),
            (lambda c:c['construction']['riskModel']['annualisedVol'].update(A='0'),'NONPOSITIVE_VOLATILITY'),
            (lambda c:c['convexCostModel']['tiers'][1].update(marginalRate='0'),'COST_NOT_CONVEX'),
            (lambda c:c['construction']['portfolio'].update(navMinor='9223372036854775808'),'AMOUNT_RANGE'),
        ):
            c = deepcopy(self.example['input'])
            alter(c)
            with self.assertRaises(NumericalError) as error:
                construct_with_convex_costs(c)
            self.assertEqual(error.exception.code, code)

    def test_irrational_impact_enclosure_and_unavailable_risk_are_distinct(self):
        out = self.cases['irrational_cost_enclosure']['output']
        row = out['comparison']['baselineUnderConvexCost']['assets'][0]
        low, high = map(fraction,row['impactEnclosureMinor'])
        self.assertLessEqual((low/30000)**2, Fraction(1,3))
        self.assertGreaterEqual((high/30000)**2, Fraction(1,3))
        self.assertEqual(high-low, Fraction(1,10**26))
        self.assertEqual(fraction(row['impactCostMinor']), high)
        for name in ('missing_risk','no_signals'):
            unavailable = self.cases[name]['output']
            self.assertIsNone(unavailable['comparison'])
            self.assertIsNone(unavailable['costAware']['targets'])
            self.assertEqual(fraction(unavailable['costChargeLedger'][0]['chargedMinor']),0)


if __name__ == '__main__':
    unittest.main()
