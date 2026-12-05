import sourceLibrary from "../../../../../tasks/prompt-library.json";
import { describe, expect, it } from "vitest";
import catalogue from "./catalogue.v1.json";
import webProjection from "../../../../apps/web/src/lib/m8/catalogue-definitions.json";
import { ModelDefinition, ModelVersion, capabilityResponse, validateRegistry } from "./models";
import { canonical, digest } from "./common";

const source = sourceLibrary.models;
describe("92-model definition registry", () => {
  it("maps every source identity, slug, name and category exactly once", () => {
    const rows = validateRegistry(catalogue);
    expect(rows.map((m) => [m.sourceId, m.slug, m.name, m.family])).toEqual(source.map((m: { id: string; slug: string; name: string; category: string }) => [m.id, m.slug, m.name, m.category]));
    expect(rows.every((m) => m.initialExperimentStatus === "not_run" && m.availability === "planned")).toBe(true);
  });
  for (const capability of ["deterministic", "prediction", "generative", "narrative", "federation", "genuine_proof"] as const)
    it(`does not infer ${capability} from marketing specifications`, () => {
      for (const row of validateRegistry(catalogue)) expect(capabilityResponse(row, undefined, capability).status).toBe("blocked");
    });
  it("serves the web catalogue view from the same model and experiment identities (#81)", () => {
    const rows = validateRegistry(catalogue);
    expect(webProjection.map((m: { id: string; experimentId: string; slug: string; name: string; category: string }) =>
      [m.id, m.experimentId, m.slug, m.name, m.category])).toEqual(rows.map((m) => [m.id, m.experimentId, m.slug, m.name, m.family]));
  });
  it("rejects missing/duplicate/reordered identities", () => {
    expect(() => validateRegistry(catalogue.slice(1))).toThrow();
    expect(() => validateRegistry([...catalogue.slice(0, 91), catalogue[0]])).toThrow();
    expect(() => validateRegistry([...catalogue].reverse())).toThrow();
  });
  it("rejects a planned definition claiming an engine capability", () => {
    expect(ModelDefinition.safeParse({ ...catalogue[0], capabilities: ["genuine_proof"] }).success).toBe(false);
  });
  it("requires pinned executable/configuration/environment artifacts and evidence for a version", () => {
    expect(ModelVersion.safeParse({ id: "v1", definitionId: catalogue[0].id, version: "1" }).success).toBe(false);
  });
  it("does not grant implemented availability from merely plausible evidence IDs", () => {
    const definition = ModelDefinition.parse({ ...catalogue[0], availability: "implemented", capabilities: ["prediction"] });
    const artifact = { id: "artifact-1", sha256: "a".repeat(64), bytes: 1, mediaType: "application/octet-stream" };
    const version = ModelVersion.parse({ schemaVersion: definition.schemaVersion, id: "version-1", definitionId: definition.id, version: "v1", engine: artifact, configuration: artifact, environment: artifact, capabilities: ["prediction"], acceptedEvidenceIds: ["unknown-evidence"] });
    expect(capabilityResponse(definition, version, "prediction").status).toBe("blocked");
    expect(capabilityResponse(definition, version, "prediction", () => false).status).toBe("blocked");
  });
  it("domain digest is order-invariant, domain-separated and rejects ambiguous values", async () => {
    expect(await digest("manifest", { a: 1, b: 2 })).toBe(await digest("manifest", { b: 2, a: 1 }));
    expect(await digest("manifest", { a: 1 })).not.toBe(await digest("result", { a: 1 }));
    for (const value of [undefined, NaN, Infinity, -0, Number.MAX_SAFE_INTEGER + 1, new Date(), Array(1)]) expect(() => canonical(value)).toThrow();
  });
});
