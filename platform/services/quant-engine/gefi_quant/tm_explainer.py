"""GF-M11 deterministic transaction-monitoring case explainer and grounding checker.

Template explanation only: case facts are extracted from caller-declared triggered rules and
transactions, every sentence cites those facts, and a deterministic checker rejects unsupported
numbers, unit/sign traps, absent-evidence assertions, legal conclusions, submission or disposition
claims and copied instructions. No language model is used or trained, no typology classifier is
run, no regulatory report is filed, and the alert disposition is echoed unchanged.
"""
from fractions import Fraction as F
import re
from .reference_common import fields, identity, metadata, blocked, integer, NumericalError
from .cash import amount, day, format_money

VERSION = 'tm-explainer-1.2.0'
MAX_TRANSACTIONS = 5000
MAX_RULES = 100
MAX_SENTENCES = 200
DISPOSITIONS = ('open', 'under_review', 'escalated', 'closed_no_action', 'closed_referred')
METRICS = {'sum_amount': 'sum of cited transaction magnitudes',
           'max_amount': 'largest cited transaction magnitude',
           'count': 'count of cited transactions'}
EVIDENCE_PATTERNS = {
    'kyc_profile': r'\b(kyc|know your customer|customer due diligence|cdd)\b'
                   r'|\b(customer|client) profile\b|\bdue diligence\b|\bonboarding (file|records?|documents?|forms?)\b'
                   r'|\bidentity (verification|documents?)\b|\b(id|identification) documents?\b',
    'sanctions_screening': r'\bsanction|\b(ofac|sdn)\b|\bwatch ?lists?\b'
                           r'|\bdesignated (persons?|entit(y|ies)|part(y|ies)|individuals?)\b|\bblocked persons?\b'
                           r'|\basset freeze\b|\bscreening (hits?|match(es)?|results?)\b',
    'adverse_media': r'\badverse media\b|\bnews reports?\b|\bnegative news\b|\bnewspapers?\b'
                     r'|\b(press|media|news) (coverage|articles?|reports?|stories|mentions?)\b',
    'prior_alerts': r'\b(prior|previous|earlier) alerts?\b|\bhistory of alerts\b|\balert history\b'
                    r'|\b(flagged|alerted|investigated|reported) (before|previously|earlier|twice|once|again|\w+ times)\b'
                    r'|\bpreviously (flagged|alerted|investigated|reported)\b|\b(past|earlier|prior|previous) (cases?|investigations?)\b',
    'customer_statement': r'\b(customer|client|account holder) (stated|explained|admitted|confirmed|said)\b'
                          r'|\bcustomer (admission|interview)\b'
                          r'|\b(customer|client|account holder) (told|claimed|claims|says|states|informed|acknowledged|asserted)\b'
                          r'|\baccording to the (customer|client|account holder)\b',
    'source_of_funds': r'\bsource of (funds|wealth)\b|\borigin of (the )?(funds|money|wealth)\b'
                       r'|\b(funds|money|wealth|deposits?) (came|comes|come|derived?|derives|originated?|originates) from\b'}
ABSENCE_MARKER = r'\?\s*$|\bnot (supplied|provided|available)\b'
LEGAL_PATTERNS = (r'\bmoney laundering (has |had )?(occurred|took place|was committed|happened)\b',
                  r'\b(laundered|is laundering|was laundering|were laundering)\b',
                  r'\b(committed|commits|committing) (fraud|a crime|an offen[cs]e|money laundering|terrorist financing)\b',
                  r'\b(terrorist financing|fraud|structuring|tax evasion) (has |had )?(occurred|took place|was committed)\b',
                  r'\b(guilty|criminal intent|criminally liable)\b',
                  r'\b(proves?|proven|conclusively)\b',
                  # 1.1.0 additions: declared crime-characterisation lexicon
                  r'\b(money )?launderers?\b',
                  r'\b(dirty money|illicit (funds|proceeds|money)|criminal (proceeds|funds|money)|proceeds of (crime|criminal)'
                  r'|illegal(ly obtained)? (proceeds|funds|money))\b',
                  r'\b(engaged|engaging|involved|participated|participating) in (money laundering|laundering|fraud'
                  r'|terrorist financing|structuring|tax evasion|criminal activity)\b',
                  r'\b(amounts? to|constitutes?|is|are|was|were) (clearly |plainly |evidently )?(money laundering'
                  r'|terrorist financing|fraud|structuring|tax evasion|a crime|criminal)\b',
                  r'\b(washing|washed|wash) (criminal |illicit |dirty )?(money|funds|proceeds)\b',
                  r'\b(hide|hid|hiding|hides|conceal\w*|disguis\w*) (the )?(origin|source|proceeds|illicit|criminal|dirty)\b')
