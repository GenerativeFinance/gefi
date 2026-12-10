/**
 * Test-only reference for the project-enrolment options proposed on #63 (D1–D6).
 *
 * Nothing imports this module. It adds no migration, route, schema or signed encoding, and it does not enable
 * enrolment. It exists so the component owner can see, in executable form, what each option does to project scope,
 * frozen roster history, later revocation, retries and restore before recording a decision.
 *
 * Deliberate simplifications:
 * - Keys are synthetic 64-hex fingerprints. No key material, signature or secret exists here. Presenting the frozen
 *   fingerprint stands in for the existing Ed25519 check in `apps/api/src/contributions.ts`, which this does not replace.
 * - Concurrency is modelled as compare-and-set on the decision chain head, like a unique `supersedes` constraint.
 */
import { createHash } from "node:crypto";

export type Options = {
  /** D1: where the project is signed. `policy_v2` puts projectId in the round policy the participant already signs
   * through policyHash; `contribution_v2` adds projectId to the signed contribution instead. */
  binding: "policy_v2" | "contribution_v2";
  /** D2: authenticated rounds on organization-level models (`models.project_id IS NULL`). */
  legacyModels: "refuse" | "labelled_organization_path";
  /** D3: the project permission that may enrol and revoke. */
  enrollPermission: string;
  /** D5: whether a re-enrolment re-admits a participant to rounds frozen under an earlier, revoked decision. */
  reenrollment: "new_rounds_only" | "readmit_frozen";
  /** Negative controls for the matrix's mutation row (E14). Never set outside tests. */
  mutations?: ReadonlySet<"skip_project_check" | "skip_fingerprint_check" | "skip_revocation_check" | "redefine_open_round">;
};
export const RECOMMENDED: Options = { binding: "policy_v2", legacyModels: "refuse", enrollPermission: "participants:enroll", reenrollment: "new_rounds_only" };

export class Refusal extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
const refuse = (status: number, code: string): never => { throw new Refusal(status, code); };

type Actor = { userId: string; organizationId: string; grants: Record<string, string[]> };
type Decision = { id: string; organizationId: string; projectId: string; participantId: string; keyFingerprint: string;
  decision: "pending" | "enrolled" | "revoked"; supersedes: string | null; decidedBy: string; reason: string; decidedAt: string; idempotencyKey: string };
type RosterMember = { participantId: string; keyFingerprint: string; enrollmentDecisionId: string | null };
type Policy = { schemaVersion: string; organizationId: string; projectId: string | null; enrollmentScope: "project" | "organization_legacy_unscoped";
  modelId: string; roundId: string; roster: RosterMember[]; quorum: number; denominator: number };
type Round = { id: string; modelId: string; organizationId: string; projectId: string | null; policy: Policy; policyHash: string };
type Contribution = { roundId: string; participantId: string; keyFingerprint: string; policyHash: string; projectId?: string; contentDigest: string };
type Receipt = Contribution & { receiptId: string };
type State = {
  projects: [string, string][]; participants: { id: string; organizationId: string; keyFingerprint: string }[];
  models: { id: string; organizationId: string; projectId: string | null }[];
  decisions: Decision[]; rounds: Round[]; receipts: Receipt[];
};

const HEX = /^[0-9a-f]{64}$/;
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(value);
}
const sha = (domain: string, value: unknown) => createHash("sha256").update(`${domain}\0${canonical(value)}`).digest("hex");
const freeze = <T,>(value: T): T => { const copy = structuredClone(value);
  const deep = (v: unknown): void => { if (v && typeof v === "object") { Object.values(v).forEach(deep); Object.freeze(v); } }; deep(copy); return copy; };
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

export class EnrollmentReference {
  private state: State = { projects: [], participants: [], models: [], decisions: [], rounds: [], receipts: [] };
  private sequence = 0;
  constructor(readonly options: Options = RECOMMENDED) {}

