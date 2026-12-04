"""GF-M09 slice 2: declared vendor service-dependency graph and assurance-summary grounding check.

Deterministic graph arithmetic and a fail-closed grounding screen only. The dependency
graph is declared by the caller (vendor -> service -> business process, with fourth- and
nth-party sub-processors); nothing is discovered, inferred or verified. The grounding
checker never writes or rewrites text: it accepts or rejects caller-supplied summary
sentences against dated facts. Slice 1 (`vendor-risk-1.0.0`) is reused unchanged for
vendor records, rule sets, evidence parsing and point-in-time evidence freshness.
"""
from fractions import Fraction as F
import re
from .reference_common import fields, identity, ratio, metadata, blocked, integer, NumericalError
from .cash import day
from . import vendor_risk as vr

VERSION = 'vendor-dependencies-1.0.0'
MAX_NODES = 5000
MAX_REFS = 200
MAX_RECORDS = 20000
MAX_SENTENCES = 2000
MAX_TEXT = 1000
EVIDENCE_COMPONENTS = vr.EVIDENCE_COMPONENTS
POLARITIES = ('positive', 'negative')
POSITIVE_TERMS = ('certified', 'compliant', 'current', 'valid', 'up to date', 'in date', 'passed', 'satisfactory',
                  'assured', 'verified', 'holds', 'maintains', 'in place', 'fresh', 'clean', 'meets', 'attested',
                  'accredited', 'no issues', 'no findings', 'no exceptions')
NEGATION_TERMS = ('not', 'no', 'never', 'without', 'lacks', 'lack', 'lacking', 'absent', 'missing', 'expired', 'lapsed',
                  'stale', 'outdated', 'overdue', 'revoked', 'suspended', 'pending', 'unverified', 'none', 'cannot')
CLAUSE_SPLIT = r'[,;:.!?()]|\b(?:but|while|whereas|although|though|however)\b'
UNITS = {'shares': 'critical processes / all critical processes (exact ratio)', 'jaccard': 'exact ratio in [0,1]',
         'counts': 'integers', 'ageDays': 'calendar days to asOf', 'tier': '3 = direct vendor, 4 = fourth party, '
         'n = (n-3)-th sub-processor layer below the vendor (minimum over paths)'}
RULES = {'graph': 'caller-declared: services are provided by one vendor and use zero or more sub-processors; '
                  'sub-processors may use further sub-processors (cycles rejected); processes declare requirements, '
                  'each satisfied by ANY one of its listed services',
         'serviceParties': 'parties of a service = its vendor plus the transitive closure of its sub-processors',
         'serviceAvailability': 'a service is unavailable iff any of its parties is unavailable',
         'processAvailability': 'a process is disrupted iff some requirement has every listed service unavailable',
         'reach': 'a party reaches a process iff it is a party of any service listed in any of its requirements',
         'criticalReachShare': 'critical processes reached / all critical processes; null when there are none',
         'singlePointOfFailure': 'a party whose unavailability alone disrupts >= 1 critical process; per requirement '
                                 'these are exactly the parties common to every listed service',
         'criticalDisruptionShare': 'critical processes disrupted by the party alone / all critical processes',
         'hiddenConcentration': 'a requirement with services from >= 2 distinct vendors that still has a common '
                                'sub-processor (vendor redundancy defeated by a fourth/nth party)',
         'subProcessorOverlap': 'vendor sub-processor set = union of service party sets minus vendors; overlap for '
                                'each vendor pair sharing >= 1 sub-processor: shared, union, jaccard = shared/union',
         'failureModel': 'single-party unavailability only; correlated or multi-party failures are not evaluated',
         'factsPointInTime': 'certifications and questionnaires with recordedOn > asOf, and evidence with observedOn '
                             '> asOf (slice 1 rule), are withheld and counted',
         'certificationStatus': 'per (vendor, scheme) over admitted records: current iff some validFrom <= asOf <= '
                                'validUntil; else expired iff some validUntil < asOf; else not_yet_valid iff some '
                                'validFrom > asOf; else absent',
         'evidenceStatus': 'vendor-risk-1.0.0 evidenceFreshness status (current/expired/missing); not_assessed '
                           'for vendors that are not approved',
         'questionnaireStatus': 'latest admitted completedOn: current iff (asOf - completedOn).days <= '
                                'questionnaireMaxAgeDays, else stale; none admitted -> missing',
         'declaredAssertion': 'a positive assertion is grounded iff its fact status is current; a negative assertion '
                              'on a current fact is rejected as ungrounded',
         'textClauses': 'text is lowercased, n\'t -> not, hyphens -> spaces, split on punctuation and '
                        'but/while/whereas/although/though/however; subjects: certification schemes (compact '
                        'alphanumeric match), financial, cyber, questionnaire(s)',
         'textScreen': 'per clause and subject with a non-current fact: a positive term with no negation term is '
                       'rejected; a positive term with a negation term is rejected unless the sentence declares a '
                       'negative assertion for that subject; a positive unnegated clause with no subject is rejected '
                       'as unattributed; a subject declared negative but stated positively (unnegated) is rejected',
         'notApproved': 'every positive claim, declared or textual, about a vendor that is not approved is rejected',
         'rewrite': 'none: rejected sentences are reported, never rewritten'}


