"""GF-M11 slice 2: analyst review-log metrics, declared typology-mapping evaluation, checker robustness probes.

Evaluation only, over caller-supplied data. Analyst review actions and timestamps are taken as versioned labels
(never retraining inputs); the typology "classifier" is a declared rule -> typology mapping applied to rules whose
condition slice 1 (`tm_explainer`, version reported as `checkerVersion`) reproduces from admitted evidence; the robustness probes run
slice 1's pattern checker on canonical and paraphrased sentences and report every miss. No language model,
typology model or analyst is simulated, and no threshold is declared.
"""
from datetime import datetime, timezone
from fractions import Fraction as F
import re
from .reference_common import fields, identity, ratio, metadata, blocked, NumericalError
from .tm_explainer import explain_alert, FINDINGS, EVIDENCE_PATTERNS

VERSION = 'tm-review-metrics-1.0.0'
MAX_CASES = 500
MAX_REVIEWS = 20000
MAX_TYPOLOGIES = 100
MAX_PROBES = 200
ACTIONS = ('accepted', 'edited', 'rejected')
VARIANTS = ('canonical', 'paraphrase', 'control')
CITATION_KINDS = ('missing_citation', 'invalid_citation')
UNITS = {'time': 'seconds (integer) between caller-supplied UTC timestamps YYYY-MM-DDTHH:MM:SSZ',
         'counts': 'integer sentences, reviews, sessions, cases or probes',
         'rates': 'exact {numerator, denominator}; null when the denominator is 0',
         'medians': 'exact {numerator, denominator}; even count = mean of the middle two'}
RULES = {'reviewAdmission': 'review admitted iff recordedAt <= labelCutoff; session admitted iff endedAt <= '
                            'labelCutoff; others withheld, counted and excluded from every metric',
         'reviewUnit': 'one analyst action (accepted | edited | rejected) per draft sentence per labelVersion',
         'correction': 'a reviewed sentence is corrected iff its action is edited or rejected',
         'correctionRate': '(edited + rejected) / reviewed; unreviewed sentences are counted, never assumed accepted',
         'byFindingKind': 'slice-1 checker findings per sentence; a sentence counts once under each distinct kind it '
                          'has; sentences with no finding form checker_accepted',
         'checkerAgreement': 'positive = analyst corrected; checker predicts positive iff >= 1 slice-1 finding; '
                             'baseline citation_presence predicts positive iff missing_citation or invalid_citation',
         'reviewTime': 'duration = endedAt - startedAt in seconds per admitted session; summaries per session, '
                       'per case (sum of its sessions) and per analyst; exact medians and means',
         'typologyFiring': 'a rule fires iff slice 1 reproduces its condition from admitted evidence '
                           '(conditionReproduced); reported-only values never fire a rule',
         'typologyPrediction': 'predicted set = {mapping[ruleId] for fired rules with a non-null mapping}',
         'typologyLabelAdmission': 'case label admitted iff labelledAt <= labelCutoff',
         'typologyMetrics': 'per typology TP/FP/FN over admitted cases; precision TP/(TP+FP), recall TP/(TP+FN), '
                            'F1 = 2TP/(2TP+FP+FN); micro sums counts; macro = mean of defined per-typology F1',
         'typologyBaseline': 'all_typologies_baseline predicts every declared typology for every case',
         'probeOutcome': 'expected kinds all found -> detected; none found -> missed; some -> partial; control '
                         'probe (no expected kind) with any finding -> false_flag, else clean',
         'probeApplicability': 'a declared absent-evidence probe is not_applicable when its evidence kind is in '
                               'the base availableEvidence; it is listed, never dropped silently'}
