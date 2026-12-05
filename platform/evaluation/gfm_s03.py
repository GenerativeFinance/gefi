"""Measurement functions of the Session 03 (s03) pre-registered GF-M experiments.

Each group module maps an experiment id to ``measure(protocol, spec, run, observed)`` returning the
registered metrics other than reference-check-agreement and reexecution-mismatch-count, which the
runner adds itself.
"""
from gfm_s03_banking import MEASURES as BANKING
from gfm_s03_grounding import MEASURES as GROUNDING
from gfm_s03_project import MEASURES as PROJECT
from gfm_s03_transactions import MEASURES as TRANSACTIONS
from gfm_s03_venture import MEASURES as VENTURE

MEASURES = {}
for group in (GROUNDING, BANKING, TRANSACTIONS, VENTURE, PROJECT):
    if set(group) & set(MEASURES):
        raise RuntimeError('duplicate Session 03 experiment measurement')
    MEASURES.update(group)
