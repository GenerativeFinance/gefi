// An institution's own datasets (#1536, #1537): who may send files for them, the datasets, and the terms of their use. An owner or admin who
// manages the project says who may send files. Those people create the datasets and record the terms, never wider than the source register
// allows. Datasets of any other provider are set up by an operator and are only shown here.
import { createHash, randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { appendAuditEvent } from "@gefi/audit-events";
import type { MemoryStore, Repository } from "@gefi/db";
import { canonical, DOMAIN_VERSION, Id, Timestamp, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { DataPolicy, Dataset } from "@gefi/schemas/domain/datasets";
import { policyExceedsSource } from "@gefi/schemas/domain/data-sources";
import { DATED_FIELDS } from "@gefi/schemas/domain/dated-upload";
import { LEDGER_FIELDS } from "@gefi/schemas/domain/ledger-upload";
import { z } from "zod";
import type { AppEnv } from "./index.js";
import { AccessError, type Principal } from "./authorization.js";
import { currentDatasetPolicy, snapshotSource, sourceRegister, storeDataset, storePolicy, type DatasetServices } from "./dataset-rights.js";
import { usesOf } from "./dataset-uses.js";
import { createDomainAccess, scopedDomainId, type VerifiedDomainPrincipal } from "./domain-access.js";
import { datasetAuthority, resolveProjectGrants } from "./project-admission.js";
import { mayWriteData } from "./sender-rights.js";

/** The institution itself, as the provider of what it knows about its own business. */
export const OWN_DATA = "own-data";
const SOURCE = "tenant-supplied", MAX_DATASETS = 100, MAX_FILES = 50, MAX_DAYS = 5 * 366, DAY = 86_400_000;
const KINDS = { ledger: LEDGER_FIELDS.map(name => ({ name, type: name === "amount" ? "number" as const : "string" as const, unit: "none" })), dated: DATED_FIELDS.map(name => ({ name, type: "string" as const, unit: "none" })) };
const Uuid = z.uuid().transform(value => value.toLowerCase());
const Terms = z.strictObject({ permittedUses: z.array(DataPolicy.shape.permittedUses.element).min(1).max(5), permittedOutputs: z.array(DataPolicy.shape.permittedOutputs.element).min(1).max(5),
  expiresAt: Timestamp, whenItEnds: z.enum(["quarantine", "require_review"]) });
const SenderInput = z.strictObject({ userId: Uuid, may: z.boolean(), until: Timestamp.nullable().default(null) });
const DatasetInput = z.strictObject({ name: z.string().trim().min(1).max(120), kind: z.enum(["ledger", "dated"]), terms: Terms });
/** `afterVersion` is the version of the terms the page showed. `terms: null` ends the permission at once. */
const TermsInput = z.strictObject({ afterVersion: z.number().int().positive(), terms: Terms.nullable() });
type Terms = z.infer<typeof Terms>;
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date; scope: Scope };
const no = (code: string): never => { throw new Error(code); };

export function createDatasetSetup(repository: Repository, principal: VerifiedDomainPrincipal, services: { now?: () => Date; sources?: DatasetServices["sources"] } = {}) {
  const { organizationId } = principal, clock = services.now ?? (() => new Date());
  if (!repository.administerDataSenders) throw new Error("dataset_setup_unavailable");
  const writable: Repository = { ...repository, transaction: repository.administerDataSenders };
  const run = <T>(projectId: string, work: (tx: Tx) => T) => createDomainAccess(writable, principal, resolveProjectGrants)(async (state, access, actor) => {
    if (!Id.safeParse(projectId).success || !access.projectIds.includes(projectId) || !access.permissions.includes("datasets:read")) throw new AccessError(404, "not_found");
    return work({ state, access, actor, now: clock(), scope: { tenantId: organizationId, projectId } });
  }, projectId);

  const manages = ({ actor }: Tx) => actor.role === "owner" || actor.role === "admin";
  /** Whether somebody may write data in this project now. Being named as a sender adds to that and never replaces it. */
  const writes = ({ state, scope }: Tx, userId: string) => mayWriteData(state, organizationId, scope.projectId, userId);
  const senderRows = ({ state, scope }: Tx) => state.datasetProviderGrants.filter(row => row.organizationId === organizationId && row.projectId === scope.projectId && row.providerId === OWN_DATA);
  const live = (tx: Tx, row: MemoryStore["datasetProviderGrants"][number]) => !row.revokedAt && (!row.expiresAt || row.expiresAt > tx.now);
  const mayProvide = (tx: Tx, dataset: Dataset) => tx.access.permissions.includes("datasets:write") && datasetAuthority.approveProvider(tx.state, tx.actor, dataset);
  const register = (tx: Tx) => { const entry = sourceRegister(services.sources).get(SOURCE); return entry && !(entry.withdrawnAt && Date.parse(entry.withdrawnAt) <= tx.now.getTime()) ? entry : null; };
  const datasetsOf = ({ state, scope }: Tx) => state.datasets.filter(row => row.organizationId === organizationId && row.projectId === scope.projectId).map(row => Dataset.parse(row.dataset));
  const kindOf = (dataset: Dataset) => (Object.keys(KINDS) as (keyof typeof KINDS)[]).find(kind => canonical(KINDS[kind]) === canonical(dataset.fields)) ?? null;

  /** The checks that a set of terms has to pass whoever records it. */
  function checked(tx: Tx, terms: Terms) {
    const entry = register(tx) ?? no("dataset_setup_source_withdrawn"), until = Date.parse(terms.expiresAt);
    if (policyExceedsSource(entry, terms)) no("dataset_setup_exceeds_source");
    if (!(until > tx.now.getTime()) || until > tx.now.getTime() + MAX_DAYS * DAY) no("dataset_setup_expiry_invalid");
  }
  const policyOf = (tx: Tx, datasetId: string, id: string, version: number, terms: Terms, revoked = false) => DataPolicy.parse({ schemaVersion: DOMAIN_VERSION, id, datasetId, scope: tx.scope, providerId: OWN_DATA, version,
    validFrom: tx.now.toISOString(), expiresAt: terms.expiresAt, revoked, permittedUses: [...new Set(terms.permittedUses)].sort(), permittedOutputs: [...new Set(terms.permittedOutputs)].sort(), existingArtifactAction: terms.whenItEnds, retentionUntil: terms.expiresAt });
  /** The same key of the same person names the same record, so a repeated request finds what the first one stored. */
  const named = (tx: Tx, prefix: string, key: string) => `${prefix}-${createHash("sha256").update(canonical([organizationId, tx.actor.userId, tx.scope.projectId, key])).digest("hex").slice(0, 32)}`;
  const audit = (tx: Tx, kind: string, payload: object) => appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: `dataset_setup.${kind}`, subjectType: "dataset_setup", subjectId: tx.scope.projectId, payload: { ...payload }, createdAt: tx.now });
  const termsView = (policy: DataPolicy) => ({ permittedUses: policy.permittedUses, permittedOutputs: policy.permittedOutputs, expiresAt: policy.expiresAt, whenItEnds: policy.existingArtifactAction });

  function overview(tx: Tx) {
    const { state, scope } = tx, entry = register(tx);
    return { projectId: scope.projectId, readerId: tx.actor.userId,
      datasets: datasetsOf(tx).map(dataset => {
        const policy = currentDatasetPolicy(state, scope, dataset.id).policy?.body ?? null, versions = state.datasetPolicies.filter(row => row.organizationId === organizationId && row.projectId === scope.projectId && row.datasetId === scopedDomainId(scope.projectId, dataset.id)).length;
        const status = !policy ? "none" as const : policy.revoked ? "ended" as const : Date.parse(policy.expiresAt) <= tx.now.getTime() ? "expired" as const : "in_force" as const;
        return { id: dataset.id, name: dataset.name, kind: kindOf(dataset), own: dataset.providerId === OWN_DATA, createdAt: state.datasets.find(row => Dataset.parse(row.dataset).id === dataset.id && row.projectId === scope.projectId)!.createdAt.toISOString(),
          terms: policy && { version: policy.version, from: policy.validFrom, ...termsView(policy), status }, versions,
          files: state.datasetSnapshots.filter(row => row.organizationId === organizationId && row.projectId === scope.projectId && (row.body as { datasetId: string }).datasetId === dataset.id).length, mayChange: dataset.providerId === OWN_DATA && mayProvide(tx, dataset) };
      }),
      senders: senderRows(tx).filter(row => live(tx, row)).map(row => ({ userId: row.userId, until: row.expiresAt?.toISOString() ?? null, effective: writes(tx, row.userId) })),
      /** Who could be named, for the people who can name them. */
      people: manages(tx) ? state.memberships.filter(row => row.organizationId === organizationId && writes(tx, row.userId)).map(row => ({ userId: row.userId, name: state.users.find(user => user.id === row.userId)!.displayName })) : null,
      allowed: entry && { permittedUses: entry.permittedUses, permittedOutputs: entry.permittedOutputs.filter(output => entry.redistribution || output !== "raw_records") },
      may: { manage: manages(tx), create: entry !== null && tx.access.permissions.includes("datasets:write") && senderRows(tx).some(row => row.userId === tx.actor.userId && live(tx, row)) } };
  }

  return {
    read: (projectId: string) => run(projectId, overview),
    /** What the terms allow for each accepted file of a dataset at this moment, newest first. */
    uses: (projectId: string, datasetId: string) => run(projectId, tx => {
      const { state, scope, now } = tx, dataset = datasetsOf(tx).find(row => row.id === datasetId);
      if (!dataset) throw new AccessError(404, "not_found");
      const { policy } = currentDatasetPolicy(state, scope, dataset.id), sources = sourceRegister(services.sources);
      const files = state.datasetSnapshots.filter(row => row.organizationId === organizationId && row.projectId === projectId && row.datasetId === scopedDomainId(projectId, dataset.id)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1));
      return { projectId, datasetId, decidedAt: now.toISOString(), terms: policy && { version: policy.body.version, sha256: policy.policyDigest, expiresAt: policy.body.expiresAt },
        askedOf: dataset.providerId === OWN_DATA ? "sender" as const : "operator" as const, files: files.slice(0, MAX_FILES).map(row => {
          const { id, asOf } = row.body as { id: string; asOf: string }, from = snapshotSource(state, scope, id);
          return { snapshotId: id, snapshotSha256: row.snapshotDigest, asOf, acceptedAt: row.createdAt.toISOString(), uses: usesOf(state, scope, id, policy?.body ?? null, from.status === "recorded" ? sources.get(from.sourceId) ?? null : null, now) };
        }), more: files.length > MAX_FILES };
    }),
    sender: (projectId: string, raw: unknown) => run(projectId, tx => {
      if (!manages(tx)) throw new AccessError(403, "dataset_setup_manager_required");
      const { userId, may, until } = SenderInput.parse(raw), rows = senderRows(tx), row = rows.find(entry => entry.userId === userId), expiresAt = until ? new Date(until) : null;
      if (!may) {
        if (!row || row.revokedAt) return overview(tx);
        row.revokedAt = tx.now; audit(tx, "sender_ended", { userId });
        return overview(tx);
      }
      if (expiresAt && expiresAt <= tx.now) no("dataset_setup_expiry_invalid");
      if (!writes(tx, userId)) no("dataset_setup_sender_needs_write");
      if (row && live(tx, row) && row.expiresAt?.getTime() === expiresAt?.getTime()) return overview(tx);
      if (row) Object.assign(row, { revokedAt: null, expiresAt });
      else tx.state.datasetProviderGrants.push({ id: randomUUID(), organizationId, projectId, userId, providerId: OWN_DATA, createdAt: tx.now, revokedAt: null, expiresAt });
      audit(tx, "sender_allowed", { userId, until });
      return overview(tx);
    }),
    create: (projectId: string, key: string, raw: unknown) => run(projectId, tx => {
      const { name, kind, terms } = DatasetInput.parse(raw), id = named(tx, "dataset", key);
      const dataset = Dataset.parse({ schemaVersion: DOMAIN_VERSION, id, scope: tx.scope, providerId: OWN_DATA, name, storageBoundary: "tenant", fields: KINDS[kind] });
      if (!mayProvide(tx, dataset)) throw new AccessError(403, "dataset_setup_sender_required");
      const existing = datasetsOf(tx), prior = existing.find(row => row.id === id);
      if (prior) {
        const first = DataPolicy.parse(tx.state.datasetPolicies.find(row => row.organizationId === organizationId && row.projectId === projectId && row.version === 1 && row.datasetId === scopedDomainId(projectId, id))!.policy);
        if (canonical(prior) !== canonical(dataset) || canonical(termsView(first)) !== canonical(termsView(policyOf(tx, id, "same", 1, terms)))) no("idempotency_conflict");
        return overview(tx);
      }
      checked(tx, terms);
      if (existing.length >= MAX_DATASETS) no("dataset_setup_too_many");
      if (existing.some(row => row.name.toLowerCase() === name.toLowerCase())) no("dataset_setup_name_taken");
      storeDataset(tx.state, dataset, tx.now);
      const policy = policyOf(tx, id, `terms-${id}`, 1, terms), policyDigest = storePolicy(tx.state, policy, tx.now);
      audit(tx, "created", { datasetId: id, kind, policyDigest, ...termsView(policy) });
      return overview(tx);
    }),
    terms: (projectId: string, datasetId: string, key: string, raw: unknown) => run(projectId, tx => {
      const dataset = datasetsOf(tx).find(row => row.id === datasetId);
      if (!dataset) throw new AccessError(404, "not_found");
      if (dataset.providerId !== OWN_DATA) throw new AccessError(403, "dataset_setup_other_provider");
      const { afterVersion, terms } = TermsInput.parse(raw), current = currentDatasetPolicy(tx.state, tx.scope, dataset.id).policy?.body ?? no("not_found");
      // Ending a permission is a safeguard, so whoever manages the project can do it as well.
      if (!mayProvide(tx, dataset) && !(terms === null && manages(tx))) throw new AccessError(403, "dataset_setup_sender_required");
      const id = named(tx, "terms", `${datasetId} ${key}`), next = terms ? policyOf(tx, dataset.id, id, afterVersion + 1, terms)
        : DataPolicy.parse({ ...current, id, version: afterVersion + 1, revoked: true });
      if (current.id === id) { if (current.version !== next.version || current.revoked !== next.revoked || canonical(termsView(current)) !== canonical(termsView(next))) no("idempotency_conflict"); return overview(tx); }
      if (current.version !== afterVersion) no("dataset_setup_terms_changed");
      if (terms) checked(tx, terms); else if (current.revoked) no("dataset_setup_already_ended");
      if (terms && !current.revoked && canonical(termsView(current)) === canonical(termsView(next))) no("dataset_setup_same_terms");
      const policyDigest = storePolicy(tx.state, next, tx.now);
      audit(tx, terms ? "terms_changed" : "terms_ended", { datasetId, version: next.version, policyDigest, ...(terms && termsView(next)) });
      return overview(tx);
    }),
  };
}

