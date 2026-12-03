import type { FederationUpdate } from '@gefi/federation';
export const CONTRIBUTION_LIMITS = Object.freeze({ dimensions: 4096, bodyBytes: 256 * 1024, cohort: 100, totalBytes: 8 * 1024 * 1024, leaseSeconds: 120 });
export class ArtifactIntegrityError extends Error {
    constructor(readonly code: string, readonly status: 400 | 409 | 413 | 503 = 409) { super(code); }
}
export async function limitedContributionJson(request: Request): Promise<Record<string, unknown>> {
    const declared = request.headers.get('content-length');
    if (declared && Number(declared) > CONTRIBUTION_LIMITS.bodyBytes)
        throw new ArtifactIntegrityError('contribution_body_too_large', 413);
    const reader = request.body?.getReader();
    if (!reader)
        throw new ArtifactIntegrityError('invalid_body', 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
        while (true) {
            const part = await reader.read();
            if (part.done)
                break;
            length += part.value.byteLength;
            if (length > CONTRIBUTION_LIMITS.bodyBytes) {
                await reader.cancel();
                throw new ArtifactIntegrityError('contribution_body_too_large', 413);
            }
            chunks.push(part.value);
        }
    }
    finally {
        reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    let value: unknown;
    try {
        value = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
    }
    catch {
        throw new ArtifactIntegrityError('invalid_body', 400);
    }
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new ArtifactIntegrityError('invalid_body', 400);
    return value as Record<string, unknown>;
}
export function encodeContribution(vector: unknown): Uint8Array {
    if (!Array.isArray(vector) || vector.length < 1)
        throw new ArtifactIntegrityError('invalid_vector', 400);
    if (vector.length > CONTRIBUTION_LIMITS.dimensions)
        throw new ArtifactIntegrityError('vector_too_large', 413);
    const bytes = new Uint8Array(vector.length * 8), view = new DataView(bytes.buffer);
    for (let i = 0; i < vector.length; i++) {
        const value = vector[i];
        if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e100)
            throw new ArtifactIntegrityError('nonfinite_or_unsupported_vector', 400);
        view.setFloat64(i * 8, value, true);
    }
    return bytes;
}
export async function payloadDigest(bytes: Uint8Array) { const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))); return Array.from(hash, b => b.toString(16).padStart(2, '0')).join(''); }
function mapped(row: Record<string, unknown>): FederationUpdate { return { id: String(row.id), roundId: String(row.round_id), participantId: String(row.participant_id), tenantId: String(row.tenant_id), r2Key: String(row.r2_key), payloadSha256: String(row.payload_sha256), payloadSize: Number(row.payload_size), maskSumSha256: row.mask_sum_sha256 == null ? null : String(row.mask_sum_sha256), dpNoiseApplied: Number(row.dp_noise_applied), sampleCount: Number(row.sample_count), createdAt: Number(row.created_at) }; }
export async function readVerifiedContribution(bucket: R2Bucket, update: FederationUpdate, expectedDimensions?: number): Promise<Float64Array> {
    if (!Number.isSafeInteger(update.payloadSize) || update.payloadSize < 8 || update.payloadSize > CONTRIBUTION_LIMITS.dimensions * 8 || update.payloadSize % 8 !== 0 || !Number.isSafeInteger(update.sampleCount) || update.sampleCount < 1 || update.sampleCount > 1e9 || !/^[a-f0-9]{64}$/.test(update.payloadSha256))
        throw new ArtifactIntegrityError('invalid_contribution_receipt');
    const object = await bucket.get(update.r2Key);
    if (!object)
        throw new ArtifactIntegrityError('missing_contribution_payload');
    if (object.size !== update.payloadSize)
        throw new ArtifactIntegrityError('contribution_size_mismatch');
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes.byteLength !== update.payloadSize || await payloadDigest(bytes) !== update.payloadSha256)
        throw new ArtifactIntegrityError('contribution_digest_mismatch');
    const dim = bytes.byteLength / 8;
    if (expectedDimensions !== undefined && dim !== expectedDimensions)
        throw new ArtifactIntegrityError('contribution_dimension_mismatch');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), vector = new Float64Array(dim);
    for (let i = 0; i < dim; i++) {
        const value = view.getFloat64(i * 8, true);
        if (!Number.isFinite(value) || Math.abs(value) > 1e100)
            throw new ArtifactIntegrityError('invalid_stored_vector');
        vector[i] = value;
    }
    return vector;
}
export type ContributionInput = {
    roundId: string;
    participantId: string;
    tenantId: string;
    nodeTokenHash: string;
    bytes: Uint8Array;
    sampleCount: number;
    maskSumSha256: string | null;
    dpNoiseApplied: number;
};
export async function storeImmutableContribution(db: D1Database, bucket: R2Bucket, input: ContributionInput, options: {
    now?: () => number;
    fault?: (point: string) => void | Promise<void>;
} = {}): Promise<{
    status: 200 | 201 | 202 | 409;
    update?: FederationUpdate;
    error?: string;
}> {
    const now = options.now ?? (() => Math.floor(Date.now() / 1000)), bytes = new Uint8Array(input.bytes);
    if (bytes.byteLength < 8 || bytes.byteLength > CONTRIBUTION_LIMITS.dimensions * 8 || bytes.byteLength % 8)
        throw new ArtifactIntegrityError('invalid_vector', 400);
    const sha = await payloadDigest(bytes), generation = crypto.randomUUID().replace(/-/g, ''), r2Key = `federation/rounds/${input.roundId}/updates/${input.participantId}/${sha}/${generation}.f64le`;
    if (!Number.isSafeInteger(input.sampleCount) || input.sampleCount < 1 || input.sampleCount > 1e9 || !Number.isFinite(input.dpNoiseApplied) || input.dpNoiseApplied < 0 || input.maskSumSha256 !== null && !/^[a-f0-9]{64}$/.test(input.maskSumSha256))
        throw new ArtifactIntegrityError('invalid_contribution_metadata', 400);
    const vectorView = new DataView(bytes.buffer);
    for (let i = 0; i < bytes.byteLength; i += 8) {
        const v = vectorView.getFloat64(i, true);
        if (!Number.isFinite(v) || Math.abs(v) > 1e100)
            throw new ArtifactIntegrityError('invalid_vector', 400);
    }
    const prior = await db.prepare('SELECT * FROM federation_updates WHERE round_id=? AND participant_id=?').bind(input.roundId, input.participantId).first<Record<string, unknown>>();
    const receiptMatches = (r: Record<string, unknown>) => r.payload_sha256 === sha && Number(r.payload_size) === bytes.byteLength && r.tenant_id === input.tenantId && Number(r.sample_count) === input.sampleCount && (r.mask_sum_sha256 ?? null) === input.maskSumSha256 && Number(r.dp_noise_applied) === input.dpNoiseApplied;
    if (prior) {
        if (!receiptMatches(prior))
            return { status: 409, error: 'conflicting_contribution' };
        const update = mapped(prior);
        await readVerifiedContribution(bucket, update);
        return { status: 200, update };
    }
    const timestamp = now(), token = crypto.randomUUID();
    await db.prepare(`INSERT OR IGNORE INTO contribution_artifacts(r2_key,round_id,participant_id,tenant_id,sha256,payload_size,state,created_at,updated_at) VALUES(?,?,?,?,?,?,'staging',?,?)`).bind(r2Key, input.roundId, input.participantId, input.tenantId, sha, bytes.byteLength, timestamp, timestamp).run();
    const claimed = await db.prepare(`UPDATE contribution_artifacts SET state='staging',lease_token=?,lease_until=?,updated_at=? WHERE r2_key=? AND state='staging' AND (lease_until IS NULL OR lease_until<=?)`).bind(token, timestamp + CONTRIBUTION_LIMITS.leaseSeconds, timestamp, r2Key, timestamp).run();
    if (!claimed.meta.changes)
        return { status: 202, error: 'contribution_inflight' };
    await options.fault?.('after_upload_intent');
    const written = await bucket.put(r2Key, bytes, { onlyIf: { etagDoesNotMatch: '*' }, customMetadata: { sha256: sha, encoding: 'f64le' } });
    // Conditional writes never repair/overwrite a corrupt accepted object.
    if (!written) {
        const existing = await bucket.get(r2Key);
        if (!existing || existing.size !== bytes.byteLength || await payloadDigest(new Uint8Array(await existing.arrayBuffer())) !== sha)
            throw new ArtifactIntegrityError('existing_content_address_corrupt');
    }
    await options.fault?.('after_object_write');
    const id = `fu_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`, at = now();
    let result: D1Result[];
    try {
        result = await db.batch([
            db.prepare(`INSERT INTO federation_updates(id,round_id,participant_id,tenant_id,r2_key,payload_sha256,payload_size,mask_sum_sha256,dp_noise_applied,sample_count,created_at)
 SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM contribution_artifacts a JOIN federation_participants p ON p.id=a.participant_id JOIN federation_rounds r ON r.id=a.round_id JOIN tenants t ON t.id=a.tenant_id WHERE a.r2_key=? AND a.state='staging' AND a.lease_token=? AND a.lease_until>? AND p.node_token_hash=? AND p.status IN ('invited','accepted','submitted') AND p.tenant_id=a.tenant_id AND p.round_id=a.round_id AND r.status IN ('invite','collect') AND t.status='active' AND t.jurisdiction=r.jurisdiction AND p.jurisdiction=r.jurisdiction)`).bind(id, input.roundId, input.participantId, input.tenantId, r2Key, sha, bytes.byteLength, input.maskSumSha256, input.dpNoiseApplied, input.sampleCount, at, r2Key, token, at, input.nodeTokenHash),
            db.prepare(`UPDATE contribution_artifacts SET state='accepted',lease_token=NULL,lease_until=NULL,updated_at=? WHERE r2_key=? AND lease_token=? AND EXISTS(SELECT 1 FROM federation_updates WHERE id=?)`).bind(at, r2Key, token, id),
            db.prepare(`UPDATE federation_participants SET status='submitted',submitted_at=?,sample_count=? WHERE id=? AND EXISTS(SELECT 1 FROM federation_updates WHERE id=?)`).bind(at, input.sampleCount, input.participantId, id),
            db.prepare(`UPDATE federation_rounds SET status='collect',updated_at=? WHERE id=? AND status='invite' AND EXISTS(SELECT 1 FROM federation_updates WHERE id=?)`).bind(at, input.roundId, id),
        ]);
    }
    catch (error) {
        const winner = await db.prepare('SELECT * FROM federation_updates WHERE round_id=? AND participant_id=?').bind(input.roundId, input.participantId).first<Record<string, unknown>>();
        if (!winner)
            throw error;
        if (!receiptMatches(winner))
            return { status: 409, error: 'conflicting_contribution' };
        const update = mapped(winner);
        await readVerifiedContribution(bucket, update);
        return { status: 200, update };
    }
    if (!result[0]?.meta.changes)
        return { status: 409, error: 'contribution_lease_or_authorization_changed' };
    const row = await db.prepare('SELECT * FROM federation_updates WHERE id=?').bind(id).first<Record<string, unknown>>();
    if (!row)
        throw new ArtifactIntegrityError('contribution_receipt_missing', 503);
    return { status: 201, update: mapped(row) };
}
/** Operator-only library seam. No public cleanup route or arbitrary key deletion. */
export async function reconcileContributionArtifacts(db: D1Database, bucket: R2Bucket, options: {
    now?: () => number;
    graceSeconds?: number;
    limit?: number;
    fault?: (point: string) => void | Promise<void>;
} = {}) {
    const now = (options.now ?? (() => Math.floor(Date.now() / 1000)))(), grace = options.graceSeconds ?? 600, limit = options.limit ?? 50;
    if (!Number.isSafeInteger(now) || !Number.isSafeInteger(grace) || grace < 600 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
        throw new ArtifactIntegrityError('invalid_reconciliation_bounds', 400);
    const rows = await db.prepare(`SELECT r2_key FROM contribution_artifacts a WHERE (state='staging' AND coalesce(lease_until,0)<=? AND updated_at<=? OR state='deleting' AND coalesce(lease_until,0)<=? OR state='tombstone') AND NOT EXISTS(SELECT 1 FROM federation_updates u WHERE u.r2_key=a.r2_key) ORDER BY updated_at,r2_key LIMIT ?`).bind(now, now - grace, now, limit).all<{
        r2_key: string;
    }>();
    let deleted = 0;
    for (const row of rows.results ?? []) {
        const token = crypto.randomUUID();
        const claim = await db.prepare(`UPDATE contribution_artifacts SET state='deleting',lease_token=?,lease_until=?,updated_at=? WHERE r2_key=? AND (state='staging' AND coalesce(lease_until,0)<=? AND updated_at<=? OR state='deleting' AND coalesce(lease_until,0)<=? OR state='tombstone') AND NOT EXISTS(SELECT 1 FROM federation_updates u WHERE u.r2_key=contribution_artifacts.r2_key)`).bind(token, now + 120, now, row.r2_key, now, now - grace, now).run();
        if (!claim.meta.changes)
            continue;
        await options.fault?.('after_gc_claim');
        await bucket.delete(row.r2_key);
        await options.fault?.('after_gc_delete');
        await db.prepare(`UPDATE contribution_artifacts SET state='tombstone',lease_token=NULL,lease_until=NULL,updated_at=? WHERE r2_key=? AND state='deleting' AND lease_token=?`).bind(now, row.r2_key, token).run();
        deleted++;
    }
    return { examined: rows.results?.length ?? 0, deleted };
}
