"""Shared boundary over the retained three-entry-point fixture."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cash import NumericalError
from gefi_quant.macro_observed_releases import (
    CALENDAR_VERSION,
    FACTOR_VERSION,
    NOWCAST_VERSION,
    factor_nowcast_observed,
    nowcast_observed,
    nowcast_observed_calendar,
)

from test_gfm01_entry_point_matrix import INPUTS, SETTINGS, fixture, release

ENTRIES = {
    'direct': (nowcast_observed, NOWCAST_VERSION),
    'calendar': (lambda c: nowcast_observed_calendar({'calendarVersion': CALENDAR_VERSION, 'nowcast': c})['forecast'],
                 NOWCAST_VERSION),
    'factor': (factor_nowcast_observed, FACTOR_VERSION),
}


def request_for(entry, **kwargs):
    if entry == 'factor':
        kwargs['settings'] = deepcopy(SETTINGS)
    return fixture.request(**kwargs)


class Gfm01ObservedReleaseTests(unittest.TestCase):
    def test_shared_matrix_refuses_identical_fields_and_preserves_accepted_estimates(self):
        expected = {
            'original': '12.550000000000',
            'february_30_us': '37.750000000000',
            'february_30_labelled_ea': ('GEOGRAPHY_MISMATCH', 'releases.18.geography'),
            'march_published_2024_02_14': ('REFERENCE_AFTER_PUBLICATION_MONTH', 'releases.20.period'),
            'march_published_first_second_of_march': '18.900000000000',
            'march_published_one_second_earlier': ('REFERENCE_AFTER_PUBLICATION_MONTH', 'releases.20.period'),
        }
        for name, (mutate, origin) in INPUTS.items():
            for entry, (call, version) in ENTRIES.items():
                with self.subTest(case=name, entry=entry):
                    c = request_for(entry, origin=origin)
                    mutate(c)
                    target = expected[name]
                    if isinstance(target, tuple):
                        with self.assertRaises(NumericalError) as caught:
                            call(c)
                        self.assertEqual((caught.exception.code, str(caught.exception).split(': ', 1)[1]), target)
                    else:
                        r = call(c)
                        self.assertEqual(r['computationStatus'], 'completed')
                        self.assertEqual(r['modelVersion'], version)
                        if entry != 'factor':
                            self.assertEqual(r['estimate'], target)

    def test_quarterly_target_boundary_and_geography_apply_to_unpublished_releases(self):
        for entry, (call, _) in ENTRIES.items():
            with self.subTest(entry=entry):
                c = request_for(entry)
                later = dict(seriesId='gdp', geography='US', period='2024Q2', value='100', vintage=1)
                c['releases'].append({**later, 'publishedAt': '2024-06-01T00:00:00Z'})
                clean = call(c)
                self.assertEqual(clean['computationStatus'], 'completed')
                self.assertFalse(clean.get('targetAlreadyReleasedAtOrigin', False))
                c['releases'][-1]['publishedAt'] = '2024-05-31T23:59:59Z'
                with self.assertRaisesRegex(NumericalError, 'REFERENCE_AFTER_PUBLICATION_MONTH: releases.21.period'):
                    call(c)
                c['releases'][-1] = {**later, 'publishedAt': '2024-06-01T00:00:00Z', 'geography': 'EA'}
                with self.assertRaisesRegex(NumericalError, 'GEOGRAPHY_MISMATCH: releases.21.geography'):
                    call(c)

    def test_versioned_calendar_keeps_post_release_refusal(self):
        c = request_for('calendar', origin='2024-04-15T00:00:00Z')
        release(c, '2024-03')['value'] = '9'
        c['releases'].append(dict(seriesId='gdp', geography='US', period='2024Q1', value='50',
                                  vintage=1, publishedAt='2024-04-12T00:00:00Z'))
        with self.assertRaisesRegex(NumericalError, 'CALENDAR_VERSION'):
            nowcast_observed_calendar({'calendarVersion': 'macro-release-calendar-1.0.0', 'nowcast': c})
        with self.assertRaisesRegex(NumericalError, 'TARGET_ALREADY_RELEASED'):
            nowcast_observed_calendar({'calendarVersion': CALENDAR_VERSION, 'nowcast': c})

    def test_proof_requirement_keeps_explicit_unavailable_state(self):
        for entry, (call, version) in ENTRIES.items():
            with self.subTest(entry=entry):
                r = call(request_for(entry, requestedAssurance='proof_required'))
                self.assertEqual(r['modelVersion'], version)
                self.assertEqual((r['computationStatus'], r['code']), ('blocked', 'UNSUPPORTED_CAPABILITY'))

    def test_version_declarations_validate_inputs_outputs_and_source_pins(self):
        platform = Path(__file__).resolve().parents[2]
        directory = platform / 'services/quant-engine/declarations'
        schema = json.loads((platform / 'packages/schemas/src/domain/model-declaration.schema.json').read_bytes())
        definitions = Draft202012Validator(schema)
        for version, call, request in [
            (NOWCAST_VERSION, nowcast_observed, request_for('direct')),
            (CALENDAR_VERSION, nowcast_observed_calendar,
             {'calendarVersion': CALENDAR_VERSION, 'nowcast': request_for('calendar')}),
            (FACTOR_VERSION, factor_nowcast_observed, request_for('factor')),
        ]:
            with self.subTest(version=version):
                d = json.loads((directory / f'{version}.json').read_bytes())
                definitions.validate(d)
                p = d['producer']
                self.assertEqual(p['version'], version)
                for pin in [p, *p['dependencies'], d['evidence']['historical']]:
                    self.assertEqual(sha256((platform / pin['path']).read_bytes()).hexdigest(), pin['sha256'])
                for name in ('inputSchema', 'outputSchema'):
                    Draft202012Validator.check_schema(d[name])
                inputs = Draft202012Validator(d['inputSchema'], format_checker=FormatChecker())
                outputs = Draft202012Validator(d['outputSchema'], format_checker=FormatChecker())
                inputs.validate(request)
                outputs.validate(call(request))
                inner = request.get('nowcast', request)
                inner['requestedAssurance'] = 'proof_required'
                outputs.validate(call(request))

    def test_examples_replay_and_match_the_hand_checked_estimate(self):
        directory = Path(__file__).resolve().parents[2] / 'services/quant-engine/declarations'
        for version, call in [(NOWCAST_VERSION, nowcast_observed), (CALENDAR_VERSION, nowcast_observed_calendar),
                              (FACTOR_VERSION, factor_nowcast_observed)]:
            with self.subTest(version=version):
                example = json.loads((directory / f'{version}-example.json').read_bytes())
                output = call(deepcopy(example['input']))
                self.assertEqual(output, example['output'])
                if version != FACTOR_VERSION:  # the 'original' case of the shared matrix above
                    self.assertEqual(output.get('forecast', output)['estimate'], '12.550000000000')
