import { z } from "zod";
import { DOMAIN_VERSION, Digest, Id, Revision, Scope, Timestamp, authorize, digest, immutable, type Admission } from "./common";
import { ArtifactIdentity } from "./models";
import { DataPolicy, evaluateUse, type Dataset } from "./datasets";

const PackagePath = z.string().min(1).max(512).refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.includes("\0") && p.split("/").every((part) => part !== ".." && part !== "." && part !== ""), "canonical relative package path required");
export const ComponentKind = z.enum(["code", "dependency", "native_package", "model_weights", "dataset", "generated_artifact", "public_evidence", "private_manuscript", "witness"]);
const Use = z.enum(["execute", "train", "evaluate", "redistribute_code", "redistribute_model", "redistribute_data", "publish_evidence"]);
export const DistributedComponent = z.object({
  id: Id, name: z.string().min(1), kind: ComponentKind, version: z.string().min(1), scope: Scope,
  source: z.object({ repository: z.url(), revision: Revision.nullable(), artifactDigest: Digest, path: z.string().min(1) }).strict(),
  payloadPaths: z.array(PackagePath).min(1), embeddedIn: Id.nullable(),
  softwareLicenseExpression: z.string().min(1).nullable(),
  requiredTexts: z.array(z.object({ path: PackagePath, sha256: Digest, role: z.enum(["license", "notice", "attribution"]) }).strict()),
  intendedUses: z.array(Use).min(1), rightsDecisionId: Id.nullable(), datasetPolicyDigest: Digest.nullable(),
  limitations: z.array(z.string().min(1)),
}).strict();
export type DistributedComponent = z.infer<typeof DistributedComponent>;
export const ComponentInventory = z.object({ schemaVersion: z.literal(DOMAIN_VERSION), id: Id, sourceRevision: Revision, candidate: ArtifactIdentity,
  components: z.array(DistributedComponent).min(1), files: z.array(z.object({ path: PackagePath, sha256: Digest, bytes: z.number().int().nonnegative().safe(), componentIds: z.array(Id).min(1) }).strict()).min(1),
}).strict();
export type ComponentInventory = z.infer<typeof ComponentInventory>;
export type PackageScan = { artifactDigest: string; artifactBytes: number; files: { path: string; sha256: string; bytes: number }[] };
/** Reader is a trusted exact-artifact scanner, never caller-supplied JSON. */
export interface PackageReader { scan(artifact: z.infer<typeof ArtifactIdentity>, admission: Admission): Promise<PackageScan> }
export const RightsDecision = z.object({ id: Id, componentId: Id, artifactDigest: Digest, category: z.enum(["software", "model", "content"]), uses: z.array(Use).min(1), expiresAt: Timestamp, status: z.enum(["approved", "denied", "unresolved"]) }).strict();
export type RightsDecision = z.infer<typeof RightsDecision>;
export type RightsResolver = {
  decision(id: string): RightsDecision | undefined;
  // Resolve CURRENT policy and the authorized snapshot content, not a historical
  // grant selected by the submitter. A stale inventory must be reviewed again.
  datasetPolicy(digest: string): { policy: DataPolicy; dataset: Dataset; sourceContentDigest: string } | undefined;
};

