"""Every dated field of the reviewed versions is classified, and every tested one behaves as recorded (#2309)."""
from copy import deepcopy
import json
from pathlib import Path
import re
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
if str(EVALUATION) not in sys.path:
    sys.path.insert(0, str(EVALUATION))

import dated_fields as fields  # noqa: E402

VENDOR, FILING, ROUTER, REPLAY = 'vendor-risk-1.1.0', fields.FILING, fields.ROUTER, fields.REPLAY


def later(moment, cutoff):
    return min(moment, cutoff)


def edited(tag, before=None, after=None):
    """a faulty copy of an adapter: it changes the input or the answer. The model itself is not touched"""
    run = fields.engine(tag)

    def faulty(data):
        data = before(deepcopy(data)) if before else data
        out = json.loads(json.dumps(run(data)))
        return after(out) if after else out
    return faulty


def uses_late_reports(c):
    for e in c['evidence']:
        e['receivedOn'] = later(e['receivedOn'], c['asOf'])
        e['observedOn'] = later(e['observedOn'], c['asOf'])
    return c


def hides_what_it_withheld(out):
    out['withheld'] = dict.fromkeys(out['withheld'], 0)
    return out


def drops_later_priors(c):
    c['priorAssessments'] = [p for p in c['priorAssessments'] if p['asOf'] < c['asOf']]
    return c


def compares_the_same_second(c):
    at = c['filing']['publishedAt']
    for p in c['previousFilings']:
        if p['publishedAt'] == at:
            p['publishedAt'] = fields.second(at, -1)
    return c


def uses_later_quotes(c):
    at = c['payment']['requestTime']
    for h in c['hops']:
        if h['fxQuote'] and h['fxQuote']['expiresAt'] > at:
            h['fxQuote']['quotedAt'] = later(h['fxQuote']['quotedAt'], at)
    return c


def quotes_on_the_last_price(c):
    last = [e['price'] for e in c['events'] if e['type'] == 'mid'][-1]
    c['events'] = [{**e, 'price': last} if e['type'] == 'mid' else e for e in c['events']]
    return c


# What is wrong, the version, and the cases that must notice. No other case of the version may fail.
FAULTS = {
    'a late report, also a late correction, counts as received': (VENDOR, edited(VENDOR, uses_late_reports),
        {'m09-v110-evidence-delayed', 'm09-v110-evidence-late-revision', 'm09-v110-evidence-observed', 'm09-v110-cutoff'}),
    'records are left out without saying so': (VENDOR, edited(VENDOR, after=hides_what_it_withheld),
        {'m09-v110-evidence-delayed', 'm09-v110-evidence-late-revision', 'm09-v110-incident-reported', 'm09-v110-incident-same-day-as-another', 'm09-v110-cutoff'}),
    'a refusal is swallowed': (VENDOR, edited(VENDOR, drops_later_priors), {'m09-v110-prior'}),
    'the boundary is off by one second': (FILING, edited(FILING, compares_the_same_second), {'m03-previous', 'm03-previous-corrected', 'm03-cutoff'}),
    'a rate from after the request is used': (ROUTER, edited(ROUTER, uses_later_quotes), {'m14-quoted', 'm14-request'}),
    'earlier prices are quoted on the last one': (REPLAY, edited(REPLAY, quotes_on_the_last_price), {'m65-mid-time', 'm65-mid-seq', 'm65-mid-out-of-order', 'm65-horizon'}),
}