def _list(value, field, upper, lower=0):
    if not isinstance(value, list) or not lower <= len(value) <= upper:
        raise NumericalError('RECORD_COUNT', field)
    return value


def _refs(value, field, known, code, lower=0):
    out = []
    for x in _list(value, field, MAX_REFS, lower):
        if identity(x, field) not in known:
            raise NumericalError(code, field)
        if x in out:
            raise NumericalError('DUPLICATE_REFERENCE', field)
        out.append(x)
    return sorted(out)


def _graph(c):
    names = set()

    def new(x, field):
        if identity(x, field) in names:
            raise NumericalError('DUPLICATE_NODE_ID', field)
        names.add(x)
        return x

    vendors = []
    for v in _list(c['vendors'], 'vendors', MAX_NODES, 1):
        fields(v, 'id', 'vendors')
        vendors.append(new(v['id'], 'vendors.id'))
    raw_sp = _list(c['subProcessors'], 'subProcessors', MAX_NODES)
    for s in raw_sp:
        fields(s, 'id subProcessorIds', 'subProcessors')
        new(s['id'], 'subProcessors.id')
    sp_ids = {s['id'] for s in raw_sp}
    subs = {s['id']: _refs(s['subProcessorIds'], 'subProcessors.subProcessorIds', sp_ids, 'UNKNOWN_SUBPROCESSOR')
            for s in raw_sp}
    services = {}
    for s in _list(c['services'], 'services', MAX_NODES):
        fields(s, 'id vendorId subProcessorIds', 'services')
        sid = new(s['id'], 'services.id')
        if identity(s['vendorId'], 'services.vendorId') not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'services.vendorId')
        services[sid] = {'vendor': s['vendorId'],
                         'subs': _refs(s['subProcessorIds'], 'services.subProcessorIds', sp_ids, 'UNKNOWN_SUBPROCESSOR')}
    processes = {}
    for p in _list(c['processes'], 'processes', MAX_NODES, 1):
        fields(p, 'id critical requirements', 'processes')
        pid = new(p['id'], 'processes.id')
        if type(p['critical']) is not bool:
            raise NumericalError('INVALID_FLAG', 'processes.critical')
        reqs, rids = [], set()
        for r in _list(p['requirements'], 'processes.requirements', MAX_REFS, 1):
            fields(r, 'id serviceIds', 'processes.requirements')
            if identity(r['id'], 'processes.requirements.id') in rids:
                raise NumericalError('DUPLICATE_REQUIREMENT_ID', 'processes.requirements.id')
            rids.add(r['id'])
            reqs.append({'id': r['id'], 'services': _refs(r['serviceIds'], 'processes.requirements.serviceIds',
                                                          services, 'UNKNOWN_SERVICE', 1)})
        processes[pid] = {'critical': p['critical'], 'requirements': sorted(reqs, key=lambda r: r['id'])}
    return sorted(vendors), subs, services, processes


