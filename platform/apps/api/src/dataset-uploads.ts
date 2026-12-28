// Uploaded financial files in quarantine (#1536), served by dataset-upload-routes.ts. A file becomes a selectable dataset snapshot only
// after its bytes match the grant, it reconciles exactly to totals from the institution's own books, and a second person admits it.
// Every step asks again whether the uploader and the source still have the right. Synthetic data only until #1287 records the gate.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { DatasetUploadRecordRow, MemoryStore, Repository, UploadObjects } from "@gefi/db";
import { bytesDigest, canonical, digest, Digest, DOMAIN_VERSION, Id, type Admission, type Scope } from "@gefi/schemas/domain/common";
import { DataPolicy, DataUse, evaluateUse, SnapshotBody } from "@gefi/schemas/domain/datasets";
import { admitSnapshotSource } from "@gefi/schemas/domain/data-sources";
import { DATED_FIELDS, DATED_FORMAT, DatedControl, DatedProfile, normalizeDated, reconcileDated, type DatedFileRow } from "@gefi/schemas/domain/dated-upload";
import { LEDGER_FIELDS, LEDGER_FORMAT, LedgerControl, LedgerProfile, normalizeLedger, readCsv, reconcileLedger, startOfDay, UPLOAD_LIMITS, UploadRefusal, type LedgerRow } from "@gefi/schemas/domain/ledger-upload";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { currentDatasetPolicy, currentDatasetUse, datasetSchemaDigest, sourceRegister, storeSnapshot, uploadSnapshotId, type DatasetServices } from "./dataset-rights.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { datasetAuthority, resolveProjectGrants } from "./project-admission.js";

const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/), Reason = z.string().trim().min(1).max(500), UploadId = z.uuid();
const GrantInput = z.strictObject({
  datasetId: Id, format: z.enum([LEDGER_FORMAT, DATED_FORMAT]), use: DataUse, output: DataPolicy.shape.permittedOutputs.element,
  source: z.strictObject({ sourceId: Id, termsVersion: Id }),
  bytes: z.number().int().min(1).max(UPLOAD_LIMITS.bytes), sha256: Digest, minutes: z.number().int().min(1).max(60),
  /** The earlier upload this file replaces, and why. */
  corrects: z.strictObject({ uploadId: UploadId, reason: Reason }).nullable(),
});
const LedgerCheck = z.strictObject({ profile: LedgerProfile, control: LedgerControl }), DatedCheck = z.strictObject({ profile: DatedProfile, control: DatedControl });
const CheckInput = z.union([LedgerCheck, DatedCheck]);
const FIELDS = { [LEDGER_FORMAT]: LEDGER_FIELDS, [DATED_FORMAT]: DATED_FIELDS } as const;
const ReviewInput = z.strictObject({ decision: z.enum(["admit", "reject"]), sha256: Digest, reason: Reason });
const WithdrawalInput = z.strictObject({ reason: Reason });

type Grant = Omit<z.infer<typeof GrantInput>, "minutes"> & { expiresAt: string };
type Row = LedgerRow | DatedFileRow;
type Report = { totals: Record<string, Record<string, string>>; exceptions: string[] };
type Checked = z.infer<typeof CheckInput> & { report: Report | null; refused: { code: string; where: string } | null; rows: number; rowsSha256: string | null };
type Reviewed = { sha256: string; reason: string; snapshotDigest: string | null };
type Upload = {
  id: string; uploaderId: string; grant: Grant; state: "receiving" | "queued" | "reconciled" | "exceptions" | "refused" | "admitted" | "rejected" | "withdrawn" | "expired";
  parts: Map<number, { sha256: string; bytes: number }>; completedAt: string | null; checked: Checked | null; reviewed: (Reviewed & { reviewerId: string; at: Date }) | null;
};
/** An admitted file. `availableAt` is the first whole second at which anyone here could select it, whatever the file or its source says. */
export type AdmittedFile = { uploadId: string; corrects: string | null; snapshotId: string; snapshotDigest: string; sha256: string; rowsSha256: string; availableAt: string };
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date; files: UploadObjects; scope: Scope };
export type AdmittedFiles = { tx: Tx; files: (datasetId: string, format: Grant["format"]) => Promise<{ admitted: AdmittedFile[]; withdrawnUploadIds: string[] }>; rows: (uploadId: string) => Promise<Row[]> };
type Entry = Pick<DatasetUploadRecordRow, "kind" | "outcome" | "record">;