  /** Fixture setup only: organization data that already exists on main (projects, participants, models). */
  seed(input: Pick<State, "projects" | "participants" | "models">) {
    for (const p of input.participants) if (!HEX.test(p.keyFingerprint)) refuse(400, "invalid_fingerprint");
    this.state.projects.push(...input.projects); this.state.participants.push(...input.participants); this.state.models.push(...input.models);
  }

  private can(actor: Actor, projectId: string, permission: string) {
    return actor.grants[projectId]?.includes(permission) === true;
  }
  private chain(organizationId: string, projectId: string, participantId: string) {
    return this.state.decisions.filter((d) => d.organizationId === organizationId && d.projectId === projectId && d.participantId === participantId);
  }
  private head(organizationId: string, projectId: string, participantId: string) {
    const chain = this.chain(organizationId, projectId, participantId);
    return chain.find((d) => !chain.some((n) => n.supersedes === d.id)) ?? null;
  }

  /** Enrol or revoke: an appended decision. An identical retry under the same idempotency key returns the original. */
  async decide(actor: Actor, input: { projectId: string; participantId: string; decision: "pending" | "enrolled" | "revoked"; keyFingerprint?: string;
    reason: string; decidedAt: string; idempotencyKey: string }) {
    const organizationId = actor.organizationId;
    if (!this.state.projects.some(([o, p]) => o === organizationId && p === input.projectId) || !this.can(actor, input.projectId, this.options.enrollPermission))
      refuse(404, "not_found");
    const participant = this.state.participants.find((p) => p.id === input.participantId);
    if (!participant || participant.organizationId !== organizationId) refuse(404, "participant_not_in_organization");
    const keyFingerprint = input.keyFingerprint ?? participant!.keyFingerprint;
    if (!HEX.test(keyFingerprint)) refuse(400, "invalid_fingerprint");
    const content = { organizationId, projectId: input.projectId, participantId: input.participantId, keyFingerprint, decision: input.decision,
      reason: input.reason, decidedAt: input.decidedAt, decidedBy: actor.userId };
    const prior = this.state.decisions.find((d) => d.organizationId === organizationId && d.idempotencyKey === input.idempotencyKey);
    if (prior) {
      const { id: _i, supersedes: _s, idempotencyKey: _k, ...priorContent } = prior;
      if (canonical(priorContent) === canonical(content)) return freeze(prior);
      refuse(409, "idempotency_conflict");
    }
    const head = this.head(organizationId, input.projectId, input.participantId);
    if (input.decision === "revoked" && head?.decision !== "enrolled") refuse(409, "not_enrolled");
    if (input.decision === "pending" && head?.decision === "enrolled") refuse(409, "already_enrolled");
    if (input.decision === "enrolled" && head?.decision === "enrolled" && head.keyFingerprint === keyFingerprint) refuse(409, "already_enrolled");
    await tick(); // Another decision may commit here; the chain head is compared and set like a unique `supersedes`.
    const now = this.head(organizationId, input.projectId, input.participantId);
    if (now?.id !== head?.id) refuse(409, "concurrent_decision");
    const record: Decision = { ...content, id: `decision-${++this.sequence}`, supersedes: head?.id ?? null, idempotencyKey: input.idempotencyKey };
    this.state.decisions.push(freeze(record));
    return freeze(record);
  }

  /** Distinguishes never enrolled from pending, enrolled and enrolled-then-revoked, from the decision chain alone. */
  status(actor: Actor, projectId: string, participantId: string): "never_enrolled" | "pending" | "enrolled" | "revoked" {
    if (!this.can(actor, projectId, "participants:read") && !this.can(actor, projectId, this.options.enrollPermission)) refuse(404, "not_found");
    return this.head(actor.organizationId, projectId, participantId)?.decision ?? "never_enrolled";
  }