const RULE = /^(dataset_setup_[a-z_]+|idempotency_conflict)$/;

export function registerDatasetSetupRoutes(app: Hono<AppEnv>, repository: Repository, tenant: string | null) {
  const base = "/v1/projects/:projectId/dataset-setup", limit = bodyLimit({ maxSize: 16 * 1024, onError: c => c.json({ error: "dataset_setup_request_too_large" }, 413) });
  const serve = async (c: Context<AppEnv>, work: (service: ReturnType<typeof createDatasetSetup>, projectId: string) => Promise<unknown>, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "private, no-store");
    const principal = c.get("principal");
    if (!principal) return c.json({ error: "verified_identity_required" }, 403);
    if (!tenant || repository.kind !== "postgres") return c.json({ error: "dataset_setup_unavailable" }, 503);
    if (principal.organizationId !== tenant) return c.json({ error: "not_found" }, 404);
    try {
      return c.json(await work(createDatasetSetup(repository, { organizationId: tenant, subject: principal.subject }), c.req.param("projectId")!) as object, status);
    } catch (error) {
      if (error instanceof AccessError) return c.json({ error: error.message }, error.status);
      if (error instanceof z.ZodError || error instanceof SyntaxError) return c.json({ error: "invalid_dataset_setup_request" }, 400);
      const reason = error instanceof Error ? error.message : "";
      if (reason === "organization_frozen") return c.json({ error: reason }, 409); // #1518: raised by the database
      if (reason === "not_found") return c.json({ error: reason }, 404);
      if (reason === "idempotency_key_required") return c.json({ error: reason }, 400);
      return RULE.test(reason) && reason !== "dataset_setup_unavailable" ? c.json({ error: reason }, 409) : c.json({ error: "dataset_setup_unavailable" }, 503);
    }
  };
  const key = (c: Context<AppEnv>) => { const given = c.req.header("idempotency-key") ?? ""; if (!/^[A-Za-z0-9:_-]{1,128}$/.test(given)) throw new Error("idempotency_key_required"); return given; };
  app.get(base, c => serve(c, (service, project) => service.read(project)));
  app.get(`${base}/datasets/:datasetId/uses`, c => serve(c, (service, project) => service.uses(project, c.req.param("datasetId"))));
  app.post(`${base}/senders`, limit, c => serve(c, async (service, project) => service.sender(project, await c.req.json())));
  app.post(`${base}/datasets`, limit, c => serve(c, async (service, project) => service.create(project, key(c), await c.req.json()), 201));
  app.post(`${base}/datasets/:datasetId/terms`, limit, c => serve(c, async (service, project) => service.terms(project, c.req.param("datasetId"), key(c), await c.req.json()), 201));
}
