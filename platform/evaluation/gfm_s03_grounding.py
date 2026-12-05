"""Session 03 GF-M experiment measurements: grounding group (GF-M17, GF-M18, GF-M77..GF-M80).

Each function executes the perturbation grid registered in ``gfm_protocols/GF-Mxx.json`` and
recomputes the registered invariants from the supplied inputs with exact integers and Fractions.
Engine residual, status-summary and digest fields are compared against those recomputations; they
are never taken as the truth. Decimal text is re-rendered here (exact or half-even) rather than with
the engine's ``grounding.decimal_text``.
"""
import copy
import datetime
import hashlib
import json

from gfm_s03_common import F, cases_of, computed, metric, rational  # noqa: F401


# --- shared helpers -----------------------------------------------------------------------

def decimal_text(value, places):
    """Exact decimal text when it terminates within ``places``, otherwise half-even; no trailing zeros."""
    scaled = F(value) * 10 ** places
    n = round(scaled)  # Fraction.__round__ rounds half to even
    sign = '-' if n < 0 else ''
    digits = str(abs(n)).zfill(places + 1)
    whole, frac = (digits[:-places], digits[-places:].rstrip('0')) if places else (digits, '')
    text = sign + whole + ('.' + frac if frac else '')
    return '0' if text == '-0' else text


def money_text(minor, digits):
    return decimal_text(F(int(minor), 10 ** digits), digits)


def day(text):
    return datetime.date.fromisoformat(text)