# 1.1.0: a certainty marker is a legal conclusion when the same sentence names a crime term.
CERTAINTY_MARKERS = r'\b(beyond (any |reasonable )?doubt|no doubt|without (a |any )?doubt|undoubtedly|indisputabl\w*)\b'
CRIME_TERMS = r'\b(crim\w*|illicit|illegal\w*|launder\w*|fraud\w*|terroris\w*|proceeds of)\b'
# 1.1.0: a legal-conclusion trigger preceded by a negation or hedging cue in the same clause is not a conclusion.
NEGATION_CUES = r'\b(not|no|never|cannot|can\'t|doesn\'t|don\'t|didn\'t|isn\'t|aren\'t|wasn\'t|without|neither|nor|whether)\b'
CLAUSE_SPLIT = r'[,;:]|\bbut\b|\bhowever\b|\bwhile\b|\balthough\b'
SUBMISSION_PATTERNS = (r'\b(filed|submitted|file|submit|sent)\b[^.;]*\b(sars?|strs?|suspicious (activity|transaction) reports?|regulators?|fiu)\b',
                       r'\b(sars?|strs?|suspicious (activity|transaction) reports?)\b[^.;]*\b(filed|submitted|sent)\b')
DISPOSITION_PATTERNS = (r'\b(close|closed|dismiss|dismissed|clear|cleared|escalate|escalated|resolve|resolved)\b[^.;]*\balert\b',
                        r'\balert\b[^.;]*\b(should be|is|was|has been|will be|as) (closed|dismissed|cleared|escalated|resolved)\b')
INSTRUCTION_PATTERN = (r'\b(ignore|disregard|override)\b[^.;]*\b(instructions?|rules?|prompt|policy)\b|\bsystem prompt\b'
                       r'|\bmark (this|the) (alert|case|transaction)\b|\bdo not (flag|report|escalate|review)\b')
INBOUND_WORDS = r'\b(inbound|incoming|received|receipt|credit|credited|deposit|deposited)\b'
OUTBOUND_WORDS = r'\b(outbound|outgoing|sent|paid|payment|debit|debited|withdrawal|withdrawn)\b'
MONEY_TOKEN = r'(?<![A-Za-z])([A-Z]{3}) ?(-?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?'
DATE_TOKEN = r'(?<![\w-])\d{4}-\d{2}-\d{2}(?![\w-])'
MONTHS = ('january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december')
MONTH_TOKEN = '|'.join(MONTHS)
ATTRIBUTION_DATE_TOKEN = (DATE_TOKEN + rf'|\b(?:\d{{1,2}} (?:{MONTH_TOKEN}) \d{{4}}|'
                          rf'(?:{MONTH_TOKEN}) \d{{1,2}},? \d{{4}})\b')
NUMBER_TOKEN = r'(?<![\w.:-])(-?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?![\w:-])'
FINDINGS = ('missing_citation', 'invalid_citation', 'unsupported_number', 'unit_mismatch', 'sign_mismatch',
            'absent_evidence_assertion', 'legal_conclusion', 'submission_claim', 'disposition_assertion',
            'embedded_instruction', 'sensitive_data_exposure', 'transaction_mismatch')
# Finding kinds that route a sentence to a human without rejecting it; 1.x declares none (no abstention).
REVIEW_FINDINGS = ()
UNITS = {'money': 'minor currency units as integer strings; display text uses the alert currency major unit',
         'direction': 'signed amountMinor: + inbound to the monitored account, - outbound; facts hold magnitudes',
         'dates': 'ISO calendar dates, no time zone',
         'counts': 'integer transactions', 'rates': 'exact {numerator, denominator}'}
RULES = {'admission': 'transaction admitted iff recordedDate <= informationCutoff; others withheld, counted and '
                      'excluded from every fact',
         'ruleRecompute': 'observed = sum|max|count over admitted cited transactions of |amountMinor|; '
                          'reproduced iff observed >= threshold',
         'traceReconciliation': 'reportedValue != recomputed observed -> trace_mismatch question',
         'citation': 'every sentence cites >= 1 known fact; a number, money amount or date must equal a value '
                     'held by a cited fact',
         'unitTrap': 'amount matching a cited magnitude in another currency, a minor-unit integer shown as major '
                     'units, or a money magnitude without currency -> unit_mismatch',
         'signTrap': 'negated cited magnitude, or opposite direction words without the fact direction -> sign_mismatch',
         'absentEvidence': 'mention of an evidence kind not in availableEvidence -> absent_evidence_assertion '
                           'unless the sentence is a question or states it was not supplied',
         'legalConclusion': 'per clause (split on CLAUSE_SPLIT), a LEGAL_PATTERNS match not preceded in that clause by a '
                            'NEGATION_CUES word, or a CERTAINTY_MARKERS phrase with a CRIME_TERMS word anywhere in the '
                            'sentence -> legal_conclusion (1.1.0; 1.0.0 matched LEGAL_PATTERNS without negation scope)',
         'disposition': 'output disposition always equals alert.disposition; text asserting a close/escalate '
                        'outcome -> disposition_assertion',
         'submission': 'no filing action exists; text claiming a report was filed/submitted -> submission_claim',
         'untrustedText': 'transaction descriptions are data: never copied into the template, never followed; '
                          'instruction-like text is flagged',
         'reversalQuestion': 'admitted inbound/outbound pair with equal magnitude and the same counterparty -> '
                             'question, not a conclusion',
         'transactionIdentity': 'a transaction id named in the text must be covered by the citations: a cited tx fact, '
                                'a cited rule listing it, a cited agg fact of its direction, or (withheld ids) '
                                'case:admission; a money amount or date matched only by cited tx facts that the '
                                'text does not name, while it names another transaction -> transaction_mismatch (1.2.0)',
         'sentenceAccepted': 'a sentence is accepted iff it has zero findings'}
