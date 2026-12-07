# Native credential preflight candidate — Refs #63 #78 #79

This opt-in profile corrects the retained native revocation-before-delivery
failure. It is a GeFi runtime overlay on exact FZKML
`90c4bc94edbd48db827f4af1bbe33813e01f180a`, not an upstream merge or reviewed
production profile. The initial corrected native matrix passed17/17 at
`b6d5f3f8f2b75b9ea70dbb771e1320379ef2fb27`. Its exact worker is retained
separately from the final remapped build. Three same-host archive builds now
produce identical worker/verifier hashes; the earlier path-alias mismatch is
retained and not counted as a reproduction pass. The final build
automatically resolves the archive root before remapping.

The original unpatched candidate and its failed gate remain
available and separately identified in [V2-CANDIDATE.md](V2-CANDIDATE.md).

Profile: `gefi.upstream-hpke-preflight-candidate.v1`.
Patch: `patches/credential-preflight.patch`. Exact source/artifact identities and
executed results are retained under `evidence/credential-preflight`.

## Executed qualification

The final matrix passed17/17, zero skips, at GeFi
`a113f38f4643e4bb8683337afca37c4b078758ec`. Four native Rust preflight methods
and26 Python methods passed;63 filtered Rust methods are not passes. Seven
retained public receipts independently reverified with the actual native binary.
The initial corrected full17-case run atb6d5f3f8 is retained separately; counts
are reported per execution, not combined into a larger suite.

Final artifacts, repeated identically in three same-host archive builds:

- `fzkml-run`: SHA256`70a2b47b289eab0a2b570d6b983e4ecf7c602822f86c5e9f8ffc90d326bf9bce`.
- `fzkml-verify`: SHA256`3be0362734aa77f7c5e6772cd37376e88efe6b474f4d727929d0777fcbe5305e`.
- Overlay: SHA256`1be9ca23d994070e6e203022de87bb3da86c1838797bd2ccb12a5676427df7ac`.

The actual final release matched36/4→9 and recorded101,542 application bytes sent
and19,095 received over17 spliced outbound connections, counted once per edge.
These exclude TLS/certificate/TCP overhead. Per-case process observations retain
raw units and a normalized-byte summary; they are not enforced resource bounds.
The final matrix had no overlapping native builds. Earlier same-host matrix
observations may include concurrent compilation and are separately attributed.
No independent-host or general scaling claim is made.

The selected patched gate is locally qualified for this declared candidate.
The default unpatched profile still fails its retained pre-delivery revocation
case. Neither local result is S02 approval or evidence of canonical CI collection.
The earlier mismatched worker builds from a noncanonical archive prefix are
retained; canonical root resolution fixes the observed `/var`→`/private/var`
remap miss. Reproduction is measured on this host/toolchain, not across platforms.

## Corrected decision and scope

The existing coordinator forwards the signed client hello, enrollment and
credential to the authority using upstream `CheckHello`. Previously that handler
checked enrollment but deferred credential revocation to final submission, after
all recipient Packet deliveries. The overlay checks the existing credential's
key binding, issuer signature, round validity, roster serial and the authority's
existing durable revocation set before returning a successful hello. Missing
credential or unreadable revocation state fails closed. Existing admission and
freeze revocation checks remain in place.

| Stage | What the revoked-before-admission case establishes |
| --- | --- |
| Participant local work | The real client generates its proof and sealed Packets before opening the coordinator connection. This patch does not prevent that local computation |
| Transport authentication | Existing mTLS certificate/name/fingerprint and enrolled hello-key binding run unchanged |
| Native credential authorization | Authority rejects `revoked-credential` at `CheckHello`; this is credential signature/current-state validation, not Groth16 contribution verification |
| Recipient delivery | Zero recipient Packet messages observed after the corrected refusal, paired with two valid accepted controls |
| Admission and release | Revoked client is rejected; earlier valid admissions survive authority restart; no aggregate release; explicit cancellation retains the declared journal state |

Revocation is committed **before the client's hello**. The operator fixture
reaps the authority before taking its fenced writer, revokes on that same store,
and restarts the real authority. It does not test an online GeFi identity API,
instantaneous mid-flight revocation, or revocation after a successful hello but
before a later recipient send. Those schedules need an approved per-delivery
policy/authority composition. No successful preflight is a reusable payment,
privacy or application-acceptance authorization.

The patch adds no wire fields, canonical encoding, proof relation, issuer,
ledger, database migration or key registry. It uses upstream `Credential::verify`
and `LedgerRead::revoked`, leaving the final admission/freeze rechecks intact.
The build copies an archive of the exact clean upstream tree, applies only the
versioned role patch, and records base and resulting source hashes separately.
The ordinary numeric verifier stays on `1a8192fb`/`fzknum-1.0.0`, with
`numeric_statement_only` and `applicationBinding:not_proven` unchanged.

## Running the explicitly selected profile

From a committed GeFi checkout, with Rust1.85.1 and its locked dependencies:

```sh
python3 platform/services/secure-aggregation/packet-transport/build_v2.py \
  --upstream /path/to/clean-fzkml-at-90c4bc94 \
  --out /tmp/new-preflight-bin --credential-preflight
python3 -m unittest discover \
  -s platform/services/secure-aggregation/packet-transport/tests -v
python3 platform/services/secure-aggregation/packet-transport/pilot_v2.py \
  --allow-unreviewed-upstream \
  --native-profile gefi.upstream-hpke-preflight-candidate.v1 \
  --bin /tmp/new-preflight-bin --out /tmp/new-preflight-run
```

The patched build runs four real native Rust methods: genuine current credential
then durable revocation; absent/forged/wrong-key credential; signed expired or
out-of-roster credential; missing revocation schema. The four are executed,
not substituted for the real role-process gate. Other filtered Rust methods are
not counted as passes. The runner requires matching base revision, explicit
profile and patch hash plus binary integrity before execution. Backend/profile/
patch substitution cannot silently fall back to the original candidate. Native
missing-backend gates continue to fail rather than skip.

The same trusted-process topology and observer/collusion assumptions as the
original HPKE candidate apply. Separate role processes share one UID, host,
kernel and bootstrap operator; they are not a hostile-code isolation boundary.
Linux user/netns mode was not executed here; its first execution is in [LINUX-NETNS.md](LINUX-NETNS.md). Recipient
collusion, clean-sum disclosure and operator access remain explicit. Upstream
observer rows are not S01's expenditure ledger, and no privacy sampler runs.
`blocked_sampler_unavailable` stays unchanged.

S02 owns reviewed profile and canonical CI promotion; the existing shared CI does
not collect the Packet candidate gate. S01 owns GeFi project enrollment/current
credentials, trusted application bindings and durable application acceptance and
exposure. S03 should distinguish this research-runtime correction from production
privacy and financial approval. #63/#78/#79 remain partial until those exact
integration criteria are met.
