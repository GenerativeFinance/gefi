"""GF-M58 paper unwind receipt CHECK, not a trading policy or execution engine.

Independent exact cash book for supplied locked quantities and actual declared
exit fills. No pair selection, hedge fit, native replay or primary study import.
"""
from copy import deepcopy
from datetime import datetime, timezone
from fractions import Fraction as F
import hashlib
import json
from pathlib import Path
import platform
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIXTURE = HERE / 'fixtures/gfm58-unwind-receipt-v1.json'
VERSION = 'gfm58-unwind-receipt-check-1.0.0'
FORMAT = 'gfm58-unwind-receipt-v1'
LEGS = ('y', 'x')
PRIMARY_SHA256 = "5a19d45ed5ae863e80bcb8caee70db77a4de81eef7d0c94c747859786a18d137"

def canonical(v):
    return json.dumps(v, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()

def sha(v):
    return hashlib.sha256(v).hexdigest()

def fields(v, names):
    if type(v) is not dict or set(v) != set(names.split()):
        raise ValueError('input_fields:' + names)

def number(v, name, rational=False):
    pattern = r'-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,12})?'
    valid = type(v) is str and (re.fullmatch(pattern, v) or (rational and re.fullmatch(r'-?(?:0|[1-9][0-9]{0,39})/[1-9][0-9]{0,39}', v)))
    if not valid:
        raise ValueError('number:' + name)
    value = F(v)
    if abs(value) > 10**15:
        raise ValueError('range:' + name)
    return value

def identity(v):
    if type(v) is not str or not re.fullmatch(r'[A-Za-z0-9_.:-]{1,128}', v):
        raise ValueError('identity')
    return v

def timestamp(v):
    if type(v) is not str or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', v):
        raise ValueError('utc_timestamp')
    return datetime.fromisoformat(v.replace('Z', '+00:00'))

def post(v, digits):
    v = F(v) * 10**digits
    q, rem = divmod(abs(v.numerator), v.denominator)
    q += 2*rem > v.denominator or (2*rem == v.denominator and q % 2 == 1)
    q = -q if v < 0 else q
    if not -2**63 <= q < 2**63:
        raise ValueError('minor_range')
    return str(q)

def check_unwind(c):
    fields(c, 'currency minorDigits parent initialCash marks terms feesBps slippageBps exits receiptId observedReceipt')
    identity(c['receiptId'])
    if type(c['currency']) is not str or not re.fullmatch('[A-Z]{3}', c['currency']) or type(c['minorDigits']) is not int or not 0 <= c['minorDigits'] <= 6:
        raise ValueError('currency_or_minor_digits')
    p = c['parent']
    fields(p, 'modelVersion producerSha256 direction hedgeRatio decisionOn entryOn')
    if p['modelVersion'] != 'pairs-financing-ledger-1.0.0' or p['producerSha256'] != PRIMARY_SHA256:
        raise ValueError('parent_identity')
    if p['direction'] not in ('long_spread', 'short_spread'):
        raise ValueError('direction')
    sign = F(1 if p['direction'] == 'long_spread' else -1)
    initial = {'y': sign, 'x': -sign*number(p['hedgeRatio'], 'hedge')}
    if abs(initial['x']) > 1000:
        raise ValueError('quantity_bound')
    cash0 = number(c['initialCash'], 'initialCash')
    fee, slip = (number(c[k], k)/10000 for k in ('feesBps','slippageBps'))
    if min(fee, slip) < 0 or max(fee, slip) > F(1,10):
        raise ValueError('cost_range')
    marks = c['marks']
    if type(marks) is not list or not 1 <= len(marks) <= 1000:
        raise ValueError('mark_count')
    clock, prices = [], {k: [] for k in LEGS}
    for m in marks:
        fields(m, 'at y x'); t = timestamp(m['at'])
        if clock and t <= timestamp(clock[-1]):
            raise ValueError('mark_clock')
        clock.append(m['at'])
        for leg in LEGS:
            v = None if m[leg] is None else number(m[leg], 'mark.'+leg)
            if v is not None and v <= 0:
                raise ValueError('nonpositive_mark')
            prices[leg].append(v)
    if p['entryOn'] != clock[0] or timestamp(p['decisionOn']) >= timestamp(p['entryOn']):
        raise ValueError('entry_clock')
    fields(c['terms'], 'y x')
    rates = {}
    for leg in LEGS:
        fields(c['terms'][leg], 'borrowPerBar fundingPerBar'); rates[leg] = {}
        for kind, seq in c['terms'][leg].items():
            if type(seq) is not list or len(seq) != len(clock)-1:
                raise ValueError('rate_dimension')
            values = [None if v is None else number(v, 'rate') for v in seq]
            if any(v is not None and not 0 <= v <= F(1,10) for v in values):
                raise ValueError('rate_range')
            rates[leg][kind] = values
    if type(c['exits']) is not list or len(c['exits']) > 2000:
        raise ValueError('exit_count')
    by_bar, ids = {i: [] for i in range(len(clock))}, set()
    for e in c['exits']:
        fields(e, 'id leg at quantity price currency'); id_ = identity(e['id'])
        if id_ in ids or e['leg'] not in LEGS or e['currency'] != c['currency'] or e['at'] not in clock:
            raise ValueError('exit_identity')
        ids.add(id_); i = clock.index(e['at']); qty, price = number(e['quantity'], 'exit.quantity'), number(e['price'], 'exit.price')
        if not qty or price <= 0:
            raise ValueError('exit_quantity_or_price')
        mark = prices[e['leg']][i]
        if mark is not None and price != mark:
            raise ValueError('fill_mark_mismatch')
        by_bar[i].append({**e, 'quantity':qty, 'price':price})
    # Quantities/exit clocks are inspectable even if financial source data is absent.
    q, states, closed, last, missing = initial.copy(), [], dict.fromkeys(LEGS), dict.fromkeys(LEGS), set()
    for i in range(len(clock)):
        if i:
            for leg in LEGS:
                before = states[-1][leg]
                if before:
                    if prices[leg][i-1] is None: missing.add(f'marks[{i-1}].{leg}')
                    kind = 'borrowPerBar' if before < 0 else 'fundingPerBar'
                    if rates[leg][kind][i-1] is None: missing.add(f'terms.{leg}.{kind}[{i-1}]')
        for e in by_bar[i]:
            leg, delta = e['leg'], e['quantity']
            if not q[leg] or q[leg]*delta >= 0 or abs(delta) > abs(q[leg]):
                raise ValueError('exit_adds_or_flips_position')
            q[leg] += delta; last[leg] = clock[i]
            if not q[leg]: closed[leg] = clock[i]
            if prices[leg][i] is None: missing.add(f'marks[{i}].{leg}')
        states.append(q.copy())
        for leg in LEGS:
            if (q[leg] or (i == 0 and initial[leg])) and prices[leg][i] is None:
                missing.add(f'marks[{i}].{leg}')
    obs = c['observedReceipt']
    scalar = 'cashBalance cashMinor netAssetValue bookNetPnl grossPnl realizedGrossPnl unrealizedGrossPnl openPositionValue transactionCost slippageCost'
    fields(obs, scalar + ' borrowCostByLeg fundingCostByLeg remainingQuantities unwindComplete')
    for key in ('remainingQuantities','borrowCostByLeg','fundingCostByLeg'):
        fields(obs[key], 'y x')
        for leg in LEGS: number(obs[key][leg], 'observed.'+key, True)
    for key in scalar.split():
        if key == 'cashMinor':
            if type(obs[key]) is not str or not re.fullmatch(r'0|-?[1-9][0-9]*', obs[key]): raise ValueError('observed_minor')
        else: number(obs[key], 'observed.'+key, True)
    remaining = {leg: str(q[leg]) for leg in LEGS}; complete = not any(q.values())
    if {leg: number(obs['remainingQuantities'][leg], 'observed.quantity', True) for leg in LEGS} != q or type(obs['unwindComplete']) is not bool or obs['unwindComplete'] != complete:
        raise ValueError('receipt_mismatch:open_exposure')
    legs = {leg: {'initialQuantity':str(initial[leg]), 'remainingQuantity':remaining[leg], 'lastExitAt':last[leg],
                  'closedAt':closed[leg], 'accrualThrough':(closed[leg] or clock[-1]) if initial[leg] else None,
                  'markValue':str(q[leg]*prices[leg][-1]) if prices[leg][-1] is not None else ('0' if not q[leg] else None),
                  'borrowCost':None, 'fundingCost':None} for leg in LEGS}
    out = {'format':FORMAT, 'checkerVersion':VERSION, 'scope':'synthetic_receipt_validation_not_strategy_or_live_execution',
           'primaryModelVersion':p['modelVersion'], 'primaryProducerSha256':p['producerSha256'],
           'configurationSha256':sha(canonical(c)), 'receiptId':c['receiptId'], 'currency':c['currency'], 'minorDigits':c['minorDigits'],
           'asOf':clock[-1], 'units':{'rates':'fraction_per_supplied_bar_opening_mark','cash':c['currency']+'_major','positions':'signed_asset_units','posting':'half_even_final_cash_and_book_net_once'}, 'executionStatus':'paper_receipt_only', 'primaryExperimentStatus':'not_run',
           'checkStatus':'unavailable_missing_input' if missing else 'validated', 'missingFields':sorted(missing),
           'unwindComplete':complete, 'legs':legs, 'rows':[], 'cashBalance':None, 'cashMinor':None,
           'openPositionValue':None, 'netAssetValue':None, 'bookNetPnl':None, 'bookNetPnlMinor':None,
           'grossPnl':None, 'realizedGrossPnl':None, 'unrealizedGrossPnl':None, 'transactionCost':None, 'slippageCost':None,
           'cashBridgeResidual':None, 'equityBridgeResidual':None, 'pnlSplitResidual':None, 'cashShortfallObserved':None}
    if missing:
        if all(v['markValue'] is not None for v in legs.values()): out['openPositionValue'] = str(sum(F(v['markValue']) for v in legs.values()))
        return out
    cash, realized, gross, fees, slips = cash0, F(0), F(0), F(0), F(0)
    borrow, funding = dict.fromkeys(LEGS,F(0)), dict.fromkeys(LEGS,F(0))
    for i, at in enumerate(clock):
        b, f = dict.fromkeys(LEGS,F(0)), dict.fromkeys(LEGS,F(0))
        if i:
            for leg in LEGS:
                before = states[i-1][leg]
                if before:
                    gross += before*(prices[leg][i]-prices[leg][i-1])
                    if before < 0: b[leg] = -before*prices[leg][i-1]*rates[leg]['borrowPerBar'][i-1]
                    else: f[leg] = before*prices[leg][i-1]*rates[leg]['fundingPerBar'][i-1]
                borrow[leg] += b[leg]; funding[leg] += f[leg]
        fills = [dict(leg=leg,quantity=initial[leg],price=prices[leg][0]) for leg in LEGS if initial[leg]] if i == 0 else []
        fills += by_bar[i]
        flow = -sum((e['quantity']*e['price'] for e in fills), F(0))
        traded = sum((abs(e['quantity'])*e['price'] for e in fills), F(0))
        fee_at, slip_at = traded*fee, traded*slip
        change = flow-fee_at-slip_at-sum(b.values())-sum(f.values())
        cash += change; fees += fee_at; slips += slip_at
        for e in by_bar[i]: realized -= e['quantity']*(e['price']-prices[e['leg']][0])
        value = sum((states[i][leg]*prices[leg][i] for leg in LEGS if states[i][leg]), F(0))
        out['rows'].append({'at':at,'fillCashFlow':str(flow),'transactionCost':str(fee_at),'slippageCost':str(slip_at),
                            'borrowCostByLeg':{k:str(v) for k,v in b.items()},'fundingCostByLeg':{k:str(v) for k,v in f.items()},
                            'cashChange':str(change),'cashBalance':str(cash),'openPositionValue':str(value),
                            'netAssetValue':str(cash+value),'remainingQuantities':{k:str(v) for k,v in states[i].items()}})
    value = sum((q[leg]*prices[leg][-1] for leg in LEGS if q[leg]), F(0))
    unrealized = sum((q[leg]*(prices[leg][-1]-prices[leg][0]) for leg in LEGS if q[leg]), F(0))
    equity, net = cash+value, cash+value-cash0
    for leg in LEGS: legs[leg].update(borrowCost=str(borrow[leg]), fundingCost=str(funding[leg]))
    out.update(cashBalance=str(cash),cashMinor=post(cash,c['minorDigits']),openPositionValue=str(value),netAssetValue=str(equity),
               bookNetPnl=str(net),bookNetPnlMinor=post(net,c['minorDigits']),grossPnl=str(gross),realizedGrossPnl=str(realized),
               unrealizedGrossPnl=str(unrealized),transactionCost=str(fees),slippageCost=str(slips),
               cashBridgeResidual=str(cash-cash0-sum(F(r['cashChange']) for r in out['rows'])),
               equityBridgeResidual=str(net-(gross-fees-slips-sum(borrow.values())-sum(funding.values()))),
               pnlSplitResidual=str(gross-realized-unrealized),cashShortfallObserved=any(F(r['cashBalance'])<0 for r in out['rows']))
    for key in scalar.split():
        if key == 'cashMinor':
            if type(obs[key]) is not str or not re.fullmatch(r'0|-?[1-9][0-9]*',obs[key]) or obs[key] != out[key]: raise ValueError('receipt_mismatch:'+key)
        elif number(obs[key], 'observed.'+key, True) != F(out[key]): raise ValueError('receipt_mismatch:'+key)
    for key, totals in [('borrowCostByLeg',borrow),('fundingCostByLeg',funding)]:
        for leg in LEGS:
            if number(obs[key][leg],'observed.'+key,True) != totals[leg]: raise ValueError('receipt_mismatch:'+key+'.'+leg)
    if any(out[key] != '0' for key in ('cashBridgeResidual','equityBridgeResidual','pnlSplitResidual')):
        raise ValueError('internal_identity')
    return out

def metrics(out):
    return [{'id':'receipt-reconciled','value':1 if out['checkStatus']=='validated' else None,'unit':'indicator','denominator':1,'interval':None},
            {'id':'unwind-complete','value':int(out['unwindComplete']),'unit':'indicator','denominator':1,'interval':None},
            {'id':'open-leg-count','value':sum(F(v['remainingQuantity'])!=0 for v in out['legs'].values()),'unit':'legs','denominator':1,'interval':None}]

def run():
    started = datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
    fixture=json.loads(FIXTURE.read_bytes())
    for path,h in fixture['sourcePins'].items():
        if sha((ROOT/path).read_bytes())!=h: raise ValueError('source_pin:'+path)
    cases=[]
    for f in fixture['cases']:
        c=deepcopy(f['input']); before=canonical(c); out=check_unwind(c)
        assert out['checkStatus']==f['expectedStatus'] and canonical(c)==before
        cases.append({'id':f['id'],'input':c,'output':out,'metrics':metrics(out),
                      'status':'passed' if out['checkStatus']=='validated' else 'inconclusive'})
    return {'execution':{'startedAt':started,'completedAt':datetime.now(timezone.utc).isoformat().replace('+00:00','Z'),
                         'python':sys.version,'platform':platform.platform(),'sourceRevision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
                         'sourceDirty':bool(subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip()),
                         'fixtureSha256':sha(FIXTURE.read_bytes())}, 'cases':cases}

if __name__=='__main__': print(json.dumps(run(),sort_keys=True,indent=2,allow_nan=False))
