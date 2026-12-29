// Stored dated input views (#1538), served by dataset-upload-routes.ts: which admitted rows of one dataset were known here at a cutoff.
// The caller asks the question. Which files are read, and when each became available here, come only from the upload records. A stored view
// keeps the question, its exact files and the digest of the answer, and is selected again from the stored bytes at every read.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { DatedViewRow, Repository } from "@gefi/db";
import { digest, Id } from "@gefi/schemas/domain/common";
import { DatedInputError, datedInputView, type DatedInputRequest } from "@gefi/schemas/domain/dated-input-view";
import { DATED_FORMAT, type DatedFileRow } from "@gefi/schemas/domain/dated-upload";
import { DataPolicy, DataUse, evaluateUse } from "@gefi/schemas/domain/datasets";
import { z } from "zod";
import { AccessError } from "./authorization.js";
import { currentDatasetPolicy, currentDatasetUse } from "./dataset-rights.js";
import { createDatasetUploads, type AdmittedFile, type AdmittedFiles } from "./dataset-uploads.js";
import type { VerifiedDomainPrincipal } from "./domain-access.js";

const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/), Text = z.string().max(64), LIMITS = { files: 200, rows: 20_000, cells: 20_000 };
/** datedInputView checks every date, instant and identity again. This only bounds the shape and the work. */
const ViewRequest = z.strictObject({
  datasetId: Id, use: DataUse, output: DataPolicy.shape.permittedOutputs.element,
  purpose: z.enum(["input", "target"]), cutoff: Text, maxAgeDays: z.number().int().min(0).max(3660),
  calendar: z.strictObject({ id: z.string().max(128), closed: z.array(Text).max(1000) }),
  universe: z.array(z.strictObject({ entityId: z.string().max(128), from: Text, to: Text.nullable(), toKnownAt: Text.nullable() })).min(1).max(500),
  periods: z.array(Text).min(1).max(400),
}).refine(r => r.universe.length * r.periods.length <= LIMITS.cells, "too many entities and periods");
type ViewRequest = z.infer<typeof ViewRequest>;
/** `replaced`: a corrected file was already available. `correction_after_cutoff`: it corrects a file, but was not available yet. */
type Role = "read" | "replaced" | "correction_after_cutoff";
type File = Pick<AdmittedFile, "uploadId" | "snapshotId" | "snapshotDigest" | "sha256" | "rowsSha256" | "availableAt"> & { role: Role };
type Stored = { request: ViewRequest; files: File[]; withdrawnUploadIds: string[] };

const READ = ["datasets:read"] as const, WRITE = [...READ, "datasets:write"] as const;

