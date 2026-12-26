"""GF-M13 successors that answer malformed input with a typed refusal or a review item, never a crash.

The 1.0.0 modules are pinned by declarations and retained results, so they are not edited. Each entry here calls the
retained one and returns the same result under a new version, except for two kinds of input that crashed it:

- a list or object where a field name, check type, document id, shipment id or label is expected raised TypeError. It is
  now refused with the code the retained producer gives for an unknown name in that place;
- a shipment date near the year 9999 pushed the presentation period past the last date Python can hold and raised
  OverflowError. The date can come from the text of a document, so the field goes to review instead.

`trade_doc_bundle.measure_latency` has no successor: its output is a wall-clock measurement that cannot be replayed.
"""
from copy import deepcopy
from datetime import date

from . import trade_doc_bundle as bundle
from . import trade_doc_presentation as presentation
from . import trade_doc_recon as recon
from .cash import NumericalError
from .reference_common import metadata

RECON_VERSION = 'trade-doc-recon-1.1.0'
PRESENTATION_VERSION = 'trade-doc-presentation-1.1.0'
BUNDLE_VERSION = 'trade-doc-bundle-1.1.0'
BUNDLE_CONFIDENCE_VERSION = 'trade-doc-bundle-confidence-1.1.0'
EXTRACTION_EVALUATION_VERSION = 'trade-doc-extraction-evaluation-1.0.0'
FIELD_TYPE_EVALUATION_VERSION = 'trade-doc-field-type-evaluation-1.0.0'
PAGE_INTEGRITY_EVALUATION_VERSION = 'trade-doc-page-integrity-evaluation-1.0.0'

OUT_OF_RANGE = 'presentation_period_end_out_of_range'
PERIOD_RULE = ('a shipment date whose presentation period would end after 9999-12-31 is routed to review '
               f'({OUT_OF_RANGE}) and never used in a check')

DOCUMENT_FIELD = ('documents * fields * field', 'UNKNOWN_FIELD')
RECON_NAMES = (('ruleSet checks * type', 'INVALID_CHECK_TYPE'), ('ruleSet checks * left field', 'UNKNOWN_FIELD'),
               ('ruleSet checks * right field', 'UNKNOWN_FIELD'), DOCUMENT_FIELD)
PRESENTATION_NAMES = (('documents * shipmentId', 'UNKNOWN_SHIPMENT'), DOCUMENT_FIELD)
BUNDLE_NAMES = (DOCUMENT_FIELD, *((f'partyChecks * {side} {key}', code) for side in ('left', 'right')
                                  for key, code in (('documentId', 'UNKNOWN_DOCUMENT'), ('field', 'NOT_PARTY_FIELD'))))


def require_names(value, names):
    """Refuse a list or object at any path in `names`. Every other shape error is left to the retained producer."""
    for path, code in names:
        _walk(value, path.split(), code, '')


def _walk(value, path, code, at):
    if not path:
        if isinstance(value, (list, dict)):
            raise NumericalError(code, at)
    elif path[0] == '*':
        for i, item in enumerate(value if isinstance(value, list) else ()):
            _walk(item, path[1:], code, f'{at}[{i}]')
    elif isinstance(value, dict) and path[0] in value:
        _walk(value[path[0]], path[1:], code, f'{at}.{path[0]}' if at else path[0])


def _computes(c):
    # Any other assurance value is blocked or refused by the retained producer before it reads the input.
    return isinstance(c, dict) and c.get('requestedAssurance') == 'none'


def _run(function, version, names, c):
    if _computes(c):
        require_names(c, names)
    return {**function(c), 'modelVersion': version}


def reconcile_documents(c):
    return _run(recon.reconcile_documents, RECON_VERSION, RECON_NAMES, c)


def check_bundle(c):
    return _run(bundle.check_bundle, BUNDLE_VERSION, BUNDLE_NAMES, c)


def check_bundle_with_extraction_confidence(c):
    return _run(bundle.check_bundle_with_extraction_confidence, BUNDLE_CONFIDENCE_VERSION, BUNDLE_NAMES, c)