def _closures(subs):
    """Transitive sub-processor closure (including self); iterative DFS with cycle rejection."""
    closure, state = {}, {}
    for root in sorted(subs):
        if root in closure:
            continue
        stack = [(root, iter(subs[root]))]
        state[root] = 'open'
        while stack:
            node, children = stack[-1]
            child = next(children, None)
            if child is None:
                stack.pop()
                closure[node] = frozenset({node}.union(*(closure[k] for k in subs[node])))
                state[node] = 'done'
            elif state.get(child) == 'open':
                raise NumericalError('DEPENDENCY_CYCLE', 'subProcessors.subProcessorIds')
            elif child not in state:
                state[child] = 'open'
                stack.append((child, iter(subs[child])))
    return closure


def _tiers(subs, services):
    tier, frontier, level = {}, sorted({s for v in services.values() for s in v['subs']}), 4
    while frontier:
        nxt = []
        for s in frontier:
            if s not in tier:
                tier[s] = level
                nxt += subs[s]
        frontier, level = sorted(set(nxt) - set(tier)), level + 1
    return tier


def analyse_dependencies(c):
    """Exact dependency-concentration measures over a declared vendor/service/process graph."""
    fields(c, 'graphVersion vendors subProcessors services processes requestedAssurance', 'vendorDependencies')
    meta = metadata(c, 'GF-M09', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    version = identity(c['graphVersion'], 'graphVersion')
    vendors, subs, services, processes = _graph(c)
    closure, tier = _closures(subs), _tiers(subs, services)
    parties = {s: frozenset({v['vendor']}).union(*(closure[x] for x in v['subs'])) for s, v in services.items()}
    critical = sorted(p for p in processes if processes[p]['critical'])
    n_crit = len(critical)
    reach, disrupt, proc_rows = {}, {}, []
    for pid in sorted(processes):
        p = processes[pid]
        reqs, spofs = [], set()
        for r in p['requirements']:
            sets = [parties[s] for s in r['services']]
            common = frozenset.intersection(*sets)
            spofs |= common
            vset = sorted({services[s]['vendor'] for s in r['services']})
            redundancy = ('single_service' if len(r['services']) == 1 else
                          'single_vendor' if len(vset) == 1 else 'multi_vendor')
            hidden = sorted(x for x in common if x in subs) if redundancy == 'multi_vendor' else []
            reqs.append({'requirementId': r['id'], 'serviceIds': r['services'], 'vendorIds': vset,
                         'redundancy': redundancy, 'commonParties': sorted(common),
                         'hiddenConcentration': hidden})
            for x in frozenset().union(*sets):
                reach.setdefault(x, set()).add(pid)
        for x in spofs:
            disrupt.setdefault(x, set()).add(pid)
        proc_rows.append({'processId': pid, 'critical': p['critical'], 'requirements': reqs,
                          'singlePointsOfFailure': sorted(spofs),
                          'hiddenConcentrationRequirements': [r['requirementId'] for r in reqs if r['hiddenConcentration']]})
    vendor_subs = {v: set() for v in vendors}
    for s, ps in parties.items():
        vendor_subs[services[s]['vendor']] |= {x for x in ps if x in subs}
    upstream = {x: sorted(v for v in vendors if x in vendor_subs[v]) for x in subs}
    rows = []
    for x in vendors + sorted(subs):
        r_all, d_all = reach.get(x, set()), disrupt.get(x, set())
        r_crit, d_crit = sorted(r_all & set(critical)), sorted(d_all & set(critical))
        rows.append({'partyId': x, 'partyType': 'vendor' if x in vendor_subs else 'sub_processor',
                     'tier': 3 if x in vendor_subs else tier.get(x),
                     'serviceIds': sorted(s for s in services if x in parties[s]),
                     'upstreamVendorIds': upstream.get(x),
                     'processesReached': sorted(r_all), 'criticalProcessesReached': r_crit,
                     'criticalReachShare': ratio(F(len(r_crit), n_crit)) if n_crit else None,
                     'criticalProcessesDisrupted': d_crit,
                     'criticalDisruptionShare': ratio(F(len(d_crit), n_crit)) if n_crit else None,
                     'singlePointOfFailure': bool(d_crit)})
    pairs, index = [], {}
    for v in vendors:
        for x in vendor_subs[v]:
            index.setdefault(x, []).append(v)
    candidates = sorted({(a, b) for vs in index.values() for i, a in enumerate(vs) for b in vs[i + 1:]})
    for a, b in candidates:
        shared, union = vendor_subs[a] & vendor_subs[b], vendor_subs[a] | vendor_subs[b]
        pairs.append({'vendorIds': [a, b], 'sharedSubProcessorIds': sorted(shared), 'shared': len(shared),
                      'union': len(union), 'jaccard': ratio(F(len(shared), len(union)))})
    spof_rows = sorted((r for r in rows if r['singlePointOfFailure']),
                       key=lambda r: (-len(r['criticalProcessesDisrupted']), r['partyId']))
    best = max((len(r['criticalProcessesReached']) for r in rows), default=0)
    referenced = {x for s in services.values() for x in s['subs']} | {k for v in subs.values() for k in v}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'graphVersion': version, 'criticalProcesses': n_crit, 'processes': proc_rows, 'parties': rows,
            'concentration': {
                'singlePointsOfFailure': [{'partyId': r['partyId'], 'partyType': r['partyType'], 'tier': r['tier'],
                                           'criticalProcessesDisrupted': len(r['criticalProcessesDisrupted'])}
                                          for r in spof_rows],
                'fourthOrNthPartySinglePointsOfFailure': [r['partyId'] for r in spof_rows if r['partyType'] == 'sub_processor'],
                'criticalProcessesWithoutSinglePointOfFailure': sorted(
                    p['processId'] for p in proc_rows if p['critical'] and not p['singlePointsOfFailure']),
                'maxCriticalReachShare': ratio(F(best, n_crit)) if n_crit else None,
                'partiesAtMaxCriticalReach': sorted(r['partyId'] for r in rows
                                                    if n_crit and len(r['criticalProcessesReached']) == best and best)},
            'subProcessorOverlap': {
                'bySubProcessor': [{'subProcessorId': x, 'upstreamVendorIds': upstream[x], 'vendors': len(upstream[x])}
                                   for x in sorted(subs)],
                'sharedAcrossVendors': sorted(x for x in subs if len(upstream[x]) >= 2),
                'vendorPairs': pairs},
            'unreferenced': {'vendorsWithoutServices': sorted(v for v in vendors if not any(
                                 services[s]['vendor'] == v for s in services)),
                             'subProcessorsNeverReferenced': sorted(set(subs) - referenced),
                             'servicesWithoutProcesses': sorted(s for s in services
                                                                if not any(s in r['services'] for p in processes.values()
                                                                           for r in p['requirements']))},
            'limitations': 'declared graph only; single-party failures only; no discovery, no verification of '
                           'sub-processor lists, no recovery-time or capacity modelling',
            'utilityClaim': 'none: synthetic-fixture arithmetic only'}


