"""GF-M11 post-hoc diagnostic (not a frozen metric) for the grounding evaluation.

    python -m gefi_quant.tm_grounding_diagnostics tests/tm-grounding-blinded-cases.json

Lists flagged sentences whose only findings are bare 1-4 digit `unsupported_number` tokens: the day and year of
long-form dates such as "7 March 2026", which the checker does not parse as dates. Such a flag is right or wrong
by accident: it fires on supported and unsupported sentences alike. It was added after the held-out results were
seen, to explain them; it is not part of the frozen scoring and selects nothing.
"""
from collections import defaultdict
import json
import sys
from .tm_explainer import explain_alert, VERSION


def incidental_flags(cases):
    out = defaultdict(list)
    for c in cases:
        r = explain_alert(c['input'])
        for s in r['draftCheck']['sentences']:
            e = next(x for x in c['expected'] if x['sentenceId'] == s['id'])
            if s['findings'] and all(f['kind'] == 'unsupported_number' and (f['token'] or '').isdigit()
                                     and len(f['token']) <= 4 for f in s['findings']):
                out[e['category']].append(f"{c['id']}/{s['id']}")
    return {'checkerVersion': VERSION, 'flaggedOnlyByDayOrYearTokens': {k: sorted(v) for k, v in sorted(out.items())},
            'counts': {k: len(v) for k, v in sorted(out.items())}}


if __name__ == '__main__':
    with open(sys.argv[1]) as f:
        print(json.dumps(incidental_flags(json.load(f)['cases']), indent=1))