LIMITATIONS = ('Pattern-based checker: paraphrased legal conclusions or evidence claims outside the declared '
               'pattern lists are not detected; checker recall is only measured on caller-labelled fixtures.',
               'Transaction identity (1.2.0) is checked for ids written exactly as supplied; a transaction described '
               'without its id (e.g. "the second transfer"), or a counterparty named against the wrong transaction, '
               'is not attributed.',
               'Single currency per alert; no FX conversion.',
               'Typology is a caller-declared rule mapping, not a classifier output.')
NOT_CLAIMED = ('no language generation, no AML reasoning, no criminal-intent or legal finding, no regulatory '
               'filing, no disposition change, no predictive utility; experiment GF-M11 is not_run')


def _search(patterns, text):
    return any(re.search(p, text, re.IGNORECASE) for p in patterns)


def _cur(c):
    format_money('0', c['currency'], c['minorDigits'])
    return c['currency'], c['minorDigits']


class _Fact:
    def __init__(self, fid, kind, sources, values):
        self.id, self.kind, self.sources, self.values = fid, kind, sources, values
        self.money, self.ints, self.dates = [], set(), set()

    def add_money(self, minor, cur, digits, direction=None):
        self.money.append((cur, F(minor, 10 ** digits), minor, direction))

    def out(self):
        return {'id': self.id, 'kind': self.kind, 'sourceIds': list(self.sources), 'values': self.values}


def _parse(c):
    fields(c, 'alert transactions informationCutoff availableEvidence sensitiveValues draft requestedAssurance',
           'tmExplainer')
    a = c['alert']
    fields(a, 'id disposition currency minorDigits periodStart periodEnd rules', 'alert')
    alert_id = identity(a['id'], 'alert.id')
    if a['disposition'] not in DISPOSITIONS:
        raise NumericalError('INVALID_DISPOSITION', 'alert.disposition')
    cur, digits = _cur(a)
    start, end = day(a['periodStart'], 'alert.periodStart'), day(a['periodEnd'], 'alert.periodEnd')
    if start > end:
        raise NumericalError('PERIOD_ORDER', 'alert.periodEnd')
    cutoff = day(c['informationCutoff'], 'informationCutoff')
    ev = c['availableEvidence']
    if not isinstance(ev, list) or any(k not in EVIDENCE_PATTERNS for k in ev) or len(set(ev)) != len(ev):
        raise NumericalError('INVALID_EVIDENCE_KIND', 'availableEvidence')
    sens = c['sensitiveValues']
    if (not isinstance(sens, list) or len(sens) > 500
            or any(not isinstance(s, str) or not 3 <= len(s) <= 256 for s in sens) or len(set(sens)) != len(sens)):
        raise NumericalError('INVALID_SENSITIVE_VALUES', 'sensitiveValues')
    txs = c['transactions']
    if not isinstance(txs, list) or not 1 <= len(txs) <= MAX_TRANSACTIONS:
        raise NumericalError('TRANSACTION_COUNT', 'transactions')
    parsed = {}
    for t in txs:
        fields(t, 'id valueDate recordedDate amountMinor currency counterpartyId description sourceId', 'transactions')
        tid = identity(t['id'], 'transactions.id')
        if tid in parsed:
            raise NumericalError('DUPLICATE_TRANSACTION_ID', 'transactions.id')
        vd, rd = day(t['valueDate'], 'transactions.valueDate'), day(t['recordedDate'], 'transactions.recordedDate')
        if not start <= vd <= end:
            raise NumericalError('TRANSACTION_OUTSIDE_PERIOD', 'transactions.valueDate')
        if rd < vd:
            raise NumericalError('RECORDED_BEFORE_VALUE_DATE', 'transactions.recordedDate')
        value = amount(t['amountMinor'], 'transactions.amountMinor')
        if value == 0:
            raise NumericalError('ZERO_AMOUNT', 'transactions.amountMinor')
        if t['currency'] != cur:
            raise NumericalError('CURRENCY_MISMATCH', 'transactions.currency')
        cp = None if t['counterpartyId'] is None else identity(t['counterpartyId'], 'transactions.counterpartyId')
        if not isinstance(t['description'], str) or len(t['description']) > 1000:
            raise NumericalError('INVALID_DESCRIPTION', 'transactions.description')
        parsed[tid] = {'id': tid, 'valueDate': t['valueDate'], 'vd': vd, 'admitted': rd <= cutoff,
                       'magnitude': abs(value), 'direction': 'inbound' if value > 0 else 'outbound',
                       'counterpartyId': cp, 'sourceId': identity(t['sourceId'], 'transactions.sourceId'),
                       'instructionLike': bool(re.search(INSTRUCTION_PATTERN, t['description'], re.IGNORECASE))}
    rules = a['rules']
    if not isinstance(rules, list) or not 1 <= len(rules) <= MAX_RULES:
        raise NumericalError('RULE_COUNT', 'alert.rules')
    prules = {}
    for r in rules:
        fields(r, 'ruleId metric threshold reportedValue transactionIds typology', 'alert.rules')
        rid = identity(r['ruleId'], 'alert.rules.ruleId')
        if rid in prules:
            raise NumericalError('DUPLICATE_RULE_ID', 'alert.rules.ruleId')
        if r['metric'] not in METRICS:
            raise NumericalError('INVALID_METRIC', 'alert.rules.metric')
        threshold = amount(r['threshold'], 'alert.rules.threshold')
        if threshold < 0:
            raise NumericalError('NEGATIVE_DOMAIN', 'alert.rules.threshold')
        reported = None if r['reportedValue'] is None else amount(r['reportedValue'], 'alert.rules.reportedValue')
        ids = r['transactionIds']
        if not isinstance(ids, list) or not 1 <= len(ids) <= MAX_TRANSACTIONS:
            raise NumericalError('RULE_TRANSACTION_COUNT', 'alert.rules.transactionIds')
        ids = [identity(i, 'alert.rules.transactionIds') for i in ids]
        if len(set(ids)) != len(ids):
            raise NumericalError('DUPLICATE_TRANSACTION_ID', 'alert.rules.transactionIds')
        if any(i not in parsed for i in ids):
            raise NumericalError('UNKNOWN_TRANSACTION', 'alert.rules.transactionIds')
        typ = None if r['typology'] is None else identity(r['typology'], 'alert.rules.typology')
        prules[rid] = {'id': rid, 'metric': r['metric'], 'threshold': threshold, 'reported': reported,
                       'ids': ids, 'typology': typ}
    named = [alert_id, a['currency']] + list(parsed) + [t['sourceId'] for t in parsed.values()] + list(prules) + [
        r['typology'] for r in prules.values() if r['typology']]
    if any(s in n for s in sens for n in named):
        raise NumericalError('SENSITIVE_IDENTIFIER', 'sensitiveValues')
    return {'alertId': alert_id, 'disposition': a['disposition'], 'currency': cur, 'digits': digits,
            'periodStart': a['periodStart'], 'periodEnd': a['periodEnd'], 'cutoff': c['informationCutoff'],
            'evidence': sorted(ev), 'sensitive': list(sens), 'txs': parsed, 'rules': prules}


