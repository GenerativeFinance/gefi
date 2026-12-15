"""Write the vol-arb-black76-residual-1.1.0 declaration and worked example (GF-M64, #176).

The 1.1.0 declaration is derived from the committed 1.0.0 declaration, which is read and never written: the input
schema gains the required widthRule, the computed output gains the width fields and the unit-labelled per-role fit, and
the producer pins become vol_arb_width.py plus the files it runs. The example is the 1.0.0 example input with a 0.013
relative width limit, which removes c50 (relative spread 0.0147) from the holdout fit.

Usage, from platform/services/quant-engine: python3 tests/record_vol_arb_width_declaration.py
Refuses to overwrite an existing 1.1.0 declaration or example.
"""
import copy
import hashlib
import json
import sys
from pathlib import Path

Q = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Q))
from gefi_quant import vol_arb_width as w  # noqa: E402

DECL = Q / 'declarations'
BASE = DECL / 'vol-arb-black76-residual-1.0.0.json'
BASE_EXAMPLE = DECL / 'vol-arb-black76-residual-1.0.0-example.json'
OUT = DECL / f'{w.VERSION}.json'
OUT_EXAMPLE = DECL / f'{w.VERSION}-example.json'
LIMIT = '0.013'


def pin(rel):
    return {'path': rel, 'sha256': hashlib.sha256((Q.parent.parent / rel).read_bytes()).hexdigest()}


def width_input_schema(base):
    s = copy.deepcopy(base)
    s['properties']['widthRule'] = {
        'type': 'object',
        'properties': {'basis': {'const': w.WIDTH_BASIS},
                       'maxRelativeSpread': {'type': 'string', 'pattern': r'^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?$'}},
        'required': ['basis', 'maxRelativeSpread'], 'additionalProperties': False}
    s['required'] = [*s['required'], 'widthRule']
    return s


def width_output_schema(base, input_schema):
    s = copy.deepcopy(base)
    computed, blocked = s['oneOf']
    for branch in (computed, blocked):
        branch['properties']['modelVersion'] = {'const': w.VERSION}
    p = computed['properties']
    priced, excluded, unpriced = p['quotes']['items']['oneOf']
    within = copy.deepcopy(priced)
    within['properties'].update(relativeSpread={'type': 'number', 'minimum': 0}, widthStatus={'const': 'within_limit'})
    within['required'] = [*within['required'], 'relativeSpread', 'widthStatus']
    wide = copy.deepcopy(priced)
    wide['properties'].update(classification={'const': 'excluded_spread_too_wide'},
                              classificationBeforeWidthRule=copy.deepcopy(priced['properties']['classification']),
                              relativeSpread={'type': ['number', 'null'], 'minimum': 0},
                              widthStatus={'enum': ['too_wide', 'mid_zero']})
    wide['required'] = [*wide['required'], 'classificationBeforeWidthRule', 'relativeSpread', 'widthStatus']
    rows = [within, wide]
    for row in (excluded, unpriced):
        row = copy.deepcopy(row)
        row['properties'].update(relativeSpread={'type': 'null'}, widthStatus={'const': 'not_priced'})
        row['required'] = [*row['required'], 'relativeSpread', 'widthStatus']
        rows.append(row)
    p['quotes']['items']['oneOf'] = rows
    role = {'type': 'object', 'properties': {
        'priceRmse': {'type': ['number', 'null'], 'minimum': 0}, 'priceRmseUnit': {'const': w.PRICE_RMSE_UNIT},
        'priceCount': {'type': 'integer', 'minimum': 0},
        'volPointRmse': {'type': ['number', 'null'], 'minimum': 0}, 'volPointRmseUnit': {'const': w.VOL_RMSE_UNIT},
        'volCount': {'type': 'integer', 'minimum': 0}, 'pricedWithoutImpliedVolatility': {'type': 'integer', 'minimum': 0},
        'excludedSpreadTooWide': {'type': 'integer', 'minimum': 0}}, 'additionalProperties': False}
    role['required'] = list(role['properties'])
    base_fit = copy.deepcopy(p['fit'])
    base_fit['properties'].update(rmseUnit={'const': w.PRICE_RMSE_UNIT}, widthRuleApplied={'const': False})
    base_fit['required'] = [*base_fit['required'], 'rmseUnit', 'widthRuleApplied']
    p['fit'] = {'type': 'object', 'properties': {'calibration': role, 'holdout': copy.deepcopy(role),
                                                  'holdoutDefinition': copy.deepcopy(base_fit['properties']['holdoutDefinition']),
                                                  'baseProducerFit': base_fit},
                'required': ['calibration', 'holdout', 'holdoutDefinition', 'baseProducerFit'], 'additionalProperties': False}
    p['baseProducerVersion'] = {'const': 'vol-arb-black76-residual-1.0.0'}
    p['baseConfigurationSha256'] = {'type': 'string', 'pattern': '^[0-9a-f]{64}$'}
    p['widthRule'] = {'type': 'object', 'properties': {
        'basis': {'const': w.WIDTH_BASIS}, 'maxRelativeSpread': {'type': 'number', 'exclusiveMinimum': 0, 'maximum': 2},
        'limitInclusive': {'const': True}, 'spreadDefinition': {'type': 'string'}},
        'required': ['basis', 'maxRelativeSpread', 'limitInclusive', 'spreadDefinition'], 'additionalProperties': False}
    p['limitations'] = {'const': list(w.LIMITATIONS)}
    p['input'] = copy.deepcopy(input_schema)
    computed['required'] = [*computed['required'], 'baseProducerVersion', 'baseConfigurationSha256', 'widthRule']
    return s


