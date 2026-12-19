# Exact components and separate rights (#92)

`@gefi/schemas/domain/components` validates a candidate-bound inventory for code,
dependencies, native packages, model weights, datasets, generated artifacts and
public evidence. Each declared packaged path must match the trusted scanner's
actual bytes/length/SHA-256, component ownership, source/version and required
license/notice/attribution text. Unknown/changed/uninventoried files block release.

Software distribution, model distribution and content publication require separate
trusted decisions bound to the exact candidate and component. The inventory body
cannot approve itself. A code SPDX expression cannot grant dataset or model rights.
Datasets require current #85 policy, authorized source digest, tenant/project scope,
redistribution/output rights and intended training/evaluation rights separately.
Revoked, expired, stale, missing or participant-local permissions block packaging.
Private manuscripts and witnesses are forbidden regardless of other grants.

`ci/scan_release.py` reads a bounded **flat, uncompressed, regular-file tar** without
extracting it. It rejects links/devices, traversal, duplicate/noncanonical paths,
truncation, excessive sizes/counts, empty packages and hidden trailing bytes.
It does not claim to inspect opaque nested wheel/OCI contents. The trusted
PackageReader integration must execute an approved scanner against the exact
artifact; producer-supplied scan JSON is never authority. Do not upload restricted
package paths or raw inputs to public CI artifacts.

`fzkml-source.inventory.json` consumes Session 04's #216 source/package evidence
and the exact pinned upstream LICENSE, LICENSE-MAP, file map and Rust dependency
inventory. Retained texts are byte-hashed and tested. This does not license GeFi
application code or approve the reported macOS wheel for this release. Actual
wheel bytes are unavailable here. The machine inventory has 123 dependency records;
the upstream prose mentions 89. That discrepancy is explicit, not silently edited.
No top-level NOTICE exists at the pin; upstream explains why. Applicable third-party
texts remain required. No notice or copyright holder is invented.

Distribution stays blocked until the actual wheel/container, transitive contents,
notices and applicable component/data/model/content permissions are reviewed.
Automated metadata/byte coverage is not a universal legal compatibility judgment.
No private manuscript, private data, witness or key material is retained here.

The [Linux wheel diagnostic](fzkml-linux-wheel.diagnostic.json) identifies
the exact inspected research wheel and the candidate that exercised its
upstream notice checker. The macOS owner record and this Linux diagnostic have
separate wheel identities. The Linux artifact has no release distribution
approval, and the release scanner still needs the actual deployable package.

## Third-party code and data/model candidates in this repository

[`third-party-code.inventory.json`](third-party-code.inventory.json) is an exact inventory of the tracked repository,
checked by `ci/tests/test_third_party_code_inventory.py`:

- every vendored component (`vendor/<name>` or `vendor/crates/<name>`) and every retained upstream, recovered or
  attribution text, with its upstream source, its declared licence as upstream declares it, and its notice texts pinned
  by SHA-256 and length;
- every tracked `LICENSE`, `NOTICE`, `COPYING` or `UPSTREAM-LICENSE` file, listed either for a third-party candidate or
  as a first-party notice;
- every tracked dataset, columnar, array or serialized-model file, with its own `permissionRecord`.

Adding or removing a vendored component, a notice file or a data/model file without updating the inventory fails the
test, and so does a changed, empty or missing notice or a relabelled vendored manifest. Every vendored FZKML file must
appear in the pinned upstream licence map with that licence, and the texts the map requires must ship with it. A data or
model candidate cannot take its permission from a code licence, a code notice or a licence identifier. Today no model
weights are tracked, and no data or model permission is recorded (`permissionRecord: null`), so none is claimed.

This is metadata and byte coverage, not a legal review: no licence is interpreted, no compatibility is judged and no
rights decision is recorded (`rightsDecisionId` is null throughout). Packaged candidates are inventoried by the release
inspection, not by this file.