_SCHEME = r'[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}'


def _compact(text):
    return re.sub('[^a-z0-9]', '', text.lower())


def _scheme(value, field):
    if not isinstance(value, str) or not re.fullmatch(_SCHEME, value) or not _compact(value):
        raise NumericalError('INVALID_SCHEME', field)
    return _compact(value)


def _policy(p):
    fields(p, 'requiredCertifications questionnaireMaxAgeDays', 'assurancePolicy')
    req = []
    for s in _list(p['requiredCertifications'], 'assurancePolicy.requiredCertifications', 50):
        k = _scheme(s, 'assurancePolicy.requiredCertifications')
        if k in req:
            raise NumericalError('DUPLICATE_SCHEME', 'assurancePolicy.requiredCertifications')
        req.append(k)
    return sorted(req), integer(p['questionnaireMaxAgeDays'], 0, 3660, 'assurancePolicy.questionnaireMaxAgeDays')


def _certifications(cs, vendors, as_of):
    out, ids, withheld = {}, set(), 0
    for x in _list(cs, 'certifications', MAX_RECORDS):
        fields(x, 'id vendorId scheme validFrom validUntil recordedOn', 'certifications')
        if identity(x['id'], 'certifications.id') in ids:
            raise NumericalError('DUPLICATE_CERTIFICATION_ID', 'certifications.id')
        ids.add(x['id'])
        if identity(x['vendorId'], 'certifications.vendorId') not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'certifications.vendorId')
        k = _scheme(x['scheme'], 'certifications.scheme')
        lo, hi = day(x['validFrom'], 'certifications.validFrom'), day(x['validUntil'], 'certifications.validUntil')
        rec = day(x['recordedOn'], 'certifications.recordedOn')
        if hi < lo:
            raise NumericalError('CERT_VALIDITY_ORDER', 'certifications.validUntil')
        if rec > as_of:
            withheld += 1
            continue
        out.setdefault((x['vendorId'], k), []).append({'id': x['id'], 'from': lo, 'until': hi})
    return out, withheld


