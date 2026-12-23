import { describe, expect, it } from "vitest";
import { CapabilityMatrix, compareDeployment, decideLocation, REQUIRED_SERVICES, type Capability, type LocationPolicy, type Route, type Service } from "./processing-location";

// Two fictional institutions whose policies cannot both be met by one route (#1520). No entry describes a real configuration.
const now = Date.parse("2026-12-23T12:00:00Z"), hex = (value: string) => value.repeat(64).slice(0, 64);
const all = (...regions: string[]) => ({ processing: regions, storage: regions, metadata: regions });
const services: Service[] = [...REQUIRED_SERVICES, "ai"];
const idOf = (region: string, service: Service) => `cap-${region === "eu" ? "e" : "a"}${services.indexOf(service).toString(16).padStart(11, "0")}`;
const capability = (region: string, service: Service, change: Partial<Capability> = {}): Capability => ({ id: idOf(region, service), service, restriction: "jurisdiction",
  locations: all(region), retentionDays: 7, requiredPlan: "synthetic", settingsDigest: hex("5"), evidenceDigest: hex("e"), reviewOwner: "platform-operations",
  verifiedAt: "2026-12-01T00:00:00Z", expiresAt: "2027-03-01T00:00:00Z", ...change });
const matrix = (region?: string, service?: Service, change?: Partial<Capability>): CapabilityMatrix => ({ schemaVersion: "gefi.processing-location.v1", revision: 4,
  capabilities: ["eu", "us"].flatMap(r => services.map(s => capability(r, s, r === region && s === service ? change : {}))) });
const route = (region: string, change: Route["services"] = {}): Route => ({ id: `route-${region}`, 
  services: Object.fromEntries(Object.entries({ ...Object.fromEntries(REQUIRED_SERVICES.map(s => [s, idOf(region, s)])), ...change }).filter(([, id]) => id !== undefined)) });
const policy = (tenantId: string, region: string, change: Partial<LocationPolicy> = {}): LocationPolicy => ({ schemaVersion: "gefi.processing-location.v1", tenantId, revision: 2,
  validFrom: "2026-12-01T00:00:00Z", expiresAt: "2027-06-01T00:00:00Z",
  rules: [{ dataClass: "synthetic-ledger", purpose: "model-run", approved: all(region), services: {}, maxRetentionDays: 30 }], ...change });
const north = policy("northwind", "eu"), harbour = policy("harbour", "us");
type Input = Parameters<typeof decideLocation>[0];
const decide = (change: Partial<Input> = {}) => decideLocation({ matrix: matrix(), policy: north, route: route("eu"), tenantId: "northwind", dataClass: "synthetic-ledger",
  purpose: "model-run", limits: [], frozen: new Set(), now, ...change });
const reasons = (change: Partial<Input>) => (decide(change)).refusals.map(refusal => `${refusal.service ?? "route"}:${refusal.reason}`);