class DatedFields(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.book, cls.report = fields.inventory(), fields.report()

    def test_every_case_behaves_as_recorded(self):
        for case in fields.CASES:
            for moment, shape, wanted, got in fields.run_case(case):
                with self.subTest(case=case.id, moment=moment, shape=shape):
                    self.assertEqual(got, wanted)

    def test_the_inventory_covers_the_schemas(self):
        self.assertEqual(self.report['problems'], [])
        self.assertEqual({tag: (one['covered'], one['mustBeTested'], one['datedFields']) for tag, one in self.report['versions'].items()}, {
            'avellaneda-stoikov-replay-1.0.0': (5, 5, 7), 'filing-sentiment-1.0.0': (2, 2, 2), 'payment-router-1.0.0': (5, 5, 6),
            'vendor-risk-1.0.0': (5, 5, 8), 'vendor-risk-1.1.0': (8, 8, 12)})

    def test_each_case_shows_that_the_record_can_matter(self):
        for case in fields.CASES:
            self.assertEqual(len({case.id for case in fields.CASES}), len(fields.CASES))
            self.assertTrue(set(case.expect) - {fields.UNCHANGED}, case.id)
        for tag, entry in self.book['versions'].items():
            for path, row in entry['fields'].items():
                if row['status'] == 'tested':
                    seen = {want for case in fields.CASES if (case.tag, case.path) == (tag, path) for want in case.expect}
                    self.assertIn(fields.CHANGES, seen, f'{tag} {path}')
                    self.assertGreater(len(seen), 1, f'{tag} {path}')

    def test_each_faulty_adapter_is_caught_by_its_own_cases_only(self):
        for name, (tag, run, wanted) in FAULTS.items():
            with self.subTest(fault=name):
                caught = {case.id for case in fields.CASES if case.tag == tag and any(want != got for _m, _s, want, got in fields.run_case(case, run))}
                self.assertEqual(caught, wanted)

    def test_a_new_moved_or_changed_field_is_reported(self):
        def schema_with(change):
            def schema_of(tag):
                schema = deepcopy(fields.declaration(tag)['inputSchema'])
                if tag == VENDOR:
                    change(schema['properties'])
                return schema
            return fields.problems(self.book, schema_of=schema_of)
        day = {'type': 'string', 'pattern': '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'}
        self.assertEqual(schema_with(lambda p: p['evidence']['items']['properties'].update(correctedOn=day)), [f'{VENDOR}: evidence[].correctedOn is not classified'])
        # The name alone says nothing here; the pattern does. In the next one it is the other way round.
        self.assertEqual(schema_with(lambda p: p.update(basis=day)), [f'{VENDOR}: basis is not classified'])
        self.assertEqual(schema_with(lambda p: p.update(barIndex={'type': 'integer'})), [f'{VENDOR}: barIndex is not classified'])
        self.assertEqual(schema_with(lambda p: p['incidents']['items']['properties'].pop('reportedOn')), [f'{VENDOR}: incidents[].reportedOn is not in the input schema any more'])
        self.assertEqual(schema_with(lambda p: p.update(extra={'type': 'object'})), [f'{VENDOR}: the schema does not say what extra holds'])
        tagged = {'type': 'array', 'items': {'oneOf': [{'type': 'object', 'properties': {'kind': {'const': kind}, 'on': day}} for kind in ('call', 'put')]}}
        self.assertEqual(schema_with(lambda p: p.update(rights=tagged)), [f'{VENDOR}: rights[kind={kind}].on is not classified' for kind in ('call', 'put')])
        self.assertEqual(fields.problems(self.book, digest_of=lambda tag: '0' * 64 if tag == VENDOR else fields.digest(tag)),
                         [f'{VENDOR}: the declaration changed. Review its fields again'])

    def test_a_field_is_not_counted_without_a_case_or_a_reason(self):
        book = deepcopy(self.book)
        listed = book['versions'][FILING]['fields']
        self.assertEqual(fields.problems(book, [case for case in fields.CASES if case.id != 'm03-cutoff']),
                         [f'{FILING}: filing.publishedAt is listed as tested, which its cases do not support'])
        listed['filing.publishedAt'].update(rationale='')
        self.assertEqual(fields.problems(book), [f'{FILING}: filing.publishedAt needs a reason and a review status'])

    def test_every_date_in_the_published_examples_is_classified(self):
        date = re.compile(r'\d{4}-\d{2}(-\d{2})?([T ].*)?|([01]\d|2[0-3]):[0-5]\d')

        def dates(value, path=''):
            if isinstance(value, dict):
                for name, part in value.items():
                    yield from dates(part, f'{path}.{name}' if path else name)
            elif isinstance(value, list):
                for part in value:
                    yield from dates(part, path + '[]')
            elif isinstance(value, str) and date.fullmatch(value):
                yield path
        for tag, entry in self.book['versions'].items():
            self.assertLessEqual(set(dates(fields.example(tag))), set(entry['fields']), tag)

    def test_dates_are_utc_and_whole(self):
        """Precision and time zone: another way to write the same moment is refused, so it cannot pass a boundary as text."""
        for tag, put in ((FILING, lambda c, at: c['previousFilings'][0].update(publishedAt=at)), (ROUTER, lambda c, at: c['hops'][0]['fxQuote'].update(quotedAt=at))):
            for at in ('2026-06-30T10:00:00+01:00', '2026-06-30T09:00:00', '2026-06-30T09:00:00.5Z', '2026-06-30'):
                data = fields.example(tag)
                put(data, at)
                self.assertRegex(str(fields.answer(fields.engine(tag), data)), '^refused:INVALID_', f'{tag} {at}')
        data = fields.example(VENDOR)
        data['evidence'][0]['receivedOn'] = '2026-06-01T00:00:00Z'
        self.assertRegex(str(fields.answer(fields.engine(VENDOR), data)), '^refused:INVALID_')

    def test_the_report_repeats_and_keeps_unreviewed_versions_apart(self):
        self.assertEqual(json.dumps(fields.report(), sort_keys=True), json.dumps(self.report, sort_keys=True))
        declared = {file.stem for file in fields.DECLARATIONS.glob('*.json') if not file.stem.endswith('-example')}
        self.assertEqual(set(self.report['unreviewed']['fields']) | set(self.report['versions']), declared)
        self.assertFalse(set(self.report['unreviewed']['fields']) & set(self.report['versions']))
        self.assertGreater(self.report['unreviewed']['datedFields'], 0)
        for one in self.report['versions'].values():
            self.assertEqual(one['exemptionsAccepted'], 0)  # no methodology owner has accepted one yet
            self.assertTrue(one['cannotExpress'])


if __name__ == '__main__':
    unittest.main()
