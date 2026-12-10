"""vol-arb-black76-residual-1.0.0 (GF-M64, #176): the declaration pins the exact producer the GF-M64 admission measured,
its worked example is hand-derived, and the producer's row-level crossed-quote exclusion is declared as it is. The
registered GF-M64 protocol still expects a whole-request CROSSED_QUOTE refusal, so the retained failed outcome
(controlled-refusal-mismatch-count = 1) is preserved, not repaired."""
import ast
import copy
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
from statistics import NormalDist
import sys
import unittest

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
Q = ROOT / 'services/quant-engine'
sys.path.insert(0, str(Q))
from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.vol_arb import VERSION, vol_arb  # noqa: E402

D = json.loads((Q / 'declarations' / f'{VERSION}.json').read_bytes())
E = json.loads((Q / 'declarations' / f'{VERSION}-example.json').read_bytes())
PROTOCOL = 'evaluation/gfm_protocols/GF-M64.json'
STUDY = 'services/quant-engine/tests/reference_studies/vol-arb-2026-12-04'
N = NormalDist()


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def black76(f, k, d, t, vol, kind):
    # Textbook Black76 with statistics.NormalDist, independent of the producer's erfc/log1p/parity formulation.
    s = vol * math.sqrt(t)
    d1 = math.log(f / k) / s + s / 2
    d2 = d1 - s
    call = d * (f * N.cdf(d1) - k * N.cdf(d2))
    return (call if kind == 'call' else call - d * (f - k)), d1


def close(a, b, rel=1e-12):
    return abs(a - b) <= rel * max(1.0, abs(b))


