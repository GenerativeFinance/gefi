"""Provider-integrity fixtures fed to every entry point that consumes dated data (#1238), slice 1.

Built on the #1237 leakage table (``test_leakage_conformance.py``): the same entry-point adapters where they exist,
the same ``used`` / ``ignored`` / ``refused:<code>`` vocabulary, and the same rule that the test fails when a current
decision changes without the table changing with it. Test code only: no producer, declaration or retained result
changes, and nothing here calls a real provider.

Families (columns):

  control                valid control row: removing it (or changing its value, for index-addressed inputs) must
                         change the output, so nothing passes by refusing everything
  stale                  the latest observation is older than the entry point's declared maximum age at the decision
                         time; where no maximum age is declared, one year older than the decision
  currency_geography     an observation whose currency or region differs from the declared instrument or target
  conflicting_providers  the same key and timestamp from two sources with different values (for corporate actions:
                         the same action under two identifiers, or given twice)
  altered_history        an observation already used at an earlier origin reappears with a different value and no
                         new vintage
  missing_observation    one required period or field absent
  provider_fallback      a substitute feed after a timeout or rate limit, with different values and freshness. The
                         cell records what the entry point did with it, and ``FALLBACK_EXPOSURE`` records whether
                         the output exposes the source identity and the substitute's freshness.

A cell is ``(current, required)`` or ``(current, required, link)``:

* current:  ``used``, ``ignored``, ``flagged``, ``refused:<the entry point's own code>``, ``not_applicable`` (the
  family has no expression in the input format; the adapter says why), or ``not_run`` (this slice has no adapter
  for the cell yet; never counted as a pass, and every one is in the hand-kept ``NOT_RUN_INVENTORY``);
* required: ``used`` (the control), ``refuse`` (the entry point already declares a rule for this fault), or
  ``owner`` (no rule is declared: the decision is one of #1238's open owner questions, never guessed here);
* link: for a ``refuse`` cell whose current decision differs, the open model issue that owns the fix; for an
  ``owner`` cell, the owner question (``Q1``: maximum age, provider precedence and fallback per source; ``Q3``:
  refuse, flag or use where no rule is declared).

Slice 1 covers every family for cash, runway, working capital (period and collections) and fund performance, and
the two measured cases #1238 names: the euro-area row on the three GF-M01 routes and the duplicated split on the
GF-M68 prepared and direct routes. The other #1237 entry points and the TypeScript twins are ``not_run`` rows of
``NOT_RUN_INVENTORY``. Making this table fail a required lane is a later proposal after the 30-PR pilot.
"""
from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

EVALUATION = Path(__file__).resolve().parents[1]
PLATFORM = EVALUATION.parent
QUANT = PLATFORM / 'services/quant-engine'
for path in (EVALUATION, QUANT, Path(__file__).resolve().parent):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from gefi_quant.cash import NumericalError, project_cash  # noqa: E402
from gefi_quant.fund_performance import fund_performance  # noqa: E402
from gefi_quant.runway import plan_runway  # noqa: E402
from gefi_quant.working_capital import schedule_collections, working_capital_period  # noqa: E402
import test_leakage_conformance as leakage  # noqa: E402

FAMILIES = ('control', 'stale', 'currency_geography', 'conflicting_providers', 'altered_history',
            'missing_observation', 'provider_fallback')
NOT_APPLICABLE, NOT_RUN = 'not_applicable', 'not_run'
OWNER, REFUSE = 'owner', 'refuse'


def fixture(path, case_id):
    cases = json.loads((PLATFORM / path).read_text())['cases']
    return deepcopy(next(case['input'] for case in cases if case['id'] == case_id))


def code_of(error):
    return leakage.code_of(error)


def keys_and_strings(value, keys=None, strings=None):
    keys, strings = set() if keys is None else keys, set() if strings is None else strings
    if isinstance(value, dict):
        for key, item in value.items():
            keys.add(key)
            keys_and_strings(item, keys, strings)
    elif isinstance(value, list):
        for item in value:
            keys_and_strings(item, keys, strings)
    elif isinstance(value, str):
        strings.add(value)
    return keys, strings


