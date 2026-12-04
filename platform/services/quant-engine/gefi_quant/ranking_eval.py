"""Rank utilities shared by cross-sectional screens (GF-M67, GF-M68).

Pure helpers: tie-aware ranks, Spearman rank correlation and quantile spreads.
They evaluate supplied scores against supplied realised outcomes and make no
predictive claim themselves.
"""
import math

from .cash import NumericalError


def average_ranks(values):
    """1-based ascending ranks; tied values share the mean rank."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in range(i, j + 1):
            ranks[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return ranks


def competition_ranks(scores, ids):
    """Descending '1224' ranks; ties share the best rank, ordered by id for display."""
    order = sorted(range(len(scores)), key=lambda i: (-scores[i], ids[i]))
    ranks, previous, current = [0] * len(scores), None, 0
    for position, i in enumerate(order, 1):
        if scores[i] != previous:
            current, previous = position, scores[i]
        ranks[i] = current
    return ranks, [ids[i] for i in order]


def spearman(x, y):
    if len(x) != len(y) or len(x) < 3:
        raise NumericalError("RANK_SAMPLE", "spearman")
    rx, ry = average_ranks(x), average_ranks(y)
    mx, my = sum(rx) / len(rx), sum(ry) / len(ry)
    sxy = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    sxx, syy = sum((a - mx) ** 2 for a in rx), sum((b - my) ** 2 for b in ry)
    if sxx == 0 or syy == 0:
        return None
    return sxy / math.sqrt(sxx * syy)


def quantile_spread(scores, outcomes, buckets, cost):
    """Mean outcome of top minus bottom score bucket, minus a round-trip cost.

    Buckets are formed on score rank order (descending, ties by input order) with
    sizes differing by at most one; the top bucket gets any extra member.
    """
    n = len(scores)
    if n != len(outcomes) or not 2 <= buckets <= n:
        raise NumericalError("QUANTILE_SAMPLE", "quantile_spread")
    order = sorted(range(n), key=lambda i: -scores[i])
    size, extra = divmod(n, buckets)
    groups, start = [], 0
    for b in range(buckets):
        width = size + (1 if b < extra else 0)
        groups.append(order[start:start + width]); start += width
    means = [sum(outcomes[i] for i in g) / len(g) for g in groups]
    return {"bucketMeans": means, "topMinusBottom": means[0] - means[-1], "topMinusBottomAfterCost": means[0] - means[-1] - cost,
            "bucketSizes": [len(g) for g in groups]}
