"""GF-M72 news signal, version 1.1.0 (#184): texts that differ in a number, a sign or a symbol are different texts.

Version 1.0.0 drops every character that is not a letter or a digit before it compares texts. "+5%" and "-5%" are
then the same report, and so are "1.5%" and "15%": the later one and its label disappear from the signal. Its window
also raises an untyped error when it starts before year 1. Version 1.0.0 stays unchanged.
"""
from datetime import datetime, timedelta, timezone
from fractions import Fraction as F
from hashlib import sha256
import re
import unicodedata
from .reference_common import fields, metadata, blocked, ratio
from .sentiment_signal import LABELS, MODEL, SIGNAL_FIELDS, UNITS, parse

VERSION = 'sentiment-signal-1.1.0'
FIRST = datetime.min.replace(tzinfo=timezone.utc)


def stamp(moment):
    return moment.replace(tzinfo=None).isoformat() + 'Z'  # strftime drops the leading zeros of a year before 1000


def comparable(text):
    """Lower case, one space between words, no punctuation. Kept: a percent sign, and what stands before a digit."""
    text = unicodedata.normalize('NFC', text.lower()).replace('\u2212', '-')
    text = ''.join('-' if unicodedata.category(ch) == 'Pd' else ch for ch in text if ch.isspace() or unicodedata.category(ch) not in ('Cc', 'Cf'))
    plain = ' '.join(text.split())
    kept = [ch for at, ch in enumerate(plain) if not unicodedata.category(ch).startswith('P') or ch in '%\u2030'
            or re.match(r'-\s?\d|[.,(/:]\d', plain[at:at + 3])]
    return unicodedata.normalize('NFC', ' '.join(''.join(kept).split())) or plain  # a text of punctuation only stands for itself


def digest(text):
    return sha256(comparable(text).encode()).hexdigest()


def clusters_at(docs, at):
    """One group per text as it stood at `at`; the earliest document of a group stands for it."""
    excluded, groups = [], {}
    for d in docs:
        visible = [v for v in d['versions'] if v[1] <= at]
        reason = 'unlicensed' if not d['licensed'] else None if visible else 'not_yet_published'
        if reason:
            excluded.append({'documentId': d['documentId'], 'reason': reason})
        else:
            groups.setdefault(digest(visible[-1][2]), []).append({**d, 'versionId': visible[-1][0], 'withheld': len(d['versions']) - len(visible)})
    for members in groups.values():
        members.sort(key=lambda m: (m['first'], m['documentId']))
    return sorted(groups.items()), excluded


def issuer_signal(issuer, mine, p):
    row = {'issuerId': issuer, 'horizonDays': p['horizon'], 'clusterCount': len(mine)}
    if not mine:
        return {**row, 'status': 'no_sources', 'signal': None, 'agreement': None, 'labelCounts': dict.fromkeys(LABELS, 0),
                'majorityLabels': [], 'flags': ['no_sources'], 'newestClusterFirstPublishedAt': None, 'attribution': []}
    n = len(mine)
    counts = {k: sum(r['label'][0] == k for r in mine) for k in LABELS}
    agreement, newest = F(max(counts.values()), n), max(r['members'][0]['first'] for r in mine)
    flags = ['stale'] if p['at'] - newest > timedelta(hours=p['stale']) else []
    if counts['positive'] and counts['negative'] and agreement < p['threshold']:
        flags.append('contradictory')
    return {**row, 'status': 'computed_provisional', 'signal': ratio(sum(r['label'][1] for r in mine) / n), 'agreement': ratio(agreement),
            'labelCounts': counts, 'majorityLabels': [k for k in LABELS if counts[k] == max(counts.values())], 'flags': flags,
            'newestClusterFirstPublishedAt': stamp(newest),
            'attribution': [{'clusterId': r['clusterId'], 'sourceIds': r['sourceIds'], 'documentIds': [m['documentId'] for m in r['members']],
                             'label': r['label'][0], 'score': ratio(r['label'][1]), 'weight': ratio(F(1, n))} for r in mine]}


def sentiment_signal(c):
    """Per-issuer research signal at decisionTime from caller-supplied labels; every distinct text counts once."""
    fields(c, SIGNAL_FIELDS, 'sentimentSignal')
    meta = metadata(c, MODEL, VERSION)
    if c['requestedAssurance'] == 'proof_required':
        return blocked(meta)
    p, docs, labels, classifier = parse(c)
    groups, excluded = clusters_at(docs, p['at'])
    lookback = timedelta(hours=p['lookback'])
    start = p['at'] - lookback if p['at'] - FIRST >= lookback else FIRST
    rows = []
    for key, members in groups:
        label = labels.get((members[0]['documentId'], members[0]['versionId']))
        status = 'outside_lookback' if members[0]['first'] < start else 'included' if label else 'missing_representative_label'
        rows.append({'clusterId': 'cluster:' + key[:24], 'textSha256': key, 'members': members, 'label': label, 'status': status,
                     'issuerIds': sorted({i for m in members for i in m['issuerIds']}), 'sourceIds': sorted({m['sourceId'] for m in members})})
    chosen = {(m['documentId'], m['versionId']): place == 0 for r in rows for place, m in enumerate(r['members'])}
    hidden = {e['documentId'] for e in excluded}
    audit = {'supplied': len(labels), 'used': sum(chosen.get(key, False) for key in labels),
             'ignoredNonSelectedVersion': sum(key not in chosen and key[0] not in hidden for key in labels),
             'ignoredExcludedDocument': sum(key[0] in hidden for key in labels),
             'ignoredDuplicateMember': sum(chosen.get(key) is False for key in labels)}
    signals = [issuer_signal(i, [r for r in rows if r['status'] == 'included' and i in r['issuerIds']], p) for i in p['issuers']]
    return {**meta, 'computationStatus': 'computed_provisional', 'inference': 'caller_supplied_labels_only', 'classifier': classifier,
            'decisionTime': stamp(p['at']), 'horizonDays': p['horizon'], 'lookbackHours': p['lookback'], 'maxStaleHours': p['stale'],
            'agreementThreshold': ratio(p['threshold']),
            'sameTextRule': 'equal_after_case_spaces_and_punctuation_except_percent_signs_and_what_stands_before_a_digit',
            'units': {k: UNITS[k] for k in ('timestamps', 'score', 'signal', 'agreement', 'weight', 'lookbackHours', 'maxStaleHours', 'horizonDays')},
            'permittedUse': 'research_signal_only_not_investment_advice', 'signals': signals,
            'clusters': [{'clusterId': r['clusterId'], 'textSha256': r['textSha256'], 'firstPublishedAt': stamp(r['members'][0]['first']),
                          'representativeDocumentId': r['members'][0]['documentId'], 'issuerIds': r['issuerIds'], 'sourceIds': r['sourceIds'],
                          'status': r['status'], 'selectedVersions': [{'documentId': m['documentId'], 'versionId': m['versionId'], 'laterVersionsWithheld': m['withheld']} for m in r['members']]}
                         for r in rows],
            'excludedDocuments': excluded, 'labelAudit': audit}
