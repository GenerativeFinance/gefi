"""GF-M86 Stablecoin Depeg Monitor measures (protocol gfm_protocols/GF-M86.json).

Venue eligibility, reference-value conversion, median aggregation, dispersion, depth and
reserve-document visibility are recomputed here from the inputs with exact rationals, per the
protocol's eligibilityRule. The synthetic replay is a constructed episode with a declared truth
path; it is not historical market data and says nothing about real depeg detection.
"""
import copy
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from fractions import Fraction as F

from gfm_experiments import metric, unavailable, cases_of, rational

FORMAT = '%Y-%m-%dT%H:%M:%SZ'
LEVELS = ('normal', 'warning', 'alert')


def stamp(text):
    return datetime.strptime(text, FORMAT).replace(tzinfo=timezone.utc)


def median(values):
    ordered, mid = sorted(values), len(values) // 2
    return ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2


def recompute(data):
    """The protocol eligibilityRule: passing set P, expected eligible set E, coverage."""
    as_of, p = stamp(data['asOf']), data['policy']
    peg = [e for e in sorted(data['pegHistory'], key=lambda e: stamp(e['effectiveFrom'])) if stamp(e['effectiveFrom']) <= as_of][-1]
    currency, ref = peg['pegCurrency'], F(peg['referenceValue'])
    fx = {}
    for r in data['fxRates']:
        key, seen = (r['currency'], r['pegCurrency']), stamp(r['observedAt'])
        if seen <= as_of and (key not in fx or seen > fx[key][0]):
            fx[key] = (seen, F(r['rate']))
    passing = {}
    for q in data['quotes']:
        seen, bid, ask = stamp(q['observedAt']), F(q['bid']), F(q['ask'])
        if seen > as_of or (as_of - seen).total_seconds() > p['maxQuoteAgeSeconds'] or ask < bid:
            continue
        rate = F(1)
        if q['currency'] != currency:
            entry = fx.get((q['currency'], currency))
            if entry is None or (as_of - entry[0]).total_seconds() > p['maxFxAgeSeconds']:
                continue
            rate = entry[1]
        mid = (bid + ask) / 2
        depth = min(F(q['bidDepth']), F(q['askDepth'])) * rate
        if (ask - bid) / mid * 10000 <= p['maxSpreadBps'] and depth >= F(p['minDepthPeg']):
            passing[q['venueId']] = (mid * rate, depth)
    expected = passing
    if len(passing) >= p['minVenues']:
        centre = median([m for m, _ in passing.values()])
        expected = {v: x for v, x in passing.items() if abs(x[0] - centre) / ref * 10000 <= p['outlierBandBps']}
    covered = len(passing) >= p['minVenues'] and len(expected) >= p['minVenues']
    mids = [m for m, _ in expected.values()]
    deviation = (median(mids) - ref) / ref * 10000 if mids else None
    dispersion = (max(mids) - min(mids)) / ref * 10000 if mids else None
    return {'P': passing, 'E': expected, 'covered': covered, 'deviation': deviation, 'dispersion': dispersion,
            'depth': sum((d for _, d in expected.values()), F(0))}


def level(deviation, policy):
    size = abs(deviation)
    return 'alert' if size >= policy['alertBps'] else 'warning' if size >= policy['warnBps'] else 'normal'


def reserve_mismatch(data, out):
    as_of, docs = stamp(data['asOf']), data['reserveDocuments']
    visible = [d for d in docs if stamp(d['publishedAt']) <= as_of]
    delayed = sorted(d['documentId'] for d in docs if stamp(d['publishedAt']) > as_of)
    latest, age, status = None, None, 'missing'
    if visible:
        best = max(visible, key=lambda d: (date.fromisoformat(d['periodEnd']), stamp(d['publishedAt']), d['documentId']))
        latest, age = best['documentId'], (as_of.date() - date.fromisoformat(best['periodEnd'])).days
        status = 'stale' if age > data['policy']['maxReserveAgeDays'] else 'fresh'
    reserve = out['reserve']
    return (reserve['latestDocumentId'], reserve['notYetPublishedAtCutoff'], reserve['ageDays'], reserve['status']) != (latest, delayed, age, status)