def _cert_status(records, as_of):
    rs = sorted(records or [], key=lambda r: (r['until'], r['id']))
    for status, test in (('current', lambda r: r['from'] <= as_of <= r['until']), ('expired', lambda r: r['until'] < as_of),
                         ('not_yet_valid', lambda r: r['from'] > as_of)):
        hit = [r for r in rs if test(r)]
        if hit:
            r = hit[-1]
            return {'status': status, 'certificationId': r['id'], 'validFrom': r['from'].isoformat(),
                    'validUntil': r['until'].isoformat()}
    return {'status': 'absent', 'certificationId': None, 'validFrom': None, 'validUntil': None}


def _questionnaires(qs, vendors, as_of, max_age):
    latest, ids, withheld = {}, set(), 0
    for q in _list(qs, 'questionnaires', MAX_RECORDS):
        fields(q, 'id vendorId completedOn recordedOn', 'questionnaires')
        if identity(q['id'], 'questionnaires.id') in ids:
            raise NumericalError('DUPLICATE_QUESTIONNAIRE_ID', 'questionnaires.id')
        ids.add(q['id'])
        if identity(q['vendorId'], 'questionnaires.vendorId') not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'questionnaires.vendorId')
        done, rec = day(q['completedOn'], 'questionnaires.completedOn'), day(q['recordedOn'], 'questionnaires.recordedOn')
        if rec < done:
            raise NumericalError('RECORDED_BEFORE_COMPLETED', 'questionnaires.recordedOn')
        if rec > as_of:
            withheld += 1
            continue
        cur = latest.get(q['vendorId'])
        if cur is None or (done, q['id']) > (cur['done'], cur['id']):
            latest[q['vendorId']] = {'id': q['id'], 'done': done}
    out = {}
    for v in vendors:
        q = latest.get(v)
        if q is None:
            out[v] = {'status': 'missing', 'questionnaireId': None, 'completedOn': None, 'ageDays': None}
        else:
            age = (as_of - q['done']).days
            out[v] = {'status': 'current' if age <= max_age else 'stale', 'questionnaireId': q['id'],
                      'completedOn': q['done'].isoformat(), 'ageDays': age}
    return out, withheld


def _subject(value, field):
    if not isinstance(value, str):
        raise NumericalError('INVALID_SUBJECT', field)
    if value in ('evidence:financial', 'evidence:cyber', 'questionnaire'):
        return value
    if value.startswith('certification:'):
        return 'certification:' + _scheme(value[len('certification:'):], field)
    raise NumericalError('INVALID_SUBJECT', field)


