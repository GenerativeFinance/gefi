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

  it("names the earlier version it extends by digest, and never itself (#1835)", () => {
    const sha256 = "a".repeat(64);
    expect(edited(p => { p.extends = { version: "v0", sha256 }; })).toBeNull();
    expect(edited(p => { p.extends = { version: p.version, sha256 }; })).toBe("extends.version");
    expect(edited(p => { p.extends = { version: "v0", sha256: "a" }; })).toBe("extends.sha256");
    expect(edited(p => { p.extends = { version: "v0", sha256, population: {} }; })).toBe("extends.population");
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

  it("matches the committed JSON Schema", () => {
    expect(JSON.parse(readFileSync(new URL("./research-protocol.schema.json", import.meta.url), "utf8"))).toEqual(researchProtocolJsonSchema());
  });
});