def replay_input(base, k, outage):
    as_of = stamp('2026-12-01T12:00:00Z') + timedelta(seconds=60 * k)
    mid = Decimal('1' if k < 10 else '0.997' if k < 20 else '0.985' if k < 25 else '0.9995')
    at = lambda seconds: (as_of - timedelta(seconds=seconds)).strftime(FORMAT)
    honest = lambda venue, age, depth: {'venueId': venue, 'observedAt': at(age), 'currency': 'USD', 'bid': str(mid - Decimal('0.0001')),
                                        'ask': str(mid + Decimal('0.0001')), 'bidDepth': depth, 'askDepth': depth}
    quotes = [honest('V1', 30, '2000000')]
    if k not in outage:
        quotes += [honest('V2', 45, '1000000'), honest('V3', 20, '800000')]
    quotes += [{'venueId': 'V4', 'observedAt': at(10), 'currency': 'USD', 'bid': '0.95', 'ask': '0.951', 'bidDepth': '1000', 'askDepth': '1000'},
               {'venueId': 'V6', 'observedAt': at(5), 'currency': 'USD', 'bid': '0.97', 'ask': '0.9702', 'bidDepth': '5000000', 'askDepth': '5000000'}]
    truth = level((mid - 1) * 10000, base['policy'])
    return dict(copy.deepcopy(base), asOf=as_of.strftime(FORMAT), quotes=quotes, previousAlert=None), truth


