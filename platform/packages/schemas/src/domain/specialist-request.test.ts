import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SpecialistRequest } from "./specialist-request";

type Case = { name: string; set?: Record<string, unknown>; remove?: string[]; accepted: boolean };
const file = JSON.parse(readFileSync(new URL("../../../../ci/intelligence/specialists/fixtures/application-v1.json", import.meta.url), "utf8")) as { request: Record<string, unknown>; cases: Case[] };
const build = ({ set = {}, remove = [] }: Case) => Object.fromEntries(Object.entries({ ...file.request, ...set }).filter(([key]) => !remove.includes(key)));

describe("a specialist request", () => {
  it.each(file.cases)("$name", c => { expect(SpecialistRequest.safeParse(build(c)).success).toBe(c.accepted); });

  it("refuses deep nesting without an exception, and keeps the arguments as received", () => {
    const deep = JSON.parse(`${"[".repeat(5000)}${"]".repeat(5000)}`) as unknown;
    expect(SpecialistRequest.safeParse({ ...file.request, arguments: { deep } }).success).toBe(false);
    expect(SpecialistRequest.parse(file.request)).toEqual(file.request);
  });

  it("has a size limit, counted in bytes", () => {
    const sized = (text: string) => SpecialistRequest.safeParse({ ...file.request, arguments: { text } }).success;
    expect([sized("a".repeat(15_000)), sized("é".repeat(15_000))]).toEqual([true, false]);
  });
});
