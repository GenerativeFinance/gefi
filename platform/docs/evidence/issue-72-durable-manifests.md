# Durable manifests, attempts and receipts

Session 01 consumes the existing Session 02 `gefi.domain.v1` contracts.
Migration 0011 follows the ten prior migrations and the 0010 privacy ledger.
It records immutable manifest bodies, attempts and output receipts. Database
foreign keys bind receipts and retries to the same tenant, project, run and
manifest. Tenant transactions serialize root creation and duplicate receipts.

The internal adapter resolves current organization membership from PostgreSQL.
The caller of the adapter must supply a verified subject and authoritative
server-side project grants, model/data binding checks and an authorized,
bounded artifact reader. Receipt admission and retrieval verify the actual
bytes by digest and length and recheck grants after any external read. The
database holds receipt metadata. Artifact bytes remain in their serving
boundary. The local reader serves declared synthetic bytes from a fixture.

From `platform`, run the API and DB typechecks, integration typecheck
(`pnpm --filter @gefi/db exec tsc --noEmit -p tsconfig.integration.json`)
and `bash scripts/test-run-manifests.sh`. PostgreSQL 17.12 passed five primary
checks and one restored-state check with a fresh repository. The two invocations
select complementary sets of tests. They verified two independent repository
connections, revocation between artifact read and commit, immutable database
rows, restart and dump/restore. See [tested source and journal hashes](issue-72-durable-manifests.txt).
Only evidence and the already tested verifier test were added after that source.

Public runtime wiring depends on the project/dataset authorization and
provisioned artifact services. This gate uses an internal synthetic artifact
pipeline and makes no financial-model or proof execution claim.
