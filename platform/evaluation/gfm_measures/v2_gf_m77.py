"""GF-M77 measures of version 1.1.0 (protocol gfm_protocols/v2.GF-M77.json).

The facts that 1.1.0 adds are built again here from the supplied covenants. The facts before them are checked by the code
of v1, and compared with the output of 1.0.0.
"""
import copy
from fractions import Fraction
from itertools import product

from gefi_quant.cash import NumericalError
from gefi_quant.credit_memo_facts import credit_memo_facts
from gfm_experiments import metric
import gfm_s03_grounding as first

ADDED_SENTENCE = ('Covenant threshold facts are caller-supplied requirements, not independently approved legal terms; '
                  'test basis and comparison remain explicit.')


def limit_fact(covenant):
    name = covenant['id']
    return {'id': f'covenant-{name}-limit', 'metric': f'covenant_{name}_limit', 'value': first.decimal_text(Fraction(covenant['threshold']), 12),
            'unit': 'ratio', 'currency': None, 'basis': 'requirement', 'severity': 'critical', 'missingReason': None,
            'qualifiers': sorted(('threshold', 'supplied_covenant_threshold', f"limit_{covenant['comparison']}", f"test_basis_{covenant['basis']}"))}


def without_limits(data, out):
    """The output without what 1.1.0 adds, and whether the added facts are the expected ones."""
    plain, count = copy.deepcopy(out), len(data['covenants'])
    facts = plain['groundingPayload']['facts']
    added = facts[len(facts) - count:]
    del facts[len(facts) - count:]
    right = added == [limit_fact(c) for c in data['covenants']] and plain.pop('suppliedCovenantDefinitions') == data['covenants']
    return plain, right


def earlier(data):
    try:
        return credit_memo_facts(copy.deepcopy(data))
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def same_as_before(data, plain):
    """Nothing else than the version, the compatibility note, the digest and one more stated limit may differ from 1.0.0."""
    now, before = copy.deepcopy(plain), earlier(data)
    for result in (now, before):
        for name in ('modelVersion', 'projectionCompatibility', 'groundingPayloadSha256', 'suppliedCovenantDefinitions'):
            result.pop(name, None)
    if 'groundingPayload' in now:
        sentences = now['groundingPayload']['limitations']
        if sentences[-1:] != [ADDED_SENTENCE]:
            return False
        del sentences[-1]
    return now == before


def measure(protocol, spec, run, observed):
    counts = dict.fromkeys(('executions', 'computed', 'limits', 'changed', 'facts'), 0)

    def checked(data, out):
        counts['executions'] += 1
        plain = out
        if first.computed(out):
            counts['computed'] += 1
            plain, right = without_limits(data, out)
            counts['limits'] += not right
            counts['facts'] += len(data['covenants'])
        counts['changed'] += not same_as_before(data, plain)
        return plain

    def execute(data):
        return checked(data, run(data))

    inputs = {case['id']: case['input'] for case in spec['cases']}
    # A name that two facts would share is refused by 1.1.0 only. Its code is one of the hand-derived checks.
    plain = {name: out if out.get('errorCode') == 'DUPLICATE_SOURCE_IDENTITY' else checked(inputs[name], out) for name, out in observed.items()}
    grid, more = protocol['population']['perturbationGrid']['suppliedLimits'], {}
    for threshold, comparison, basis in product(grid['threshold'], grid['comparison'], grid['basis']):
        data = copy.deepcopy(inputs['reference-reconciled-covenants'])
        for covenant in data['covenants']:
            covenant.update(threshold=threshold, comparison=comparison, basis=basis)
        more[f'grid-point-{len(more)}'] = data
    # The criteria of v1 hold for the new grid points too, so its code gets them as further cases.
    further = {**spec, 'cases': [*spec['cases'], *({'id': name, 'input': data} for name, data in more.items())]}
    results = {row['id']: row for row in first.gf_m77(protocol, further, execute, {**plain, **{name: execute(data) for name, data in more.items()}})}
    # v1 counts the critical facts of the reference cases and its own grid. The supplied limits are critical too.
    critical = results['critical-fact-count']
    results['critical-fact-count'] = metric('critical-fact-count', critical['value'] + counts['facts'], 'facts')
    return [*results.values(),
            metric('threshold-fact-mismatch-count', counts['limits'], 'executions', counts['computed']),
            metric('earlier-fact-change-count', counts['changed'], 'executions', counts['executions']),
            metric('supplied-limit-fact-count', counts['facts'], 'facts', counts['computed'])]
