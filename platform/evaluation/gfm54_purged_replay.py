"""Registered synthetic GF-M54 replay; accepted numerical producer is unchanged.

Causal supplied scores and retrospective label/outcome scoring are separate.
Independent references use exact rational prices, not model-produced answers.
"""
from copy import deepcopy
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import platform
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
QUANT = ROOT / 'platform/services/quant-engine'
FIXTURE = HERE / 'fixtures/gfm54-purged-replay-v1.json'
PROTOCOL = HERE / 'protocols/gfm54-purged-replay-v1.json'
sys.path.insert(0, str(QUANT))
METHODS = ('slowdown', 'simpleExtreme', 'noSignal')
GROUPS = ('label-reference-errors', 'purge-errors', 'feature-provenance-errors',
          'future-control-errors', 'metric-reference-errors', 'immutability-errors')


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def rehash(row):
    row['sha256'] = sha(canonical({k: v for k, v in row.items() if k != 'sha256'}))


def decimalize(value):
    if isinstance(value, F):
        return float(value)
    if isinstance(value, dict):
        return {k: decimalize(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [decimalize(v) for v in value]
    return value


def compare(actual, expected, path, group, checks):
    if isinstance(expected, dict):
        if not isinstance(actual, dict):
            checks.append(dict(path=path, criterion=group, actual=actual, expected=decimalize(expected), matches=False))
            return
        for k, v in expected.items():
            compare(actual.get(k), v, path + '.' + k, group, checks)
    elif isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            checks.append(dict(path=path, criterion=group, actualCount=len(actual) if isinstance(actual, list) else None,
                               expectedCount=len(expected), matches=False))
        else:
            for i, v in enumerate(expected):
                compare(actual[i], v, path + '.' + str(i), group, checks)
    else:
        numeric = type(expected) in (int, float, F)
        valid = type(actual) in (int, float, F) and math.isfinite(actual) if numeric else True
        difference = float(abs(F(actual) - F(expected))) if numeric and valid else None
        matches = valid and difference <= 1e-10 if numeric else type(actual) is type(expected) and actual == expected
        checks.append(dict(path=path, criterion=group, actual=decimalize(actual), expected=decimalize(expected),
                           absoluteDifference=difference, absoluteTolerance=1e-10 if numeric else 0, matches=bool(matches)))


def independent_features(values):
    """Four rational price-only features, no numerical producer helpers."""
    half = (len(values) - 1) // 2
    return {'lookbackReturn': values[-1] / values[0] - 1,
            'distanceFromHigh': values[-1] / max(values) - 1,
            'distanceFromLow': values[-1] / min(values) - 1,
            'momentumChange': values[-1] / values[-1-half] - values[-1-half] / values[0]}


def feature_projection(panel, t, lookback):
    if t < lookback:
        return {'features': None, 'sources': [], 'excludedFields': ['futureOnly'], 'reason': 'insufficient_history'}
    used = []
    for slot in range(t-lookback, t+1):
        row = panel['rows'][slot]
        if row['sha256'] != sha(canonical({k: v for k, v in row.items() if k != 'sha256'})):
            raise ValueError('source_digest')
        if row['bar'] != slot or row['sourceBar'] != slot:
            raise ValueError('shifted_source')
        if type(row['availableBar']) is not int or row['availableBar'] < row['sourceBar']:
            raise ValueError('invalid_source_clock')
        if row['sourceBar'] > t or row['availableBar'] > t:
            return {'features': None, 'sources': used, 'excludedFields': ['futureOnly'], 'reason': 'source_not_available'}
        # A separate raw manifest retains the complete row hash. No future-only
        # field (including its digest) enters the model feature projection.
        used.append({k: row[k] for k in ('id', 'bar', 'sourceBar', 'availableBar', 'price', 'uri')})
    from gefi_quant.reversal_detector import features_at
    values = [float(r['price']) for r in used]
    return {'features': features_at(values, lookback, lookback), 'sources': used,
            'excludedFields': ['futureOnly'], 'reason': None}


def rule(features, method):
    if method not in METHODS:
        raise ValueError('unknown_supplied_rule')
    if features is None:
        return None
    r, change = features['lookbackReturn'], features['momentumChange']
    direction = 'top' if r >= 0 else 'bottom'
    if method == 'noSignal':
        p = '0'
    elif method == 'simpleExtreme':
        p = '0.65' if abs(r) >= F('0.01') else '0.15'
    else:
        deceleration = -change if direction == 'top' else change
        p = '0.8' if abs(r) >= F('0.005') and deceleration >= F('0.01') else (
            '0.65' if abs(r) >= F('0.005') and deceleration >= F('0.001') else '0.15')
    return {'direction': direction, 'probability': p}


def independent_labels(prices, event):
    prior, horizon, move = event['priorBars'], event['horizonBars'], F(event['minimumMove'])
    labels = []
    for t in range(prior, len(prices)):
        low, high = min(prices[t-prior:t]), max(prices[t-prior:t])
        direction = 'top' if prices[t] > high else 'bottom' if prices[t] < low else None
        if direction is None:
            continue
        for end in range(t+1, min(len(prices), t+horizon+1)):
            sign = -1 if direction == 'top' else 1
            if sign * (prices[end] - prices[t]) < 0:
                break
            if sign * (prices[end] / prices[t] - 1) >= move:
                labels.append({'bar': t, 'direction': direction, 'confirmationBar': end,
                               'targetWindow': [t-prior, t+horizon]})
                break
    return labels


def independent_purge(fold, prior, horizon):
    test = list(range(*fold['test']))
    retained, removed = [], []
    for t in range(*fold['train']):
        overlap = any(max(t-prior, s-prior) <= min(t+horizon, s+horizon) for s in test)
        (removed if overlap else retained).append(t)
    return retained, removed, test


def known_labels(labels, cutoff):
    return [l for l in labels if l['confirmationBar'] <= cutoff]


def independent_metrics(prices, regimes, labels, test, signals, threshold, delay, horizon, cost, bins, tolerance):
    valid = [t for t in test if signals[t] is not None]
    target = lambda t: int(any(l['bar'] == t and l['direction'] == signals[t]['direction'] for l in labels))
    events = [t for t in valid if F(signals[t]['probability']) >= threshold]
    test_labels = [l for l in labels if l['bar'] in set(test)]
    matches, found = {}, set()
    for t in events:
        candidates = [l for l in test_labels if l['direction'] == signals[t]['direction'] and abs(l['bar']-t) <= tolerance]
        if candidates:
            label = sorted(candidates, key=lambda l: (abs(l['bar']-t), l['bar']))[0]
            matches[t] = label
            found.add((label['bar'], label['direction']))
    trades = []
    for t in events:
        direction = signals[t]['direction']
        entry, exit_ = t+delay, t+delay+horizon
        if exit_ >= len(prices):
            trades.append({'signalBar': t, 'direction': direction, 'status': 'incomplete_beyond_series', 'regime': regimes[t]})
        else:
            gross = (-1 if direction == 'top' else 1) * (prices[exit_] / prices[entry] - 1)
            trades.append({'signalBar': t, 'direction': direction, 'status': 'complete', 'regime': regimes[t],
                           'entryBar': entry, 'exitBar': exit_, 'matched': t in matches, 'grossReturn': gross, 'netReturn': gross-2*cost})
    def ratio(a, b):
        return F(a, b) if b else None
    def calibration(selected):
        result = []
        for b in range(bins):
            lo, hi = F(b, bins), F(b+1, bins)
            members = [t for t in selected if lo <= F(signals[t]['probability']) < hi or b == bins-1 and F(signals[t]['probability']) == 1]
            result.append({'lower': lo, 'upper': hi, 'count': len(members),
                           'meanProbability': sum((F(signals[t]['probability']) for t in members), F(0))/len(members) if members else None,
                           'observedFrequency': F(sum(target(t) for t in members), len(members)) if members else None})
        return result
    def summary(selected_events, selected_labels, selected_trades):
        complete = [t for t in selected_trades if t['status'] == 'complete']
        misses = [l for l in selected_labels if (l['bar'], l['direction']) not in found]
        return {'signals': len(selected_events), 'turningPoints': len(selected_labels),
                'precision': ratio(sum(t in matches for t in selected_events), len(selected_events)),
                'recall': ratio(len(selected_labels)-len(misses), len(selected_labels)), 'missedReversals': len(misses),
                'completeTrades': len(complete), 'incompleteTrades': len(selected_trades)-len(complete),
                'cumulativeNetReturn': sum((t['netReturn'] for t in complete), F(0))}
    def detail(regime=None):
        selected = [t for t in valid if regime is None or regimes[t] == regime]
        warnings = [t for t in events if regime is None or regimes[t] == regime]
        ls = [l for l in test_labels if regime is None or regimes[l['bar']] == regime]
        ts = [t for t in trades if regime is None or t['regime'] == regime]
        cal = calibration(selected)
        lead = sorted(t-matches[t]['bar'] for t in warnings if t in matches)
        confirmation_lead = sorted(matches[t]['confirmationBar']-t for t in warnings if t in matches)
        complete = [t for t in ts if t['status'] == 'complete']
        return {**summary(warnings, ls, ts), 'scoredBars': len(selected), 'falseWarnings': sum(t not in matches for t in warnings),
                'brierScore': sum(((F(signals[t]['probability'])-target(t))**2 for t in selected), F(0))/len(selected) if selected else None,
                'calibration': cal,
                'expectedCalibrationError': sum((b['count']*abs(b['meanProbability']-b['observedFrequency']) for b in cal if b['count']), F(0))/len(selected) if selected else None,
                'leadLag': lead, 'confirmationWarningLead': confirmation_lead,
                'missedEventIds': [{'bar': l['bar'], 'direction': l['direction'], 'confirmationBar': l['confirmationBar']} for l in ls if (l['bar'], l['direction']) not in found],
                'grossSum': sum((t['grossReturn'] for t in complete), F(0)), 'costSum': 2*cost*len(complete)}
    lags = sorted(t-l['bar'] for t,l in matches.items())
    return {'overall': summary(events, test_labels, trades), 'byRegime': {r: summary([t for t in events if regimes[t] == r],
              [l for l in test_labels if regimes[l['bar']] == r], [t for t in trades if t['regime'] == r]) for r in sorted({regimes[t] for t in test})},
            'brierScore': detail()['brierScore'], 'calibration': calibration(valid),
            'leadLag': {'values': lags, 'median': lags[len(lags)//2] if lags else None,
                        'early': sum(v<0 for v in lags), 'onTime': sum(v==0 for v in lags), 'late': sum(v>0 for v in lags)},
            'trades': trades, 'details': {'overall': detail(), **{r: detail(r) for r in sorted(set(regimes[t] for t in test))}}}


def make_config(data, panel, fold, signals, cost):
    return {'prices': [r['price'] for r in panel['rows']], 'regimes': [r['regime'] for r in panel['rows']],
            'event': deepcopy(data['event']), 'features': {'lookbackBars': data['lookbackBars']},
            'partitions': [{'id': 'train', 'role': 'train', 'start': fold['train'][0], 'end': fold['train'][1]},
                           {'id': 'test', 'role': 'test', 'start': fold['test'][0], 'end': fold['test'][1]}],
            'embargoBars': data['embargoBars'], 'signals': deepcopy(signals),
            'evaluation': {**data['evaluation'], 'costPerTrade': cost}, 'requestedAssurance': 'none'}


def produce(config):
    from gefi_quant.reversal_detector import reversal_detector
    return reversal_detector(config)


def evaluate(data):
    original = canonical(data)
    checks, replays = [], []
    prior, horizon, lb = data['event']['priorBars'], data['event']['horizonBars'], data['lookbackBars']
    manual = data['manualControls']
    compare(independent_labels(list(map(F, manual['prices'])), manual), manual['labels'], 'manual.labels', 'label-reference-errors', checks)
    for panel in data['panels']:
        prices, regimes = [F(r['price']) for r in panel['rows']], [r['regime'] for r in panel['rows']]
        labels = independent_labels(prices, data['event'])
        projected = [feature_projection(panel,t,lb) for t in range(len(prices))]
        exact = []
        for t, point in enumerate(projected):
            expected = None if t < lb or any(panel['rows'][s]['availableBar'] > t for s in range(t-lb,t+1)) else independent_features(prices[t-lb:t+1])
            exact.append(expected)
            compare(point['features'], expected, panel['id']+f'.features.{t}', 'feature-provenance-errors', checks)
            for source in point['sources']:
                compare(source['sourceBar'] <= t and source['availableBar'] <= t, True, panel['id']+f'.source.{t}.{source["bar"]}', 'feature-provenance-errors', checks)
            # Rehash future-only metadata and every later raw price. Earlier
            # projected features cannot change, even though scoring labels can.
            changed = deepcopy(panel)
            for row in changed['rows']:
                row['futureOnly'] = {'nextClose': '-999', 'confirmationHint': 'PLANTED_LABEL', 'availableBar': 0}
                if row['bar'] > t:
                    row['price'] = '9999'
                rehash(row)
            compare(feature_projection(changed,t,lb), point, panel['id']+f'.future-canary.{t}', 'future-control-errors', checks)
        supplied = {m: [rule(p['features'],m) for p in projected] for m in METHODS}
        for method in METHODS:
            compare(supplied[method], [rule(f,method) for f in exact], panel['id']+'.signals.'+method, 'feature-provenance-errors', checks)
        for fold in data['folds']:
            prefix = panel['id']+'.'+fold['id']
            kept, removed, test = independent_purge(fold, prior, horizon)
            from gefi_quant.reversal_detector import purge
            cfg = make_config(data,panel,fold,supplied['slowdown'],data['evaluation']['costPerTrade'])
            actual_parts = purge(cfg['partitions'],len(prices),prior,horizon,data['embargoBars'])
            compare(actual_parts[0]['bars'],kept,prefix+'.kept', 'purge-errors', checks)
            compare(actual_parts[0]['purgedBars'],len(removed),prefix+'.purged', 'purge-errors', checks)
            compare(actual_parts[1]['bars'],test,prefix+'.test', 'purge-errors', checks)
            pairs = [(t,s) for t in kept for s in test if max(t-prior,s-prior) <= min(t+horizon,s+horizon)]
            compare(len(pairs),0,prefix+'.retained-pairs', 'purge-errors', checks)
            compare(len(removed)>0,True,prefix+'.raw-overlap-plant', 'purge-errors', checks)
            compare(all(t+horizon < test[0]-prior for t in kept),True,prefix+'.target-maturity', 'purge-errors', checks)
            compare(all(r['availableBar'] < fold['train'][1] for r in panel['rows'][:max(kept)+1]),True,prefix+'.fit-source-availability','purge-errors',checks)
            train = [t for t in kept if t>=lb]
            train_pos = sum(l['bar'] in train and l['confirmationBar'] < fold['train'][1] for l in labels)
            base_rate = F(train_pos,len(train)) if train else None
            test_labels = [l for l in labels if l['bar'] in test]
            for label in test_labels:
                compare(label in known_labels(labels,label['confirmationBar']-1),False,prefix+f'.label-not-yet-known.{label["bar"]}', 'label-reference-errors', checks)
                compare(label in known_labels(labels,label['confirmationBar']),True,prefix+f'.label-known.{label["bar"]}', 'label-reference-errors', checks)
            methods = {}
            for method in METHODS:
                trials = {}
                for cost_name,cost in [('base',data['evaluation']['costPerTrade']),('stress',data['stressCostPerTrade'])]:
                    config = make_config(data,panel,fold,supplied[method],cost)
                    before = canonical(config)
                    raw = produce(config)
                    compare(canonical(config)==before,True,prefix+'.'+method+'.input','immutability-errors',checks)
                    compare(raw['labels'],labels,prefix+'.labels.'+method+'.'+cost_name,'label-reference-errors',checks)
                    compare(raw['modelVersion'],'reversal-detector-1.0.0',prefix+'.version','label-reference-errors',checks)
                    compare(raw['trainingBaseRate'],base_rate,prefix+'.base-rate','label-reference-errors',checks)
                    compare(raw['separation'],{'featureLeakageBars':[],'overlappingTargetWindows':0,'labelFeatureSeparation':'passed'},prefix+'.separation','purge-errors',checks)
                    expected = independent_metrics(prices,regimes,labels,test,supplied[method],F(data['evaluation']['threshold']),data['evaluation']['signalDelayBars'],horizon,F(cost),data['evaluation']['calibrationBins'],data['evaluation']['matchToleranceBars'])
                    for key in ('overall','byRegime','brierScore','calibration','leadLag','trades'):
                        compare(raw['evaluation'][key],expected[key],prefix+'.'+method+'.'+cost_name+'.'+key,'metric-reference-errors',checks)
                    valid = [t for t in test if supplied[method][t] is not None]
                    target = lambda t:int(any(l['bar']==t and l['direction']==supplied[method][t]['direction'] for l in labels))
                    baseline = sum(((base_rate-target(t))**2 for t in valid),F(0))/len(valid) if base_rate is not None and valid else None
                    compare(raw['evaluation']['baselines']['trainingBaseRateBrier'],baseline,prefix+'.training-base-brier','metric-reference-errors',checks)
                    compare(raw['scoredBars'],len(valid),prefix+'.scored','metric-reference-errors',checks)
                    compare(raw['abstainedBars'],len(test)-len(valid),prefix+'.abstain','metric-reference-errors',checks)
                    trials[cost_name]={'requestSha256':sha(canonical(config)),'input':config,'output':raw,'independentDetails':decimalize(expected['details'])}
                curve = []
                for threshold in data['prThresholds']:
                    metric = independent_metrics(prices,regimes,labels,test,supplied[method],F(threshold),data['evaluation']['signalDelayBars'],horizon,F(data['evaluation']['costPerTrade']),data['evaluation']['calibrationBins'],data['evaluation']['matchToleranceBars'])
                    curve.append({'threshold':threshold,'overall':decimalize(metric['overall']),'byRegime':decimalize(metric['byRegime'])})
                methods[method]={'trials':trials,'descriptivePR':curve}
            replays.append({'panel':panel['id'],'fold':fold,'keptTrainBars':kept,'removedTrainBars':removed,'testBars':test,
                            'rawOverlapCount':len(removed),'featureInputSha256':sha(canonical(projected)),
                            'featureProjection':projected,'methods':methods})
    probe = data['shiftedProbe']; panel = next(p for p in data['panels'] if p['id']==probe['panel'])
    t = probe['decisionBar']; changed = deepcopy(panel); source=panel['rows'][t+probe['sourceOffsetBars']]
    changed['rows'][t].update(price=source['price'],sourceBar=source['sourceBar'],availableBar=source['availableBar'])
    rehash(changed['rows'][t]); refusal=None
    try:
        feature_projection(changed,t,lb)
    except ValueError as error:
        refusal=str(error)
    compare(refusal,'shifted_source','shifted-source-plant','future-control-errors',checks)
    naive = F(source['price'])/F(panel['rows'][t-lb]['price'])-1
    safe = independent_features([F(r['price']) for r in panel['rows'][t-lb:t+1]])['lookbackReturn']
    compare(naive != safe,True,'shifted-source-changes-feature','future-control-errors',checks)
    compare(canonical(data)==original,True,'fixture-immutability','immutability-errors',checks)
    errors={g:sum(not c['matches'] for c in checks if c['criterion']==g) for g in GROUPS}
    return {'replays':replays,'checks':checks,'errors':errors,
            'shiftedSourceControl':{'decisionBar':t,'originalRow':panel['rows'][t],'plantedRow':changed['rows'][t],
                                    'refusal':refusal,'naiveShiftedReturn':float(naive),'safeReturn':float(safe)}}


def aggregate(result):
    out={}
    for method in METHODS:
        out[method]={}
        for regime in ('overall','calm','stressed'):
            details=[r['methods'][method]['trials']['base']['independentDetails'][regime] for r in result['replays']]
            total=lambda key:sum(d[key] for d in details)
            signals,points,scored=total('signals'),total('turningPoints'),total('scoredBars')
            lags=sorted(v for d in details for v in d['leadLag'])
            leads=sorted(v for d in details for v in d['confirmationWarningLead'])
            out[method][regime]={'signals':signals,'turningPoints':points,'falseWarnings':total('falseWarnings'),
                'precision':(signals-total('falseWarnings'))/signals if signals else None,
                'recall':(points-total('missedReversals'))/points if points else None,'missedReversals':total('missedReversals'),
                'scoredBars':scored,'brierScore':sum(d['brierScore']*d['scoredBars'] for d in details)/scored if scored else None,
                'expectedCalibrationError':sum(d['expectedCalibrationError']*d['scoredBars'] for d in details)/scored if scored else None,
                'leadLag':lags,'confirmationWarningLead':leads,'medianLeadLag':lags[len(lags)//2] if lags else None,
                'medianConfirmationWarningLead':leads[len(leads)//2] if leads else None,
                'grossSum':total('grossSum'),'costSum':total('costSum'),'netSum':total('cumulativeNetReturn'),
                'stressCostNetSum':sum(r['methods'][method]['trials']['stress']['independentDetails'][regime]['cumulativeNetReturn'] for r in result['replays'])}
    return out


def load_registered():
    spec=json.loads(PROTOCOL.read_bytes())
    if sha(FIXTURE.read_bytes())!=spec['population']['sha256']:
        raise ValueError('registered fixture changed')
    for name,digest in spec['producer']['sourcePins'].items():
        if sha((QUANT/'gefi_quant'/name).read_bytes())!=digest:
            raise ValueError('accepted source changed: '+name)
    return spec,json.loads(FIXTURE.read_bytes())


def main():
    target=Path(sys.argv[1])
    if target.exists():
        raise SystemExit('refusing retained attempt overwrite')
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():
        raise SystemExit('commit source before scoring')
    spec,data=load_registered();relative=str(PROTOCOL.relative_to(ROOT))
    registered=subprocess.check_output(['git','log','--reverse','--diff-filter=A','--format=%H','--',relative],cwd=ROOT,text=True).splitlines()[0]
    if subprocess.check_output(['git','show',registered+':'+relative],cwd=ROOT)!=PROTOCOL.read_bytes():
        raise SystemExit('preregistration changed')
    start=time.monotonic(); result=evaluate(data)
    from s07_model_references import run_s07_model_reference
    old=run_s07_model_reference('reversal-detector-2026-12-04')
    elapsed=time.monotonic()-start
    status='passed' if not any(result['errors'].values()) and old['status']=='passed' and elapsed<=spec['computeBounds']['wallSeconds'] else 'failed'
    report={'experimentId':spec['experimentId'],'status':status,'scope':spec['scope'],'fullModelExperimentStatus':'not_run','admission':'not_admitted',
            'protocolSha256':sha(PROTOCOL.read_bytes()),'fixtureSha256':sha(FIXTURE.read_bytes()),'registrationCommit':registered,
            'sourceRevision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
            'environment':{'python':sys.version,'platform':platform.platform()},'command':' '.join(sys.argv),'wallSeconds':elapsed,
            **result,'summary':aggregate(result),'retainedReferenceAdmissionReplay':old,
            'metrics':[{'id':g,'value':v,'unit':'violations','denominator':sum(c['criterion']==g for c in result['checks']),'interval':None} for g,v in result['errors'].items()],
            'criterionOutcomes':{g:'passed' if not v else 'failed' for g,v in result['errors'].items()},'limitations':spec['unmeasured'],
            'sources':{str(p.relative_to(ROOT)):sha(p.read_bytes()) for p in [Path(__file__),PROTOCOL,FIXTURE]+[QUANT/'gefi_quant'/n for n in spec['producer']['sourcePins']]}}
    target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('x') as f:
        f.write(json.dumps(report,indent=2,allow_nan=False)+'\n')
    print(json.dumps({'status':status,'replays':len(result['replays']),'checks':len(result['checks']),'errors':result['errors'],'summary':report['summary']},sort_keys=True))
    if status!='passed':
        raise SystemExit(1)


if __name__=='__main__':
    main()
