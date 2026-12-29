import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { protocolViolation, researchProtocolJsonSchema } from "./research-protocol";

type Json = Record<string, any>;
const template = () => JSON.parse(readFileSync(new URL("../../../../domain/examples/research-protocol.template.v1.json", import.meta.url), "utf8")) as Json;
const edited = (edit: (p: Json) => void) => { const p = template(); edit(p); return protocolViolation(p); };

/** Every object in the template, by path. */
const objects = (value: unknown, path: (string | number)[] = []): (string | number)[][] =>
  Array.isArray(value) ? value.flatMap((v, i) => objects(v, [...path, i]))
    : value && typeof value === "object" ? [path, ...Object.entries(value).flatMap(([k, v]) => objects(v, [...path, k]))] : [];
const at = (value: Json, path: (string | number)[]) => path.reduce<Json>((v, k) => v[k], value);

describe("research protocol schema (#1268)", () => {
  it("accepts the fictional template", () => expect(protocolViolation(template())).toBeNull());

  it("refuses an unknown key at every level and names it", () => {
    const paths = objects(template());
    expect(paths.length).toBe(20);
    for (const path of paths) expect(edited(p => { at(p, path).unknownKey = 1; })).toBe([...path, "unknownKey"].join("."));
  });

  it("refuses every missing key at every level and names it", () => {
    for (const path of objects(template())) for (const key of Object.keys(at(template(), path))) {
      expect(edited(p => { delete at(p, path)[key]; }), [...path, key].join(".")).toBe([...path, key].join("."));
    }
  });

  it("requires a rationale for each threshold and holds an exact invariant to eq (#1258 row 1, proposed)", () => {
    expect(edited(p => { p.criteria[1].rationale = " "; })).toBe("criteria.1.rationale");
    expect(edited(p => { p.criteria[0].operator = "lte"; })).toBe("criteria.0.operator");
    expect(edited(p => { p.criteria[1].operator = "interval_below_zero"; })).toBe("criteria.1.operator");
  });

  it("lets previously viewed data be exploratory only (#1258 row 2, proposed)", () => {
    expect(edited(p => { p.data.priorAccess.designation = "confirmatory"; })).toBe("data.priorAccess.designation");
    expect(edited(p => { p.data.priorAccess = { kind: "not_viewed", designation: "confirmatory", statement: "Not opened." }; })).toBeNull();
    expect(edited(p => { p.data.priorAccess = { kind: "registered_before_access", designation: "confirmatory" }; })).toBe("data.priorAccess.accessLog");
  });

  it("ties criteria to registered metrics and refuses duplicate ids", () => {
    expect(edited(p => { p.criteria[0].metricId = "absent"; })).toBe("criteria.0.metricId");
    expect(edited(p => { p.criteria[0].unit = "ratio"; })).toBe("criteria.0.unit");
    for (const key of ["metrics", "baselines", "criteria"]) expect(edited(p => { p[key].push(p[key][0]); })).toBe(key);
    expect(edited(p => { p.data.sources.push(p.data.sources[0]); })).toBe("data.sources");
  });

  it("requires a digest and a dated cutoff for a source snapshot", () => {
    const snapshot = (sha256: string | null) => (p: Json) => { Object.assign(p.data.sources[0], { origin: "source_snapshot", snapshotSha256: sha256 }); };
    expect(edited(snapshot(null))).toBe("data.sources.0.snapshotSha256");
    expect(edited(snapshot("a".repeat(64)))).toBe("data.informationCutoff");
    expect(edited(p => { snapshot("a".repeat(64))(p); p.data.informationCutoff = { kind: "timestamp", at: "2026-11-30T00:00:00Z" }; })).toBeNull();
  });

  it("never lets an early stop pass, and never claims results registered late", () => {
    expect(edited(p => { p.stoppingRule.onEarlyStop = "passed"; })).toBe("stoppingRule.onEarlyStop");
    expect(edited(p => { p.declaredBeforeExecution = false; })).toBe("declaredBeforeExecution");
  });

  it("adds the catalogue revision and the generator as optional, closed fields (#1835)", () => {
    const revision = () => ({ supersedes: { path: "evaluation/gfm_protocols/GF-M88.json", version: "v1", sha256: "a".repeat(64) }, change: "Typed randomness" });
    const revised = (edit: (p: Json) => void) => edited(p => {
      Object.assign(p, { version: "v2", catalogueRevision: revision() });
      p.environment.randomness.generator = "pcg32";
      edit(p);
    });
    expect(revised(() => {})).toBeNull();
    expect(edited(p => { p.environment.randomness.generator = "pcg32"; })).toBeNull();
    expect(edited(p => { p.environment.randomness.generator = " "; })).toBe("environment.randomness.generator");
    expect(edited(p => { p.environment.randomness = { kind: "deterministic", generator: "pcg32" }; })).toBe("environment.randomness.generator");
    expect(revised(p => { p.environment.randomness.streams = [54, 55]; })).toBeNull();
    expect(revised(p => { p.environment.randomness.streams = []; })).toBe("environment.randomness.streams");
    expect(revised(p => { p.environment.randomness.streams = [54, 55, 55]; })).toBe("environment.randomness.streams");
    expect(edited(p => { p.environment.randomness.seeds = [42, 7, 42]; })).toBe("environment.randomness.seeds");
    for (const key of ["seeds", "streams"]) for (const bad of [-1, true, 1.5]) {
      expect(revised(p => { p.environment.randomness[key] = [bad]; })).toBe(`environment.randomness.${key}.0`);
    }
    expect(edited(p => { p.environment.randomness = { kind: "deterministic", streams: [54] }; })).toBe("environment.randomness.streams");
    expect(revised(p => { p.catalogueRevision.population = {}; })).toBe("catalogueRevision.population");
    expect(revised(p => { p.catalogueRevision.supersedes.note = "x"; })).toBe("catalogueRevision.supersedes.note");
    for (const key of ["path", "version", "sha256"]) expect(revised(p => { delete p.catalogueRevision.supersedes[key]; })).toBe(`catalogueRevision.supersedes.${key}`);
    expect(revised(p => { p.catalogueRevision.supersedes.path = "evaluation/other/GF-M88.json"; })).toBe("catalogueRevision.supersedes.path");
    expect(revised(p => { p.version = "v1"; })).toBe("catalogueRevision.supersedes.version");
    expect(revised(p => { p.data.priorAccess = { kind: "not_viewed", designation: "exploratory", statement: "Not opened." }; })).toBe("data.priorAccess.kind");
    expect(revised(p => { delete p.environment.randomness.generator; })).toBe("environment.randomness.generator");
    expect(revised(p => { p.environment.randomness = { kind: "deterministic" }; })).toBeNull();
  });

  it("lets a first catalogue version pin its own plan, and nothing else", () => {
    const planned = (edit: (p: Json) => void) => edited(p => {
      Object.assign(p, { experimentId: "GF-M36", cataloguePlan: { path: "evaluation/gfm_protocols/plans/GF-M36.json", sha256: "a".repeat(64) } });
      p.environment.randomness = { kind: "deterministic" };
      edit(p);
    });
    expect(planned(() => {})).toBeNull();
    expect(planned(p => { p.cataloguePlan.path = "evaluation/gfm_protocols/GF-M36.json"; })).toBe("cataloguePlan.path");
    expect(planned(p => { p.cataloguePlan.path = "evaluation/gfm_protocols/plans/GF-M35.json"; })).toBe("cataloguePlan.path");
    expect(planned(p => { p.cataloguePlan.population = {}; })).toBe("cataloguePlan.population");
    for (const key of ["path", "sha256"]) expect(planned(p => { delete p.cataloguePlan[key]; })).toBe(`cataloguePlan.${key}`);
    expect(planned(p => { p.environment.randomness = { kind: "seeded", seeds: [1] }; })).toBe("environment.randomness.generator");
    expect(planned(p => {
      Object.assign(p, { version: "v2", catalogueRevision: { supersedes: { path: "evaluation/gfm_protocols/GF-M36.json", version: "v1", sha256: "a".repeat(64) }, change: "x" } });
      p.data.priorAccess = { kind: "previously_viewed", designation: "exploratory", statement: "x" };
    })).toBe("cataloguePlan");
  });

  it("matches the committed JSON Schema", () => {
    expect(JSON.parse(readFileSync(new URL("./research-protocol.schema.json", import.meta.url), "utf8"))).toEqual(researchProtocolJsonSchema());
  });
});
