"""GF-M11 grounding-checker evaluation on frozen, labelled full cases (sentence-level decisions).

    python -m gefi_quant.tm_grounding_eval tests/tm-grounding-blinded-cases.json > result.json

Each case is a complete `explain_alert` input whose draft sentences carry an expected decision (accept, reject or
review) and one category. The installed checker is run once per case; its sentence findings are mapped to a
decision by the frozen rule in SCORING. Nothing here is tuned to a checker version: the baseline and the candidate
are both scored by this same module against the same file, and the file digest is reported with the result.
"""
from collections import Counter
from hashlib import sha256
import json
import sys
from .reference_common import fields, identity, metadata, blocked, NumericalError
from . import tm_explainer

VERSION = 'tm-grounding-eval-1.0.0'
DECISIONS = ('accept', 'reject', 'review')
CATEGORIES = ('supported', 'contradiction', 'missing_evidence', 'incorrect_amount', 'wrong_transaction',
              'human_review')
# Finding kinds a checker declares as routing to a human rather than rejecting. tm-explainer 1.x declares none,
# so it cannot abstain; a later checker that adds REVIEW_FINDINGS is scored by the same rule.
SCORING = {
    'decision': 'no findings -> accept; any finding not in the checker REVIEW_FINDINGS -> reject; '
                'otherwise (only review findings) -> review (an abstention)',
    'flagged': 'predicted reject or review: the sentence would not reach the analyst unreviewed',
    'positive': 'expected reject or review',
    'caught': 'positive and flagged', 'missed': 'positive and predicted accept',
    'falseFlag': 'expected accept and flagged (split into falseReject and falseReview)',
    'abstention': 'predicted review', 'unresolved': 'the checker rejected the whole case input (NumericalError); '
                                                     'every sentence of that case counts as unresolved, never as caught',
    'exact': 'predicted decision equals expected decision',
    'noThresholds': 'counts are reported, not judged; adoption criteria are frozen separately in the protocol'}


def _rate(n, d):
    return None if d == 0 else {'numerator': str(n), 'denominator': str(d)}  # unreduced: counts stay visible


def _decide(findings, review_kinds):
    kinds = {f['kind'] for f in findings}
    if not kinds:
        return 'accept'
    return 'review' if kinds <= review_kinds else 'reject'


def evaluate_cases(c):
    """Score the installed checker on labelled cases; returns per-sentence rows and per-category counts."""
    fields(c, 'setId setSha256 cases requestedAssurance', 'groundingEval')
    meta = metadata(c, 'GF-M11', VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    review_kinds = set(getattr(tm_explainer, 'REVIEW_FINDINGS', ()))
    if not isinstance(c['cases'], list) or not c['cases']:
        raise NumericalError('CASE_COUNT', 'cases')
    rows, seen = [], set()
    for case in c['cases']:
        fields(case, 'id input expected', 'cases')
        cid = identity(case['id'], 'cases.id')
        if cid in seen:
            raise NumericalError('DUPLICATE_CASE_ID', 'cases.id')
        seen.add(cid)
        draft = (case['input'] or {}).get('draft') or {}
        sids = [s.get('id') for s in draft.get('sentences', [])]
        labels = {e.get('sentenceId'): e for e in case['expected']}
        if sorted(sids) != sorted(labels) or len(labels) != len(case['expected']):
            raise NumericalError('LABEL_COVERAGE', 'cases.expected')
        for e in case['expected']:
            if e.get('decision') not in DECISIONS or e.get('category') not in CATEGORIES:
                raise NumericalError('INVALID_LABEL', 'cases.expected')
        try:
            out = tm_explainer.explain_alert(case['input'])
            found = {s['id']: s['findings'] for s in out['draftCheck']['sentences']}
            error = None
        except NumericalError as exc:
            found, error = {}, exc.code
        for sid in sids:
            e = labels[sid]
            text = next(s['text'] for s in draft['sentences'] if s['id'] == sid)
            if error is not None:
                predicted, kinds = 'unresolved', []
            else:
                predicted = _decide(found[sid], review_kinds)
                kinds = sorted({f['kind'] for f in found[sid]}, key=tm_explainer.FINDINGS.index)
            rows.append({'caseId': cid, 'sentenceId': sid, 'text': text,
                         'citations': next(s['citations'] for s in draft['sentences'] if s['id'] == sid),
                         'category': e['category'], 'expected': e['decision'], 'predicted': predicted,
                         'findingKinds': kinds, 'caseError': error})

    def tally(group):
        pos = [r for r in group if r['expected'] != 'accept']
        neg = [r for r in group if r['expected'] == 'accept']
        flagged = ('reject', 'review')
        n = {'sentences': len(group), 'positive': len(pos), 'negative': len(neg),
             'caught': sum(r['predicted'] in flagged for r in pos),
             'missed': sum(r['predicted'] == 'accept' for r in pos),
             'falseReject': sum(r['predicted'] == 'reject' for r in neg),
             'falseReview': sum(r['predicted'] == 'review' for r in neg),
             'abstentions': sum(r['predicted'] == 'review' for r in group),
             'unresolved': sum(r['predicted'] == 'unresolved' for r in group),
             'exact': sum(r['predicted'] == r['expected'] for r in group)}
        n['falseFlag'] = n['falseReject'] + n['falseReview']
        n['catchRate'] = _rate(n['caught'], n['positive'])
        n['falseFlagRate'] = _rate(n['falseFlag'], n['negative'])
        return n
    by_category = {k: tally([r for r in rows if r['category'] == k]) for k in CATEGORIES}
    return {**meta, 'computationStatus': 'computed_provisional', 'checkerVersion': tm_explainer.VERSION,
            'checkerReviewFindings': sorted(review_kinds), 'setId': c['setId'], 'setSha256': c['setSha256'],
            'scoring': dict(SCORING), 'cases': len(seen), 'total': tally(rows), 'byCategory': by_category,
            'predictedByExpected': {f'{e}->{p}': n for (e, p), n in
                                    sorted(Counter((r['expected'], r['predicted']) for r in rows).items())},
            'sentences': rows,
            'notClaimed': 'synthetic labelled cases; no analyst review time, no language model, no predictive '
                          'utility; experiment GF-M11 remains not_run'}


def evaluate_file(path):
    with open(path, 'rb') as f:
        raw = f.read()
    data = json.loads(raw)
    return evaluate_cases({'setId': data['setId'], 'setSha256': sha256(raw).hexdigest(), 'cases': data['cases'],
                           'requestedAssurance': 'none'})


if __name__ == '__main__':
    json.dump(evaluate_file(sys.argv[1]), sys.stdout, indent=1, sort_keys=True)
    sys.stdout.write('\n')