def main():
    if OUT.exists() or OUT_EXAMPLE.exists():
        raise SystemExit(f'refusing to overwrite {OUT.name} or {OUT_EXAMPLE.name}')
    base = json.loads(BASE.read_bytes())
    d = copy.deepcopy(base)
    root = 'services/quant-engine/'
    d['producer'] = {**pin(root + 'gefi_quant/vol_arb_width.py'), 'version': w.VERSION,
                     'modelVersionId': w.VERSION.replace('.', '_'), 'module': 'gefi_quant.vol_arb_width',
                     'entry': 'gefi_quant.vol_arb_width.vol_arb_width',
                     'dependencies': [*base['producer']['dependencies'], pin(root + 'gefi_quant/vol_arb.py')]}
    d['operationScope'] = (base['operationScope'] + '_with_unit_labelled_per_role_fit_errors_and_a_caller_declared_relative_width_rule')
    d['units'] = {**base['units'],
                  'priceRmse': f'{w.PRICE_RMSE_UNIT}: root mean square of priceResidualMidMinusModel over the role\'s scored rows',
                  'volPointRmse': f'{w.VOL_RMSE_UNIT}: root mean square of volPointResidual over the role\'s scored rows with an implied volatility',
                  'relativeSpread': 'dimensionless (ask - bid) / ((bid + ask) / 2), exact from the quoted decimals, reported as binary64'}
    d['rounding'] = {**base['rounding'], 'widthRule': 'The width comparison is exact rational arithmetic on the quoted decimals; '
                     'only the reported relativeSpread is binary64.'}
    d['missingValues'] = {**base['missingValues'], 'widthRule': 'Required: a missing widthRule is INPUT_FIELDS, never a default. '
                          'A priced quote with a zero mid is mid_zero and excluded like too_wide.',
                          'fit': 'Per role: priceRmse null when no scored row; volPointRmse null when no scored row has an implied '
                          'volatility, and pricedWithoutImpliedVolatility counts the scored rows without one. baseProducerFit is '
                          '1.0.0\'s fit over every priced row, without the width rule.'}
    d['refusals'] = {**base['refusals'], 'widthRule': 'WIDTH_RULE when widthRule.basis is not relative_to_mid or '
                     'maxRelativeSpread is outside (0, 2]; INPUT_FIELDS for a missing widthRule or extra fields.'}
    d['limitations'] = [*w.LIMITATIONS, 'No GF-M64 admission measures this version: the registered result measured the 1.0.0 '
                        'producer only. This declaration cites that result as historical and does not amend the protocol, measure or registry.']
    d['runtimeValidation'] = [*base['runtimeValidation'], 'widthRule closed: basis relative_to_mid, maxRelativeSpread a decimal in (0, 2].']
    d['evidence'] = {'admission': {'experimentId': 'GF-M64', 'status': 'not_measured_for_this_version',
                                   'note': 'The registered GF-M64 result measured vol-arb-black76-residual-1.0.0 (failed, controlled-refusal-mismatch-count = 1). '
                                           'This version wraps it unchanged; its own checks are the tests below.'},
                     'baseDeclaration': pin(root + 'declarations/vol-arb-black76-residual-1.0.0.json'),
                     'tests': pin(root + 'tests/test_m64_vol_arb_width.py')}
    d['inputSchema'] = width_input_schema(base['inputSchema'])
    d['outputSchema'] = width_output_schema(base['outputSchema'], d['inputSchema'])
    example_input = copy.deepcopy(json.loads(BASE_EXAMPLE.read_bytes())['input'])
    example_input['widthRule'] = {'basis': w.WIDTH_BASIS, 'maxRelativeSpread': LIMIT}
    example = {'input': example_input, 'output': w.vol_arb_width(copy.deepcopy(example_input))}
    for path, value in ((OUT, d), (OUT_EXAMPLE, example)):
        path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
        print(path.name, hashlib.sha256(path.read_bytes()).hexdigest())


if __name__ == '__main__':
    main()
