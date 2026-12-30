// Stored obligations, controls, tests and remediation cases for one project (#1555), served by control-routes.ts. A real register needs the
// reviewed activity and territory scope of #1254, which counsel has not reviewed (#2064). Until then only synthetic obligations are accepted:
// a `fictional-` or `synthetic-` framework, cited at a reserved test domain. It records reviewers' judgements. It decides no legal
// applicability and certifies nothing.
import { randomUUID } from "node:crypto";
import { appendAuditEvent } from "@gefi/audit-events";
import type { ControlRecordRow, MemoryStore, Repository } from "@gefi/db";
import { bytesDigest, canonical, digest, Id, type Admission } from "@gefi/schemas/domain/common";
import { advanceCase, Control, controlMatrix, Obligation, openCase, requestState, type EvidenceRequest, type RemediationCase, type ScopeGrant } from "@gefi/schemas/domain/control-register";
import { z } from "zod";
import { AccessError, currentPrincipal, type Principal } from "./authorization.js";
import { createDomainAccess, type VerifiedDomainPrincipal } from "./domain-access.js";
import { resolveProjectGrants } from "./project-admission.js";

const Key = z.string().regex(/^[A-Za-z0-9:_-]{1,128}$/), Day = z.iso.date(), Text = z.string().trim().min(1).max(500);
const obligationInput = z.record(z.string(), z.unknown()), definitionInput = z.record(z.string(), z.unknown());
const EvidenceInput = Control.shape.evidence.element;
const EvidenceWithdrawal = z.strictObject({ id: Id, version: Id, reason: Text });
/** A failed test opens its case in the same record, so no failure can be left without an owner and a deadline. */
const TestInput = z.strictObject({ result: z.enum(["passed", "failed"]), sampled: z.number().int().positive(), exceptions: z.number().int().nonnegative(),
  case: z.strictObject({ materiality: z.enum(["high", "medium", "low"]), dueOn: Day }).nullable() }).refine(t => (t.result === "failed") === (t.case !== null), "a failed test, and only a failed test, opens a case");
const ExceptionInput = z.strictObject({ reason: Text, expiresOn: Day });
const CaseStep = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("contain"), interimLimit: Text }), z.strictObject({ kind: z.literal("remediate"), evidenceSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  z.strictObject({ kind: z.literal("retest"), result: z.enum(["passed", "failed"]) }), z.strictObject({ kind: z.literal("close"), rationale: Text }),
]);
const RequestInput = z.strictObject({ evidenceId: Id, assigneeId: z.uuid(), dueOn: Day, note: Text });
const RequestWithdrawal = z.strictObject({ requestId: Id, reason: Text });
const FileInput = z.strictObject({ asOf: Day.nullable() });
const GrantInput = z.strictObject({ entityIds: z.array(Id).max(200) });

type ObligationRecord = { obligation: Omit<Obligation, "reviewerId"> };
type ControlRecord = { definition: Omit<Control, "evidence" | "test" | "exception"> };
type Decision = { obligationId: string; entityId: string; version: string; applicability: Obligation["applicability"]; rationale: string | null; decidedBy: string; at: string };
/** Every piece of evidence that was ever on file, also when it was taken back. */
type Filed = z.infer<typeof EvidenceInput> & { controlId: string; recordedBy: string; at: string; takenBack: { by: string; at: string; reason: string } | null };
type Register = { obligations: Map<string, Obligation>; controls: Map<string, Control>; owners: Map<string, Set<string>>; cases: RemediationCase[]; grants: Map<string, ScopeGrant>; decisions: Decision[]; requests: EvidenceRequest[]; filed: Filed[] };
type Tx = { state: MemoryStore; access: Admission; actor: Principal; now: Date };
type Entry = Pick<ControlRecordRow, "kind" | "subjectId" | "outcome" | "record">;