export function createDatedViews(repository: Repository, principal: VerifiedDomainPrincipal, services: Parameters<typeof createDatasetUploads>[2] = {}) {
  const { organizationId } = principal, { withAdmitted } = createDatasetUploads(repository, principal, services);

  function requireRight({ tx }: AdmittedFiles, { datasetId, use, output }: ViewRequest, files: readonly { snapshotId: string }[]) {
    const { policy } = currentDatasetPolicy(tx.state, tx.scope, datasetId);
    if (!policy || evaluateUse(policy.body, use, output, tx.now.toISOString()).status !== "permitted" || files.some(file => currentDatasetUse(tx.state, tx.scope, file.snapshotId, use, output, tx.now).status !== "permitted")) throw new AccessError(403, "dated_view_right_missing");
  }
  /** The complete input of the shared rule, with the rows of every file that is read. */
  async function inputOf(source: AdmittedFiles, { request, files }: Stored): Promise<DatedInputRequest> {
    const { purpose, cutoff, maxAgeDays, calendar, universe, periods } = request, rows: DatedInputRequest["rows"] = [];
    for (const file of files) if (file.role === "read") {
      for (const { source: from, ...row } of await source.rows(file.uploadId) as DatedFileRow[]) rows.push({ ...row, deliveryId: `${file.uploadId}:row-${from.row}`, retrievedAt: file.availableAt });
      if (rows.length > LIMITS.rows) throw new Error("dated_view_too_many_rows");
    }
    return { purpose, cutoff, maxAgeDays, calendar, universe, periods, rows };
  }
  async function select(input: DatedInputRequest) {
    try { return await datedInputView(input); }
    catch (error) { if (error instanceof DatedInputError) throw new Error(`dated_view_${error.code.toLowerCase()}`); throw error; }
  }
  const recordDigest = (projectId: string, record: Stored, viewSha256: string) => digest("dated-view-record-v1", { projectId, record, viewSha256 });
  const describe = (row: DatedViewRow, view: Awaited<ReturnType<typeof datedInputView>>) => ({ id: row.id, recordSha256: row.recordSha256, viewSha256: row.viewSha256, ...row.record as Stored, view, recordedBy: row.actorId, recordedAt: row.createdAt.toISOString() });

  /** Select a stored view again. Every file must still be admitted, unchanged and permitted, and the answer must be the stored one. */
  async function replay(source: AdmittedFiles, row: DatedViewRow) {
    if (row.record === null) throw new Error("dated_view_content_deleted");
    const record = row.record as Stored, now = await source.files(record.request.datasetId, DATED_FORMAT);
    for (const file of record.files) {
      const current = now.admitted.find(f => f.uploadId === file.uploadId);
      if (!current) throw new Error("dated_view_file_withdrawn");
      if (current.snapshotDigest !== file.snapshotDigest || current.rowsSha256 !== file.rowsSha256 || current.availableAt !== file.availableAt) throw new Error("dated_view_changed");
    }
    requireRight(source, record.request, record.files);
    const input = await inputOf(source, record), view = await select(input);
    if (view.viewSha256 !== row.viewSha256 || await recordDigest(row.projectId, record, view.viewSha256) !== row.recordSha256) throw new Error("dated_view_changed");
    return { input, view };
  }
  const own = (source: AdmittedFiles, projectId: string) => source.tx.state.datedViews.filter(row => row.organizationId === organizationId && row.projectId === projectId);
  function find(source: AdmittedFiles, projectId: string, viewId: string) {
    const row = own(source, projectId).find(r => r.id === z.uuid().parse(viewId));
    if (!row) throw new AccessError(404, "not_found");
    return row;
  }

  return {
    record(projectId: string, key: string, raw: unknown) {
      const request = ViewRequest.parse(raw);
      Key.parse(key);
      return withAdmitted(projectId, WRITE, async source => {
        const { tx } = source, inputHash = await digest("dated-view-request-v1", { projectId, request });
        const prior = tx.state.datedViews.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
        if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
        if (prior) return describe(prior, (await replay(source, prior)).view);
        const { admitted, withdrawnUploadIds } = await source.files(request.datasetId, DATED_FORMAT), cutoff = Date.parse(request.cutoff);
        requireRight(source, request, admitted);
        if (Number.isNaN(cutoff)) throw new Error("dated_view_invalid_instant");
        // Until the cutoff has passed, more could still become known before it.
        if (cutoff > tx.now.getTime()) throw new Error("dated_view_cutoff_in_future");
        if (admitted.length > LIMITS.files) throw new Error("dated_view_too_many_files");
        const known = (file: AdmittedFile) => Date.parse(file.availableAt) <= cutoff;
        const role = (file: AdmittedFile): Role => file.corrects && !known(file) && admitted.some(f => f.uploadId === file.corrects) ? "correction_after_cutoff"
          : admitted.some(f => f.corrects === file.uploadId && known(f)) ? "replaced" : "read";
        const files = admitted.map((file): File => { const { uploadId, snapshotId, snapshotDigest, sha256, rowsSha256, availableAt } = file; return { uploadId, snapshotId, snapshotDigest, sha256, rowsSha256, availableAt, role: role(file) }; });
        const record: Stored = { request, files, withdrawnUploadIds }, view = await select(await inputOf(source, record));
        const row: DatedViewRow = { id: randomUUID(), organizationId, projectId, datasetId: request.datasetId, purpose: request.purpose, cutoff: new Date(cutoff), viewSha256: view.viewSha256,
          recordSha256: await recordDigest(projectId, record, view.viewSha256), record, actorId: tx.actor.userId, idempotencyKey: key, inputHash, createdAt: tx.now };
        tx.state.datedViews.push(row);
        appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: "dated_view.recorded", subjectType: "dated_view", subjectId: row.id, payload: { projectId, purpose: row.purpose, recordSha256: row.recordSha256 }, createdAt: tx.now });
        return describe(row, view);
      });
    },
    inspect: (projectId: string, viewId: string) => withAdmitted(projectId, READ, async source => { const row = find(source, projectId, viewId); return describe(row, (await replay(source, row)).view); }),
    /** The rule's complete input, so that anyone allowed to read it can select the rows again with the Python version. */
    input: (projectId: string, viewId: string) => withAdmitted(projectId, READ, async source => { const row = find(source, projectId, viewId); return { viewSha256: row.viewSha256, input: (await replay(source, row)).input }; }),
    /** No values, so the list stays readable after the right to the data has ended. */
    list: (projectId: string) => withAdmitted(projectId, READ, async source => ({ views: own(source, projectId).map(row => ({ id: row.id, datasetId: row.datasetId, purpose: row.purpose, cutoff: row.cutoff.toISOString(), viewSha256: row.viewSha256,
      recordSha256: row.recordSha256, recordedBy: row.actorId, recordedAt: row.createdAt.toISOString() })) })),
  };
}
