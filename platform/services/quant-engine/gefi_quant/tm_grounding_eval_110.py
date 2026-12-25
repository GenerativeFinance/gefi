"""GF-M11 grounding evaluation 1.1.0: a declared sensitive value is not repeated in the result.

1.0.0 returns every draft sentence and citation as supplied, also when the checker reports sensitive_data_exposure for it.
The 1.0.0 function is called unchanged, so every decision and count is the same.
"""
from __future__ import annotations

from .tm_grounding_eval import evaluate_cases

VERSION = 'tm-grounding-eval-1.1.0'
MASK = '[redacted]'


def _masked(text, secrets):
    """The text with every character that belongs to a secret removed; adjoining removals become one mask."""
    hidden = [False] * len(text)
    for secret in secrets:
        at = text.find(secret)
        while at >= 0:
            hidden[at:at + len(secret)] = [True] * len(secret)
            at = text.find(secret, at + 1)
    return ''.join(MASK if hide and not hidden[i - 1:i] == [True] else '' if hide else ch
                   for i, (ch, hide) in enumerate(zip(text, hidden)))


def evaluate_cases_110(c):
    out = {**evaluate_cases(c), 'modelVersion': VERSION}
    if out['computationStatus'] == 'blocked':
        return out
    listed = {case['id']: (case['input'] or {}).get('sensitiveValues') for case in c['cases']}
    rows = []
    for row in out['sentences']:
        secrets = listed[row['caseId']]
        if not isinstance(secrets, list) or not all(isinstance(s, str) and s for s in secrets):
            text, citations = MASK, []  # What to hide is unknown, so nothing is shown.
        else:
            text = _masked(row['text'], secrets)
            citations = [MASK if any(s in cited for s in secrets) else cited for cited in row['citations']]
        rows.append({**row, 'text': text, 'citations': citations})
    return {**out, 'sentences': rows}
