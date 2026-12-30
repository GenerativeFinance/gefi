"""Run a registered experiment with every engine answer passed through a fault."""
from contextlib import nullcontext
from fractions import Fraction as F
import json
import pickle
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import gfm_experiments as gfm
import gfm_protocol_versions as versions

ANSWERS = {}  # {(experiment, input): the answer, pickled}


def fresh(value):
    """The same as `copy.deepcopy` for inputs and answers, which are plain data. Copying took half of the time of these tests."""
    return pickle.loads(pickle.dumps(value, pickle.HIGHEST_PROTOCOL))


def kept_answers(experiment):
    """Every answer that the engine gave so far in this experiment."""
    return [pickle.loads(answer) for (name, _), answer in ANSWERS.items() if name == experiment]


def check_outcome(case, experiment, report, failed=frozenset()):
    """What holds for every registered experiment: exactly the criteria in `failed` failed, on the registered plan, and over real executions."""
    protocol, digest = versions.load_protocol(experiment, 'v1')
    case.assertEqual({k for k, v in report['criterionOutcomes'].items() if v != 'passed'}, failed, (experiment, report['criterionOutcomes']))
    case.assertEqual(report['status'], 'failed' if failed else 'passed', experiment)
    case.assertEqual(report['protocolSha256'], digest)
    case.assertEqual(report['proof'], 'not_run')
    case.assertEqual(protocol['dataSplit']['train'], [])
    case.assertEqual(protocol['dataSplit']['validation'], [])
    agreement = next(m for m in report['metrics'] if m['id'] == 'reference-check-agreement')
    case.assertEqual(agreement['value'], agreement['denominator'])
    # Invariant criteria must cover real executions, never an empty population.
    for criterion in protocol['criteria']:
        measured = next(m for m in report['metrics'] if m['id'] == criterion['metricId'])
        case.assertTrue(measured['denominator'] is None or measured['denominator'] > 0, (experiment, criterion['id']))


def report_with(experiment, corrupt=None):
    """`corrupt(input, output)` returns the wrong answer. A true answer is calculated once and kept for the next fault.
    Without a fault the engine answers every call itself, and the first answer to each input is kept."""
    real = gfm.Runner.__init__

    def replaced(self, spec):
        real(self, spec)
        model = self.function

        def wrapped(data):
            key = experiment, json.dumps(data, sort_keys=True)
            if corrupt is not None and key in ANSWERS:
                return corrupt(data, pickle.loads(ANSWERS[key]))
            try:
                # Without a fault the engine gets the study's own object, so that the study sees whether it was changed.
                answer = model(data if corrupt is None else fresh(data))
            except gfm.NumericalError as error:
                answer = {'errorCode': error.code, 'field': error.field}
            ANSWERS.setdefault(key, pickle.dumps(answer, pickle.HIGHEST_PROTOCOL))
            return answer if corrupt is None else corrupt(data, answer)
        self.function = wrapped
    # The registered outcome runs on the runner as it is. A fault only gets the quicker copy.
    copies = nullcontext() if corrupt is None else patch.object(gfm, 'copy', SimpleNamespace(deepcopy=fresh))
    with copies, patch.object(gfm.Runner, '__init__', replaced):
        return versions.run_experiment(experiment)


# Faults that ask another question have their own cache, with a different value shape.
KEPT_ANSWERS = {}


def kept_answer(engine, data):
    """The engine's own answer to `data`, calculated once. For a fault that answers another question than the one it was asked:
    the study asks every question twice, and several faults ask the same other question. A refusal is raised each time."""
    key = engine, json.dumps(data, sort_keys=True)
    if key not in KEPT_ANSWERS:
        try:
            KEPT_ANSWERS[key] = engine(fresh(data)), None
        except gfm.NumericalError as error:
            KEPT_ANSWERS[key] = None, (error.code, error.field)
    answer, refusal = KEPT_ANSWERS[key]
    if refusal:
        raise gfm.NumericalError(*refusal)
    return fresh(answer)


def changed(edit):
    """A fault that edits every computed answer in place."""
    def corrupt(data, out):
        if 'errorCode' not in out:
            edit(data, out)
        return out
    return corrupt


def refused_as_other(code):
    """A fault that returns another code for one refusal."""
    return lambda _, out: {'errorCode': 'OTHER', 'field': 'x'} if out.get('errorCode') == code else out


def fraction(value):
    value = F(value)
    return {'numerator': str(value.numerator), 'denominator': str(value.denominator)}


class WrongEngineCase(unittest.TestCase):
    EXPERIMENT = None

    def fails(self, corrupt, *criteria):
        """The study fails, and each named criterion fails. Returns {metric: value}."""
        report = report_with(self.EXPERIMENT, corrupt)
        self.assertEqual(report['status'], 'failed')
        self.assertEqual({name: 'failed' for name in criteria}, {name: report['criterionOutcomes'][name] for name in criteria})
        return {m['id']: m['value'] for m in report['metrics']}

    def passes(self, executions, **values):
        """The registered outcome, with `values` keyed by the metric id written with underscores."""
        report = report_with(self.EXPERIMENT)
        check_outcome(self, self.EXPERIMENT, report)
        self.assertEqual(report['population']['modelExecutions'], executions)
        found = {m['id'].replace('-', '_'): m['value'] for m in report['metrics']}
        self.assertEqual({key: found[key] for key in values}, values)
        for name, value in values.items():
            if value is None:
                self.assertEqual(report['unavailableMetrics'][name.replace('_', '-')]['source'], 'protocol')