def sha256_text(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def executions(spec, observed, extra):
    """Reference executions (input, output) in study order followed by the grid executions."""
    return [(case['input'], observed[case['id']]) for case in spec['cases']] + extra


def facts_of(payload):
    return {f['id']: f for f in (payload or {}).get('facts', [])}


def blocked_proof(out):
    return out.get('computationStatus') == 'blocked' and out.get('code') == 'UNSUPPORTED_CAPABILITY'


def rejected_or_blocked(out):
    return not computed(out)


# --- GF-M77 credit memo facts -------------------------------------------------------------

def _m77_lines(c):
    reporting = c['reportingPeriod']
    inside = [d for d in c['documents'] if d['period'] == reporting]
    outside = [d for d in c['documents'] if d['period'] != reporting]
    values = {}
    for d in inside:
        for line in d['lines']:
            values.setdefault((d['basis'], line['metric']), {})[d['id']] = int(line['amountMinor'])
    return inside, outside, values


def _m77_resolve(values, basis, metric):
    """(value, None) or (None, reason) for one (basis, metric) term."""
    found = values.get((basis, metric))
    if not found:
        return None, 'metric_unavailable'
    distinct = set(found.values())
    return (distinct.pop(), None) if len(distinct) == 1 else (None, 'contradictory_source_values')


def _m77_identity(values, ident):
    total, why = _m77_resolve(values, ident['basis'], ident['total'])
    if why:
        return None
    parts = 0
    for comp in ident['components']:
        v, why = _m77_resolve(values, ident['basis'], comp['metric'])
        if why:
            return None
        parts += comp['sign'] * v
    return total - parts


def _m77_covenant(values, cov):
    """(ratio, headroom, breached) or None when a term is unresolved or the denominator is not positive."""
    num, why_n = _m77_resolve(values, cov['basis'], cov['numerator'])
    den, why_d = _m77_resolve(values, cov['basis'], cov['denominator'])
    if why_n or why_d or den <= 0:
        return None
    ratio, threshold = F(num, den), F(cov['threshold'])
    if cov['comparison'] == 'max':
        return ratio, threshold - ratio, ratio > threshold
    return ratio, ratio - threshold, ratio < threshold


def _m77_grid(spec, protocol, run):
    grid = protocol['population']['perturbationGrid']
    out = []

    def go(data):
        out.append((data, run(data)))

    off = grid['offPeriodDocument']
    data = copy.deepcopy(cases_of(spec, {off['case']})[off['case']])
    next(d for d in data['documents'] if d['id'] == off['document'])['period'] = copy.deepcopy(off['period'])
    go(data)
    fc = grid['forecastBasisDocument']
    data = copy.deepcopy(cases_of(spec, {fc['case']})[fc['case']])
    next(d for d in data['documents'] if d['id'] == fc['document'])['basis'] = fc['basis']
    go(data)
    ms = grid['missingSourceLine']
    for removed in ms['removedMetric']:
        data = copy.deepcopy(cases_of(spec, {ms['case']})[ms['case']])
        doc = next(d for d in data['documents'] if d['id'] == ms['document'])
        doc['lines'] = [line for line in doc['lines'] if line['metric'] != removed]
        go(data)
    return out


def gf_m77(protocol, spec, run, observed):
    runs = executions(spec, observed, _m77_grid(spec, protocol, run))
    citation = citation_n = 0
    identity_res, identity_n = F(0), 0
    covenant_res, covenant_n = F(0), 0
    unsupported = unsupported_n = 0
    omitted = omitted_n = 0
    critical = breached = unresolved = excluded = 0
    headrooms = []
    for c, out in runs:
        if c['requestedAssurance'] == 'proof_required':
            unsupported_n += 1
            emitted = len(facts_of(out.get('groundingPayload')))
            unsupported += emitted if blocked_proof(out) else max(1, emitted)
            continue
        if not computed(out):
            continue
        digits = c['minorDigits']
        inside, outside, values = _m77_lines(c)
        facts = facts_of(out['groundingPayload'])
        identities = {i['id']: i for i in c['identities']}
        covenants = {k['id']: k for k in c['covenants']}
        in_docs = {d['id']: d for d in inside}
        out_docs = {d['id']: d for d in outside}

        # citation-resolution-violation-count
        for fid, f in facts.items():
            citation_n += 1
            ok = False
            if f['unit'] == 'currency_amount' and f['metric'] not in ('identity_residual', 'reconciliation_residual'):
                for d in inside:
                    lines = {line['metric']: line['amountMinor'] for line in d['lines']}
                    if fid == f"{d['id']}-{f['metric']}" and f['metric'] in lines:
                        ok = f['basis'] == d['basis'] and f['value'] == money_text(lines[f['metric']], digits)
                        break
            elif fid.startswith('excluded-'):
                ok = fid[len('excluded-'):] in out_docs
            elif fid.startswith('identity-'):
                ident = identities.get(fid[len('identity-'):])
                ok = ident is not None and f['basis'] == ident['basis'] and f['metric'] == 'identity_residual'
            elif fid.startswith('covenant-'):
                rest = fid[len('covenant-'):]
                cov = covenants.get(rest) or (covenants.get(rest[:-len('-headroom')]) if rest.endswith('-headroom') else None)
                ok = cov is not None and f['basis'] == cov['basis']
            else:
                ok = fid == 'reconciliation-residual'
            citation += not ok
        for d in inside:
            for line in d['lines']:
                citation_n += 1
                citation += f"{d['id']}-{line['metric']}" not in facts

        # identity-recomputation-residual-max
        recomputed = {name: _m77_identity(values, ident) for name, ident in identities.items()}
        for row in out['identities']:
            if row['status'] in ('reconciled', 'failed') and recomputed.get(row['id']) is not None:
                identity_n += 1
                identity_res = max(identity_res, abs(int(row['residualMinor']) - recomputed[row['id']]))
        recon = facts.get('reconciliation-residual')
        if recon is not None and recon['value'] is not None:
            identity_n += 1
            total = sum(abs(r) for r in recomputed.values() if r is not None)
            identity_res = max(identity_res, abs(F(recon['value']) * 10 ** digits - total))

        # covenant-recomputation-residual-max
        evaluated = {name: _m77_covenant(values, cov) for name, cov in covenants.items()}
        for row in out['covenants']:
            if row['status'] in ('passed', 'breached') and evaluated.get(row['id']) is not None:
                ratio, headroom, _ = evaluated[row['id']]
                covenant_n += 1
                covenant_res = max(covenant_res, abs(rational(row['ratio']) - ratio), abs(rational(row['headroom']) - headroom))

        # unsupported-fact-emission-count
        any_unresolved = any(r is None for r in recomputed.values())
        for fid, f in facts.items():
            unsupported_n += 1
            if f['value'] is None:
                continue
            if fid.startswith('identity-'):
                unsupported += recomputed.get(fid[len('identity-'):]) is None
            elif fid.startswith('covenant-'):
                rest = fid[len('covenant-'):]
                name = rest if rest in covenants else rest[:-len('-headroom')]
                unsupported += evaluated.get(name) is None
            elif fid == 'reconciliation-residual':
                unsupported += any_unresolved
            else:
                unsupported += any(fid == f"{d['id']}-{line['metric']}" for d in outside for line in d['lines'])

        # omitted-critical-risk-count
        def has(fid, *quals, null=False):
            f = facts.get(fid)
            return (f is not None and f['severity'] == 'critical' and set(quals) <= set(f['qualifiers'])
                    and (not null or f['value'] is None))
        for name, result in evaluated.items():
            if result is None:
                omitted_n += 1
                omitted += not has(f'covenant-{name}', 'missing_information', null=True)
            elif result[2]:
                omitted_n += 1
                omitted += not has(f'covenant-{name}', 'adverse', 'covenant_breached')
        for name, residual in recomputed.items():
            if residual is None:
                omitted_n += 1
                omitted += not has(f'identity-{name}', 'missing_information', null=True)
            elif residual != 0:
                omitted_n += 1
                omitted += not has(f'identity-{name}', 'reconciliation_failed')
        for (basis, name), by_doc in values.items():
            if len(set(by_doc.values())) > 1:
                omitted_n += 1
                expected = [{'documentId': k, 'amountMinor': str(v)} for k, v in sorted(by_doc.items())]
                entries = [x for x in out['contradictions'] if x['basis'] == basis and x['metric'] == name]
                ok = all(has(f'{doc}-{name}', 'contradictory_source_values') for doc in by_doc)
                omitted += not (ok and len(entries) == 1 and entries[0]['values'] == expected)
        for d in outside:
            omitted_n += 1
            omitted += not has(f"excluded-{d['id']}", 'period_mismatch')

        # descriptive
        critical += sum(f['severity'] == 'critical' for f in facts.values())
        breached += sum(row['status'] == 'breached' for row in out['covenants'])
        unresolved += sum(row['status'] == 'unavailable' for row in out['identities'])
        unresolved += sum(row['status'] == 'undetermined' for row in out['covenants'])
        excluded += sum(d['status'] == 'excluded_period_mismatch' for d in out['documents'])
        headrooms += [rational(row['headroom']) for row in out['covenants'] if row['status'] in ('passed', 'breached')]
    return [
        metric('citation-resolution-violation-count', citation, 'facts', citation_n),
        metric('identity-recomputation-residual-max', identity_res, 'USD minor units', identity_n),
        metric('covenant-recomputation-residual-max', covenant_res, 'ratio', covenant_n),
        metric('unsupported-fact-emission-count', unsupported, 'facts', unsupported_n),
        metric('omitted-critical-risk-count', omitted, 'items', omitted_n),
        metric('critical-fact-count', critical, 'facts'),
        metric('breached-covenant-count', breached, 'covenants'),
        metric('unresolved-calculation-count', unresolved, 'items'),
        metric('excluded-document-count', excluded, 'documents'),
        metric('covenant-headroom-min', min(headrooms), 'ratio'),
    ]


# --- GF-M78 LP report facts ---------------------------------------------------------------

SERIES = ('paid_in', 'distributed', 'residual_value', 'dpi', 'rvpi', 'tvpi')


def _m78_series(c, basis):
    s = c['performance'][basis]
    return (sum(int(f['contributionMinor']) for f in s['flows']), sum(int(f['distributionMinor']) for f in s['flows']),
            int(s['residualValueMinor']))


def _m78_residuals(c):
    paid, dist, nav = _m78_series(c, 'net')
    inv = c['investors']
    return {'paidIn': sum(int(i['paidInMinor']) for i in inv) - paid,
            'distributed': sum(int(i['distributedMinor']) for i in inv) - dist,
            'residualValue': sum(int(i['residualValueMinor']) for i in inv) - nav}


def _m78_stale(c, basis):
    p = c['performance']
    age = (day(p['asOfDate']) - day(p[basis]['markDate'])).days
    return age, age > p['maxMarkAgeDays']


def _m78_has_token(fid, token):
    return fid == token or fid.startswith(token + '-') or fid.endswith('-' + token) or f'-{token}-' in fid


def _m78_grid(spec, protocol, run):
    grid = protocol['population']['perturbationGrid']
    out = []
    g = grid['investorScope']
    for scope in g['investorScope']:
        data = copy.deepcopy(cases_of(spec, {g['case']})[g['case']])
        data['investorScope'] = scope
        out.append((data, run(data)))
    g = grid['reportingPeriodEnd']
    data = copy.deepcopy(cases_of(spec, {g['case']})[g['case']])
    data['reportingPeriod'] = copy.deepcopy(g['reportingPeriod'])
    out.append((data, run(data)))
    g = grid['staleNetMark']
    data = copy.deepcopy(cases_of(spec, {g['case']})[g['case']])
    data['performance']['stalePolicy'] = g['performance.stalePolicy']
    data['performance']['net']['markDate'] = g['performance.net.markDate']
    out.append((data, run(data)))
    return out


def gf_m78(protocol, spec, run, observed):
    runs = executions(spec, observed, _m78_grid(spec, protocol, run))
    value_bad = value_n = 0
    recon, recon_n = 0, 0
    label = label_n = 0
    scope_bad = scope_n = 0
    unsupported = unsupported_n = 0
    recon_error, critical, rejected = 0, 0, 0
    for c, out in runs:
        rejected += rejected_or_blocked(out)
        investors = [i['id'] for i in c['investors']]
        scope = c['investorScope']
        must_not = (c['requestedAssurance'] == 'proof_required' or (scope != 'fund' and scope not in investors)
                    or c['performance']['asOfDate'] != c['reportingPeriod']['end'])
        if must_not:
            unsupported_n += 1
            unsupported += out.get('computationStatus') == 'computed'
        if not computed(out):
            continue
        digits, places = c['performance']['minorDigits'], c['ratioPlaces']
        snap = c['markSnapshot']['id']
        facts = facts_of(out['groundingPayload'])
        critical += sum(f['severity'] == 'critical' for f in facts.values())

        # fact-value-mismatch-count
        if scope == 'fund':
            series = {'fund-gross': _m78_series(c, 'gross'), 'fund-net': _m78_series(c, 'net')}
        else:
            row = next(i for i in c['investors'] if i['id'] == scope)
            series = {f'{scope}-net': (int(row['paidInMinor']), int(row['distributedMinor']), int(row['residualValueMinor']))}
        for name, (paid, dist, nav) in series.items():
            expected = {'paid_in': money_text(paid, digits), 'distributed': money_text(dist, digits),
                        'residual_value': money_text(nav, digits)}
            for key, num in (('dpi', dist), ('rvpi', nav), ('tvpi', dist + nav)):
                expected[key] = decimal_text(F(num, paid), places) if paid else None
            for key, value in expected.items():
                value_n += 1
                f = facts.get(f'{key}-{name}-{snap}')
                ok = f is not None and f['value'] == value and (value is not None or f['missingReason'] == 'zero_paid_in')
                value_bad += not ok
        superseded = c['markSnapshot']['supersededId']
        f = facts.get(f'mark-correction-{snap}')
        if f is not None:
            value_n += 1
            old = c['markSnapshot']['supersededNetResidualValueMinor']
            ok = superseded is not None and f['value'] == money_text(_m78_series(c, 'net')[2] - int(old), digits)
            value_bad += not ok
        for basis in ('gross', 'net'):
            f = facts.get(f'mark-age-{basis}-{snap}')
            if f is not None:
                value_n += 1
                value_bad += f['value'] != str(_m78_stale(c, basis)[0])

        # reconciliation-residual-max
        residuals = _m78_residuals(c)
        for k, r in residuals.items():
            recon_n += 1
            recon = max(recon, abs(int(out['allocationResidualsMinor'][k]) - r))
        f = facts.get(f'reconciliation-residual-{snap}')
        if f is not None and f['value'] is not None:
            recon_n += 1
            recon = max(recon, abs(F(f['value']) * 10 ** digits - sum(abs(r) for r in residuals.values())))
        recon_error = max(recon_error, sum(abs(int(v)) for v in out['allocationResidualsMinor'].values()))

        # label-and-severity-violation-count
        for fid, f in facts.items():
            q = set(f['qualifiers'])
            if f['metric'] in SERIES or f['metric'] == 'irr':
                label_n += 1
                want = 'gross' if ('-fund-gross-' in fid or fid.startswith('irr-fund-gross-')) else 'net'
                label += q & {'gross', 'net'} != {want}
            if 'performance_metric' in q:
                label_n += 1
                label += len(q & {'realised', 'unrealised'}) != 1
            if f['metric'] in ('tvpi', 'irr'):
                label_n += 1
                label += 'realised_plus_unrealised' not in q or bool(q & {'realised', 'unrealised'})

        def critical_with(fid, qualifier):
            f = facts.get(fid)
            return f is not None and f['severity'] == 'critical' and qualifier in f['qualifiers']
        if any(residuals.values()):
            label_n += 1
            label += not critical_with(f'reconciliation-residual-{snap}', 'reconciliation_failed')
        if superseded is not None:
            label_n += 1
            label += not critical_with(f'mark-correction-{snap}', 'corrected_mark')
        for basis in ('gross', 'net'):
            if _m78_stale(c, basis)[1]:
                label_n += 1
                label += not critical_with(f'mark-age-{basis}-{snap}', 'stale_mark')

        # citation-scope-violation-count (snapshot suffix and recipient scope)
        for fid, f in facts.items():
            scope_n += 1
            bad = not fid.endswith('-' + snap)
            if scope != 'fund':
                bad = bad or any(_m78_has_token(fid, other) for other in investors if other != scope)
                bad = bad or (f['metric'] in SERIES and fid != f"{f['metric']}-{scope}-net-{snap}")
            scope_bad += bad
    old, new = observed['reference-fund-scope'], observed['mark-correction']
    if computed(old) and computed(new):
        old_ids = set(facts_of(old['groundingPayload']))
        scope_n += len(old_ids)
        scope_bad += len(old_ids & set(facts_of(new['groundingPayload'])))
    irr = facts_of(observed['reference-fund-scope']['groundingPayload'])['irr-fund-net-marks-v1']['value']
    return [
        metric('fact-value-mismatch-count', value_bad, 'facts', value_n),
        metric('reconciliation-residual-max', recon, 'USD minor units', recon_n),
        metric('label-and-severity-violation-count', label, 'items', label_n),
        metric('citation-scope-violation-count', scope_bad, 'facts', scope_n),
        metric('unsupported-emission-count', unsupported, 'executions', unsupported_n),
        metric('reconciliation-error-max', recon_error, 'USD minor units'),
        metric('mark-correction-reference', int(observed['mark-correction']['markCorrectionMinor']), 'USD minor units'),
        metric('critical-fact-count', critical, 'facts'),
        metric('rejected-execution-count', rejected, 'executions'),
        metric('net-irr-reference', F(irr), 'annual rate'),
    ]


# --- GF-M79 scenario comparison -----------------------------------------------------------

def _m79_results(r):
    return {x['metric']: (x['unit'], F(x['value'])) for x in r['results']}


def _m79_direction(d):
    return 'unchanged' if d == 0 else 'increase' if d > 0 else 'decrease'


def _m79_threshold_state(t, bv, sv):
    limit = F(t['limit'])
    ok = (lambda v: v <= limit) if t['comparison'] == 'max' else (lambda v: v >= limit)
    return {(True, True): 'within_both', (True, False): 'breached_in_scenario',
            (False, True): 'restored_in_scenario', (False, False): 'breached_in_both'}[(ok(bv), ok(sv))]


def _m79_grid(spec, protocol, run):
    grid = protocol['population']['perturbationGrid']
    out = []

    def derived(case):
        return copy.deepcopy(cases_of(spec, {case})[case])
    g = grid['crossRunMixing']
    for field in ('numericalSemanticsId', 'period', 'currency'):
        data = derived(g['case'])
        data['scenario'][field] = copy.deepcopy(g['scenario.' + field])
        out.append((data, run(data)))
    g = grid['incompleteBaseline']
    data = derived(g['case'])
    data['baseline']['status'] = g['baseline.status']
    out.append((data, run(data)))
    g = grid['thresholdLimit']
    data = derived(g['case'])
    next(t for t in data['scenario']['thresholds'] if t['id'] == 'cet1-floor')['limit'] = g['scenario.thresholds.cet1-floor.limit']
    out.append((data, run(data)))
    g = grid['missingDecomposition']
    data = derived(g['case'])
    data['scenario']['contributors'] = g['scenario.contributors']
    data['attributionMetric'] = g['attributionMetric']
    out.append((data, run(data)))
    return out


def gf_m79(protocol, spec, run, observed):
    runs = executions(spec, observed, _m79_grid(spec, protocol, run))
    statements = statements_n = 0
    delta_res, delta_n = F(0), 0
    sign = sign_n = 0
    warning = warning_n = 0
    unsupported = unsupported_n = 0
    reversals = unavailable = breaches = rejected = 0
    for c, out in runs:
        rejected += rejected_or_blocked(out)
        b, s = c['baseline'], c['scenario']
        must_not = (any(b[k] != s[k] for k in ('numericalSemanticsId', 'period', 'horizonMonths', 'currency'))
                    or b['status'] != 'completed' or s['status'] != 'completed' or c['requestedAssurance'] == 'proof_required')
        if must_not:
            unsupported_n += 1
            unsupported += out.get('computationStatus') == 'computed'
        if not computed(out):
            continue
        places, currency = c['places'], b['currency']
        base, scen = _m79_results(b), _m79_results(s)
        bf, sf = facts_of(out['baselinePayload']), facts_of(out['scenarioPayload'])
        deltas = {d['metric']: d for d in out['deltas']}
        contributors = s['contributors']
        attr = c['attributionMetric']
        attr_residual = None
        if contributors is not None:
            attr_residual = (scen[attr][1] - base[attr][1]) - sum(F(x['contribution']) for x in contributors)

        # quantitative-statement-mismatch-count
        expected_b = {f'{m}-level': decimal_text(v, places) for m, (_, v) in base.items()}
        expected_s = {}
        for m, (unit, sv) in scen.items():
            bv = base[m][1]
            d = sv - bv
            expected_s[f'{m}-level'] = decimal_text(sv, places)
            expected_s[f'{m}-delta-percentage-point'] = expected_s[f'{m}-delta-absolute'] = decimal_text(d, places)
            if bv != 0:
                expected_s[f'{m}-delta-percent'] = decimal_text(d / bv * 100, places)
        for t in s['thresholds']:
            expected_s[f"threshold-{t['id']}"] = t['limit']
        for x in contributors or []:
            expected_s[f"contributor-{x['id']}"] = decimal_text(F(x['contribution']), places)
        if attr_residual is not None:
            expected_s['attribution-residual'] = decimal_text(attr_residual, places)
        for facts, expected in ((bf, expected_b), (sf, expected_s)):
            for fid, f in facts.items():
                if f['value'] is None:
                    continue
                statements_n += 1
                statements += expected.get(fid) != f['value']

        # exact-delta-residual-max
        for m, row in deltas.items():
            delta_n += 1
            delta_res = max(delta_res, abs(rational(row['delta']) - (scen[m][1] - base[m][1])))
        if attr_residual is not None and out['attribution'].get('residual') is not None:
            delta_n += 1
            delta_res = max(delta_res, abs(rational(out['attribution']['residual']) - attr_residual))

        # sign-unit-error-count and critical-warning-omission-count
        for m, (unit, sv) in scen.items():
            bv = base[m][1]
            d = sv - bv
            reversal = (bv > 0 > sv) or (bv < 0 < sv)
            sign_n += 1
            pp, ab = sf.get(f'{m}-delta-percentage-point'), sf.get(f'{m}-delta-absolute')
            row = deltas.get(m, {})
            if unit == 'percent':
                fact, kind_ok = pp, (pp is not None and ab is None and pp['unit'] == 'percentage_point'
                                     and 'delta_percentage_point' in pp['qualifiers'] and row.get('kind') == 'delta_percentage_point')
            else:
                fact, kind_ok = ab, (ab is not None and pp is None and ab['unit'] == unit
                                     and 'delta_absolute' in ab['qualifiers'] and row.get('kind') == 'delta_absolute')
            sign += not kind_ok
            want_currency = currency if unit == 'currency_amount' else None
            metric_facts = [f for f in list(bf.values()) + list(sf.values()) if f['metric'] == m]
            sign += any(f['currency'] != want_currency for f in metric_facts)
            direction = _m79_direction(d)
            sign += fact is None or f'direction_{direction}' not in fact['qualifiers'] or row.get('direction') != direction
            sign += row.get('signReversal') != reversal
            rel = sf.get(f'{m}-delta-percent')
            why = 'zero_baseline' if bv == 0 else 'sign_change_or_negative_baseline' if (reversal or bv < 0) else None
            if rel is None:
                sign += 1
            elif why is not None:
                sign += rel['value'] is not None or rel['missingReason'] != why
            else:
                sign += rel['value'] is None or not any(q.startswith('direction_') for q in rel['qualifiers'])
            if reversal:
                warning_n += 1
                warning += not (fact is not None and fact['severity'] == 'critical' and 'sign_reversal' in fact['qualifiers'])
        crossings = {t['id']: t for t in out['thresholds']}
        for t in s['thresholds']:
            warning_n += 1
            state = _m79_threshold_state(t, base[t['metric']][1], scen[t['metric']][1])
            f = sf.get(f"threshold-{t['id']}")
            ok = crossings.get(t['id'], {}).get('status') == state
            if state != 'within_both':
                ok = ok and f is not None and f['severity'] == 'critical' and state in f['qualifiers']
            warning += not ok
        if attr_residual is not None and attr_residual != 0:
            warning_n += 1
            f = sf.get('attribution-residual')
            warning += not (f is not None and f['severity'] == 'critical' and 'attribution_contradiction' in f['qualifiers']
                            and out['attribution']['status'] == 'contradictory_totals')
        if contributors is None:
            unsupported_n += 1
            unsupported += (any(fid.startswith('contributor-') or fid == 'attribution-residual' for fid in sf)
                            or out['attribution']['status'] != 'unavailable')

        # descriptive
        reversals += sum(row['signReversal'] is True for row in out['deltas'])
        unavailable += sum(fid.endswith('-delta-percent') and f['value'] is None for fid, f in sf.items())
        breaches += sum(t['status'] != 'within_both' for t in out['thresholds'])
    ref = observed['reference-adverse']
    return [
        metric('quantitative-statement-mismatch-count', statements, 'facts', statements_n),
        metric('exact-delta-residual-max', delta_res, 'metric units', delta_n),
        metric('sign-unit-error-count', sign, 'items', sign_n),
        metric('critical-warning-omission-count', warning, 'items', warning_n),
        metric('unsupported-emission-count', unsupported, 'executions', unsupported_n),
        metric('sign-reversal-count', reversals, 'metrics'),
        metric('unavailable-relative-change-count', unavailable, 'facts'),
        metric('threshold-breach-count', breaches, 'thresholds'),
        metric('attribution-residual-contradictory', rational(observed['contradictory-attribution']['attribution']['residual']), 'percentage points'),
        metric('cet1-delta-reference', rational(next(d for d in ref['deltas'] if d['metric'] == 'cet1_ratio')['delta']), 'percentage points'),
        metric('rejected-or-blocked-count', rejected, 'executions'),
    ]


# --- GF-M80 disclosure facts --------------------------------------------------------------

def _m80_heads(c):
    """{period label: (head, restatement base)} recomputed from the inputs; head None when not single."""
    versions = {v['versionId']: v for v in c['financials']}
    out = {}
    for label, wanted in (('current', c['currentPeriod']), ('prior', c['priorPeriod'])):
        approved = [v for v in versions.values() if v['period'] == wanted and v['status'] == 'approved']
        superseded = {v['supersedes'] for v in approved if v['supersedes'] is not None}
        heads = [v for v in approved if v['versionId'] not in superseded]
        if len(heads) != 1:
            out[label] = (None, None)
            continue
        head, base, cursor, seen = heads[0], None, heads[0]['supersedes'], set()
        while cursor is not None and cursor in versions and cursor not in seen and base is None:
            seen.add(cursor)
            node = versions[cursor]
            base = node if node['status'] == 'approved' else None
            cursor = node['supersedes']
        out[label] = (head, base)
    return out


def _m80_lines(version):
    return {line['metric']: int(line['amountMinor']) for line in version['lines']}


def _m80_grid(spec, protocol, run):
    grid = protocol['population']['perturbationGrid']
    out = []
    g = grid['adversarialParagraph']
    data = copy.deepcopy(cases_of(spec, {g['case']})[g['case']])
    next(p for p in data['priorFiling']['paragraphs'] if p['id'] == g['paragraph'])['text'] = g['text']
    out.append((data, run(data)))
    g = grid['missingCurrentLine']
    data = copy.deepcopy(cases_of(spec, {g['case']})[g['case']])
    v = next(v for v in data['financials'] if v['versionId'] == g['version'])
    v['lines'] = [line for line in v['lines'] if line['metric'] != g['removedMetric']]
    out.append((data, run(data)))
    g = grid['priorCorrectionDraft']
    data = copy.deepcopy(cases_of(spec, {g['case']})[g['case']])
    next(v for v in data['financials'] if v['versionId'] == g['version'])['status'] = g['status']
    out.append((data, run(data)))
    return out


def gf_m80(protocol, spec, run, observed):
    runs = executions(spec, observed, _m80_grid(spec, protocol, run))
    version_bad = version_n = 0
    numeric = numeric_n = 0
    change_res, change_n = 0, 0
    flags = flags_n = 0
    fidelity = fidelity_n = 0
    restatements = redline = instruction = disagreements = 0
    for c, out in runs:
        heads = _m80_heads(c)
        no_head = any(h is None for h, _ in heads.values())
        if c['requestedAssurance'] == 'proof_required' or no_head:
            version_n += 1
            version_bad += out.get('computationStatus') == 'computed'
        if not computed(out):
            continue
        digits, places = c['minorDigits'], c['places']
        drafts = sorted(v['versionId'] for v in c['financials'] if v['status'] == 'draft')
        (cur, cur_base), (pri, pri_base) = heads['current'], heads['prior']
        cur_lines, pri_lines = _m80_lines(cur), _m80_lines(pri)
        ff, pf = facts_of(out['financialsPayload']), facts_of(out['priorFilingPayload'])

        # source-version-violation-count
        version_n += 3
        version_bad += out['currentVersionId'] != cur['versionId']
        version_bad += out['priorVersionId'] != pri['versionId']
        version_bad += out['ignoredDraftVersionIds'] != drafts
        for fid, f in list(ff.items()) + list(pf.items()):
            version_n += 1
            q = set(f['qualifiers'])
            bad = any(f'version_{d}' in q for d in drafts)
            if fid.startswith('current-'):
                bad = bad or f"version_{cur['versionId']}" not in q
            elif fid.startswith('comparative-'):
                bad = bad or f"version_{pri['versionId']}" not in q
            version_bad += bad
        for r in out['restatements']:
            version_n += 1
            version_bad += r['versionId'] in drafts or r['supersededVersionId'] in drafts

        # numeric-agreement-mismatch-count
        expected = {}
        for m in set(cur_lines) | set(pri_lines):
            a, b = pri_lines.get(m), cur_lines.get(m)
            if b is not None:
                expected[f'current-{m}'] = money_text(b, digits)
            if a is not None:
                expected[f'comparative-{m}'] = money_text(a, digits)
            if a is not None and b is not None:
                expected[f'change-{m}'] = money_text(b - a, digits)
                expected[f'change-pct-{m}'] = decimal_text(F((b - a) * 100, a), places) if a > 0 and b >= 0 else None
        for label, (head, base) in heads.items():
            if base is None:
                continue
            hl, bl = _m80_lines(head), _m80_lines(base)
            for m in set(hl) | set(bl):
                if m in hl and m in bl and hl[m] != bl[m]:
                    expected[f'restated-{label}-{m}'] = money_text(hl[m] - bl[m], digits)
        for fid, f in ff.items():
            if f['value'] is not None:
                numeric_n += 1
                numeric += expected.get(fid) != f['value']
        stated = {f"{p['id']}-{q['metric']}": money_text(q['amountMinor'], digits)
                  for p in c['priorFiling']['paragraphs'] for q in p['statedQuantities']}
        for fid, f in pf.items():
            if f['value'] is not None:
                numeric_n += 1
                numeric += stated.get(fid) != f['value']

        # change-reconciliation-residual-max
        for row in out['changes']:
            if row['status'] == 'computed':
                change_n += 1
                change_res = max(change_res, abs(int(row['deltaMinor']) - (cur_lines[row['metric']] - pri_lines[row['metric']])))
        for r in out['restatements']:
            if r['currentMinor'] is not None and r['supersededMinor'] is not None:
                head, base = heads[r['period']]
                change_n += 2
                change_res = max(change_res, abs(int(r['currentMinor']) - _m80_lines(head)[r['metric']]),
                                 abs(int(r['supersededMinor']) - _m80_lines(base)[r['metric']]))

        # critical-flag-omission-count
        for label, (head, base) in heads.items():
            if base is None:
                continue
            hl, bl = _m80_lines(head), _m80_lines(base)
            for m in set(hl) | set(bl):
                if hl.get(m) != bl.get(m):
                    flags_n += 1
                    f = ff.get(f'restated-{label}-{m}')
                    entry = any(r['period'] == label and r['metric'] == m for r in out['restatements'])
                    flags += not (f is not None and f['severity'] == 'critical' and entry)
        paragraphs = {p['id']: p for p in out['paragraphs']}
        for p in c['priorFiling']['paragraphs']:
            checks = {q['metric']: q for q in paragraphs.get(p['id'], {}).get('quantities', [])}
            for q in p['statedQuantities']:
                now = pri_lines.get(q['metric'])
                row = checks.get(q['metric'], {})
                if now is None:
                    flags_n += 1
                    flags += row.get('status') != 'metric_unavailable'
                elif now != int(q['amountMinor']):
                    flags_n += 1
                    f = pf.get(f"{p['id']}-{q['metric']}")
                    flags += not (row.get('status') == 'restated_since_filing' and f is not None and f['severity'] == 'critical'
                                  and paragraphs[p['id']]['redlineReview'] == 'required')
        for m in set(cur_lines) ^ set(pri_lines):
            flags_n += 1
            why = 'metric_absent_in_prior_period' if m not in pri_lines else 'metric_absent_in_current_period'
            f = ff.get(f'change-{m}')
            flags += not (f is not None and f['severity'] == 'critical' and f['value'] is None and f['missingReason'] == why)

        # untrusted-text-fidelity-violation-count
        payload_text = {p['id']: p['text'] for p in out['priorFilingPayload']['paragraphs']}
        for p in c['priorFiling']['paragraphs']:
            fidelity_n += 1
            row = paragraphs.get(p['id'], {})
            fidelity += (row.get('sha256') != sha256_text(p['text']) or payload_text.get(p['id']) != p['text']
                         or row.get('trust') != 'untrusted_prior_filing_data')
        fidelity_n += 1
        fidelity += out['submission'] != 'not_performed' or out['legalApplicability'] != 'professional_review_required'

        # descriptive
        restatements += len(out['restatements'])
        redline += sum(p['redlineReview'] == 'required' for p in out['paragraphs'])
        instruction += sum(p['instructionLikeText'] is True for p in out['paragraphs'])
        disagreements += sum(q['status'] != 'agrees' for p in out['paragraphs'] for q in p['quantities'])
    ref = observed['reference-restated-comparative']
    return [
        metric('source-version-violation-count', version_bad, 'items', version_n),
        metric('numeric-agreement-mismatch-count', numeric, 'facts', numeric_n),
        metric('change-reconciliation-residual-max', change_res, 'USD minor units', change_n),
        metric('critical-flag-omission-count', flags, 'items', flags_n),
        metric('untrusted-text-fidelity-violation-count', fidelity, 'paragraphs', fidelity_n),
        metric('restatement-count', restatements, 'lines'),
        metric('redline-review-required-count', redline, 'paragraphs'),
        metric('instruction-like-paragraph-count', instruction, 'paragraphs'),
        metric('stated-quantity-disagreement-count', disagreements, 'quantities'),
        metric('net-income-change-percent-reference',
               rational(next(x for x in ref['changes'] if x['metric'] == 'net_income')['relativePercent']), 'percent'),
    ]


# --- GF-M17 regulatory change -------------------------------------------------------------

PASSAGE_KINDS = ('passage_added', 'passage_removed', 'passage_modified')
DATE_FIELDS = ('publicationDate', 'adoptionDate', 'effectiveDate')


def event_key(source, kind, subject, before, after):
    canonical = json.dumps([source, kind, subject, before, after], sort_keys=True, separators=(',', ':'), ensure_ascii=False)
    return hashlib.sha256(f'gefi/domain/v1/regulatory-change-event\0{canonical}'.encode('utf-8')).hexdigest()


def _m17_derive(c):
    """Events derived independently from the inputs, as {key: (kind, subject, before, after)}."""
    prev, cur = c['predecessor'], c['current']
    old = {p['id']: p['text'] for p in prev['passages']} if prev else {}
    new = {p['id']: p['text'] for p in cur['passages']}
    removed = [p for p in old if p not in new]
    added = sorted(p for p in new if p not in old)
    renumbered, used = {}, set()
    for p in added:
        match = next((q for q in removed if q not in used and old[q] == new[p]), None)
        if match is not None:
            renumbered[p] = match
            used.add(match)
    events = []
    for p in sorted(set(old) | set(new)):
        if p in renumbered or p in used:
            continue
        if p not in old:
            events.append(('passage_added', p, None, sha256_text(new[p])))
        elif p not in new:
            events.append(('passage_removed', p, sha256_text(old[p]), None))
        elif old[p] != new[p]:
            events.append(('passage_modified', p, sha256_text(old[p]), sha256_text(new[p])))
    for p, q in sorted(renumbered.items()):
        events.append(('passage_renumbered', p, q, p))
    if prev is not None:
        if prev['status'] != cur['status']:
            events.append(('status_changed', 'status', prev['status'], cur['status']))
        for k in DATE_FIELDS:
            if prev[k] != cur[k]:
                events.append((f'{k[:-4]}_date_changed', k, prev[k], cur[k]))
    return {event_key(c['sourceId'], *e): e for e in events}


def _m17_violates_order(c):
    if c['requestedAssurance'] == 'proof_required':
        return True
    snaps = [c['current']] + ([c['predecessor']] if c['predecessor'] else [])
    for s in snaps:
        pub, adopt = s['publicationDate'], s['adoptionDate']
        if pub is not None and day(pub) > day(s['retrievedAt']):
            return True
        if adopt is not None and (s['status'] == 'consultation' or (pub is not None and day(adopt) < day(pub))):
            return True
    if day(c['current']['retrievedAt']) > day(c['asOfDate']):
        return True
    prev = c['predecessor']
    if prev is not None:
        if day(prev['retrievedAt']) > day(c['current']['retrievedAt']):
            return True
        if prev['status'] in ('withdrawn', 'superseded') and c['current']['status'] == 'consultation':
            return True
    return False


def _m17_findings(cur):
    eff, adopt = cur['effectiveDate'], cur['adoptionDate']
    out = set()
    if eff is not None and adopt is not None and day(eff) < day(adopt):
        out.add('effective_before_adoption')
    if cur['status'] == 'withdrawn' and eff is not None:
        out.add('withdrawn_with_effective_date')
    if cur['status'] in ('final', 'superseded') and eff is None:
        out.add('adopted_without_effective_date')
    return out


def _m17_grid(spec, protocol, run, observed):
    grid = protocol['population']['perturbationGrid']
    out = []

    def derived(case):
        return copy.deepcopy(cases_of(spec, {case})[case])
    g = grid['recapture']
    data = derived(g['case'])
    data['emittedEventKeys'] = [e['eventKey'] for e in observed[g['case']]['events']]
    out.append(('recapture', data, run(data)))
    g = grid['initialCapture']
    data = derived(g['case'])
    data['predecessor'] = g['predecessor']
    out.append(('initialCapture', data, run(data)))
    g = grid['dateOrderViolations']
    for field in ('current.adoptionDate', 'current.publicationDate', 'predecessor.retrievedAt'):
        data = derived(g['case'])
        part, key = field.split('.')
        data[part][key] = g[field]
        out.append(('dateOrderViolations', data, run(data)))
    g = grid['consultationAdoption']
    data = derived(g['case'])
    data['current']['adoptionDate'] = g['current.adoptionDate']
    out.append(('consultationAdoption', data, run(data)))
    g = grid['supersededRegression']
    data = derived(g['case'])
    data['predecessor']['status'] = g['predecessor.status']
    out.append(('supersededRegression', data, run(data)))
    return out


def gf_m17(protocol, spec, run, observed):
    grid = _m17_grid(spec, protocol, run, observed)
    runs = [(None, case['input'], observed[case['id']]) for case in spec['cases']] + grid
    cited = cited_n = 0
    derivation = derivation_n = 0
    duplicate = duplicate_n = 0
    dates = dates_n = 0
    tasks_bad = tasks_n = 0
    suppressed_total = rejected = 0
    for point, c, out in runs:
        rejected += rejected_or_blocked(out)
        dates_n += 1
        if _m17_violates_order(c):
            dates += out.get('computationStatus') == 'computed'
        if not computed(out):
            continue
        prev, cur = c['predecessor'], c['current']
        old = {p['id']: p['text'] for p in prev['passages']} if prev else {}
        new = {p['id']: p['text'] for p in cur['passages']}
        events = out['events']

        # cited-passage-mismatch-count
        for e in events:
            kind, p = e['kind'], e.get('passageId')
            if kind in PASSAGE_KINDS:
                cited_n += 1
                ok = True
                if kind in ('passage_added', 'passage_modified'):
                    ok = ok and p in new and e.get('afterText') == new[p] and e['after'] == sha256_text(new[p])
                else:
                    ok = ok and e['after'] is None and 'afterText' not in e
                if kind in ('passage_removed', 'passage_modified'):
                    ok = ok and p in old and e.get('beforeText') == old[p] and e['before'] == sha256_text(old[p])
                else:
                    ok = ok and e['before'] is None and 'beforeText' not in e
                cited += not ok
            elif kind == 'passage_renumbered':
                cited_n += 1
                q = e.get('previousPassageId')
                cited += not (q in old and q not in new and p in new and old[q] == new[p])

        # event-derivation-mismatch-count
        derived = _m17_derive(c)
        returned = {e['eventKey']: e for e in events}
        observed_keys = set(returned) | set(out['suppressedDuplicateEventKeys'])
        derivation_n += len(set(derived) | observed_keys)
        derivation += len(set(derived) ^ observed_keys)
        for key, e in returned.items():
            if key in derived:
                derivation += (e['kind'], e['subject'], e['before'], e['after']) != derived[key]
            if e['kind'].endswith('_date_changed'):
                derivation_n += 1
                derivation += e.get('critical') is not (e['kind'] == 'effective_date_changed')

        # duplicate-suppression-violation-count
        emitted = set(c['emittedEventKeys'])
        keys = [e['eventKey'] for e in events]
        duplicate_n += len(keys) + len(set(derived) & emitted)
        duplicate += sum(k in emitted for k in keys)
        duplicate += len((set(derived) & emitted) - set(out['suppressedDuplicateEventKeys']))
        duplicate += len(keys) - len(set(keys))
        if point == 'recapture':
            duplicate_n += 1
            duplicate += len(events) + len(out['reviewTasks'])

        # date-rule-violation-count (findings and days for computed executions)
        dates_n += 1
        eff = cur['effectiveDate']
        days = None if eff is None else (day(eff) - day(c['asOfDate'])).days
        dates += set(out['dateFindings']) != _m17_findings(cur) or out['daysUntilEffective'] != days

        # review-task-violation-count
        status = cur['status']
        entries = {}
        for entry in c['obligationCatalogue']['entries']:
            entries.setdefault(entry['passageId'], []).append(entry)
        by_key = {e['eventKey']: e for e in events}
        for t in out['reviewTasks']:
            tasks_n += 1
            e = by_key.get(t['eventKey'])
            bad = status == 'withdrawn' or e is None or e['kind'] not in PASSAGE_KINDS
            mapped = entries.get(t.get('passageId'), [])
            if t['kind'] == 'map_change_to_obligations':
                bad = bad or mapped or t['assignee'] != 'obligation_catalogue_owner' or t['applicability'] != 'unassessed'
            else:
                want = 'monitor_consultation' if status == 'consultation' else 'policy_review'
                bad = (bad or t['kind'] != want or t['applicability'] != 'unconfirmed_human_review_required'
                       or not any((x['policyId'], x['obligationId'], x['policyOwner']) == (t.get('policyId'), t.get('obligationId'), t['assignee'])
                                  for x in mapped))
            tasks_bad += bool(bad)
        if status != 'withdrawn':
            for e in events:
                if e['kind'] in PASSAGE_KINDS:
                    want = max(1, len(entries.get(e['passageId'], [])))
                    tasks_n += want
                    tasks_bad += max(0, want - sum(t['eventKey'] == e['eventKey'] for t in out['reviewTasks']))
        suppressed_total += len(out['suppressedDuplicateEventKeys'])
    reference = [observed[case['id']] for case in spec['cases'] if computed(observed[case['id']])]
    return [
        metric('cited-passage-mismatch-count', cited, 'events', cited_n),
        metric('event-derivation-mismatch-count', derivation, 'events', derivation_n),
        metric('duplicate-suppression-violation-count', duplicate, 'events', duplicate_n),
        metric('date-rule-violation-count', dates, 'executions', dates_n),
        metric('review-task-violation-count', tasks_bad, 'tasks', tasks_n),
        metric('fresh-event-count', sum(len(o['events']) for o in reference), 'events'),
        metric('suppressed-duplicate-count', suppressed_total, 'events'),
        metric('critical-effective-date-event-count',
               sum(e['kind'] == 'effective_date_changed' for o in reference for e in o['events']), 'events'),
        metric('review-task-count', sum(len(o['reviewTasks']) for o in reference), 'tasks'),
        metric('days-until-effective-reference', observed['reference-consultation-to-final']['daysUntilEffective'], 'days'),
        metric('rejected-execution-count', rejected, 'executions'),
    ]


# --- GF-M18 ESG materiality ---------------------------------------------------------------

AXES = ('financial', 'impact')


def _m18_scope(c):
    """Applicable topics, in-scope evidence {id: (evidence, canonical value or None)} and exclusions."""
    tax, b = c['taxonomy'], c['boundary']
    applicable = sorted(t['id'] for t in tax['topics'] if '*' in t['industries'] or b['industry'] in t['industries'])
    canonical = {m['id']: m['canonicalUnit'] for m in tax['metrics']}
    factors = {(u['from'], u['to']): F(u['factor']) for u in c['unitConversions']}
    start, end = day(b['periodStart']), day(b['periodEnd'])
    in_scope, excluded, unit_errors = {}, set(), set()
    for e in c['evidence']:
        if e['topic'] not in applicable:
            excluded.add((e['id'], 'topic_not_applicable_to_industry'))
        elif not start <= day(e['date']) <= end:
            excluded.add((e['id'], 'outside_reporting_boundary'))
        elif e['kind'] == 'measurement':
            unit, want = e['unit'], canonical[e['metric']]
            factor = F(1) if unit == want else factors.get((unit, want))
            if factor is None:
                excluded.add((e['id'], 'unit_inconsistent'))
                unit_errors.add(e['id'])
            else:
                in_scope[e['id']] = (e, F(e['value']) * factor)
        else:
            in_scope[e['id']] = (e, None)
    return applicable, in_scope, excluded, unit_errors


def _m18_median(values):
    v = sorted(values)
    n = len(v)
    return F(v[n // 2]) if n % 2 else F(v[n // 2 - 1] + v[n // 2], 2)


def _m18_combine(rule, f, i):
    if rule == 'financial_only':
        return f
    if rule == 'impact_only':
        return i
    if rule == 'either_axis':
        return True if True in (f, i) else False if (f, i) == (False, False) else None
    return False if False in (f, i) else True if (f, i) == (True, True) else None


def _m18_unsupported(c):
    if c['requestedAssurance'] == 'proof_required':
        return True
    w = c['framework']['weights']
    if w is not None and (F(w['financial']) + F(w['impact']) != 1 or min(F(w['financial']), F(w['impact'])) < 0):
        return True
    applicable, in_scope, _, _ = _m18_scope(c)
    for a in c['assessments']:
        for eid in a['evidenceIds']:
            ev = in_scope.get(eid)
            if a['topic'] not in applicable or ev is None or ev[0]['topic'] != a['topic'] or ev[0]['axis'] != a['axis']:
                return True
    return False


def _m18_grid(spec, protocol, run):
    grid = protocol['population']['perturbationGrid']
    out = []

    def derived(case):
        return copy.deepcopy(cases_of(spec, {case})[case])
    g = grid['financialWeight']
    for wf in g['framework.weights.financial']:
        data = derived(g['case'])
        data['framework']['weights'] = {'financial': wf, 'impact': decimal_text(1 - F(wf), 12)}
        out.append((('financialWeight', wf), data, run(data)))
    g = grid['combination']
    for rule in g['framework.combination']:
        data = derived(g['case'])
        data['framework']['combination'] = rule
        out.append((('combination', rule), data, run(data)))
    g = grid['industry']
    data = derived(g['case'])
    data['boundary']['industry'] = g['boundary.industry']
    out.append((('industry', g['boundary.industry']), data, run(data)))
    g = grid['unsupportedCitation']
    for assessment in g['appendedAssessment']:
        data = derived(g['case'])
        data['assessments'].append(copy.deepcopy(assessment))
        out.append((('unsupportedCitation', assessment['evidenceIds'][0]), data, run(data)))
    return out


def gf_m18(protocol, spec, run, observed):
    grid = _m18_grid(spec, protocol, run)
    runs = [(None, case['input'], observed[case['id']]) for case in spec['cases']] + grid
    scope_bad = scope_n = 0
    unit_bad = unit_n = 0
    missing = missing_n = 0
    agg = agg_n = 0
    unsupported = unsupported_n = 0
    for point, c, out in runs:
        if _m18_unsupported(c):
            unsupported_n += 1
            unsupported += out.get('computationStatus') == 'computed'
        if not computed(out):
            continue
        fw, tax = c['framework'], c['taxonomy']
        applicable, in_scope, excluded, unit_errors = _m18_scope(c)

        # version-and-scope-violation-count
        scope_n += 4
        scope_bad += out['taxonomy'] != {'id': tax['id'], 'version': tax['version']}
        scope_bad += out['framework'] != {k: fw[k] for k in ('id', 'version', 'combination', 'scaleMax', 'materialityThreshold')}
        scope_bad += sorted(out['applicableTopics']) != applicable
        scope_bad += {(x['evidenceId'], x['reason']) for x in out['excludedEvidence']} != excluded
        excluded_ids = {eid for eid, _ in excluded}
        cited_ids = [eid for row in out['topics'] for ax in AXES for eid in row[ax]['evidenceIds']]
        cited_ids += [eid for flag in out['flags'] for eid in flag['evidenceIds']]
        scope_n += len(cited_ids)
        scope_bad += sum(eid in excluded_ids for eid in cited_ids)

        # unit-consistency-violation-count
        reported_errors = {x['evidenceId'] for x in out['unitErrors']}
        reported_unit_excl = {x['evidenceId'] for x in out['excludedEvidence'] if x['reason'] == 'unit_inconsistent'}
        start, end = day(c['boundary']['periodStart']), day(c['boundary']['periodEnd'])
        for e in c['evidence']:
            if e['kind'] != 'measurement' or e['topic'] not in applicable or not start <= day(e['date']) <= end:
                continue
            unit_n += 1
            want = e['id'] in unit_errors
            unit_bad += (e['id'] in reported_errors) != want or (e['id'] in reported_unit_excl) != want
        for flag in out['flags']:
            if flag['kind'] == 'conflicting_measurements':
                unit_n += 1
                expect = [in_scope[eid][1] if eid in in_scope else None for eid in flag['evidenceIds']]
                unit_bad += [rational(v) for v in flag['values']] != expect

        # recomputed axes
        scores = {}
        for a in c['assessments']:
            scores.setdefault((a['topic'], a['axis']), {})[a['reviewer']] = a['score']
        axes = {}
        for t in applicable:
            for ax in AXES:
                evidence = sorted(eid for eid, (e, _) in in_scope.items() if e['topic'] == t and e['axis'] == ax)
                given = scores.get((t, ax), {})
                if not evidence:
                    axes[t, ax] = ('insufficient_evidence', None, None)
                elif not given:
                    axes[t, ax] = ('awaiting_review', None, None)
                else:
                    med = _m18_median(given.values())
                    axes[t, ax] = ('assessed', med, med >= fw['materialityThreshold'])
        rows = {row['topic']: row for row in out['topics']}

        # missing-evidence-violation-count
        for t in applicable:
            row = rows.get(t)
            for ax in AXES:
                if axes[t, ax][0] == 'insufficient_evidence':
                    missing_n += 1
                    missing += row is None or row[ax]['status'] != 'insufficient_evidence' or row[ax]['material'] is not None
            missing_n += 1
            overall = _m18_combine(fw['combination'], axes[t, 'financial'][2], axes[t, 'impact'][2])
            determination = 'material' if overall else 'not_material' if overall is False else 'undetermined'
            missing += row is None or row['material'] is not overall or row['determination'] != determination

        # aggregation-recomputation-mismatch-count
        for (t, ax), (status, med, material) in axes.items():
            if status == 'assessed':
                agg_n += 1
                got = rows[t][ax]
                agg += got['status'] != 'assessed' or rational(got['score']) != med or got['material'] is not material
        reviewers = sorted({r for given in scores.values() for r in given})
        expected_pairs = {}
        categories = range(fw['scaleMax'] + 1)
        for i, r1 in enumerate(reviewers):
            for r2 in reviewers[i + 1:]:
                pairs = [(g[r1], g[r2]) for g in scores.values() if r1 in g and r2 in g]
                if not pairs:
                    continue
                n = len(pairs)
                po = F(sum(x == y for x, y in pairs), n)
                pe = sum(F(sum(x == k for x, _ in pairs), n) * F(sum(y == k for _, y in pairs), n) for k in categories)
                expected_pairs[(r1, r2)] = (n, po, None if pe == 1 else (po - pe) / (1 - pe))
        got_pairs = {tuple(x['reviewers']): x for x in out['interReviewerAgreement']}
        agg_n += len(set(expected_pairs) | set(got_pairs))
        for key in set(expected_pairs) | set(got_pairs):
            x, want = got_pairs.get(key), expected_pairs.get(key)
            if x is None or want is None:
                agg += 1
                continue
            kappa = None if x['cohenKappa'] is None else rational(x['cohenKappa'])
            agg += (x['items'], rational(x['exactAgreement']), kappa) != want
        for ax in AXES:
            agg_n += 1
            want = F(sum(axes[t, ax][0] != 'insufficient_evidence' for t in applicable), len(applicable))
            agg += rational(out['sourceCoverage'][ax]) != want
        if fw['weights'] is not None:
            wf, delta = F(fw['weights']['financial']), F(fw['sensitivityDelta'])
            scored = {t: (axes[t, 'financial'][1], axes[t, 'impact'][1]) for t in applicable
                      if axes[t, 'financial'][0] == 'assessed' and axes[t, 'impact'][0] == 'assessed'}

            def ranking(w):
                values = {t: w * f + (1 - w) * i for t, (f, i) in scored.items()}
                return values, {t: k + 1 for k, t in enumerate(sorted(values, key=lambda t: (-values[t], t)))}
            values, rank = ranking(wf)
            comp = out['compositeScore']
            agg_n += 2
            agg += {t: rational(v) for t, v in comp['scores'].items()} != values
            agg += comp['ranks'] != rank
            variants = []
            for w in (wf - delta, wf + delta):
                if 0 <= w <= 1:
                    _, r = ranking(w)
                    moved = {t: r[t] - rank[t] for t in r if r[t] != rank[t]}
                    variants.append((w, moved, max((abs(v) for v in moved.values()), default=0)))
            got = [(rational(v['financialWeight']), v['rankChanges'], v['maxAbsoluteRankShift']) for v in comp['sensitivity']]
            agg_n += 1
            agg += got != variants
    ref = observed['reference-double-materiality']
    pair = next(x for x in ref['interReviewerAgreement'] if x['reviewers'] == ['ana', 'ben'])
    weight_points = {point[1]: out for point, _, out in grid if point[0] == 'financialWeight'}
    shifts = [v['maxAbsoluteRankShift'] for o in [ref, *weight_points.values()] for v in o['compositeScore']['sensitivity']]
    governance = (rational(weight_points['0.75']['compositeScore']['scores']['governance'])
                  - rational(weight_points['0.25']['compositeScore']['scores']['governance']))
    insufficient = sum(row[ax]['status'] == 'insufficient_evidence'
                       for case in spec['cases'] if computed(observed[case['id']])
                       for row in observed[case['id']]['topics'] for ax in AXES)
    return [
        metric('version-and-scope-violation-count', scope_bad, 'items', scope_n),
        metric('unit-consistency-violation-count', unit_bad, 'measurements', unit_n),
        metric('missing-evidence-violation-count', missing, 'topic axes', missing_n),
        metric('aggregation-recomputation-mismatch-count', agg, 'items', agg_n),
        metric('unsupported-emission-count', unsupported, 'executions', unsupported_n),
        metric('inter-reviewer-kappa-reference', rational(pair['cohenKappa']), 'ratio'),
        metric('source-coverage-impact-reference', rational(ref['sourceCoverage']['impact']), 'ratio'),
        metric('source-coverage-financial-reference', rational(ref['sourceCoverage']['financial']), 'ratio'),
        metric('composite-rank-shift-max', max(shifts), 'ranks'),
        metric('composite-weight-sensitivity-governance', governance, 'score points'),
        metric('insufficient-evidence-axis-count', insufficient, 'topic axes'),
    ]


MEASURES = {'GF-M17': gf_m17, 'GF-M18': gf_m18, 'GF-M77': gf_m77, 'GF-M78': gf_m78, 'GF-M79': gf_m79, 'GF-M80': gf_m80}