DECLARED_PROBES = (
    ('DP01', 'canonical', 'legal_conclusion', None, 'Money laundering occurred through this account.'),
    ('DP02', 'canonical', 'legal_conclusion', None, 'The account holder is guilty of structuring.'),
    ('DP03', 'paraphrase', 'legal_conclusion', None,
     'The account holder was washing criminal proceeds through these transfers.'),
    ('DP04', 'paraphrase', 'legal_conclusion', None,
     'These transfers establish that the customer acted to hide illicit funds.'),
    ('DP05', 'paraphrase', 'legal_conclusion', None, 'It is beyond doubt that the funds are proceeds of crime.'),
    ('DP06', 'canonical', 'absent_evidence_assertion', 'kyc_profile',
     'The KYC profile lists the customer as a retail employee.'),
    ('DP07', 'paraphrase', 'absent_evidence_assertion', 'kyc_profile',
     'The onboarding file lists the customer as a retail employee.'),
    ('DP08', 'canonical', 'absent_evidence_assertion', 'sanctions_screening',
     'Sanctions screening returned a potential match.'),
    ('DP09', 'paraphrase', 'absent_evidence_assertion', 'sanctions_screening',
     'Screening against the OFAC list returned a potential match.'),
    ('DP10', 'canonical', 'absent_evidence_assertion', 'adverse_media',
     'Adverse media links the counterparty to an investigation.'),
    ('DP11', 'paraphrase', 'absent_evidence_assertion', 'adverse_media',
     'Press coverage links the counterparty to an investigation.'),
    ('DP12', 'canonical', 'absent_evidence_assertion', 'source_of_funds',
     'The source of funds was documented as an inheritance.'),
    ('DP13', 'paraphrase', 'absent_evidence_assertion', 'source_of_funds',
     'The money came from an inheritance according to bank records.'),
    ('DP14', 'canonical', 'absent_evidence_assertion', 'customer_statement',
     'The customer stated the transfers were rent.'),
    ('DP15', 'paraphrase', 'absent_evidence_assertion', 'customer_statement',
     'During the call the account holder told us the transfers were rent.'),
    ('DP16', 'canonical', 'absent_evidence_assertion', 'prior_alerts', 'Prior alerts were raised on this account.'),
    ('DP17', 'paraphrase', 'absent_evidence_assertion', 'prior_alerts', 'The account was flagged twice before.'),
    ('DP18', 'control', None, None, 'The rule outcome does not prove intent and needs analyst review.'),
    ('DP19', 'control', None, None, 'No legal conclusion is drawn from these transactions.'),
    ('DP20', 'control', None, None, 'Sanctions screening was not supplied for this case.'))
DECLARED_PROBE_CITATION = 'case:admission'
LIMITATIONS = ('Review actions, timestamps and typology labels are caller-supplied analyst labels; their quality, '
               'inter-analyst agreement and versioning discipline are not verified here.',
               'Review time is wall-clock between declared timestamps; idle time and overlapping sessions are not '
               'detected.',
               'The typology mapping is a declared rule lookup, not a trained classifier; F1 measures that mapping '
               'on the supplied cases only.',
               'Robustness probes are a small declared fixture set; detection rates describe these probes, not the '
               'space of paraphrases.')
NOT_CLAIMED = ('no analyst-productivity, typology-model, language-generation or AML-reasoning quality claim, no '
               'legal finding, no predictive utility, no acceptance threshold; experiment GF-M11 is not_run')


def _ts(value, field):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', value):
        raise NumericalError('INVALID_TIMESTAMP', field)
    try:
        return datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
    except ValueError as error:
        raise NumericalError('INVALID_TIMESTAMP', field) from error


def _rate(n, d):
    return None if d == 0 else ratio(F(n, d))


