/**
 * Version-bound publisher review and demo publication for a marketplace listing (#106).
 *
 * The publisher chooses one model version. Every publication check is computed from that
 * version's fixture records (review, evaluation, runtime, data permission) and from the claims
 * the publisher keeps. A different reviewer then approves or requests changes. "Published" here
 * means demo-published in this browser tab: nothing is sent to a listing service, and no price,
 * term or checkout exists.
 */

export const DEMO_TODAY = "2026-12-07";

export const LISTING = {
  id: "LST-0031",
  model: "MDL-0012",
  title: "SME default-risk scorer",
} as const;

export type VersionId = "0.4" | "0.5" | "0.6";

export type ModelVersion = Readonly<{
  version: VersionId;
  registered: string;
  review: Readonly<{ id: string; state: "approved" | "approved_with_conditions"; conditions: readonly string[] }> | null;
  evaluation: Readonly<{ id: string; evaluates: VersionId; result: string }> | null;
  runtime: Readonly<{ label: string; supported: boolean }>;
  data: readonly Readonly<{ dataset: string; grant: string; until: string }>[];
}>;

export const VERSIONS: readonly ModelVersion[] = [
  {
    version: "0.4",
    registered: "2026-09-14",
    review: { id: "REV-0051", state: "approved", conditions: [] },
    evaluation: { id: "EVAL-0431", evaluates: "0.4", result: "AUC 0.764 on a fixture split" },
    runtime: { label: "Local connector (simulated)", supported: true },
    data: [{ dataset: "DS-0112", grant: "GR-0031", until: "2026-11-30" }],
  },
  {
    version: "0.5",
    registered: "2026-11-02",
    review: { id: "REV-0058", state: "approved_with_conditions", conditions: ["DS-0115 is excluded from training; the listing must say so."] },
    evaluation: { id: "EVAL-0440", evaluates: "0.5", result: "AUC 0.781 on a fixture split" },
    runtime: { label: "Local connector (simulated)", supported: true },
    data: [{ dataset: "DS-0112", grant: "GR-0044", until: "2027-06-30" }],
  },
  {
    version: "0.6",
    registered: "2026-12-03",
    review: null,
    evaluation: { id: "EVAL-0440", evaluates: "0.5", result: "AUC 0.781 on a fixture split" },
    runtime: { label: "GPU runtime (planned)", supported: false },
    data: [{ dataset: "DS-0112", grant: "GR-0044", until: "2027-06-30" }],
  },
];

export type Claim = Readonly<{
  id: string;
  text: string;
  /** "spec": supported by the model specification; "evaluation": by the selected version's own evaluation; null: no evidence. */
  basis: "spec" | "evaluation" | null;
  finding?: string;
}>;

export const CLAIMS: readonly Claim[] = [
  { id: "C-1", text: "Estimates a 12-month default probability for each SME borrower", basis: "spec" },
  { id: "C-2", text: "Discrimination as measured by the version's own evaluation", basis: "evaluation" },
  { id: "C-3", text: "Outperforms bank scorecards", basis: null, finding: "F-3" },
];

export const versionOf = (id: VersionId) => VERSIONS.find((v) => v.version === id)!;

export function claimText(claim: Claim, version: ModelVersion) {
  const evaluation = version.evaluation;
  return claim.basis === "evaluation" && evaluation?.evaluates === version.version
    ? `${evaluation.result} (${evaluation.id})`
    : claim.text;
}

export type Draft = Readonly<{ version: VersionId; claims: readonly string[]; disclosed: boolean }>;
export const INITIAL_DRAFT: Draft = { version: "0.5", claims: CLAIMS.map((c) => c.id), disclosed: false };

export type CheckKey = "review" | "evaluation" | "runtime" | "permission" | "claims" | "disclosure";
export type Check = Readonly<{ key: CheckKey; label: string; passed: boolean; detail: string; fix?: string }>;

const longDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
};

