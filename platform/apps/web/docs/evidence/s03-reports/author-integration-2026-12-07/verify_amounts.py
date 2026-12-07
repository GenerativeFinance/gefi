"""Independent decimal reference over recorded artifact and formatter outputs."""
from decimal import Decimal, localcontext
from hashlib import sha256
from pathlib import Path
import json

root = Path(__file__).resolve().parents[4]
artifact_path = root / 'scripts/fixtures/cash-receipt/baseline-artifact.json'
artifact = json.loads(artifact_path.read_text())['result']
observations = json.loads(Path(__file__).with_name('formatted-amounts.json').read_text())
comparisons = []
with localcontext() as context:
    context.prec = 100
    for row in observations:
        expected = row["currency"] + " " + f"{Decimal(row['minor']).scaleb(-row['minorDigits']):,.{row['minorDigits']}f}".replace("-", "−")
        comparisons.append({**row, 'expected': expected, 'matches': row['observed'] == expected})
identities = []
for index, period in enumerate(artifact['periods']):
    lhs = int(period['openingMinor']) + int(period['inflowsMinor']) - int(period['outflowsMinor'])
    identities.append({'period': index + 1, 'identity': 'opening + inflows - outflows = closing', 'expected': period['closingMinor'], 'observed': str(lhs), 'matches': str(lhs) == period['closingMinor']})
    if index:
        previous = artifact['periods'][index - 1]['closingMinor']
        identities.append({'period': index + 1, 'identity': 'previous closing = opening', 'expected': previous, 'observed': period['openingMinor'], 'matches': previous == period['openingMinor']})
report = {'artifactSha256': sha256(artifact_path.read_bytes()).hexdigest(), 'formatChecks': len(comparisons), 'balanceIdentities': len(identities), 'mismatches': sum(not row['matches'] for row in comparisons + identities), 'comparisons': comparisons, 'identities': identities}
Path(__file__).with_name('independent-amounts.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps({key: report[key] for key in ['artifactSha256', 'formatChecks', 'balanceIdentities', 'mismatches']}))
assert report['mismatches'] == 0