def _unreachable(c, threshold=None):
    """(document index, field index) of each usable shipment date whose presentation period cannot be represented."""
    cfg = presentation._config(c)
    threshold = cfg['threshold'] if threshold is None else threshold
    days, basis = cfg['credit']['periodDays'], cfg['credit']['basis']
    # Business days are found one at a time inside the calendar, so only the first step can leave the date range.
    step = days if basis == 'calendar' else min(days, 1)
    out = []
    for i, d in enumerate(c['documents']):
        for j, x in enumerate(d['fields']):
            if d['documentType'] != 'bill_of_lading' or x['field'] != 'shipmentDate':
                continue
            value, _ = recon._date(x['rawValue'])
            usable = value and recon.decimal(x['confidence'], 'confidence') >= threshold
            if usable and (date.max - value['_v']).days < step:
                out.append((i, j))
    return out


def _withhold(c, places):
    """A copy of the input whose out-of-range dates cannot be read, so the retained rules route them to review."""
    c = deepcopy(c)
    for i, j in places:
        c['documents'][i]['fields'][j]['rawValue'] = 'withheld'
    return c


def _in_calendar(function, c):
    try:
        return function(c)
    except OverflowError as error:
        # Out-of-range shipment dates are already withheld. What is left is a search for a business day that runs past
        # a calendar ending on 9999-12-31.
        raise NumericalError('CALENDAR_COVERAGE_RANGE', 'calendar.coverageEnd') from error


def check_presentation(c):
    places = []
    if _computes(c):
        require_names(c, PRESENTATION_NAMES)
        presentation.fields(c, presentation.CONFIG_FIELDS, 'tradeDocPresentation')
        meta = metadata(c, presentation.MODEL, PRESENTATION_VERSION)
        places = _unreachable(c)
    result = {**_in_calendar(presentation.check_presentation, _withhold(c, places) if places else c),
              'modelVersion': PRESENTATION_VERSION}
    if result['computationStatus'] == 'blocked':
        return result
    result['rules']['presentationPeriodRange'] = PERIOD_RULE
    if places:
        result['configurationSha256'] = meta['configurationSha256']
        raw = {c['documents'][i]['documentId']: c['documents'][i]['fields'][j]['rawValue'] for i, j in places}
        rows = [r for r in result['fields'] if r['field'] == 'shipmentDate' and r['documentId'] in raw]
        for row in rows:
            row.update(rawValue=raw[row['documentId']], reviewReasons=[OUT_OF_RANGE])
        for item in result['reviewQueue']:
            if item['item'] == 'field' and item['field'] == 'shipmentDate' and item['documentId'] in raw:
                item['reasons'] = [OUT_OF_RANGE]
    return result


def _within(prefix, names):
    return tuple((f'cases * {prefix} {path}', code) for path, code in names)


LABEL_NAMES = (('cases * fieldLabels * documentId', 'LABEL_UNKNOWN_DOCUMENT'), ('cases * fieldLabels * field', 'UNKNOWN_FIELD'))


def evaluate_extraction(c):
    return _run(recon.evaluate_extraction, EXTRACTION_EVALUATION_VERSION,
                (*_within('bundle', RECON_NAMES), *LABEL_NAMES, ('cases * discrepancyLabels *', 'LABEL_UNKNOWN_RULE')), c)


def evaluate_page_integrity(c):
    return _run(bundle.evaluate_page_integrity, PAGE_INTEGRITY_EVALUATION_VERSION,
                (*_within('bundle', BUNDLE_NAMES), ('cases * defectLabels * documentId', 'LABEL_UNKNOWN_DOCUMENT')), c)


def evaluate_field_types(c):
    if _computes(c):
        require_names(c, (*_within('presentation', PRESENTATION_NAMES), *LABEL_NAMES,
                          ('cases * discrepancyLabels * ruleId', 'LABEL_UNKNOWN_RULE'),
                          ('cases * discrepancyLabels * shipmentId', 'UNKNOWN_SHIPMENT')))
        for i, case in enumerate(c['cases'] if isinstance(c.get('cases'), list) else ()):
            # The baseline accepts every readable date whatever its confidence, so confidence is ignored here too. A
            # labelled case that cannot be scored is refused: withholding its date would change what is being measured.
            if isinstance(case, dict) and _computes(case.get('presentation')) and _unreachable(case['presentation'], 0):
                raise NumericalError('SHIPMENT_DATE_RANGE', f'cases[{i}].presentation.documents')
    return {**_in_calendar(presentation.evaluate_field_types, c), 'modelVersion': FIELD_TYPE_EVALUATION_VERSION}
