// G03 provider fixtures (#100): one fictional data provider in the Northwind Analytics (demo) workspace.
//
// Every record here is a labelled demo fixture. No enrolment read, grant contract or usage ledger is
// connected to the web app, so pages that show these records say so. Counts and lists shown on a page
// are derived from these records by the functions below; none is typed in separately.
import { ASM_0007_V4, HORIZON_MONTHS, PROJECT, RUNS, periodLabel, runCashFlow, runwayMonths, usd } from "./fixtures.ts";
import billingExample from "./dataset-rights-provider-example.json" with { type: "json" };

export const PROVIDER = {
  id: "PRV-0007",
  name: "Northwind Finance Operations (demo)",
  contact: "Priya Nair",
  contactRole: "data owner",
} as const;

export const ENROLMENT = {
  id: "ENR-0007",
  verifiedOn: "2026-12-01",
  /** Used only by the "Enrolment ended" fixture state. */
  endedOn: "2026-12-09",
  request: { id: "ENR-REQ-0019", recordedOn: "2026-12-09" },
} as const;

export type RecordedPolicy = { id: string; version: number; permits: string };
export type RegisteredDataset = {
  id: string;
  name: string;
  snapshotId: string;
  version: number;
  /** "As of" date of the version (UTC). */
  asOf: string;
  policy: RecordedPolicy | null;
  /** Date the version was read back with all identities matching; null when not read back. */
  readBackOn: string | null;
};

export const REGISTERED_DATASETS: readonly RegisteredDataset[] = [
  {
    id: "DS-0131",
    name: "Billing export",
    snapshotId: "SNP-0031",
    version: 1,
    asOf: "2026-12-01",
    policy: { id: "POL-0131", version: 1, permits: "Internal analysis" },
    readBackOn: "2026-12-02",
  },
  { id: "DS-0129", name: "Bank statement", snapshotId: "SNP-0029", version: 1, asOf: "2026-11-28", policy: null, readBackOn: null },
];

export type Grant = {
  id: string;
  snapshotId: string;
  method: "direct-read" | "aggregate";
  recipients: readonly string[];
  start: string;
  expiry: string;
  revokedAt: string | null;
  /** Recorded usage events for the period 2 Dec to 10 Dec 2026. */
  events: number;
  /** Recorded purpose and readable fields, where the fixture records them (G03-S10 compares a draft against them). */
  purpose?: string;
  fields?: readonly string[];
};

/** The four-field choice a direct-read grant may offer instead of every readable field (G03-S10). */
export const GRANT_FIELD_SUBSET: readonly string[] = ["amount", "service_month", "currency", "status"];

export const GRANTS: readonly Grant[] = [
  {
    id: "GRT-0044", snapshotId: "SNP-0031", method: "direct-read", recipients: [PROJECT.owner, "Tomás Vidal"],
    start: "2026-12-02T09:20:00Z", expiry: "2027-03-31T23:59:59Z", revokedAt: null, events: 14,
    purpose: "evaluation", fields: GRANT_FIELD_SUBSET,
  },
  {
    id: "GRT-0045", snapshotId: "SNP-0031", method: "aggregate", recipients: [`other ${PROJECT.id} members`],
    start: "2026-12-02T09:20:00Z", expiry: "2027-03-31T23:59:59Z", revokedAt: null, events: 6,
  },
  {
    id: "GRT-0046", snapshotId: "SNP-0031", method: "aggregate", recipients: ["Mei Tanaka (reviewer)"],
    start: "2026-12-02T09:20:00Z", expiry: "2027-01-31T23:59:59Z", revokedAt: null, events: 0,
  },
];

/** The instant the provider fixture was read; grant activity is judged at this time, not the browser clock. */
export const PROVIDER_READ_AT = "2026-12-10T14:00:00Z";

export const LATEST_USAGE = { at: "2026-12-10T13:40:00Z", grantId: "GRT-0044", datasetId: "DS-0131", kind: "direct read" } as const;
export const LATEST_REFUSAL = { at: "2026-12-08T16:30:00Z", requestId: "REQ-0052", reason: "training not permitted" } as const;

export function activeGrants(grants: readonly Grant[], snapshotId: string, now: string = PROVIDER_READ_AT): Grant[] {
  const t = Date.parse(now);
  return grants.filter((g) => g.snapshotId === snapshotId && Date.parse(g.start) <= t && t < Date.parse(g.expiry) && !g.revokedAt);
}

/** "Sharing now": active grants on a version, and how many of them have no recorded event. */
export function sharingNow(grants: readonly Grant[], snapshotId: string, now: string = PROVIDER_READ_AT) {
  const active = activeGrants(grants, snapshotId, now);
  return { active: active.length, unused: active.filter((g) => g.events === 0).length };
}

/** Distinct recipients named on the active grants of the given versions, in grant order. */
export function recipientsNow(grants: readonly Grant[], snapshotIds: readonly string[], now: string = PROVIDER_READ_AT): string[] {
  const names = snapshotIds.flatMap((id) => activeGrants(grants, id, now).flatMap((g) => g.recipients));
  return [...new Set(names)];
}

/**
 * Completed results whose recorded binding names this snapshot. The runway runs RUN-2291 and RUN-2292 in
 * fixtures.ts are the results bound to the Billing export version; no other snapshot has a recorded result.
 */
