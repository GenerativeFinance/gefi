"""Walk-forward evaluation of GF-M67 rankings, version 1.1.0 (#179).

Two changes from `multifactor-walk-forward-1.0.0`, which stays unchanged:
- each period is ranked by `multifactor-ranking-1.1.0`, where equal factor
  values in a group score zero; and
- when every period has the same rank correlation, the standard deviation is
  zero and there is no t-statistic. In 1.0.0 rounding can leave a tiny
  deviation, and the t-statistic is then about 10^16.
"""
from .multifactor_ranking_110 import VERSION as RANKING_VERSION, multifactor_ranking
from .ranking_walk_forward import _evaluate, _periods, _summary, _wrap
from .reference_common import blocked

VERSION = "multifactor-walk-forward-1.1.0"


def summary(rows):
    result = _summary(rows)
    ics = {r["rankInformationCoefficient"] for r in rows if r["rankInformationCoefficient"] is not None}
    if len(ics) == 1 and result["periodsWithIc"] > 1:
        result.update(meanIc=ics.pop(), icStandardDeviation=0.0, icTStatistic=None)
    return result


def multifactor_walk_forward(c):
    meta, parsed = _periods(c, "GF-M67", VERSION, multifactor_ranking)
    if parsed is None:
        return blocked(meta)
    periods, buckets, cost = parsed
    series = [(pid, as_of, {r["id"]: (r["score"], r["sector"]) for r in ranked["ranking"]}, outcomes, end,
               {"producerConfigurationSha256": ranked["configurationSha256"], "ranked": ranked["coverage"]["ranked"]})
              for pid, as_of, ranked, outcomes, end in periods]
    rows = _evaluate(series, buckets, cost)
    return _wrap(meta, "multifactor_walk_forward", {"producerVersion": RANKING_VERSION, "periods": rows, "summary": summary(rows)}, c)