describe("processing location", () => {
  it("allows a matching route and records what it was decided under", () => {
    expect(decide()).toEqual({ allowed: true, routeId: "route-eu", matrixRevision: 4, policyRevision: 2, refusals: [] });
    expect((decide({ policy: harbour, tenantId: "harbour", route: route("us") })).allowed).toBe(true);
  });

  it("refuses each institution's route for the other, and one institution's policy for the other", () => {
    const crossed = decide({ route: route("us") });
    expect(crossed.allowed).toBe(false);
    expect(new Set(crossed.refusals.map(refusal => refusal.service))).toEqual(new Set(REQUIRED_SERVICES));
    expect((decide({ policy: harbour, tenantId: "harbour" })).allowed).toBe(false);
    expect(reasons({ policy: harbour, route: route("us") })).toEqual(["route:policy_tenant_mismatch"]);
  });

  it.each([
    ["a dead-letter queue elsewhere", { route: route("eu", { dead_letter_queue: idOf("us", "dead_letter_queue") }) },
      ["dead_letter_queue:processing_outside_policy", "dead_letter_queue:storage_outside_policy", "dead_letter_queue:metadata_outside_policy", "dead_letter_queue:dead_letter_queue_mismatch"]],
    ["a backup stored elsewhere", { matrix: matrix("eu", "backup", { locations: { ...all("eu"), storage: ["eu", "us"] } }) }, ["backup:storage_outside_policy"]],
    ["AI nobody approved", { route: route("eu", { ai: idOf("eu", "ai") }) }, ["ai:service_not_approved"]],
    ["stale evidence", { matrix: matrix("eu", "database", { expiresAt: "2026-12-23T12:00:00Z" }) }, ["database:capability_expired"]],
    ["evidence dated later", { matrix: matrix("eu", "database", { verifiedAt: "2026-12-23T12:00:01Z" }) }, ["database:capability_expired"]],
    ["no evidence", { matrix: matrix("eu", "logs", { evidenceDigest: null }) }, ["logs:capability_unverified"]],
    ["a placement hint that names the right region", { matrix: matrix("eu", "container", { restriction: "placement_hint" }) },
      ["container:processing_outside_policy", "container:storage_outside_policy", "container:metadata_outside_policy"]],
    ["metadata outside the region", { matrix: matrix("eu", "object_storage", { locations: { ...all("eu"), metadata: ["global"] } }) }, ["object_storage:metadata_outside_policy"]],
    ["unknown retention", { matrix: matrix("eu", "logs", { retentionDays: null }) }, ["logs:retention_unknown"]],
    ["retention that is too long", { matrix: matrix("eu", "snapshot", { retentionDays: 31 }) }, ["snapshot:retention_too_long"]],
    ["a frozen service", { frozen: new Set([idOf("eu", "queue")]) }, ["queue:capability_frozen"]],
    ["a missing service", { route: route("eu", { support_access: undefined }) }, ["support_access:service_missing"]],
    ["an unknown capability", { route: route("eu", { logs: "cap-ffffffffffff" }) }, ["logs:capability_unknown"]],
    ["a capability of another service", { route: route("eu", { logs: idOf("eu", "backup") }) }, ["logs:capability_service_mismatch"]],
    ["no policy", { policy: null }, ["route:policy_missing"]],
    ["an expired policy", { policy: policy("northwind", "eu", { expiresAt: "2026-12-23T12:00:00Z" }) }, ["route:policy_expired"]],
    ["an undecided data class", { dataClass: "customer-ledger" }, ["route:rule_missing"]],
    ["another purpose", { purpose: "export" }, ["route:rule_missing"]],
  ] as [string, Partial<Input>, string[]][])("refuses %s", (_name, change, expected) => { expect(reasons(change)).toEqual(expected); });

  it("applies the narrowest of policy, licence and project permission", () => {
    const wide = policy("northwind", "eu", { rules: [{ ...north.rules[0]!, approved: all("eu", "us") }] });
    expect((decide({ policy: wide, route: route("us") })).allowed).toBe(true);
    expect(new Set((reasons({ policy: wide, route: route("us"), limits: [{ source: "licence", id: "l1", regions: ["eu"] }] })).map(r => r.split(":")[1]))).toEqual(new Set(["outside_licence"]));
    expect(new Set((reasons({ policy: wide, limits: [{ source: "licence", id: "l1", regions: ["eu"] }, { source: "project", id: "p1", regions: [] }] })).map(r => r.split(":")[1]))).toEqual(new Set(["outside_project_permission"]));
    // Both regions are allowed, but the two queues still have to share one.
    expect(reasons({ policy: wide, route: route("eu", { dead_letter_queue: idOf("us", "dead_letter_queue") }) })).toEqual(["dead_letter_queue:dead_letter_queue_mismatch"]);
  });

  it("accepts a global service only where the policy says so for that service", () => {
    const open = matrix("eu", "ingress_tls", { restriction: "none", locations: all("eu") });
    expect((decide({ matrix: open })).allowed).toBe(false);
    const accepted = policy("northwind", "eu", { rules: [{ ...north.rules[0]!, services: { ingress_tls: all("global"), ai: all("eu") } }] });
    expect((decide({ matrix: open, policy: accepted })).allowed).toBe(true);
    expect((decide({ policy: accepted, route: route("eu", { ai: idOf("eu", "ai") }) })).allowed).toBe(true);
    expect((decide({ policy: accepted, matrix: matrix("eu", "ai", { restriction: "none" }), route: route("eu", { ai: idOf("eu", "ai") }) })).allowed).toBe(false);
  });

  it("freezes whatever the deployment changed, hid or added, without quoting a setting", () => {
    const approved = matrix(), exact = approved.capabilities.map(item => ({ capabilityId: item.id, settingsDigest: item.settingsDigest as string | null }));
    expect(compareDeployment(approved, exact)).toEqual({ frozen: [], remediation: [] });
    const drifted = exact.slice(1).map(item => item.capabilityId === idOf("eu", "queue") ? { ...item, settingsDigest: hex("6") } : item.capabilityId === idOf("eu", "logs") ? { ...item, settingsDigest: null } : item);
    const report = compareDeployment(approved, [...drifted, { capabilityId: "cap-ffffffffffff", settingsDigest: hex("7") }]);
    expect(report.remediation).toEqual([
      { capabilityId: idOf("eu", "ingress_tls"), service: "ingress_tls", reason: "not_observed", owner: "platform-operations" },
      { capabilityId: idOf("eu", "queue"), service: "queue", reason: "settings_changed", owner: "platform-operations" },
      { capabilityId: idOf("eu", "logs"), service: "logs", reason: "not_observed", owner: "platform-operations" },
      { capabilityId: "cap-ffffffffffff", service: null, reason: "not_in_matrix", owner: null }]);
    for (const secret of [hex("5"), hex("6"), hex("7")]) expect(JSON.stringify(report)).not.toContain(secret);
    expect(reasons({ frozen: new Set(report.frozen) })).toEqual(["ingress_tls:capability_frozen", "queue:capability_frozen", "logs:capability_frozen"]);
    expect((decide({ frozen: new Set(report.frozen), policy: harbour, tenantId: "harbour", route: route("us") })).allowed).toBe(true);
  });

  it("rejects malformed matrices", () => {
    expect(CapabilityMatrix.safeParse({ ...matrix(), capabilities: [capability("eu", "logs"), capability("eu", "logs")] }).success).toBe(false);
    expect(CapabilityMatrix.safeParse(matrix("eu", "logs", { verifiedAt: "2027-03-01T00:00:00Z" })).success).toBe(false);
    expect(CapabilityMatrix.safeParse(matrix("eu", "logs", { id: "prod-eu-logs-bucket" })).success).toBe(false);
  });
});