class Adapter:
    """One entry point. A family method returns {'reference', 'mutated'[, 'probe']} or raises NotApplicable."""
    name = issue = None
    refusals = (NumericalError, ValueError, leakage.Refused)
    not_applicable = {}
    not_run = ()

    def base(self):
        raise NotImplementedError

    def run(self, request):
        raise NotImplementedError

    def view(self, output):
        return output

    def flagged(self, output):
        return False

    def observe(self, request):
        return self.view(self.run(request))

    def outcome(self, request, reference_request):
        reference = self.observe(reference_request)
        try:
            raw = self.run(request)
        except self.refusals as error:
            return 'refused:' + code_of(error), None
        if self.flagged(raw) and not self.flagged(self.run(reference_request)):
            return 'flagged', raw
        return ('ignored' if self.view(raw) == reference else 'used'), raw

    def decide(self, family):
        if family in self.not_run:
            return NOT_RUN, None, None, None
        method = getattr(self, family, None)
        if method is None:
            return NOT_APPLICABLE, self.not_applicable.get(family), None, None
        spec = method(self.base())
        decision, raw = self.outcome(spec['mutated'], spec['reference'])
        probe = self.outcome(spec['probe'], spec['reference'])[0] if 'probe' in spec else None
        return decision, None, probe, (raw, spec.get('marker'))


# Cash component ----------------------------------------------------------------------------------------------
class Cash(Adapter):
    name, issue = 'cash.project_cash', '#113'
    not_applicable = {
        'stale': 'no observation date or age field: freshness is checked by callers (runway sourceObservedOn)',
        'altered_history': 'one projection per call: no earlier origin or vintage in the input to compare against',
        'missing_observation': 'receipts and payments are monthly rates, not an observation series; a missing '
                               'required field is refused by the field check before any value is read',
    }

    def base(self):
        return fixture('packages/calc/fixtures/cash-flow-v1.json', 'constant-burn')

    def run(self, request):
        return project_cash(request)

    @staticmethod
    def event(currency='USD', amount='-500', identity='ctl'):
        return {'id': identity, 'date': '2026-02-15', 'amountMinor': amount, 'currency': currency}

    def control(self, base):
        return {'reference': base, 'mutated': {**base, 'events': [self.event()]}}

    def currency_geography(self, base):
        return {'reference': base, 'mutated': {**base, 'events': [self.event('EUR')]},
                'probe': {**base, 'events': [self.event()]}}

    def conflicting_providers(self, base):
        return {'reference': {**base, 'events': [self.event()]},
                'mutated': {**base, 'events': [self.event(), self.event(amount='-900')]}}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': {**base, 'monthlyReceiptsMinor': '1200'}, 'marker': None}


# Runway (GF-M38) ------------------------------------------------------------------------------------------------
class Runway(Adapter):
    name, issue = 'runway.plan_runway', '#113'
    not_applicable = {
        'altered_history': 'one projection per call: no earlier origin or vintage in the input to compare against',
        'missing_observation': 'recurring receipts and payments are monthly rates, not an observation series',
    }

    def base(self):
        return fixture('packages/calc/fixtures/runway-v1.json', 'base-recurring')

    def run(self, request):
        return plan_runway(request)

    def flagged(self, output):
        return bool(output['warnings'])

    def control(self, base):
        return {'reference': base, 'mutated': {**base, 'funding': [{'id': 'seed', 'date': '2026-02-01', 'amountMinor': '5000'}]}}

    def stale(self, base):
        # Declared rule: maxAgeDays 7 with stalePolicy block; observed 366 days before the start date.
        return {'reference': base, 'mutated': {**base, 'sourceObservedOn': '2024-12-31'}}

    def currency_geography(self, base):
        event = {'id': 'fx', 'date': '2026-02-15', 'amountMinor': '-500', 'currency': 'EUR'}
        cash = deepcopy(base['cash'])
        probe = deepcopy(cash)
        cash['events'] = [event]
        probe['events'] = [{**event, 'currency': 'USD'}]
        return {'reference': base, 'mutated': {**base, 'cash': cash}, 'probe': {**base, 'cash': probe}}

    def conflicting_providers(self, base):
        round_ = {'id': 'seed', 'date': '2026-02-01', 'amountMinor': '5000'}
        return {'reference': {**base, 'funding': [round_]},
                'mutated': {**base, 'funding': [round_, {**round_, 'amountMinor': '7000'}]}}

    def provider_fallback(self, base):
        # Substitute feed: older observation (within the declared age) with different receipts.
        cash = {**base['cash'], 'monthlyReceiptsMinor': '1200'}
        return {'reference': base, 'mutated': {**base, 'cash': cash, 'sourceObservedOn': '2025-12-26'}, 'marker': '2025-12-26'}


