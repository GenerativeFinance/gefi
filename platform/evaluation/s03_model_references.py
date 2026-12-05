"""Check the Session 03 frozen model references against their declared cutoffs.

Cases, derivations, cutoffs and per-path units are declared beside the owner tests in
s03_reference_cases_*.py; the frozen inputs and archived receipts are pinned here by digest.
Each case is evaluated immediately after its own information cutoff.
"""
from datetime import datetime, timedelta

from frozen_owner_study import frozen_report, study_split
from harness import Protocol, Sample
from build_s03_reference_studies import DATE, STUDIES

WINDOW = ("2025-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z")

# Producers whose complete observations include platform-dependent floats.
FLOAT_DIAGNOSTICS = {"basel-rwa"}

# Producer version revisions after a study was frozen: (archived modelVersion, current modelVersion).
# The archive stays byte-identical; replay requires every other observation to be unchanged.
# disclosure-facts 1.1.0 (#192) makes supersession transitive through drafts; no frozen case has such a chain.
REVISIONS = {"disclosure-facts": ("disclosure-facts-1.0.0", "disclosure-facts-1.1.0")}

# profile -> (inputs sha256, archived receipt sha256)
DIGESTS = {
    "credit-memo-facts-2026-12-04": (
        "aa01b2d9ddecd350617fbd165d2c2a3dbb9ebbaa7d1a50c6db04e0fcad1efbf1",
        "8d68b3db72357e3321ca5718ea367aa14f30f84e0329e2f85765b78126b062ba",
    ),
    "lp-report-facts-2026-12-04": (
        "b43b4dd6eb8e5e56fb1ebdecea93bbd043ba9ea2310b387a02293d6c5332b755",
        "0ebdd37d0a29ea2a0c23e76a5b5c41d68af5f203c407ec60a2083d40f645b8be",
    ),
    "scenario-comparison-2026-12-04": (
        "2a872eb00fe82ecd144ff755384312edfdb225a2d71df67dbfa1e59f322359fb",
        "1272619b4f41e9de56779a3cb643b02cf33c884cb4e68ab54eb03cdfb517df08",
    ),
    "disclosure-facts-2026-12-04": (
        "59112f5fe889a3cf7606072b9365cebff0a64eddb9ce382ae7980dd9fe70daf7",
        "9b5cfdf5fff81578af65f61277ce0dc99855fb8dcb389e88fd74c09740bf22d6",
    ),
    "disclosure-facts-supersession-2026-12-04": (
        "921945ec73266cef1ce26bf8c6f0d5d89c2c21b10d0fb177db7c7a3c42610fcd",
        "479540f8bde81505445af0a65cb3d9e59a3b66b9ed497ca092a1cc0290af890d",
    ),
    "ecl-2026-12-04": (
        "52d5aa18e15df116e914263c61a8e5e495edadc60db89ec7c92bad18e6048939",
        "85e01f9e24e40e2e28dcbfecd3763e5cb4ff353f6460c9a3d0e22ae719fa849b",
    ),
    "irrbb-2026-12-04": (
        "81adacb2af098ab53451431c104405ae08e6692865a94cf97662b815e3a66c9a",
        "73539b833f3dade5dcc254126d154802493b00af5aa3c15dcdaf7c60ee9507b2",
    ),
    "deposit-behavior-2026-12-04": (
        "ccf4aaf7fd7c861c592cce8b8705929212fad6edc9f4d053a2c4f3c09454398a",
        "26d3014a9df01d37b99241e9bb07dd2c7c00af95a80e343de1fe9b5736007775",
    ),
    "basel-rwa-2026-12-04": (
        "288b9ea7720b9c24f93b7a18d25642ae2f5a5c36bc70b9b5c802a000ea7ac655",
        "ebcdd269d40018402514d7ac94971ea5a1f651d07e240e16abe2246c8d41ba9c",
    ),
    "spin-off-2026-12-04": (
        "9feec00b016096e2d4ef22ffbf5c4e4b61ecf53d24e1aaa9d547e39f58d88a00",
        "1b8cbdf28267ec50d07fdf9c0b0061fc44501f078949b8493dcfbb9dd3ece76f",
    ),
    "carve-out-2026-12-04": (
        "db3a6c86244359aa2419396c27f06d8c06e540fa97c965ac8213136f2f553553",
        "3468f2af36684370b76d051a209c6c69e041457c233ce985baeb2418900de6ea",
    ),
    "recapitalization-2026-12-04": (
        "00292a04c1e5a97130e1abae69a54e90b5f6424f6c31aa637280ebfa337feb26",
        "0c391d858286e108ae61c50a7ae292280825fb9285d7ebc1a8bfbc7810e6b411",
    ),
    "purchase-allocation-2026-12-04": (
        "b2ceb8ad6826e12d7425118f9cfcf78c08b4a10980c01ac26fe6c90918a9bd1c",
        "780e9af1c659ee77c94f5243a76b9af6d956e92c1495bcc1cdeffa70e9643ed6",
    ),
    "purchase-allocation-stepup-2026-12-04": (
        "edc661cc4e72d78049a79a390b1b47a0b9220d468f9f59b0428b14740305d85c",
        "913838460e35eaff21cd6ecbc784286d31198b253f7975f40cff63294abdc34f",
    ),
    "growth-equity-2026-12-04": (
        "7433a86833a0f8bd4efe10bb3b8507395646b576179b46bbd33104f4e7b9c6fa",
        "85db4a954cf37176978bd6c69c9d880c3d93cc3fe7071b2f1a97360f29ebf905",
    ),
    "ipo-2026-12-04": (
        "f5e6e7c96b221a86acc218f2f3b3addc843fbddb8592f251de169f7f8fca2692",
        "6bc3266c0dccd1c7adb9067acd8f1cdaf18697133d4597b9f98cdba1a476958b",
    ),
    "startup-2026-12-04": (
        "75453c834d37f59fd3fa396c0b91a64dfdc16f3d7f39e03bcd984b0ffb36ccae",
        "96d884bcbc8970e899e269f359f5726bc604033615253dd39224d5c51585e478",
    ),
    "financed-startup-2026-12-04": (
        "2e95e1620f12b64fbb3050b67cadf9a134938cb630a557d34beba25b9538f021",
        "875d118e3344fa9cb5a05290fc1c91da0b327b27140277909bbebb612e24da19",
    ),
    "vc-valuation-2026-12-04": (
        "b55dc831329ad93654732eff5d0d6530f76ce3c059e551d01e926214039a9af2",
        "b0d8acee3690f8a9e69aa6059cb5de265f035dbd78396a17779c1c2f760671dc",
    ),
    "real-estate-2026-12-04": (
        "be86cce4ff62f1ebbf89eb426c51cae108c728a706d3e55a1039a7d7dc201b87",
        "8b5bfbfe2f91853f493cbc4b07bfa63f0c0d54e99a4ffbc814601c1b6acf8175",
    ),
    "lease-buy-2026-12-04": (
        "a7e96916739e54250b6646bb81ea5756cec8bd6ce42960ecb8423acf2dbb4ad0",
        "6efa5ad8a56843f370e3abbd46cdb36057eece650bc679be7cf8b6f3e53bed49",
    ),
    "debt-2026-12-04": (
        "1719bfd05066a1da02fd0a417916de1b66e3fca74fd2ab0a90e4323930f97e53",
        "f4f6fc14609f35dec60e1189c92a82ae184291b2f528fda3c6aa611ec80fb0bc",
    ),
    "working-capital-2026-12-04": (
        "a6d5bca7f46374a440e290fd8d594851947e0bba76b8c48efa5739cd7bb7b06d",
        "9cff26d8131f0f0f230c30384ea26c6fa5a9cb1f35c23f1f4a5a6c8ce903e2fb",
    ),
    "runway-2026-12-04": (
        "198349abcfb173276c6f00b85cf9b1dd420bede4f645f80b9e1cd4b1555ef1b4",
        "212c28d01fde8a447ea897455042f9579c542ed255aa1918a6563f556c6aa1be",
    ),
    "regulatory-change-2026-12-04": (
        "6db864917b2c3a6942c21c5729f8fc0aa6df7de46b6226f34e2c597fca24238f",
        "a738a3201db41a42899ac294de1f90f50577c410435e3f45526bcb18248c67cf",
    ),
    "esg-materiality-2026-12-04": (
        "0d4a33e6529fa030cc115d0858775ab0c8e76928f748b328bf9fa980a9da9206",
        "35db8622e68a8dedfb722412800594be29d88e2de36d9370f2c76a0d2d9051fc",
    ),
    "merger-forecast-2026-12-04": (
        "c7959f78490396db8df01eb5fa185ab621a6563198167b80d8f7f33824818b36",
        "abf7566747dd0cd8235546c10a777368e31fe8349449b9a574538f6fa39a4d1b",
    ),
    "merger-accrual-2026-12-04": (
        "90b67c4fcf8d6f02e8323083dd14b8e6c84fcf875e059240ee195f5757cb1f7b",
        "b36a60b8bc3a93a14f425d40eb020531b8a5a3ea0b44b89e89cfff8e23ac26e2",
    ),
    "accretion-forecast-2026-12-04": (
        "444d803ea1c06f95697951159980c1fd9ea546d8a3d31195ef532e0d470d28f8",
        "8102e8a0c15aec060903f1ba439e37c3511398d48522e7ffe2cd6ffcdd1abff3",
    ),
    "accretion-dated-2026-12-04": (
        "0b093bcbfb6ba99595ce78a2aab62a8dfa50d012be1cc71d92acbd6b186dd8b4",
        "0b8e343cd48b7b43efde634d1d7925431a379a63a940f9406e21e78d68346a48",
    ),
    "purchase-journals-2026-12-04": (
        "d730592b8a93ac398713b2db8c91442051584da930b7faaaed2d41ac239800cb",
        "fde0a6559c06847e709dc123f2929f006cb4273d888ec3b2b947fc6287874a29",
    ),
    "project-finance-2026-12-04": (
        "98bc9190a4233b9f1d613b003974276768e568a49645d02f4c7d5beba013401c",
        "abd08bd08755e842619d7475cd79bbc81cffead1b4617175dcd413000967e573",
    ),
    "infrastructure-2026-12-04": (
        "c8278d37a0ce8c1111f4698f56a8180d9d1f072176bce2cfbb5a7b77d2f11586",
        "5ab348bcee39f5b8accc0e3437dec550b1f190029214d633aef0a6c4c78fcfa0",
    ),
    "renewable-2026-12-04": (
        "0f03669a7af46785645be91f9222f77972e8466c56fa7ca2e49d0fb39e5763f3",
        "419c9701313a2487d6933ad1112c1581360e3949ff70b288dcf4d265ca282979",
    ),
    "re-development-2026-12-04": (
        "e9d5e234671a421125c63fb0ea5d05c808d0d1ca566817b52b8f8789cb1f315a",
        "2a3b5454308a276f8045fa85e44e0e4f6b783df8d44a617293bc515404b96dd8",
    ),
    "accretion-sensitivity-2026-12-04": (
        "198f6315b306959085dfc7e5e70d41f647904018f3e88cc91bac65cb8cfad6ea",
        "311224cdef8bc138ef7e0d53d0df6277fcc7ef4eeabe40f35e7c0dd95f8a956f",
    ),
    "accretion-dated-sensitivity-2026-12-04": (
        "32068a060be5ee337ba2f148eac40e91d7cc80d579f6a116446e94873cdc3d1b",
        "061954e5e73c3636ceb8727dc966d2d58209dcdd9b26667a9d8c763d7e1e6fb7",
    ),
    "working-capital-forecast-2026-12-04": (
        "6a2c0bd7d8b2714745e8ea6ebf092a2520e88f3a3aca0ad8d037705f7b007152",
        "42b92d415338ba94dfcc78ee1ddc4308d8812847ddcc6671896ade559d5fb5bd",
    ),
}


