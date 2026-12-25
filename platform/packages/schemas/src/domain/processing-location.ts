import { z } from "zod";
import { Digest, Id, Timestamp, immutable } from "./common";

/** Where institutional data may be processed and stored (#1520). A storage region alone does not show where a run is processed,
 * so a route names every service that touches the data, and one unproven service refuses the whole route. */
export const PROCESSING_VERSION = "gefi.processing-location.v1";
/** Every service a run's data or metadata passes. `ai` is the only one a route may leave out. */
export const Service = z.enum(["ingress_tls", "identity", "database", "queue", "dead_letter_queue", "container", "image_registry",
  "snapshot", "object_storage", "backup", "logs", "support_access", "ai"]);
export type Service = z.infer<typeof Service>;
export const REQUIRED_SERVICES = Service.options.filter(service => service !== "ai");
/** A region code such as "eu". "global" means that nothing limits the location. */
const Region = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), Regions = z.array(Region).min(1).max(32);
const Locations = z.object({ processing: Regions, storage: Regions, metadata: Regions }).strict();
const interval = (value: { from: string; until: string }) => Date.parse(value.from) < Date.parse(value.until);

/** One configured service. The id is opaque, because the matrix is quoted in public evidence. */
export const Capability = z.object({
  id: z.string().regex(/^cap-[a-f0-9]{12}$/), service: Service,
  /** "placement_hint" is best effort. It is treated as "none", whatever regions the entry names. */
  restriction: z.enum(["jurisdiction", "placement_hint", "none"]),
  locations: Locations, retentionDays: z.number().int().nonnegative().nullable(),
  requiredPlan: z.string().min(1).max(80), settingsDigest: Digest,
  /** Digest of the provider document or configuration export that shows the restriction. Null means it is not verified. */
  evidenceDigest: Digest.nullable(), reviewOwner: Id, verifiedAt: Timestamp, expiresAt: Timestamp,
}).strict().refine(value => interval({ from: value.verifiedAt, until: value.expiresAt }), "invalid_capability_interval");
export const CapabilityMatrix = z.object({ schemaVersion: z.literal(PROCESSING_VERSION), revision: z.number().int().positive(),
  capabilities: z.array(Capability).min(1).max(500) }).strict()
  .refine(value => new Set(value.capabilities.map(item => item.id)).size === value.capabilities.length, "duplicate_capability");
/** What one institution approves for one data class and purpose. A service without an entry follows `approved`, except `ai`,
 * which needs its own entry. The class and purpose names come from the owner's decision in #1257. */
export const LocationPolicy = z.object({ schemaVersion: z.literal(PROCESSING_VERSION), tenantId: Id, revision: z.number().int().positive(),
  validFrom: Timestamp, expiresAt: Timestamp,
  rules: z.array(z.object({ dataClass: Id, purpose: Id, approved: Locations, services: z.partialRecord(Service, Locations), maxRetentionDays: z.number().int().nonnegative() }).strict()).min(1).max(200),
}).strict().refine(value => interval({ from: value.validFrom, until: value.expiresAt }), "invalid_policy_interval")
  .refine(value => new Set(value.rules.map(rule => `${rule.dataClass} ${rule.purpose}`)).size === value.rules.length, "duplicate_rule");
export const Route = z.object({ id: Id, services: z.partialRecord(Service, Capability.shape.id) }).strict();
/** A licence or project permission that narrows the policy. */
export const LocationLimit = z.object({ source: z.enum(["licence", "project"]), id: Id, regions: z.array(Region).max(32) }).strict();
export type CapabilityMatrix = z.infer<typeof CapabilityMatrix>;
export type Capability = z.infer<typeof Capability>;
export type LocationPolicy = z.infer<typeof LocationPolicy>;
export type Route = z.infer<typeof Route>;
export type LocationLimit = z.infer<typeof LocationLimit>;

export type RefusalReason = "policy_missing" | "policy_expired" | "policy_tenant_mismatch" | "rule_missing" | "service_missing" | "service_not_approved"
  | "capability_unknown" | "capability_service_mismatch" | "capability_frozen" | "capability_unverified" | "capability_expired"
  | "processing_outside_policy" | "storage_outside_policy" | "metadata_outside_policy" | "outside_licence" | "outside_project_permission"
  | "retention_unknown" | "retention_too_long" | "dead_letter_queue_mismatch";
export type LocationDecision = { allowed: boolean; routeId: string; matrixRevision: number; policyRevision: number | null;
  refusals: { service: Service | null; reason: RefusalReason }[] };

const GLOBAL = ["global"];
/** Approving "global" approves every region. */
const within = (actual: readonly string[], allowed: readonly string[]) => allowed.includes("global") || actual.every(region => allowed.includes(region));
/** Only a jurisdiction restriction limits where data goes. */
const effective = (capability: Capability): z.infer<typeof Locations> => capability.restriction === "jurisdiction" ? capability.locations
  : { processing: GLOBAL, storage: GLOBAL, metadata: GLOBAL };