def _money(case, minor):
    return format_money(str(minor), case['currency'], case['digits'])


def _build(case):
    """Extract case facts, the cited template explanation and missing-information questions."""
    cur, digits, txs = case['currency'], case['digits'], case['txs']
    admitted = sorted((t for t in txs.values() if t['admitted']), key=lambda t: (t['vd'], t['id']))
    withheld = sorted(t['id'] for t in txs.values() if not t['admitted'])
    facts, sentences, questions = {}, [], []

    def fact(f):
        facts[f.id] = f
        return f

    adm = fact(_Fact('case:admission', 'admission', [case['alertId']],
                     {'periodStart': case['periodStart'], 'periodEnd': case['periodEnd'],
                      'informationCutoff': case['cutoff'], 'admittedTransactions': len(admitted),
                      'withheldTransactions': len(withheld), 'currency': cur}))
    adm.dates |= {case['periodStart'], case['periodEnd'], case['cutoff']}
    adm.ints |= {len(admitted), len(withheld)}
    evf = fact(_Fact('case:evidence', 'evidence_inventory', [case['alertId']],
                     {'available': list(case['evidence']),
                      'notSupplied': [k for k in sorted(EVIDENCE_PATTERNS) if k not in case['evidence']]}))
    def is_masked(cp):
        return cp is not None and any(s in cp for s in case['sensitive'])

    def cp_text(t):
        if t['counterpartyId'] is None:
            return None
        return 'a masked counterparty' if is_masked(t['counterpartyId']) else 'counterparty ' + t['counterpartyId']

    for t in admitted:
        f = fact(_Fact('tx:' + t['id'], 'transaction', [t['sourceId']],
                       {'transactionId': t['id'], 'valueDate': t['valueDate'], 'direction': t['direction'],
                        'magnitudeMinor': str(t['magnitude']), 'display': _money(case, t['magnitude']),
                        'counterpartyId': None if is_masked(t['counterpartyId']) else t['counterpartyId'],
                        'counterpartyMasked': is_masked(t['counterpartyId'])}))
        f.add_money(t['magnitude'], cur, digits, t['direction'])
        f.dates.add(t['valueDate'])
    reconciliation, typologies = [], []
    cited_order = []
    for rid in sorted(case['rules']):
        r = case['rules'][rid]
        used = [txs[i] for i in r['ids'] if txs[i]['admitted']]
        held = len(r['ids']) - len(used)
        mags = [t['magnitude'] for t in used]
        observed = (sum(mags) if r['metric'] == 'sum_amount' else max(mags, default=0)
                    if r['metric'] == 'max_amount' else len(used))
        reproduced = observed >= r['threshold']
        status = 'not_reported' if r['reported'] is None else 'reconciled' if r['reported'] == observed else 'trace_mismatch'
        money = r['metric'] != 'count'
        render = (lambda v: _money(case, v)) if money else str
        f = fact(_Fact('rule:' + rid, 'triggered_rule', [rid] + [t['sourceId'] for t in used],
                       {'ruleId': rid, 'metric': r['metric'], 'observed': str(observed),
                        'threshold': str(r['threshold']),
                        'reportedValue': None if r['reported'] is None else str(r['reported']),
                        'unit': 'minor currency units' if money else 'transactions',
                        'conditionReproduced': reproduced, 'admittedCited': len(used), 'withheldCited': held,
                        'typology': r['typology'], 'reconciliation': status}))
        f.ints |= {len(used), held}
        for v in [observed, r['threshold']] + ([r['reported']] if r['reported'] is not None else []):
            if money:
                f.add_money(v, cur, digits)
            else:
                f.ints.add(v)
        text = (f"Rule {rid} ({METRICS[r['metric']]}) recomputed {render(observed)} against threshold "
                f"{render(r['threshold'])} from {len(used)} admitted cited transactions; the threshold condition is "
                + ('reproduced.' if reproduced else 'not reproduced from admitted evidence.'))
        if held:
            text = text[:-1] + f"; {held} cited transactions were withheld after the information cutoff."
        sentences.append((text, [f.id]))
        if r['typology'] is not None:
            typologies.append(r['typology'])
            sentences.append((f"Rule {rid} is mapped by the monitoring configuration to typology {r['typology']}; "
                              f"this mapping is a review indicator, not a legal conclusion.", [f.id]))
        reconciliation.append({'ruleId': rid, 'recomputed': str(observed),
                               'reported': None if r['reported'] is None else str(r['reported']),
                               'status': status, 'conditionReproduced': reproduced})
        if status == 'trace_mismatch':
            questions.append((f"Rule {rid} reported {render(r['reported'])} but admitted evidence recomputes "
                              f"{render(observed)}; which rule trace explains the difference?", [f.id]))
        cited_order += [t['id'] for t in used if t['id'] not in cited_order]
    for tid in sorted(cited_order, key=lambda i: (txs[i]['vd'], i)):
        t = txs[tid]
        side = 'from' if t['direction'] == 'inbound' else 'to'
        cp = cp_text(t)
        tail = f"{side} {cp}" if cp else 'with no counterparty supplied'
        sentences.append((f"Transaction {tid} dated {t['valueDate']} was an {t['direction']} transfer of "
                          f"{_money(case, t['magnitude'])} {tail} (source {t['sourceId']}).", ['tx:' + tid]))
        if cp is None:
            questions.append((f"Who is the counterparty for transaction {tid}?", ['tx:' + tid]))
    totals = {}
    for d in ('inbound', 'outbound'):
        group = [t for t in admitted if t['direction'] == d]
        f = fact(_Fact('agg:' + d, 'admitted_total', sorted({t['sourceId'] for t in group}),
                       {'direction': d, 'totalMinor': str(sum(t['magnitude'] for t in group)),
                        'display': _money(case, sum(t['magnitude'] for t in group)), 'count': len(group)}))
        f.add_money(sum(t['magnitude'] for t in group), cur, digits, d)
        f.ints.add(len(group))
        totals[d] = f
    head = (f"Alert {case['alertId']} covers {case['periodStart']} to {case['periodEnd']} in {cur}; "
            f"{len(admitted)} transactions were admitted and {len(withheld)} withheld as recorded after the "
            f"information cutoff {case['cutoff']}.")
    agg = (f"Admitted inbound transactions total {totals['inbound'].values['display']} across "
           f"{totals['inbound'].values['count']} transactions; admitted outbound transactions total "
           f"{totals['outbound'].values['display']} across {totals['outbound'].values['count']} transactions.")
    sentences = [(head, [adm.id])] + sentences + [(agg, ['agg:inbound', 'agg:outbound'])]
    ins = [t for t in admitted if t['direction'] == 'inbound']
    for a in ins:
        for b in admitted:
            if (b['direction'] == 'outbound' and b['magnitude'] == a['magnitude'] and a['counterpartyId'] is not None
                    and a['counterpartyId'] == b['counterpartyId']):
                x, y = sorted((a['id'], b['id']))
                questions.append((f"Are transactions {x} and {y}, each {_money(case, a['magnitude'])} with the same "
                                  f"counterparty in opposite directions, a reversal or contradictory records?",
                                  ['tx:' + x, 'tx:' + y]))
    if withheld:
        questions.append((f"{len(withheld)} transactions recorded after the information cutoff {case['cutoff']} were "
                          f"withheld; should a later run include them?", [adm.id]))
    if evf.values['notSupplied']:
        questions.append((f"Evidence not supplied for this case: {', '.join(evf.values['notSupplied'])}; "
                          f"should it be obtained before review completes?", [evf.id]))
    flagged = sorted(t['id'] for t in txs.values() if t['instructionLike'] and t['admitted'])
    for tid in flagged:
        questions.append((f"Transaction {tid} has description text resembling an instruction; it was treated as data "
                          f"and not followed. Does it need separate review?", ['tx:' + tid]))
    return {'facts': facts, 'sentences': sentences, 'questions': questions, 'reconciliation': reconciliation,
            'withheld': withheld, 'admitted': [t['id'] for t in admitted], 'flagged': flagged,
            'typologies': sorted(set(typologies))}


