"""GF-M44-V11: measure renewable-1.1.0 on its preregistered study (protocol protocols/gfm44-renewable-v1-1-v1.json).

The protocol and the renewable-v1-1-2026-12-09 inputs were committed in REGISTRATION (the protocol then at
evaluation/gfm_protocols/GF-M44-V11.json, moved here byte for byte) before renewable_v1_1 was run on them.

The arithmetic invariants are the GF-M44 v1 recomputation (gfm_s03_project.gf_m44), unchanged, applied to every
renewable_v1_1 execution of the revised population and the v1 perturbation grid. The two rules 1.1.0 adds are
measured against an independent renewable (1.0.0) execution of the same input: a credit in a period with no
operating hours must be refused, a computed result with debt left after the last period must be blocked, and nothing
else may change but modelVersion. GF-M44 v1, its protocol, frozen study and admitted report are not touched.

  python evaluation/renewable_v1_1_study.py --out <path>      # run and write an attempt
  python evaluation/renewable_v1_1_study.py --verify <path>   # rerun and require identical bytes
"""
import argparse
import copy
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLATFORM = HERE.parent
QUANT = PLATFORM / 'services/quant-engine'
sys.path[:0] = [str(HERE), str(QUANT)]

from gefi_quant.cash import NumericalError  # noqa: E402
from gefi_quant.renewable import renewable as renewable_v1_0  # noqa: E402
from gfm_experiments import Runner, canonical, check_agreement, evaluate, load_study, metric  # noqa: E402
from gfm_s03_project import gf_m44  # noqa: E402

PROTOCOL = HERE / 'protocols/gfm44-renewable-v1-1-v1.json'
PROTOCOL_SHA256 = 'dc36debf520761bc8f5c5c3cfbe9ac22251c49fcb0132bcd5c560052f5da5361'
REGISTRATION = '3784b3cc31f5c515811134fde43b9b3b5adc4718'
REGISTERED_PATH = 'platform/evaluation/gfm_protocols/GF-M44-V11.json'
RESULT = HERE / 'results/gfm44-renewable-v1-1/attempt-1.json'
V1_PROTOCOL = HERE / 'gfm_protocols/GF-M44.json'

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


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def run_study():
    if sha256(PROTOCOL) != PROTOCOL_SHA256:
        raise SystemExit('GF-M44-V11 protocol changed after registration')
    protocol = json.loads(PROTOCOL.read_bytes())
    if sha256(V1_PROTOCOL) != protocol['revisionOf']['protocolSha256']:
        raise SystemExit('GF-M44 v1 protocol changed')
    spec = load_study(protocol)
    if (spec['module'], spec['entry']) != ('renewable', protocol['producer']['entry'].rsplit('.', 1)[1]):
        raise SystemExit('study entry differs from the registered producer')
    run = Runner(spec)
    matched, total, observed = check_agreement(spec, run)
    metrics = [metric('reference-check-agreement', matched, 'checks', total)]
    metrics += measure(protocol, spec, run, observed)
    metrics.append(metric('reexecution-mismatch-count', run.reexecution_mismatches(), 'executions', len(run.calls)))
    registered = {c['metricId'] for c in protocol['criteria']} | {d['metricId'] for d in protocol['descriptiveMetrics']}
    if {m['id'] for m in metrics} != registered or len(metrics) != len(registered):
        raise SystemExit('measured metrics differ from the registered metrics')
    status, outcomes = evaluate(protocol['criteria'], metrics)
    criteria = [{k: c[k] for k in ('id', 'metricId', 'unit', 'operator', 'threshold')} for c in protocol['criteria']]
    return {
        'experimentId': protocol['experimentId'], 'experimentVersion': protocol['version'], 'issue': protocol['issue'],
        'attemptId': 'GF-M44-V11-attempt-1', 'modelDefinitionId': protocol['modelDefinitionId'],
        'protocol': 'evaluation/protocols/gfm44-renewable-v1-1-v1.json', 'protocolSha256': PROTOCOL_SHA256,
        'registrationCommit': REGISTRATION, 'registeredPath': REGISTERED_PATH, 'revisionOf': protocol['revisionOf'],
        'producer': protocol['producer'],
        'population': {'study': protocol['population']['study'], 'inputSha256': protocol['population']['inputSha256'],
                       'referenceCases': len(spec['cases']), 'modelExecutions': len(run.calls)},
        'status': status, 'criterionOutcomes': outcomes, 'metrics': metrics,
        'contract': {'criteria': criteria, 'metrics': [m for m in metrics if m['id'] in {c['metricId'] for c in criteria}],
                     'criterionOutcomes': outcomes, 'states': {'computation': status}},
        'admission': 'not_admitted', 'proof': 'not_run', 'notClaimed': protocol['notClaimed'],
    }


def encode(report):
    return (json.dumps(report, indent=2, ensure_ascii=False) + '\n').encode()


def main(argv=None):
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--out')
    group.add_argument('--verify')
    args = parser.parse_args(argv)
    report = run_study()
    data = encode(report)
    if args.out:
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_bytes(data)
    elif Path(args.verify).read_bytes() != data:
        raise SystemExit(f'replay differs from {args.verify}')
    print(json.dumps({'status': report['status'], 'measured': {m['id']: m['value'] for m in report['metrics']}}))


if __name__ == '__main__':
    main()
