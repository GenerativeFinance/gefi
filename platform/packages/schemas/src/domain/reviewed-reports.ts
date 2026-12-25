/** Offline reference for #1552 and #1553: one frozen projection of reviewed figures, its readable page, CSV and JSON manifest,
 * and separate copies for each recipient. Nothing here is stored, sent or served. */
import { z } from "zod";
import { Digest, Id, Timestamp, bytesDigest, canonical, digest, immutable } from "./common";
import { downstreamUse, type DownstreamUse, type ReviewRecord } from "./review-decisions";
import { decimal, reportDocument } from "./reviewed-report-document";

const Currency = z.string().regex(/^[A-Z]{3}$/);
const Text = z.string().min(1).max(500).regex(/^[^\u0000-\u001f\u007f\p{Cs}]+$/u);
export const Figure = z.strictObject({
  id: Id, label: Text, runDigest: Digest, assumptionsDigest: Digest, sourceField: Id, formula: Text,
  currency: Currency, minor: z.string().regex(/^(0|-?[1-9][0-9]{0,29})$/).nullable(), omission: Text.nullable(),
  /** Number of people or parties behind the value, or null when it is the entity's own figure and describes nobody else. */
  contributors: z.number().int().positive().nullable(),
  /** Leaf figures this one adds up. Empty for a leaf. */
  components: z.array(Id), caveats: z.array(Text),
}).refine(f => (f.minor === null) === (f.omission !== null), "a missing value needs a reason, and only a missing value has one");
export type Figure = z.infer<typeof Figure>;

export const ReportDefinition = z.strictObject({
  id: Id, institutionId: Id, entityId: Id, audience: z.enum(["board", "investment_committee", "risk"]), templateRevision: Id,
  periodFrom: z.iso.date(), periodTo: z.iso.date(), cutoff: Timestamp, currency: Currency, minorDigits: z.number().int().min(0).max(6),
  sections: z.array(z.strictObject({ id: Id, title: Text, figureIds: z.array(Id).min(1), showTotal: z.boolean() })).min(1),
}).refine(d => d.periodFrom <= d.periodTo, "period is reversed");
export type ReportDefinition = z.infer<typeof ReportDefinition>;

export type ReportRow = { figureId: string; label: string; minor: string | null; omission: string | null; sourceField: string; formula: string; runDigest: string; caveats: string[] };
export type ReportSection = { id: string; title: string; rows: ReportRow[]; withheld: number; total: string | null; totalStatus: "complete" | "incomplete" | "withheld" | "not_shown" };
export type Projection = { definition: ReportDefinition; label: "DRAFT" | "REVIEWED"; sections: ReportSection[]; blocked: string[] };

const sum = (values: readonly string[]) => values.reduce((total, value) => total + BigInt(value), 0n).toString();
type ReviewedInput = { runDigest: string; assumptionsDigest: string };
/** The use allowed by the newest review of this run and these assumptions. If two share that revision, both must allow it. */
function currentUse(reviews: readonly ReviewRecord[], input: ReviewedInput, now: string): DownstreamUse | undefined {
  const matching = reviews.filter(r => r.subject.runDigest === input.runDigest && r.subject.assumptionsDigest === input.assumptionsDigest);
  const newest = Math.max(...matching.map(r => r.subject.revision));
  const uses = matching.filter(r => r.subject.revision === newest).map(r => downstreamUse(r, r.subjectDigest, now));
  return uses.find(use => !use.allowed) ?? uses[0];
}

function readFigures(input: unknown): Map<string, Figure> {
  const figures = z.array(Figure).parse(input);
  const byId = new Map(figures.map(f => [f.id, f]));
  if (byId.size !== figures.length) throw new Error("figure_duplicate");
  for (const figure of figures) {
    if (!figure.components.length) continue;
    const parts = figure.components.map(id => byId.get(id));
    if (new Set(figure.components).size !== parts.length || parts.some(p => !p || p.components.length > 0)) throw new Error("component_invalid");
    // Without this, a total of a few people's values could skip the minimum count by being called the entity's own.
    if (figure.contributors === null && parts.some(p => p!.contributors !== null)) throw new Error("own_figure_has_contributors");
    // Nobody can be behind the total without being behind a part, so a higher count would only defeat the minimum.
    if (figure.contributors !== null && parts.some(p => p!.contributors !== null) && figure.contributors > parts.reduce((n, p) => n + (p!.contributors ?? 0), 0)) throw new Error("contributors_exceed_parts");
    if (figure.minor !== null && (parts.some(p => p!.minor === null || p!.currency !== figure.currency) || sum(parts.map(p => p!.minor!)) !== figure.minor)) throw new Error("component_sum_mismatch");
  }
  return byId;
}

