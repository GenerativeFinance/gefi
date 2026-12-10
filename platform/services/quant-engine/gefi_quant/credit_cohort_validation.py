"""Evaluate supplied credit PDs on mutually exclusive time/lender slices."""

from collections import Counter, defaultdict
from fractions import Fraction

from .cash import NumericalError, day, integer
from .forecast_common import add_months, evaluation_meta, mean, number, rows, text
from .reference_common import fields, identity

VERSION = "credit-cohort-validation-1.0.0"
COHORTS = ("training", "laterOrigination", "heldOutLender", "laterHeldOutLender")
STATES = ("immature", "censored", "unavailablePd", "observed")


def _rank_metrics(pairs):
    ordered = defaultdict(list)
    for pd, label in pairs:
        ordered[pd].append(label)
    positives = sum(label for _, label in pairs)
    negatives = len(pairs) - positives
    true_positives = seen = 0
    concordance, ap = Fraction(0), Fraction(0)
    for pd in sorted(ordered, reverse=True):
        labels = ordered[pd]
        defaults = sum(labels)
        nondefaults = len(labels) - defaults
        concordance += true_positives * nondefaults + Fraction(defaults * nondefaults, 2)
        true_positives += defaults
        seen += len(labels)
        if positives:
            ap += Fraction(defaults, positives) * Fraction(true_positives, seen)
    return {
        "rocAuc": text(concordance / (positives * negatives)) if positives and negatives else None,
        "averagePrecision": text(ap) if positives else None,
        "positiveNegativePairs": positives * negatives,
    }


def _summary(pairs, baseline, edges):
    observed = mean(label for _, label in pairs)
    predicted = mean(pd for pd, _ in pairs)
    bins = []
    for index, (low, high) in enumerate(zip(edges, edges[1:])):
        inside = [(pd, label) for pd, label in pairs if low <= pd < high or (index == len(edges) - 2 and pd == high)]
        bins.append({
            "lower": text(low), "upper": text(high), "count": len(inside),
            "meanPd": text(mean(pd for pd, _ in inside)),
            "observedRate": text(mean(label for _, label in inside)),
        })
    return {
        "count": len(pairs), "defaults": sum(label for _, label in pairs),
        "meanPd": text(predicted), "observedRate": text(observed),
        "calibrationGap": text(predicted - observed) if pairs else None,
        "brier": text(mean((pd - label) ** 2 for pd, label in pairs)),
        "baselineBrier": text(mean((baseline - label) ** 2 for _, label in pairs)),
        **_rank_metrics(pairs),
        "calibration": bins,
    }


def evaluate_credit_cohorts(config):
    """Use frozen training prevalence as the comparator for each holdout."""
    fields(config, "evaluationVersion horizonMonths defaultDefinition trainingCutoff dataAsOf heldOutLenders calibrationEdges rows", "evaluation")
    if config["evaluationVersion"] != VERSION:
        raise NumericalError("EVALUATION_VERSION", "evaluationVersion")
    horizon = integer(config["horizonMonths"], 1, 120, "horizonMonths")
    cutoff = day(config["trainingCutoff"], "trainingCutoff")
    as_of = day(config["dataAsOf"], "dataAsOf")
    if cutoff >= as_of:
        raise NumericalError("CUTOFF_ORDER", "trainingCutoff")
    definition = identity(config["defaultDefinition"], "defaultDefinition")
    lenders = [identity(value, "heldOutLenders") for value in rows(config["heldOutLenders"], "heldOutLenders", 100, 1)]
    if len(lenders) != len(set(lenders)):
        raise NumericalError("DUPLICATE_LENDER", "heldOutLenders")
    lender_set = set(lenders)
    edges = [number(value, "calibrationEdges", 0, 1) for value in rows(config["calibrationEdges"], "calibrationEdges", 20, 2)]
    if edges[0] != 0 or edges[-1] != 1 or edges != sorted(set(edges)):
        raise NumericalError("CALIBRATION_EDGES", "calibrationEdges")
    counts = {cohort: Counter() for cohort in COHORTS}
    training, cohorts, groups, seen = [], defaultdict(list), defaultdict(lambda: defaultdict(list)), set()
    group_ids = set()
    for i, row in enumerate(rows(config["rows"], "rows", 20000, 1)):
        path = f"rows.{i}"
        fields(row, "loanId lenderId subgroup originationDate featuresObservedBy observedThrough defaultDate pd", path)
        loan = identity(row["loanId"], f"{path}.loanId")
        if loan in seen:
            raise NumericalError("DUPLICATE_LOAN", f"{path}.loanId")
        seen.add(loan)
        lender = identity(row["lenderId"], f"{path}.lenderId")
        subgroup = identity(row["subgroup"], f"{path}.subgroup")
        group_ids.add(subgroup)
        if len(group_ids) > 100:
            raise NumericalError("SUBGROUP_LIMIT", f"{path}.subgroup")
        origin = day(row["originationDate"], f"{path}.originationDate")
        feature_date = day(row["featuresObservedBy"], f"{path}.featuresObservedBy")
        observed = day(row["observedThrough"], f"{path}.observedThrough")
        event = None if row["defaultDate"] is None else day(row["defaultDate"], f"{path}.defaultDate")
        end = add_months(origin, horizon)
        if feature_date > origin:
            raise NumericalError("FEATURE_AFTER_DECISION", f"{path}.featuresObservedBy")
        if not origin <= observed <= as_of:
            raise NumericalError("OBSERVATION_WINDOW", f"{path}.observedThrough")
        if event is not None and not origin < event <= observed:
            raise NumericalError("LABEL_WINDOW", f"{path}.defaultDate")
        later = origin >= cutoff
        held_out = lender in lender_set
        cohort = COHORTS[int(later) + 2 * int(held_out)]
        is_training = cohort == "training"
        pd = None if row["pd"] is None else number(row["pd"], f"{path}.pd", 0, 1)
        label = int(event is not None and event <= end)
        # Even early known events outside a matured vintage are excluded. A known
        # event within a mature vintage resolves the label without further follow-up.
        if end > (cutoff if is_training else as_of):
            state = "immature"
        elif observed < end and not label:
            state = "censored"
        elif pd is None and not is_training:
            state = "unavailablePd"
        else:
            state = "observed"
            if is_training:
                training.append(label)
            else:
                cohorts[cohort].append((pd, label))
                groups[cohort][subgroup].append((pd, label))
        counts[cohort][state] += 1

    baseline = mean(training)
    if baseline is None:
        raise NumericalError("MATURE_TRAINING_REQUIRED", "rows")
    return {
        **evaluation_meta("GF-M06", VERSION),
        "defaultDefinition": definition, "horizonMonths": horizon,
        "trainingCutoff": config["trainingCutoff"], "dataAsOf": config["dataAsOf"],
        "heldOutLenders": sorted(lender_set),
        "baseline": {"id": "frozen-mature-training-prevalence", "loans": len(training), "defaults": sum(training), "pd": text(baseline)},
        "population": {cohort: {"originated": sum(counts[cohort].values()), **{state: counts[cohort][state] for state in STATES}} for cohort in COHORTS},
        "holdouts": {cohort: {
            **_summary(cohorts[cohort], baseline, edges),
            "bySubgroup": {subgroup: _summary(pairs, baseline, edges) for subgroup, pairs in sorted(groups[cohort].items())},
        } for cohort in COHORTS[1:]},
    }