export async function assessDistribution(input: unknown, reader: PackageReader, rights: RightsResolver, now: string, admission: Admission) {
  const inventory = ComponentInventory.parse(input); Timestamp.parse(now);
  for (const component of inventory.components) authorize(admission, component.scope, "artifacts:publish");
  const failures: { componentId: string | null; reason: string }[] = [];
  const fail = (reason: string, componentId: string | null = null) => failures.push({ componentId, reason });
  const scan = await reader.scan(inventory.candidate, admission);
  if (scan.artifactDigest !== inventory.candidate.sha256 || scan.artifactBytes !== inventory.candidate.bytes) fail("candidate_artifact_mismatch");
  const observedFiles = new Map(scan.files.map((file) => [file.path, file]));
  const ids = inventory.components.map((c) => c.id), paths = inventory.files.map((f) => f.path);
  if (new Set(ids).size !== ids.length || new Set(paths).size !== paths.length || new Set(scan.files.map((f) => f.path)).size !== scan.files.length) fail("duplicate_component_or_package_path");
  for (const observed of scan.files) {
    PackagePath.parse(observed.path);
    const declared = inventory.files.find((f) => f.path === observed.path);
    if (!declared || declared.sha256 !== observed.sha256 || declared.bytes !== observed.bytes) fail("uninventoried_or_changed_packaged_file");
  }
  if (inventory.files.some((f) => !scan.files.some((s) => s.path === f.path))) fail("declared_file_absent_from_artifact");
  if (inventory.files.some((f) => f.componentIds.some((id) => !ids.includes(id)))) fail("unknown_component_file_owner");
  for (const component of inventory.components) {
    const seen = new Set<string>(); let current: DistributedComponent | undefined = component;
    while (current?.embeddedIn) {
      if (seen.has(current.id)) { fail("cyclic_embedded_inventory", component.id); break; }
      seen.add(current.id); current = inventory.components.find((c) => c.id === current!.embeddedIn);
    }
  }
  for (const component of inventory.components) {
    const packaged = inventory.files.filter((f) => f.componentIds.includes(component.id));
    if (["private_manuscript", "witness"].includes(component.kind)) { fail("restricted_component_cannot_be_distributed", component.id); continue; }
    if (component.payloadPaths.some((path) => !packaged.some((f) => f.path === path))) fail("component_payload_missing_or_unowned", component.id);
    if (component.embeddedIn && !ids.includes(component.embeddedIn)) fail("embedded_parent_missing", component.id);
    if (component.kind === "native_package" && !inventory.components.some((c) => c.embeddedIn === component.id)) fail("native_transitive_inventory_missing", component.id);
    for (const text of component.requiredTexts) {
      const observed = observedFiles.get(text.path);
      if (!observed || observed.sha256 !== text.sha256 || observed.bytes <= 0 ||
          !packaged.some((f) => f.path === text.path && f.sha256 === text.sha256 && f.bytes === observed.bytes)) {
        fail("required_license_notice_or_attribution_missing", component.id);
      }
    }
    const software = ["code", "dependency", "native_package"].includes(component.kind);
    const licenseExpression = component.softwareLicenseExpression?.trim().toUpperCase();
    if (software && (!licenseExpression || ["UNKNOWN", "NOASSERTION", "NONE"].includes(licenseExpression) ||
        !component.requiredTexts.some((t) => t.role === "license"))) fail("software_license_unresolved", component.id);
    const requiredUse = software ? "redistribute_code" : component.kind === "dataset" ? "redistribute_data" : component.kind === "model_weights" ? "redistribute_model" : "publish_evidence";
    if (!component.intendedUses.includes(requiredUse)) fail("distribution_use_not_declared", component.id);
    // Code, model and content permissions are distinct trusted decisions, each
    // bound to this exact candidate. An Apache code declaration grants no data use.
    if (component.kind !== "dataset") {
      const parsedDecision = RightsDecision.safeParse(component.rightsDecisionId ? rights.decision(component.rightsDecisionId) : undefined);
      const decision = parsedDecision.success ? parsedDecision.data : undefined;
      const category = software ? "software" : component.kind === "model_weights" ? "model" : "content";
      if (!decision || decision.status !== "approved" || decision.id !== component.rightsDecisionId || decision.category !== category || decision.componentId !== component.id
        || decision.artifactDigest !== inventory.candidate.sha256 || Date.parse(decision.expiresAt) <= Date.parse(now) || component.intendedUses.some((u) => !decision.uses.includes(u))) fail("exact_component_rights_unresolved_or_prohibited", component.id);
    } else {
      const resolved = component.datasetPolicyDigest ? rights.datasetPolicy(component.datasetPolicyDigest) : undefined;
      if (!resolved || resolved.policy.scope.tenantId !== component.scope.tenantId || resolved.policy.scope.projectId !== component.scope.projectId
        || resolved.dataset.id !== resolved.policy.datasetId || resolved.dataset.storageBoundary === "participant_local"
        || resolved.sourceContentDigest !== component.source.artifactDigest || component.payloadPaths.length !== 1
        || !packaged.some((f) => f.path === component.payloadPaths[0] && f.sha256 === resolved.sourceContentDigest)
        || await digest("data-policy", resolved.policy) !== component.datasetPolicyDigest
        || evaluateUse(resolved.policy, "marketplace_redistribution", "raw_records", now).status !== "permitted") fail("dataset_redistribution_rights_missing_revoked_or_local_only", component.id);
      if (component.intendedUses.some((use) => use === "train" && (!resolved || evaluateUse(resolved.policy, "training", "raw_records", now).status !== "permitted")
        || use === "evaluate" && (!resolved || evaluateUse(resolved.policy, "evaluation", "raw_records", now).status !== "permitted"))) fail("dataset_intended_use_not_permitted", component.id);
    }
  }
  return immutable({ inventoryId: inventory.id, candidateDigest: scan.artifactDigest, sourceRevision: inventory.sourceRevision,
    status: failures.length ? "blocked" as const : "metadata_and_permissions_accepted" as const, failures,
    limitations: ["Exact-package coverage and recorded permission checks are not legal advice or a universal compatibility opinion.", "No code license grants dataset/model permissions; unresolved interpretation requires review."] });
}
