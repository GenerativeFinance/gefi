"""GF-M92 claims reserves 1.1.0: the amounts of 1.0.1, and a warning where the claims data is too old or too thin (#204).

1.0.1 projects each accident year from its latest known cell, whatever the valuation date is. If the newest diagonal was
forgotten, the result carries the new date and rests on old claims, and nothing says so. A development factor that comes
from a single accident year was not marked either. Here two lists name both. Every amount, status and refusal is that of
1.0.1, which is called unchanged.

- cohortsBehindValuationDate: accident years whose newest due cell is missing. A cell is due if it is one of the supplied
  ages and its date, the last day of a year, is on or before the valuation date.
- factorsFromOneYear: ages whose selected factor was observed in one accident year only. A factor of the analyst is not
  observed, so it is not listed.
"""
from .cash import day
from .reference_common import metadata
from .reserving import reserving as version_101

VERSION = 'reserving-1.1.0'


def _behind(c, cohorts):
    last = day(c['valuationDate'], 'valuationDate')
    full = last.year if (last.month, last.day) == (12, 31) else last.year - 1
    for cohort in cohorts:
        due = [age for age in c['developmentMonths'] if cohort['accidentYear'] + age // 12 - 1 <= full]
        latest = cohort['latestDevelopmentMonth']
        if due and (latest is None or latest < due[-1]):
            yield {'accidentYear': cohort['accidentYear'], 'latestDevelopmentMonth': latest, 'dueDevelopmentMonth': due[-1]}


def reserving(c):
    result = version_101(c)
    result.update(metadata(c, 'GF-M92', VERSION))
    if result['computationStatus'] == 'blocked':
        return result
    return {**result, 'cohortsBehindValuationDate': list(_behind(c, result['cohorts'])),
            'factorsFromOneYear': [row['fromMonth'] for row in result['factors'] if row['status'] == 'observed' and len(row['pairedAccidentYears']) == 1]}