/** Freeze what the report says. Anything that prevents release is listed, and the projection stays a draft. */
export function buildProjection(input: unknown, figureInput: unknown, reviews: readonly ReviewRecord[], now: string): Projection {
  const definition = ReportDefinition.parse(input);
  const figures = readFigures(figureInput);
  if (new Set(definition.sections.map(s => s.id)).size !== definition.sections.length) throw new Error("section_duplicate");
  const blocked = new Set<string>();
  const sections = definition.sections.map((section): ReportSection => {
    if (new Set(section.figureIds).size !== section.figureIds.length) throw new Error("figure_repeated");
    const chosen = section.figureIds.map(id => { const f = figures.get(id); if (!f) throw new Error("figure_unknown"); return f; });
    // A total that adds an aggregate to its own part, or two aggregates that share a part, would count the part twice.
    const added = chosen.flatMap(f => f.components.length ? f.components : [f.id]);
    if (section.showTotal && new Set(added).size !== added.length) throw new Error("total_double_counts");
    for (const figure of chosen) {
      if (figure.currency !== definition.currency) blocked.add(`currency_mismatch:${figure.id}`);
      const use = currentUse(reviews, figure, now);
      if (!use) blocked.add(reviews.some(r => r.subject.runDigest === figure.runDigest) ? `assumptions_changed:${figure.id}` : `run_not_reviewed:${figure.id}`);
      else if (!use.allowed) blocked.add(`run_${use.status}:${figure.id}`);
    }
    const complete = chosen.every(f => f.minor !== null && f.currency === definition.currency);
    return { id: section.id, title: section.title, withheld: 0,
      // A row has no currency of its own, so an amount in another currency would read as the report's.
      rows: chosen.map(f => ({ figureId: f.id, label: f.label, ...(f.currency === definition.currency ? { minor: f.minor, omission: f.omission } : { minor: null, omission: `The source is in ${f.currency}` }), sourceField: f.sourceField, formula: f.formula, runDigest: f.runDigest, caveats: f.caveats })),
      total: section.showTotal && complete ? sum(chosen.map(f => f.minor!)) : null,
      totalStatus: !section.showTotal ? "not_shown" : complete ? "complete" : "incomplete" };
  });
  return immutable({ definition, label: blocked.size ? "DRAFT" : "REVIEWED", sections, blocked: [...blocked].sort() }) as Projection;
}

