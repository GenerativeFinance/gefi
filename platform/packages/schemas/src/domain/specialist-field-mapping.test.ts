import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { digest } from "./common";
import { bindFields, runMapped, type AdmittedRun, type FieldMapping, type MappingSession } from "./specialist-field-mapping";

type Tree = Record<string, unknown>;
type Moment = { session?: Tree; record?: Tree; record_remove?: string[]; revoke_record?: boolean; copies?: number };
type Case = Moment & { name: string; reason: string | null; request?: Tree; remove?: string[]; reversed?: boolean; replace?: [string, string]; text?: string; unsealed?: boolean; mapping?: Tree; varies?: string[]; then?: Moment };
type File = { session: Tree; record: AdmittedRun; request: { arguments: { fields: unknown[] } }; mapping: FieldMapping; cases: Case[] };
const file = JSON.parse(readFileSync(new URL("../../../../ci/intelligence/specialists/fixtures/field-mapping-v1.json", import.meta.url), "utf8")) as File;

function edit<T>(value: T, changes: Tree = {}, remove: string[] = []): T {
  const out = structuredClone(value);
  for (const [path, next] of [...Object.entries(changes), ...remove.map(path => [path, undefined] as const)]) {
    const keys = path.split("."), last = keys.pop()!;
    const node = keys.reduce<unknown>((at, key) => (at as Tree)[key], out) as Tree;
    if (!remove.includes(path)) node[last] = next;
    else if (Array.isArray(node)) node.splice(Number(last), 1);
    else delete node[last];
  }
  return out;
}
async function moment(c: Case & Moment) {
  let record = edit(file.record, c.record, c.record_remove);
  if (!c.unsealed) { const { record_digest: _, ...body } = record; record = { ...body, record_digest: await digest("gefi.intel.admitted-run.v1", body) }; }
  const { max_age_days: maxAgeDays, ...rest }: Tree = { ...file.session, ...c.session, ...(c.revoke_record ? { revoked: [record.record_digest] } : {}) };
  return { session: { ...rest, maxAgeDays } as unknown as MappingSession, records: Array.from({ length: c.copies ?? 1 }, () => record) };
}
function textOf(c: Partial<Case>) {
  if (c.text !== undefined) return c.text;
  const request = edit(file.request, c.request, c.remove);
  if (c.reversed) request.arguments.fields.reverse();
  const text = JSON.stringify(request);
  if (!c.replace) return text;
  expect(text).toContain(c.replace[0]);
  return text.replace(c.replace[0], () => c.replace![1]);
}
async function play(c: Case, tool: (mapping: FieldMapping) => Promise<string>) {
  const moments = [await moment(c), await moment({ ...c, ...c.then })];
  return runMapped(textOf(c), async () => moments.shift()!, tool);
}
const without = (value: object, keys: string[] = []) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

describe("the fields behind a runway explanation", () => {
  it.each(file.cases)("$name", async c => {
    const calls: FieldMapping[] = [], answer = await play(c, async mapping => { calls.push(mapping); return "ran"; });
    if (c.reason !== null) {
      expect(answer).toEqual({ status: "refused", reason: c.reason, mapping: null, result: null });
      return expect(calls).toEqual([]);
    }
    expect(answer).toMatchObject({ status: "completed", reason: null, result: "ran" });
    expect(calls).toEqual([answer.mapping]);
    expect(without(answer.mapping!, c.varies)).toEqual(without(edit(file.mapping, c.mapping), c.varies));
  });

  it("reads every shared case", () => { expect(file.cases.length).toBeGreaterThanOrEqual(95); });

  it("does not turn a tool failure into a refusal, or a refusal into a result", async () => {
    await expect(play({ name: "", reason: null }, async () => { throw new Error("tool"); })).rejects.toThrow("tool");
    const now = await moment({ name: "", reason: null });
    await expect(bindFields("{}", now.session, now.records)).rejects.toThrow("request_invalid");
  });

  it("refuses text that is not valid Unicode, or not text", async () => {
    const now = await moment({ name: "", reason: null });
    for (const text of [textOf({}).replace("request-1", "\ud800"), null as unknown as string]) await expect(bindFields(text, now.session, now.records)).rejects.toThrow("json_not_exact");
  });

  it("does not repeat the request in a refusal", async () => {
    const now = await moment({ name: "", reason: null });
    for (const c of [{ text: "synthetic-private-value" }, { request: { "arguments.run": "synthetic-private-value" } }, { request: { "arguments.fields.0.name": "synthetic-private-value" } }, { request: { "arguments.fields.0.value": "synthetic-private-value" } }]) {
      const answer = await runMapped(textOf(c), async () => now, async () => expect.unreachable());
      expect(answer.status).toBe("refused");
      expect(JSON.stringify(answer)).not.toContain("synthetic-private-value");
    }
  });
});