const READ = ["datasets:read"] as const, WRITE = [...READ, "datasets:write"] as const, REVIEW = [...READ, "results:review"] as const;
const ENDED = ["withdrawn", "expired"], HELD = ["queued", "reconciled", "exceptions", "admitted"];
const no = (code: string): never => { throw new Error(code); };

/** Rebuild one upload from its history. */
function replay(rows: readonly DatasetUploadRecordRow[]): Upload {
  const first = rows[0]!, upload: Upload = { id: first.uploadId, uploaderId: first.actorId, grant: first.record as Grant, state: "receiving", parts: new Map(), completedAt: null, checked: null, reviewed: null };
  for (const row of rows.slice(1)) {
    if (row.kind === "part") { const { number, ...part } = row.record as { number: number; sha256: string; bytes: number }; upload.parts.set(number, part); }
    else if (row.kind === "completed") { upload.state = "queued"; upload.completedAt = row.createdAt.toISOString(); }
    else if (row.kind === "checked") { upload.checked = row.record as Checked; upload.state = row.outcome as Upload["state"]; }
    else if (row.kind === "reviewed") { upload.reviewed = { ...row.record as Reviewed, reviewerId: row.actorId, at: row.createdAt }; upload.state = row.outcome as Upload["state"]; }
    else if (row.kind !== "grant") upload.state = row.kind;
  }
  return upload;
}

