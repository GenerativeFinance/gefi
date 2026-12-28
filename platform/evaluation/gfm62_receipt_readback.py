"""Read-only GF-M62 retained-receipt readback (fx-triangular-cycle-1.0.0).

Reads back the VALUES recorded in the two retained GF-M62 receipts and compares every one of them with an
independent exact-rational recomputation from the recorded inputs:

* services/quant-engine/tests/reference_studies/fx-triangular-2026-12-04-observed.json (frozen study, 7 cases)
* services/quant-engine/tests/reference_studies/fx-declaration-2026-12-07/observed-scenarios.json (9 scenarios)

It never imports gefi_quant, never runs the producer, and never writes to a receipt, protocol or pinned output.
The receipts are first checked byte-for-byte against the digests already pinned by the closed declaration and the
fx-declaration-2026-12-07 manifest. A mismatch is reported, never repaired: a behaviour correction would need an
owner-approved successor producer version.

Scope: synthetic numerical receipt conformance only. Empirical GF-M62 stays not_run; nothing here is a permitted
quote, an authorized execution or a realized opportunity.
"""
import ast
from copy import deepcopy
from fractions import Fraction as F
import hashlib
from itertools import permutations
import json
from pathlib import Path
import platform
import subprocess
import sys

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent
QUANT = PLATFORM / 'services/quant-engine'
STUDIES = QUANT / 'tests/reference_studies'
PATHS = {
    'declaration': QUANT / 'declarations/fx-triangular-cycle-1.0.0.json',
    'manifest': STUDIES / 'fx-declaration-2026-12-07/manifest.json',
    'study': STUDIES / 'fx-triangular-2026-12-04-observed.json',
    'inputs': STUDIES / 'fx-triangular-2026-12-04-inputs.json',
    'scenarios': STUDIES / 'fx-declaration-2026-12-07/observed-scenarios.json',
}
RESULT = HERE / 'results/gfm62-receipt-readback/readback.json'
FORMAT = 'gfm62-receipt-readback-v1'
SCOPE = 'synthetic_numerical_receipt_conformance_only_empirical_not_run'
VERSION = 'fx-triangular-cycle-1.0.0'
BPS = F(10000)
UNMARKED = 'not_marked_requires_separate_quote'
PARTIAL_KEYS = {'id', 'finalStartCurrencyAmount', 'residualInventory', 'startCurrencyPnLExcludingResidual',
                'residualValuation'}
EXACT_FIELDS = (('grossFactorAfterFees', 'gross'), ('netBps', 'net'), ('limitingStartNotional', 'limit'),
                ('executedStartNotional', 'executed'), ('finalAmount', 'final'), ('netPnLStartCurrency', 'pnl'))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def rel(path):
    return path.relative_to(PLATFORM).as_posix()


def load_blobs():
    return {name: path.read_bytes() for name, path in PATHS.items()}


class ReadbackError(ValueError):
    """A recorded value outside the declared domain (e.g. a malformed exact number)."""


# ---------------------------------------------------------------- independent recomputation (no producer code)

def domain_refusal(data):
    """The declared refusal an input must produce, or None. Only the conditions the receipts exercise."""
    if data.get('requestedAssurance') == 'proof_required':
        return 'UNSUPPORTED_CAPABILITY'
    for q in data['quotes']:
        if not (F(q['bid']) > 0 and F(q['ask']) > 0 and F(q['bidSize']) >= 0 and F(q['askSize']) >= 0
                and 0 <= F(q['feeBps']) < BPS):
            return 'QUOTE_DOMAIN'
        if F(q['bid']) > F(q['ask']):
            return 'CROSSED_QUOTE'
    if any(q['timestampMs'] > data['asOfTimestampMs'] for q in data['quotes']):
        return 'QUOTE_AFTER_AS_OF'
    return None


def executable_leg(quote, source, target):
    """Executable side of one conversion. Selling base: bid * (1 - fee), bounded by bidSize of base input.
    Buying base: (1 - fee) / ask, bounded by askSize of base bought BEFORE the output fee (input askSize * ask)."""
    fee = F(quote['feeBps']) / BPS
    if (quote['base'], quote['quote']) == (source, target):
        return {'side': 'sell_base_at_bid', 'rate': F(quote['bid']) * (1 - fee), 'inputBound': F(quote['bidSize'])}
    if (quote['base'], quote['quote']) == (target, source):
        return {'side': 'buy_base_at_ask', 'rate': (1 - fee) / F(quote['ask']),
                'inputBound': F(quote['askSize']) * F(quote['ask'])}
    raise ReadbackError(f'quote {quote["id"]} does not quote {source}/{target}')


