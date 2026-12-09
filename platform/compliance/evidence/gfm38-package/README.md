# GF-M38 evidence package inspection

The inspection tar wraps the exact standalone GF-M38 admission bundle retained
by GeFi's financial tier with this directory's provenance notice. It is a local
reproduction and has no release, publication, or project-use decision. The
financial tier's original bundle and receipts are preserved. This inspection
does not inventory the entire multi-model CI upload.

| Item | Exact identity |
| --- | --- |
| Inspection tar | 40,960 bytes, SHA-256 `243eebfb9e313d808aaec681b824de930c518e6d5db7d33543adc7dd00d55319` |
| Content component | GF-M38 v1, sourced from `platform/ci/fixtures/gfm-admission-GF-M38.json` at `6625746095e8f4ce96f0085d9c2d002ed41f4d4f` |
| Notice | `NOTICE.txt`, 614 bytes, SHA-256 `3e8544e4227b0d59de8f0cbdd2bcb12a765cdd2b2414f9c6aacb827c7e620839` |
| Embedded report | 7,360 bytes, SHA-256 `686ba9dd94cbdbaf00b8a23f69b7e8236eda8d8c559b93e15d7a493dd38358f3`, receipt `GF-M38-receipt-1` |
| Producer reference | `runway-1.0.0` at `eba7d6e4d614d648ef9e279d142485987cde373e`, verified against the pinned producer blob |

The package contains the JSON envelope and notice. The envelope carries a
derived synthetic result, with zero bound dataset versions. Producer code,
weights and datasets are outside the archive. The content component declares
`publish_evidence` as its requested use and leaves the rights decision empty.
No software licence applies to the packaged content as a grant of that use.

From `platform/`, with the existing locked dependencies, both pinned Git
revisions reachable and GNU tar available:

```sh
pnpm --filter @gefi/api exec tsx ../../ci/assess-gfm38-distribution.mts > /tmp/gfm38-assessment.json
cmp /tmp/gfm38-assessment.json compliance/evidence/gfm38-package/assessment.json
```

The command re-verifies the envelope, report receipt and producer source. It
declares the expected paths, lengths and digests from the pinned envelope and
source notice, then scans the actual tar independently. The complete tar has
one finding, `exact_component_rights_unresolved_or_prohibited`.

Two deliberately incorrect archives exercise the assembly check:

| Assembly fixture | Observed finding |
| --- | --- |
| The valid notice stays in the staging directory but the tar omits it. | `declared_file_absent_from_artifact` and the component-specific `required_license_notice_or_attribution_missing` |
| Both paths and lengths match, but assembly changes the envelope's trailing newline to a space. | `uninventoried_or_changed_packaged_file` |

The rights owner must record a current content decision for the complete
tar's exact digest and `publish_evidence` use before publication eligibility
can be reconsidered.