/** Text that a spreadsheet would run as a formula is prefixed, then quoted. Amounts are validated numbers and stay as they are. */
const textCell = (value: string) => `"${(/^[\s]*[=+\-@]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;
const header = ["section", "row", "label", "amount", "currency", "status", "source_field", "run_digest", "caveats"].join(",");

function csv(projection: Projection): string {
  const { definition: d } = projection;
  const lines = [header];
  for (const s of projection.sections) {
    const row = (kind: string, label: string, minor: string | null, status: string, source = "", run = "", caveats = "") =>
      lines.push([textCell(s.id), kind, textCell(label), minor === null ? "" : decimal(minor, d.minorDigits), d.currency, textCell(status), textCell(source), run, textCell(caveats)].join(","));
    for (const r of s.rows) row("figure", r.label, r.minor, r.omission === null ? "reported" : `omitted: ${r.omission}`, r.sourceField, r.runDigest, r.caveats.join("; "));
    if (s.withheld) row("withheld", "Withheld", null, `${s.withheld} withheld`);
    if (s.totalStatus !== "not_shown") row("total", s.title, s.total, s.totalStatus);
  }
  return `${lines.join("\r\n")}\r\n`;
}

export type ReportFile = { path: string; bytes: Uint8Array };
export type ReportPackage = { files: ReportFile[]; manifestDigest: string };
const encode = (text: string) => new TextEncoder().encode(text);
const Manifest = z.strictObject({ format: z.literal("gefi-reviewed-report-v1"), label: z.enum(["DRAFT", "REVIEWED"]), audience: Id, templateRevision: Id,
  recipientId: Id.nullable(), projectionDigest: Digest, files: z.array(z.strictObject({ path: z.string(), sha256: Digest })) });

/** All files come from the same projection. File names never contain a label or a recipient's name. */
export async function renderPackage(projection: Projection, recipientId: string | null = null): Promise<ReportPackage> {
  const content: ReportFile[] = [{ path: "projection.json", bytes: encode(canonical(projection)) }, { path: "tables.csv", bytes: encode(csv(projection)) }, { path: "report.html", bytes: encode(reportDocument(projection)) }];
  const manifest = Manifest.parse({ format: "gefi-reviewed-report-v1", label: projection.label, audience: projection.definition.audience,
    templateRevision: projection.definition.templateRevision, recipientId, projectionDigest: await digest("report-projection", projection),
    files: await Promise.all(content.map(async f => ({ path: f.path, sha256: await bytesDigest(f.bytes) }))) });
  const bytes = encode(canonical(manifest));
  return { files: [...content, { path: "manifest.json", bytes }], manifestDigest: await bytesDigest(bytes) };
}

/** Reopen saved files using only the digest recorded at issue. An empty list means the package is intact. */
export async function verifyPackage(files: readonly ReportFile[], expected: { manifestDigest: string; audience: string }): Promise<string[]> {
  const byPath = new Map(files.map(f => [f.path, f.bytes]));
  if (byPath.size !== files.length) return ["file_duplicate"];
  const raw = byPath.get("manifest.json");
  if (!raw) return ["manifest_missing"];
  if (await bytesDigest(raw) !== expected.manifestDigest) return ["manifest_changed"];
  const manifest = Manifest.parse(JSON.parse(new TextDecoder().decode(raw)));
  const problems: string[] = [];
  if (manifest.audience !== expected.audience) problems.push("audience_changed");
  for (const entry of manifest.files) {
    const bytes = byPath.get(entry.path);
    if (!bytes) problems.push(`file_missing:${entry.path}`);
    else if (await bytesDigest(bytes) !== entry.sha256) problems.push(`file_changed:${entry.path}`);
  }
  for (const path of byPath.keys()) if (path !== "manifest.json" && !manifest.files.some(f => f.path === path)) problems.push(`file_unlisted:${path}`);
  if (problems.length) return problems.sort();
  const projection = JSON.parse(new TextDecoder().decode(byPath.get("projection.json"))) as Projection;
  if (await digest("report-projection", projection) !== manifest.projectionDigest) problems.push("projection_mismatch");
  if (csv(projection) !== new TextDecoder().decode(byPath.get("tables.csv"))) problems.push("tables_disagree");
  if (reportDocument(projection) !== new TextDecoder().decode(byPath.get("report.html"))) problems.push("document_disagrees");
  return problems;
}

export const DisclosurePolicy = z.strictObject({
  revision: Id, recipientId: Id, audience: Id, purpose: Id, expiresAt: Timestamp,
  allowedFigureIds: z.array(Id), minimumContributors: z.number().int().min(2),
});
export type DisclosurePolicy = z.infer<typeof DisclosurePolicy>;

/** Tells whether a vector is a combination of `known`. Exact integers. */
function spanOf(known: readonly bigint[][]) {
  const pivots: { column: number; row: bigint[] }[] = [];
  const reduce = (input: readonly bigint[]) => {
    let row = [...input];
    for (const { column, row: pivot } of pivots) {
      if (row[column] === 0n) continue;
      const a = pivot[column]!, b = row[column]!;
      row = row.map((value, i) => value * a - pivot[i]! * b);
    }
    return row;
  };
  for (const vector of known) { const row = reduce(vector); const column = row.findIndex(v => v !== 0n); if (column >= 0) pivots.push({ column, row }); }
  return { rank: pivots.length, holds: (target: readonly bigint[]) => reduce(target).every(v => v === 0n) };
}

const mostGroups = 5_000;
/** Leaves with fewer people than the minimum whose sum or difference the shown figures give away, even if nobody declared that sum.
 * People are added across leaves, so a person counted in two of them counts twice. `null` when there are too many groups to check. */
function smallGroup(shown: readonly bigint[][], leaves: readonly Figure[], minimum: number): string[] | null {
  // Leaves that appear in the same shown figures cannot be told apart, so they are one unit.
  const units = new Map<string, number[]>();
  leaves.forEach((_, i) => { const key = shown.map(v => v[i]).join(); if (key.includes("1")) units.set(key, [...(units.get(key) ?? []), i]); });
  const people = (unit: readonly number[]) => unit.reduce((n, i) => n + (leaves[i]!.contributors ?? 0), 0);
  // The entity's own figures describe nobody, so mixing them into a group's sum is no protection.
  const own = [...units.values()].filter(u => people(u) === 0).flat();
  const small = [...units.values()].filter(u => people(u) > 0 && people(u) < minimum);
  const rank = (columns: (i: number) => boolean) => spanOf(shown.map(v => v.map((x, i) => columns(i) ? x : 0n))).rank;
  let groups: { members: number[]; people: number; next: number }[] = [{ members: [], people: 0, next: 0 }];
  for (let tried = 0; groups.length;) {
    const larger: typeof groups = [];
    for (const g of groups) for (let u = g.next; u < small.length; u++) {
      const members = [...g.members, ...small[u]!], count = g.people + people(small[u]!);
      if (count >= minimum) continue;
      if (++tried > mostGroups) return null;
      // Something the recipient can work out involves these leaves and no other person's.
      const outside = (i: number) => !members.includes(i) && !own.includes(i);
      if (rank(i => outside(i) || members.includes(i)) > rank(outside)) return members.map(i => leaves[i]!.id);
      larger.push({ members, people: count, next: u + 1 });
    }
    groups = larger;
  }
  return [];
}

export type CopyResult = { status: "prepared"; projection: Projection; package: ReportPackage; copyDigest: string; policy: DisclosurePolicy; /** What each shown row was reviewed as. */ reviewed: ReviewedInput[] } | { status: "refused"; reason: string; /** For the preparer, who may see every figure: what the shown ones would give away. */ figureIds?: string[] };

/** A new projection for one recipient. Withheld rows leave only a count; their labels, runs and caveats are not in it.
 * `alreadyShown` names the figures this recipient has from earlier copies, so two copies cannot give away together what one may not. */
export async function prepareCopy(source: Projection, figureInput: unknown, policyInput: unknown, now: string, alreadyShown: readonly string[] = []): Promise<CopyResult> {
  const policy = DisclosurePolicy.parse(policyInput);
  const figures = readFigures(figureInput);
  if (source.label !== "REVIEWED") return { status: "refused", reason: "source_not_reviewed" };
  if (policy.audience !== source.definition.audience) return { status: "refused", reason: "audience_mismatch" };
  if (Date.parse(Timestamp.parse(now)) >= Date.parse(policy.expiresAt)) return { status: "refused", reason: "policy_expired" };
  const allowed = (id: string) => {
    const count = figures.get(id)!.contributors;
    return policy.allowedFigureIds.includes(id) && (count === null || count >= policy.minimumContributors);
  };
  const present = [...new Set(source.sections.flatMap(s => s.rows.map(r => r.figureId)))];
  if (present.some(id => !figures.has(id))) return { status: "refused", reason: "figure_unknown" };
  const sections = source.sections.map((s): ReportSection => {
    const rows = s.rows.filter(r => allowed(r.figureId));
    const withheld = s.rows.length - rows.length;
    return { ...s, rows, withheld, ...(withheld && s.totalStatus !== "not_shown" ? { total: null, totalStatus: "withheld" as const } : {}) };
  });
  const leafFigures = [...figures.values()].filter(f => !f.components.length), leaves = leafFigures.map(f => f.id);
  const vector = (id: string) => { const parts = figures.get(id)!.components; const own = new Set(parts.length ? parts : [id]); return leaves.map(leaf => own.has(leaf) ? 1n : 0n); };
  // What the recipient holds once this copy is opened.
  const has = [...new Set([...present.filter(allowed), ...alreadyShown.filter(id => figures.has(id))])].filter(id => figures.get(id)!.minor !== null), shown = has.map(vector);
  // Every figure the recipient may not see counts, including one the report never listed.
  const span = spanOf(shown), revealed = [...figures.keys()].filter(id => !allowed(id) && !has.includes(id) && span.holds(vector(id)));
  if (revealed.length) return { status: "refused", reason: "withheld_value_derivable", figureIds: revealed };
  const group = smallGroup(shown, leafFigures, policy.minimumContributors);
  if (group === null) return { status: "refused", reason: "too_many_groups_to_check" };
  if (group.length) return { status: "refused", reason: "withheld_value_derivable", figureIds: group };
  // The definition lists figure ids too, so it is rebuilt from what is shown.
  const definition = { ...source.definition, sections: source.definition.sections.map((s, i) => ({ ...s, figureIds: sections[i]!.rows.map(r => r.figureId) })) };
  const projection = immutable({ ...source, definition, sections }) as Projection;
  const rendered = await renderPackage(projection, policy.recipientId);
  const reviewed = sections.flatMap(s => s.rows.map(r => figures.get(r.figureId)!)).map(f => ({ runDigest: f.runDigest, assumptionsDigest: f.assumptionsDigest }));
  return { status: "prepared", projection, package: rendered, policy, reviewed, copyDigest: await digest("report-copy", { manifestDigest: rendered.manifestDigest, policy }) };
}

export type CopyGrant = { grantId: string; copyDigest: string; recipientId: string; purpose: string; expiresAt: string; revokedAt: string | null; supersededAt: string | null; reviewSubjectDigest: string };
export type AccessLog = { grantId: string; at: string; outcome: string };
const allowedNow = (review: ReviewRecord, copyDigest: string, now: string) => review.subject.runDigest === copyDigest && downstreamUse(review, review.subjectDigest, now).allowed;

/** Release needs an approved review whose subject is this exact copy. The preparer cannot be that reviewer. */
export function grantCopy(copy: Extract<CopyResult, { status: "prepared" }>, review: ReviewRecord, grantId: string, now: string): CopyGrant {
  if (!allowedNow(review, copy.copyDigest, now)) throw new Error("copy_not_approved");
  if (Date.parse(now) >= Date.parse(copy.policy.expiresAt)) throw new Error("policy_expired");
  return { grantId: Id.parse(grantId), copyDigest: copy.copyDigest, recipientId: copy.policy.recipientId, purpose: copy.policy.purpose,
    expiresAt: copy.policy.expiresAt, revokedAt: null, supersededAt: null, reviewSubjectDigest: review.subjectDigest };
}

/** Everything is checked again on each read. `sourcePermitted` must be the current source decision (#1537), not a saved one. */
export function readCopy(copy: Extract<CopyResult, { status: "prepared" }>, grant: CopyGrant, request: { recipientId: string; purpose: string; now: string },
  current: { copyReview: ReviewRecord; sourceReviews: readonly ReviewRecord[]; sourcePermitted: boolean }): { files: ReportFile[] | null; log: AccessLog } {
  const { now } = request;
  const at = Date.parse(Timestamp.parse(now));
  const outcome = grant.copyDigest !== copy.copyDigest ? "copy_mismatch"
    : request.recipientId !== grant.recipientId ? "recipient_mismatch" : request.purpose !== grant.purpose ? "purpose_mismatch"
    : at >= Date.parse(grant.expiresAt) ? "expired" : grant.revokedAt !== null && at >= Date.parse(grant.revokedAt) ? "revoked"
    : grant.supersededAt !== null && at >= Date.parse(grant.supersededAt) ? "superseded" : !current.sourcePermitted ? "source_not_permitted"
    : current.copyReview.subjectDigest !== grant.reviewSubjectDigest || !allowedNow(current.copyReview, copy.copyDigest, now) ? "copy_approval_lapsed"
    : !copy.reviewed.every(input => currentUse(current.sourceReviews, input, now)?.allowed) ? "run_approval_lapsed" : "served";
  return { files: outcome === "served" ? copy.package.files : null, log: { grantId: grant.grantId, at: now, outcome } };
}

/** Recipients who already hold a copy. Revocation cannot reach those files, so each one needs a correction notice. */
export function correctionRecipients(grants: readonly CopyGrant[], log: readonly AccessLog[], copyDigest: string) {
  return grants.filter(g => g.copyDigest === copyDigest).map(g => {
    const served = log.filter(l => l.grantId === g.grantId && l.outcome === "served").map(l => l.at).sort((a, b) => Date.parse(a) - Date.parse(b));
    return { recipientId: g.recipientId, copiesOutsideControl: served.length, firstServedAt: served[0] ?? null };
  }).filter(r => r.copiesOutsideControl > 0);
}