def recompute(data):
    """{'refusal': code} or {'cycles': {path: expected}, 'opportunityCount', 'staleRejectionCount'}."""
    refusal = domain_refusal(data)
    if refusal:
        return {'refusal': refusal}
    pairs = {frozenset((q['base'], q['quote'])): q for q in data['quotes']}
    start_ccy, start = data['startCurrency'], F(data['startAmount'])
    now, latency, max_age = data['asOfTimestampMs'], data['latencyMs'], data['maxQuoteAgeMs']
    threshold = F(data['minNetBps'])
    others = sorted({c for q in data['quotes'] for c in (q['base'], q['quote'])} - {start_ccy})
    cycles = {}
    for a, b in permutations(others, 2):
        path = (start_ccy, a, b, start_ccy)
        hops = list(zip(path, path[1:]))
        # Only quoted pairs: an absent pair is never synthesised from crosses or reciprocals.
        if any(frozenset(h) not in pairs for h in hops):
            continue
        legs = [dict(executable_leg(pairs[frozenset(h)], *h), quote=pairs[frozenset(h)], src=h[0], dst=h[1]) for h in hops]
        gross, to_start, limit = F(1), F(1), None
        for leg in legs:
            bound = leg['inputBound'] / to_start
            limit = bound if limit is None else min(limit, bound)
            to_start *= leg['rate']
            gross *= leg['rate']
        executed = min(start, limit)

        def chain(amount, fills=(1, 1, 1)):
            rows, residual = [], {}
            for leg, fill in zip(legs, fills):
                used = amount * F(fill)
                if used != amount:
                    residual[leg['src']] = residual.get(leg['src'], 0) + amount - used
                rows.append({'from': leg['src'], 'to': leg['dst'], 'quoteId': leg['quote']['id'], 'side': leg['side'],
                             'inputAmount': used, 'outputAmount': used * leg['rate']})
                amount = used * leg['rate']
            return amount, rows, residual

        final, rows, _ = chain(executed)
        ages = [now + latency - leg['quote']['timestampMs'] for leg in legs]
        stale = [leg['quote']['id'] for leg, age in zip(legs, ages) if age > max_age]  # age == max is fresh
        net = (gross - 1) * BPS
        status = ('rejected_stale_quote' if stale else
                  'opportunity' if net > threshold and executed > 0 else 'no_opportunity')
        partials = []
        for scenario in data['partialFillScenarios']:
            value, _, residual = chain(executed, [F(f) for f in scenario['legFillFractions']])
            partials.append({'id': scenario['id'], 'final': value, 'pnl': value - executed, 'residual': residual})
        sensitivity = []
        for extra in data['latencyScenariosMs']:
            late = [leg['quote']['id'] for leg in legs if now + extra - leg['quote']['timestampMs'] > max_age]
            sensitivity.append({'latencyMs': extra, 'staleQuoteIds': late, 'eligible': not late})
        cycles[path] = {'rows': rows, 'gross': gross, 'net': net, 'limit': limit, 'executed': executed,
                        'final': final, 'pnl': final - executed, 'ages': ages, 'stale': stale, 'status': status,
                        'partials': partials, 'sensitivity': sensitivity}
    if not cycles:
        return {'refusal': 'NO_SUPPORTED_CYCLE'}
    statuses = [c['status'] for c in cycles.values()]
    return {'cycles': cycles, 'opportunityCount': statuses.count('opportunity'),
            'staleRejectionCount': statuses.count('rejected_stale_quote')}


# ---------------------------------------------------------------- comparison

class Tally:
    def __init__(self):
        self.compared = 0
        self.mismatches = []
        self.by_kind = {}

    def check(self, kind, where, recorded, expected):
        self.compared += 1
        self.by_kind.setdefault(kind, [0, 0])[0] += 1
        if recorded != expected:
            self.by_kind[kind][1] += 1
            self.mismatches.append({'kind': kind, 'at': where, 'recorded': _show(recorded), 'expected': _show(expected)})


