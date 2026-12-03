# Admitted public proof consumption — #68 / #75 / #80 / #84

This required Linux gate composes the normal Rust verifier/supervisor with
Session01's unchanged PostgreSQL artifact repository at6384fe2. It calls
createRunManifestRepository.retrieve, which invokes the owner-supplied
readPermittedArtifact callback, validates bytes/digest and rechecks current
authorization after the external read. It uses all15owner migrations unchanged.
The TypeScript file is fixture glue for the existing owner interfaces; it adds
no production control API, shared contract, storage implementation or ledger.
Python orchestrates the required gate and preserves source/runtime evidence.

The service creates a genuine128-byte public proof under its resident key.
The owner repository admits immutable receipts on two attempts, then retrieves
bytes before any verifier call. Cases include substituted proof bytes, another
attempt's receipt, correct digest under a foreign owner or wrong run context,
revocation before retrieval and revocation during the external read. Each
negative case must reject before verification dispatch. Reports distinguish
owner authorization/digest rejection from the controlled service receipt-binding
check. Positive and reauthorized recovery traverse actual native verification.
Native verification beginning is reported from actual successful native results;
for pre-dispatch rejections no verification request is sent. Native key setup
and proof generation precede those consumption cases and are separate activity.

The owner authority, storage reader and active-attempt context are **controlled
public fixtures**, not a deployed worker credential or R2 implementation. The
active-attempt receipt check is a service-consumer requirement exercised here;
production job-to-context/worker binding remains Session01's activation resolver.
This gate does not compose native cancellation/death with durable stop/fencing.
No node fixture is mislabeled as an actual native durable-job process-death test.

Use the focused hosted workflow for actual Linux/PostgreSQL execution. Locally,
the required launcher exits2 on unsupported OS; it does not skip or fall back.
The workflow retains the exact normal-binary identity, service/owner revision and PostgreSQL
migration identities, real public proof hash, stages and native dispatch counts.
All results remain numeric_statement_only/applicationBinding:not_proven. No
private Packet transport, validated sampler, financial approval or new #90
study is established. Production release remains blocked_sampler_unavailable.
