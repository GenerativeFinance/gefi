/**
 * #1541: filter the catalogue by the evidence the model evidence register records, and keep the filters when a reader
 * opens a model and comes back. Rows join by slug only, never by number. Labels are the #1289 contract's own; the
 * options and counts are computed from the register rows, so nothing here is typed by hand.
 */
import { CI_EVIDENCE_STATES, statusMapping, type CiEvidenceState } from "@gefi/schemas";
import { countBy, describeCatalogueQuery, filterInventory, findEntry, type CatalogueQuery, type InventoryEntry } from "../site/inventory.ts";
import { MODEL_EVIDENCE_REGISTER } from "../site/model-evidence.ts";
import { definitions, families, filterDefinitions } from "./catalogue.ts";
import { MODEL_AVAILABILITY, modelAvailability, type ModelAvailability } from "./model-results.ts";

const stateBySlug = new Map(MODEL_EVIDENCE_REGISTER.models.map((row) => [row.slug, row.evidenceState as CiEvidenceState]));

/** The register's evidence state for a catalogue slug; null when the register has no row for it. */
export const evidenceStateOf = (slug: string): CiEvidenceState | null => stateBySlug.get(slug) ?? null;

export const evidenceStateLabel = (state: CiEvidenceState) => statusMapping("ci_evidence_state", state).label;

/** The evidence states the register uses today, in contract order. */
export const EVIDENCE_FILTERS: readonly CiEvidenceState[] =
  CI_EVIDENCE_STATES.filter((state) => MODEL_EVIDENCE_REGISTER.models.some((row) => row.evidenceState === state));

export const isEvidenceFilter = (value: string): value is CiEvidenceState => (EVIDENCE_FILTERS as readonly string[]).includes(value);

/* Public list ------------------------------------------------------------------------------------ */

/**
 * The state a public card is filed under. The calculator card is a separate calculator (MDL-0007), so it does not
 * borrow the register row of the definition it is listed under.
 */
export function publicEvidenceState(entry: Pick<InventoryEntry, "sourceSlug" | "availability">): CiEvidenceState | null {
  return entry.availability === "run" || entry.availability === "down" ? null : evidenceStateOf(entry.sourceSlug);
}

export type PublicCatalogueQuery = CatalogueQuery & { evidence?: string };

/** filterInventory plus the evidence filter. Each group of counts applies the other filters, never its own. */
export function filterPublicCatalogue({ q = "", job = "", availability = "", evidence = "" }: PublicCatalogueQuery) {
  const keeps = (entry: InventoryEntry) => !evidence || publicEvidenceState(entry) === evidence;
  const anyAvailability = filterInventory({ q, job }).results.filter(keeps);
  const anyEvidence = filterInventory({ q, job, availability }).results;
  return {
    results: anyEvidence.filter(keeps),
    facetCounts: countBy(anyAvailability),
    facetTotal: anyAvailability.length,
    evidenceCounts: EVIDENCE_FILTERS.map((state) => ({
      state, label: evidenceStateLabel(state), count: anyEvidence.filter((entry) => publicEvidenceState(entry) === state).length,
    })),
    evidenceTotal: anyEvidence.length,
  };
}

/** describeCatalogueQuery, with the evidence filter named beside the others. */
export function describePublicCatalogue(query: PublicCatalogueQuery, matches: number) {
  const base = describeCatalogueQuery(query, matches);
  if (!query.evidence || !isEvidenceFilter(query.evidence)) return base;
  const label = evidenceStateLabel(query.evidence).toLowerCase();
  // The sentences about what remains depend only on the number of matches, so they are read from a filtered query.
  const alone = describeCatalogueQuery({ q: label }, matches);
  const describe = base.describe ? `${base.describe.slice(0, -1)} · ${label}”` : alone.describe;
  return {
    ...alone,
    describe,
    countLine: alone.countLine.replace(alone.describe, () => describe),
    appliedLine: `${base.appliedLine ? `${base.appliedLine.slice(0, -1)}, ` : "Filters applied: "}evidence “${label}”.`,
  };
}

/* Workspace catalogue ---------------------------------------------------------------------------- */

/** The name and address the public list uses for a definition, searched beside the register's own. */
const publicNames = (slug: string) => { const entry = findEntry(slug); return entry ? [entry.name, entry.slug] : []; };

/** An unknown evidence or availability value matches nothing; it never falls back to every row. */
export function filterDefinitionsByEvidence(query: string, family: string, evidence: string, availability = "") {
  return filterDefinitions(query, family, publicNames).filter((model) => (!evidence || evidenceStateOf(model.slug) === evidence)
    && (!availability || modelAvailability(model.slug) === availability));
}

/** Options for the evidence filter; the counts cover the whole catalogue and add up to it. */
export const workspaceEvidenceOptions = () => EVIDENCE_FILTERS.map((state) => ({
  value: state, label: evidenceStateLabel(state), count: definitions.filter((model) => evidenceStateOf(model.slug) === state).length,
}));

export const isAvailabilityFilter = (value: string): value is ModelAvailability => Object.hasOwn(MODEL_AVAILABILITY, value);

/** How many definitions can be calculated, read as recorded results, or read as a specification only. Adds up to the catalogue. */
export const workspaceAvailabilityOptions = () => (Object.keys(MODEL_AVAILABILITY) as ModelAvailability[]).map((value) => ({
  value, label: MODEL_AVAILABILITY[value], count: definitions.filter((model) => modelAvailability(model.slug) === value).length,
}));

const QUERY_LIMIT = 120;
type RawParams = Readonly<Record<string, string | string[] | undefined>>;
export type CatalogueFilters = Readonly<{ q: string; family: string; evidence: string; availability: string }>;

/** The catalogue filters an address carries. Unknown, repeated and overlong values are dropped. */
export function readCatalogueFilters(params: RawParams): CatalogueFilters {
  const one = (key: string) => { const value = params[key]; return typeof value === "string" ? value : ""; };
  const q = one("q").trim(), family = one("family"), evidence = one("evidence"), availability = one("availability");
  return {
    q: q.length <= QUERY_LIMIT ? q : "",
    family: families.includes(family) ? family : "",
    evidence: isEvidenceFilter(evidence) ? evidence : "",
    availability: isAvailabilityFilter(availability) ? availability : "",
  };
}

const withFilters = (path: string, filters: CatalogueFilters) => {
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  return params.size ? `${path}?${params}` : path;
};

/** A model link that carries the active filters; the plain address when there are none. */
export const definitionHref = (slug: string, filters: CatalogueFilters) => withFilters(`/models/${slug}`, filters);

/** Where "Back to the catalogue" goes. Built from the known filters only, never from an address in the query. */
export function catalogueReturn(params: RawParams) {
  const filters = readCatalogueFilters(params);
  const kept = [
    filters.q && `search “${filters.q}”`,
    filters.family && `category “${filters.family}”`,
    filters.evidence && `evidence “${evidenceStateLabel(filters.evidence as CiEvidenceState)}”`,
    filters.availability && `availability “${MODEL_AVAILABILITY[filters.availability as ModelAvailability]}”`,
  ].filter(Boolean) as string[];
  return { href: withFilters("/models", filters), kept };
}