def _show(value):
    if isinstance(value, F):
        return f'{value.numerator}/{value.denominator}'
    if isinstance(value, dict):
        return {k: _show(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_show(v) for v in value]
    return value


def exact(number):
    """Recorded {'exact': {numerator, denominator}, 'value': float} as a Fraction, plus display consistency."""
    try:
        r = number['exact']
        n, d = int(r['numerator']), int(r['denominator'])
        if d <= 0 or str(n) != r['numerator'] or str(d) != r['denominator']:
            raise ValueError
        return F(n, d)
    except (KeyError, TypeError, ValueError):
        return ('malformed', json.dumps(number, sort_keys=True))


def compare_number(t, kind, where, recorded, expected):
    t.check(kind, where, exact(recorded), expected)
    t.check('display-value', where + '.value', recorded.get('value') if isinstance(recorded, dict) else None,
            float(expected))


def compare_output(t, where, data, out):
    """Compare one recorded computed output with the recomputation of its recorded input."""
    want = recompute(data)
    if 'refusal' in want:
        t.check('status', where + '.refusal', out.get('errorCode') or out.get('code'), want['refusal'])
        return want
    t.check('metadata', where + '.modelVersion', out.get('modelVersion'), VERSION)
    t.check('metadata', where + '.experimentStatus', out.get('experimentStatus'), 'not_run')
    t.check('metadata', where + '.executionStatus', out.get('executionStatus'), 'simulated_only')
    t.check('metadata', where + '.permittedUse', out.get('permittedUse'), 'research_simulation_only')
    t.check('metadata', where + '.input', out.get('input'), data)
    t.check('status', where + '.opportunityCount', out.get('opportunityCount'), want['opportunityCount'])
    t.check('status', where + '.staleRejectionCount', out.get('staleRejectionCount'), want['staleRejectionCount'])
    got = {tuple(c['path']): c for c in out.get('cycles', [])}
    t.check('enumeration', where + '.cycles', sorted(got), sorted(want['cycles']))
    t.check('enumeration', where + '.cycles.count', len(out.get('cycles', [])), len(want['cycles']))
    quotes = {q['id']: q for q in data['quotes']}
    for path in sorted(set(got) & set(want['cycles'])):
        c, e, at = got[path], want['cycles'][path], f'{where}.{"-".join(path)}'
        t.check('legs', at + '.legs.count', len(c['legs']), len(e['rows']))
        for i, (leg, row) in enumerate(zip(c['legs'], e['rows'])):
            la = f'{at}.legs.{i}'
            for key in ('from', 'to', 'quoteId'):
                t.check('legs', f'{la}.{key}', leg.get(key), row[key])
            t.check('side', la + '.side', leg.get('side'), row['side'])
            # The leg's quote must actually quote this pair (no synthesised reciprocal pair).
            q = quotes.get(leg.get('quoteId'))
            t.check('reciprocal', la + '.quotedPair', q and {q['base'], q['quote']}, {row['from'], row['to']})
            compare_number(t, 'amount', la + '.inputAmount', leg.get('inputAmount'), row['inputAmount'])
            compare_number(t, 'amount', la + '.outputAmount', leg.get('outputAmount'), row['outputAmount'])
        for key, mine in EXACT_FIELDS:
            kind = {'limit': 'quantity-limit', 'executed': 'quantity-limit', 'net': 'net-after-cost',
                    'pnl': 'net-after-cost', 'gross': 'net-after-cost'}.get(mine, 'amount')
            compare_number(t, kind, f'{at}.{key}', c.get(key), e[mine])
        t.check('stale', at + '.quoteAgesMs', c.get('quoteAgesMs'), e['ages'])
        t.check('stale', at + '.staleQuoteIds', c.get('staleQuoteIds'), e['stale'])
        t.check('stale', at + '.maxQuoteAgeMs', c.get('maxQuoteAgeMs'), max(e['ages']))
        t.check('status', at + '.status', c.get('status'), e['status'])
        t.check('stale', at + '.latencySensitivity', c.get('latencySensitivity'), e['sensitivity'])
        t.check('partial', at + '.partialFills.ids', [p.get('id') for p in c.get('partialFills', [])],
                [p['id'] for p in e['partials']])
        for p, q in zip(c.get('partialFills', []), e['partials']):
            pa = f'{at}.partialFills.{q["id"]}'
            compare_number(t, 'partial', pa + '.finalStartCurrencyAmount', p.get('finalStartCurrencyAmount'), q['final'])
            compare_number(t, 'partial', pa + '.startCurrencyPnLExcludingResidual',
                           p.get('startCurrencyPnLExcludingResidual'), q['pnl'])
            residual = p.get('residualInventory', {})
            t.check('partial', pa + '.residualInventory', {k: exact(v) for k, v in residual.items()}, q['residual'])
            # Residual inventory stays unmarked: no valuation, no extra mark field.
            t.check('residual-unmarked', pa + '.residualValuation', p.get('residualValuation'), UNMARKED)
            t.check('residual-unmarked', pa + '.keys', sorted(p), sorted(PARTIAL_KEYS))
    return want


def resolve(value, dotted):
    for part in dotted.split('.'):
        value = value[int(part)] if isinstance(value, list) else value[part]
    return value


def readback_values(study, scenarios, inputs):
    """Every recorded value of both receipts against the recomputation. Pure; never mutates its arguments."""
    study, scenarios, inputs = deepcopy(study), deepcopy(scenarios), deepcopy(inputs)
    t = Tally()
    counts = {'studyCases': 0, 'scenarioCases': 0, 'computedOutputs': 0, 'refusals': 0, 'cycles': 0, 'legs': 0,
              'partialFills': 0, 'handChecks': 0, 'reciprocalCycles': 0}
    t.check('metadata', 'study.experimentStatus', study.get('experimentStatus'), 'not_run')
    t.check('metadata', 'study.caseIds', [c['id'] for c in study['cases']], [c['id'] for c in inputs['cases']])
    by_id = {c['id']: c for c in inputs['cases']}
    for case in study['cases']:
        counts['studyCases'] += 1
        where, data, out = f'study.{case["id"]}', case['input'], case['observed']
        t.check('metadata', where + '.inputMatchesPinnedInputs', data, by_id.get(case['id'], {}).get('input'))
        t.check('metadata', where + '.checksMatchPinnedInputs', case.get('checks'), by_id.get(case['id'], {}).get('checks'))
        want = compare_output(t, where, data, out)
        _count(counts, want, out)
        for i, check in enumerate(case['checks']):  # the recorded hand checks, re-evaluated on the recorded output
            counts['handChecks'] += 1
            try:
                value = resolve(out, check['path'])
            except (KeyError, IndexError, TypeError, ValueError):
                value = ('missing', check['path'])
            t.check('hand-check', f'{where}.checks.{i}:{check["path"]}', value, check['expected'])
    # Reciprocal consistency: on the consistent zero-fee fixture both directions give exactly 1, and every
    # quote with bid == ask and zero fee converts and converts back to exactly 1.
    consistent = next(c for c in study['cases'] if c['id'] == 'consistent-round-trip')
    for cycle in consistent['observed'].get('cycles', []):
        counts['reciprocalCycles'] += 1
        t.check('reciprocal', f'study.consistent-round-trip.{"-".join(cycle["path"])}.gross=1',
                exact(cycle['grossFactorAfterFees']), F(1))
    t.check('reciprocal', 'study.consistent-round-trip.directions', len(consistent['observed'].get('cycles', [])), 2)
    for q in consistent['input']['quotes']:
        there = executable_leg(q, q['base'], q['quote'])['rate']
        back = executable_leg(q, q['quote'], q['base'])['rate']
        t.check('reciprocal', f'study.consistent-round-trip.{q["id"]}.sell*buy=1', there * back, F(1))
    no_inverse = next(c for c in study['cases'] if c['id'] == 'no-inverse-synthesis')
    t.check('reciprocal', 'study.no-inverse-synthesis.eurgbpAbsent',
            any({q['base'], q['quote']} == {'EUR', 'GBP'} for q in no_inverse['input']['quotes']), False)
    t.check('reciprocal', 'study.no-inverse-synthesis.noCycles', 'cycles' in no_inverse['observed'], False)
    t.check('metadata', 'scenarios.scope', scenarios.get('scope'),
            'Observed synthetic interface examples, not independent oracles or authorized execution.')
    for case in scenarios['cases']:
        counts['scenarioCases'] += 1
        where, data = f'scenarios.{case["id"]}', case['input']
        if 'observedException' in case:
            exc = case['observedException']
            want = recompute(data)
            t.check('status', where + '.observedException.code', exc.get('code'), want.get('refusal'))
            t.check('status', where + '.observedException.message', exc.get('message', '').split(':')[0], exc.get('code'))
            counts['refusals'] += 1
            continue
        out = case['output']
        want = compare_output(t, where, data, out)
        if 'refusal' in want:
            t.check('status', where + '.computationStatus', out.get('computationStatus'), 'blocked')
            t.check('status', where + '.assurance', out.get('assurance'), 'unsupported_complete_workload')
        _count(counts, want, out)
    counts['fieldsCompared'] = t.compared
    counts['mismatches'] = len(t.mismatches)
    return {'counts': counts, 'byKind': {k: {'compared': v[0], 'mismatches': v[1]} for k, v in sorted(t.by_kind.items())},
            'mismatches': t.mismatches}


def _count(counts, want, out):
    if 'refusal' in want:
        counts['refusals'] += 1
        return
    counts['computedOutputs'] += 1
    for c in out.get('cycles', []):
        counts['cycles'] += 1
        counts['legs'] += len(c.get('legs', []))
        counts['partialFills'] += len(c.get('partialFills', []))


def verify_pins(blobs):
    """The receipts must be byte-identical to the digests already pinned on main. Returns a list of failures."""
    digest = {name: sha(blob) for name, blob in blobs.items()}
    declaration = json.loads(blobs['declaration'])
    manifest = json.loads(blobs['manifest'])
    study = json.loads(blobs['study'])
    pins = declaration['evidence']
    expected = [
        ('declaration.archivedObservations', pins['archivedObservations']['path'], rel(PATHS['study']),
         pins['archivedObservations']['sha256'], digest['study']),
        ('declaration.independentInputs', pins['independentInputs']['path'], rel(PATHS['inputs']),
         pins['independentInputs']['sha256'], digest['inputs']),
        ('manifest.archivedObservations', manifest['independentEvidencePins']['archivedObservations']['path'],
         rel(PATHS['study']), manifest['independentEvidencePins']['archivedObservations']['sha256'], digest['study']),
        ('manifest.independentInputs', manifest['independentEvidencePins']['independentInputs']['path'],
         rel(PATHS['inputs']), manifest['independentEvidencePins']['independentInputs']['sha256'], digest['inputs']),
        ('manifest.observedScenarios', 'platform/' + rel(PATHS['scenarios']), 'platform/' + rel(PATHS['scenarios']),
         manifest['files'].get('platform/' + rel(PATHS['scenarios'])), digest['scenarios']),
        ('manifest.declarationSha256', rel(PATHS['declaration']), rel(PATHS['declaration']),
         manifest['declarationSha256'], digest['declaration']),
        ('study.inputSha256', rel(PATHS['inputs']), rel(PATHS['inputs']), study['inputSha256'], digest['inputs']),
    ]
    failures = []
    for name, pinned_path, path, pinned, actual in expected:
        if pinned_path != path or pinned != actual:
            failures.append({'pin': name, 'path': path, 'pinnedPath': pinned_path, 'pinned': pinned, 'actual': actual})
    return failures, digest


def imports_producer():
    """Static check of this module's own imports: the readback must not use producer code."""
    tree = ast.parse(Path(__file__).read_text())
    names = [a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names]
    names += [n.module or '' for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)]
    return any(name.split('.')[0] in ('gefi_quant', 'gfm_experiments', 'gfm_measures') for name in names)


