import { Dataset, DataUse, type DataPolicy } from "@gefi/schemas/domain/datasets";

type MetadataProposal = Readonly<{
  fields: readonly Readonly<Dataset["fields"][number]>[];
  artifactOrigin: string;
  storageBoundary: Dataset["storageBoundary"];
  publicationTime: string;
  requestedPurpose: DataPolicy["permittedUses"][number];
  /** Local proposal only: the shared Dataset contract has no field-level sensitivity. */
  sensitiveFields: readonly Readonly<SensitiveMarking>[];
}>;

/**
 * Sensitive-field marking for a local metadata draft (#100). The shared
 * `Dataset.fields` entry is strict `{name, type, unit}` and feeds the schema
 * digest, so a marking stays in the draft's proposal and is never sent.
 */
export const sensitiveCategories = ["personal_identifier", "contact_detail", "financial_account", "precise_location", "other_sensitive"] as const;
export type SensitiveCategory = (typeof sensitiveCategories)[number];
export type SensitiveMarking = { name: string; category: SensitiveCategory };
export const sensitiveCategoryLabels: Record<SensitiveCategory, string> = {
  personal_identifier: "Personal identifier",
  contact_detail: "Contact detail",
  financial_account: "Financial account",
  precise_location: "Precise location",
  other_sensitive: "Other sensitive value",
};

export type SchemaRow =
  | { index: number; text: string; status: "field"; name: string; type: string; unit: string }
  | { index: number; text: string; status: "empty" }
  | { index: number; text: string; status: "malformed" }
  | { index: number; text: string; status: "duplicate"; name: string; firstIndex: number };

/** One row per comma-separated entry of the typed-schema input, in order. */
export function schemaRows(columns: string): SchemaRow[] {
  // Same bounds as the draft validation: an over-long schema is rejected there, not truncated here.
  if (typeof columns !== "string" || !columns.trim() || columns.length > 256) return [];
  const seen = new Map<string, number>();
  return columns.split(",").map((text, index): SchemaRow => {
    if (!text.trim()) return { index, text, status: "empty" };
    const parts = text.split(":").map((part) => part.trim());
    const field = Dataset.shape.fields.element.safeParse(
      parts.length === 3 ? { name: parts[0], type: parts[1], unit: parts[2] } : null,
    );
    if (!field.success) return { index, text, status: "malformed" };
    const first = seen.get(field.data.name);
    if (first !== undefined) return { index, text, status: "duplicate", name: field.data.name, firstIndex: first };
    seen.set(field.data.name, index);
    return { index, text, status: "field", ...field.data };
  });
}

/**
 * Keep markings whose field still exists after a schema edit; report the
 * names whose marking was dropped because the field was removed or renamed.
 */
export function reconcileMarkings<C extends string>(markings: Readonly<Record<string, C>>, rows: readonly SchemaRow[]) {
  const present = new Set(rows.flatMap((row) => (row.status === "field" ? [row.name] : [])));
  const kept: Record<string, C> = {};
  const dropped: string[] = [];
  for (const [name, category] of Object.entries(markings))
    if (present.has(name)) kept[name] = category;
    else dropped.push(name);
  return { kept, dropped };
}

export const proposalPurposes = DataUse.options;
export const proposalStorageBoundaries = Dataset.shape.storageBoundary.options;