def _sentences(ss, vendors):
    out, ids = [], set()
    for s in _list(ss, 'sentences', MAX_SENTENCES, 1):
        fields(s, 'id vendorId text assertions', 'sentences')
        if identity(s['id'], 'sentences.id') in ids:
            raise NumericalError('DUPLICATE_SENTENCE_ID', 'sentences.id')
        ids.add(s['id'])
        if identity(s['vendorId'], 'sentences.vendorId') not in vendors:
            raise NumericalError('UNKNOWN_VENDOR', 'sentences.vendorId')
        if not isinstance(s['text'], str) or not 1 <= len(s['text'].strip()) <= MAX_TEXT:
            raise NumericalError('INVALID_TEXT', 'sentences.text')
        declared = {}
        for a in _list(s['assertions'], 'sentences.assertions', 50):
            fields(a, 'subject polarity', 'sentences.assertions')
            k = _subject(a['subject'], 'sentences.assertions.subject')
            if a['polarity'] not in POLARITIES:
                raise NumericalError('INVALID_POLARITY', 'sentences.assertions.polarity')
            if k in declared:
                raise NumericalError('DUPLICATE_ASSERTION', 'sentences.assertions.subject')
            declared[k] = a['polarity']
        out.append({'id': s['id'], 'vendorId': s['vendorId'], 'text': s['text'], 'declared': declared})
    return out


def _has(tokens, phrase):
    p = phrase.split()
    return any(tokens[i:i + len(p)] == p for i in range(len(tokens) - len(p) + 1))


def _clauses(text, schemes):
    t = re.sub(r"n't\b", ' not', text.lower()).replace('-', ' ')
    out = []
    for part in re.split(CLAUSE_SPLIT, t):
        if part is None:
            continue
        tokens = re.findall('[a-z0-9]+', part)
        if not tokens:
            continue
        compact = ''.join(tokens)
        subjects = sorted({'certification:' + k for k in schemes if k in compact} |
                          {'evidence:' + k for k in EVIDENCE_COMPONENTS if k in tokens} |
                          ({'questionnaire'} if {'questionnaire', 'questionnaires'} & set(tokens) else set()))
        positive = sorted(p for p in POSITIVE_TERMS if _has(tokens, p))
        # Negation is judged on the clause with matched positive phrases removed ("no issues" is not a negation).
        rest = ' '.join(tokens)
        for p in sorted(positive, key=len, reverse=True):
            rest = re.sub(r'\b' + re.escape(p) + r'\b', ' ', rest)
        negation = sorted(n for n in NEGATION_TERMS if n in rest.split())
        out.append({'text': ' '.join(tokens), 'subjects': subjects, 'positiveTerms': positive, 'negationTerms': negation})
    return out


def _kind(subject):
    return subject.split(':')[0]


