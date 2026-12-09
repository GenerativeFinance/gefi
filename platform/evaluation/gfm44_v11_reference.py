"""Check the frozen GF-M44-V11 renewable-v1-1-2026-12-09 owner reference against its plan.

The inputs (services/quant-engine/tests/reference_studies/renewable-v1-1-2026-12-09-inputs.json) were committed in
3784b3cc before any observation of their cases was recorded: the six renewable-2026-12-04 cases unchanged (with a
modelVersion check on the four that compute), the #548 worked cases of test_m44_renewable_acceptance.py, and two cases
for the rules renewable 1.1.0 adds (credit without operation is refused; a computed result with an unpaid debt tail is
blocked_terminal_debt). Every check was derived by hand before renewable_v1_1 was run on it.

Each case states its whole period schedule at once, and several worked cases are dated 2024-2025, before the session
window, so, as for GF-M57, every case is evaluated at the study date. The producer is exact rational and integer minor
units, so the archived receipt must replay byte for byte. This is a public synthetic reference: no market, resource,
tax-credit or lender claim, and it does not admit renewable 1.1.0 into any runtime.
"""
from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample

PROFILE = "renewable-v1-1-2026-12-09"
STUDY_DATE = "2026-12-09"
CUTOFF = STUDY_DATE + "T00:00:00Z"
LABEL_END = STUDY_DATE + "T00:00:01Z"
MINOR = "USD minor units"
POSTED = "USD posted minor units"
MWH = "MWh exact rational"
STUDY = {
    "producer": "gefi_quant.renewable.renewable_v1_1",
    "input_digest": "47b40251f94df8c7e37a78049414cb602f71e49a9879524eec39b279cad0f761",
    "archive_digest": "a3a10b8ff821021655cb226dac1cf1859882b0cc5eaa400bdc899072e2c14f6c",
    "universe": "Frozen renewable-2026-12-04 synthetic 2 MW USD generator population plus the #548 construction, "
                "delayed-COD, negative-price curtailment and credit worked cases and a terminal-debt case.",
    "costs": "Exact rational MWh and settlements posted half-even, ACT/365F or ACT/360 interest as declared, "
             "no tax-credit inference beyond realized credit cash, no fees.",
    "horizon": "Each case's declared periods (one to three intervals between 2024-01-01 and 2028-01-01).",
    "baseline": "gfm44-v11-renewable-hand-reference",
    "units": {
        "modelVersion": "producer version identity",
        "computationStatus": "tagged renewable outcome",
        "errorCode": "controlled outcome code",
        "field": "input rejection field",
        "generation.0.physicalEnvelopeMwh": MWH,
        "generation.0.generationMwh": MWH,
        "generation.1.generationMwh": MWH,
        "generation.0.blendedPriceMinorPerMwh": "USD minor units per MWh exact rational",
        "generation.0.electricitySettlementMinor": POSTED,
        "generation.1.electricitySettlementMinor": POSTED,
        "generation.0.negativeSettlementPaymentMinor": POSTED,
        "generation.0.activeHours": "hours",
        "generation.1.retainedCapacityFraction": "dimensionless exact rational",
        "generation.1.completedDegradationYears": "completed COD anniversaries",
        "projectFinance.periods.0.dscr": "tagged exact rational coverage ratio",
        "projectFinance.periods.1.dscr": "tagged exact rational coverage ratio",
        "projectFinance.periods.0.llcr": "tagged exact rational coverage ratio",
        "projectFinance.periods.0.cfadsMinor": MINOR,
        "projectFinance.periods.1.cfadsMinor": MINOR,
        "projectFinance.periods.1.sponsorDistributionMinor": MINOR,
        "projectFinance.periods.0.debt.unpaidMandatoryMinor": MINOR,
        "projectFinance.periods.0.debt.facilities.0.interestPaidMinor": MINOR,
        "projectFinance.periods.1.debt.facilities.0.interestPaidMinor": MINOR,
        "projectFinance.periods.0.debt.facilities.0.unpaidInterestMinor": MINOR,
        "projectFinance.periods.0.closingCashMinor": MINOR,
        "projectFinance.periods.1.closingCashMinor": MINOR,
        "projectFinance.periods.0.cashResidualMinor": MINOR,
        "projectFinance.periods.1.cashResidualMinor": MINOR,
        "projectFinance.periods.0.phase": "tagged project phase",
        "projectFinance.periods.0.covenantStatus": "tagged covenant outcome",
        "projectFinance.debtTailMinor": MINOR,
        "projectFinance.sponsorIrr.status": "tagged return outcome",
    },
}


def _split(cases):
    protocol = Protocol(
        PROFILE, "v1", "2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z",
        0, tuple(case["id"] for case in cases), STUDY["universe"], STUDY["costs"], STUDY["horizon"],
        "criterion comparisons", STUDY["baseline"], (0,),
    )
    samples = [Sample(case["id"], case["id"], CUTOFF, CUTOFF, LABEL_END, f"{PROFILE}-frozen", (0,), 0) for case in cases]
    return study_split(protocol, samples)


def run_gfm44_v11_reference():
    return frozen_report(PROFILE, STUDY["input_digest"], STUDY["archive_digest"], STUDY["units"], _split,
                         "GF-M44-V11", STUDY["producer"])