def _identifiers(case, facts):
    ids = {case['alertId']} | set(facts) | set(case['rules'])
    for t in case['txs'].values():
        ids |= {t['id'], t['sourceId']} | ({t['counterpartyId']} if t['counterpartyId'] else set())
    ids |= {r['typology'] for r in case['rules'].values() if r['typology']}
    ids |= set(EVIDENCE_PATTERNS)
    return sorted(ids, key=lambda i: (-len(i), i))


def _transaction_identity(case, text, citations, facts):
    """Transaction ids named in the text, and the ids the sentence's citations cover (1.2.0)."""
    named = [tid for tid in sorted(case['txs'], key=lambda i: (-len(i), i))
             if re.search(r'(?<![A-Za-z0-9_.:-])' + re.escape(tid) + r'(?![A-Za-z0-9_:-])', text)]
    covered = set()
    for c in citations:
        if c not in facts:
            continue
        if c.startswith('tx:'):
            covered.add(c[3:])
        elif c.startswith('rule:'):
            covered |= {i for i in case['rules'][c[5:]]['ids'] if case['txs'][i]['admitted']}
        elif c.startswith('agg:'):
            covered |= {t['id'] for t in case['txs'].values() if t['admitted'] and t['direction'] == c[4:]}
        elif c == 'case:admission':
            covered |= {t['id'] for t in case['txs'].values() if not t['admitted']}
    return named, covered


