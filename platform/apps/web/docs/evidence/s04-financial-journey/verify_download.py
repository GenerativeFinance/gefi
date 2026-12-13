"""Reconcile the actual browser download independently of GeFi's JS calculator.

Run from this directory: python3 verify_download.py downloaded-report.json
Only the fictional fixed 24-month example is supported; this is not a forecast evaluation.
"""
import hashlib
import json
import sys
from decimal import Decimal, localcontext
from pathlib import Path


def verify(path):
    raw = Path(path).read_bytes()
    report = json.loads(raw)
    assert report['format'] == 'gefi.local-demo-report.v1'
    assert report['source'] == 'browser-memory-only'
    assert report['modelId'] == 'MDL-0007' and report['modelVersion'] == '1.3'
    assert report['unit'] == 'USD' and report['period'] == 'Jan 2027–Dec 2028'
    assert report['review'] == 'not_recorded'
    assert report['unsubmittedDecisionDraft'] is None
    assert 'confirm financing' not in raw.decode()
    values = {a['id']: Decimal(str(a['value'])) for a in report['assumptions']}
    assert values == dict(zip(['A-01','A-02','A-03','A-04','A-05','A-06'], map(Decimal, ['5400000','180000','0.03','0.72','400000','0.01'])))
    assert len(report['periods']) == 24
    max_error = Decimal(0)
    cash = values['A-01']
    baseline_cash = cash
    first_negative = None
    with localcontext() as ctx:
        ctx.prec = 50
        # Iterative decimal recurrences, independently of the app's float exponentiation.
        revenue, baseline_revenue, opex = values['A-02'], values['A-02'], values['A-05']
        for month, actual in enumerate(report['periods'], 1):
            profit = revenue * values['A-04']
            net = profit - opex
            cash += net
            baseline_cash += baseline_revenue * values['A-04'] - opex
            expected = dict(revenue=revenue, grossProfit=profit, opex=opex, netCashFlow=net, cash=cash)
            assert actual['month'] == month
            for field, value in expected.items():
                error = abs(Decimal(str(actual[field])) - value)
                max_error = max(error, max_error)
                assert error < Decimal('0.00000003'), (month, field, error)
            if first_negative is None and cash < 0:
                first_negative = month
            revenue *= 1 + values['A-03']
            baseline_revenue *= Decimal('1.06')
            opex *= 1 + values['A-06']
        assert first_negative == 21
        assert report['summary']['firstNegative']['month'] == 21
        assert report['summary']['firstNegative']['label'] == 'Sep 2028'
        assert report['summary']['runway'] == '20'
        assert abs(Decimal(str(report['summary']['closing'])) - cash) < Decimal('0.00000003')
        comparison = report['comparison']
        assert comparison['baseRunId'] == report['runId']
        assert comparison['comparisonRunId'] == 'RUN-2291'
        assert abs(Decimal(str(comparison['closingDifference'])) - (cash - baseline_cash)) < Decimal('0.00000003')
        assert report['explanation']['runId'] == report['runId']
        return dict(file=Path(path).name, bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
                    runId=report['runId'], comparedRun='RUN-2291', monthlyRowsVerified=24,
                    monthlyNumericCellsVerified=120, maximumCellErrorUSD=str(max_error),
                    closingUSD=str(cash), baselineClosingUSD=str(baseline_cash),
                    baseMinusComparisonUSD=str(cash-baseline_cash), firstNegativeMonth=21,
                    firstNegativePeriod='Sep 2028', fullNonnegativeMonths=20,
                    review='not_recorded', draftTextIncluded=False,
                    scope='Fictional browser-local deterministic example, not live data or predictive evaluation')


if __name__ == '__main__':
    print(json.dumps(verify(sys.argv[1]), indent=2))