def measure(protocol, spec, run, observed):
    grid = protocol['population']['perturbationGrid']
    inputs = cases_of(spec, set(protocol['population']['caseIds']))
    ref = inputs['reference-venues']
    runs = [(inputs[c], observed[c]) for c in protocol['population']['caseIds'] if 'reserve' in observed[c]]

    def execute(data):
        out = run(data)
        if 'reserve' in out:
            runs.append((data, out))
        return out

    def with_policy(**change):
        data = copy.deepcopy(ref)
        data['policy'].update(change)
        return data

    staleness = []
    for value in grid['maxQuoteAgeSeconds']['values']:
        data = with_policy(maxQuoteAgeSeconds=value)
        staleness.append((data, execute(data)))
    for value in grid['maxFxAgeSeconds']['values']:
        execute(with_policy(maxFxAgeSeconds=value))
    honest = {v: x[0] for v, x in recompute(ref)['P'].items() if v in ('V1', 'V2', 'V3')}
    manipulation = []
    for variant in grid['manipulatedThinQuoteVariants']['values']:
        data = copy.deepcopy(ref)
        data['quotes'] = [variant['quote'] if q['venueId'] == 'V4' else q for q in data['quotes']]
        manipulation.append((data, execute(data)))
    for variant in grid['pegVariants']:
        data = copy.deepcopy(ref)
        if variant['id'] == 'eur-peg-after-cutoff':
            data['pegHistory'].append({'effectiveFrom': '2026-12-01T12:00:01Z', 'pegCurrency': 'EUR', 'referenceValue': '1', 'sourceId': 'issuer-terms-v2'})
        elif variant['id'] == 'eur-peg-with-usd-eur-fx':
            data['pegHistory'].append({'effectiveFrom': '2026-12-01T00:00:00Z', 'pegCurrency': 'EUR', 'referenceValue': '1', 'sourceId': 'issuer-terms-v2'})
            data['fxRates'].append({'currency': 'USD', 'pegCurrency': 'EUR', 'rate': '0.92', 'observedAt': '2026-12-01T11:59:00Z', 'sourceId': 'fx-usd-eur'})
        elif variant['id'] == 'usd-reference-value-change':
            data['pegHistory'].append({'effectiveFrom': '2026-11-30T00:00:00Z', 'pegCurrency': 'USD', 'referenceValue': '0.99', 'sourceId': 'issuer-terms-v3'})
        else:
            raise RuntimeError(f"GF-M86: undeclared peg variant {variant['id']}")
        execute(data)
    for value in grid['reserveDocumentVariants']['values']:
        data = copy.deepcopy(ref)
        if value == 'no-documents':
            data['reserveDocuments'] = []
        else:
            next(d for d in data['reserveDocuments'] if d['documentId'] == 'D2')['publishedAt'] = value
        execute(data)

    replay, previous = [], None
    outage = set(grid['syntheticReplay']['venueOutages']['snapshots'])
    for k in range(30):
        data, truth = replay_input(ref, k, outage)
        data['previousAlert'] = copy.deepcopy(previous)
        out = execute(data)
        replay.append((data, out, truth))
        alert = out['alert']
        if alert['state'] in ('warning', 'alert'):
            same = previous is not None and previous['alertId'] == alert['alertId']
            previous = {'alertId': alert['alertId'], 'state': alert['state'], 'openedAt': previous['openedAt'] if same else data['asOf'],
                        'lastNotifiedAt': data['asOf'] if alert['notify'] else previous['lastNotifiedAt']}
        elif not (out['computationStatus'] == 'insufficient_coverage' and previous is not None):
            previous = None

    venues = venue_mismatch = residual_points = level_bad = reserve_bad = insufficient = silent = retained = 0
    conversion, depth = F(0), F(0)
    for data, out in runs:
        expect = recompute(data)
        engine = {r['venueId'] for r in out['venueDecisions'] if r['decision'] == 'eligible'}
        venues += len(data['quotes'])
        retained += len(engine)
        venue_mismatch += len(set(expect['E']) ^ engine) + ((out['computationStatus'] == 'computed_observed') != expect['covered'])
        reserve_bad += reserve_mismatch(data, out)
        if out['computationStatus'] == 'computed_observed' and expect['E']:
            residual_points += 1
            conversion = max(conversion, abs(expect['deviation'] - rational(out['deviationBps'])),
                             abs(expect['dispersion'] - rational(out['crossVenueDispersionBps'])))
            depth = max(depth, abs(expect['depth'] - rational(out['retainedDepthPeg'])))
            level_bad += out['alert']['level'] != level(expect['deviation'], data['policy'])
        if out['computationStatus'] == 'insufficient_coverage':
            insufficient += 1
            prior = data['previousAlert']
            silent += out['deviationBps'] is not None or (prior is not None and (
                out['alert']['action'] != 'data_unavailable_alert_held' or out['alert']['alertId'] != prior['alertId']))
    bound_bad = sum(out.get('computationStatus') != 'computed_observed'
                    or not min(honest.values()) <= rational(out['aggregateMidPeg']) <= max(honest.values()) for _, out in manipulation)

    renotify = ref['policy']['renotifyAfterSeconds']
    last, notifications, duplicates, raised, false_alerts = {}, 0, 0, 0, 0
    for data, out, truth in replay:
        alert, now = out['alert'], stamp(data['asOf'])
        if not alert['notify']:
            continue
        notifications += 1
        prior = last.get(alert['alertId'])
        duplicates += prior is not None and prior[0] == alert['state'] and (now - prior[1]).total_seconds() < renotify
        last[alert['alertId']] = (alert['state'], now)
        if alert['action'] in ('open', 'escalate', 'renotify'):
            raised += 1
            false_alerts += LEVELS.index(alert['state']) > LEVELS.index(truth)

    def delay(onset, states):
        start = stamp(onset)
        hits = [stamp(d['asOf']) for d, o, _ in replay if stamp(d['asOf']) >= start and o['alert']['notify'] and o['alert']['state'] in states]
        return (min(hits) - start).total_seconds()

    stale_devs = [recompute(d)['deviation'] for d, o in staleness if o['computationStatus'] == 'computed_observed']
    return [
        metric('venue-eligibility-mismatch-count', venue_mismatch, 'venues', venues),
        metric('reference-conversion-residual-max', conversion, 'basis points', residual_points),
        metric('depth-residual-max', depth, 'peg currency units', residual_points),
        metric('alert-level-mismatch-count', level_bad, 'executions', residual_points),
        metric('manipulation-bound-violation-count', bound_bad, 'executions', len(manipulation)),
        metric('reserve-document-mismatch-count', reserve_bad, 'executions', len(runs)),
        metric('duplicate-notification-count', duplicates, 'notifications', notifications),
        metric('outage-silent-resolution-count', silent, 'executions', insufficient),
        metric('false-alert-count', false_alerts, 'notifications', raised),
        metric('detection-delay-warning', delay('2026-12-01T12:10:00Z', ('warning', 'alert')), 'seconds'),
        metric('detection-delay-alert', delay('2026-12-01T12:20:00Z', ('alert',)), 'seconds'),
        metric('replay-coverage-ratio', F(sum(o['computationStatus'] == 'computed_observed' for _, o, _ in replay), len(replay)), 'ratio', len(replay)),
        metric('venue-retention-ratio', F(retained, venues), 'ratio', venues),
        metric('cross-venue-dispersion', recompute(ref)['dispersion'], 'basis points'),
        metric('cross-venue-dispersion-max-manipulation', max(recompute(d)['dispersion'] for d, _ in manipulation), 'basis points', len(manipulation)),
        metric('staleness-deviation-sensitivity', max(stale_devs) - min(stale_devs), 'basis points', len(stale_devs)),
        unavailable('stress-model-calibration', 'ratio'),
        unavailable('historical-incident-detection', 'seconds'),
    ]