/** Every check is derived from the selected version and the draft; nothing is a stored verdict. */
export function publicationChecks(draft: Draft, today = DEMO_TODAY): Check[] {
  const v = versionOf(draft.version);
  const ev = v.evaluation;
  const expired = v.data.filter((d) => d.until < today);
  const kept = CLAIMS.filter((c) => draft.claims.includes(c.id));
  const unsupported = kept.filter((c) => c.basis === null || (c.basis === "evaluation" && (!ev || ev.evaluates !== v.version)));
  const conditions = v.review?.conditions ?? [];
  return [
    {
      key: "review",
      label: "Approved review for this version",
      passed: !!v.review,
      detail: v.review
        ? `${v.review.id} approved v${v.version}${conditions.length ? " with conditions" : ""}.`
        : `No review covers v${v.version}. Approvals of earlier versions do not carry over.`,
      fix: v.review ? undefined : `Request a review of v${v.version}, or choose an approved version.`,
    },
    {
      key: "evaluation",
      label: "Evaluation of this exact version",
      passed: !!ev && ev.evaluates === v.version,
      detail: !ev
        ? `No evaluation is attached to v${v.version}.`
        : ev.evaluates === v.version
          ? `${ev.id} evaluates v${v.version}: ${ev.result}.`
          : `Stale evidence: ${ev.id} evaluates v${ev.evaluates}, not v${v.version}.`,
      fix: ev && ev.evaluates === v.version ? undefined : `Evaluate v${v.version}, or choose the version ${ev?.id ?? "the evidence"} evaluates.`,
    },
    {
      key: "runtime",
      label: "Runtime in this publication simulation",
      passed: v.runtime.supported,
      detail: v.runtime.supported ? `${v.runtime.label}: eligible for this demo listing only. Training and deployment are not connected.` : `Unsupported runtime: ${v.runtime.label}. No buyer could run it.`,
      fix: v.runtime.supported ? undefined : "Choose a version that runs on the local connector.",
    },
    {
      key: "permission",
      label: "Data permission in force",
      passed: expired.length === 0,
      detail: expired.length
        ? `Expired permission: ${expired.map((d) => `${d.grant} for ${d.dataset} ended ${longDate(d.until)}`).join("; ")}.`
        : v.data.map((d) => `${d.grant} for ${d.dataset} runs to ${longDate(d.until)}`).join("; ") + ".",
      fix: expired.length ? "Ask the data owner to renew the grant, or choose a version trained under a current grant." : undefined,
    },
    {
      key: "claims",
      label: "Every listed claim has evidence",
      passed: kept.length > 0 && unsupported.length === 0,
      detail: kept.length === 0
        ? "The listing has no claims. Keep at least one supported claim."
        : unsupported.length
          ? `Unsupported: ${unsupported.map((c) => `“${claimText(c, v)}”${c.finding ? ` (${c.finding})` : c.basis === "evaluation" ? " (no evaluation of this version)" : ""}`).join("; ")}.`
          : `${kept.length} claim${kept.length === 1 ? "" : "s"}, each backed by the specification or ${ev?.id ?? "the evaluation"}.`,
      fix: unsupported.length ? "Remove the unsupported claim from the listing." : kept.length === 0 ? "Keep a supported claim." : undefined,
    },
    {
      key: "disclosure",
      label: "Review conditions disclosed",
      passed: conditions.length === 0 || draft.disclosed,
      detail: conditions.length === 0 ? "The review set no conditions." : draft.disclosed ? `Disclosed: ${conditions.join(" ")}` : `Not yet disclosed: ${conditions.join(" ")}`,
      fix: conditions.length && !draft.disclosed ? "Add the condition to the listing." : undefined,
    },
  ];
}

export const failing = (draft: Draft, today = DEMO_TODAY) => publicationChecks(draft, today).filter((c) => !c.passed);

// ---------------------------------------------------------------- simulated review and publication

export type Role = "publisher" | "reviewer" | "analyst";
export type Person = Readonly<{ id: string; name: string; role: Role; detail: string }>;
export const PEOPLE: readonly Person[] = [
  { id: "priya", name: "Priya Nair (demo)", role: "publisher", detail: "Publisher · owns MDL-0012" },
  { id: "tomas", name: "Tomás Weber (demo)", role: "reviewer", detail: "Marketplace reviewer" },
  { id: "lena", name: "Lena Park (demo)", role: "analyst", detail: "Analyst · can browse, cannot publish or review" },
];

export type Status = "draft" | "in_review" | "changes_requested" | "published" | "withdrawn";
export const STATUS_LABEL: Record<Status, string> = {
  draft: "Draft · not submitted",
  in_review: "Submitted · waiting for review",
  changes_requested: "Changes requested",
  published: "Demo-published in this tab",
  withdrawn: "Withdrawn",
};

export type Snapshot = Readonly<{ version: VersionId; evaluation: string | null; claims: readonly string[]; disclosure: readonly string[] }>;
export type Action =
  | { type: "edit"; draft: Draft }
  | { type: "submit" }
  | { type: "approve" }
  | { type: "request_changes"; reason: string }
  | { type: "withdraw" }
  | { type: "redraft" };

export const ACTION_LABEL: Record<Action["type"], string> = {
  edit: "Edit the draft",
  submit: "Submit for review",
  approve: "Approve and publish (demo)",
  request_changes: "Request changes",
  withdraw: "Withdraw the listing",
  redraft: "Start a new draft",
};

const RULES: Record<Action["type"], { role: Role; from: readonly Status[] }> = {
  edit: { role: "publisher", from: ["draft", "changes_requested"] },
  submit: { role: "publisher", from: ["draft", "changes_requested"] },
  approve: { role: "reviewer", from: ["in_review"] },
  request_changes: { role: "reviewer", from: ["in_review"] },
  withdraw: { role: "publisher", from: ["published"] },
  redraft: { role: "publisher", from: ["withdrawn"] },
};