export type DatasetVersion = Readonly<{
  id: string;
  version: number;
  name: string;
  owner: string;
  currency: "USD" | "EUR";
  columns: readonly string[];
  eventTime: string;
  availableTime: string;
  connection:
    "fixture_ready" | "fixture_stale" | "fixture_offline" | "not_connected";
  purpose: "credit_research_training" | "research_only" | "pending_review";
  rights: "fixture_permission" | "missing_consent" | "unreviewed";
  source: "demo_fixture" | "local_metadata_draft";
  location: string;
  license: string;
  proposal?: MetadataProposal;
  /** Set for a catalogue version kept only to reproduce earlier results. */
  supersededBy?: string;
}>;
export const DATASETS: readonly DatasetVersion[] = [
  {
    id: "DS-0102",
    version: 3,
    name: "SME repayment ledger",
    owner: "Harbor Credit Union (demo)",
    currency: "USD",
    columns: ["amount", "loan_status_12m"],
    eventTime: "2026-11-17T00:00:00Z",
    availableTime: "2026-11-18T00:00:00Z",
    connection: "fixture_ready",
    purpose: "credit_research_training",
    rights: "fixture_permission",
    source: "demo_fixture",
    location: "Participant-local (design intent)",
    license: "LIC-D-0102 · fixture, compute-only",
  },
  {
    id: "DS-0108",
    version: 5,
    name: "Fjord SME loan book",
    owner: "Fjord Savings Bank (demo)",
    currency: "USD",
    columns: ["amount", "loan_status_12m"],
    eventTime: "2026-11-28T00:00:00Z",
    availableTime: "2026-11-28T01:00:00Z",
    connection: "fixture_stale",
    purpose: "research_only",
    rights: "fixture_permission",
    source: "demo_fixture",
    location: "Hosted connector (fixture)",
    license: "Compute-only research fixture; training permission unconfirmed",
  },
  {
    id: "DS-0111",
    version: 2,
    name: "Lakeside co-op loans",
    owner: "Lakeside Co-op (demo)",
    currency: "EUR",
    columns: ["amount"],
    eventTime: "2026-11-25T00:00:00Z",
    availableTime: "2026-11-26T00:00:00Z",
    connection: "fixture_ready",
    purpose: "research_only",
    rights: "fixture_permission",
    source: "demo_fixture",
    location: "Participant-local (design intent)",
    license: "Research fixture; training permission unconfirmed",
  },
  {
    id: "DS-0115",
    version: 1,
    name: "Meridian SME ledger",
    owner: "Meridian Lending (demo)",
    currency: "USD",
    columns: ["amount", "loan_status_12m"],
    eventTime: "2026-11-29T00:00:00Z",
    availableTime: "2026-11-30T00:00:00Z",
    connection: "fixture_offline",
    purpose: "research_only",
    rights: "missing_consent",
    source: "demo_fixture",
    location: "Offline connector (fixture)",
    license: "Consent record missing",
  },
];
export function datasetKey(dataset: DatasetVersion) {
  return `${dataset.id}@${dataset.version}`;
}
export function datasetPreflight(
  dataset: DatasetVersion,
  proofRequired = false,
) {
  const reasons: string[] = [];
  if (dataset.supersededBy)
    reasons.push(
      `Stale version: superseded by ${dataset.supersededBy.replace("@", " v")}; it is kept only to reproduce earlier results.`,
    );
  if (dataset.currency !== "USD")
    reasons.push(
      "Currency mismatch: prototype classifier expects USD; no conversion was applied.",
    );
  if (!dataset.columns.includes("loan_status_12m"))
    reasons.push("Schema mismatch: loan_status_12m is missing.");
  if (dataset.purpose !== "credit_research_training")
    reasons.push("Training purpose is not approved in this metadata.");
  if (dataset.rights !== "fixture_permission")
    reasons.push(
      "Consent or rights review is missing; a metadata draft grants no access.",
    );
  if (dataset.connection !== "fixture_ready")
    reasons.push(
      `Connection is ${dataset.connection.replaceAll("_", " ")}; readiness is not established.`,
    );
  if (proofRequired)
    reasons.push(
      "MDL-0012 training is not supported by the standalone bounded proof relation.",
    );
  return {
    metadataCompatible: reasons.length === 0,
    reasons,
    execution: "unavailable" as const,
  };
}
export type MetadataDraftInput = {
  name: string;
  owner: string;
  currency: string;
  columns: string;
  eventTime: string;
  availableTime: string;
  publicationTime: string;
  artifactOrigin: string;
  storageBoundary: string;
  requestedPurpose: string;
  location: string;
  license: string;
};
export function createMetadataDraft(
  input: MetadataDraftInput,
  markings: Readonly<Record<string, string>> = {},
):
  | { ok: true; dataset: DatasetVersion }
  | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  for (const key of [
    "name",
    "owner",
    "artifactOrigin",
    "location",
    "license",
  ] as const)
    if (typeof input[key] !== "string" || !input[key].trim() || input[key].length > 256)
      errors[key] =
        "Enter between 1 and 256 characters; do not include credentials or raw records.";
  if (!["USD", "EUR"].includes(input.currency))
    errors.currency = "Choose a supported metadata currency.";
  for (const key of ["eventTime", "availableTime", "publicationTime"] as const)
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(input[key]) ||
      !Number.isFinite(Date.parse(input[key])) ||
      new Date(input[key]).toISOString().replace(".000Z", "Z") !== input[key]
    )
      errors[key] =
        "Use an ISO UTC timestamp, for example 2026-11-30T00:00:00Z.";
  if (Date.parse(input.availableTime) < Date.parse(input.eventTime))
    errors.availableTime =
      "Availability cannot precede the event time in this metadata example.";
  if (!errors.publicationTime && !errors.availableTime && Date.parse(input.publicationTime) < Date.parse(input.availableTime))
    errors.publicationTime = "Proposed publication cannot precede source availability.";
  const rawFields = typeof input.columns === "string" && input.columns.length <= 256
    ? input.columns.split(",") : [];
  const fields = Dataset.shape.fields.safeParse(rawFields.map((entry) => {
    const parts = entry.split(":").map((part) => part.trim());
    const [name, type, unit] = parts;
    return parts.length === 3 ? { name, type, unit } : null;
  }));
  if (!fields.success || rawFields.length > 32 ||
      new Set(fields.data.map((field) => field.name)).size !== rawFields.length)
    errors.columns = "Enter up to 32 unique fields as name:type:unit. Supported types are number, string, boolean and timestamp.";
  const storageBoundary = Dataset.shape.storageBoundary.safeParse(input.storageBoundary);
  if (!storageBoundary.success) errors.storageBoundary = "Choose where the proposed source would be stored.";
  const requestedPurpose = DataUse.safeParse(input.requestedPurpose);
  if (!requestedPurpose.success) errors.requestedPurpose = "Choose a proposed use for review.";
  const marked = Object.entries(markings);
  if (fields.success && marked.length) {
    const names = new Set(fields.data.map((field) => field.name));
    if (marked.length > 32 || marked.some(([name, category]) =>
      !names.has(name) || !(sensitiveCategories as readonly string[]).includes(category)))
      errors.sensitiveFields = "Each sensitive marking must name a field in this schema and a listed category.";
  }
  if (Object.keys(errors).length || !fields.success || !storageBoundary.success || !requestedPurpose.success) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    dataset: Object.freeze({
      id: `LOCAL-DATA-${crypto.randomUUID()}`,
      version: 1,
      name: input.name.trim(),
      owner: input.owner.trim(),
      currency: input.currency as "USD" | "EUR",
      columns: Object.freeze(fields.data.map((field) => field.name)),
      eventTime: input.eventTime,
      availableTime: input.availableTime,
      location: input.location.trim(),
      license: input.license.trim(),
      connection: "not_connected",
      purpose: "pending_review",
      rights: "unreviewed",
      source: "local_metadata_draft",
      proposal: Object.freeze({
        fields: Object.freeze(fields.data.map((field) => Object.freeze(field))),
        artifactOrigin: input.artifactOrigin.trim(),
        storageBoundary: storageBoundary.data,
        publicationTime: input.publicationTime,
        requestedPurpose: requestedPurpose.data,
        // In schema order, so the same marking always yields the same draft identity.
        sensitiveFields: Object.freeze(fields.data.flatMap((field) =>
          markings[field.name] ? [Object.freeze({ name: field.name, category: markings[field.name] as SensitiveCategory })] : [])),
      }),
    }),
  };
}
/** Structural inspection only. Client input never establishes a verification result. */
export function inspectEvidence(
  text: string,
  expectedRun = "FR-118",
): {
  kind: "malformed" | "mismatched" | "verifier_unavailable";
  message: string;
} {
  if (new TextEncoder().encode(text).length > 65536)
    return {
      kind: "malformed",
      message: "Envelope exceeds the 64 KiB inspection limit.",
    };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {
      kind: "malformed",
      message: "Enter a valid JSON metadata envelope. No verifier was called.",
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    return {
      kind: "malformed",
      message: "An evidence envelope must be a JSON object.",
    };
  const data = value as Record<string, unknown>;
  if (
    typeof data.runId !== "string" ||
    typeof data.modelId !== "string" ||
    typeof data.modelVersion !== "string" ||
    typeof data.statementId !== "string"
  )
    return {
      kind: "malformed",
      message: "Missing runId, modelId, modelVersion or statementId.",
    };
  if (
    data.runId !== expectedRun ||
    data.modelId !== "MDL-0012" ||
    data.modelVersion !== "0.5"
  )
    return {
      kind: "mismatched",
      message:
        "Run/model/version mismatch. Evidence was not carried to another context.",
    };
  return {
    kind: "verifier_unavailable",
    message:
      "Metadata parsed and context matched only. No authenticated artifact or supported verifier is connected; a supplied verified/status field cannot establish proof validity.",
  };
}

export function metadataIdentity(dataset: DatasetVersion) {
  return JSON.stringify([
    dataset.name,
    dataset.owner,
    dataset.currency,
    dataset.columns,
    dataset.eventTime,
    dataset.availableTime,
    dataset.location,
    dataset.license,
    dataset.proposal,
  ]);
}
