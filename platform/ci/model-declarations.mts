import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { immutable } from "../packages/schemas/src/domain/common.ts";
import { firstViolation } from "./declaration-schema.mts";

/**
 * Model-version declarations (services/quant-engine/declarations) held to their pinned bytes and to the GF-M evidence
 * this run admitted (#81).
 *
 * A declaration is the model owner's statement of one version: its producer module, the files that module runs, and the
 * evidence it cites. A registry version is activated from a declaration, so the declaration must not drift from the bytes
 * it names, and it must not borrow an admitted GF-M result that measured a different version.
 *
 * Fails the gate:
 * - a cited file is missing or its bytes differ from the pinned SHA-256 (`{path, sha256}` pairs, or a path value with a
 *   sibling `<key>Sha256`);
 * - `modelVersionId` is not the version string with dots replaced (`runway-1.0.0` -> `runway-1_0_0`);
 * - a declaration of a registered GF-M experiment names another model definition than the registered protocol;
 * - a declaration of the admitted version, for the admitted producer module, names other engine bytes or another id;
 * - a later version of the admitted producer that does not link the admitted version as its historical evidence;
 * - an example file without its declaration;
 * - a declaration that does not validate against `packages/schemas/src/domain/model-declaration.schema.json`
 *   (`declaration_schema_invalid:<file>:<pointer>`, #1278);
 * - a declaration with no accountability (`owner`, `prohibitedUses`, `dataRequirement` inline, or a companion record
 *   `declarations/accountability/<version>.json`) that is not on the shrink-only `accountability/pending.json` list;
 * - a companion record whose `declarationSha256` is not the declaration's SHA-256 (`declaration_accountability_stale`).
 *
 * Reported, not failed (the declaration files belong to the producer owners): a pinned producer whose declared
 * dependencies omit files its source imports (`closure.missing`), or list files it does not import (`closure.extra`); and
 * a producer whose bytes are pinned elsewhere (`pin: "external"`).
 *
 * The relation to the admitted GF-M evidence is one of:
 * - `admitted_version`: same producer module and version as the admitted manifest; it may cite that result;
 * - `revision_of_admitted`: same module, another version; the admitted result measured the historical version only;
 * - `separate_producer`: the experiment's admitted producer is another module; the result says nothing about this one;
 * - `no_registered_experiment`: no GF-M experiment for this id is admitted by this run.
 */

