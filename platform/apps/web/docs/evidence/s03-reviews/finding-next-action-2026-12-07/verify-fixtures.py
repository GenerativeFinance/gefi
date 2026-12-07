"""Independent Decimal cash-bridge evaluation; no model-produced expected answers."""
import json
from decimal import Decimal
from pathlib import Path
root = Path(__file__).parent
rows = json.loads((root/'fixture-observations.json').read_text())
observed = []
for row in rows:
    run = row['run']
    opening = Decimal(str(next(a['value'] for a in run['assumptions'] if a['id'] == 'A-01')))
    previous = opening
    residuals = []
    for period in run['periods']:
        cash, movement = Decimal(str(period['cash'])), Decimal(str(period['netCashFlow']))
        residual = cash - previous - movement
        residuals.append(residual)
        previous = cash
    monthly = len(residuals) == 24 and all(abs(r) < Decimal('0.50') for r in residuals)
    expected = 'no_arithmetic_action' if monthly else 'open'
    actual = next(f for f in row['findings'] if f['id']=='F-2')['status']
    assert expected == actual, (run['id'],expected,actual)
    assert all(f['owner'] is None for f in row['findings'])
    observed.append({'run': run['id'], 'expectedStatus':expected, 'observedStatus':actual,
                     'terminalSummaryReconciled':row['summary']['reconciled'],
                     'monthlyResidualsUSD':[str(x) for x in residuals]})
assert observed[-1]['terminalSummaryReconciled'] is True
assert observed[-1]['expectedStatus'] == 'open'
print(json.dumps({'engine':'Python decimal (standard library)', 'runs':len(rows),
                  'bridgesEvaluated':sum(len(x['monthlyResidualsUSD']) for x in observed),
                  'statusMismatches':0, 'observations':observed},indent=2))