def check_assurance_summary(c):
    """Accept or reject each summary sentence against point-in-time certification, evidence and questionnaire facts."""
    fields(c, 'asOf ruleSet vendors evidence certifications questionnaires assurancePolicy sentences requestedAssurance',
           'assuranceSummary')
    meta = metadata(c, 'GF-M09', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    as_of = day(c['asOf'], 'asOf')
    rules, vendors = vr._rules(c['ruleSet']), vr._vendors(c['vendors'])
    evidence = vr._evidence(c['evidence'], vendors)
    scored, ev_withheld, _, _ = vr._assess(rules, vendors, evidence, [], as_of)
    required, max_age = _policy(c['assurancePolicy'])
    certs, cert_withheld = _certifications(c['certifications'], vendors, as_of)
    quest, q_withheld = _questionnaires(c['questionnaires'], vendors, as_of, max_age)
    sentences = _sentences(c['sentences'], vendors)
    schemes = sorted(set(required) | {k for _, k in certs} |
                     {s.split(':', 1)[1] for x in sentences for s in x['declared'] if s.startswith('certification:')})

    def fact(v, subject):
        kind, _, key = subject.partition(':')
        if kind == 'certification':
            return _cert_status(certs.get((v, key)), as_of)['status']
        if kind == 'evidence':
            return scored[v]['evidenceFreshness'][key]['status'] if v in scored else 'not_assessed'
        return quest[v]['status']

    results = []
    for s in sentences:
        v, reasons = s['vendorId'], set()
        approved = vendors[v]['approved']
        rows = []
        for subject, pol in sorted(s['declared'].items()):
            st = fact(v, subject)
            rows.append({'subject': subject, 'polarity': pol, 'factStatus': st})
            if pol == 'positive' and not approved:
                reasons.add('positive_claim_on_not_approved_vendor')
            elif pol == 'positive' and st != 'current':
                reasons.add('positive_claim_on_%s_%s' % (st, _kind(subject)))
            elif pol == 'negative' and st == 'current':
                reasons.add('negative_claim_on_current_' + _kind(subject))
        clauses = _clauses(s['text'], schemes)
        for cl in clauses:
            pos, neg = bool(cl['positiveTerms']), bool(cl['negationTerms'])
            if pos and not neg and not cl['subjects']:
                reasons.add('unattributed_positive_assurance_language')
            if pos and not neg and cl['subjects'] and not approved:
                reasons.add('positive_language_on_not_approved_vendor')
            for subject in cl['subjects']:
                st = fact(v, subject)
                if pos and not neg and s['declared'].get(subject) == 'negative':
                    reasons.add('text_contradicts_declared_negative')
                if st == 'current' or not pos:
                    continue
                if not neg:
                    reasons.add('positive_language_on_%s_%s' % (st, _kind(subject)))
                elif s['declared'].get(subject) != 'negative':
                    reasons.add('ambiguous_language_on_%s_%s' % (st, _kind(subject)))
        results.append({'sentenceId': s['id'], 'vendorId': v, 'status': 'rejected' if reasons else 'accepted',
                        'reasons': sorted(reasons), 'assertions': rows,
                        'clauses': [{**cl, 'factStatus': {k: fact(v, k) for k in cl['subjects']}} for cl in clauses]})
    facts = []
    for v in sorted(vendors):
        own = sorted(set(required) | {k for (w, k) in certs if w == v})
        facts.append({'vendorId': v, 'approved': vendors[v]['approved'],
                      'certifications': {k: {**_cert_status(certs.get((v, k)), as_of), 'required': k in required}
                                         for k in own},
                      'evidence': {k: (scored[v]['evidenceFreshness'][k] if v in scored else {'status': 'not_assessed'})
                                   for k in EVIDENCE_COMPONENTS},
                      'questionnaire': quest[v]})
    rejected = [r['sentenceId'] for r in results if r['status'] == 'rejected']
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'asOf': c['asOf'], 'ruleVersion': rules['version'], 'requiredCertifications': required,
            'questionnaireMaxAgeDays': max_age,
            'withheld': {'certificationsRecordedAfterAsOf': cert_withheld,
                         'questionnairesRecordedAfterAsOf': q_withheld,
                         'evidenceObservedAfterAsOf': ev_withheld['evidenceObservedAfterAsOf']},
            'facts': facts, 'sentences': results,
            'summary': {'sentences': len(results), 'accepted': len(results) - len(rejected), 'rejected': len(rejected),
                        'rejectedSentenceIds': rejected,
                        'status': 'grounding_rejected' if rejected else 'grounding_passed'},
            'reusedSliceOne': {'modelVersion': vr.VERSION, 'functions': ['_rules', '_vendors', '_evidence', '_assess']},
            'assuranceStatements': 'none_generated: sentences are checked, never written or rewritten',
            'limitations': 'lexical clause screen with a fixed term list plus declared assertions; not NLP and not '
                           'a semantic proof; paraphrases without a listed term or subject rely on declared assertions; '
                           'certificate authenticity and questionnaire content are not verified',
            'utilityClaim': 'none: synthetic-fixture arithmetic only'}
