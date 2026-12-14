"""Synthetic maturity cash readback of the unchanged GF-M56 reference producer.

Independent Fraction/date oracle; no producer math helpers or paper-study runner.
A fixing is caller-declared evidence, NOT payment, market qualification or policy.
"""
from copy import deepcopy
from datetime import date, datetime, timezone
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import platform
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIXTURE = HERE / 'fixtures/gfm56-settlement-readback-v1.json'
FORMAT = 'gfm56-settlement-readback-v1'
SCOPE = 'synthetic_settlement_readback_not_empirical_or_live_settlement'

def canonical(v):
    return json.dumps(v, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()

def sha(v):
    return hashlib.sha256(v).hexdigest()

def rat(v):
    return str(F(v))

def post(v):
    """Exact integer half-even, including negative amounts; no decimal context."""
    v = F(v)
    a, rem = divmod(abs(v.numerator), v.denominator)
    if 2 * rem > v.denominator or (2 * rem == v.denominator and a % 2):
        a += 1
    return str(-a if v < 0 else a)

def projection(c, settlement):
    """Fixed principal; prior-date simple rates; explicit dated fixing, no fallback."""
    q, p, pair = c['quote'], c['position'], c['pair']
    maturity = q['maturity']
    if settlement['settlementOn'] != maturity:
        raise ValueError('settlement_date')
    report, digits = settlement['reportingCurrency'], settlement['reportingMinorDigits']
    if not isinstance(report, str) or len(report) != 3 or not report.isupper() or not report.isalpha():
        raise ValueError('reporting_currency')
    if type(digits) is not int or not 0 <= digits <= 6:
        raise ValueError('minor_digits')
    if report == pair['quote'] and digits != c['minorDigits']:
        raise ValueError('minor_digits')
    def fixing(f, source, target):
        if f is None:
            return None
        if not f['id'] or not f['sourceVersion'] or f['date'] != maturity or f['fromCurrency'] != source or f['toCurrency'] != target or F(f['rate']) <= 0:
            raise ValueError('fixing_identity')
        return F(f['rate'])
    sf = fixing(settlement['settlementFixing'], pair['base'], pair['quote'])
    rf = fixing(settlement['reportingFixing'], pair['quote'], report)
    if report == pair['quote'] and settlement['reportingFixing'] is not None:
        raise ValueError('redundant_reporting_fixing')
    n, s0 = F(p['baseNotional']), F(q['spot'])
    principal = n * s0
    previous, previous_spot = q['asOf'], s0
    rb, rq = F(q['baseRate']), F(q['quoteRate'])
    interest = funding = carry = interest_fx = F(0)
    intervals = []
    for m in c['marks']:
        days = (date.fromisoformat(m['date']) - date.fromisoformat(previous)).days
        if days <= 0 or m['date'] > maturity:
            raise ValueError('mark_dates')
        spot = F(m['spot'])
        if spot <= 0:
            raise ValueError('spot')
        def basis(leg):
            return {'ACT/360': 360, 'ACT/365F': 365}[c['dayCounts'][leg]]
        ib, iq = n * rb * F(days, basis('base')), principal * rq * F(days, basis('quote'))
        carry += ib * spot
        interest_fx += interest * (spot - previous_spot)
        interest += ib
        funding += iq
        intervals.append({'from': previous, 'through': m['date'], 'days': days, 'baseRate': rat(rb),
                          'quoteRate': rat(rq), 'depositInterestBase': rat(ib), 'fundingQuote': rat(iq)})
        previous, previous_spot, rb, rq = m['date'], spot, F(m['baseRate']), F(m['quoteRate'])
    if not intervals:
        raise ValueError('marks_required')
    if previous == maturity and sf is not None and sf != previous_spot:
        raise ValueError('fixing_mark_mismatch')
    state = ('unavailable_hedged_settlement_policy' if p['hedged'] else
             'unavailable_incomplete_maturity' if previous != maturity else
             'unavailable_missing_settlement_fixing' if sf is None else
             'unavailable_missing_reporting_fixing' if report != pair['quote'] and rf is None else 'settled')
    out = {'availability': state, 'settlementOn': maturity, 'observedThrough': previous,
           'baseCurrency': pair['base'], 'quoteCurrency': pair['quote'], 'quoteMinorDigits': c['minorDigits'],
           'reportingCurrency': report, 'reportingMinorDigits': digits,
           'settlementFixing': deepcopy(settlement['settlementFixing']), 'reportingFixing': deepcopy(settlement['reportingFixing']),
           'basePrincipal': rat(n), 'quotePrincipal': rat(principal), 'depositInterestBase': rat(interest),
           'fundingQuote': rat(funding), 'intervals': intervals,
           'convertedDepositQuote': None, 'loanRepaymentQuote': None, 'entryCostQuote': None, 'exitCostQuote': None,
           'interestAtSettlementQuote': None, 'principalFxQuote': None, 'carryAtMarkQuote': None,
           'interestFxQuote': None, 'netQuote': None, 'netQuoteMinor': None, 'reporting': None,
           'netReportingMinor': None, 'cashBridgeResidual': None, 'convertedInterestResidual': None}
    if state != 'settled':
        return out
    converted, loan = (n + interest) * sf, principal + funding
    entry, exit = principal * F(p['entryCostBps']) / 10000, n * sf * F(p['exitCostBps']) / 10000
    net = converted - loan - entry - exit
    out.update(convertedDepositQuote=rat(converted), loanRepaymentQuote=rat(loan), entryCostQuote=rat(entry), exitCostQuote=rat(exit),
               interestAtSettlementQuote=rat(interest * sf), principalFxQuote=rat(n * (sf - s0)),
               carryAtMarkQuote=rat(carry), interestFxQuote=rat(interest_fx), netQuote=rat(net),
               netQuoteMinor=post(net * 10 ** c['minorDigits']), netReportingMinor=post(net * (rf or 1) * 10 ** digits),
               cashBridgeResidual=rat(net - (interest * sf + n * (sf - s0) - funding - entry - exit)),
               convertedInterestResidual=rat(interest * sf - carry - interest_fx),
               reporting={k: rat(v * (rf or 1)) for k, v in {'convertedDeposit': converted, 'loanRepayment': loan,
                          'funding': funding, 'entryCost': entry, 'exitCost': exit, 'net': net}.items()})
    return out

def metrics(p):
    return [{'id': 'settlement-ready', 'value': 1 if p['availability'] == 'settled' else None,
             'unit': 'indicator', 'denominator': 1, 'interval': None}]

def run():
    started = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
    frozen = json.loads(FIXTURE.read_bytes())
    for path, expected in frozen['sourcePins'].items():
        if sha((ROOT / path).read_bytes()) != expected:
            raise AssertionError('source_pin:' + path)
    sys.path.insert(0, str(ROOT / 'platform/services/quant-engine'))
    from gefi_quant.carry_trade import carry_trade
    cases, checks = [], 0
    for fixture in frozen['cases']:
        c, s = deepcopy(fixture['input']), deepcopy(fixture['settlement'])
        before = canonical([c, s])
        p = projection(c, s)
        for k, expected in fixture['expected'].items():
            actual = p['reporting']['net'] if k == 'netReporting' else p[k]
            assert actual == expected, (fixture['id'], k, actual, expected)
            checks += 1
        native = carry_trade(c)
        assert native['modelVersion'] == 'carry-trade-1.0.0'
        assert native['configurationSha256'] == sha(canonical(c))
        assert native['computationStatus'] == 'computed_provisional'
        assert native['realised']['decompositionResidual'] == {'numerator': '0', 'denominator': '1'}
        checks += 4
        if p['availability'] == 'settled':
            assert native['realised']['totalNetPnlMinor'] == p['netQuoteMinor']
            assert p['cashBridgeResidual'] == p['convertedInterestResidual'] == '0'
            checks += 3
        assert canonical([c, s]) == before
        checks += 1
        cases.append({'id': fixture['id'], 'input': c, 'settlement': s,
                      'artifact': {'format': FORMAT, 'scope': SCOPE, 'configurationSha256': sha(canonical(c)),
                                   'nativeOutput': native, 'projection': p}, 'metrics': metrics(p),
                      'status': 'passed' if p['availability'] == 'settled' else 'inconclusive'})
    return {'execution': {'startedAt': started, 'completedAt': datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'),
                         'python': sys.version, 'platform': platform.platform(),
                         'sourceRevision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip(),
                         'sourceDirty': bool(subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT, text=True).strip()),
                         'fixtureSha256': sha(FIXTURE.read_bytes()), 'checks': checks},
            'result': {'format': FORMAT, 'scope': SCOPE, 'cases': cases}}

if __name__ == '__main__':
    print(json.dumps(run(), sort_keys=True, indent=2, allow_nan=False))