export function createDatasetUploads(repository: Repository, principal: VerifiedDomainPrincipal, services: { now?: () => Date; sources?: DatasetServices["sources"] } = {}) {
  const { organizationId } = principal, clock = services.now ?? (() => new Date());
  if (!repository.withUploadObjects) throw new Error("dataset_uploads_unavailable");
  const holds = (admission: Admission, needed: readonly string[]) => needed.every(permission => admission.permissions.includes(permission as never));
  /** Someone without the permission learns nothing, not even that an upload exists. */
  function run<T>(projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) {
    let files!: UploadObjects;
    const withFiles: Repository = { ...repository, transaction: (tenant, inner) => repository.withUploadObjects!(tenant, (state, objects) => { files = objects; return inner(state); }) };
    return createDomainAccess(withFiles, principal, resolveProjectGrants)(async (state, access, actor) => {
      if (!access.projectIds.includes(projectId) || !holds(access, needed)) throw new AccessError(404, "not_found");
      return work({ state, access, actor, now: clock(), files, scope: { tenantId: organizationId, projectId } });
    }, projectId);
  }

  const recordDigest = (row: Omit<DatasetUploadRecordRow, "id" | "organizationId" | "recordDigest" | "idempotencyKey" | "inputHash">) => digest("dataset-upload-record-v1", { projectId: row.projectId, uploadId: row.uploadId, sequence: row.sequence,
    kind: row.kind, outcome: row.outcome, actorId: row.actorId, record: row.record, previousDigest: row.previousDigest, createdAt: row.createdAt.toISOString() });
  const rowsOf = (tx: Tx, uploadId: string) => tx.state.datasetUploadRecords.filter(row => row.organizationId === organizationId && row.projectId === tx.scope.projectId && row.uploadId === uploadId).sort((a, b) => a.sequence - b.sequence);
  async function history(tx: Tx, uploadId: string) {
    const rows = rowsOf(tx, UploadId.parse(uploadId));
    if (!rows.length) throw new AccessError(404, "not_found");
    if (rows.some(row => row.record === null)) no("upload_content_deleted");
    let previous: string | null = null;
    for (const [index, row] of rows.entries()) {
      if (row.sequence !== index + 1 || row.previousDigest !== previous || await recordDigest(row) !== row.recordDigest) no("upload_history_changed");
      previous = row.recordDigest;
    }
    return rows;
  }
  /** Uploads with readable records. One whose content retention deleted must not stop work on the others. */
  const uploadIds = (tx: Tx) => tx.state.datasetUploadRecords.filter(row => row.organizationId === organizationId && row.projectId === tx.scope.projectId && row.kind === "grant" && rowsOf(tx, row.uploadId).every(r => r.record !== null)).map(row => row.uploadId);

  /** Whether this file may be here for its stated purpose now. The uploader's own rights count, not those of whoever asks. */
  function requireRight(tx: Tx, grant: Grant, uploaderId: string) {
    const { state, scope, now } = tx, subject = state.users.find(user => user.id === uploaderId)?.identitySubject;
    let uploader: Principal | null = null;
    try { uploader = subject ? currentPrincipal(state, subject, organizationId) : null; } catch { /* no longer a member */ }
    const held = uploader && resolveProjectGrants(state, uploader, scope.projectId);
    if (!uploader || !held!.projectIds.includes(scope.projectId) || !WRITE.every(p => held!.permissions.includes(p as never))) return no("upload_uploader_not_permitted");
    const { dataset, policy } = currentDatasetPolicy(state, scope, grant.datasetId);
    if (datasetAuthority.approveProvider(state, uploader, dataset) !== true) return no("upload_uploader_not_permitted");
    if (dataset.storageBoundary !== "tenant") return no("upload_data_stays_with_participant");
    if (canonical(dataset.fields.map(field => field.name).sort()) !== canonical([...FIELDS[grant.format]].sort())) return no("upload_dataset_schema_mismatch");
    if (!policy || evaluateUse(policy.body, grant.use, grant.output, now.toISOString()).status !== "permitted") return no("upload_source_right_missing");
    return { dataset, policy };
  }
  /** Register entry, terms version and policy limits of the source (#1252), with this upload as the retrieval. */
  const sourceBinding = (upload: Pick<Upload, "id" | "uploaderId" | "grant">, at: string) => ({ ...upload.grant.source,
    retrieval: { retrievedAt: at, retrievedBy: `upload:${upload.uploaderId}`, locator: `upload:${upload.id}`, sha256: upload.grant.sha256 } });

  function describe(tx: Tx, upload: Upload) {
    const { grant, checked, reviewed } = upload, snapshotId = upload.state === "admitted" ? uploadSnapshotId(upload.id) : null;
    return { id: upload.id, state: upload.state, datasetId: grant.datasetId, format: grant.format, purpose: { use: grant.use, output: grant.output }, source: grant.source,
      bytes: grant.bytes, sha256: grant.sha256, uploaderId: upload.uploaderId, expiresAt: grant.expiresAt, corrects: grant.corrects,
      receivedParts: [...upload.parts].sort(([a], [b]) => a - b).map(([number, part]) => ({ number, ...part })), completedAt: upload.completedAt,
      check: checked && { profile: checked.profile, control: checked.control, rows: checked.rows, refused: checked.refused, totals: checked.report?.totals ?? null, exceptions: checked.report?.exceptions ?? [] },
      review: reviewed && { reviewerId: reviewed.reviewerId, sha256: reviewed.sha256, reason: reviewed.reason },
      snapshot: snapshotId && { id: snapshotId, snapshotDigest: reviewed!.snapshotDigest, use: currentDatasetUse(tx.state, tx.scope, snapshotId, grant.use, grant.output, tx.now).status } };
  }

  async function append(tx: Tx, uploadId: string, key: string, inputHash: string, entry: Entry) {
    const { state, actor, now, scope } = tx, before = rowsOf(tx, uploadId).at(-1);
    const base = { projectId: scope.projectId, uploadId, sequence: (before?.sequence ?? 0) + 1, ...entry, actorId: actor.userId, previousDigest: before?.recordDigest ?? null, createdAt: now };
    state.datasetUploadRecords.push({ id: randomUUID(), organizationId, ...base, recordDigest: await recordDigest(base), idempotencyKey: key, inputHash });
    // File names, parties and amounts stay out of the audit log.
    appendAuditEvent(state, { organizationId, actorId: actor.userId, kind: `dataset_upload.${entry.kind}`, subjectType: "dataset_upload", subjectId: uploadId, payload: { projectId: scope.projectId, sequence: base.sequence, outcome: entry.outcome }, createdAt: now });
  }
  /** One keyed step of an existing upload. The same key and input returns the current view. */
  function step(projectId: string, uploadId: string, key: string, needed: readonly string[], input: unknown, entry: (tx: Tx, upload: Upload) => Promise<Entry>) {
    Key.parse(key);
    return run(projectId, needed, async tx => {
      const inputHash = await digest("dataset-upload-request-v1", { projectId, uploadId, input });
      const prior = tx.state.datasetUploadRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
      if (prior && prior.inputHash !== inputHash) no("idempotency_conflict");
      const upload = replay(await history(tx, uploadId));
      if (prior) return describe(tx, upload);
      await append(tx, upload.id, key, inputHash, await entry(tx, upload));
      return describe(tx, replay(await history(tx, uploadId)));
    });
  }
  const inState = (upload: Upload, ...states: Upload["state"][]) => { if (!states.includes(upload.state)) no(`upload_not_allowed_from_${upload.state}`); };
  const own = (tx: Tx, upload: Upload) => { if (upload.uploaderId !== tx.actor.userId) throw new AccessError(403, "upload_belongs_to_another_person"); };
  const unexpired = (tx: Tx, upload: Upload) => { if (tx.now >= new Date(upload.grant.expiresAt)) no("upload_grant_expired"); };

  /** Admitted files and their rows for another service, inside the same checked transaction. Whoever uses them asks for the current right. */
  function withAdmitted<T>(projectId: string, needed: readonly string[], work: (source: AdmittedFiles) => Promise<T>) {
    return run(projectId, needed, async tx => {
      const known = new Map<string, Upload>();
      return work({ tx, rows: uploadId => { const upload = known.get(uploadId); return upload ? normalizedRows(tx, upload) : no("not_found"); },
        files: async (datasetId, format) => {
          const admitted: AdmittedFile[] = [], withdrawnUploadIds: string[] = [];
          for (const id of uploadIds(tx)) {
            const upload = replay(await history(tx, id)), { grant, reviewed, checked } = upload;
            if (grant.datasetId !== datasetId || grant.format !== format || !reviewed?.snapshotDigest) continue;
            if (upload.state !== "admitted") { withdrawnUploadIds.push(id); continue; }
            known.set(id, upload);
            admitted.push({ uploadId: id, corrects: grant.corrects?.uploadId ?? null, snapshotId: uploadSnapshotId(id), snapshotDigest: reviewed.snapshotDigest, sha256: grant.sha256, rowsSha256: checked!.rowsSha256!,
              availableAt: new Date(Math.ceil(reviewed.at.getTime() / 1000) * 1000).toISOString().replace(".000Z", "Z") });
          }
          const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
          return { admitted: admitted.sort((a, b) => order(a.availableAt, b.availableAt) || order(a.uploadId, b.uploadId)), withdrawnUploadIds: withdrawnUploadIds.sort() };
        } });
    });
  }

  return {
    withAdmitted,
    /** Permission for one person to send one exact file for one dataset and purpose, for at most an hour. */
    grant(projectId: string, key: string, raw: unknown) {
      const { minutes, ...given } = GrantInput.parse(raw);
      Key.parse(key);
      return run(projectId, WRITE, async tx => {
        const inputHash = await digest("dataset-upload-request-v1", { projectId, input: { minutes, ...given } });
        const prior = tx.state.datasetUploadRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
        if (prior && prior.inputHash !== inputHash) no("idempotency_conflict");
        if (prior) return describe(tx, replay(await history(tx, prior.uploadId)));
        const grant: Grant = { ...given, expiresAt: new Date(tx.now.getTime() + minutes * 60_000).toISOString() }, id = randomUUID();
        const { policy } = requireRight(tx, grant, tx.actor.userId);
        admitSnapshotSource(sourceRegister(services.sources), sourceBinding({ id, uploaderId: tx.actor.userId, grant }, tx.now.toISOString()), policy.body, tx.now);
        if (grant.corrects) {
          const earlier = replay(await history(tx, grant.corrects.uploadId));
          if (!["exceptions", "refused", "rejected", "admitted"].includes(earlier.state) || earlier.grant.datasetId !== grant.datasetId || earlier.grant.sha256 === grant.sha256) no("upload_correction_invalid");
        }
        await append(tx, id, key, inputHash, { kind: "grant", outcome: null, record: grant });
        return describe(tx, replay(await history(tx, id)));
      });
    },
    /** Send or resend one part. Repeating the same bytes changes nothing. */
    async putPart(projectId: string, uploadId: string, number: number, bytes: Uint8Array) {
      if (!Number.isInteger(number) || number < 1 || number > UPLOAD_LIMITS.parts || !bytes.length || bytes.length > UPLOAD_LIMITS.part) return no("upload_part_invalid");
      const sha256 = await bytesDigest(bytes);
      return run(projectId, WRITE, async tx => {
        const upload = replay(await history(tx, uploadId)), before = upload.parts.get(number);
        own(tx, upload); inState(upload, "receiving"); unexpired(tx, upload);
        if (before && before.sha256 !== sha256) no("upload_part_conflict");
        if (!before) {
          if ([...upload.parts.values()].reduce((sum, part) => sum + part.bytes, bytes.length) > upload.grant.bytes) no("upload_size_exceeded");
          await tx.files.put(upload.id, `part-${number}`, bytes);
          await append(tx, upload.id, `part:${upload.id}:${number}`, sha256, { kind: "part", outcome: null, record: { number, sha256, bytes: bytes.length } });
        }
        return describe(tx, replay(await history(tx, uploadId)));
      });
    },
    /** Verify the whole file against its grant and queue it for the check. */
    complete: (projectId: string, uploadId: string, key: string) => step(projectId, uploadId, key, WRITE, { complete: true }, async (tx, upload) => {
      own(tx, upload); inState(upload, "receiving"); unexpired(tx, upload);
      requireRight(tx, upload.grant, upload.uploaderId);
      const file = await assemble(tx, upload);
      if (!file || file.length !== upload.grant.bytes) return no("upload_incomplete");
      if (await bytesDigest(file) !== upload.grant.sha256) no("upload_content_mismatch");
      for (const id of uploadIds(tx)) {
        if (id === upload.id) continue;
        const other = replay(await history(tx, id));
        if (HELD.includes(other.state) && other.grant.sha256 === upload.grant.sha256 && other.grant.datasetId === upload.grant.datasetId) no("upload_duplicate_content");
      }
      return { kind: "completed", outcome: null, record: { sha256: upload.grant.sha256, bytes: file.length } };
    }),
    /** Read the file as passive text and reconcile it. A refusal or an exception is a recorded result, not an error. */
    check(projectId: string, uploadId: string, key: string, raw: unknown) {
      const input = CheckInput.parse(raw);
      return step(projectId, uploadId, key, WRITE, { check: input }, async (tx, upload) => {
        inState(upload, "queued");
        requireRight(tx, upload.grant, upload.uploaderId);
        const file = await assemble(tx, upload);
        if (!file || await bytesDigest(file) !== upload.grant.sha256) return no("upload_history_changed");
        let rows: Row[], report: Report;
        const { data: ledger } = LedgerCheck.safeParse(input), { data: dated } = DatedCheck.safeParse(input);
        try {
          const table = readCsv(file, input.profile.delimiter);
          if (upload.grant.format === LEDGER_FORMAT && ledger) { const typed = normalizeLedger(table, ledger.profile); rows = typed; report = reconcileLedger(typed, ledger.control); }
          else if (upload.grant.format === DATED_FORMAT && dated) { const typed = await normalizeDated(table); rows = typed; report = reconcileDated(typed, dated.control); }
          else return no("upload_check_for_another_format");
          if (!rows.length) throw new UploadRefusal("FILE_EMPTY");
        } catch (error) {
          if (!(error instanceof UploadRefusal)) throw error;
          return { kind: "checked", outcome: "refused", record: { ...input, report: null, refused: { code: error.code, where: error.where }, rows: 0, rowsSha256: null } satisfies Checked };
        }
        const held = Date.parse(upload.completedAt!), late = rows.filter(row => latest(row, input) > held).map(row => `date_after_upload:${"entryId" in row ? row.entryId : row.revisionId}`);
        const exceptions = [...report.exceptions, ...late].sort(), bytes = new TextEncoder().encode(canonical(rows)), rowsSha256 = await bytesDigest(bytes);
        await tx.files.put(upload.id, "rows", bytes);
        return { kind: "checked", outcome: exceptions.length ? "exceptions" : "reconciled", record: { ...input, report: { ...report, exceptions }, refused: null, rows: rows.length, rowsSha256 } satisfies Checked };
      });
    },
    /** A second person admits the exact file, which creates its snapshot, or rejects it. */
    review(projectId: string, uploadId: string, key: string, raw: unknown) {
      const input = ReviewInput.parse(raw);
      return step(projectId, uploadId, key, REVIEW, { review: input }, async (tx, upload) => {
        if (upload.uploaderId === tx.actor.userId) throw new AccessError(403, "upload_independence_required");
        if (input.decision === "admit") inState(upload, "reconciled"); else inState(upload, "reconciled", "exceptions");
        if (input.sha256 !== upload.grant.sha256) no("upload_content_mismatch");
        if (input.decision === "reject") return { kind: "reviewed", outcome: "rejected", record: { sha256: input.sha256, reason: input.reason, snapshotDigest: null } satisfies Reviewed };
        const { dataset, policy } = requireRight(tx, upload.grant, upload.uploaderId), { grant, checked } = upload, at = upload.completedAt!;
        const entries = (await normalizedRows(tx, upload)).map(row => ({ id: `row-${row.source.row}`, eventTime: new Date(eventTime(row, checked!)).toISOString(), availableAt: at, vintageId: uploadSnapshotId(upload.id) }));
        const times = entries.map(entry => Date.parse(entry.eventTime)).sort((a, b) => a - b);
        // Only a correction of an admitted file has a snapshot to descend from.
        const parent = grant.corrects && tx.state.datasetSnapshots.some(row => row.organizationId === organizationId && row.projectId === projectId && SnapshotBody.parse(row.body).id === uploadSnapshotId(grant.corrects!.uploadId)) ? uploadSnapshotId(grant.corrects.uploadId) : null;
        const { snapshotDigest } = storeSnapshot(tx.state, SnapshotBody.parse({ schemaVersion: DOMAIN_VERSION, id: uploadSnapshotId(upload.id), datasetId: dataset.id, scope: tx.scope, providerId: dataset.providerId,
          contentDigest: grant.sha256, schemaDigest: datasetSchemaDigest(dataset), policyDigest: policy.policyDigest, asOf: at,
          interval: { start: new Date(times[0]!).toISOString(), end: new Date(times.at(-1)! + 1).toISOString() }, records: entries,
          quality: [{ checkId: grant.format === DATED_FORMAT ? "dated-reconciliation" : "ledger-reconciliation", status: "passed", limitation: "Equal to the control totals the uploader entered and a second person reviewed. This does not show that the records are true." }],
          parentSnapshotId: parent, correctionReason: parent && grant.corrects!.reason }), sourceBinding(upload, at), { actorId: tx.actor.userId, at: tx.now }, services.sources);
        return { kind: "reviewed", outcome: "admitted", record: { sha256: input.sha256, reason: input.reason, snapshotDigest } satisfies Reviewed };
      });
    },
    /** Delete the bytes and end the upload. An admitted file's snapshot can no longer be used by anything. */
    withdraw(projectId: string, uploadId: string, key: string, raw: unknown) {
      const input = WithdrawalInput.parse(raw);
      return step(projectId, uploadId, key, WRITE, { withdraw: input }, async (tx, upload) => {
        if (ENDED.includes(upload.state)) no(`upload_not_allowed_from_${upload.state}`);
        await tx.files.removeAll(upload.id);
        return { kind: "withdrawn", outcome: null, record: input };
      });
    },
    /** End every unfinished upload whose grant has run out, and delete its parts. */
    expire: (projectId: string) => run(projectId, WRITE, async tx => {
      const expired: string[] = [];
      for (const id of uploadIds(tx)) {
        const upload = replay(await history(tx, id));
        if (upload.state !== "receiving" || tx.now < new Date(upload.grant.expiresAt)) continue;
        await tx.files.removeAll(id);
        await append(tx, id, `expire:${id}`, upload.grant.sha256, { kind: "expired", outcome: null, record: {} });
        expired.push(id);
      }
      return { expired };
    }),
    list: (projectId: string) => run(projectId, READ, async tx => {
      const uploads = [];
      for (const id of uploadIds(tx)) uploads.push(describe(tx, replay(await history(tx, id))));
      // Before admission a file is the business of the people who upload and review.
      return { uploads: holds(tx.access, WRITE) || holds(tx.access, REVIEW) ? uploads : uploads.filter(upload => upload.state === "admitted") };
    }),
    /** The normalized rows with their source cells. The right to the data is asked again at every read. */
    rows: (projectId: string, uploadId: string) => run(projectId, READ, async tx => {
      const upload = replay(await history(tx, uploadId)), working = holds(tx.access, WRITE) || holds(tx.access, REVIEW);
      if (upload.state !== "admitted" && !working) throw new AccessError(404, "not_found");
      if (ENDED.includes(upload.state)) no("upload_content_deleted");
      if (!upload.checked?.rowsSha256) return no(`upload_not_allowed_from_${upload.state}`);
      const { policy } = currentDatasetPolicy(tx.state, tx.scope, upload.grant.datasetId), { use, output } = upload.grant;
      const allowed = upload.state === "admitted" ? currentDatasetUse(tx.state, tx.scope, uploadSnapshotId(upload.id), use, output, tx.now).status === "permitted"
        : policy !== null && evaluateUse(policy.body, use, output, tx.now.toISOString()).status === "permitted";
      if (!allowed) throw new AccessError(403, "upload_source_right_missing");
      return { uploadId: upload.id, sha256: upload.grant.sha256, rowsSha256: upload.checked.rowsSha256, timeZone: "timeZone" in upload.checked.profile ? upload.checked.profile.timeZone : null, rows: await normalizedRows(tx, upload) };
    }),
  };

  /** When the row's event happened, in milliseconds. */
  function eventTime(row: Row, { profile }: Pick<Checked, "profile">) {
    return Date.parse("eventAt" in row ? row.eventAt : startOfDay(row.date, "timeZone" in profile ? profile.timeZone : no("upload_history_changed")));
  }
  /** The latest moment a row speaks about. A file cannot describe or publish something after it arrived. */
  function latest(row: Row, check: Pick<Checked, "profile">) { return Math.max(eventTime(row, check), "publishedAt" in row ? Date.parse(row.publishedAt) : 0); }
  async function assemble(tx: Tx, upload: Upload) {
    const numbers = [...upload.parts.keys()].sort((a, b) => a - b);
    if (numbers.some((number, index) => number !== index + 1)) return null;
    const parts: Uint8Array[] = [];
    for (const number of numbers) parts.push(await tx.files.read(upload.id, `part-${number}`) ?? no("upload_history_changed"));
    return new Uint8Array(Buffer.concat(parts));
  }
  async function normalizedRows(tx: Tx, upload: Upload) {
    const bytes = await tx.files.read(upload.id, "rows");
    if (!bytes || await bytesDigest(bytes) !== upload.checked!.rowsSha256) return no("upload_history_changed");
    return JSON.parse(new TextDecoder().decode(bytes)) as Row[];
  }
}