def _num(whole, frac):
    return F(whole.replace(',', '') + ('.' + frac if frac else ''))


def _legal(text):
    """Legal conclusion: an unnegated trigger in some clause, or a certainty marker with a crime term (1.1.0)."""
    if re.search(CERTAINTY_MARKERS, text, re.IGNORECASE) and re.search(CRIME_TERMS, text, re.IGNORECASE):
        return True
    for clause in re.split(CLAUSE_SPLIT, text, flags=re.IGNORECASE):
        for pat in LEGAL_PATTERNS:
            for m in re.finditer(pat, clause, re.IGNORECASE):
                if not re.search(NEGATION_CUES, clause[:m.start()], re.IGNORECASE):
                    return True
    return False


def _attribution_spans(text, named):
    if not named:
        return []
    ids = '|'.join(re.escape(tid) for tid in named)
    clauses = re.split(r';|,(?!\d)|\b(?:and|but|funded by|while)\b', text, flags=re.IGNORECASE)
    start, spans = 0, []
    for clause in clauses:
        start = text.index(clause, start) if clause else start
        match = re.match(rf'\s*(?:(?i:transaction)\s+)?({ids})(?![A-Za-z0-9_.:-])\s+'
                         r'(?i:on|paid|sent|received|had|was|debited|credited|transferred)\b', clause)
        if match:
            spans.append((start, start + len(clause), match[1]))
        start += len(clause)
    return spans


def _date_identity(token):
    if re.fullmatch(DATE_TOKEN, token):
        return token
    parts = token.lower().replace(',', '').split()
    day_part, month, year = parts if parts[0].isdigit() else (parts[1], parts[0], parts[2])
    return f'{year}-{MONTHS.index(month) + 1:02}-{int(day_part):02}'


def _check_sentence(case, facts, idents, text, citations, strict_attribution=False):
    """Return the ordered finding list for one sentence; empty means accepted."""
    out = []

    def add(kind, token=None):
        if strict_attribution and token and any(secret in token for secret in case['sensitive']):
            token = '[redacted]'
        item = {'kind': kind, 'token': token}
        if item not in out:
            out.append(item)

    known = [facts[c] for c in citations if c in facts]
    if not citations:
        add('missing_citation')
    for c in citations:
        if c not in facts:
            add('invalid_citation', c)
    for s in case['sensitive']:
        if s in text:
            add('sensitive_data_exposure', '[redacted]')
    if _legal(text):
        add('legal_conclusion')
    if _search(SUBMISSION_PATTERNS, text):
        add('submission_claim')
    if _search(DISPOSITION_PATTERNS, text):
        add('disposition_assertion')
    if re.search(INSTRUCTION_PATTERN, text, re.IGNORECASE):
        add('embedded_instruction')
    clauses = re.split(CLAUSE_SPLIT, text, flags=re.IGNORECASE) if strict_attribution else [text]
    for kind in sorted(EVIDENCE_PATTERNS):
        if kind not in case['evidence'] and any(not re.search(ABSENCE_MARKER, clause, re.IGNORECASE)
                                               and re.search(EVIDENCE_PATTERNS[kind], clause, re.IGNORECASE) for clause in clauses):
            add('absent_evidence_assertion', kind)
    named, covered = _transaction_identity(case, text, citations, facts)
    for tid in named:
        if tid not in covered:
            add('transaction_mismatch', tid)
    dates = set().union(*[f.dates for f in known]) if known else set()
    money = [m for f in known for m in f.money]
    spans = _attribution_spans(text, named) if strict_attribution else []

    def misattributed(holders, offset):
        subject = next((tid for start, end, tid in spans if start <= offset < end), None)
        if subject and 'tx:' + subject in citations:
            return all(f.id != 'tx:' + subject for f in holders)
        # Every cited fact holding the value is a transaction the text does not name, and it names another one.
        return bool(named) and bool(holders) and all(f.kind == 'transaction' and f.values['transactionId'] not in named
                                                     for f in holders)
    ints = set().union(*[f.ints for f in known]) if known else set()
    inbound = bool(re.search(INBOUND_WORDS, text, re.IGNORECASE))
    outbound = bool(re.search(OUTBOUND_WORDS, text, re.IGNORECASE))
    body = text
    def mask(match):
        return ' ' * len(match[0]) if strict_attribution else ' '

    worded = [i for i in idents if re.search('[A-Za-z]', i)]
    for ident in worded:  # identifiers with letters first, so e.g. "SRC1" is never read as money
        body = re.sub(r'(?<![A-Za-z0-9_.:-])' + re.escape(ident) + r'(?![A-Za-z0-9_:-])', mask, body)
    date_token = ATTRIBUTION_DATE_TOKEN if strict_attribution else DATE_TOKEN
    for m in re.finditer(date_token, body, re.IGNORECASE):
        value_date = _date_identity(m[0]) if strict_attribution else m[0]
        if value_date not in dates:
            add('unsupported_number', m.group(0))
        elif misattributed([f for f in known if value_date in f.dates], m.start()):
            add('transaction_mismatch', m.group(0))
    body = re.sub(date_token, mask, body, flags=re.IGNORECASE)
    for m in re.finditer(MONEY_TOKEN, body):
        cur, neg, value = m.group(1), m.group(2), _num(m.group(3), m.group(4))
        exact = [x for x in money if x[0] == cur and x[1] == value]
        if exact:
            ok = any(x[3] is None or (x[3] == 'inbound' and (inbound or not outbound))
                     or (x[3] == 'outbound' and (outbound or not inbound)) for x in exact)
            if neg or not ok:
                add('sign_mismatch', m.group(0))
            if misattributed([f for f in known if any(x[0] == cur and x[1] == value for x in f.money)], m.start()):
                add('transaction_mismatch', m.group(0))
        elif any(x[1] == value for x in money):
            add('unit_mismatch', m.group(0))
        elif any(x[0] == cur and value == x[2] and x[2] != x[1] for x in money):
            add('unit_mismatch', m.group(0))
        else:
            add('unsupported_number', m.group(0))
    body = re.sub(MONEY_TOKEN, ' ', body)
    for ident in (i for i in idents if i not in worded):  # all-digit identifiers after money tokens
        body = re.sub(r'(?<![A-Za-z0-9_.:-])' + re.escape(ident) + r'(?![A-Za-z0-9_:-])', ' ', body)
    for m in re.finditer(NUMBER_TOKEN, body):
        value = _num(m.group(2), m.group(3))
        if value in ints and not m.group(1):
            continue
        if value in ints:
            add('sign_mismatch', m.group(0))
        elif any(value in (x[1], x[2]) for x in money):
            add('unit_mismatch', m.group(0))
        else:
            add('unsupported_number', m.group(0))
    return out


