"""Check the Session 06 frozen model references (GF-M42..GF-M45, GF-M61..GF-M68).

Cases, derivations and per-path units are declared beside the owner tests in
services/quant-engine/tests/build_s06_reference_studies.py; the frozen inputs and
archived receipts are pinned here by digest.

The synthetic fixtures carry fictional calendar dates, some after the study date, and
several (FX quotes, L2 messages, market-making events) carry only relative clocks. As in
the Session 07 admission, every case is therefore evaluated at the study date, 2026-12-04,
which is the information cutoff of the frozen inputs themselves. Producers whose complete
observations include libm-dependent floats (Black76 erf/exp, Avellaneda-Stoikov log1p,
Hawkes exp/log) re-execute every declared check instead of requiring a byte-identical archive.
"""
from frozen_owner_study import OWNER_TESTS, frozen_report, study_split
from harness import Protocol, Sample

from build_s06_reference_studies import DATE, STUDIES, units

assert OWNER_TESTS.exists()
WINDOW = ("2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z")
CUTOFF = DATE + "T00:00:00Z"
LABEL_END = DATE + "T00:00:01Z"
FLOAT_DIAGNOSTICS = {"calendar-spread", "vol-arb", "market-making", "hft-signal"}

# profile -> (inputs sha256, archived receipt sha256)
DIGESTS = {
    "project-finance-sensitivity-2026-12-04": (
        "873fb8dbb296bf83fb635090bcbf53fd33136321e200b85997981558855646ea",
        "b2d4d727bc8bef78691b6aefd37344bcda58f21fb79588b1c4eaf5746a4c8758",
    ),
    "tariff-escalation-2026-12-04": (
        "5c6b9b544f902e54f00c2c15ed3e96c54083f9b776f49a184b69ed06a8fe4069",
        "8dc59990b648a108bb90f85ed9bbfcdcee7ae0cb3de7f2ce076bc7aa2447147f",
    ),
    "ppa-settlement-2026-12-04": (
        "ef2270795e18c01bb4921a1fbf532ee4db99b0195844ee28867e3ad7db405d8d",
        "8c03dfd9f79eb8f4a1d4647da5c724caa09939a6f94291161ce6e95ed22790d5",
    ),
    "re-development-appraisal-2026-12-04": (
        "ff972788d24ff0d7727d2555998c034d639cdb5a0cdecded4b5f9c74890746fa",
        "ebc623ac2bd551058d5dbbee04ea39a2891bdeb0d96225aa2b6d702cfcbdb30f",
    ),
    "merger-arbitrage-2026-12-04": (
        "d5254dc6ccc8c8782218816b17eea21bdf6fd731d023262665a98578c741b7f1",
        "2b7fad0715008be9f06f1b3111aae1c6107cf07e2cb7f98ef0c6a45248d6fb30",
    ),
    "fx-triangular-2026-12-04": (
        "5fabb29cf2ad6b9cde1509ca7f6704bc924b702f7546f46b89226b518d26b9f8",
        "6d6dabbe626002b01f4e9148e9d749b6e19ac37dc13b8a51d22407f3f8be0ec2",
    ),
    "calendar-spread-2026-12-04": (
        "d85f863c1be1ced3de8adecce6b16e1951c3a7f84f02f2478d3204a57e8a39af",
        "3af0cc6947cc00ff05731eee2140c400c1c1b85e9cc1ab2865bbe1f7b5dfee27",
    ),
    "vol-arb-2026-12-04": (
        "28e4f5af4731ed66abb7cd66f8db7c1d6e04bcfef633c0c05f3e2448a920098a",
        "3c951cf0bd64b4c9d2d149762cf7ac0a7072c2b89a0e3405e2e1f94412cfec72",
    ),
    "market-making-2026-12-04": (
        "2a375375f0cb10d9fabc309b6b92f8d82a18fa9e6238d75b86561a77a9f46706",
        "b1f981b92b977e1959c0b4c63184728d56c41625a00112af2fba759869788cdf",
    ),
    "hft-signal-2026-12-04": (
        "e18267b3869bd2433bab4ba540b5901c14390952e91d98055ad66a460c881e2c",
        "97cf0324d168e89364aa45af9ef8ade8a284109afe9917035b8e34ee65146722",
    ),
    "multifactor-ranking-2026-12-04": (
        "55953d3016c33fb91c3de21c1888dc6e43d5c22a0b10f6ca6536eed978ee1a6c",
        "8efef45227b4a806042e6814536f34d03faa2d2dd4cb6ea49ec6e097fc53bb13",
    ),
    "momentum-screener-2026-12-04": (
        "d578ca6dab7c066a13edeef2896d74642b11d58fa24c10ddbfb6e7379435fd14",
        "ebb7acd735605bc3444b3ffa65e78a36c9687dcbc574dd9dc36bbccd72b8d58a",
    ),
}


def _split(profile, study):
    def make(cases):
        protocol = Protocol(
            profile, "v1", *WINDOW, 0, tuple(case["id"] for case in cases),
            study["universe"], study["costs"], study["horizon"], "criterion comparisons", study["baseline"], (0,),
        )
        samples = [Sample(case["id"], case["id"], CUTOFF, CUTOFF, LABEL_END, f"{profile}-frozen", (0,), 0) for case in cases]
        return study_split(protocol, samples)
    return make


def run_s06_model_reference(name):
    study, profile = STUDIES[name], f"{name}-{DATE}"
    input_digest, archive_digest = DIGESTS[profile]
    return frozen_report(profile, input_digest, archive_digest, units(name), _split(profile, study),
                         study["experiment"], f'gefi_quant.{study["module"]}.{study["entry"]}',
                         require_exact_archive=name not in FLOAT_DIAGNOSTICS)


def run_s06_model_references():
    return [run_s06_model_reference(name) for name in STUDIES]