# Working capital (GF-M49) ---------------------------------------------------------------------------------------
class WorkingCapitalPeriod(Adapter):
    name, issue = 'working_capital.working_capital_period', '#161'
    not_applicable = {
        'stale': 'period aggregates carry no observation date or age',
        'currency_geography': 'one currency for the whole period: no per-observation currency to disagree with it',
        'conflicting_providers': 'named period aggregates, not keyed rows: a second source cannot be expressed',
        'altered_history': 'one period per call: no earlier origin to compare against',
    }

    def base(self):
        return fixture('packages/calc/fixtures/working-capital-v1.json', 'reconciled-30-day-period')

    def run(self, request):
        return working_capital_period(request)

    def control(self, base):
        return {'reference': base, 'mutated': {**base, 'collectionsMinor': '2600'}}

    def missing_observation(self, base):
        # Declared rule: a required period value given as null is refused.
        return {'reference': base, 'mutated': {**base, 'collectionsMinor': None}}

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': {**base, 'collectionsMinor': '2400'}, 'marker': None}


class WorkingCapitalCollections(Adapter):
    name, issue = 'working_capital.schedule_collections', '#161'
    not_applicable = {
        'stale': 'invoices carry no observation date or age; asOfDate is the decision date',
        'altered_history': 'one schedule per call: no earlier origin to compare against',
    }

    def base(self):
        return {'currency': 'USD', 'minorDigits': 2, 'asOfDate': '2026-02-01', 'endExclusive': '2026-04-01', 'delayDays': 0,
                'invoices': [{'id': 'a', 'dueDate': '2026-02-15', 'unpaidMinor': '1000', 'currency': 'USD'}]}

    def run(self, request):
        return schedule_collections(request)

    def invoice(self, identity='ctl', currency='USD', amount='300', due='2026-03-01'):
        return {'id': identity, 'dueDate': due, 'unpaidMinor': amount, 'currency': currency}

    def control(self, base):
        return {'reference': base, 'mutated': {**base, 'invoices': base['invoices'] + [self.invoice()]}}

    def currency_geography(self, base):
        return {'reference': base, 'mutated': {**base, 'invoices': base['invoices'] + [self.invoice(currency='EUR')]},
                'probe': {**base, 'invoices': base['invoices'] + [self.invoice()]}}

    def conflicting_providers(self, base):
        return {'reference': {**base, 'invoices': base['invoices'] + [self.invoice()]},
                'mutated': {**base, 'invoices': base['invoices'] + [self.invoice(), self.invoice(amount='500')]}}

    def missing_observation(self, base):
        # A required due date absent: the entry point's declared treatment is the missing_due_date status.
        return {'reference': {**base, 'invoices': base['invoices'] + [self.invoice()]},
                'mutated': {**base, 'invoices': base['invoices'] + [self.invoice(due=None)]}}

    def flagged(self, output):
        return output['amountByStatusMinor']['missing_due_date'] != '0'

    def provider_fallback(self, base):
        return {'reference': base, 'mutated': {**base, 'invoices': [{**base['invoices'][0], 'unpaidMinor': '1100'}]},
                'marker': None}