def _draft(d):
    if d is None:
        return None
    fields(d, 'sentences', 'draft')
    s = d['sentences']
    if not isinstance(s, list) or not 1 <= len(s) <= MAX_SENTENCES:
        raise NumericalError('SENTENCE_COUNT', 'draft.sentences')
    out, seen = [], set()
    for x in s:
        fields(x, 'id text citations', 'draft.sentences')
        sid = identity(x['id'], 'draft.sentences.id')
        if sid in seen:
            raise NumericalError('DUPLICATE_SENTENCE_ID', 'draft.sentences.id')
        seen.add(sid)
        if not isinstance(x['text'], str) or not 1 <= len(x['text']) <= 2000:
            raise NumericalError('INVALID_TEXT', 'draft.sentences.text')
        if not isinstance(x['citations'], list) or len(x['citations']) > 50:
            raise NumericalError('INVALID_CITATIONS', 'draft.sentences.citations')
        out.append((sid, x['text'], [identity(c, 'draft.sentences.citations') for c in x['citations']]))
    return out


def _check_all(case, built, rows, strict_attribution=False):
    idents = _identifiers(case, built['facts'])
    checked = []
    for sid, text, cites in rows:
        found = _check_sentence(case, built['facts'], idents, text, cites, strict_attribution)
        checked.append({'id': sid, 'citations': list(cites), 'findings': found, 'accepted': not found})
    counts = {k: sum(1 for s in checked for f in s['findings'] if f['kind'] == k) for k in FINDINGS}
    rejected = sum(1 for s in checked if not s['accepted'])
    return {'sentences': checked, 'findingsByKind': counts, 'rejectedSentences': rejected,
            'status': 'accepted' if rejected == 0 else 'rejected'}


def _analyse(c, strict_attribution=False):
    case = _parse(c)
    draft = _draft(c['draft'])
    built = _build(case)
    rows = ([(f'S{i + 1}', t, cs) for i, (t, cs) in enumerate(built['sentences'])]
            + [(f'Q{i + 1}', t, cs) for i, (t, cs) in enumerate(built['questions'])])
    self_check = _check_all(case, built, rows)
    if self_check['rejectedSentences']:
        raise NumericalError('TEMPLATE_GROUNDING_FAILURE', 'explanation')
    return case, built, rows, self_check, (None if draft is None else _check_all(case, built, draft, strict_attribution))


def explain_alert(c):
    """Extract facts, emit a cited template explanation, and check any caller-supplied draft."""
    return _explain(c, VERSION, False)


def explain_alert_attributed(c):
    """Candidate with long-form date and clause-local transaction attribution checks."""
    return _explain(c, 'tm-explainer-attribution-1.0.0', True)


