"""Extract exact retained transitions; never generate or rescore #679 populations."""
import argparse
from copy import deepcopy
from datetime import datetime, timezone
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
from gefi_quant.portfolio_optimiser import portfolio_optimiser

ROOT = Path(__file__).resolve().parents[1]
OLD = ROOT / 'services/quant-engine/tests/reference_studies/portfolio-2026-12-03-observed.json'
FIXTURE = ROOT / 'evaluation/fixtures/portfolio-transition-v1.json'
EXIT = ROOT / 'evaluation/results/portfolio-transition-2026-12-08/zero-weight-exit.json'
WEB = ROOT / 'apps/web/src/lib/m8/portfolio-transition.json'
OLD_HASH = 'd8e790cf061c73cd5742235358548a5a1706eb8179adc922cc696f3722dd0574'


def file_pin(path):
    data = path.read_bytes()
    return {'path': str(path.relative_to(ROOT)), 'sha256': sha256(data).hexdigest(), 'bytes': len(data)}


def exit_record():
    fixture = json.loads(FIXTURE.read_text())
    supplied = deepcopy(fixture['input'])
    result = portfolio_optimiser(supplied)
    if supplied != fixture['input']:
        raise ValueError('mutated_input')
    expected = fixture['expected']
    weights = [Fraction(int(w['weight']['numerator']), int(w['weight']['denominator'])) for w in result['weights']]
    if weights != [Fraction(x) for x in expected['weights']]:
        raise ValueError('unexpected_exit_weights')
    turn = result['oneWayTurnover']
    if Fraction(int(turn['numerator']), int(turn['denominator'])) != Fraction(expected['oneWayTurnover']):
        raise ValueError('unexpected_exit_turnover')
    return {'id': fixture['id'], 'scope': fixture['scope'], 'recordedAt': datetime.now(timezone.utc).isoformat(),
            'fixture': file_pin(FIXTURE), 'producer': file_pin(ROOT / 'services/quant-engine/gefi_quant/portfolio_optimiser.py'),
            'input': fixture['input'], 'observed': result}


def extract():
    if file_pin(OLD)['sha256'] != OLD_HASH:
        raise ValueError('original_archive_changed')
    old = json.loads(OLD.read_text())
    selected = [(name, next(c for c in old['cases'] if c['id'] == name), file_pin(OLD))
                for name in ['turnover', 'zero_turnover', 'two_asset']]
    new = json.loads(EXIT.read_text())
    if new['fixture'] != file_pin(FIXTURE) or new['producer'] != file_pin(ROOT / 'services/quant-engine/gefi_quant/portfolio_optimiser.py'):
        raise ValueError('exit_context_changed')
    selected.append((new['id'], new, file_pin(EXIT)))
    return {'scope': 'public_synthetic_retained_numerical_proposals_not_authorized_runs',
            'modelVersion': 'portfolio-optimiser-1.0.0',
            'cases': [{'id': name, 'input': row['input'], 'output': row['observed'], 'source': source,
                       'sourceKind': 'new_synthetic_exit_control' if name == new['id'] else 'frozen_reference'}
                      for name, row, source in selected]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--record-exit', action='store_true')
    parser.add_argument('--web-output', action='store_true')
    args = parser.parse_args()
    if args.record_exit:
        EXIT.parent.mkdir(parents=True, exist_ok=True)
        with EXIT.open('x') as stream:
            stream.write(json.dumps(exit_record(), indent=2) + '\n')
    if args.web_output:
        WEB.write_text(json.dumps(extract(), indent=2) + '\n')
    if not args.record_exit and not args.web_output:
        print(json.dumps(extract(), indent=2))