def _instant(value):
    return value if "T" in value else value + "T00:00:00Z"


def _after(value, seconds):
    moment = datetime.fromisoformat(_instant(value).replace("Z", "+00:00")) + timedelta(seconds=seconds)
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def _split(profile, study):
    def make(cases):
        protocol = Protocol(
            profile, "v1", *study.get("window", WINDOW), 0, tuple(case["id"] for case in cases),
            study["universe"], study["costs"], study["horizon"], "criterion comparisons", study["baseline"], (0,),
        )
        samples = []
        for case in cases:
            cutoff = _instant(study["cutoff"](case["input"]))
            samples.append(Sample(case["id"], case["id"], cutoff, cutoff, _after(cutoff, 1),
                                  study["vintage"](case["input"]), (0,), 0))
        return study_split(protocol, samples)
    return make


def run_s03_model_reference(name):
    study, profile = STUDIES[name], f"{name}-{DATE}"
    input_digest, archive_digest = DIGESTS[profile]
    # Studies with float diagnostics (the Basel IRB weight) still run every pinned independent check,
    # but their complete observations are compared to the archive only within the owner test's tolerance.
    return frozen_report(profile, input_digest, archive_digest, study["units"], _split(profile, study),
                         study["experiment"], f'gefi_quant.{study["module"]}.{study["entry"]}',
                         require_exact_archive=name not in FLOAT_DIAGNOSTICS, revision=REVISIONS.get(name))


def run_s03_model_references():
    return [run_s03_model_reference(name) for name in STUDIES]