export type LogEntry = Readonly<{ seq: number; actor: string; action: Action["type"]; done: boolean; message: string; status: Status }>;
export type Publication = Readonly<{
  draft: Draft;
  status: Status;
  submitted?: Snapshot;
  published?: Snapshot;
  /** Withdrawal remains effective while another draft/version is being prepared. */
  withdrawnVersions: readonly VersionId[];
  reviewNote?: string;
  log: readonly LogEntry[];
}>;

export const startPublication = (): Publication => ({ draft: INITIAL_DRAFT, status: "draft", withdrawnVersions: [], log: [] });

/** Only new uses of the exact withdrawn listing version are blocked; retained records stay readable. */
export function newListingUseRestriction(p: Publication, modelId: string, version: string): string | null {
  return modelId === LISTING.model && p.withdrawnVersions.some((withdrawn) => withdrawn === version)
    ? `${modelId} v${version} is withdrawn in this demo. No new licence-use draft or trial can start. Existing records and evidence remain readable; the publisher must complete review and demo-publication again to reopen new uses.`
    : null;
}

export function snapshotOf(draft: Draft): Snapshot {
  const v = versionOf(draft.version);
  return {
    version: draft.version,
    evaluation: v.evaluation?.evaluates === v.version ? `${v.evaluation.id} · ${v.evaluation.result}` : null,
    claims: CLAIMS.filter((c) => draft.claims.includes(c.id)).map((c) => claimText(c, v)),
    disclosure: draft.disclosed ? v.review?.conditions ?? [] : [],
  };
}

/** Actions that apply in the current status, whoever acts. The role is checked when one is taken. */
export function availableActions(p: Publication): Action["type"][] {
  return (Object.keys(RULES) as Action["type"][]).filter((t) => t !== "edit" && RULES[t].from.includes(p.status));
}

/** Applies one simulated action. A refusal records why and changes nothing else. */
export function act(p: Publication, actorId: string, action: Action, today = DEMO_TODAY): Publication {
  const actor = PEOPLE.find((x) => x.id === actorId);
  const name = actor?.name ?? actorId;
  const rule = RULES[action.type];
  const seq = p.log.length + 1;
  const refuse = (message: string): Publication => ({ ...p, log: [...p.log, { seq, actor: name, action: action.type, done: false, message, status: p.status }] });
  const done = (next: Partial<Publication> & { status: Status }, message: string): Publication => ({
    ...p,
    ...next,
    log: [...p.log, { seq, actor: name, action: action.type, done: true, message, status: next.status }],
  });

  if (!actor || actor.role !== rule.role) return refuse(`${name} cannot ${ACTION_LABEL[action.type].toLowerCase()}: only the ${rule.role} can.`);
  if (!rule.from.includes(p.status)) return refuse(`Not possible while the listing is “${STATUS_LABEL[p.status]}”.`);

  switch (action.type) {
    case "edit":
      return { ...p, draft: action.draft };
    case "submit": {
      const blocked = failing(p.draft, today);
      if (blocked.length)
        return refuse(`Not submitted: ${blocked.length} check${blocked.length === 1 ? "" : "s"} must pass first (${blocked.map((c) => c.label.toLowerCase()).join("; ")}).`);
      return done({ status: "in_review", submitted: snapshotOf(p.draft), reviewNote: undefined }, `v${p.draft.version} submitted to the marketplace reviewer.`);
    }
    case "approve": {
      const submitted = p.submitted;
      if (!submitted || submitted.version !== p.draft.version) return refuse("Not published: the submitted version is unavailable.");
      const blocked = failing(p.draft, today);
      if (blocked.length) return refuse(`Not published: ${blocked.map((check) => check.detail).join(" ")}`);
      return done({ status: "published", published: submitted,
        withdrawnVersions: p.withdrawnVersions.filter((version) => version !== submitted.version) },
        `Approved. v${submitted.version} is demo-published in this tab; no listing service was called.`);
    }
    case "request_changes": {
      const reason = action.reason.trim();
      if (!reason) return refuse("Say what must change before requesting changes.");
      return done({ status: "changes_requested", reviewNote: reason }, `Changes requested: ${reason}`);
    }
    case "withdraw":
      return done(
        { status: "withdrawn", withdrawnVersions: [...new Set([...p.withdrawnVersions, p.published!.version])] },
        `Withdrawn. No new licence-use drafts can start from v${p.published!.version}; existing demo licences keep read access to its evidence.`,
      );
    case "redraft":
      return done({ status: "draft", draft: { ...p.draft }, submitted: undefined, reviewNote: undefined }, "New draft started from the withdrawn listing. It must pass every check again.");
  }
}