/** Decides one route, before any data moves. It never proposes another route, so an unavailable region cannot become a quiet
 * retry somewhere else. Missing, expired and unverified inputs all refuse. */
export function decideLocation(input: { matrix: CapabilityMatrix; policy: LocationPolicy | null; route: Route; tenantId: string; dataClass: string; purpose: string;
  limits: readonly LocationLimit[]; frozen: ReadonlySet<string>; now: number }): LocationDecision {
  const matrix = CapabilityMatrix.parse(input.matrix), route = Route.parse(input.route), limits = z.array(LocationLimit).parse(input.limits);
  const policy = input.policy === null ? null : LocationPolicy.parse(input.policy), { now } = input;
  const refusals: LocationDecision["refusals"] = [];
  const refuse = (service: Service | null, reason: RefusalReason) => { refusals.push({ service, reason }); };
  const current = (from: string, until: string) => Date.parse(from) <= now && now < Date.parse(until);
  const rule = policy?.rules.find(rule => rule.dataClass === input.dataClass && rule.purpose === input.purpose);
  if (!policy) refuse(null, "policy_missing");
  else if (policy.tenantId !== input.tenantId) refuse(null, "policy_tenant_mismatch");
  else if (!current(policy.validFrom, policy.expiresAt)) refuse(null, "policy_expired");
  else if (!rule) refuse(null, "rule_missing");

  const used = new Map<Service, Capability>();
  for (const service of Service.options) {
    const id = route.services[service];
    if (id === undefined) { if (service !== "ai") refuse(service, "service_missing"); continue; }
    const capability = matrix.capabilities.find(item => item.id === id);
    if (!capability) { refuse(service, "capability_unknown"); continue; }
    if (capability.service !== service) { refuse(service, "capability_service_mismatch"); continue; }
    used.set(service, capability);
    if (input.frozen.has(id)) refuse(service, "capability_frozen");
    if (capability.evidenceDigest === null) refuse(service, "capability_unverified");
    if (!current(capability.verifiedAt, capability.expiresAt)) refuse(service, "capability_expired");
    const actual = effective(capability);
    for (const limit of limits) {
      if (!within([...actual.processing, ...actual.storage], limit.regions)) refuse(service, limit.source === "licence" ? "outside_licence" : "outside_project_permission");
    }
    if (!rule) continue;
    const approved = rule.services[service] ?? (service === "ai" ? null : rule.approved);
    if (!approved) { refuse(service, "service_not_approved"); continue; }
    for (const kind of ["processing", "storage", "metadata"] as const) if (!within(actual[kind], approved[kind])) refuse(service, `${kind}_outside_policy`);
    if (capability.retentionDays === null) refuse(service, "retention_unknown");
    else if (capability.retentionDays > rule.maxRetentionDays) refuse(service, "retention_too_long");
  }
  // Cloudflare requires both queues in one jurisdiction. Two regions that the policy allows are still a mismatch.
  const queue = used.get("queue"), dead = used.get("dead_letter_queue");
  if (queue && dead && (["processing", "storage"] as const).some(kind => [...effective(queue)[kind]].sort().join() !== [...effective(dead)[kind]].sort().join())) refuse("dead_letter_queue", "dead_letter_queue_mismatch");
  return immutable({ allowed: refusals.length === 0, routeId: route.id, matrixRevision: matrix.revision,
    policyRevision: policy?.revision ?? null, refusals });
}

export type Remediation = { capabilityId: string; service: Service | null; reason: "not_observed" | "settings_changed" | "not_in_matrix"; owner: string | null };
/** Compares deployed settings with the approved matrix. Whatever is missing, changed or unknown is frozen until it is reviewed.
 * The records carry no setting and no digest, so they can go into the #1287 packet as they are. */
export function compareDeployment(matrix: CapabilityMatrix, observed: readonly { capabilityId: string; settingsDigest: string | null }[]) {
  const { capabilities } = CapabilityMatrix.parse(matrix);
  const seen = z.array(z.object({ capabilityId: Capability.shape.id, settingsDigest: Digest.nullable() }).strict()).parse(observed);
  if (new Set(seen.map(item => item.capabilityId)).size !== seen.length) throw new Error("duplicate_observation");
  const remediation: Remediation[] = [];
  for (const capability of capabilities) {
    const found = seen.find(item => item.capabilityId === capability.id);
    if (found?.settingsDigest === capability.settingsDigest) continue;
    remediation.push({ capabilityId: capability.id, service: capability.service, reason: found?.settingsDigest ? "settings_changed" : "not_observed", owner: capability.reviewOwner });
  }
  for (const item of seen) if (!capabilities.some(capability => capability.id === item.capabilityId)) {
    remediation.push({ capabilityId: item.capabilityId, service: null, reason: "not_in_matrix", owner: null });
  }
  return immutable({ frozen: remediation.map(item => item.capabilityId), remediation });
}
