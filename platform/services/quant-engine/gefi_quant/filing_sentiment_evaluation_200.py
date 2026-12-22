"""Chronological GF-M03 span scoring with an explicit publication cutoff."""
from .cash import NumericalError
from .filing_sentiment import evaluate_spans as score_spans
from .forecast_common import choice, registration, rows, utc
from .reference_common import fields

VERSION = 'filing-sentiment-evaluation-2.0.0'


def evaluate_spans(request):
    """Keep the fixed span metrics and reject documents on the wrong side of the split."""
    fields(request, 'registration documents', 'evaluation')
    cutoff = registration(request['registration'], ())['cutoff']
    for index, doc in enumerate(rows(request['documents'], 'documents', 10000, 2)):
        path = f'documents.{index}'
        fields(doc, 'filingId issuerId publishedAt split abstained sectionLengths predicted gold', path)
        split = choice(doc['split'], ('train', 'test'), f'{path}.split')
        field = f'{path}.publishedAt'
        published = utc(doc['publishedAt'], field)
        if split == 'train' and published > cutoff:
            raise NumericalError('TRAINING_AFTER_CUTOFF', field)
        if split == 'test' and published <= cutoff:
            raise NumericalError('HOLDOUT_BEFORE_CUTOFF', field)
    result = score_spans(request)
    return {**result, 'evaluationVersion': VERSION,
            'informationCutoff': request['registration']['informationCutoff']}
