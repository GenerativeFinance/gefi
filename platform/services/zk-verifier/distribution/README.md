# Exact normal-service distribution inspection — #92

This service-owned producer is assessed with the **exact candidate's own**
component rules (`platform/packages/schemas/src/domain/`) and flat-tar scanner
(`platform/ci/scan_release.py`), not a pinned earlier copy, so later assessor rules
(#738, #841) apply to the candidate they ship with.
It also reuses the pinned upstream rust-dependencies.json notice hashes, checking
each copied text. The GeFi service's own Cargo.lock/target-resolved dependency
closure is inventoried separately: upstream wheel provenance does not cover it.

The normal verifier and resident worker are **one executable with two roles**.
The producer builds the actual default release binary, rejects enabled fault
features, records the compiler artifacts, source revision, exact Cargo.lock and
registry archive hashes, and packages the normal binary with preserved notices.
No wheel/container, model, dataset, proof/witness or runtime key is packaged.
The conservative target-resolved inventory includes build/test candidates and
does not claim every crate is linked. Other targets require their own build.

The scanner reads the actual flat tar bytes. Verification also checks the
independent trusted producer's binary/source/component receipt, exact package
membership and notice digests, and rejects restricted paths and private-key PEM
material. This receipt is local build provenance, not remote attestation or a
substitute for an independently trusted release authority. The expected receipt
is outside the package and must not be accepted from a package submitter.

## Actual status

The repository owner chose Apache-2.0 for exactly three first-party crates (#92, #656):
`gefi-zk-verifier`, `gefi-service-contracts` and the test-only `gefi-fzkml-context-gate`
(`publish = false`, not in this package). Each declares `license = "Apache-2.0"` and carries the
apache.org `LICENSE` text and a `NOTICE` at its root naming the copyright holder,
`Copyright © 2026 Guillaume Lauzier` (no legal entity is incorporated yet). The normal-service
package component declares the same and ships the verifier crate's two files. All other first-party
GeFi software is proprietary (`LicenseRef-GeFi-Proprietary`); Apache-2.0 is not extended to it
without the owner's written approval.

Cargo's legacy `A/B` license syntax is read as `A OR B` (owner decision on #656). The inventory
carries `A OR B`; `license-evidence.json` keeps the declared string with `recordedExpression` and
`interpretation: cargo_legacy_slash_read_as_or`. Any other form is recorded unchanged.
`first_party_texts` reads only those two committed
files: a recursive name search used to adopt
`distribution/evidence/*/license-evidence.json` as the verifier's license text.

The Rust toolchain component ships the standard library's notices only, as the
owner chose (#92): `COPYRIGHT-library.html` (the library and its 31 out-of-tree
crates, notice texts embedded) and the Apache-2.0, MIT and Unicode-3.0 texts,
declared `(Apache-2.0 OR MIT) AND Unicode-3.0`. MPL-2.0 and BSD-2-Clause in that
file apply only to other targets. The compiler's `COPYRIGHT.html` and its GPL,
GCC, LLVM, NCSA, OFL, CC-BY-SA and ISC texts are not shipped: none of that code
is in the binary. A missing selected text refuses packaging.

A software license is a declaration, not a release decision. Every
exact-candidate trusted rights decision is still unavailable, so the accepted
owner assessment still blocks redistribution.

Crate archives that omit their declared license text get that text recovered from the crate's own VCS
commit, pinned in `platform/compliance/recovered-crate-notices.json` (locked crate checksum, commit, path
and text digest; a mismatch refuses packaging). Attribution that a crate's data terms require but its
archive omits ships from `platform/compliance/crate-attributions.json`, pinned the same way: `webpki-roots`
carries the Common CA Database (CCADB) attribution beside its CDLA-Permissive-2.0 text, with origin
`gefi_attribution:<terms URL>`. `license-evidence.json` records the declared license, the
text actually shipped with its origin, and unresolved interpretation separately. `findings.py` groups
findings by cause and diffs two candidates.

`package.py` prepares an **inspection-only** local tar and integrity evidence.
`assess.mts` first binds the candidate (`candidate.mts`, written to `candidate-binding.json`;
`owner-assessment.json` keeps `sharedContractSource`, now the candidate revision): the inventory, build
receipt and report must name one source revision, the tar bytes must match the
inventory's and report's digest and size, and the rule checkout must be at that
revision with `RULE_PATHS` unmodified and present. Any mismatch is refused before
a rule runs (`candidate_source_revision_mismatch`, `candidate_bytes_mismatch`,
`assessment_rules_not_candidate_revision`, `assessment_rules_modified`,
`assessment_rules_missing`, `candidate_evidence_unreadable`). It then parses the
candidate's schema and runs the candidate's scanner on the actual tar.
`package.py`, `release_gate.py` and the tests load the scanner the same way: at
the candidate revision, byte-identical to that revision's committed file. `release_gate.py` exits2 with requiredGateSatisfied:false while
terms/notices/rights are unresolved. Passing tamper tests does not mean release
approval. The focused workflow retains reports, not the blocked binary archive.
Session02 owns canonical release wiring and Session01 owns authenticated grants.

## Reproduction

Use a clean committed checkout of the candidate (with `pnpm --dir platform install`),
the pinned FZKML checkout, CPython3.11+ and the normal Cargo environment. The
candidate's own rules are read from that checkout; `--contracts` and
`GEFI_COMPONENTS_CHECKOUT` may name another checkout, which must be at the same
revision.

```sh
pnpm --dir platform --filter @gefi/api exec tsx --test "$PWD/platform/services/zk-verifier/distribution/candidate.test.mts"
python3 platform/services/zk-verifier/distribution/package.py --upstream /path/to/pinned-fzkml --toolchain 1.91.1 --out /tmp/fresh-service-package
pnpm --dir platform --filter @gefi/api exec node --import tsx "$PWD/platform/services/zk-verifier/distribution/assess.mts" "$PWD" /tmp/fresh-service-package /absolute/python3
GEFI_SERVICE_DISTRIBUTION_EVIDENCE=/tmp/fresh-service-package python3 -m unittest discover -s platform/services/zk-verifier/distribution -p test_package.py -v
python3 platform/services/zk-verifier/distribution/release_gate.py --out /tmp/fresh-service-package
# Last command must exit2 for the current unresolved actual distribution.
```

The hosted *Native service distribution inspection* workflow runs these steps on
pull requests and on pushes to `main` that touch the service, its contracts, the
component rules, the scanner or `platform/compliance/`, and on release-tier
dispatch. It retains the reports, not the blocked binary archive.

## Evidence still needed (#92)

What an exact candidate still lacks before this inspection could pass; none of it
is decided here.

| Needed | Owner | State |
| --- | --- | --- |
| A hosted run of this inspection on a `main` commit, under the candidate's own rules | Release CI | Runs on the first push to `main` that touches these paths, or by dispatch; no main-commit receipt yet |
| First-party licence terms for `gefi-zk-verifier`, `gefi-service-contracts` and the `normal-service` package | Repository owner | Decided: Apache-2.0, holder Guillaume Lauzier (#656); not merged |
| Rust standard-library notice selection | Repository owner | Proposed in #656 |
| A candidate-bound rights decision per component (224 for this candidate: digest, uses, expiry) | Repository owner | None exists; the assessor receives an empty resolver |
| A trusted store and resolver for those decisions | API and persistence | Not built |
| Inventories for the other distributables a release plan names | Release and deploy | None. The Cloudflare Workers are handed to #93's packaging in #1054 (each Worker's exact bundle, config and a release manifest bound to source SHA and run); that manifest is integrity evidence, not a #92 component inventory, and the scanner reads flat tar only |
| A release broker and plan that names this candidate | #93 | Not available; the release assessor stops before reading an inventory |

Ten tests mutate the real built artifact: missing notice, unlisted dependency,
wrong source identity, changed normal binary, private key disguised as a notice,
witness/restricted input and an unknown extra member. The real required release
gate is executed and must reject. These are packaging stages; native proof work
does not begin during release inspection. Separate genuine/resource gates retain
their actual proof results and assurance scope.

Software metadata, dataset/model redistribution policy, application approval,
private aggregation and privacy sampling remain separate. No new #90 study is
run; productionRelease remains blocked_sampler_unavailable.
