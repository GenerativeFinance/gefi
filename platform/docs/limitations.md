# Limitations (v0)

Last checked against `main` on 14 December 2026 (Refs #1291). Owner decisions are indexed in
[`architecture/decisions.md`](architecture/decisions.md).

- Secure aggregation in the Rust service is a **protocol-faithful prototype** (domain-separated commitments + mask XOR demo), not a production Bonawitz deployment with peer discovery and full dropout recovery across WANs.
- Proof verification is not available for GeFi runs. In demo mode the API reports `proofVerification: "simulation"` with the memory store and `"unavailable"` with PostgreSQL (`apps/api/src/readiness.ts` L50), and production start-up is refused (`apps/api/src/runtime-config.ts` L50-L57). The one defined proof relation, `fzknum-1.0.0` on FZKML BN254 Groth16, is a `research_candidate` standalone example (`apps/web/src/lib/m8/public-proof-records.json`). No EZKL circuit exists: `circuits/` holds only `.gitignore` placeholders.
- Privacy accountant is basic ε-addition, not a full RDP/PRV accountant.
- Control plane uses an in-memory store when `DATABASE_URL` is unset.
- In demo mode (a memory store, or `ApiSecurity` mode `demo`) the API checks no credential (`apps/api/src/index.ts` L86 and L124-L127). In authenticated mode it accepts only a GitHub OAuth app token or a Google ID token, verified by the private identity verifier (the `gefi-auth` Worker, reached through `apps/api/src/identity-relay.ts`), and checks issuer, audience and a lifetime of at most 300 seconds (`apps/api/src/authorization.ts` L15-L39). The web app's Google sign-in (#1205) keeps its own session cookie (`apps/web/src/lib/google-session.ts`). No multi-factor claim (`amr` or `acr`) is checked yet; that is #1256 row 2.
- Homomorphic encryption and TEEs are documented as future complements, not enabled by default.
- Do not use this prototype to process real customer financial microdata without a security review.