const RESULT_BINDINGS: Readonly<Record<string, readonly (keyof typeof RUNS)[]>> = { "SNP-0031": ["RUN-2291", "RUN-2292"] };
export function usedBy(snapshotId: string): string[] {
  return (RESULT_BINDINGS[snapshotId] ?? []).filter((id) => id in RUNS);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-01" → "1 Dec 2026" (UTC). */
export function dayLabel(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** "2026-12-10T13:40:00Z" → "10 Dec 2026 13:40 UTC". */
export function minuteLabel(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dayLabel(iso)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

// ---------- G03-S07 / S08 / S09: sharing methods for a dataset version (#100, #85, #101) ----------
//
// No grant service, aggregate service, query service, proof integration or capability read is connected to the
// web app. Eligibility below is worked out from the recorded terms of the bundled Billing export example
// (POL-0131 v1); availability comes from CAPABILITY, the services this build has, which is none. Choosing a
// method only opens the next draft step; nothing here grants, releases or records anything.

const BILLING = REGISTERED_DATASETS[0];
const BANK = REGISTERED_DATASETS[1];

/** The recorded terms of SNP-0031, read from the bundled example the rights preview also verifies. */
export const BILLING_POLICY = {
  id: billingExample.snapshotPolicy.id,
  version: billingExample.snapshotPolicy.version,
  purpose: "internal analysis",
  permittedUses: billingExample.snapshotPolicy.permittedUses as readonly string[],
  permittedOutputs: billingExample.snapshotPolicy.permittedOutputs as readonly string[],
  /** Exclusive end of the terms; shown as the last date access may run to. */
  expiresAt: billingExample.snapshotPolicy.expiresAt,
} as const;
export type SharingPolicy = { permittedUses: readonly string[]; permittedOutputs: readonly string[] };

/** The typed fields of DS-0131, in schema order. */
export const BILLING_FIELDS: readonly string[] = billingExample.dataset.fields.map((f) => f.name);
/** Fields the provider marked sensitive in this browser (G03-S05). A local marking, not a recorded classification. */
export const BILLING_LOCAL_MARKING: Readonly<Record<string, string>> = { customer_id: "Personal identifier", billing_email: "Contact detail" };

export function withheldFields(fields: readonly string[] = BILLING_FIELDS, marking: Readonly<Record<string, string>> = BILLING_LOCAL_MARKING): string[] {
  return fields.filter((f) => f in marking);
}
/** Fields a direct-read recipient could read: every typed field except those withheld by the local marking. */
export function directReadFieldCount(fields: readonly string[] = BILLING_FIELDS, marking: Readonly<Record<string, string>> = BILLING_LOCAL_MARKING): number {
  return fields.length - withheldFields(fields, marking).length;
}
/** What both parties of a direct-read grant see: the readable fields and the ones withheld by the local marking. */
export function directReadPartyFields(fields: readonly string[] = BILLING_FIELDS, marking: Readonly<Record<string, string>> = BILLING_LOCAL_MARKING) {
  const withheld = withheldFields(fields, marking);
  return { readable: fields.filter((f) => !withheld.includes(f)), withheld, total: fields.length };
}

export const SHARING_CONTEXT = {
  datasetId: BILLING.id,
  datasetName: BILLING.name,
  snapshotId: BILLING.snapshotId,
  version: BILLING.version,
  datasetRef: `${BILLING.id}@${BILLING.version}`,
  policyLabel: `${BILLING_POLICY.id} v${BILLING_POLICY.version}`,
  providerId: PROVIDER.id,
  projectId: PROJECT.id,
  connectionId: "CN-12",
  termsEnd: dayLabel(BILLING_POLICY.expiresAt),
  /** The date capability and eligibility were recorded for this fixture. */
  readOn: dayLabel(PROVIDER_READ_AT),
} as const;

export const NO_TERMS_DATASET = { id: BANK.id, name: BANK.name, snapshotId: BANK.snapshotId, datasetRef: `${BANK.id}@${BANK.version}` } as const;

/** Services this build has. None exists, so no method can be completed on the live service. */
export type Capability = { grantService: boolean; aggregateService: boolean; queryService: boolean; proofIntegration: boolean };
export const CAPABILITY: Capability = { grantService: false, aggregateService: false, queryService: false, proofIntegration: false };

export const SHARING_METHOD_KEYS = ["direct-read", "aggregate", "export", "query-only", "proof"] as const;
export type SharingMethodKey = (typeof SHARING_METHOD_KEYS)[number];
export const FACT_LABELS = ["Recipients", "Purpose", "Fields / derived outputs", "Location", "Retention / expiry", "Revocation", "Receipt", "Actual availability"] as const;
export type Fact = readonly [label: string, value: string];

export type SharingMethod = {
  key: SharingMethodKey;
  title: string;
  /** The eight facts every card states, in FACT_LABELS order. */
  facts: readonly Fact[];
  /** What the recorded terms must answer "Permitted" for. */
  requires: { uses: readonly string[]; outputs: readonly string[]; label: string };
  /** Whether GeFi offers the method at all: a designed path, no service planned, or an optional method. */
  path: "designed" | "none" | "optional";
  services: readonly (keyof Capability)[];
  serviceNeeds: string;
  unblock: string;
  whoDecides: string;
  establishes: string;
  doesNotEstablish: string;
  /** Why the card is unavailable when its own status (not the version) is the reason. */
  reason?: string;
  /** Rights unknown: what it needs once terms exist. */
  thenNeeds: string;
  noTermsReason: string;
  /** Present only on methods that continue to a next step. */
  choose?: { label: string; href: string; id: string };
};

const withheld = withheldFields();
const withheldText = withheld.join(" and ");
const chooseHref = (path: string, method: SharingMethodKey) =>
  `/data/sharing/${path}?dataset=${encodeURIComponent(SHARING_CONTEXT.datasetRef)}${path === "grant" ? `&method=${method}` : ""}&from=choose-${method}`;

export const SHARING_METHODS: readonly SharingMethod[] = [
  {
    key: "direct-read",
    title: "Direct read inside the workspace",
    facts: [
      ["Recipients", `Named members of ${PROJECT.id} only`],
      ["Purpose", "Cash-flow runway planning with MDL-0007 v1.3"],
      ["Fields / derived outputs", `${directReadFieldCount()} fields; ${withheldText} withheld`],
      ["Location", `Read in place through connection ${SHARING_CONTEXT.connectionId}; nothing is copied or downloadable`],
      ["Retention / expiry", `No copy kept; access ends on the grant expiry, at the latest ${SHARING_CONTEXT.termsEnd}`],
      ["Revocation", "By the provider at any time; applies to the next read"],
      ["Receipt", "A grant acknowledgement with a reference, then one usage record per read"],
      ["Actual availability", "Not on the live service yet: GeFi cannot record grants"],
    ],
    requires: { uses: ["evaluation"], outputs: [], label: "Evaluation with read access for named project members" },
    path: "designed",
    services: ["grantService"],
    serviceNeeds: "Grant contract; connection read",
    unblock: "Grant write and read routes",
    whoDecides: "Data module owner",
    establishes: "Named people could read named fields until a date, and each read is recorded",
    doesNotEstablish: "That readers kept nothing in their heads or notes; that the data is correct",
    thenNeeds: "terms that permit evaluation, then the grant contract",
    noTermsReason: "Direct read would also need the grant contract.",
    choose: { label: "Choose direct read", href: chooseHref("grant", "direct-read"), id: "choose-direct-read" },
  },
  {
    key: "aggregate",
    title: "Aggregate / derived outputs only",
    facts: [
      ["Recipients", `Members of ${PROJECT.id}, and reviewers of its reports`],
      ["Purpose", "Monthly billed revenue for runway planning and review"],
      ["Fields / derived outputs", "Monthly total of amount and invoice count; no rows, no customers"],
      ["Location", "Computed beside the data; only the totals reach the workspace"],
      ["Retention / expiry", "Totals kept with the results that used them; new requests end at grant expiry"],
      ["Revocation", "Stops new totals; existing results follow the action the terms require"],
      ["Receipt", "A grant acknowledgement, then one usage record per request"],
      ["Actual availability", "Not on the live service yet: needs grant recording and an aggregate service"],
    ],
    requires: { uses: ["evaluation", "derived_artifact"], outputs: ["aggregate_metrics"], label: "Evaluation or derived artifacts with aggregate metrics" },
    path: "designed",
    services: ["grantService", "aggregateService"],
    serviceNeeds: "Grant contract; aggregate service",
    unblock: "Grant routes and an aggregate service with a minimum group rule",
    whoDecides: "Data module owner",
    establishes: "Only stated totals left the provider",
    doesNotEstablish: "That a total cannot hint at a single customer when groups are small (hence the minimum group rule)",
    thenNeeds: "terms that permit evaluation or derived artifacts, then an aggregate service",
    noTermsReason: "Aggregate outputs would also need an aggregate service.",
    choose: { label: "Preview the aggregate output", href: chooseHref("aggregate-preview", "aggregate"), id: "choose-aggregate" },
  },
  {
    key: "export",
    title: "Time-limited export",
    facts: [
      ["Recipients", "A named person outside the workspace"],
      ["Purpose", "Would be: analysis in the recipient’s own tools"],
      ["Fields / derived outputs", "Would be: a file of rows"],
      ["Location", "Would leave the provider and the workspace"],
      ["Retention / expiry", "Would need a deletion date and proof of deletion"],
      ["Revocation", "Cannot recall a copy already taken"],
      ["Receipt", "Would be: a download record"],
      ["Actual availability", "Not eligible for this dataset"],
    ],
    requires: { uses: ["redistribution", "raw_record_disclosure"], outputs: [], label: "Redistribution and raw-record disclosure" },
    path: "designed",
    services: ["grantService"],
    serviceNeeds: "Export service with expiry and deletion record",
    unblock: "New terms (version 2) and an owner decision to offer export",
    whoDecides: "Provider, then GeFi product owner",
    establishes: "A file was released to a named person until a date",
    doesNotEstablish: "That every copy was deleted afterwards",
    reason: `Unavailable for ${BILLING.snapshotId}: ${BILLING_POLICY.id} v${BILLING_POLICY.version} does not permit redistribution or raw-record disclosure. To offer it you would record new terms as version 2; the export service itself is also an open owner decision.`,
    thenNeeds: "terms that permit redistribution and raw-record disclosure",
    noTermsReason: "Export would also need terms that permit redistribution.",
  },
  {
    key: "query-only",
    title: "Query-only access (clean room)",
    facts: [
      ["Recipients", "Named analysts who submit approved questions"],
      ["Purpose", "Would be: answers to listed questions only"],
      ["Fields / derived outputs", "Would be: results of approved queries, never rows"],
      ["Location", "Would run beside the data"],
      ["Retention / expiry", "Would follow the grant expiry"],
      ["Revocation", "Would stop new queries at once"],
      ["Receipt", "Would be: one record per query"],
      ["Actual availability", "No query service exists in GeFi"],
    ],
    requires: { uses: ["evaluation"], outputs: ["aggregate_metrics"], label: "Evaluation with aggregate answers to approved questions" },
    path: "none",
    services: ["queryService"],
    serviceNeeds: "Query-only execution service",
    unblock: "A query service; none is planned",
    whoDecides: "GeFi product owner",
    establishes: "Only answers to approved questions were returned",
    doesNotEstablish: "That a series of questions could not be combined to learn more",
    reason: "Unavailable everywhere: GeFi has no query-only execution service. The terms would allow aggregate answers, so this is a missing service, not a refusal. Nothing you can do here enables it.",
    thenNeeds: "terms that permit aggregate answers, then a query service",
    noTermsReason: "Query-only access would also need a query service.",
  },
  {
    key: "proof",
    title: "Proof-based sharing (FZKML)",
    facts: [
      ["Recipients", "A verifier who checks a statement about the data"],
      ["Purpose", "Would be: show that a named computation ran on committed inputs"],
      ["Fields / derived outputs", "Would be: a proof and a public statement; no rows and no totals unless stated"],
      ["Location", "Would be produced beside the data"],
      ["Retention / expiry", "Would be: the proof stays valid for the exact artifacts it names"],
      ["Revocation", "A proof already given cannot be withdrawn; new proofs stop"],
      ["Receipt", "Would be: a verifier result for a named statement"],
      ["Actual availability", "Not integrated with GeFi runs"],
    ],
    requires: { uses: [], outputs: [], label: "A named statement the provider agrees to prove" },
    path: "optional",
    services: ["proofIntegration"],
    serviceNeeds: "A proof relation for this computation and a verifier that returns a receipt",
    unblock: "An integration between GeFi runs and a supported relation",
    whoDecides: "GeFi product owner with engineering",
    establishes: "A named computation ran on committed inputs, for the exact artifacts named",
    doesNotEstablish: "Profitability, statistical accuracy, fairness, legal compliance, confidentiality of any customer",
    reason: "Unavailable: no proof relation is connected to this dataset or to cash-flow runway models, and no verifier returns a receipt here. It is one optional method; nothing else on this page, and no modelling, review or report screen, depends on it.",
    thenNeeds: "a statement you agree to prove, then an integration with GeFi runs",
    noTermsReason: "Proof-based sharing would also need an integration with GeFi runs.",
  },
];

export type MethodStatus = "eligible" | "terms-no" | "no-service" | "optional-not-integrated" | "no-terms" | "draft" | "revoked" | "superseded" | "offline";
export type VersionContext = {
  policy: SharingPolicy | null;
  versionKind: "registered" | "draft";
  revoked?: boolean;
  superseded?: boolean;
  offline?: boolean;
};

/** What the recorded terms answer for a method, ignoring the version and services: permitted or not. */
export function termsPermit(method: SharingMethod, policy: SharingPolicy): boolean {
  const uses = method.requires.uses;
  // Aggregate outputs fit either evaluation or derived artifacts; every other method needs all of its uses.
  const usesOk = method.key === "aggregate" ? uses.some((u) => policy.permittedUses.includes(u)) : uses.every((u) => policy.permittedUses.includes(u));
  return usesOk && method.requires.outputs.every((o) => policy.permittedOutputs.includes(o));
}

/**
 * The status of one method card for a version. The version comes first (no terms, a draft, revoked terms, a
 * superseded version), then what the terms answer, then whether GeFi offers the method at all. Offline keeps
 * the recorded answer readable but nothing can be chosen.
 */
export function methodStatus(method: SharingMethod, ctx: VersionContext): MethodStatus {
  if (ctx.offline) return "offline";
  if (ctx.versionKind === "draft") return "draft";
  if (!ctx.policy) return "no-terms";
  if (ctx.revoked) return "revoked";
  if (ctx.superseded) return "superseded";
  return recordedStatus(method, ctx.policy);
}
/** The answer from the terms and the method's path alone (what an offline card shows as last read). */
export function recordedStatus(method: SharingMethod, policy: SharingPolicy): "eligible" | "terms-no" | "no-service" | "optional-not-integrated" {
  if (!termsPermit(method, policy)) return "terms-no";
  if (method.path === "none") return "no-service";
  if (method.path === "optional") return "optional-not-integrated";
  return "eligible";
}
export const canChoose = (status: MethodStatus) => status === "eligible";
export function serviceReady(method: SharingMethod, capability: Capability): boolean {
  return method.services.every((s) => capability[s]);
}
export function allowedCount(ctx: VersionContext, methods: readonly SharingMethod[] = SHARING_METHODS): number {
  if (ctx.versionKind === "draft" || !ctx.policy || ctx.revoked || ctx.superseded) return 0;
  return methods.filter((m) => recordedStatus(m, ctx.policy!) === "eligible").length;
}
export function availableNowCount(ctx: VersionContext, capability: Capability = CAPABILITY, methods: readonly SharingMethod[] = SHARING_METHODS): number {
  return methods.filter((m) => canChoose(methodStatus(m, ctx)) && serviceReady(m, capability)).length;
}

const STATUS_TAG: Record<Exclude<MethodStatus, "offline" | "eligible">, string> = {
  "terms-no": "Not permitted by the terms",
  "no-service": "Service not configured",
  "optional-not-integrated": "Optional · not integrated",
  "no-terms": "No terms recorded",
  draft: "Draft · not a version",
  revoked: "Terms revoked",
  superseded: "Version superseded",
};
function eligibleTag(method: SharingMethod, capability: Capability) {
  return serviceReady(method, capability) ? "Eligible" : "Eligible · demo";
}

export type MethodCard = {
  key: SharingMethodKey;
  title: string;
  status: MethodStatus;
  tag: string;
  tone: "ok" | "bad" | "off";
  facts: readonly Fact[];
  /** Ordinary text saying why the card cannot be chosen; null only on a card that can be chosen. */
  reason: string | null;
  choose: SharingMethod["choose"] | null;
};

/** One card per method, in the fixed order, as a version context shows it. */
/**
 * Rights unknown: the dataset-specific facts of the method cards describe the Billing export and its terms, so a
 * version with no terms shows what is not set instead of another version's purpose, fields, connection or expiry.
 */
const NO_TERMS_FACTS: Readonly<Record<string, string>> = {
  Purpose: "Not set: no terms recorded",
  "Fields / derived outputs": `Not set: no schema marking for ${NO_TERMS_DATASET.snapshotId}`,
  Location: "Not set: no connection recorded",
  "Retention / expiry": "No terms end recorded",
};

/** One card per method, in the fixed order, as a version context shows it. Offline is an overlay on the version. */
export function methodCards(ctx: VersionContext, capability: Capability = CAPABILITY): MethodCard[] {
  if (ctx.offline) {
    return methodCards({ ...ctx, offline: false }, capability).map((card) => ({
      ...card,
      status: "offline" as const,
      tag: `${card.tag} · not rechecked`,
      reason: ["You are offline: eligibility cannot be rechecked, so this card cannot be chosen now.", card.reason].filter(Boolean).join(" "),
      choose: null,
    }));
  }
  const policy = ctx.policy ?? BILLING_POLICY;
  return SHARING_METHODS.map((m) => {
    const status = methodStatus(m, ctx);
    const recorded = recordedStatus(m, policy);
    const baseReason = recorded === "eligible" ? null : m.reason ?? null;
    let tag: string;
    let reason: string | null;
    let facts: Fact[] = [...m.facts];
    if (status === "eligible") {
      tag = eligibleTag(m, capability);
      reason = null;
    } else if (status === "offline") {
      // Unreachable: offline contexts are handled above as an overlay on the version's own cards.
      tag = "Offline";
      reason = "You are offline: eligibility cannot be rechecked, so this card cannot be chosen now.";
    } else if (status === "no-terms") {
      tag = STATUS_TAG[status];
      reason = `Unavailable for ${NO_TERMS_DATASET.snapshotId}: no terms are recorded for this snapshot. ${m.noTermsReason}`;
      facts = [
        ...m.facts.filter(([label]) => label !== "Actual availability").map(([label, value]): Fact => [label, NO_TERMS_FACTS[label] ?? value]),
        ["Needs first", `Recorded terms for ${NO_TERMS_DATASET.snapshotId}`],
        ["Then needs", m.thenNeeds],
        ["Actual availability", "Not eligible: rights unknown"],
      ];
    } else if (status === "draft") {
      tag = STATUS_TAG[status];
      const fits = recorded === "eligible" ? " Its requested purpose (evaluation) would fit this method." : "";
      reason = `Not available for a local draft: register the dataset and read its version back first.${fits}`;
      facts = [
        ...m.facts.filter(([label]) => label !== "Actual availability"),
        ["Needs first", "A registered version that reads back 4 of 4"],
        ["Actual availability", "Not eligible: no version exists"],
      ];
    } else if (status === "revoked") {
      tag = STATUS_TAG[status];
      reason = `Unavailable: ${SHARING_CONTEXT.policyLabel} was revoked by a later version, so no new grant can start. Existing grants follow the action the terms require.`;
    } else if (status === "superseded") {
      tag = STATUS_TAG[status];
      reason = `Not offered for ${BILLING.snapshotId}: a newer version exists. New grants use the current version; grants on ${BILLING.snapshotId} keep working until they expire or are revoked.`;
    } else {
      tag = STATUS_TAG[status];
      reason = baseReason;
    }
    const tone = status === "eligible" ? "ok" : status === "terms-no" ? "bad" : "off";
    return { key: m.key, title: m.title, status, tag, tone, facts, reason, choose: canChoose(status) ? m.choose ?? null : null };
  });
}

// ---------- G03-S07 states ----------
export const S07_STATE_KEYS = ["eligible", "norights", "draftonly", "revoked", "superseded", "offline"] as const;
export type S07StateKey = (typeof S07_STATE_KEYS)[number];
export type SharingCta = { label: string; href: string } | { label: string; retry: true };
export type S07State = {
  key: S07StateKey;
  label: string;
  tone: "info" | "warning" | "error";
  title: string;
  text: string;
  task: string;
  cta: SharingCta;
  context: string;
  chip: string;
  ctx: VersionContext;
  tiles: readonly Fact[];
};

const REGISTERED_CTX: VersionContext = { policy: BILLING_POLICY, versionKind: "registered" };
const countWord = (n: number) => ["No", "One", "Two", "Three", "Four", "Five"][n] ?? String(n);
const of5 = (n: number) => `${n} of ${SHARING_METHODS.length}`;
const withheldList = withheld.join(", ");
const BASE_CONTEXT = `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${SHARING_CONTEXT.policyLabel} (${BILLING_POLICY.purpose}) · provider ${PROVIDER.id} · project ${PROJECT.id}`;
export const SHARING_LINKS = {
  methods: "/data/sharing/methods",
  rights: "/data/rights",
  review: `/data/sharing/review?dataset=${encodeURIComponent(SHARING_CONTEXT.datasetRef)}`,
  grants: `/data/sharing/grants?dataset=${encodeURIComponent(SHARING_CONTEXT.datasetRef)}`,
  version: `/data?dataset=${encodeURIComponent(SHARING_CONTEXT.datasetRef)}`,
  provider: "/data/provider",
  cards: `/data/sharing?dataset=${encodeURIComponent(SHARING_CONTEXT.datasetRef)}`,
  aggregate: `/data/sharing/aggregate-preview?dataset=${encodeURIComponent(SHARING_CONTEXT.datasetRef)}`,
  aggregateGrant: `/data/sharing/grant?dataset=${encodeURIComponent(SHARING_CONTEXT.datasetRef)}&method=aggregate`,
  schema: "/data#meta-sensitive",
  proofProfile: "/evidence/proof-profile",
} as const;

function s07(key: S07StateKey, ctx: VersionContext, rest: Omit<S07State, "key" | "ctx" | "tiles">, tiles: (allowed: number, now: number) => Fact[]): S07State {
  return { key, ctx, ...rest, tiles: tiles(allowedCount(ctx), availableNowCount(ctx)) };
}

export const S07_STATES: Readonly<Record<S07StateKey, S07State>> = {
  eligible: s07("eligible", REGISTERED_CTX, {
    label: "Two eligible", tone: "info",
    title: `${countWord(allowedCount(REGISTERED_CTX))} of five methods are permitted by the recorded terms`,
    text: `Direct read inside the workspace and aggregate outputs fit "${BILLING_POLICY.purpose}". The other three cards each carry their own reason. On the live service none can be completed yet, because the grant service is not connected; the two eligible cards continue with demo data.`,
    task: "You can still: choose a method to draft, compare all five, or keep the dataset unshared.",
    cta: { label: "Compare what each method needs", href: SHARING_LINKS.methods },
    context: BASE_CONTEXT, chip: "Demo fixture · no grant exists until acknowledged",
  }, (allowed, now) => [
    ["Methods the terms allow", of5(allowed)],
    ["Methods available now", `${of5(now)} · the grant service is not connected`],
    ["Fields withheld by your marking", withheldList],
  ]),
  norights: s07("norights", { policy: null, versionKind: "registered" }, {
    label: "Rights unknown", tone: "warning",
    title: `${NO_TERMS_DATASET.snapshotId} ${NO_TERMS_DATASET.name} cannot be shared by any method`,
    text: "No terms are recorded for this snapshot. Every card is unavailable for the same first reason, and each still lists what it would need. Unknown rights are not treated as permission.",
    task: "You can still: record terms as a draft, then return; the dataset stays readable to you.",
    cta: { label: "Check its rights", href: SHARING_LINKS.rights },
    context: `${NO_TERMS_DATASET.id} ${NO_TERMS_DATASET.name} · ${NO_TERMS_DATASET.snapshotId} · no policy recorded · provider ${PROVIDER.id} · project ${PROJECT.id}`,
    chip: "No policy recorded",
  }, (allowed, now) => [
    ["Methods the terms allow", `${of5(allowed)} · no terms recorded`],
    ["Methods available now", of5(now)],
    ["Fields withheld by your marking", "None marked for this dataset"],
  ]),
  draftonly: s07("draftonly", { policy: BILLING_POLICY, versionKind: "draft" }, {
    label: "Local draft", tone: "warning",
    title: "A local draft cannot be shared",
    text: "The selected item is a LOCAL-DATA draft, not a registered version. You can see which methods its requested purpose would fit, but no card can be chosen until a version exists and has been read back.",
    task: "You can still: review the draft and see what a submission would contain.",
    cta: { label: "Go to save and review", href: SHARING_LINKS.review },
    context: "LOCAL-DATA draft · Billing export · not a registered version · requested purpose: evaluation",
    chip: "Local draft · not a registered version",
  }, (_allowed, now) => [
    ["Methods its purpose would fit", of5(allowedCount(REGISTERED_CTX))],
    ["Methods that can be chosen", `${of5(now)} · no version exists`],
    ["Fields withheld by your marking", withheldList],
  ]),
  revoked: s07("revoked", { ...REGISTERED_CTX, revoked: true }, {
    label: "Terms revoked", tone: "error",
    title: "The recorded terms were revoked",
    text: `A later policy revokes ${SHARING_CONTEXT.policyLabel}. No method can start a new grant. Existing grants are listed with what the terms require for results already produced.`,
    task: "You can still: review affected grants and results.",
    cta: { label: "Review affected grants", href: SHARING_LINKS.grants },
    context: `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${SHARING_CONTEXT.policyLabel} revoked · provider ${PROVIDER.id} · project ${PROJECT.id}`,
    chip: "Demo fixture · terms revoked",
  }, (allowed, now) => [
    ["Methods the terms allow", `${of5(allowed)} · terms revoked`],
    ["Methods available now", of5(now)],
    ["Fields withheld by your marking", withheldList],
  ]),
  superseded: s07("superseded", { ...REGISTERED_CTX, superseded: true }, {
    label: "Version superseded", tone: "warning",
    title: "A newer version of this dataset exists",
    text: `${BILLING.snapshotId} has been superseded. New sharing should use the current version; grants on the earlier one keep working until they expire or are revoked.`,
    task: "You can still: open the current version, or keep an existing grant as it is.",
    cta: { label: `See why ${BILLING.snapshotId} is superseded`, href: SHARING_LINKS.version },
    context: `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · superseded by a newer version · ${SHARING_CONTEXT.policyLabel} · project ${PROJECT.id}`,
    chip: "Demo fixture · version superseded",
  }, (allowed) => [
    [`Methods for new grants on ${BILLING.snapshotId}`, `${of5(allowed)} · version superseded`],
    ["Existing grants", "Keep working until they expire or are revoked"],
    ["Fields withheld by your marking", withheldList],
  ]),
  offline: s07("offline", { ...REGISTERED_CTX, offline: true }, {
    label: "Offline", tone: "warning",
    title: "You are offline",
    text: "Eligibility comes from the recorded terms and cannot be rechecked now. The cards stay readable but none can be chosen.",
    task: "You can still: read every card; retry when online.",
    cta: { label: "Retry", retry: true },
    context: `Offline · ${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${SHARING_CONTEXT.policyLabel} · eligibility not rechecked`,
    chip: "Offline",
  }, (_allowed, now) => [
    ["Methods the terms allow", `${of5(allowedCount(REGISTERED_CTX))} · last read, not rechecked`],
    ["Methods that can be chosen now", `${of5(now)} · offline`],
    ["Fields withheld by your marking", withheldList],
  ]),
};

/**
 * The offline frame for the version on screen: offline is an overlay, so a version with no terms, a draft, revoked
 * terms or a superseded version keeps its own context, tiles and reasons, and nothing can be chosen.
 */
export function offlineState(base: S07StateKey): S07State {
  const offline = S07_STATES.offline;
  if (base === "eligible" || base === "offline") return offline;
  const b = S07_STATES[base];
  return {
    ...offline,
    text: `Nothing can be rechecked now. The cards stay readable but none can be chosen. Last shown: ${b.title}.`,
    context: `Offline · ${b.context} · not rechecked`,
    ctx: { ...b.ctx, offline: true },
    tiles: b.tiles,
  };
}

/** Which version a ?dataset= value names, and the state it opens in; null for a version this page does not know. */
export function sharingDataset(dataset: string | undefined): S07StateKey | null {
  if (!dataset || dataset === SHARING_CONTEXT.datasetRef) return "eligible";
  if (dataset === NO_TERMS_DATASET.datasetRef) return "norights";
  if (/^LOCAL-DATA(-[0-9a-f-]+)?$/i.test(dataset)) return "draftonly";
  return null;
}
/** The state a request opens in. A Billing export state cannot be shown for another version. */
export function parseS07State(dataset: string | undefined, state: string | string[] | undefined): S07StateKey | null {
  const base = sharingDataset(dataset);
  if (!base) return null;
  const asked = typeof state === "string" && (S07_STATE_KEYS as readonly string[]).includes(state) ? (state as S07StateKey) : null;
  // The offline example is the Billing export's; another version keeps its own state (the real offline signal
  // overlays it on the page).
  if (base !== "eligible") return base;
  return asked ?? "eligible";
}

// ---------- G03-S08: what each sharing method needs ----------
export const S08_STATE_KEYS = ["matrix", "termsno", "noservice", "proof", "unknown"] as const;
export type S08StateKey = (typeof S08_STATE_KEYS)[number];
export const REQUIREMENT_COLUMNS = ["Method", "Terms must permit", "Service it needs", `${BILLING.snapshotId} today`, "What unblocks it", "Who decides"] as const;

export type RequirementRow = {
  key: SharingMethodKey;
  cells: readonly [string, string, string, string, string, string];
  action: { label: string; href: string } | { label: string; state: S08StateKey };
};

const TODAY: Record<ReturnType<typeof recordedStatus>, string> = {
  eligible: "Eligible · service missing",
  "terms-no": "Not permitted by the terms",
  "no-service": "Service not configured",
  "optional-not-integrated": "Optional · not integrated",
};
const ROW_ACTION: Record<SharingMethodKey, RequirementRow["action"]> = {
  "direct-read": { label: "Draft a direct-read grant", href: chooseHref("grant", "direct-read") },
  aggregate: { label: "Preview the aggregate output", href: chooseHref("aggregate-preview", "aggregate") },
  export: { label: "Why export is not permitted", state: "termsno" },
  "query-only": { label: "Why query-only is unavailable", state: "noservice" },
  proof: { label: "About proof-based sharing", state: "proof" },
};

/** The "SNP-0031 today" answer: the terms first, then the service list (which may not have been read). */
export function todayAnswer(method: SharingMethod, capability: Capability | "unknown", policy: SharingPolicy = BILLING_POLICY): string {
  const recorded = recordedStatus(method, policy);
  if (recorded === "terms-no") return TODAY[recorded];
  if (capability === "unknown") return "Unknown";
  if (recorded === "eligible" && serviceReady(method, capability)) return "Eligible";
  return TODAY[recorded];
}

export function requirementRows(capability: Capability | "unknown" = CAPABILITY): RequirementRow[] {
  return SHARING_METHODS.map((m) => ({
    key: m.key,
    cells: [m.title, m.requires.label, m.serviceNeeds, todayAnswer(m, capability), m.unblock, m.whoDecides],
    action: ROW_ACTION[m.key],
  }));
}
export const ESTABLISH_COLUMNS = ["Method", "Establishes", "Does not establish"] as const;
export const establishRows = () => SHARING_METHODS.map((m) => [m.title, m.establishes, m.doesNotEstablish] as const);

export type S08State = {
  key: S08StateKey; label: string; tone: "info" | "warning" | "error";
  title: string; text: string; task: string; cta: SharingCta; context: string; chip: string;
  capability: Capability | "unknown";
};
const S08_CONTEXT = `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${SHARING_CONTEXT.policyLabel} · capability as of ${SHARING_CONTEXT.readOn}`;
const CAPABILITY_CHIP = "Capability read · no service contacted";
export const S08_STATES: Readonly<Record<S08StateKey, S08State>> = {
  matrix: {
    key: "matrix", label: "All five", tone: "info", capability: CAPABILITY,
    title: `${countWord(allowedCount(REGISTERED_CTX))} methods fit the terms; none is connected on the live service`,
    text: "The table separates three different reasons a card can be unavailable: the terms say no, the service does not exist, or the method is optional and not integrated. They need different people to act.",
    task: "You can still: draft a grant for an eligible method and review it.",
    cta: { label: "Back to the method cards", href: SHARING_LINKS.cards }, context: S08_CONTEXT, chip: CAPABILITY_CHIP,
  },
  termsno: {
    key: "termsno", label: "Terms say no", tone: "error", capability: CAPABILITY,
    title: "Time-limited export: the recorded terms do not permit it",
    text: `${SHARING_CONTEXT.policyLabel} answers "Not permitted" for redistribution and for raw-record disclosure. Only you, as provider, can change that, by recording new terms as version 2. A higher policy version does not change what earlier results were allowed to do.`,
    task: "You can still: share by direct read or aggregate outputs under the current terms.",
    cta: { label: "Preview the terms", href: SHARING_LINKS.rights }, context: S08_CONTEXT, chip: CAPABILITY_CHIP,
  },
  noservice: {
    key: "noservice", label: "No service", tone: "warning", capability: CAPABILITY,
    title: "Query-only access: no service is configured",
    text: "The terms would allow aggregate answers. GeFi has no query-only execution service, so the method cannot be offered to anyone, for any dataset. This is unavailable, not refused.",
    task: "You can still: use aggregate outputs, which return fixed monthly totals.",
    cta: { label: "Preview the aggregate output", href: chooseHref("aggregate-preview", "aggregate") }, context: S08_CONTEXT, chip: CAPABILITY_CHIP,
  },
  proof: {
    key: "proof", label: "Proof: optional", tone: "info", capability: CAPABILITY,
    title: "Proof-based sharing: optional and not integrated",
    text: "Proof-based sharing is not connected to this dataset, to MDL-0007 or to any GeFi run, and no verifier returns a result here, so no \"verified\" state can be shown. Choosing any other method never involves it.",
    task: "You can still: read what the method would establish and what it would not, in the table below.",
    cta: { label: "Back to the method cards", href: SHARING_LINKS.cards }, context: S08_CONTEXT, chip: "Optional method · not integrated",
  },
  unknown: {
    key: "unknown", label: "Capability unknown", tone: "warning", capability: "unknown",
    title: "The capability list could not be read",
    text: "GeFi could not load which services exist. Each method that needs a service reads \"Unknown\": not available and not refused.",
    task: "You can still: read what each method would need; retry.",
    cta: { label: "Retry", retry: true },
    context: `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${SHARING_CONTEXT.policyLabel} · capability list not read`,
    chip: "Capability not read",
  },
};
export function parseS08State(state: string | string[] | undefined): S08StateKey {
  return typeof state === "string" && (S08_STATE_KEYS as readonly string[]).includes(state) ? (state as S08StateKey) : "matrix";
}

// ---------- G03-S09: what the recipient would receive ----------
/** An aggregate describing fewer invoices than this is withheld (minimum group rule). */
export const MIN_GROUP = 10;
export type BillingMonth = { month: string; revenue: number | null; invoices: number };
/** Demo monthly totals of issued invoices in SNP-0031, Jun to Nov 2026 (USD, service month). */
export const BILLING_MONTHS: readonly BillingMonth[] = [
  { month: "Jun 2026", revenue: 151_200, invoices: 198 },
  { month: "Jul 2026", revenue: 156_800, invoices: 204 },
  { month: "Aug 2026", revenue: 162_300, invoices: 211 },
  { month: "Sep 2026", revenue: 168_100, invoices: 219 },
  { month: "Oct 2026", revenue: 173_900, invoices: 224 },
  { month: "Nov 2026", revenue: 178_600, invoices: 228 },
];
/** Illustrative example period with one month below the minimum group (Dec 2026 is after the SNP-0031 cut-off). */
export const WITHHELD_EXAMPLE: readonly BillingMonth[] = [...BILLING_MONTHS.slice(1), { month: "Dec 2026", revenue: null, invoices: 7 }];

export const WITHHELD_LABEL = `Withheld · fewer than ${MIN_GROUP} invoices`;
export type AggregateRow = { month: string; released: boolean; revenue: number | null; invoices: number | null; label: string };
export type AggregatePreview =
  | { empty: true }
  | { empty: false; rows: AggregateRow[]; revenue: number; invoices: number; shown: number; withheld: number; withheldMonths: string[]; period: string; releasedPeriod: string };

/** The exact output: released months carry their totals; a month under the minimum group carries none. */
export function aggregatePreview(months: readonly BillingMonth[], minGroup: number = MIN_GROUP): AggregatePreview {
  if (months.length === 0) return { empty: true };
  const rows = months.map((m): AggregateRow => {
    const released = m.invoices >= minGroup && m.revenue !== null;
    return released
      ? { month: m.month, released, revenue: m.revenue, invoices: m.invoices, label: "Yes" }
      : { month: m.month, released, revenue: null, invoices: null, label: `Withheld · fewer than ${minGroup} invoices` };
  });
  const out = rows.filter((r) => r.released);
  const short = (m: string) => m.split(" ")[0];
  const span = (list: readonly { month: string }[]) =>
    list.length === 0 ? "—" : `${short(list[0].month)} to ${list[list.length - 1].month}`;
  return {
    empty: false,
    rows,
    revenue: out.reduce((s, r) => s + (r.revenue ?? 0), 0),
    invoices: out.reduce((s, r) => s + (r.invoices ?? 0), 0),
    shown: out.length,
    withheld: rows.length - out.length,
    withheldMonths: rows.filter((r) => !r.released).map((r) => r.month),
    period: span(rows),
    releasedPeriod: span(out),
  };
}

export const S09_STATE_KEYS = ["preview", "withheld", "empty", "unavailable", "stale"] as const;
export type S09StateKey = (typeof S09_STATE_KEYS)[number];
export type S09State = {
  key: S09StateKey; label: string; tone: "info" | "warning" | "error";
  title: string; text: string; task: string; cta: SharingCta | { label: string; state: S09StateKey };
  context: string; chip: string;
  /** The months whose totals the state shows; null when no total may be shown. */
  months: readonly BillingMonth[] | null;
};
const AGG_CONTEXT = `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · method: aggregate outputs only`;
export const S09_STATES: Readonly<Record<S09StateKey, S09State>> = {
  preview: {
    key: "preview", label: "Preview", tone: "info", months: BILLING_MONTHS,
    title: "This is a preview for you, not a release",
    text: "The totals are computed for you as provider. Nobody else has received them. They become available to a recipient only after a grant is acknowledged by the service.",
    task: "You can still: check each month in the exact table, then choose who may request these totals.",
    cta: { label: "Choose recipient, purpose and expiry", href: SHARING_LINKS.aggregateGrant },
    context: `${AGG_CONTEXT} · period ${aggregatePeriod(BILLING_MONTHS)} · USD · preview for the provider`,
    chip: "Demo fixture · preview, nothing released",
  },
  withheld: {
    key: "withheld", label: "Month withheld", tone: "warning", months: WITHHELD_EXAMPLE,
    title: `A month with fewer than ${MIN_GROUP} invoices is withheld`,
    text: `In this example period, Dec 2026 holds 7 invoices on the preview date, so its row reads "${WITHHELD_LABEL}". It is not shown as 0 and it is left out of the total, which reads "5 of 6 months".`,
    task: `You can still: release the other months; the withheld month appears once it has ${MIN_GROUP} or more invoices.`,
    cta: { label: "Back to the full preview", state: "preview" },
    context: `${BILLING.id} ${BILLING.name} · method: aggregate outputs only · example period ${aggregatePeriod(WITHHELD_EXAMPLE)} · USD · preview for the provider`,
    chip: "Example period · one month withheld",
  },
  empty: {
    key: "empty", label: "No invoices", tone: "info", months: [],
    title: "No issued invoices in this period",
    text: "The version has no rows with status \"issued\" in the chosen months, so there is nothing to release.",
    task: "You can still: choose a different period inside the version.",
    cta: { label: "Back to the full preview", state: "preview" },
    context: `${AGG_CONTEXT} · example period with no issued invoices · USD · preview for the provider`,
    chip: "Example period · nothing to release",
  },
  unavailable: {
    key: "unavailable", label: "Service unavailable", tone: "error", months: null,
    title: "The aggregate cannot be computed now",
    text: "The aggregate service did not answer. No totals are shown from an earlier request, because they might not match this version.",
    task: "You can still: read the field list and the rule; retry.",
    cta: { label: "Retry", retry: true },
    context: `${AGG_CONTEXT} · aggregate not computed`,
    chip: "Aggregate not computed",
  },
  stale: {
    key: "stale", label: "Version changed", tone: "warning", months: null,
    title: "These totals are for an earlier version",
    text: `The preview was made for ${BILLING.snapshotId} and a newer version now exists. Totals are never carried from one version to another.`,
    task: "You can still: open the current version and preview again.",
    cta: { label: `See why ${BILLING.snapshotId} is superseded`, href: SHARING_LINKS.version },
    context: `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} (superseded) · method: aggregate outputs only · period ${aggregatePeriod(BILLING_MONTHS)} · totals for ${BILLING.snapshotId} only`,
    chip: "Earlier version",
  },
};
function aggregatePeriod(months: readonly BillingMonth[]): string {
  const p = aggregatePreview(months);
  return p.empty ? "—" : p.period;
}
export function parseS09State(state: string | string[] | undefined): S09StateKey {
  return typeof state === "string" && (S09_STATE_KEYS as readonly string[]).includes(state) ? (state as S09StateKey) : "preview";
}

// ---------- Shared selection rule for example states (G03-S14 to S16) ----------
//
// Each page offers labelled example states. An absent parameter selects the default; an unknown value is refused,
// never mapped to a fixture, so the page can say plainly that no such example exists.
export type StateSelection<K extends string> = { kind: "state"; key: K } | { kind: "none" } | { kind: "unknown"; requested: string };
function selectState<K extends string>(keys: readonly K[], param: string | string[] | undefined): StateSelection<K> {
  if (param === undefined) return { kind: "none" };
  const requested = Array.isArray(param) ? param.join(",") : param;
  return (keys as readonly string[]).includes(requested) ? { kind: "state", key: requested as K } : { kind: "unknown", requested };
}

// ---------- Result figures shared by S15 and S16 (computed by the runway model in fixtures.ts) ----------

/** A browser-local run at 3% growth that typed its inputs; it never read a dataset. */
export const LOCAL_RUN = { id: "LOCAL-RUN-88b1fd41", label: "custom", overrides: { "A-03": 0.03 } } as const;
export type ResultFigure = { id: string; label: string; growth: string; closingLabel: string; closing: string; runway: string };
const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (n: number) => (n > 0 ? `+${usd(n)}` : usd(n));
function figure(id: string, label: string, overrides: Readonly<Record<string, number>>): ResultFigure {
  const periods = runCashFlow(ASM_0007_V4, { ...overrides });
  const months = runwayMonths(periods);
  const growth = overrides["A-03"] ?? ASM_0007_V4.find((a) => a.id === "A-03")!.value;
  return {
    id, label, growth: pct(growth),
    closingLabel: `${periodLabel(HORIZON_MONTHS)} closing cash`,
    closing: signed(periods.at(-1)!.cash),
    runway: months === null ? `${HORIZON_MONTHS}+` : `${months} months`,
  };
}
const RUN_LABEL: Readonly<Record<keyof typeof RUNS, string>> = { "RUN-2291": "baseline", "RUN-2292": "downside" };
/** The two bound runs, then the browser-local run, each worked out by the cash-flow model. */
export function resultFigures(): { bound: ResultFigure[]; local: ResultFigure } {
  return {
    bound: usedBy(BILLING.snapshotId).map((id) => figure(id, RUN_LABEL[id as keyof typeof RUNS], RUNS[id as keyof typeof RUNS].overrides)),
    local: figure(LOCAL_RUN.id, LOCAL_RUN.label, LOCAL_RUN.overrides),
  };
}

// ---------- G03-S14: exact version and readback (#100, #85, #101) ----------
//
// No provider write route exists, so no real acknowledgement exists either, and the web app does not call the
// dataset read with a caller session. Every readback below is a labelled demo example; no request is made.
// The digests are shortened placeholders: the full 64-character values are not held by this demo.

/** The /data?dataset= key that opens the readback instead of the catalogue workbench. */
export const READBACK_DATASET_KEY = SHARING_CONTEXT.datasetRef;
export const WRITE_ACK = { id: "ACK-0131-01", at: "2026-12-02T09:10:00Z" } as const;
export const READBACK_AT = "2026-12-02T09:11:00Z";
export const IDENTITY_NAMES = ["Snapshot ID", "Snapshot SHA-256", "Schema SHA-256", "Recorded policy SHA-256"] as const;
export type IdentityName = (typeof IDENTITY_NAMES)[number];
export type Identities = Readonly<Record<IdentityName, string>>;
/** Identities whose full value is shown here; the digests are shortened placeholders only. */
export const FULL_VALUE_HELD: readonly IdentityName[] = ["Snapshot ID"];

export const ACKNOWLEDGED: Identities = {
  "Snapshot ID": BILLING.snapshotId,
  "Snapshot SHA-256": "4c1e…9a07",
  "Schema SHA-256": "b82d…31f4",
  "Recorded policy SHA-256": "07aa…e5c2",
};
/** The mismatch example: the read returns a different schema digest and nothing else differs. */
export const MISMATCH_RETURNED: Identities = { ...ACKNOWLEDGED, "Schema SHA-256": "b82d…77c0" };

export type ReadbackRow = { identity: IdentityName; acknowledged: string; returned: string; match: "Yes" | "No" | "Not yet" };
export type Readback = { rows: ReadbackRow[]; matches: number; total: number; persisted: boolean; pending: boolean };

/**
 * One row per identity. Match is strict character-for-character equality; rows that do not match come first.
 * A read that has not returned (null) gives "Waiting" / "Not yet", never "No", and confirms nothing.
 */
export function compareReadback(acknowledged: Identities, returned: Identities | null): Readback {
  const rows: ReadbackRow[] = IDENTITY_NAMES.map((identity) => {
    if (!returned) return { identity, acknowledged: acknowledged[identity], returned: "Waiting", match: "Not yet" };
    return { identity, acknowledged: acknowledged[identity], returned: returned[identity], match: acknowledged[identity] === returned[identity] ? "Yes" : "No" };
  });
  rows.sort((a, b) => Number(a.match !== "No") - Number(b.match !== "No"));
  const matches = rows.filter((r) => r.match === "Yes").length;
  return { rows, matches, total: IDENTITY_NAMES.length, persisted: matches === IDENTITY_NAMES.length, pending: !returned };
}
export const readbackSummary = (r: Readback) => (r.pending ? "Waiting for the read" : `${r.matches} of ${r.total} identities match`);

export const READBACK_STATES = ["match", "mismatch", "pending", "notfound", "superseded", "noaccess", "offline", "grantcommit"] as const;
export type ReadbackStateKey = (typeof READBACK_STATES)[number];
export const selectReadbackState = (param: string | string[] | undefined) => selectState(READBACK_STATES, param);

export type VersionCard = { title: string; tag: string; tone: "ok" | "wa" | "bad" | "ol"; rows: readonly Fact[] };
export type ReadbackCta = { label: string; href: string };
export type ReadbackState = {
  key: ReadbackStateKey;
  label: string;
  tone: "ok" | "info" | "warning" | "error";
  title: string;
  text: string;
  task: string;
  context: string;
  /** The values the read returned; null while the read has not returned; undefined when there is no comparison. */
  returned?: Identities | null;
  kv: readonly Fact[];
  cards: readonly VersionCard[];
  /** The next step. Only "match" offers the grant review; the others link onward. */
  cta: ReadbackCta | null;
};

const readbackHref = (key: ReadbackStateKey) => `/data?dataset=${encodeURIComponent(READBACK_DATASET_KEY)}&readback=${key}`;
export const READBACK_LINKS = {
  example: readbackHref,
  grants: `/data/sharing/grants?dataset=${encodeURIComponent(READBACK_DATASET_KEY)}`,
  usage: `/data/usage?dataset=${encodeURIComponent(READBACK_DATASET_KEY)}`,
  binding: `/data/sharing/submission?dataset=${BILLING.id}&answer=binding`,
  review: SHARING_LINKS.review,
  provider: SHARING_LINKS.provider,
  inputs: "/data",
  proposal: "/data/provider-proposals?revision=3",
} as const;

const asOf = `${dayLabel(BILLING.asOf)} (UTC)`;
const termsKv: Fact = ["Recorded terms", `${SHARING_CONTEXT.policyLabel} · ${BILLING_POLICY.purpose}`];
const notEvaluated: Fact = ["Current authorization", "Not evaluated"];
const versionTitle = `${BILLING.snapshotId} · version ${BILLING.version}`;
const termsRow: Fact = ["Terms", SHARING_CONTEXT.policyLabel];
const asOfRow: Fact = ["As of", dayLabel(BILLING.asOf)];
const DRAFT_CARD: VersionCard = {
  title: "Local draft “Billing export corrections”", tag: "Not a version", tone: "ol",
  rows: [["As of", "None"], ["Terms", "None"], ["Why it exists", "Kept in this tab only; would become version 2 if submitted and acknowledged"]],
};
const currentCard = (tag: string): VersionCard => ({ title: versionTitle, tag, tone: "ok", rows: [asOfRow, termsRow, ["Why it exists", "First registration"]] });
const match = compareReadback(ACKNOWLEDGED, ACKNOWLEDGED);
const READ_CONTEXT = `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · version ${BILLING.version} · ${SHARING_CONTEXT.policyLabel} · ${WRITE_ACK.id}`;

export const READBACK: Readonly<Record<ReadbackStateKey, ReadbackState>> = {
  match: {
    key: "match", label: "Read back: match", tone: "ok",
    title: `${BILLING.snapshotId} is recorded and reads back the same`,
    text: `The four identities returned by the dataset read equal the four acknowledged by the write (${WRITE_ACK.id}). This version now has an identity that results can bind to. It is recorded; it is not yet shared with anyone, and current authorization is still “Not evaluated”.`,
    task: "You can still: review the draft grant for this exact version, or open the version on the dataset page.",
    context: `${READ_CONTEXT} · read back ${minuteLabel(READBACK_AT)}`,
    returned: ACKNOWLEDGED,
    kv: [["Version", `${versionTitle} · current`], ["Readback", readbackSummary(match)], ["As of", asOf], termsKv, notEvaluated],
    cards: [currentCard("Current · read back"), DRAFT_CARD],
    cta: null,
  },
  mismatch: {
    key: "mismatch", label: "Mismatch", tone: "error",
    title: `The version read back differently: ${readbackSummary(compareReadback(ACKNOWLEDGED, MISMATCH_RETURNED))}`,
    text: "The schema SHA-256 returned by the read differs from the one acknowledged. The version is not offered for sharing or calculation, and the difference is shown side by side. Nothing is corrected silently.",
    task: "You can still: copy both values; report to the data owner; your draft is kept for a corrected version.",
    context: `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · snapshot_binding_mismatch`,
    returned: MISMATCH_RETURNED,
    kv: [["Version", `${versionTitle} · not confirmed`], ["Readback", readbackSummary(compareReadback(ACKNOWLEDGED, MISMATCH_RETURNED))], ["As of", asOf], termsKv, ["Offered for use", "No · schema differs"]],
    cards: [{ title: versionTitle, tag: `Not confirmed · ${compareReadback(ACKNOWLEDGED, MISMATCH_RETURNED).matches} of 4 match`, tone: "bad", rows: [asOfRow, termsRow, ["Offered for use", "No, until a corrected version reads back 4 of 4"]] }],
    cta: { label: "See what a binding mismatch means", href: READBACK_LINKS.binding },
  },
  pending: {
    key: "pending", label: "Reading back", tone: "info",
    title: "Acknowledged; reading the version back",
    text: `The write was acknowledged at ${minuteLabel(WRITE_ACK.at).replace(/^(.*) (\d\d:\d\d) UTC$/, "$2 UTC on $1")}. The read has not returned yet. Until it does, the version is shown as “acknowledged, not yet confirmed” and cannot be selected.`,
    task: "You can still: wait, or leave; the read runs again when you return.",
    context: `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${WRITE_ACK.id} at ${minuteLabel(WRITE_ACK.at)} · read back pending`,
    returned: null,
    kv: [["Version", `${BILLING.snapshotId} · acknowledged, not yet confirmed`], ["Readback", "Waiting for the read"], ["As of", asOf], termsKv, notEvaluated],
    cards: [{ title: versionTitle, tag: "Acknowledged · not yet confirmed", tone: "wa", rows: [asOfRow, termsRow, ["Offered for use", "No, until it reads back 4 of 4"]] }],
    cta: { label: "Show the readback", href: readbackHref("match") },
  },
  notfound: {
    key: "notfound", label: "Not found", tone: "warning",
    title: "The read found no such version for this project",
    text: `After an unanswered submission, the read returns nothing for ${BILLING.snapshotId}. So the version was not recorded, or it is not readable by ${PROJECT.id}. It is safe to review and submit again.`,
    task: "You can still: return to the review with the draft intact.",
    context: `${BILLING.id} ${BILLING.name} · no version ${BILLING.snapshotId} readable by ${PROJECT.id} · draft kept`,
    kv: [["Version", `None found for ${PROJECT.id}`], ["Readback", "Nothing returned"], ["Draft", "Kept in this browser"]],
    cards: [],
    cta: { label: "Back to save and review", href: READBACK_LINKS.review },
  },
  superseded: {
    key: "superseded", label: "Superseded", tone: "warning",
    title: `${BILLING.snapshotId} has been superseded by a correction`,
    text: `A later version corrects this one. ${BILLING.snapshotId} stays readable with the same identities so earlier results can be reproduced; it is not offered for new work. Results on the two versions are not comparable where history was corrected.`,
    task: "You can still: compare the two versions and see which results used which.",
    context: `${BILLING.id} ${BILLING.name} · ${versionTitle} · superseded by a correction · ${SHARING_CONTEXT.policyLabel}`,
    returned: ACKNOWLEDGED,
    kv: [["Version", `${versionTitle} · superseded`], ["Readback", readbackSummary(match)], ["As of", asOf], ["Offered for new work", "No · kept to reproduce earlier results"], notEvaluated],
    cards: [
      { title: versionTitle, tag: "Superseded · read back", tone: "wa", rows: [asOfRow, termsRow, ["Why it exists", "First registration; kept so earlier results can be reproduced"]] },
      { title: `Newer correction of ${BILLING.id}`, tag: "Current", tone: "ok", rows: [["Replaces", `${BILLING.snapshotId} for new work`], ["Results comparable", "No, where history was corrected"]] },
    ],
    cta: { label: "See downstream usage", href: READBACK_LINKS.usage },
  },
  noaccess: {
    key: "noaccess", label: "No access", tone: "error",
    title: "This session may not read the version",
    text: "The read was refused for your session. The identities acknowledged earlier are not shown as confirmed.",
    task: "You can still: check your enrolment and project.",
    context: `${BILLING.id} ${BILLING.name} · read refused for this session · nothing confirmed`,
    kv: [["Version", "Not readable by this session"], ["Readback", "Refused"], notEvaluated],
    cards: [],
    cta: { label: "Open your provider profile", href: READBACK_LINKS.provider },
  },
  offline: {
    key: "offline", label: "Offline", tone: "warning",
    title: "You are offline",
    text: "The version cannot be read back now. The last comparison is shown with its time and marked “not rechecked”.",
    task: "You can still: read the identities; retry when online.",
    context: `Offline · ${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · last read back ${minuteLabel(READBACK_AT)} · not rechecked`,
    returned: ACKNOWLEDGED,
    kv: [["Version", versionTitle], ["Readback", `${match.matches} of ${match.total} at ${minuteLabel(READBACK_AT)} · not rechecked`], ["As of", asOf], termsKv, notEvaluated],
    cards: [currentCard("Current · last read back, not rechecked"), DRAFT_CARD],
    cta: { label: "Retry", href: readbackHref("match") },
  },
  grantcommit: {
    key: "grantcommit", label: "Submit the grant", tone: "ok",
    title: `${BILLING.snapshotId} is recorded and reads back the same`,
    text: `The four identities returned by the dataset read equal the four acknowledged by the write (${WRITE_ACK.id}). The draft grant for this exact version is open for review below; nothing is sent from this page.`,
    task: "You can still: go back and edit the draft grant; nothing is sent.",
    context: `${READ_CONTEXT} · read back ${minuteLabel(READBACK_AT)}`,
    returned: ACKNOWLEDGED,
    kv: [["Version", `${versionTitle} · current`], ["Readback", readbackSummary(match)], ["As of", asOf], termsKv, notEvaluated],
    cards: [currentCard("Current · read back"), DRAFT_CARD],
    cta: null,
  },
};

// ---------- G03-S15: grants, refusals and revocation (#100, #85) ----------
//
// No sharing-grant contract, grant read or revoke route exists. The rows are labelled demo records; revocation
// can never be sent from this page, so "Revoke GRT-0044" is always a disabled control with its reason.

export type SharingRequest = {
  id: string; snapshotId: string; method: SharingMethodKey; requester: string; purpose: string; at: string;
  /** Which recorded term answered "Not permitted". */
  refusedUse: string; reason: string;
};
export const SHARING_REQUESTS: readonly SharingRequest[] = [
  { id: "REQ-0051", snapshotId: "SNP-0031", method: "export", requester: "Tomás Vidal", purpose: "Analysis in a spreadsheet", at: "2026-12-05T09:12:00Z", refusedUse: "redistribution", reason: "terms do not permit redistribution" },
  { id: LATEST_REFUSAL.requestId, snapshotId: "SNP-0031", method: "direct-read", requester: "PRJ-011 SME Credit Pilot", purpose: "Training", at: LATEST_REFUSAL.at, refusedUse: "training", reason: LATEST_REFUSAL.reason },
];
/** Acknowledgement references and purposes the demo records for each grant. */
export const GRANT_RECORDS: Readonly<Record<string, { ack: string; purpose: string; lastEventAt: string | null }>> = {
  "GRT-0044": { ack: "GRT-ACK-0044", purpose: "Evaluation: runway planning with MDL-0007 v1.3", lastEventAt: LATEST_USAGE.at },
  "GRT-0045": { ack: "GRT-ACK-0045", purpose: "Derived artifacts: monthly billed revenue", lastEventAt: "2026-12-10T11:05:00Z" },
  "GRT-0046": { ack: "GRT-ACK-0046", purpose: "Evaluation: review of the runway report", lastEventAt: null },
};
export const REVOCATION = { grantId: "GRT-0044", ack: "REV-ACK-0044", at: "2026-12-10T15:05:00Z", by: PROVIDER.contact } as const;
/** The day after GRT-0046 ends: the "Expired" example is read at this time. */
export const EXPIRED_READ_AT = "2027-02-01T00:00:00Z";

export type GrantRowState = "active" | "revocation_requested" | "revoked" | "expired" | "refused";
export type GrantRow = {
  id: string; kind: "grant" | "request"; method: string; methodKey: SharingMethodKey; recipients: string; purpose: string;
  access: string; state: GrantRowState; stateText: string; events: number | null;
};
const methodTitle = (key: SharingMethodKey) => SHARING_METHODS.find((m) => m.key === key)!.title;
const methodWord: Readonly<Record<SharingMethodKey, string>> = { "direct-read": "direct read", aggregate: "aggregate", export: "export", "query-only": "query-only", proof: "proof-based" };

export type GrantView = { now?: string; revoked?: boolean; revocationRequested?: boolean };
/** Every grant and refused request on SNP-0031, judged at `now`, with the example's revocation applied. */
export function grantRows(view: GrantView = {}, grants: readonly Grant[] = GRANTS, requests: readonly SharingRequest[] = SHARING_REQUESTS): GrantRow[] {
  const now = Date.parse(view.now ?? PROVIDER_READ_AT);
  const rows: GrantRow[] = grants.filter((g) => g.snapshotId === BILLING.snapshotId).map((g) => {
    const rec = GRANT_RECORDS[g.id];
    const revokedAt = view.revoked && g.id === REVOCATION.grantId ? REVOCATION.at : g.revokedAt;
    const recipients = g.method === "direct-read" ? `${g.recipients.join(", ")} (${PROJECT.id})` : g.recipients.join(", ");
    const base = { id: g.id, kind: "grant" as const, method: methodTitle(g.method), methodKey: g.method, recipients, purpose: rec?.purpose ?? "— · not recorded", events: g.events };
    const range = `${dayLabel(g.start)} to ${dayLabel(g.expiry)}`;
    if (revokedAt && Date.parse(revokedAt) <= now) {
      return { ...base, access: `${dayLabel(g.start)} to ${minuteLabel(revokedAt)} (revoked)`, state: "revoked", stateText: `Revoked · ${REVOCATION.ack} · ${minuteLabel(revokedAt)}` };
    }
    if (now >= Date.parse(g.expiry)) {
      return { ...base, access: range, state: "expired", stateText: `Expired ${dayLabel(g.expiry)}${g.events === 0 ? " · never used" : ""}` };
    }
    if (view.revocationRequested && g.id === REVOCATION.grantId) {
      return { ...base, access: range, state: "revocation_requested", stateText: "Revocation requested · not yet confirmed" };
    }
    return { ...base, access: range, state: "active", stateText: `Active · acknowledged ${rec?.ack ?? "— · no reference recorded"}${g.events === 0 ? " · unused" : ""}` };
  });
  for (const r of requests.filter((q) => q.snapshotId === BILLING.snapshotId)) {
    rows.push({ id: r.id, kind: "request", method: methodTitle(r.method), methodKey: r.method, recipients: r.requester, purpose: r.purpose, access: `Requested ${dayLabel(r.at)}`, state: "refused", stateText: `Refused · ${r.reason}`, events: null });
  }
  return rows;
}

export type GrantTally = { active: number; revocationRequested: number; refused: number; revoked: number; expired: number; grants: number; requests: number };
/** Active (including a revocation not yet confirmed) + revoked + expired = grants; refused = requests. */
export function grantTally(rows: readonly GrantRow[]): GrantTally {
  const n = (s: GrantRowState) => rows.filter((r) => r.state === s).length;
  return {
    active: n("active") + n("revocation_requested"), revocationRequested: n("revocation_requested"), refused: n("refused"),
    revoked: n("revoked"), expired: n("expired"), grants: rows.filter((r) => r.kind === "grant").length, requests: rows.filter((r) => r.kind === "request").length,
  };
}

export const GRANT_STATES = ["active", "confirm", "revoked", "pending", "expired", "refused", "retry", "notowner", "offline"] as const;
export type GrantStateKey = (typeof GRANT_STATES)[number];
export const selectGrantState = (param: string | string[] | undefined) => selectState(GRANT_STATES, param);

export type GrantStateCopy = {
  key: GrantStateKey; label: string; tone: "ok" | "info" | "warning" | "error"; title: string; text: string; task: string;
  context: string; view: GrantView; cta: { label: string; href: string } | null; tileNote?: string;
};
const grantsHref = (state?: GrantStateKey) => `/data/sharing/grants?dataset=${encodeURIComponent(READBACK_DATASET_KEY)}${state && state !== "active" ? `&state=${state}` : ""}`;
const GRANTS_CONTEXT = `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${SHARING_CONTEXT.policyLabel} · provider ${PROVIDER.id}`;
const [g44] = GRANTS;
const g44Names = g44.recipients.join(" and ");
const [run1, run2] = usedBy(BILLING.snapshotId);
const NO_CHANGE = `No access changed: ${REVOCATION.grantId} stays active.`;
export const GRANT_LINKS = {
  example: grantsHref,
  usage: READBACK_LINKS.usage,
  usageReview: `${READBACK_LINKS.usage}&state=review`,
  draft: `/data/sharing/grant?dataset=${encodeURIComponent(READBACK_DATASET_KEY)}&method=direct-read`,
  readback: readbackHref("match"),
  methodsTermsNo: "/data/sharing/methods?state=termsno",
  provider: SHARING_LINKS.provider,
} as const;

export const GRANT_STATE_COPY: Readonly<Record<GrantStateKey, GrantStateCopy>> = {
  active: {
    key: "active", label: "Active", tone: "ok", title: `Three grants are active on ${BILLING.snapshotId}`,
    text: "Each active grant shows the acknowledgement it rests on. One of them (GRT-0046) has not been used yet. Two requests were refused and stay listed with their reasons.",
    task: "You can still: review a revocation, read each refusal, or add another grant.",
    context: `${GRANTS_CONTEXT} · ${dayLabel(PROVIDER_READ_AT)}`, view: {}, cta: null,
  },
  confirm: {
    key: "confirm", label: "Revocation review", tone: "info", title: `Revoke ${REVOCATION.grantId}? Read what it affects first`,
    text: `Commit point. Revoking ends direct read for ${g44Names} from the next read. It does not delete ${run1} or ${run2} and does not change their numbers; under the recorded terms those two results then need review. It cannot be undone: giving access again is a new grant. It needs you, as provider, or the workspace owner.`,
    task: `You can still: cancel; nothing changes, and ${REVOCATION.grantId} stays active.`,
    context: `${GRANTS_CONTEXT} · ${REVOCATION.grantId} · revocation review`, view: {}, cta: null,
  },
  revoked: {
    key: "revoked", label: "Revoked", tone: "ok", title: `${REVOCATION.grantId} is revoked`,
    text: `Acknowledgement ${REVOCATION.ack} at ${minuteLabel(REVOCATION.at)}, by ${REVOCATION.by}. Direct read by ${g44Names} ended at that time. ${run1} and ${run2} are marked “needs review” and keep their bindings. The grant stays in this list as revoked; it is not removed.`,
    task: "You can still: see the two results that need review, or draft a new grant.",
    context: `${GRANTS_CONTEXT} · ${REVOCATION.grantId} revoked ${minuteLabel(REVOCATION.at)}`,
    view: { now: "2026-12-10T15:10:00Z", revoked: true }, cta: { label: "See downstream usage", href: `${READBACK_LINKS.usage}&state=review` },
  },
  pending: {
    key: "pending", label: "Revocation pending", tone: "info", title: "Revocation sent; waiting for the service",
    text: "No acknowledgement has arrived. The grant is shown as “revocation requested”, not as revoked, and reads may still be served until the service confirms.",
    task: "You can still: wait; check the grant state again.",
    context: `${GRANTS_CONTEXT} · ${REVOCATION.grantId} revocation requested`, view: { revocationRequested: true },
    cta: { label: "Show the revoked example", href: grantsHref("revoked") },
  },
  expired: {
    key: "expired", label: "Expired", tone: "warning", title: `GRT-0046 expired on ${dayLabel(GRANTS[2].expiry)}`,
    text: "The end date passed and the grant ended by itself; nobody revoked it. It was never used (0 recorded requests). An expired grant is not a revoked one: no result needs review because of it.",
    task: `You can still: create a new grant with a later end date, up to ${SHARING_CONTEXT.termsEnd}.`,
    context: `${GRANTS_CONTEXT} · as of ${dayLabel(EXPIRED_READ_AT)}`, view: { now: EXPIRED_READ_AT },
    cta: { label: "Draft a new grant", href: GRANT_LINKS.draft },
  },
  refused: {
    key: "refused", label: "Request refused", tone: "error", title: "REQ-0051 was refused: the terms do not permit export",
    text: `Tomás Vidal asked for a time-limited export. ${SHARING_CONTEXT.policyLabel} answers “Not permitted” for redistribution, so the request was refused without reaching you as a decision. The requester sees the same reason. No access changed: no grant was created, existing grants are as they were, and ${REVOCATION.grantId} stays active.`,
    task: "You can still: offer aggregate outputs instead, or record new terms as version 2.",
    context: `${GRANTS_CONTEXT} · REQ-0051 refused`, view: {}, cta: { label: "Compare what each method needs", href: GRANT_LINKS.methodsTermsNo },
  },
  retry: {
    key: "retry", label: "Retry after failure", tone: "warning", title: "The revocation could not be recorded",
    text: `The service answered with an error and recorded nothing. ${NO_CHANGE} Your choice is kept, and retrying sends the same revocation once.`,
    task: "You can still: retry, or cancel.",
    context: `${GRANTS_CONTEXT} · ${REVOCATION.grantId} is still active · no access changed`, view: {}, cta: null,
  },
  notowner: {
    key: "notowner", label: "Not yours to revoke", tone: "error", title: "You may not revoke this grant",
    text: `The grant belongs to a different provider, or your enrolment is not current. Nothing changed. ${NO_CHANGE}`,
    task: "You can still: read the grant; contact its provider.",
    context: `${PROVIDER.id} · ${PROJECT.id}`, view: {}, cta: { label: "Open your provider profile", href: SHARING_LINKS.provider },
  },
  offline: {
    key: "offline", label: "Offline", tone: "warning", title: "You are offline",
    text: "Grant states cannot be rechecked and no revocation can be sent. The list shows what was last read, with its time, marked “not rechecked”; a grant shown as active may since have expired.",
    task: "You can still: read each grant and what a revocation would affect; revoke when you are back online.",
    context: `Offline · ${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · grants last read ${minuteLabel(PROVIDER_READ_AT)} · not rechecked`,
    view: {}, cta: { label: "Retry", href: grantsHref("active") }, tileNote: "last read, not rechecked",
  },
};

export type Tile = { label: string; value: string };
/** The five summary tiles, drawn from the rows of the state; they always add up to the rows. */
export function grantTiles(key: GrantStateKey): Tile[] {
  const copy = GRANT_STATE_COPY[key];
  const t = grantTally(grantRows(copy.view));
  const results = usedBy(BILLING.snapshotId).length;
  const note = (n: number, s?: string) => (s ? `${n} · ${s}` : String(n));
  return [
    { label: "Active grants", value: key === "offline" ? note(t.active, copy.tileNote) : t.revocationRequested ? `${t.active} · ${t.revocationRequested} revocation requested` : String(t.active) },
    { label: "Refused requests", value: String(t.refused) },
    { label: "Revoked", value: key === "offline" ? note(t.revoked, "last read") : key === "pending" ? `${t.revoked} · awaiting acknowledgement` : String(t.revoked) },
    { label: "Expired", value: key === "offline" ? note(t.expired, "last read") : String(t.expired) },
    { label: "Results that used this version", value: t.revoked ? `${results} · need review` : String(results) },
  ];
}

/** "What revoking GRT-0044 affects": not state-scoped; figures come from the runway model. */
export function revocationEffects(): { result: string; used: string; completed: string; stays: string; needs: string }[] {
  const { bound, local } = resultFigures();
  return [
    ...bound.map((f) => ({
      result: `${f.id} ${f.label} (${f.growth} growth)`, used: `${BILLING.snapshotId} by direct read`, completed: dayLabel(LATEST_USAGE.at),
      stays: `Its binding and its numbers (${f.closingLabel} ${f.closing}; runway ${f.runway})`, needs: "Review, as the recorded terms require",
    })),
    { result: `${local.id} ${local.label} (${local.growth} growth)`, used: "Nothing from this dataset", completed: "Browser-local", stays: "Everything; it never read the dataset", needs: "Nothing" },
  ];
}

// ---------- G03-S16: how your data has been used (#100, #85, #101) ----------
//
// No usage-event ledger exists, so "Usage unavailable" is the true live state for every dataset. The counts below
// are labelled demo records for 2 Dec to 10 Dec 2026. Counts and "Unavailable" are distinct cell kinds, so an
// unknown count can never render as 0. No money is shown: payments, prices and payouts do not exist.

export type UsageCell = { kind: "count"; n: number } | { kind: "not_permitted"; refused: number } | { kind: "unavailable"; reason: "no service" | "not integrated" | "ledger unavailable" };
export type UsageRow = {
  id: string; kind: "grant" | "request" | "none"; method: string; recipient: string; cell: UsageCell;
  lastEvent: string; results: string; chartLabel: string | null;
};
export const USAGE_PERIOD = { from: "2026-12-02", to: "2026-12-10" } as const;
/** The dataset became available on this date, so no period may start earlier. */
export const USAGE_EARLIEST = BILLING.readBackOn ?? USAGE_PERIOD.from;

export function usageCellText(cell: UsageCell): string {
  if (cell.kind === "count") return String(cell.n);
  if (cell.kind === "not_permitted") return `Not permitted by the terms · ${cell.refused} ${cell.refused === 1 ? "request" : "requests"} refused`;
  return `Unavailable · ${cell.reason}`;
}

const noServiceRow = (key: SharingMethodKey, reason: "no service" | "not integrated"): UsageRow => ({
  id: "No grant can exist", kind: "none", method: methodTitle(key), recipient: "None", cell: { kind: "unavailable", reason }, lastEvent: "None", results: "None", chartLabel: null,
});
const shortTime = (iso: string) => minuteLabel(iso).replace(/ UTC$/, "");

/** Usage per grant and request in the demo period, then the methods for which no grant can exist. */
export function usageRows(grants: readonly Grant[] = GRANTS, requests: readonly SharingRequest[] = SHARING_REQUESTS): UsageRow[] {
  const results = usedBy(BILLING.snapshotId);
  const rows: UsageRow[] = grants.filter((g) => g.snapshotId === BILLING.snapshotId).map((g) => {
    const last = g.events > 0 ? GRANT_RECORDS[g.id]?.lastEventAt ?? null : null;
    const bound = g.method === "direct-read" && g.events > 0 ? results : [];
    return {
      id: g.id, kind: "grant", method: methodTitle(g.method), recipient: g.recipients.join(", "), cell: { kind: "count", n: g.events },
      lastEvent: last ? shortTime(last) : g.events > 0 ? "— · not recorded" : "No event yet",
      results: bound.length ? bound.join(", ") : g.events > 0 ? "None recorded" : "None",
      chartLabel: `${g.id} ${methodWord[g.method]}`,
    };
  });
  for (const r of requests.filter((q) => q.snapshotId === BILLING.snapshotId)) {
    rows.push({ id: r.id, kind: "request", method: methodTitle(r.method), recipient: r.requester, cell: { kind: "not_permitted", refused: 1 }, lastEvent: shortTime(r.at), results: "None", chartLabel: `${r.id} ${methodWord[r.method]}` });
  }
  rows.push(noServiceRow("query-only", "no service"), noServiceRow("proof", "not integrated"));
  return rows;
}

export type UsageTotals = { permitted: number; refused: number; recorded: number; grantsUsed: number; grants: number };
export function usageTotals(rows: readonly UsageRow[]): UsageTotals {
  const grantRowsOnly = rows.filter((r) => r.kind === "grant");
  const permitted = grantRowsOnly.reduce((s, r) => s + (r.cell.kind === "count" ? r.cell.n : 0), 0);
  const refused = rows.reduce((s, r) => s + (r.cell.kind === "not_permitted" ? r.cell.refused : 0), 0);
  return { permitted, refused, recorded: permitted + refused, grantsUsed: grantRowsOnly.filter((r) => r.cell.kind === "count" && r.cell.n > 0).length, grants: grantRowsOnly.length };
}

/** One bar pair per grant or request, from the same rows as the table; methods with no grant are not charted. */
export function chartSeries(rows: readonly UsageRow[]): { labels: string[]; permitted: number[]; refused: number[] } {
  const charted = rows.filter((r) => r.chartLabel !== null);
  return {
    labels: charted.map((r) => r.chartLabel!),
    permitted: charted.map((r) => (r.cell.kind === "count" ? r.cell.n : 0)),
    refused: charted.map((r) => (r.cell.kind === "not_permitted" ? r.cell.refused : 0)),
  };
}

const DAY_MS = 86_400_000;
/** Inclusive number of UTC days: 2 Dec to 10 Dec 2026 is 9 days. */
export function periodDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
}
export type ParsedDate = { ok: true; iso: string } | { ok: false; error: string };
/** A typed UTC date in YYYY-MM-DD that names a real calendar day (2027-02-30 is refused). */
export function parseUtcDate(text: string): ParsedDate {
  const value = text.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return { ok: false, error: "Enter the date as YYYY-MM-DD, for example 2026-12-02." };
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() + 1 !== Number(m[2]) || d.getUTCDate() !== Number(m[3])) {
    return { ok: false, error: `${value} is not a real date.` };
  }
  return { ok: true, iso: value };
}
export type PeriodCheck =
  | { kind: "covered"; days: number }
  | { kind: "uncovered"; days: number; from: string; to: string }
  | { kind: "error"; field: "from" | "to"; message: string };
/** Whether the demo usage records can answer for a period. Only the recorded period holds counts. */
export function checkPeriod(fromText: string, toText: string): PeriodCheck {
  const from = parseUtcDate(fromText);
  if (!from.ok) return { kind: "error", field: "from", message: from.error };
  const to = parseUtcDate(toText);
  if (!to.ok) return { kind: "error", field: "to", message: to.error };
  if (from.iso < USAGE_EARLIEST) return { kind: "error", field: "from", message: `The dataset became available on ${dayLabel(USAGE_EARLIEST)}, so the period cannot start earlier.` };
  if (to.iso < from.iso) return { kind: "error", field: "to", message: "The end date is before the start date." };
  const days = periodDays(from.iso, to.iso);
  return from.iso === USAGE_PERIOD.from && to.iso === USAGE_PERIOD.to ? { kind: "covered", days } : { kind: "uncovered", days, from: from.iso, to: to.iso };
}
export const periodLabelText = (from: string, to: string) => `${dayLabel(from).replace(/ \d{4}$/, "")} to ${dayLabel(to)}`;

export const USAGE_STATES = ["recorded", "zero", "unavailable", "notshared", "review", "stale", "offline", "adoption", "statement"] as const;
export type UsageStateKey = (typeof USAGE_STATES)[number];
export const selectUsageState = (param: string | string[] | undefined) => selectState(USAGE_STATES, param);

export type UsageState = {
  key: UsageStateKey; label: string; tone: "ok" | "info" | "warning" | "error"; title: string; text: string; task: string; context: string;
  /** Which rows the state shows: the recorded period, the zero example, or none. */
  rows: "recorded" | "zero" | null;
  /** The figures shown as tiles; built from the rows. */
  tiles: Tile[];
  cards: "plain" | "review" | null;
  cta: { label: string; href: string } | null;
};
const PERIOD_TEXT = periodLabelText(USAGE_PERIOD.from, USAGE_PERIOD.to);
const USAGE_CONTEXT = `${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · provider ${PROVIDER.id}`;
const EARNINGS: Tile = { label: "Earnings", value: "Not shown · payments not implemented" };
const usageHref = (state?: UsageStateKey) => `${READBACK_LINKS.usage}${state && state !== "recorded" ? `&state=${state}` : ""}`;
export const USAGE_LINKS = { example: usageHref, grants: READBACK_LINKS.grants, revoked: grantsHref("revoked"), provider: SHARING_LINKS.provider, rights: SHARING_LINKS.rights, marketData: "/data/market-data", readback: readbackHref("match") } as const;

/** The zero example: the same grants, with no event recorded in that period, and no request made. */
export const zeroUsageRows = () => usageRows(GRANTS.map((g) => ({ ...g, events: 0 })), []);

function usageStates(): Readonly<Record<UsageStateKey, UsageState>> {
  const t = usageTotals(usageRows());
  const z = usageTotals(zeroUsageRows());
  const results = usedBy(BILLING.snapshotId);
  const perGrant = usageRows().filter((r) => r.kind === "grant").map((r) => usageCellText(r.cell)).join(" + ");
  const counted = (suffix = ""): Tile[] => [
    { label: "Recorded events", value: `${t.recorded}${suffix}` },
    { label: "Permitted uses", value: `${t.permitted}${suffix}` },
    { label: "Refused requests", value: `${t.refused}${suffix}` },
    { label: "Results that used this version", value: String(results.length) },
    EARNINGS,
  ];
  const directReads = usageRows().find((r) => r.kind === "grant" && r.method === methodTitle("direct-read"));
  const aggregate = usageRows().filter((r) => r.kind === "grant" && r.method === methodTitle("aggregate"));
  const dr = directReads && directReads.cell.kind === "count" ? directReads.cell.n : 0;
  const ag = aggregate.reduce((s, r) => s + (r.cell.kind === "count" ? r.cell.n : 0), 0);
  return {
    recorded: {
      key: "recorded", label: "Usage recorded", tone: "ok", title: `${t.recorded} events are recorded for ${BILLING.snapshotId} in this period`,
      text: `${t.permitted} permitted uses (${dr} direct reads and ${ag} aggregate requests, with 0 on the unused grant) and ${t.refused} refused requests. Two authorized runs bound this version.`,
      task: "You can still: open a grant, review a revocation, or change the period.",
      context: `${USAGE_CONTEXT} · period ${PERIOD_TEXT} (UTC) · project ${PROJECT.id}`, rows: "recorded", tiles: counted(), cards: "plain",
      cta: { label: "Manage grants", href: USAGE_LINKS.grants },
    },
    zero: {
      key: "zero", label: "No use yet", tone: "info", title: "No use has been recorded in this period",
      text: "The version is shared and nobody has used it between the chosen dates. Every active grant reads 0. This is a real zero: the ledger answered and it is empty.",
      task: "You can still: widen the period, or check that the recipients know the grant exists.",
      context: `${USAGE_CONTEXT} · example period with no recorded use · project ${PROJECT.id}`, rows: "zero",
      tiles: [
        { label: "Recorded events", value: String(z.recorded) }, { label: "Permitted uses", value: String(z.permitted) },
        { label: "Refused requests", value: String(z.refused) }, { label: "Results that used this version in the period", value: "0" }, EARNINGS,
      ],
      cards: null, cta: { label: "Show the period with usage", href: usageHref("recorded") },
    },
    unavailable: {
      key: "unavailable", label: "Usage unavailable", tone: "warning", title: "Usage cannot be shown: the usage ledger is not available",
      text: "Usage could not be read, so no count is known and nothing reads 0.",
      task: "You can still: read your grants and the results that recorded a binding to this version.",
      context: `${USAGE_CONTEXT} · ${SHARING_CONTEXT.policyLabel} · usage ledger not available`, rows: null,
      tiles: [
        { label: "Recorded events", value: "Unavailable" }, { label: "Permitted uses", value: "Unavailable" }, { label: "Refused requests", value: "Unavailable" },
        { label: "Results that used this version", value: `${results.length} · from result bindings` }, EARNINGS,
      ],
      cards: "plain", cta: { label: "Manage grants", href: USAGE_LINKS.grants },
    },
    notshared: {
      key: "notshared", label: "Not shared", tone: "info", title: "This version has never been shared",
      text: `${BANK.snapshotId} ${BANK.name} has no recorded terms and no grant, so there is nothing to count. It reads “Not shared”, not a table of zeros.`,
      task: "You can still: record its terms and choose a sharing method.",
      context: `${BANK.id} ${BANK.name} · ${BANK.snapshotId} · provider ${PROVIDER.id} · no terms recorded · never shared`, rows: null,
      tiles: [{ label: "Sharing", value: "Not shared · no terms, no grant" }, { label: "Results that used this version", value: usedBy(BANK.snapshotId).length ? String(usedBy(BANK.snapshotId).length) : "None recorded" }, EARNINGS],
      cards: null, cta: { label: "Check its rights", href: USAGE_LINKS.rights },
    },
    review: {
      key: "review", label: "Results need review", tone: "warning", title: "Two results need review after a revocation",
      text: `${REVOCATION.grantId} was revoked on ${dayLabel(REVOCATION.at)} at ${minuteLabel(REVOCATION.at).slice(-9)}. ${results.join(" and ")} completed before that and keep their bindings and numbers; under the recorded terms they now need review. Who carries out that review has not been decided yet.`,
      task: "You can still: read both results; see the revocation receipt.",
      context: `${USAGE_CONTEXT.replace(` · provider ${PROVIDER.id}`, "")} · ${REVOCATION.grantId} revoked ${minuteLabel(REVOCATION.at)} · period ${PERIOD_TEXT} (UTC)`,
      rows: "recorded", tiles: counted(), cards: "review", cta: { label: "Open the revocation", href: USAGE_LINKS.revoked },
    },
    stale: {
      key: "stale", label: "Period not final", tone: "warning", title: "Today is not complete",
      text: `The period ends today, ${dayLabel(USAGE_PERIOD.to)}, and more events may arrive. The counts are marked “so far” and carry the time they were read.`,
      task: "You can still: use the counts as provisional; choose a period that ended earlier for final numbers.",
      context: `${USAGE_CONTEXT.replace(` · provider ${PROVIDER.id}`, "")} · period ${PERIOD_TEXT} (UTC) · counts so far, read ${minuteLabel(PROVIDER_READ_AT)}`,
      rows: "recorded", tiles: counted(" so far"), cards: "plain", cta: { label: "Show recorded usage", href: usageHref("recorded") },
    },
    offline: {
      key: "offline", label: "Offline", tone: "warning", title: "You are offline",
      text: "Usage cannot be refreshed. The last counts are shown with their read time and are not current.",
      task: "You can still: read them; retry when online.",
      context: `Offline · ${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · counts last read ${minuteLabel(PROVIDER_READ_AT)} · not refreshed`,
      rows: "recorded",
      tiles: [
        { label: "Recorded events", value: `${t.recorded} · last read ${minuteLabel(PROVIDER_READ_AT).slice(-9)}` },
        { label: "Permitted uses", value: `${t.permitted} · last read` }, { label: "Refused requests", value: `${t.refused} · last read` },
        { label: "Results that used this version", value: String(results.length) }, EARNINGS,
      ],
      cards: "plain", cta: { label: "Retry", href: usageHref("recorded") },
    },
    adoption: {
      key: "adoption", label: "Adoption for this period", tone: "info", title: `Adoption and coverage, ${PERIOD_TEXT}`,
      text: `For ${BILLING.name} ${BILLING.snapshotId} in this period: ${t.permitted} permitted uses through ${t.grantsUsed} of ${t.grants} grants (GRT-0046 is unused and reads 0), ${t.refused} refused requests, and ${results.length} results that used the version (${results.join(", ")}). These are the same usage records as the table below. No quality check is recorded for this version.`,
      task: "You can still: read usage by grant below, or open the statement for the same period.",
      context: `Provider ${PROVIDER.id} · ${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · ${SHARING_CONTEXT.policyLabel} · adoption ${PERIOD_TEXT} (UTC)`,
      rows: "recorded",
      tiles: [
        { label: "Permitted uses", value: String(t.permitted) }, { label: "Grants used", value: `${t.grantsUsed} of ${t.grants}` },
        { label: "Refused requests", value: String(t.refused) }, { label: "Results that used this version", value: String(results.length) },
        { label: "Quality checks", value: "Unavailable · none recorded" },
      ],
      cards: "plain", cta: { label: "Usage and revenue statement", href: usageHref("statement") },
    },
    statement: {
      key: "statement", label: "Usage and revenue statement", tone: "info", title: `Statement for ${PERIOD_TEXT}: usage only`,
      text: `The statement lists the same ${t.permitted} permitted uses per grant (${perGrant}). Rate, accrued and paid read “Unavailable” on every line, not 0.00: no agreement or approved price exists for this version and payments are not implemented. The period is open, so the statement is not final.`,
      task: "You can still: check the usage per grant, or go back to your provider profile.",
      context: `Provider ${PROVIDER.id} · ${BILLING.id} ${BILLING.name} · ${BILLING.snapshotId} · statement ${PERIOD_TEXT} (UTC) · open period · USD`,
      rows: "recorded",
      tiles: [
        { label: "Permitted uses", value: `${t.permitted} (${perGrant})` }, { label: "Rate", value: "Unavailable" },
        { label: "Accrued (USD)", value: "Unavailable" }, { label: "Paid (USD)", value: "Unavailable" }, { label: "Statement", value: "Open period · not final" },
      ],
      cards: null, cta: { label: "Back to your provider profile", href: USAGE_LINKS.provider },
    },
  };
}
export const USAGE: Readonly<Record<UsageStateKey, UsageState>> = usageStates();