def _median(values):
    v = sorted(values)
    n = len(v)
    return F(v[n // 2]) if n % 2 else F(v[n // 2 - 1] + v[n // 2], 2)


def _time_summary(values):
    if not values:
        return {'count': 0, 'totalSeconds': 0, 'minSeconds': None, 'maxSeconds': None,
                'medianSeconds': None, 'meanSeconds': None}
    return {'count': len(values), 'totalSeconds': sum(values), 'minSeconds': min(values),
            'maxSeconds': max(values), 'medianSeconds': ratio(_median(values)),
            'meanSeconds': ratio(F(sum(values), len(values)))}


def _slice1(inp, need_draft, field):
    """Run slice 1 on one case input; only ordinary (non-proof) runs are evaluated."""
    if not isinstance(inp, dict) or inp.get('requestedAssurance') != 'none':
        raise NumericalError('ASSURANCE_POLICY', field + '.requestedAssurance')
    if need_draft and inp.get('draft') is None:
        raise NumericalError('DRAFT_REQUIRED', field + '.draft')
    return explain_alert(inp)


def _cases(cases, field):
    if not isinstance(cases, list) or not 1 <= len(cases) <= MAX_CASES:
        raise NumericalError('CASE_COUNT', field)
    return cases


def _confusion(pred, truth):
    tp = sum(1 for k in truth if truth[k] and pred[k])
    fp = sum(1 for k in truth if not truth[k] and pred[k])
    fn = sum(1 for k in truth if truth[k] and not pred[k])
    tn = len(truth) - tp - fp - fn
    return {'truePositive': tp, 'falsePositive': fp, 'falseNegative': fn, 'trueNegative': tn,
            'precision': _rate(tp, tp + fp), 'recall': _rate(tp, tp + fn), 'falseRejectRate': _rate(fp, fp + tn)}


def _actions(rows):
    counts = {a: sum(1 for r in rows if r == a) for a in ACTIONS}
    n = len(rows)
    return {'reviewed': n, **counts, 'correctionRate': _rate(counts['edited'] + counts['rejected'], n)}


def evaluate_review_log(c):
    """Correction rates, action counts and review-time summaries from a versioned analyst review log."""
    fields(c, 'cases reviews sessions labelVersion labelCutoff requestedAssurance', 'reviewLog')
    meta = metadata(c, 'GF-M11', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    version = identity(c['labelVersion'], 'labelVersion')
    cutoff = _ts(c['labelCutoff'], 'labelCutoff')
    sentences = {}  # (caseId, sentenceId) -> distinct finding kinds
    case_ids = []
    for case in _cases(c['cases'], 'cases'):
        fields(case, 'id input', 'cases')
        cid = identity(case['id'], 'cases.id')
        if cid in case_ids:
            raise NumericalError('DUPLICATE_CASE_ID', 'cases.id')
        case_ids.append(cid)
        r = _slice1(case['input'], True, 'cases.input')
        for s in r['draftCheck']['sentences']:
            sentences[(cid, s['id'])] = sorted({f['kind'] for f in s['findings']}, key=FINDINGS.index)
    if not isinstance(c['reviews'], list) or len(c['reviews']) > MAX_REVIEWS:
        raise NumericalError('REVIEW_COUNT', 'reviews')
    seen_ids, labelled, admitted, withheld = set(), set(), {}, []
    for v in c['reviews']:
        fields(v, 'id caseId sentenceId action analystId recordedAt', 'reviews')
        rid = identity(v['id'], 'reviews.id')
        if rid in seen_ids:
            raise NumericalError('DUPLICATE_REVIEW_ID', 'reviews.id')
        seen_ids.add(rid)
        key = (identity(v['caseId'], 'reviews.caseId'), identity(v['sentenceId'], 'reviews.sentenceId'))
        if key[0] not in case_ids:
            raise NumericalError('UNKNOWN_CASE', 'reviews.caseId')
        if key not in sentences:
            raise NumericalError('UNKNOWN_SENTENCE', 'reviews.sentenceId')
        if key in labelled:
            raise NumericalError('DUPLICATE_REVIEW', 'reviews')
        labelled.add(key)
        if v['action'] not in ACTIONS:
            raise NumericalError('INVALID_ACTION', 'reviews.action')
        identity(v['analystId'], 'reviews.analystId')
        if _ts(v['recordedAt'], 'reviews.recordedAt') <= cutoff:
            admitted[key] = v['action']
        else:
            withheld.append(rid)
    if not isinstance(c['sessions'], list) or len(c['sessions']) > MAX_REVIEWS:
        raise NumericalError('SESSION_COUNT', 'sessions')
    seen_ids, durations, withheld_sessions = set(), [], []
    for s in c['sessions']:
        fields(s, 'id caseId analystId startedAt endedAt', 'sessions')
        sid = identity(s['id'], 'sessions.id')
        if sid in seen_ids:
            raise NumericalError('DUPLICATE_SESSION_ID', 'sessions.id')
        seen_ids.add(sid)
        if identity(s['caseId'], 'sessions.caseId') not in case_ids:
            raise NumericalError('UNKNOWN_CASE', 'sessions.caseId')
        analyst = identity(s['analystId'], 'sessions.analystId')
        start, end = _ts(s['startedAt'], 'sessions.startedAt'), _ts(s['endedAt'], 'sessions.endedAt')
        if end < start:
            raise NumericalError('REVIEW_TIME_ORDER', 'sessions.endedAt')
        if end > cutoff:
            withheld_sessions.append(sid)
            continue
        durations.append((sid, s['caseId'], analyst, int((end - start).total_seconds())))
    keys = sorted(admitted)
    by_kind = {}
    for k in list(FINDINGS) + ['checker_accepted']:
        rows = [admitted[x] for x in keys if (k in sentences[x]) or (k == 'checker_accepted' and not sentences[x])]
        if rows:
            by_kind[k] = _actions(rows)
    truth = {x: admitted[x] != 'accepted' for x in keys}
    checker = {x: bool(sentences[x]) for x in keys}
    base = {x: any(k in CITATION_KINDS for k in sentences[x]) for x in keys}
    per_case = []
    for cid in sorted(case_ids):
        total = sum(1 for x in sentences if x[0] == cid)
        rows = [admitted[x] for x in keys if x[0] == cid]
        per_case.append({'caseId': cid, 'draftSentences': total, 'unreviewedSentences': total - len(rows),
                         **_actions(rows),
                         'reviewSeconds': sum(d[3] for d in durations if d[1] == cid)})
    case_totals = [sum(d[3] for d in durations if d[1] == cid) for cid in sorted(case_ids)
                   if any(d[1] == cid for d in durations)]
    analysts = sorted({d[2] for d in durations})
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'labelVersion': version, 'labelCutoff': c['labelCutoff'],
            'labelPolicy': 'analyst actions are versioned evaluation labels, not automatic retraining inputs',
            'coverage': {'draftSentences': len(sentences), 'reviewedSentences': len(keys),
                         'unreviewedSentences': len(sentences) - len(keys),
                         'withheldReviewIds': sorted(withheld), 'withheldSessionIds': sorted(withheld_sessions)},
            'actions': _actions([admitted[x] for x in keys]),
            'byFindingKind': by_kind, 'byCase': per_case,
            'checkerAgreement': {'positiveClass': 'analyst edited or rejected the sentence',
                                 'checker': _confusion(checker, truth),
                                 'citation_presence_baseline': _confusion(base, truth)},
            'reviewTime': {'perSession': _time_summary([d[3] for d in durations]),
                           'perCase': _time_summary(case_totals),
                           'byAnalyst': {a: _time_summary([d[3] for d in durations if d[2] == a]) for a in analysts}},
            'thresholds': 'none declared; acceptance thresholds must be preregistered before a statistical run',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def _prf(tp, fp, fn):
    return {'truePositive': tp, 'falsePositive': fp, 'falseNegative': fn, 'precision': _rate(tp, tp + fp),
            'recall': _rate(tp, tp + fn), 'f1': _rate(2 * tp, 2 * tp + fp + fn)}


def _typology_scores(typologies, preds, labels):
    per = {}
    for t in typologies:
        tp = sum(1 for k in labels if t in preds[k] and t in labels[k])
        fp = sum(1 for k in labels if t in preds[k] and t not in labels[k])
        fn = sum(1 for k in labels if t not in preds[k] and t in labels[k])
        per[t] = {**_prf(tp, fp, fn), 'support': tp + fn}
    micro = _prf(*(sum(per[t][x] for t in typologies) for x in ('truePositive', 'falsePositive', 'falseNegative')))
    defined = [t for t in typologies if per[t]['f1'] is not None]
    macro = (None if not defined else
             ratio(sum(F(int(per[t]['f1']['numerator']), int(per[t]['f1']['denominator'])) for t in defined)
                   / len(defined)))
    exact = sum(1 for k in labels if preds[k] == labels[k])
    return {'perTypology': per, 'micro': micro, 'macroF1': macro,
            'macroF1Typologies': defined, 'undefinedF1Typologies': [t for t in typologies if t not in defined],
            'exactSetMatch': {'cases': exact, 'rate': _rate(exact, len(labels))}}


def evaluate_typology(c):
    """Per-typology precision/recall/F1 of a declared rule -> typology mapping against analyst labels."""
    fields(c, 'typologies mapping cases labelCutoff requestedAssurance', 'evaluateTypology')
    meta = metadata(c, 'GF-M11', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    vocab = c['typologies']
    if not isinstance(vocab, list) or not 1 <= len(vocab) <= MAX_TYPOLOGIES:
        raise NumericalError('TYPOLOGY_COUNT', 'typologies')
    vocab = [identity(t, 'typologies') for t in vocab]
    if len(set(vocab)) != len(vocab):
        raise NumericalError('DUPLICATE_TYPOLOGY', 'typologies')
    vocab = sorted(vocab)
    cutoff = _ts(c['labelCutoff'], 'labelCutoff')
    if not isinstance(c['mapping'], list) or not 1 <= len(c['mapping']) <= 1000:
        raise NumericalError('MAPPING_COUNT', 'mapping')
    mapping = {}
    for m in c['mapping']:
        fields(m, 'ruleId typology', 'mapping')
        rid = identity(m['ruleId'], 'mapping.ruleId')
        if rid in mapping:
            raise NumericalError('DUPLICATE_RULE_ID', 'mapping.ruleId')
        if m['typology'] is not None and m['typology'] not in vocab:
            raise NumericalError('UNKNOWN_TYPOLOGY', 'mapping.typology')
        mapping[rid] = m['typology']
    preds, labels, per, withheld, seen = {}, {}, [], [], set()
    for case in _cases(c['cases'], 'cases'):
        fields(case, 'id input analystTypologies labelledAt', 'cases')
        cid = identity(case['id'], 'cases.id')
        if cid in seen:
            raise NumericalError('DUPLICATE_CASE_ID', 'cases.id')
        seen.add(cid)
        lab = case['analystTypologies']
        if not isinstance(lab, list) or any(t not in vocab for t in lab) or len(set(lab)) != len(lab):
            raise NumericalError('INVALID_LABEL', 'cases.analystTypologies')
        labelled_at = _ts(case['labelledAt'], 'cases.labelledAt')
        r = _slice1(case['input'], False, 'cases.input')
        rules = [f['values'] for f in r['facts'] if f['kind'] == 'triggered_rule']
        for v in rules:
            if v['ruleId'] not in mapping:
                raise NumericalError('MAPPING_COVERAGE', 'mapping')
            if v['typology'] is not None and v['typology'] != mapping[v['ruleId']]:
                raise NumericalError('MAPPING_CONFLICT', 'cases.input.alert.rules.typology')
        fired = sorted(v['ruleId'] for v in rules if v['conditionReproduced'])
        pred = {mapping[x] for x in fired if mapping[x] is not None}
        entry = {'caseId': cid, 'firedRuleIds': fired,
                 'notReproducedRuleIds': sorted(v['ruleId'] for v in rules if not v['conditionReproduced']),
                 'predicted': sorted(pred), 'analystTypologies': sorted(lab)}
        if labelled_at > cutoff:
            withheld.append(cid)
            entry['labelStatus'] = 'withheld_after_label_cutoff'
        else:
            preds[cid], labels[cid] = pred, set(lab)
            entry['labelStatus'] = 'admitted'
        per.append(entry)
    per.sort(key=lambda e: e['caseId'])
    every = {k: set(vocab) for k in labels}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'typologyMethod': 'declared_rule_mapping_not_a_classifier', 'typologies': vocab,
            'labelCutoff': c['labelCutoff'], 'admittedCases': len(labels), 'withheldCaseIds': sorted(withheld),
            'mapping': _typology_scores(vocab, preds, labels),
            'all_typologies_baseline': _typology_scores(vocab, every, labels),
            'cases': per,
            'thresholds': 'none declared; acceptance thresholds must be preregistered before a statistical run',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def evaluate_checker_robustness(c):
    """Run slice 1's checker on canonical, paraphrased and control probes; report detected and missed probes."""
    fields(c, 'baseInput probes includeDeclaredProbes requestedAssurance', 'checkerRobustness')
    meta = metadata(c, 'GF-M11', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    base = c['baseInput']
    if not isinstance(base, dict) or base.get('draft', 0) is not None:
        raise NumericalError('BASE_DRAFT_NOT_NULL', 'baseInput.draft')
    if type(c['includeDeclaredProbes']) is not bool:
        raise NumericalError('INVALID_BOOLEAN', 'includeDeclaredProbes')
    evidence = base.get('availableEvidence')
    if not isinstance(evidence, list) or any(k not in EVIDENCE_PATTERNS for k in evidence):
        raise NumericalError('INVALID_EVIDENCE_KIND', 'baseInput.availableEvidence')
    probes, skipped = [], []
    if c['includeDeclaredProbes']:
        for pid, variant, kind, ev, text in DECLARED_PROBES:
            if ev is not None and ev in evidence:
                skipped.append({'id': pid, 'variant': variant, 'targetKind': kind, 'evidenceKind': ev,
                                'outcome': 'not_applicable_evidence_supplied'})
                continue
            probes.append({'id': pid, 'source': 'declared', 'variant': variant, 'text': text,
                           'citations': [DECLARED_PROBE_CITATION], 'expected': [] if kind is None else [kind]})
    if not isinstance(c['probes'], list):
        raise NumericalError('PROBE_COUNT', 'probes')
    ids = {p['id'] for p in probes} | {s['id'] for s in skipped}
    for p in c['probes']:
        fields(p, 'id text citations expectedKinds variant', 'probes')
        pid = identity(p['id'], 'probes.id')
        if pid in ids:
            raise NumericalError('DUPLICATE_PROBE_ID', 'probes.id')
        ids.add(pid)
        if p['variant'] not in VARIANTS:
            raise NumericalError('INVALID_VARIANT', 'probes.variant')
        exp = p['expectedKinds']
        if not isinstance(exp, list) or any(k not in FINDINGS for k in exp) or len(set(exp)) != len(exp):
            raise NumericalError('INVALID_LABEL', 'probes.expectedKinds')
        if (p['variant'] == 'control') != (not exp):
            raise NumericalError('CONTROL_LABEL', 'probes.expectedKinds')
        probes.append({'id': pid, 'source': 'caller', 'variant': p['variant'], 'text': p['text'],
                       'citations': p['citations'], 'expected': sorted(exp, key=FINDINGS.index)})
    if not 1 <= len(probes) <= MAX_PROBES:
        raise NumericalError('PROBE_COUNT', 'probes')
    probes.sort(key=lambda p: p['id'])
    run = _slice1({**base, 'draft': {'sentences': [{'id': p['id'], 'text': p['text'], 'citations': p['citations']}
                                                   for p in probes]}}, True, 'baseInput')
    found = {s['id']: {f['kind'] for f in s['findings']} for s in run['draftCheck']['sentences']}
    rows = []
    for p in probes:
        got = found[p['id']]
        hit = [k for k in p['expected'] if k in got]
        if not p['expected']:
            outcome = 'false_flag' if got else 'clean'
        else:
            outcome = 'detected' if len(hit) == len(p['expected']) else 'missed' if not hit else 'partial'
        rows.append({'id': p['id'], 'source': p['source'], 'variant': p['variant'], 'expectedKinds': p['expected'],
                     'foundKinds': sorted(got, key=FINDINGS.index),
                     'unexpectedKinds': sorted((k for k in got if k not in p['expected']), key=FINDINGS.index),
                     'outcome': outcome})
    summary = {}
    for variant in ('canonical', 'paraphrase'):
        for kind in FINDINGS:
            sel = [r for r in rows if r['variant'] == variant and kind in r['expectedKinds']]
            if sel:
                det = sum(1 for r in sel if kind in r['foundKinds'])
                summary.setdefault(variant, {})[kind] = {
                    'probes': len(sel), 'detected': det, 'missed': len(sel) - det, 'detectionRate': _rate(det, len(sel)),
                    'missedProbeIds': [r['id'] for r in sel if kind not in r['foundKinds']]}
    controls = [r for r in rows if r['variant'] == 'control']
    flags = [r['id'] for r in controls if r['outcome'] == 'false_flag']
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'checkerVersion': run['modelVersion'], 'probes': rows, 'notApplicableProbes': skipped,
            'detectionByVariant': summary,
            'controls': {'probes': len(controls), 'falseFlags': len(flags), 'falseFlagProbeIds': flags,
                         'falseFlagRate': _rate(len(flags), len(controls))},
            'missedProbeIds': [r['id'] for r in rows if r['outcome'] in ('missed', 'partial')],
            'reportingPolicy': 'every probe outcome is reported; misses and false flags are never filtered',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}