const READ = ["runs:read", "evidence:read"] as const;
const WRITE = [...READ, "evidence:write"] as const;
const REVIEW = [...READ, "results:review"] as const;
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
/** RFC 2606 and RFC 6761 names, which can never cite a real rule. */
const reservedHost = (host: string) => /(^|\.)(example|invalid|test|localhost)$/.test(host) || /(^|\.)example\.(com|net|org)$/.test(host);
/** Until the scope review of #1254, an obligation must say it is made up, in its framework and in its reference. */
export function requireSyntheticObligation(obligation: Pick<Obligation, "framework" | "reference">) {
  if (!/^(fictional|synthetic)-/.test(obligation.framework) || !reservedHost(new URL(obligation.reference).hostname)) throw new Error("control_obligation_not_synthetic");
}

/** What a test was made against: the current version of every mapped obligation and the control itself, without its next due date. */
const basisOf = ({ dueOn: _dueOn, ...control }: ControlRecord["definition"], obligations: Register["obligations"]) =>
  digest("control-basis-v1", { ...control, versions: control.obligationIds.map(id => obligations.get(id)!.version) });

/** Rebuild the register from its history. Every rule of the reference module runs again, so a stored step it would refuse stops the read. */
async function replay(rows: readonly ControlRecordRow[]): Promise<Register> {
  const register: Register = { obligations: new Map(), controls: new Map(), owners: new Map(), cases: [], grants: new Map(), decisions: [], requests: [], filed: [] };
  const { obligations, controls, owners, cases, grants, decisions, requests, filed } = register;
  const waiting = (controlId: string) => requests.filter(item => item.controlId === controlId && item.answer === null && item.ended === null);
  const set = (control: Control, change: Partial<Control>) => controls.set(control.id, Control.parse({ ...control, ...change }));
  const latestCase = (controlId: string) => cases.map(item => item.controlId).lastIndexOf(controlId);
  /** A new version ends what was tested and excepted against the old one, and reopens the control's latest case. */
  async function revise(controlId: string, row: ControlRecordRow) {
    const control = controls.get(controlId)!, { evidence: _evidence, test: _test, exception: _exception, ...definition } = control;
    set(control, { test: null, exception: null });
    const at = latestCase(controlId), item = cases[at], policyRevision = await basisOf(definition, obligations);
    if (item && item.policyRevision !== policyRevision) cases[at] = { ...advanceCase(item, { kind: "policy_revised", on: dayOf(row.createdAt), actorId: row.actorId, policyRevision }), ownerId: control.ownerId };
  }
  for (const row of rows) {
    const on = dayOf(row.createdAt), { subjectId } = row;
    if (row.kind === "obligation") {
      const { obligation } = row.record as ObligationRecord, before = obligations.get(subjectId), next = Obligation.parse({ ...obligation, reviewerId: obligation.applicability === "unknown" ? null : row.actorId });
      if (before && before.entityId !== next.entityId) throw new Error("control_obligation_moved");
      const terms = (o: Obligation) => canonical({ activity: o.activity, region: o.region, framework: o.framework, effectiveFrom: o.effectiveFrom, reference: o.reference });
      if (before?.version === next.version && terms(before) !== terms(next)) throw new Error("control_obligation_needs_new_version");
      obligations.set(subjectId, next);
      decisions.push({ obligationId: subjectId, entityId: next.entityId, version: next.version, applicability: next.applicability, rationale: next.rationale, decidedBy: row.actorId, at: row.createdAt.toISOString() });
      if (before && before.version !== next.version) for (const control of [...controls.values()]) if (control.obligationIds.includes(subjectId)) await revise(control.id, row);
      continue;
    }
    if (row.kind === "grant") { grants.set(subjectId, { entityIds: (row.record as { entityIds: string[] }).entityIds, revokedOn: row.outcome === "revoked" ? on : null }); continue; }
    if (row.kind === "control") {
      const { definition } = row.record as ControlRecord, before = controls.get(subjectId);
      if (definition.obligationIds.some(id => !obligations.has(id))) throw new Error("control_obligation_unknown");
      controls.set(subjectId, Control.parse({ ...definition, evidence: before?.evidence ?? [], test: null, exception: null }));
      owners.set(subjectId, (owners.get(subjectId) ?? new Set()).add(definition.ownerId));
      const at = latestCase(subjectId);
      if (at >= 0 && cases[at]!.state !== "closed") cases[at] = { ...cases[at]!, ownerId: definition.ownerId };
      for (const item of waiting(subjectId)) if (!definition.requiredEvidence.includes(item.evidenceId)) item.ended = "not_needed";
      if (before) await revise(subjectId, row);
      continue;
    }
    const control = controls.get(subjectId);
    if (!control) throw new AccessError(404, "not_found");
    const independent = () => { if (owners.get(subjectId)!.has(row.actorId)) throw new AccessError(403, "control_independence_required"); };
    const last = latestCase(subjectId), openItem = last >= 0 && cases[last]!.state !== "closed";
    if (row.kind === "evidence") {
      const evidence = EvidenceInput.parse(row.record);
      if (evidence.collectedOn > on) throw new Error("control_evidence_in_future");
      if (!control.requiredEvidence.includes(evidence.id)) throw new Error("control_evidence_not_requested");
      if (control.evidence.some(e => e.id === evidence.id && e.version === evidence.version)) throw new Error("control_evidence_version_exists");
      set(control, { evidence: [...control.evidence, evidence] });
      filed.push({ controlId: subjectId, ...evidence, recordedBy: row.actorId, at: row.createdAt.toISOString(), takenBack: null });
      // Evidence that has already run out answers nothing.
      if (evidence.validUntil > on) for (const item of waiting(subjectId)) if (item.evidenceId === evidence.id) item.answer = { version: evidence.version, by: row.actorId, on };
    } else if (row.kind === "evidence_withdrawal") {
      const { id, version, reason } = row.record as z.infer<typeof EvidenceWithdrawal>, evidence = control.evidence.filter(e => e.id !== id || e.version !== version);
      if (evidence.length === control.evidence.length) throw new Error("control_evidence_not_found");
      filed.find(item => item.controlId === subjectId && item.id === id && item.version === version && item.takenBack === null)!.takenBack = { by: row.actorId, at: row.createdAt.toISOString(), reason };
      // Whoever asked for it is waiting again, unless the control no longer needs it or someone has asked again since.
      const answered = requests.filter(item => item.controlId === subjectId && item.evidenceId === id && item.answer?.version === version && item.ended === null);
      for (const item of answered) { item.answer = null; if (!control.requiredEvidence.includes(id)) item.ended = "not_needed"; else if (waiting(subjectId).some(other => other !== item && other.evidenceId === id)) item.ended = "asked_again"; }
      // The test relied on what was on file. It no longer counts.
      set(control, { evidence, ...(control.test?.result === "passed" ? { test: null } : {}) });
    } else if (row.kind === "request" && row.outcome === "asked") {
      const { evidenceId, assigneeId, dueOn, note } = RequestInput.parse(row.record);
      if (!control.requiredEvidence.includes(evidenceId)) throw new Error("control_evidence_not_requested");
      if (dueOn < on) throw new Error("control_due_in_past");
      if (waiting(subjectId).some(item => item.evidenceId === evidenceId)) throw new Error("control_request_open");
      requests.push({ id: `request-${row.sequence}`, controlId: subjectId, evidenceId, assigneeId, dueOn, note, askedBy: row.actorId, at: row.createdAt.toISOString(), answer: null, ended: null, endReason: null });
    } else if (row.kind === "request") {
      const { requestId, reason } = RequestWithdrawal.parse(row.record), item = waiting(subjectId).find(found => found.id === requestId);
      if (!item) throw new Error("control_request_not_open");
      item.ended = "withdrawn"; item.endReason = reason;
    } else if (row.kind === "test") {
      independent();
      if (openItem) throw new Error("control_case_open");
      const { case: opened, ...test } = row.record as z.infer<typeof TestInput>;
      set(control, { test: { ...test, on, testerId: row.actorId } });
      if (opened) {
        if (opened.dueOn < on) throw new Error("control_due_in_past");
        const { evidence: _evidence, test: _test, exception: _exception, ...definition } = control;
        cases.push(openCase(controls.get(subjectId), { id: `case-${row.sequence}`, policyRevision: await basisOf(definition, obligations), ...opened }));
      }
    } else if (row.kind === "exception") {
      independent();
      const exception = row.record as z.infer<typeof ExceptionInput>;
      if (exception.expiresOn <= on) throw new Error("control_due_in_past");
      set(control, { exception: { ...exception, approverId: row.actorId } });
    } else {
      const step = CaseStep.parse(row.record);
      if (!openItem) throw new Error("control_case_not_open");
      if (step.kind === "retest" || step.kind === "close") independent();
      cases[last] = advanceCase(cases[last]!, { ...step, on, actorId: row.actorId });
    }
  }
  return register;
}