# Fund performance (GF-M40) -------------------------------------------------------------------------------------
class FundPerformance(Adapter):
    name, issue = 'fund_performance.fund_performance', '#152'
    not_applicable = {
        'altered_history': 'one as-of per call: no earlier origin or vintage in the input to compare against',
        'missing_observation': 'flows are explicit records; an absent flow is not distinguishable from no flow, and '
                               'a missing required field is refused by the field check',
    }

    def base(self):
        return fixture('services/quant-engine/tests/fund-performance-fixtures.json', 'gross-net-and-nav')

    def run(self, request):
        return fund_performance(request)

    def flagged(self, output):
        return output['gross']['markFreshness']['status'] == 'stale'

    def with_gross(self, base, **change):
        out = deepcopy(base)
        out['gross'].update(change)
        return out

    def flow(self, currency='USD', amount='10', identity='ctl'):
        return {'id': identity, 'date': '2026-06-01', 'contributionMinor': amount, 'distributionMinor': '0', 'currency': currency}

    def control(self, base):
        return {'reference': base, 'mutated': self.with_gross(base, flows=base['gross']['flows'] + [self.flow()])}

    def stale(self, base):
        # Declared rule: maxMarkAgeDays 0 with stalePolicy block; mark one year before the as-of date.
        return {'reference': base, 'mutated': self.with_gross(base, markDate='2026-01-01')}

    def currency_geography(self, base):
        return {'reference': base, 'mutated': self.with_gross(base, flows=base['gross']['flows'] + [self.flow('EUR')]),
                'probe': self.with_gross(base, flows=base['gross']['flows'] + [self.flow()])}

    def conflicting_providers(self, base):
        flows = base['gross']['flows']
        return {'reference': self.with_gross(base, flows=flows + [self.flow()]),
                'mutated': self.with_gross(base, flows=flows + [self.flow(), self.flow(amount='20')])}

    def provider_fallback(self, base):
        # Substitute mark: different NAV and an older mark date (allowed by the warning policy).
        out = self.with_gross(base, residualValueMinor='95', markDate='2026-12-31')
        out['stalePolicy'] = 'allow_with_warning'
        ref = deepcopy(base)
        ref['stalePolicy'] = 'allow_with_warning'
        return {'reference': ref, 'mutated': out, 'marker': '2026-12-31'}


# GF-M01: the euro-area row on all three routes ----------------------------------------------------------------
class GFM01Route(Adapter):
    issue = '#1244'
    route = None
    not_run = ('stale', 'conflicting_providers', 'altered_history', 'missing_observation', 'provider_fallback')

    def __init__(self):
        self.inner = self.route()
        self.name = self.inner.name

    def base(self):
        return self.inner.base()

    def run(self, request):
        return self.inner.run(request)

    def view(self, output):
        return self.inner.view(output)

    def control(self, base):
        return self.inner.control(base)

    def currency_geography(self, base):
        # The February v2 indicator (the control row) relabelled as euro area. The issue's reproduction.
        i = leakage.m01_find(base, '2024-02', 2)
        mutated = deepcopy(base)
        mutated['releases'][i]['geography'] = 'EA'
        return {'reference': leakage.m01_without(base, i), 'mutated': mutated, 'probe': base}


class GFM01Direct(GFM01Route):
    route = leakage.GFM01Direct


class GFM01Calendar(GFM01Route):
    route = leakage.GFM01Calendar


class GFM01Factor(GFM01Route):
    route = leakage.GFM01Factor


# GF-M68: the duplicated split on the prepared and direct routes ---------------------------------------------
class GFM68Prepared(Adapter):
    name, issue = 'GF-M68 prepared (point-in-time) route', '#180'
    not_run = ('stale', 'currency_geography', 'altered_history', 'missing_observation', 'provider_fallback')

    def __init__(self):
        self.inner = leakage.GFM68()

    def base(self):
        return self.inner.base()

    def run(self, request):
        return self.inner.run(request)

    def view(self, output):
        return self.inner.view(output)

    def control(self, base):
        return self.inner.control(base)

    def conflicting_providers(self, base):
        # The same 2:1 split of SPLIT recorded a second time under another identifier.
        mutated = deepcopy(base)
        row = deepcopy(base['corporateActions'][self.inner.locate(base, 'corporateActions', 'split-SPLIT')])
        row['recordId'] = row['payload']['sourceId'] = 'split-SPLIT-second-source'
        mutated['corporateActions'].append(row)
        return {'reference': base, 'mutated': mutated}


class GFM68Direct(Adapter):
    name, issue = 'GF-M68 direct screen', '#180'
    not_run = ('stale', 'currency_geography', 'altered_history', 'missing_observation', 'provider_fallback')

    def __init__(self):
        self.inner = leakage.GFM68()

    def base(self):
        period = self.inner.data['periods'][self.inner.PERIOD]
        config, _ = self.inner.study.project({'collections': self.inner.base()}, period, self.inner.protocol, 'availability-guarded')
        return config

    def run(self, request):
        from gefi_quant.momentum_screener import momentum_screener
        return momentum_screener(request)

    def view(self, output):
        return self.inner.view(output)

    def split(self, base):
        return next(a for a in base['corporateActions'] if a['securityId'] == 'SPLIT')

    def control(self, base):
        return {'reference': {**base, 'corporateActions': [a for a in base['corporateActions'] if a is not self.split(base)]},
                'mutated': base}

    def conflicting_providers(self, base):
        # The identical split row given twice.
        return {'reference': base, 'mutated': {**base, 'corporateActions': base['corporateActions'] + [deepcopy(self.split(base))]}}