export type AdmittedProducer = { experimentId: string; modelDefinitionId: string; modelVersionId: string; module: string; version: string; engineSha256: string };
export type DeclarationRelation = "admitted_version" | "revision_of_admitted" | "separate_producer" | "no_registered_experiment";
export type DeclarationCheck = {
  file: string; sha256: string; kind: "model-version-declaration" | "legacy-version-declaration";
  experimentId: string; modelDefinitionId: string; version: string; modelVersionId: string;
  producer: { module: string; path: string | null; pin: "pinned" | "external" };
  closure: { complete: boolean; missing: readonly string[]; extra: readonly string[] } | null;
  relation: DeclarationRelation; admittedModelVersionId: string | null;
  /** For a revision: the admitted version it names as historical, and the revised experiment status it declares. */
  revision: { historicalVersion: string; revisedExperimentStatus: string | null } | null;
  verifiedFiles: number;
  /** Where the version's owner, intended and prohibited use and data requirement are recorded (#1278). */
  accountability: "inline" | "companion" | "pending";
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const HEX = /^[0-9a-f]{64}$/;
const FILE = /^[A-Za-z0-9_.\/-]+\.(py|json|txt|md|mts|ts)$/;
const VERSION = /^[a-z0-9-]+-\d+\.\d+\.\d+$/;

/** Every pinned file reference: `{path, sha256}` objects, and `key` path strings with a sibling `keySha256`. */
function pins(value: unknown, trail = ""): { trail: string; path: string; sha256: unknown }[] {
  if (Array.isArray(value)) return value.flatMap((item, i) => pins(item, `${trail}[${i}]`));
  if (typeof value !== "object" || value === null) return [];
  const object = value as Record<string, unknown>;
  const found: { trail: string; path: string; sha256: unknown }[] = [];
  if (typeof object.path === "string" && "sha256" in object) found.push({ trail: trail || ".", path: object.path, sha256: object.sha256 });
  for (const [key, child] of Object.entries(object)) {
    if (typeof child === "string" && `${key}Sha256` in object && FILE.test(child) && child.includes("/")) {
      found.push({ trail: `${trail}.${key}`, path: child, sha256: object[`${key}Sha256`] });
    }
    found.push(...pins(child, `${trail}.${key}`));
  }
  return found;
}

/** Declarations cite files relative to platform/ (services/..., evaluation/...) or, in the legacy form, to the producer package root. */
function resolvePin(root: string, producerRoot: string, path: string) {
  if (path.split("/").includes("..") || path.startsWith("/")) return null;
  for (const base of [root, producerRoot]) if (existsSync(join(base, path))) return join(base, path);
  return null;
}

export function checkModelDeclarations(opts: {
  /** platform/ */
  root: string;
  /** services/quant-engine, the package root Python imports producers from. */
  producerRoot: string;
  declarations: string;
  /** Registered GF-M protocols: experiment -> model definition. */
  protocols: Readonly<Record<string, { modelDefinitionId: string }>>;
  /** What this run admitted for each GF-M experiment, read from the admitted manifests. */
  admitted: readonly AdmittedProducer[];
  /** Local import closure of producer files (paths relative to producerRoot), as ci/import_closure.py computes it. */
  closure: (paths: string[]) => Record<string, string[]>;
}) {
  const names = readdirSync(opts.declarations).filter(name => name.endsWith(".json")).sort();
  if (!names.length) throw new Error("declaration_none");
  // #1278: the declaration schema, the companion accountability records and the shrink-only list of files without one.
  const schema = JSON.parse(readFileSync(join(opts.root, "packages/schemas/src/domain/model-declaration.schema.json"), "utf8"));
  const defs = schema.$defs as Record<string, Record<string, unknown>>;
  const accountabilityDir = join(opts.declarations, "accountability");
  const companionNames = existsSync(accountabilityDir) ? readdirSync(accountabilityDir).filter(n => n !== "pending.json").sort() : [];
  const pendingFile = join(accountabilityDir, "pending.json");
  const pendingList = existsSync(pendingFile)
    ? JSON.parse(readFileSync(pendingFile, "utf8")) as { files: { file: string; pr?: number }[] } : { files: [] };
  const pendingByFile = new Map(pendingList.files.map(entry => [entry.file, entry]));
  if (pendingByFile.size !== pendingList.files.length) throw new Error("declaration_pending_duplicate");
  const companions = new Map<string, string>();
  for (const companion of companionNames) {
    const where = `accountability/${companion}`;
    let record: Record<string, unknown>;
    try { record = JSON.parse(readFileSync(join(accountabilityDir, companion), "utf8")); } catch { throw new Error(`declaration_invalid:${where}`); }
    const pointer = firstViolation(schema, defs.accountability, record);
    if (pointer !== null) throw new Error(`declaration_schema_invalid:${where}:${pointer || "/"}`);
    if (companion !== `${record.version}.json`) throw new Error(`declaration_schema_invalid:${where}:/version`);
    const declared = join(opts.declarations, companion);
    if (!existsSync(declared) || sha256(readFileSync(declared)) !== record.declarationSha256) {
      throw new Error(`declaration_accountability_stale:${record.version}`);
    }
    companions.set(companion, record.version as string);
  }
  const checks: DeclarationCheck[] = [];
  const examples: string[] = [];
  const pending: { check: DeclarationCheck; declared: string[] | null }[] = [];
  for (const name of names) {
    const bytes = readFileSync(join(opts.declarations, name));
    const fail = (code: string, detail = "") => new Error(`${code}:${name}${detail ? `:${detail}` : ""}`);
    let body: Record<string, unknown>;
    try { body = JSON.parse(bytes.toString("utf8")); } catch { throw fail("declaration_invalid"); }
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw fail("declaration_invalid");
    if (name.endsWith("-example.json")) {
      // A worked example belongs to exactly one declaration of the same version.
      if (!names.includes(name.replace(/-example\.json$/, ".json")) || "declaration" in body) throw fail("declaration_example_orphaned");
      examples.push(name);
      continue;
    }
    // Two forms exist: the current one (`declaration: model-version-declaration`, `producer: {...}`) and the earlier
    // fund-cash form (top-level modelVersion, producer entry string and `implementation` pins).
    const legacy = body.declaration === undefined && typeof body.modelVersion === "string" && typeof body.producer === "string";
    if (!legacy && body.declaration !== "model-version-declaration") throw fail("declaration_invalid", "kind");
    const violation = firstViolation(schema, legacy ? defs.legacyDeclaration : defs.declaration, body);
    if (violation !== null) throw fail("declaration_schema_invalid", violation || "/");
    // Inline accountability is all three fields (the schema's dependentRequired); a new declaration lists its intended uses.
    const inline = !legacy && "owner" in body;
    if (inline && !Array.isArray(body.permittedUse)) throw fail("declaration_schema_invalid", "/permittedUse");
    const accountability = inline ? "inline" as const : companions.has(name) ? "companion" as const
      : pendingByFile.has(name) ? "pending" as const : null;
    if (accountability === null) throw fail("declaration_accountability_missing");
    if (accountability !== "pending" && pendingByFile.has(name)) throw fail("declaration_pending_stale");
    const producer = (legacy ? {} : body.producer) as Record<string, unknown>;
    if (typeof producer !== "object" || producer === null) throw fail("declaration_invalid", "producer");
    const version = legacy ? body.modelVersion : producer.version;
    const modelVersionId = legacy ? body.modelVersionId : producer.modelVersionId;
    const { experimentId, modelDefinitionId } = body;
    if (typeof version !== "string" || !VERSION.test(version) || typeof modelVersionId !== "string"
        || typeof experimentId !== "string" || typeof modelDefinitionId !== "string") throw fail("declaration_invalid", "identity");
    if (modelVersionId !== version.replace(/\./g, "_")) throw fail("declaration_version_id_mismatch", `${version}:${modelVersionId}`);

    // Every pinned file must exist with exactly the pinned bytes.
    const found = pins(body);
    for (const pin of found) {
      const file = resolvePin(opts.root, opts.producerRoot, pin.path);
      if (typeof pin.sha256 !== "string" || !HEX.test(pin.sha256)) throw fail("declaration_pin_invalid", pin.trail);
      if (!file) throw fail("declaration_pin_missing", pin.path);
      if (sha256(readFileSync(file)) !== pin.sha256) throw fail("declaration_pin_mismatch", pin.path);
    }

    const entry = legacy ? body.producer as string : producer.entry;
    const path = legacy ? null : typeof producer.path === "string" ? producer.path : null;
    const module = legacy ? (entry as string).split(".").slice(0, -1).join(".")
      : typeof producer.module === "string" ? producer.module
      : path?.match(/^services\/quant-engine\/(gefi_quant\/[a-z0-9_]+)\.py$/)?.[1].replace("/", ".") ?? "";
    if (!/^gefi_quant\.[a-z0-9_]+$/.test(module)) throw fail("declaration_invalid", "module");
    if (path !== null && path !== `services/quant-engine/${module.replace(".", "/")}.py`) throw fail("declaration_invalid", "path");
    const pinned = !legacy && typeof producer.sha256 === "string";

    // The relation to the GF-M evidence this run admitted for the same experiment.
    const protocol = opts.protocols[experimentId];
    const admitted = opts.admitted.find(a => a.experimentId === experimentId);
    if (protocol && protocol.modelDefinitionId !== modelDefinitionId) throw fail("declaration_definition_mismatch", experimentId);
    if (protocol && !admitted) throw fail("declaration_admission_missing", experimentId);
    let relation: DeclarationRelation = "no_registered_experiment";
    let revision: DeclarationCheck["revision"] = null;
    if (admitted) {
      if (admitted.module !== module) relation = "separate_producer";
      else if (admitted.version === version) {
        relation = "admitted_version";
        if (admitted.modelVersionId !== modelVersionId || (pinned && producer.sha256 !== admitted.engineSha256)) {
          throw fail("declaration_engine_mismatch", experimentId);
        }
      } else {
        relation = "revision_of_admitted";
        // The admitted result measured the historical version; the revision must say so, not inherit it silently.
        const evidence = (body.evidence ?? {}) as Record<string, Record<string, unknown> | undefined>;
        const historical = Object.values(evidence).find(e => typeof e === "object" && e !== null && e.version === admitted.version);
        if (!historical) throw fail("declaration_revision_unlinked", `${experimentId}:${admitted.version}`);
        const revised = Object.values(evidence).find(e => typeof e === "object" && e !== null && "experimentStatus" in e);
        revision = { historicalVersion: admitted.version, revisedExperimentStatus: typeof revised?.experimentStatus === "string" ? revised.experimentStatus : null };
      }
    }
    const declared = pinned && Array.isArray(producer.dependencies)
      ? (producer.dependencies as { path: string }[]).map(d => d.path) : pinned ? [] : null;
    const check: DeclarationCheck = {
      file: name, sha256: sha256(bytes), kind: legacy ? "legacy-version-declaration" : "model-version-declaration",
      experimentId, modelDefinitionId, version, modelVersionId,
      producer: { module, path, pin: pinned ? "pinned" : "external" },
      closure: null, relation, admittedModelVersionId: admitted?.modelVersionId ?? null, revision, verifiedFiles: found.length,
      accountability,
    };
    checks.push(check);
    if (declared !== null && path !== null) pending.push({ check, declared });
  }
  // Declared dependencies against the producer's actual imports (one closure call for every pinned producer).
  const relative = (path: string) => path.replace(/^services\/quant-engine\//, "");
  const closures = pending.length ? opts.closure([...new Set(pending.map(({ check }) => relative(check.producer.path!)))]) : {};
  for (const { check, declared } of pending) {
    const actual = closures[relative(check.producer.path!)];
    if (!Array.isArray(actual)) throw new Error(`declaration_closure_unavailable:${check.file}`);
    const imported = new Set(actual.map(p => `services/quant-engine/${p}`));
    const listed = new Set(declared);
    const missing = [...imported].filter(p => !listed.has(p)).sort();
    const extra = [...listed].filter(p => !imported.has(p)).sort();
    check.closure = { complete: missing.length === 0, missing, extra };
  }
  // A pending entry names a file on main, or one an open PR adds (`pr`); an entry for neither is removed, never kept.
  for (const entry of pendingList.files) {
    if (!names.includes(entry.file) && entry.pr === undefined) throw new Error(`declaration_pending_stale:${entry.file}`);
  }
  const count = (predicate: (c: DeclarationCheck) => boolean) => checks.filter(predicate).length;
  return immutable({
    declarations: checks, examples,
    totals: {
      declarations: checks.length, examples: examples.length,
      admittedVersion: count(c => c.relation === "admitted_version"), revisionOfAdmitted: count(c => c.relation === "revision_of_admitted"),
      separateProducer: count(c => c.relation === "separate_producer"), noRegisteredExperiment: count(c => c.relation === "no_registered_experiment"),
      externallyPinned: count(c => c.producer.pin === "external"),
      closureComplete: count(c => c.closure?.complete === true), closureIncomplete: count(c => c.closure?.complete === false),
      schemaValidated: checks.length, accountabilityInline: count(c => c.accountability === "inline"),
      accountabilityCompanion: count(c => c.accountability === "companion"), accountabilityPending: count(c => c.accountability === "pending"),
      pendingListed: pendingList.files.length,
    },
  });
}
