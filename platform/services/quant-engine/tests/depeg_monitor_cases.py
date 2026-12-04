"""Synthetic GF-M86 venue evidence with hand-derived peg deviations (no producer output copied)."""
import copy


def q(venue, observed, bid, ask, bid_depth='2000000', ask_depth='2000000', cur='USD'):
    return dict(venueId=venue, observedAt=observed, currency=cur, bid=bid, ask=ask, bidDepth=bid_depth, askDepth=ask_depth)


def config():
    return copy.deepcopy(dict(
        stablecoin='USDX', asOf='2026-12-01T12:00:00Z',
        pegHistory=[dict(effectiveFrom='2020-01-01T00:00:00Z', pegCurrency='USD', referenceValue='1', sourceId='issuer-terms-v1')],
        fxRates=[dict(currency='EUR', pegCurrency='USD', rate='1.085', observedAt='2026-12-01T11:59:00Z', sourceId='fx-feed'),
                 dict(currency='EUR', pegCurrency='USD', rate='1.2', observedAt='2026-12-01T12:00:30Z', sourceId='fx-feed-late')],
        quotes=[
            q('V1', '2026-12-01T11:59:30Z', '0.999', '0.9994', '2000000', '1500000'),
            q('V2', '2026-12-01T11:59:15Z', '0.998', '0.9986', '1000000', '1000000'),
            q('V3', '2026-12-01T11:59:40Z', '0.92', '0.9204', '800000', '900000', cur='EUR'),
            q('V4', '2026-12-01T11:59:50Z', '0.95', '0.951', '1000', '1000'),
            q('V5', '2026-12-01T11:50:00Z', '0.99', '0.9902'),
            q('V6', '2026-12-01T11:59:55Z', '0.97', '0.9702', '5000000', '5000000'),
        ],
        reserveDocuments=[
            dict(documentId='D1', kind='attestation', periodEnd='2026-10-31', publishedAt='2026-11-20T09:00:00Z', sourceId='issuer-site'),
            dict(documentId='D2', kind='attestation', periodEnd='2026-11-30', publishedAt='2026-12-15T09:00:00Z', sourceId='issuer-site'),
        ],
        redemption=dict(available=True, gated=False, feeBps=10, minimumTokens='100000', settlementBusinessDays=1, sourceId='issuer-terms-v1'),
        policy=dict(maxQuoteAgeSeconds=300, maxFxAgeSeconds=600, maxSpreadBps=50, minDepthPeg='100000', outlierBandBps=100,
                    minVenues=3, warnBps=25, alertBps=100, clearBps=10, renotifyAfterSeconds=3600, maxReserveAgeDays=45,
                    reportingMinorDigits=2),
        previousAlert=None, requestedAssurance='none'))


def usd(*pairs):
    """Replace V1/V2/V3 with deep USD quotes at explicit (bid, ask) pairs."""
    c = config()
    for row, (bid, ask) in zip(c['quotes'][:3], pairs):
        row.update(currency='USD', bid=bid, ask=ask)
    return c


def warning(last_notified='2026-12-01T11:50:00Z'):
    return dict(alertId='USDX-2026-12-01T10:00:00Z', state='warning', openedAt='2026-12-01T10:00:00Z', lastNotifiedAt=last_notified)