ADAPTERS = (GFM01Direct, GFM01Calendar, GFM01Factor, GFM68Prepared, GFM68Direct, Cash, Runway,
            WorkingCapitalPeriod, WorkingCapitalCollections, FundPerformance)

# --------------------------------------------------------------------------------------------- the table
U, NA, NR = 'used', (NOT_APPLICABLE, NOT_APPLICABLE), (NOT_RUN, NOT_RUN)
CONTROL = (U, U)


def r(code, required, link=None):
    return ('refused:' + code, required) + ((link,) if link else ())


def owner(current, question='Q3'):
    return (current, OWNER, question)


M01_PENDING = {'stale': NR, 'conflicting_providers': NR, 'altered_history': NR, 'missing_observation': NR,
               'provider_fallback': NR}
M68_PENDING = {'stale': NR, 'currency_geography': NR, 'altered_history': NR, 'missing_observation': NR,
               'provider_fallback': NR}

TABLE = {
    # #1238's measurement: the foreign-labelled row is used as domestic data by the direct route only.
    'GF-M01 direct nowcast': {'control': CONTROL, 'currency_geography': (U, REFUSE, '#1244'), **M01_PENDING},
    'GF-M01 release calendar': {'control': CONTROL, 'currency_geography': r('GEOGRAPHY_MISMATCH', REFUSE), **M01_PENDING},
    'GF-M01 factor bridge': {'control': CONTROL, 'currency_geography': r('GEOGRAPHY_MISMATCH', REFUSE), **M01_PENDING},
    # The duplicated split changes the screen on both routes; no precedence or de-duplication rule is declared.
    'GF-M68 prepared (point-in-time) route': {'control': CONTROL, 'conflicting_providers': owner(U, 'Q1'), **M68_PENDING},
    'GF-M68 direct screen': {'control': CONTROL, 'conflicting_providers': owner(U, 'Q1'), **M68_PENDING},
    'cash.project_cash': {
        'control': CONTROL, 'stale': NA, 'currency_geography': r('CURRENCY_MISMATCH', REFUSE),
        'conflicting_providers': owner('refused:EVENT_ID', 'Q1'), 'altered_history': NA,
        'missing_observation': NA, 'provider_fallback': owner(U, 'Q1')},
    'runway.plan_runway': {
        'control': CONTROL, 'stale': r('STALE_INPUT', REFUSE), 'currency_geography': r('CURRENCY_MISMATCH', REFUSE),
        'conflicting_providers': owner('refused:FUNDING_ID', 'Q1'), 'altered_history': NA, 'missing_observation': NA,
        'provider_fallback': owner(U, 'Q1')},
    'working_capital.working_capital_period': {
        'control': CONTROL, 'stale': NA, 'currency_geography': NA, 'conflicting_providers': NA, 'altered_history': NA,
        'missing_observation': r('MISSING_OBSERVATION', REFUSE), 'provider_fallback': owner(U, 'Q1')},
    'working_capital.schedule_collections': {
        'control': CONTROL, 'stale': NA, 'currency_geography': r('CURRENCY_MISMATCH', REFUSE),
        'conflicting_providers': owner('refused:INVOICE_ID', 'Q1'), 'altered_history': NA,
        # Flagged as missing_due_date and kept out of scheduled collections; no rule says refuse or use.
        'missing_observation': owner('flagged'), 'provider_fallback': owner(U, 'Q1')},
    'fund_performance.fund_performance': {
        'control': CONTROL, 'stale': r('STALE_MARK', REFUSE), 'currency_geography': r('FX_REQUIRED', REFUSE),
        'conflicting_providers': owner('refused:DUPLICATE_FLOW', 'Q1'), 'altered_history': NA,
        'missing_observation': NA, 'provider_fallback': owner('flagged', 'Q1')},
}

