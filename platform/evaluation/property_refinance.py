"""Fixed refinance conformance only; preserve historical underwriting/comparable evidence."""
import argparse
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys
from gefi_quant.real_estate import underwrite_acquisition
from gefi_quant.cash import NumericalError

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / 'evaluation/fixtures/property-refinance-context-v1.json'
ORIGINAL = ROOT / 'services/quant-engine/tests/real-estate-observed.json'
RESULT = ROOT / 'evaluation/results/property-refinance-2026-12-08/controls.json'


def pin(path):
    data = path.read_bytes()
    return {'path': str(path.relative_to(ROOT)), 'sha256': sha256(data).hexdigest(), 'bytes': len(data)}


def run():
    cases = json.loads(FIXTURE.read_text())['cases']
    archived = json.loads(ORIGINAL.read_text())
    observed = []
    for row in cases:
        supplied = deepcopy(row['input'])
        if row['id'] == 'retained-refinance':
            previous = next(x for x in archived['cases'] if x['id'] == row['sourceCaseId'])
            if previous['input'] != supplied:
                raise ValueError('retained_input_changed')
            outcome = {'state': 'computed', 'output': previous['observed']}
            source = pin(ORIGINAL)
        else:
            try:
                outcome = {'state': 'computed', 'output': underwrite_acquisition(supplied)}
            except NumericalError as error:
                outcome = {'state': 'unavailable', 'code': error.code}
            source = pin(FIXTURE)
        if supplied != row['input']:
            raise ValueError('input_mutated')
        expected = row['expected']
        if outcome['state'] != expected['state']:
            raise ValueError('unexpected_outcome_state')
        if outcome['state'] == 'unavailable':
            if outcome['code'] != expected['code']:
                raise ValueError('unexpected_refusal')
        else:
            out = outcome['output']
            second = out['periods'][1]
            by_id = {f['facilityId']: f for f in second['debt']['facilities']}
            checks = {
                'secondNoiMinor': second['noiMinor'], 'newDrawMinor': by_id['refi']['drawMinor'],
                'oldPrincipalPaidMinor': by_id['loan']['mandatoryPrincipalPaidMinor'],
                'secondDebtPaidMinor': second['debt']['cashPaidMinor'],
                'secondDistributionMinor': second['investorDistributionMinor'],
                'exitDebtMinor': out['outstandingDebtAndArrearsBeforeExitMinor'],
                'exitEquityMinor': out['exit']['equityExitAfterPayoffRequirementMinor'],
            }
            for key, actual in checks.items():
                if actual != expected[key]:
                    raise ValueError('independent_expectation_' + key)
            if 'operatingFundingGapMinor' in expected and second['fundingShortfallMinor'] != expected['operatingFundingGapMinor']:
                raise ValueError('funding_gap')
            if 'investorIrrStatus' in expected and out['investorIrr']['status'] != expected['investorIrrStatus']:
                raise ValueError('unavailable_investor_return')
        observed.append({'id': row['id'], 'input': row['input'], 'plan': row['plan'], 'outcome': outcome,
                         'source': source, 'kind': 'retained_numerical_reference' if row['id']=='retained-refinance' else 'new_synthetic_control'})
    sources = [FIXTURE, ORIGINAL, ROOT / 'services/quant-engine/gefi_quant/real_estate.py', ROOT / 'services/quant-engine/gefi_quant/debt.py']
    return {'scope': 'public_synthetic_refinance_not_authorized_project_or_lender_approval',
            'modelVersion': 're-underwriting-1.0.0', 'recordedAt': datetime.now(timezone.utc).isoformat(),
            'python': sys.version, 'platform': platform.platform(), 'sources': [pin(p) for p in sources], 'cases': observed}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--record', action='store_true')
    args = parser.parse_args()
    if args.record:
        RESULT.parent.mkdir(parents=True, exist_ok=True)
        with RESULT.open('x') as file:
            file.write(json.dumps(run(), indent=2) + '\n')
    else:
        print(json.dumps(json.loads(RESULT.read_text()), indent=2))