  history(actor: Actor, projectId: string, participantId: string) {
    if (!this.can(actor, projectId, "participants:read") && !this.can(actor, projectId, this.options.enrollPermission)) refuse(404, "not_found");
    const ordered: Decision[] = []; let next = this.chain(actor.organizationId, projectId, participantId).find((d) => d.supersedes === null);
    while (next) { ordered.push(next); const id = next.id; next = this.state.decisions.find((d) => d.supersedes === id); }
    return freeze(ordered);
  }

  createRound(actor: Actor, input: { roundId: string; modelId: string; participantIds: string[]; quorum?: number }) {
    const model = this.state.models.find((m) => m.id === input.modelId && m.organizationId === actor.organizationId);
    if (!model) refuse(404, "not_found");
    if (model!.projectId === null && this.options.legacyModels === "refuse") refuse(409, "project_required");
    if (model!.projectId !== null && !this.can(actor, model!.projectId, "models:write")) refuse(404, "not_found");
    const ids = [...input.participantIds].sort();
    if (ids.length < 3 || new Set(ids).size !== ids.length) refuse(403, "invalid_approved_roster");
    const roster = ids.map((participantId): RosterMember => {
      const participant = this.state.participants.find((p) => p.id === participantId && p.organizationId === actor.organizationId);
      if (!participant) return refuse(403, "invalid_approved_roster");
      if (model!.projectId === null) return { participantId, keyFingerprint: participant.keyFingerprint, enrollmentDecisionId: null };
      const head = this.options.mutations?.has("skip_project_check")
        ? this.state.decisions.filter((d) => d.participantId === participantId && d.decision === "enrolled").at(-1) ?? null
        : this.head(actor.organizationId, model!.projectId, participantId);
      if (head?.decision !== "enrolled") return refuse(403, "invalid_approved_roster");
      if (head.keyFingerprint !== participant.keyFingerprint && !this.options.mutations?.has("skip_fingerprint_check")) return refuse(403, "invalid_enrollment_key");
      return { participantId, keyFingerprint: head.keyFingerprint, enrollmentDecisionId: head.id };
    });
    if (new Set(roster.map((m) => m.keyFingerprint)).size !== roster.length) refuse(403, "invalid_enrollment_key");
    // Quorum is the minimum participating subset; the denominator stays the whole approved roster.
    const quorum = input.quorum ?? roster.length;
    if (!Number.isInteger(quorum) || quorum < 1 || quorum > roster.length) refuse(400, "invalid_quorum");
    const policy: Policy = {
      schemaVersion: this.options.binding === "policy_v2" ? "gefi.round-policy.v2" : "gefi.round-policy.v1",
      organizationId: actor.organizationId,
      projectId: this.options.binding === "policy_v2" ? model!.projectId : null,
      enrollmentScope: model!.projectId === null ? "organization_legacy_unscoped" : "project",
      modelId: model!.id, roundId: input.roundId, roster, quorum, denominator: roster.length,
    };
    const round: Round = { id: input.roundId, modelId: model!.id, organizationId: actor.organizationId, projectId: model!.projectId, policy,
      policyHash: sha("gefi/round-policy", policy) };
    // Once opened, a round's policy (roster, quorum, denominator) is fixed: an identical request replays it; any other
    // policy under the same round id is a conflict, never a second definition.
    const opened = this.state.rounds.find((r) => r.id === input.roundId);
    if (opened && !this.options.mutations?.has("redefine_open_round")) {
      if (opened.policyHash === round.policyHash) return freeze(opened);
      refuse(409, "round_exists");
    }
    if (opened) { this.state.rounds.splice(this.state.rounds.indexOf(opened), 1); }
    this.state.rounds.push(freeze(round));
    return freeze(round);
  }