# What a provider_fallback output exposes: (source identity, the substitute's freshness). None: no freshness input.
FALLBACK_EXPOSURE = {
    'cash.project_cash': (False, None),
    'runway.plan_runway': (False, True),
    'working_capital.working_capital_period': (False, None),
    'working_capital.schedule_collections': (False, None),
    'fund_performance.fund_performance': (False, True),
}

# Every entry point and family this slice does not run. Hand-listed so that closing a gap is a visible change.
NOT_RUN_INVENTORY = {
    **{route: sorted(M01_PENDING) for route in ('GF-M01 direct nowcast', 'GF-M01 release calendar', 'GF-M01 factor bridge')},
    **{route: sorted(M68_PENDING) for route in ('GF-M68 prepared (point-in-time) route', 'GF-M68 direct screen')},
    # The remaining #1237 entry points: no provider-integrity adapter yet.
    **{entry: sorted(FAMILIES) for entry in (
        'GF-M67 ranking walk-forward', 'GF-M04 ECB vintages', 'GF-M05 source vintage', 'GF-M63 calendar rule replay',
        'GF-M63 point-in-time replay',
        'GF-M54 purged replay', 'GF-M52 nested replay', 'GF-M53 event replay', 'GF-M55 release replay',
        'GF-M51 trend experiment', 'GF-M02 portfolio experiment', 'GF-M61 merger availability')},
    # TypeScript twins, recorded side by side with Python in a later slice (differences link #113 / #161).
    **{twin: sorted(FAMILIES) for twin in ('calc runway.ts', 'calc working-capital.ts', 'calc cash-flow.ts')},
}


def observe_all():
    out = {}
    for cls in ADAPTERS:
        adapter = cls()
        out[adapter.name] = (adapter, {family: adapter.decide(family) for family in FAMILIES})
    return out


class ProviderIntegrityTableTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.observed = observe_all()

    def test_one_row_per_entry_point_and_one_column_per_family(self):
        self.assertEqual(sorted(TABLE), sorted(self.observed))
        for entry, row in TABLE.items():
            self.assertEqual(sorted(row), sorted(FAMILIES), entry)

    def test_every_leakage_entry_point_is_a_row_or_listed_not_run(self):
        covered = set(TABLE) | set(NOT_RUN_INVENTORY)
        for name in leakage.TABLE:
            self.assertTrue(name in covered or any(name.split(' ')[0] in entry for entry in TABLE), name)
        for extra in ('cash.project_cash', 'runway.plan_runway', 'working_capital.working_capital_period',
                      'fund_performance.fund_performance'):
            self.assertIn(extra, TABLE)

    def test_current_decisions_match_the_table(self):
        for entry, (adapter, decisions) in self.observed.items():
            for family, (decision, reason, _, _) in decisions.items():
                with self.subTest(entry=entry, family=family):
                    self.assertEqual(decision, TABLE[entry][family][0],
                                     f'{entry} / {family}: current decision changed from {TABLE[entry][family][0]!r} to '
                                     f'{decision!r}; update the provider-integrity table in the same change'
                                     + (f' ({reason})' if reason else ''))
                    if decision == NOT_APPLICABLE:
                        self.assertIn(family, adapter.not_applicable, f'{entry} / {family}: state why the family does not apply')

    def test_required_decisions_and_links(self):
        for entry, row in TABLE.items():
            issue = next(cls for cls in ADAPTERS if cls().name == entry).issue
            for family, (current, required, *link) in row.items():
                with self.subTest(entry=entry, family=family):
                    if current in (NOT_APPLICABLE, NOT_RUN):
                        self.assertEqual((required, link), (current, []))
                        self.assertNotEqual(family, 'control')
                    elif family == 'control':
                        self.assertEqual((current, required, link), (U, U, []))
                    elif required == OWNER:
                        self.assertIn(link, (['Q1'], ['Q3']), 'an owner cell names its open question')
                    else:
                        self.assertEqual(required, REFUSE)
                        accepted = current.startswith('refused:')
                        # A refuse cell that is not refused is recorded, not accepted, and names the model issue.
                        self.assertEqual(link, [] if accepted else [issue])

    def test_recorded_not_accepted_inventory(self):
        gaps = sorted((entry, family, cell[2]) for entry, row in TABLE.items() for family, cell in row.items()
                      if cell[1] == REFUSE and len(cell) == 3)
        self.assertEqual(gaps, [('GF-M01 direct nowcast', 'currency_geography', '#1244')])

    def test_every_entry_point_uses_the_valid_control(self):
        for entry, (_, decisions) in self.observed.items():
            with self.subTest(entry=entry):
                self.assertEqual(decisions['control'][0], 'used')

    def test_refused_cells_with_a_probe_are_not_vacuous(self):
        probed = 0
        for entry, (_, decisions) in self.observed.items():
            for family, (decision, _, probe, _) in decisions.items():
                if probe is not None:
                    probed += 1
                    with self.subTest(entry=entry, family=family):
                        self.assertEqual(probe, 'used', f'{entry} / {family}: the same row without the fault must be used')
        # currency/geography only: the three GF-M01 routes (the unmodified US row), cash, runway, collections, fund.
        self.assertEqual(probed, 7)

    def test_fallback_exposure(self):
        for entry, (exposes_source, exposes_freshness) in FALLBACK_EXPOSURE.items():
            raw, marker = self.observed[entry][1]['provider_fallback'][3]
            keys, strings = keys_and_strings(raw)
            with self.subTest(entry=entry):
                self.assertEqual(any(k.lower() in ('source', 'sourceid', 'provider', 'providerid', 'vintage') for k in keys),
                                 exposes_source)
                self.assertEqual(None if marker is None else marker in strings, exposes_freshness)

    def test_not_run_inventory_is_complete(self):
        for entry, row in TABLE.items():
            pending = sorted(family for family, cell in row.items() if cell[0] == NOT_RUN)
            self.assertEqual(pending, NOT_RUN_INVENTORY.get(entry, []), entry)


