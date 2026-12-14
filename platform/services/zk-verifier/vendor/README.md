# Verifier dependency patches

Both verifier manifests consume the same source. These are third-party dependencies with their own license files. Keep the upstream revision identifiers in the conformance reports for the proof implementation, and record the GeFi revision and Cargo lock digest for the build.

* [FZKML](https://github.com/FZKML/fzkml/tree/1a8192fb1552ae4e124ef305841e81f540079d43) pins rand exactly. Copy crates/fzkml-core and the three included specs from this commit. Preserve the upstream LICENSE and LICENSE-MAP.md. The local Cargo.toml expands inherited workspace fields and raises the exact rand pin from 0.8.5 to 0.8.6. All Rust files and embedded specifications are unchanged.
* [ark-relations 0.5.1](https://crates.io/crates/ark-relations/0.5.1) archive SHA-256 is ec46ddc93e7af44bcab5230937635b06fb5744464dd6a7e7b083e80ebd274384. Preserve the 0.5 R1CS API. The normalized manifest enables the registry feature of tracing-subscriber >=0.3.20 within 0.3. The only Rust change renames the empty Layer callback to on_new_span for 0.3. The archived Cargo.toml.orig records the upstream inputs.

Remove each patch when a compatible upstream release supports the patched dependency. Review the upstream diffs on every refresh. Run cargo test --locked and cargo tree --locked -i tracing-subscriber in this service and in fzkml-context-gate. Check that neither Cargo.lock contains rand 0.8.5 or tracing-subscriber 0.2.x. Release evidence must be regenerated from the candidate before distribution.