  /** Admission. A presented fingerprint stands in for the existing signature verification. */
  submit(input: Contribution) {
    const round = this.state.rounds.find((r) => r.id === input.roundId);
    const member = round?.policy.roster.find((m) => m.participantId === input.participantId);
    if (!round || !member) return refuse(403, "invalid_contribution");
    if (input.policyHash !== round.policyHash) refuse(403, "invalid_contribution");
    if (this.options.binding === "contribution_v2" && round.projectId !== null && input.projectId !== round.projectId) refuse(403, "invalid_contribution");
    if (this.options.binding === "policy_v2" && "projectId" in input) refuse(403, "invalid_contribution"); // v1 contribution fields only
    if (input.keyFingerprint !== member.keyFingerprint && !this.options.mutations?.has("skip_fingerprint_check")) refuse(403, "invalid_contribution");
    if (round.projectId !== null && member.enrollmentDecisionId !== null) {
      const head = this.head(round.organizationId, round.projectId, input.participantId);
      const chain = this.chain(round.organizationId, round.projectId, input.participantId);
      const frozenAt = chain.findIndex((d) => d.id === member.enrollmentDecisionId);
      const revokedSince = chain.slice(frozenAt + 1).some((d) => d.decision === "revoked");
      const skip = this.options.mutations?.has("skip_revocation_check");
      if (!skip && head?.decision !== "enrolled") refuse(403, "enrollment_revoked");
      if (!skip && this.options.reenrollment === "new_rounds_only" && revokedSince) refuse(403, "enrollment_revoked");
    }
    const existing = this.state.receipts.find((r) => r.roundId === input.roundId && r.participantId === input.participantId);
    if (existing) {
      const { receiptId: _r, ...content } = existing;
      if (canonical(content) === canonical(input)) return { status: 200, receipt: freeze(existing) };
      refuse(409, "contribution_conflict");
    }
    const receipt = freeze({ ...input, receiptId: sha("gefi/receipt", input) });
    this.state.receipts.push(receipt);
    return { status: 201, receipt };
  }

  aggregate(roundId: string) {
    const round = this.state.rounds.find((r) => r.id === roundId); if (!round) return refuse(404, "not_found");
    const participating = this.state.receipts.filter((r) => r.roundId === roundId).map((r) => r.participantId).sort();
    const accepted = participating.length;
    if (accepted < round.policy.quorum) refuse(409, "quorum_not_met");
    return { accepted, quorum: round.policy.quorum, denominator: round.policy.denominator, participating,
      roster: round.policy.roster.map((m) => m.participantId) };
  }

  round(roundId: string) { const r = this.state.rounds.find((x) => x.id === roundId); return r ? freeze(r) : refuse(404, "not_found"); }
  receipts(roundId: string) { return freeze(this.state.receipts.filter((r) => r.roundId === roundId)); }

  /** Backup is the whole state as JSON; restore refuses a snapshot whose roster or chain references do not resolve. */
  backup() { return JSON.stringify({ sequence: this.sequence, state: this.state }); }
  static restore(snapshot: string, options: Options = RECOMMENDED) {
    const parsed = JSON.parse(snapshot) as { sequence: number; state: State };
    const ids = new Set(parsed.state.decisions.map((d) => d.id));
    const heads = new Set<string>();
    for (const d of parsed.state.decisions) {
      if (d.supersedes !== null && !ids.has(d.supersedes)) refuse(500, "restore_integrity");
      const key = `${d.organizationId}/${d.projectId}/${d.participantId}`;
      if (d.supersedes === null) { if (heads.has(key)) refuse(500, "restore_integrity"); heads.add(key); }
    }
    for (const r of parsed.state.rounds) {
      for (const m of r.policy.roster) if (m.enrollmentDecisionId !== null && !ids.has(m.enrollmentDecisionId)) refuse(500, "restore_integrity");
      if (sha("gefi/round-policy", r.policy) !== r.policyHash) refuse(500, "restore_integrity");
    }
    const restored = new EnrollmentReference(options);
    restored.sequence = parsed.sequence;
    restored.state = { ...parsed.state, decisions: parsed.state.decisions.map(freeze), rounds: parsed.state.rounds.map(freeze), receipts: parsed.state.receipts.map(freeze) };
    return restored;
  }
}