export function createControlRecords(repository: Repository, principal: VerifiedDomainPrincipal, clock: () => Date = () => new Date()) {
  const { organizationId } = principal, access = createDomainAccess(repository, principal, resolveProjectGrants);
  const holds = (admission: Admission, needed: readonly string[]) => needed.every(permission => admission.permissions.includes(permission as never));
  /** Someone without the permission learns nothing, not even that a register exists. */
  const run = <T>(projectId: string, needed: readonly string[], work: (tx: Tx) => Promise<T>) => access(async (state, admission, actor) => {
    if (!admission.projectIds.includes(projectId) || !holds(admission, needed)) throw new AccessError(404, "not_found");
    return work({ state, access: admission, actor, now: clock() });
  }, projectId);
  /** Whether another person holds these permissions in the project now. */
  function mayAct(state: MemoryStore, projectId: string, userId: string, needed: readonly string[]) {
    const subject = state.users.find(user => user.id === userId)?.identitySubject;
    if (!subject) return false;
    let person: Principal;
    try { person = currentPrincipal(state, subject, organizationId); } catch { return false; }
    const admission = resolveProjectGrants(state, person, projectId);
    return admission.projectIds.includes(projectId) && needed.every(permission => admission.permissions.includes(permission as never));
  }

  const recordDigest = (row: Omit<ControlRecordRow, "id" | "organizationId" | "recordDigest" | "idempotencyKey" | "inputHash">) => digest("control-record-v1", { projectId: row.projectId, sequence: row.sequence, kind: row.kind, subjectId: row.subjectId,
    outcome: row.outcome, actorId: row.actorId, record: row.record, previousDigest: row.previousDigest, createdAt: row.createdAt.toISOString() });
  async function history(state: MemoryStore, projectId: string) {
    const rows = state.controlRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId).sort((a, b) => a.sequence - b.sequence);
    if (rows.some(row => row.record === null)) throw new Error("control_content_deleted");
    let previous: string | null = null;
    for (const [index, row] of rows.entries()) {
      if (row.sequence !== index + 1 || row.previousDigest !== previous || await recordDigest(row) !== row.recordDigest) throw new Error("control_history_changed");
      previous = row.recordDigest;
    }
    return rows;
  }

  /** What this person may see. Writers and reviewers see the whole register. Anyone else sees only the entities named in a current grant. */
  async function view(tx: Tx, projectId: string, asOf = dayOf(tx.now)) {
    const rows = await history(tx.state, projectId), now = await replay(rows), past = asOf === dayOf(tx.now) ? now : await replay(rows.filter(row => dayOf(row.createdAt) <= asOf));
    const whole = holds(tx.access, WRITE) || holds(tx.access, REVIEW), obligations = [...past.obligations.values()], controls = [...past.controls.values()];
    // Access follows today's grant, also for an earlier day.
    const stored = now.grants.get(tx.actor.userId), grant: ScopeGrant | undefined = whole ? { entityIds: obligations.map(o => o.entityId), revokedOn: null } : stored;
    if (!grant || grant.revokedOn !== null) throw new AccessError(404, "not_found");
    const matrix = controlMatrix(obligations, controls, asOf, grant), shown = new Set(matrix.flatMap(row => row.controls.map(c => c.controlId))), states = new Map(matrix.flatMap(row => row.controls.map(c => [c.controlId, c] as const)));
    const visible = obligations.filter(o => grant.entityIds.includes(o.entityId)), named = new Set(visible.map(o => o.id));
    return {
      readerId: tx.actor.userId, /** What the project lets this person record. */ may: { write: holds(tx.access, WRITE), review: holds(tx.access, REVIEW) },
      obligations: visible,
      /** A control may also answer an obligation of another entity. This reader is not told that there is one. */
      controls: controls.filter(c => shown.has(c.id)).map(c => ({ ...c, obligationIds: c.obligationIds.filter(id => named.has(id)) })),
      /** Who else may see part of the register now. Only for people who see all of it. */
      ...(whole ? { readers: [...now.grants].filter(([, g]) => g.revokedOn === null).map(([userId, g]) => ({ userId, entityIds: [...g.entityIds] })),
        people: tx.state.memberships.filter(row => row.organizationId === organizationId && mayAct(tx.state, projectId, row.userId, READ)).map(row => ({ userId: row.userId, name: tx.state.users.find(user => user.id === row.userId)!.displayName, mayWrite: mayAct(tx.state, projectId, row.userId, WRITE) })) } : {}),
      projectId, asOf, matrix,
      /** In the order it was collected. What was taken back stays listed, with the reason. */
      evidence: past.filed.filter(item => shown.has(item.controlId)).sort((a, b) => a.collectedOn !== b.collectedOn ? a.collectedOn < b.collectedOn ? -1 : 1 : a.id !== b.id ? a.id < b.id ? -1 : 1 : a.at < b.at ? -1 : 1),
      requests: past.requests.filter(item => shown.has(item.controlId)).map(item => ({ ...item, state: requestState(item, asOf), /** Someone who lost access cannot answer any more. */ assigneeMayAnswer: mayAct(tx.state, projectId, item.assigneeId, WRITE) })),
      unknownObligationIds: matrix.filter(row => row.status === "applicability_open").map(row => row.obligationId),
      acceptedExceptions: controls.filter(c => shown.has(c.id) && states.get(c.id)!.state === "excepted").map(c => ({ controlId: c.id, ...c.exception! })),
      cases: past.cases.filter(item => shown.has(item.controlId)).map(item => ({ ...item, overdue: item.state !== "closed" && asOf > item.dueOn })),
      /** Every applicability decision ever made, next to the current gap. */
      decisions: past.decisions.filter(d => grant.entityIds.includes(d.entityId)),
      limitations: ["These are reviewers' records. They are not a certification, legal advice or a regulator's acceptance.",
        "Only synthetic obligations can be recorded until the entity, activity and territory scope has been reviewed (#1254)."],
    };
  }

  const asks = (tx: Tx) => { if (!holds(tx.access, WRITE) && !holds(tx.access, REVIEW)) throw new AccessError(404, "not_found"); };
  /** One keyed write. The same key and input returns the current view. Rules run on the whole history with the new row, and a refusal undoes it. */
  function write(projectId: string, key: string, needed: readonly string[], input: unknown, entry: (tx: Tx, current: Register) => Entry) {
    Key.parse(key);
    return run(projectId, needed, async tx => {
      const inputHash = await digest("control-request-v1", { projectId, input }), prior = tx.state.controlRecords.find(row => row.organizationId === organizationId && row.actorId === tx.actor.userId && row.idempotencyKey === key);
      if (prior && prior.inputHash !== inputHash) throw new Error("idempotency_conflict");
      if (!prior) {
        const rows = await history(tx.state, projectId), made = entry(tx, await replay(rows));
        const base = { projectId, sequence: rows.length + 1, ...made, actorId: tx.actor.userId, previousDigest: rows.at(-1)?.recordDigest ?? null, createdAt: tx.now };
        const row: ControlRecordRow = { id: randomUUID(), organizationId, ...base, recordDigest: await recordDigest(base), idempotencyKey: key, inputHash };
        await replay([...rows, row]);
        tx.state.controlRecords.push(row);
        appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: `control.${made.kind}.recorded`, subjectType: "control_register", subjectId: projectId, payload: { projectId, sequence: base.sequence, subject: made.subjectId, outcome: made.outcome }, createdAt: tx.now });
      }
      return view(tx, projectId);
    });
  }

  return {
    /** The register now, or as it stood at the end of an earlier day. */
    inspect: (projectId: string, asOf?: string) => run(projectId, READ, tx => {
      if (asOf !== undefined && Day.parse(asOf) > dayOf(tx.now)) throw new Error("control_date_in_future");
      return view(tx, projectId, asOf);
    }),
    /** Who recorded what and when, for writers and reviewers. It stays readable after retention deleted the content. */
    auditTrail: (projectId: string) => run(projectId, READ, async tx => {
      if (!holds(tx.access, WRITE) && !holds(tx.access, REVIEW)) throw new AccessError(404, "not_found");
      return tx.state.controlRecords.filter(row => row.organizationId === organizationId && row.projectId === projectId).sort((a, b) => a.sequence - b.sequence)
        .map(({ sequence, kind, subjectId, outcome, actorId, recordDigest: sha256, previousDigest, createdAt, record }) => ({ sequence, kind, subjectId, outcome, actorId, sha256, previousDigest, at: createdAt.toISOString(), contentKept: record !== null }));
    }),
    /** An unknown obligation can be listed by a writer. Calling it in scope or excluded is a reviewer's decision, recorded under their name. */
    recordObligation(projectId: string, key: string, raw: unknown) {
      const given = obligationInput.parse(raw), decided = given["applicability"] !== "unknown";
      const { reviewerId: _reviewer, ...obligation } = Obligation.parse({ ...given, reviewerId: decided ? "reviewer" : null });
      requireSyntheticObligation(obligation);
      return write(projectId, key, decided ? REVIEW : WRITE, { obligation }, (tx, current) => {
        const { reviewerId: _before, ...before } = current.obligations.get(obligation.id) ?? { reviewerId: null };
        if (canonical(before) === canonical(obligation)) throw new Error("control_unchanged");
        if (obligation.nextReviewOn !== null && obligation.nextReviewOn <= dayOf(tx.now)) throw new Error("control_due_in_past");
        return { kind: "obligation", subjectId: obligation.id, outcome: obligation.applicability, record: { obligation } satisfies ObligationRecord };
      });
    },
    /** Define or change a control. A change ends its test and exception and reopens its latest case. */
    defineControl(projectId: string, key: string, raw: unknown) {
      const { evidence: _e, test: _t, exception: _x, ...definition } = Control.parse({ ...definitionInput.parse(raw), evidence: [], test: null, exception: null });
      return write(projectId, key, WRITE, { definition }, (tx, current) => {
        const { evidence: _evidence, test: _test, exception: _exception, ...before } = current.controls.get(definition.id) ?? { evidence: [], test: null, exception: null };
        if (canonical(before) === canonical(definition)) throw new Error("control_unchanged");
        if (!mayAct(tx.state, projectId, definition.ownerId, WRITE)) throw new AccessError(403, "control_owner_not_permitted");
        return { kind: "control", subjectId: definition.id, outcome: definition.ownerId, record: { definition } satisfies ControlRecord };
      });
    },
    addEvidence(projectId: string, controlId: string, key: string, raw: unknown) {
      const record = EvidenceInput.parse(raw);
      return write(projectId, key, WRITE, { controlId, evidence: record }, () => ({ kind: "evidence", subjectId: Id.parse(controlId), outcome: null, record }));
    },
    withdrawEvidence(projectId: string, controlId: string, key: string, raw: unknown) {
      const record = EvidenceWithdrawal.parse(raw);
      return write(projectId, key, WRITE, { controlId, withdrawal: record }, () => ({ kind: "evidence_withdrawal", subjectId: Id.parse(controlId), outcome: null, record }));
    },
    /** Ask someone who can record evidence for one piece of it by a day. A writer or a reviewer may ask. */
    requestEvidence(projectId: string, controlId: string, key: string, raw: unknown) {
      const record = RequestInput.parse(raw);
      return write(projectId, key, READ, { controlId, request: record }, tx => {
        asks(tx);
        if (!mayAct(tx.state, projectId, record.assigneeId, WRITE)) throw new AccessError(403, "control_assignee_not_permitted");
        return { kind: "request", subjectId: Id.parse(controlId), outcome: "asked", record };
      });
    },
    withdrawRequest(projectId: string, controlId: string, key: string, raw: unknown) {
      const record = RequestWithdrawal.parse(raw);
      return write(projectId, key, READ, { controlId, requestWithdrawal: record }, tx => { asks(tx); return { kind: "request", subjectId: Id.parse(controlId), outcome: "withdrawn", record }; });
    },
    /** What this person may see now, as a file: the control matrix, the evidence in order, requests, cases and decisions. Making one is on the audit record. */
    makeFile(projectId: string, raw: unknown) {
      const { asOf } = FileInput.parse(raw);
      return run(projectId, READ, async tx => {
        if (asOf !== null && asOf > dayOf(tx.now)) throw new Error("control_date_in_future");
        const { may: _may, readers, people: _people, readerId, requests, ...content } = { readers: undefined, people: undefined, ...await view(tx, projectId, asOf ?? undefined) };
        const bytes = canonical({ version: "control-register-file-1", madeFor: readerId, madeAt: tx.now.toISOString(), /** A limited reader is told that this is a part. */ part: readers === undefined ? "granted_entities" : "whole_register", ...content, requests: requests.map(({ assigneeMayAnswer: _now, ...item }) => item) }), sha256 = await bytesDigest(new TextEncoder().encode(bytes));
        appendAuditEvent(tx.state, { organizationId, actorId: tx.actor.userId, kind: "control.file.made", subjectType: "control_register", subjectId: projectId, payload: { projectId, asOf: content.asOf, sha256 }, createdAt: tx.now });
        return { bytes, sha256, asOf: content.asOf };
      });
    },
    recordTest(projectId: string, controlId: string, key: string, raw: unknown) {
      const record = TestInput.parse(raw);
      return write(projectId, key, REVIEW, { controlId, test: record }, () => ({ kind: "test", subjectId: Id.parse(controlId), outcome: record.result, record }));
    },
    approveException(projectId: string, controlId: string, key: string, raw: unknown) {
      const record = ExceptionInput.parse(raw);
      return write(projectId, key, REVIEW, { controlId, exception: record }, () => ({ kind: "exception", subjectId: Id.parse(controlId), outcome: null, record }));
    },
    /** The owner contains and remediates. Someone who never owned the control retests and closes. */
    advanceCase(projectId: string, controlId: string, key: string, raw: unknown) {
      const record = CaseStep.parse(raw);
      return write(projectId, key, record.kind === "retest" || record.kind === "close" ? REVIEW : WRITE, { controlId, step: record }, () => ({ kind: "case_step", subjectId: Id.parse(controlId), outcome: record.kind, record }));
    },
    /** Let one reader see the named entities, or with an empty list end that access from now on. */
    grantScope(projectId: string, userId: string, key: string, raw: unknown) {
      const record = GrantInput.parse(raw), person = z.uuid().parse(userId);
      return write(projectId, key, REVIEW, { userId, grant: record }, (tx, current) => {
        if (person === tx.actor.userId) throw new AccessError(403, "control_independence_required");
        if (record.entityIds.length && !mayAct(tx.state, projectId, person, READ)) throw new AccessError(403, "control_reader_not_permitted");
        if (record.entityIds.some(id => ![...current.obligations.values()].some(o => o.entityId === id))) throw new Error("control_entity_unknown");
        return { kind: "grant", subjectId: person, outcome: record.entityIds.length ? "granted" : "revoked", record };
      });
    },
  };
}