def run(blobs=None):
    blobs = load_blobs() if blobs is None else blobs
    failures, digest = verify_pins(blobs)
    values = readback_values(json.loads(blobs['study']), json.loads(blobs['scenarios']), json.loads(blobs['inputs']))
    passed = not failures and not values['mismatches']
    return {
        'format': FORMAT,
        'scope': SCOPE,
        'model': 'GF-M62',
        'issue': 174,
        'producerVersion': VERSION,
        'status': 'passed' if passed else 'failed',
        'experimentStatus': 'not_run',
        'executionStatus': 'simulated_only',
        'readOnly': True,
        'producerImportedByReadback': imports_producer(),
        'inputs': {name: {'path': rel(PATHS[name]), 'sha256': digest[name]} for name in sorted(PATHS)},
        'pinFailures': failures,
        **values,
        'notClaimed': ['permitted or licensed quotes', 'authorized execution or routing',
                       'realized or market opportunity', 'empirical GF-M62 result (not_run)',
                       'complete-workload proof (unsupported)'],
    }


def main(argv):
    report = run()
    report['python'] = platform.python_version()
    report['command'] = ['python3', 'evaluation/gfm62_receipt_readback.py'] + argv
    report['moduleSha256'] = sha(Path(__file__).read_bytes())
    head = subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=PLATFORM, capture_output=True, text=True)
    status = subprocess.run(['git', 'status', '--porcelain', '--', '.'], cwd=PLATFORM, capture_output=True, text=True)
    report['gitHeadAtRecording'] = head.stdout.strip() or None
    report['workingTreeCleanAtRecording'] = head.returncode == 0 and not status.stdout.strip()
    if '--write' in argv:
        RESULT.parent.mkdir(parents=True, exist_ok=True)
        RESULT.write_text(json.dumps(report, sort_keys=True, indent=2, allow_nan=False) + '\n')
    print(json.dumps({k: report[k] for k in ('status', 'counts', 'pinFailures')}, sort_keys=True, indent=2))
    return 0 if report['status'] == 'passed' else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