class VolArbDeclaration(unittest.TestCase):
    def test_schemas_example_identity_and_blocked_output(self):
        for key in ('inputSchema', 'outputSchema'):
            Draft202012Validator.check_schema(D[key])
        Draft202012Validator(D['inputSchema']).validate(E['input'])
        out = vol_arb(copy.deepcopy(E['input']))
        self.assertEqual(out, E['output'])
        Draft202012Validator(D['outputSchema']).validate(out)
        blocked = vol_arb({**copy.deepcopy(E['input']), 'requestedAssurance': 'proof_required'})
        Draft202012Validator(D['outputSchema']).validate(blocked)
        self.assertEqual((blocked['computationStatus'], blocked['code'], 'quotes' in blocked), ('blocked', 'UNSUPPORTED_CAPABILITY', False))
        p = D['producer']
        self.assertEqual((p['version'], p['modelVersionId'], p['module'], D['experimentId'], D['modelDefinitionId']),
                         (VERSION, 'vol-arb-black76-residual-1_0_0', 'gefi_quant.vol_arb', 'GF-M64', 'model-options-vol-arb-engine'))
        protocol = json.loads((ROOT / PROTOCOL).read_bytes())
        self.assertEqual((protocol['engine'], protocol['modelDefinitionId']), (p['module'], D['modelDefinitionId']))
        # The frozen study's run recorded the module bytes it measured; they are exactly the pinned producer.
        observed = json.loads((ROOT / f'{STUDY}-observed.json').read_bytes())
        self.assertEqual(observed['moduleSha256'], p['sha256'])
        self.assertEqual(observed['inputSha256'], protocol['population']['inputSha256'])
        self.assertEqual((out['permittedUse'], out['experimentStatus']), ('research_analysis_only_no_execution', 'not_run'))

    def test_hand_derivation_from_the_inputs(self):
        # Re-derived from the example input alone; the producer is not called here.
        c = E['input']
        vol = float(F(c['surface']['expiries'][0]['volatility']))
        cost, financing = float(F(c['costs']['transactionCostPerUnit'])), float(F(c['costs']['financingRateAnnual']))
        shift = float(F(c['hedgeScenarios'][0]['forwardShift']))
        calibration = set(c['surface']['calibrationQuoteIds'])
        rows = {r['id']: r for r in E['output']['quotes']}
        expected_cls = {'c45': 'model_inside_bid_ask', 'c50': 'quote_rich_model_below_bid', 'p55': 'quote_cheap_model_above_ask'}
        residuals = {'calibration': [], 'holdout': []}
        for q in c['quotes']:
            bid, ask = F(q['bid']), F(q['ask'])
            if bid > ask:
                continue
            f, k, d, t = (float(F(q[x])) for x in ('forward', 'strike', 'discountFactor', 'yearFraction'))
            self.assertEqual(t, 1.0)  # 2026-01-01 -> 2027-01-01 is 365 days, ACT/365F
            model, d1 = black76(f, k, d, t, vol, q['optionType'])
            mid = float((bid + ask) / 2)
            if model < float(bid):
                edge, cls = float(bid) - model, 'quote_rich_model_below_bid'
            elif model > float(ask):
                edge, cls = model - float(ask), 'quote_cheap_model_above_ask'
            else:
                edge, cls = 0.0, 'model_inside_bid_ask'
            fin = model * financing * t
            net = edge - cost - fin if edge > 0 else 0.0
            if edge > 0:
                self.assertGreater(net, 0)  # both edges survive costs in this example
            row = rows[q['id']]
            self.assertEqual((row['classification'], cls), (expected_cls[q['id']], expected_cls[q['id']]))
            self.assertEqual(row['role'], 'calibration' if q['id'] in calibration else 'holdout')
            for key, value in (('modelPrice', model), ('mid', mid), ('priceResidualMidMinusModel', mid - model),
                               ('grossEdgePerUnit', edge), ('financingCostPerUnit', fin), ('netEdgePerUnit', net)):
                self.assertTrue(close(row[key], value), (q['id'], key, row[key], value))
            delta = d * (N.cdf(d1) if q['optionType'] == 'call' else N.cdf(d1) - 1)
            self.assertTrue(close(row['greeks']['deltaForward'], delta))
            bumped, _ = black76(f * (1 + shift), k, d, t, vol, q['optionType'])
            h = row['hedgeScenarios'][0]
            self.assertTrue(close(h['hedgedPnL'], (bumped - model) - delta * f * shift), q['id'])
            residuals[row['role']].append(mid - model)
        # c50 was quoted at 0.35 and p55 at 0.25 around a 0.30 surface: +5 and -5 vol points (solver tolerance 1e-10).
        self.assertAlmostEqual(rows['c50']['volPointResidual'], 5.0, places=6)
        self.assertAlmostEqual(rows['p55']['volPointResidual'], -5.0, places=6)
        fit = E['output']['fit']
        rmse = math.sqrt(sum(x * x for x in residuals['holdout']) / len(residuals['holdout']))
        self.assertEqual((fit['calibrationCount'], fit['holdoutCount']), (1, 2))
        self.assertTrue(close(fit['holdoutRmse'], rmse))
        self.assertLess(abs(fit['calibrationRmse']), 1e-9)  # c45 mid is its 0.30 price rounded to 12 decimals
        self.assertEqual(E['output']['arbitrageDiagnostics'], [])

    def test_crossed_quote_is_a_row_exclusion_and_the_registered_failure_is_kept(self):
        # Worked example: c60 has bid > ask. It is kept as an excluded row; every other quote is still priced.
        c60 = next(q for q in E['input']['quotes'] if q['id'] == 'c60')
        self.assertGreater(F(c60['bid']), F(c60['ask']))
        row = next(r for r in E['output']['quotes'] if r['id'] == 'c60')
        self.assertEqual(row, {'id': 'c60', 'role': 'holdout', 'quoteStatus': 'excluded_invalid_quote', 'classification': 'excluded', 'code': 'CROSSED_QUOTE'})
        self.assertEqual(E['output']['computationStatus'], 'computed_provisional')
        self.assertEqual(sum('modelPrice' in r for r in E['output']['quotes']), 3)
        # The GF-M64 measure's crossed-quote mutation (swap bid and ask of the base case's first quote), on the frozen study.
        protocol = json.loads((ROOT / PROTOCOL).read_bytes())
        grid = protocol['population']['perturbationGrid']
        study = json.loads((ROOT / f'{STUDY}-inputs.json').read_bytes())
        self.assertEqual(hashlib.sha256((ROOT / f'{STUDY}-inputs.json').read_bytes()).hexdigest(), protocol['population']['inputSha256'])
        base = copy.deepcopy(next(case['input'] for case in study['cases'] if case['id'] == grid['base']))
        q = base['quotes'][0]
        q['bid'], q['ask'] = q['ask'], q['bid']
        out = vol_arb(base)  # no NumericalError: the request is not refused
        self.assertNotIn('errorCode', out)
        self.assertEqual(out['computationStatus'], 'computed_provisional')
        rows = {r['id']: r for r in out['quotes']}
        self.assertEqual((rows['c90']['classification'], rows['c90']['code']), ('excluded', 'CROSSED_QUOTE'))
        self.assertEqual(sorted(i for i, r in rows.items() if 'modelPrice' in r), ['c100', 'c110'])
        # The registered expectation is unchanged: a whole-request refusal. That disagreement is the retained failure.
        refusal = next(r for r in grid['refusals'] if r['id'] == 'crossed-quote')
        self.assertEqual(refusal['expectedErrorCode'], 'CROSSED_QUOTE')
        admission = D['evidence']['admission']
        self.assertEqual((admission['status'], admission['failingCriterion'], admission['observed']), ('failed', 'controlled-refusal-mismatch-count', 1))
        self.assertIn('NOT a whole-request refusal', D['refusals']['crossedQuote'])
        self.assertEqual(D['evidence']['protocol'], {'path': PROTOCOL, 'sha256': sha(PROTOCOL)})

    def test_typed_refusals(self):
        def refused(mutate):
            c = copy.deepcopy(E['input'])
            mutate(c)
            with self.assertRaises(NumericalError) as ctx:
                vol_arb(c)
            return ctx.exception.code
        s = lambda **kw: (lambda c: c['surface'].update(**kw))
        self.assertEqual(refused(s(model='sabr')), 'UNSUPPORTED_SURFACE_MODEL')
        self.assertEqual(refused(s(fittingObjective='price_least_absolute')), 'FITTING_OBJECTIVE')
        self.assertEqual(refused(s(calibrationQuoteIds=['c45', 'c45'])), 'CALIBRATION_IDS')
        self.assertEqual(refused(s(calibrationQuoteIds=['c999'])), 'CALIBRATION_ID_NOT_QUOTED')
        self.assertEqual(refused(s(expiries=[{'expiryDate': '2027-01-01', 'volatility': '0'}])), 'SURFACE_DOMAIN')
        self.assertEqual(refused(lambda c: c['costs'].update(transactionCostPerUnit='-0.01')), 'COST_DOMAIN')
        self.assertEqual(refused(lambda c: c['costs'].update(financingRateAnnual='1.5')), 'COST_DOMAIN')
        self.assertEqual(refused(lambda c: c.update(hedgeScenarios=[{'id': 'w', 'forwardShift': '-1', 'volShift': '0'}])), 'SCENARIO_DOMAIN')
        self.assertEqual(refused(lambda c: c.pop('costs')), 'INPUT_FIELDS')
        for code in ('UNSUPPORTED_SURFACE_MODEL', 'FITTING_OBJECTIVE', 'CALIBRATION_IDS', 'CALIBRATION_ID_NOT_QUOTED', 'COST_DOMAIN', 'SCENARIO_DOMAIN'):
            self.assertIn(code, D['refusals']['typed'])

    def test_frozen_study_outputs_match_the_declared_schema(self):
        study = json.loads((ROOT / f'{STUDY}-inputs.json').read_bytes())
        output = Draft202012Validator(D['outputSchema'])
        computed = 0
        for case in study['cases']:
            Draft202012Validator(D['inputSchema']).validate(case['input'])
            try:
                out = vol_arb(copy.deepcopy(case['input']))
            except NumericalError as error:
                self.assertEqual((case['id'], error.code), ('calibration-id-must-exist', 'CALIBRATION_ID_NOT_QUOTED'))
                continue
            output.validate(out)
            computed += 1
        self.assertEqual(computed, len(study['cases']) - 1)

    def test_pins_cover_the_import_closure_and_evidence(self):
        pins = {p['path']: p['sha256'] for p in [D['producer'], *D['producer']['dependencies']]}
        visited = set()

        def walk(name):
            path = f'services/quant-engine/gefi_quant/{name}.py'
            if path in visited:
                return
            visited.add(path)
            source = (ROOT / path).read_bytes()
            self.assertEqual(hashlib.sha256(source).hexdigest(), pins[path], path)
            for node in ast.walk(ast.parse(source)):
                if isinstance(node, ast.ImportFrom) and node.level == 1:
                    walk(node.module)
        walk('vol_arb')
        visited.add('services/quant-engine/gefi_quant/__init__.py')
        self.assertEqual(pins['services/quant-engine/gefi_quant/__init__.py'], sha('services/quant-engine/gefi_quant/__init__.py'))
        self.assertEqual(visited, set(pins))
        for key, item in D['evidence'].items():
            if 'path' in item:
                self.assertEqual(sha(item['path']), item['sha256'], key)


if __name__ == '__main__':
    unittest.main()
