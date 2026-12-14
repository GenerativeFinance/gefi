"""Positive SA context fixtures only; no changes to input controls or arithmetic."""
import argparse
from copy import deepcopy
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys

from gefi_quant.basel_rwa import basel_rwa
from gefi_quant.aggregate_capital import aggregate_capital_sensitivity

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'evaluation/fixtures/basel-context-input-v1.json'


def inputs():
    base = json.loads(SOURCE.read_text())['positiveInput']
    records = []
    for name, date, version, start, end, weight, floor, buffer in [
        ('archived', '2026-06-30', 'research-1', '2026-01-01', '2026-07-01', '1', '0.65', '0.025'),
        ('later-policy', '2026-08-01', 'research-2', '2026-07-01', '2027-01-01', '1.5', '0.55', '0.03'),
    ]:
        credit = deepcopy(base)
        credit['reportingDate'] = date
        credit['rulePack'].update(version=version, effectiveFrom=start, effectiveUntil=end)
        credit['rulePack']['saRiskWeights']['corporate']['obligor'] = weight
        credit_rwa = '78' if name == 'archived' else '114'  # Independently preregistered amounts.
        aggregate = {
            'currency': 'EUR', 'minorDigits': 2, 'reportingDate': date, 'requestedAssurance': 'none',
            'riskComponents': {
                key: {
                    'sourceId': name + '-credit-receipt' if key == 'credit' else 'explicit-no-' + key,
                    'preFloorMinor': credit_rwa if key == 'credit' else '0',
                    'standardizedMinor': credit_rwa if key == 'credit' else '0',
                }
                for key in ['credit', 'market', 'operational', 'cva', 'other']
            },
            'capital': {'cet1Minor': '19', 'at1Minor': '3', 'tier2Minor': '2'},
            'policy': {
                'id': 'synthetic-aggregate-policy', 'version': version, 'jurisdiction': 'research-only',
                'sourceId': 'synthetic-policy-' + version, 'effectiveFrom': start, 'effectiveUntil': end,
                'floorFactor': floor, 'minimumRates': {'cet1': '0.045', 'tier1': '0.06', 'total': '0.08'},
                'buffers': [{'id': 'conservation', 'sourceId': 'illustrative-buffer-' + version, 'rate': buffer}],
            },
        }
        records.append({'id': name, 'creditInput': credit, 'aggregateInput': aggregate})
    return records


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def build_reference():
    started = utc_now()
    cases = [
        {**row, 'creditOutput': basel_rwa(deepcopy(row['creditInput'])),
         'aggregateOutput': aggregate_capital_sensitivity(deepcopy(row['aggregateInput']))}
        for row in inputs()
    ]
    sources = [SOURCE, ROOT / 'services/quant-engine/gefi_quant/basel_rwa.py',
               ROOT / 'services/quant-engine/gefi_quant/aggregate_capital.py']
    return {
        'scope': 'public_synthetic_positive_SA_context_not_regulatory_approval',
        'startedAt': started, 'completedAt': utc_now(), 'python': sys.version, 'platform': platform.platform(),
        'sourcePins': {
            str(path.relative_to(ROOT)): {'sha256': sha256(path.read_bytes()).hexdigest(), 'bytes': len(path.read_bytes())}
            for path in sources
        },
        'cases': cases,
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--calculate', choices=['credit', 'aggregate'])
    parser.add_argument('--output')
    args = parser.parse_args()
    if args.calculate:
        supplied = json.load(sys.stdin)
        answer = basel_rwa(supplied) if args.calculate == 'credit' else aggregate_capital_sensitivity(supplied)
    else:
        answer = build_reference()
    text = json.dumps(answer, indent=2) + '\n'
    if args.output:
        Path(args.output).write_text(text)
    else:
        sys.stdout.write(text)