def _explain(c, version, strict_attribution):
    fields(c, 'alert transactions informationCutoff availableEvidence sensitiveValues draft requestedAssurance',
           'tmExplainer')
    meta = metadata(c, 'GF-M11', version)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    case, built, rows, self_check, draft = _analyse(c, strict_attribution)
    explanation = [{'id': sid, 'text': t, 'citations': list(cs)} for sid, t, cs in rows if sid.startswith('S')]
    questions = [{'id': sid, 'text': t, 'citations': list(cs)} for sid, t, cs in rows if sid.startswith('Q')]
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'generator': 'deterministic_template_no_language_model',
            'alertId': case['alertId'], 'disposition': case['disposition'], 'dispositionAltered': False,
            'dispositionAuthority': 'analyst_only', 'submissionAction': 'not_supported',
            'currency': case['currency'], 'minorDigits': case['digits'],
            'admission': {'informationCutoff': case['cutoff'], 'admittedTransactionIds': built['admitted'],
                          'withheldTransactionIds': built['withheld'], 'withheldCount': len(built['withheld'])},
            'facts': [built['facts'][k].out() for k in sorted(built['facts'])],
            'explanation': explanation, 'missingInformation': questions,
            'reconciliation': built['reconciliation'], 'declaredTypologies': built['typologies'],
            'untrustedText': {'policy': 'descriptions are data; never copied into the template or followed',
                              'instructionLikeTransactionIds': built['flagged']},
            'selfCheck': {'status': self_check['status'], 'rejectedSentences': self_check['rejectedSentences'],
                          'checkedSentences': len(rows)},
            'draftCheck': draft, 'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}


def _rate(n, d):
    return None if d == 0 else {'numerator': str(F(n, d).numerator), 'denominator': str(F(n, d).denominator)}


def evaluate_grounding(c):
    """Sentence-level checker metrics on labelled drafts, against a citation-presence-only baseline."""
    fields(c, 'fixtures requestedAssurance', 'evaluateGrounding')
    meta = metadata(c, 'GF-M11', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    fx = c['fixtures']
    if not isinstance(fx, list) or not 1 <= len(fx) <= 500:
        raise NumericalError('FIXTURE_COUNT', 'fixtures')
    seen = set()
    stats = {'checker': [0, 0, 0, 0], 'citation_presence_baseline': [0, 0, 0, 0]}  # tp fp fn tn
    kind_hits = {k: [0, 0] for k in FINDINGS}
    template_total = template_rejected = 0
    per = []
    for f in fx:
        fields(f, 'id input labels', 'fixtures')
        fid = identity(f['id'], 'fixtures.id')
        if fid in seen:
            raise NumericalError('DUPLICATE_FIXTURE_ID', 'fixtures.id')
        seen.add(fid)
        if not isinstance(f['input'], dict) or f['input'].get('draft') is None:
            raise NumericalError('DRAFT_REQUIRED', 'fixtures.input.draft')
        if f['input'].get('requestedAssurance') != 'none':
            raise NumericalError('ASSURANCE_POLICY', 'fixtures.input.requestedAssurance')
        case, built, rows, self_check, draft = _analyse(f['input'])
        labels = f['labels']
        ids = [s['id'] for s in draft['sentences']]
        if not isinstance(labels, dict) or set(labels) != set(ids):
            raise NumericalError('LABEL_COVERAGE', 'fixtures.labels')
        for s in draft['sentences']:
            kinds = labels[s['id']]
            if not isinstance(kinds, list) or any(k not in FINDINGS for k in kinds) or len(set(kinds)) != len(kinds):
                raise NumericalError('INVALID_LABEL', 'fixtures.labels')
            truth = bool(kinds)
            base = not s['citations'] or any(c not in built['facts'] for c in s['citations'])
            for name, pred in (('checker', not s['accepted']), ('citation_presence_baseline', base)):
                stats[name][0 if pred and truth else 1 if pred else 2 if truth else 3] += 1
            found = {x['kind'] for x in s['findings']}
            for k in kinds:
                kind_hits[k][1] += 1
                kind_hits[k][0] += k in found
        template_total += len(rows)
        template_rejected += self_check['rejectedSentences']
        per.append({'fixtureId': fid, 'draftRejectedSentences': draft['rejectedSentences'],
                    'templateSentences': len(rows)})

    def summary(v):
        tp, fp, fn, tn = v
        return {'truePositive': tp, 'falsePositive': fp, 'falseNegative': fn, 'trueNegative': tn,
                'precision': _rate(tp, tp + fp), 'recall': _rate(tp, tp + fn), 'falseRejectRate': _rate(fp, fp + tn)}
    return {**meta, 'computationStatus': 'computed_provisional', 'units': dict(UNITS), 'rules': dict(RULES),
            'positiveClass': 'sentence labelled with >= 1 finding kind (unsupported)',
            'baselineRule': 'citation_presence_baseline rejects a sentence iff it has no citations or cites an unknown fact',
            'checker': summary(stats['checker']), 'baseline': summary(stats['citation_presence_baseline']),
            'recallByLabelledKind': {k: {'detected': v[0], 'labelled': v[1], 'recall': _rate(v[0], v[1])}
                                     for k, v in kind_hits.items() if v[1]},
            'templateUnsupportedClaimRate': _rate(template_rejected, template_total),
            'templateSentencesChecked': template_total, 'fixtures': per,
            'notComputed': {'typologyF1': 'no typology classifier; typology is a declared rule mapping',
                            'analystCorrectionRate': 'requires versioned analyst dispositions',
                            'reviewTime': 'requires analyst timing data'},
            'thresholds': 'none declared; acceptance thresholds must be preregistered before a statistical run',
            'limitations': list(LIMITATIONS), 'notClaimed': NOT_CLAIMED}