class SeededFaultTests(unittest.TestCase):
    """A seeded fault per family changes a cell and the table test names the entry point and family."""

    def mismatch(self, adapter, family):
        decision = adapter.decide(family)[0]
        return decision != TABLE[adapter.name][family][0], decision

    def test_removing_the_cash_currency_comparison_changes_the_cell(self):
        import gefi_quant.cash as cash
        source = (QUANT / 'gefi_quant/cash.py').read_text()
        self.assertIn('CURRENCY_MISMATCH', source)
        original = cash.project_cash

        def without_currency_check(config):
            relabelled = deepcopy(config)
            for event in relabelled.get('events', []):
                event['currency'] = relabelled['currency']
            return original(relabelled)
        adapter = Cash()
        adapter.run = without_currency_check
        changed, decision = self.mismatch(adapter, 'currency_geography')
        self.assertTrue(changed)
        self.assertEqual(decision, 'used')

    def test_seeded_faults_per_family(self):
        # Each seeded producer change is applied to a scratch adapter only; the table must notice it.
        seeds = {
            'stale': (Runway, lambda run: lambda c: run({**c, 'stalePolicy': 'allow_with_warning'})),
            'currency_geography': (WorkingCapitalCollections,
                                   lambda run: lambda c: run({**c, 'invoices': [{**i, 'currency': c['currency']} for i in c['invoices']]})),
            'conflicting_providers': (FundPerformance, lambda run: lambda c: run(_dedupe_flows(c))),
            'missing_observation': (WorkingCapitalPeriod,
                                    lambda run: lambda c: run({**c, 'collectionsMinor': c['collectionsMinor'] or '0'})),
            'provider_fallback': (Runway, lambda run: lambda c: _refuse_substitute(run, c)),
        }
        for family, (cls, seed) in seeds.items():
            adapter = cls()
            adapter.run = seed(adapter.run)
            with self.subTest(family=family, entry=adapter.name):
                changed, decision = self.mismatch(adapter, family)
                self.assertTrue(changed, f'{adapter.name} / {family}: seeded fault left the cell at {decision!r}')


def _dedupe_flows(config):
    out = deepcopy(config)
    for side in ('gross', 'net'):
        seen, flows = set(), []
        for flow in out[side]['flows']:
            if flow['id'] not in seen:
                seen.add(flow['id'])
                flows.append(flow)
        out[side]['flows'] = flows
    return out


def _refuse_substitute(run, config):
    if config['sourceObservedOn'] != '2025-12-28':
        raise NumericalError('SUBSTITUTE_SOURCE', 'sourceObservedOn')
    return run(config)


if __name__ == '__main__':
    unittest.main()
