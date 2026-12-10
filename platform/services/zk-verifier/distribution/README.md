# Exact normal-service distribution inspection — #92

This service-owned producer consumes Session02 PR320's unchanged component
inventory/assessment and flat-tar scanner at4e29ade5200b4ac1ec609635ce3b775d53eca13f.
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

The repository owner chose Apache-2.0 for GeFi's own components (#92). The
`gefi-zk-verifier` and `gefi-service-contracts` crates declare `license =
"Apache-2.0"` and carry the apache.org `LICENSE` text and a `NOTICE` at their
roots; the normal-service package component declares the same and ships the
verifier crate's two files. No legal entity is registered, so the notices name
"The GeFi contributors". `first_party_texts` reads only those two committed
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
`assess.mts` parses the accepted schema and invokes the accepted scanner on the
actual tar. `release_gate.py` exits2 with requiredGateSatisfied:false while
terms/notices/rights are unresolved. Passing tamper tests does not mean release
approval. The focused workflow retains reports, not the blocked binary archive.
Session02 owns canonical release wiring and Session01 owns authenticated grants.

## Reproduction

Use a clean committed service checkout, the two exact pinned dependency
checkouts, CPython3.11+ and the normal Cargo environment:

```sh
python3 platform/services/zk-verifier/distribution/package.py --contracts /path/to/owner320 --upstream /path/to/pinned-fzkml --toolchain 1.91.1 --out /tmp/fresh-service-package
node --import /path/to/tsx/dist/loader.mjs platform/services/zk-verifier/distribution/assess.mts /path/to/owner320 /tmp/fresh-service-package /absolute/python3
GEFI_SERVICE_DISTRIBUTION_EVIDENCE=/tmp/fresh-service-package GEFI_COMPONENTS_CHECKOUT=/path/to/owner320 python3 -m unittest discover -s platform/services/zk-verifier/distribution -p test_package.py -v
python3 platform/services/zk-verifier/distribution/release_gate.py --contracts /path/to/owner320 --out /tmp/fresh-service-package
# Last command must exit2 for the current unresolved actual distribution.
```

Ten tests mutate the real built artifact: missing notice, unlisted dependency,
wrong source identity, changed normal binary, private key disguised as a notice,
witness/restricted input and an unknown extra member. The real required release
gate is executed and must reject. These are packaging stages; native proof work
does not begin during release inspection. Separate genuine/resource gates retain
their actual proof results and assurance scope.

Software metadata, dataset/model redistribution policy, application approval,
private aggregation and privacy sampling remain separate. No new #90 study is
run; productionRelease remains blocked_sampler_unavailable.
