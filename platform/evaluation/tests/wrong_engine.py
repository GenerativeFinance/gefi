"""Run a registered experiment with every engine answer passed through a fault."""
import copy
from fractions import Fraction as F
import json
import unittest
from unittest.mock import patch

import gfm_experiments as gfm
import gfm_protocol_versions as versions

ANSWERS = {}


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
                return corrupt(data, copy.deepcopy(ANSWERS[key]))
            try:
                # Without a fault the engine gets the study's own object, so that the study sees whether it was changed.
                answer = model(data if corrupt is None else copy.deepcopy(data))
            except gfm.NumericalError as error:
                answer = {'errorCode': error.code, 'field': error.field}
            ANSWERS.setdefault(key, copy.deepcopy(answer))
            return answer if corrupt is None else corrupt(data, answer)
        self.function = wrapped
    with patch.object(gfm.Runner, '__init__', replaced):
        return versions.run_experiment(experiment)


def kept_answer(engine, data):
    """The engine's own answer to `data`, calculated once. For a fault that answers another question than the one it was asked:
    the study asks every question twice, and several faults ask the same other question. A refusal is raised each time."""
    key = engine, json.dumps(data, sort_keys=True)
    if key not in ANSWERS:
        try:
            ANSWERS[key] = engine(copy.deepcopy(data)), None
        except gfm.NumericalError as error:
            ANSWERS[key] = None, (error.code, error.field)
    answer, refusal = ANSWERS[key]
    if refusal:
        raise gfm.NumericalError(*refusal)
    return copy.deepcopy(answer)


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
        self.assertEqual(report['status'], 'passed', report['criterionOutcomes'])
        self.assertEqual(report['population']['modelExecutions'], executions)
        found = {m['id'].replace('-', '_'): m['value'] for m in report['metrics']}
        self.assertEqual({key: found[key] for key in values}, values)
        for name, value in values.items():
            if value is None:
                self.assertEqual(report['unavailableMetrics'][name.replace('_', '-')]['source'], 'protocol')
