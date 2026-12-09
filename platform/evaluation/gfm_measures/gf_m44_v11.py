"""GF-M44-V11 renewable-1.1.0 measures (protocol gfm_protocols/GF-M44-V11.json).

The arithmetic invariants are the GF-M44 v1 recomputation (gfm_s03_project.gf_m44), unchanged, applied to every
renewable_v1_1 execution of the revised population and the v1 perturbation grid. The two rules 1.1.0 adds are
measured against an independent renewable (1.0.0) execution of the same input: a credit in a period with no
operating hours must be refused, a computed result with debt left after the last period must be blocked, and nothing
else may change but modelVersion. GF-M44 v1 and its admitted report are not touched.
"""
import copy

from gefi_quant.cash import NumericalError
from gefi_quant.renewable import renewable as renewable_v1_0
from gfm_experiments import canonical, metric
from gfm_s03_project import gf_m44

VERSION = 'renewable-1.1.0'
CREDIT = {'errorCode': 'CREDIT_WITHOUT_OPERATION', 'field': 'realizedCreditCashMinor'}


def baseline(data):
    try:
        return renewable_v1_0(copy.deepcopy(data))
    except NumericalError as error:
        return {'errorCode': error.code, 'field': error.field}


def unearned_credits(data, out):
    """Generation rows with no operating hours whose input interval carries realized credit cash."""
    return sum(row['activeHours'] == 0 and int(x['realizedCreditCashMinor']) > 0
               for row, x in zip(out.get('generation', []), data['intervals']))


def declared_rule(data, base):
    """renewable-1.1.0 as declared: the 1.0.0 result under the two added acceptance rules."""
    if 'errorCode' in base:
        return base
    if unearned_credits(data, base):
        return dict(CREDIT)
    expected = dict(base, modelVersion=VERSION)
    if base['computationStatus'] == 'computed' and int(base['projectFinance']['debtTailMinor']):
        expected['computationStatus'] = 'blocked_terminal_debt'
    return expected


def measure(protocol, spec, run, observed):
    executions = [(case['input'], observed[case['id']]) for case in spec['cases']]

    def recording(data):
        out = run(data)
        executions.append((copy.deepcopy(data), out))
        return out

    arithmetic = gf_m44(protocol, spec, recording, observed)
    policy = completion = credit = credit_rows = blocked = refused = 0
    for data, out in executions:
        policy += canonical(out) != canonical(declared_rule(data, baseline(data)))
        if 'errorCode' in out:
            refused += out == CREDIT
            continue
        completion += out['computationStatus'] == 'computed' and int(out['projectFinance']['debtTailMinor']) != 0
        blocked += out['computationStatus'] == 'blocked_terminal_debt'
        credit += unearned_credits(data, out)
        credit_rows += len(out['generation'])
    return arithmetic + [
        metric('policy-rule-mismatch-count', policy, 'executions', len(executions)),
        metric('terminal-debt-completion-count', completion, 'executions', len(executions)),
        metric('credit-without-operation-count', credit, 'intervals', credit_rows),
        metric('blocked-terminal-debt-count', blocked, 'executions', len(executions)),
        metric('credit-refusal-count', refused, 'executions', len(executions)),
    ]
