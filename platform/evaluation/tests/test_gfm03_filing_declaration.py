"""GF-M03 synthetic interface conformance; no annotated-corpus scoring."""
from copy import deepcopy
from fractions import Fraction as F
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys
import unittest

from jsonschema import Draft202012Validator, FormatChecker, ValidationError

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / 'services/quant-engine'
sys.path.insert(0, str(ENGINE))
from gefi_quant.cash import NumericalError
from gefi_quant.filing_sentiment import VERSION, analyse_filing
from gefi_quant.forecast_common import text


class FilingDeclarationTests(unittest.TestCase):
    def setUp(self):
        directory = ENGINE / 'declarations'
        self.declaration = json.loads((directory / (VERSION + '.json')).read_bytes())
        self.example = json.loads((directory / (VERSION + '-example.json')).read_bytes())
        self.input = Draft202012Validator(self.declaration['inputSchema'], format_checker=FormatChecker())
        self.output = Draft202012Validator(self.declaration['outputSchema'], format_checker=FormatChecker())
        self.cases = {case['id']: case for case in self.example['cases']}

    def test_all_pins_complete_imports_schemas_and_worked_interfaces(self):
        for schema in (self.input.schema, self.output.schema):
            Draft202012Validator.check_schema(schema)
        producer = self.declaration['producer']
        for pin in [producer, *producer['dependencies'], self.declaration['evidence']['referenceTests']]:
            self.assertEqual(sha256((PLATFORM / pin['path']).read_bytes()).hexdigest(), pin['sha256'])
        spec = importlib.util.spec_from_file_location('closure', PLATFORM / 'ci/import_closure.py')
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        self.assertEqual(module.closure(ENGINE, PLATFORM / producer['path']),
                         sorted(p['path'].removeprefix('services/quant-engine/') for p in producer['dependencies']))
        self.assertEqual(len(self.cases), 16)
        for name, case in self.cases.items():
            with self.subTest(case=name):
                request = deepcopy(case['input']); self.input.validate(request)
                result = analyse_filing(request); self.output.validate(result)
                self.assertEqual(result, case['output']); self.assertEqual(request, case['input'])

    def test_independent_signed_tone_counts_and_no_double_counting_repeated_evidence(self):
        result = self.example['output']; totals = dict(positive=1, negative=2, uncertainty=1, litigious=1, forward_looking=1)
        self.assertEqual(result['aggregates']['termCounts'], totals)
        self.assertEqual(result['aggregates']['words'], 14)
        self.assertEqual(result['aggregates']['netTone'], '-0.333333333333')
        for category, count in totals.items():
            self.assertEqual(result['aggregates']['per1000Words'][category], text(F(1000 * count, 14)))
        unique = {(e['start'], e['end'], e['category']) for s in result['spans'] for e in s['evidence']}
        self.assertEqual(len(unique), sum(totals.values()))
        self.assertGreater(sum(len(s['evidence']) for s in result['spans']), len(unique))
        self.assertEqual(result['previousComparison']['netToneChange'], '-1.333333333333')

    def test_original_offsets_every_evidence_and_unicode_codepoints(self):
        for case in self.cases.values():
            if case['output']['computationStatus'] == 'blocked':
                continue
            sections = {s['id']: s['text'] for s in case['input']['filing']['sections']}
            for span in case['output']['spans']:
                source = sections[span['sectionId']]
                self.assertEqual(source[span['start']:span['end']], span['quote'])
                for evidence in span['evidence']:
                    self.assertTrue(span['start'] <= evidence['start'] < evidence['end'] <= span['end'])
                    self.assertEqual(source[evidence['start']:evidence['end']], evidence['quote'])
        case = self.cases['unicode_codepoint_offsets']; result = case['output']
        source = case['input']['filing']['sections'][0]['text']; evidence = result['spans'][0]['evidence'][0]
        self.assertEqual((evidence['start'], evidence['end'], evidence['quote']), (7, 15, 'improved'))
        self.assertEqual(len(source[:evidence['start']].encode('utf-16-le')) // 2, 8)
        self.assertNotEqual(evidence['start'], 8)  # JS code-unit indices need explicit conversion.

    def test_abstention_partial_coverage_missing_tone_and_no_prior(self):
        expected = dict(unsupported_language='UNSUPPORTED_LANGUAGE', empty_text='EMPTY_TEXT',
                        malformed_text='MALFORMED_TEXT', low_quality_ocr='LOW_QUALITY_SCAN')
        for case, reason in expected.items():
            result = self.cases[case]['output']
            self.assertEqual(result['measurementStatus'], 'abstained')
            self.assertEqual(result['sections'][0]['reason'], reason)
            self.assertEqual(result['spans'], [])
            self.assertIsNone(result['aggregates']['netTone'])
            self.assertIsNone(result['aggregates']['per1000Words'])
        self.assertIsNone(self.cases['empty_text']['output']['aggregates']['sourceCoverage'])
        partial = self.cases['partial_coverage']['output']
        self.assertEqual(partial['aggregates']['sourceCoverage'], text(F(102, 112)))
        self.assertEqual(partial['measurementStatus'], 'measured')
        self.assertIsNone(self.cases['neutral_no_tone']['output']['aggregates']['netTone'])
        self.assertEqual(self.cases['tied_tone_counts']['output']['aggregates']['netTone'], '0.000000000000')
        self.assertIsNone(self.cases['no_prior']['output']['previousComparison'])

    def test_prior_exclusions_amendment_and_future_substitution(self):
        self.assertEqual(self.example['output']['previousExcluded'], {'futureOrSimultaneous': 1, 'otherIssuer': 1})
        self.assertEqual(self.cases['amendment_identity']['output']['previousComparison']['relation'], 'amendment')
        self.assertEqual(self.cases['latest_prior_version']['output']['previousComparison']['filingId'], 'newer')
        request = deepcopy(self.example['input'])
        for f in request['previousFilings']:
            if f['publishedAt'] >= request['filing']['publishedAt'] or f['issuerId'] != request['filing']['issuerId']:
                f['sections'][0]['text'] = 'adversely ' * 10
        actual = analyse_filing(request)
        self.assertNotEqual(actual['configurationSha256'], self.example['output']['configurationSha256'])
        self.assertEqual({k: v for k, v in actual.items() if k != 'configurationSha256'},
                         {k: v for k, v in self.example['output'].items() if k != 'configurationSha256'})

    def test_closed_wire_and_semantic_refusals(self):
        self.assertEqual(len(self.example['refusalCases']), 7)
        for case in self.example['refusalCases']:
            with self.subTest(case=case['id']):
                with self.assertRaises(NumericalError) as error:
                    analyse_filing(deepcopy(case['input']))
                self.assertEqual(error.exception.code, case['errorCode'])
                self.assertEqual(error.exception.field, case['field'])
        for alter in (lambda c: c.update(verified=True), lambda c: c['filing'].update(version=True),
                      lambda c: c['filing'].update(publishedAt='2040-03-01T12:00:00+00:00'),
                      lambda c: c['lexicon'].update(language='de'),
                      lambda c: c['lexicon'].update(negations=['not ever']),
                      lambda c: c['filing']['sections'][0].update(text='x' * 32769)):
            request = deepcopy(self.example['input']); alter(request)
            with self.assertRaises(ValidationError): self.input.validate(request)

    def test_assurance_probability_and_abstention_cannot_be_promoted(self):
        for key, value in [('classProbabilities', {'positive': 1}), ('calibrationStatus', 'calibrated'),
                           ('experimentStatus', 'passed'), ('assurance', 'verified'), ('confidence', 'high')]:
            result = deepcopy(self.example['output']); result[key] = value
            with self.assertRaises(ValidationError): self.output.validate(result)
        result = deepcopy(self.cases['unsupported_language']['output']); result['aggregates']['netTone'] = '0.000000000000'
        with self.assertRaises(ValidationError): self.output.validate(result)
        blocked = self.cases['proof_required']['output']
        self.assertEqual(blocked['computationStatus'], 'blocked')
        self.assertEqual(blocked['code'], 'UNSUPPORTED_CAPABILITY')
        with self.assertRaises(ValidationError): self.output.validate({**blocked, 'spans': []})

    def test_legacy_scope_is_explicit_and_configuration_hash_binds_content(self):
        request = deepcopy(self.example['input']); request['negationWindow'] = 0
        self.assertNotEqual(analyse_filing(request)['configurationSha256'], self.example['output']['configurationSha256'])
        case = self.cases['cross_sentence_negation_limit']['output']
        self.assertEqual(case['aggregates']['termCounts']['negative'], 1)
        self.assertTrue(case['spans'][0]['evidence'][0]['negated'])
        request = self.cases['longest_match']['input']
        out = self.cases['longest_match']['output']
        self.assertEqual(out['aggregates']['termCounts']['forward_looking'], 1)
        self.assertEqual(out['spans'][0]['evidence'][0]['term'], 'we expect')
        self.assertEqual(self.declaration['capability'], 'deterministic')
        self.assertEqual(self.declaration['evidence']['registeredExperimentStatus'], 'not_run')


if __name__ == '__main__':
    unittest.main()
