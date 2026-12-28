import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bytesDigest } from "@gefi/schemas/domain/common";
import { admissionBundleOptionsFromEnvironment } from "./admission-bundle-runtime.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const file = (name: string) => new Uint8Array(readFileSync(`${root}evaluation/gfm_protocols/${name}`));

describe("the protocol a review reads", () => {
  it("is the version that the evidence names, however many came after it", async () => {
    const { readProtocol } = (await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }))!;
    for (const [id, name] of [["GF-M31", "GF-M31.json"], ["GF-M36", "GF-M36.json"], ["GF-M65", "GF-M65.json"], ["GF-M65", "v2.GF-M65.json"], ["GF-M88", "v3.GF-M88.json"]] as const) {
      expect(await readProtocol!(id, await bytesDigest(file(name))), name).toEqual(file(name));
    }
    // The bundle of GF-M65 was made under v2.
    const { manifest } = JSON.parse(readFileSync(`${root}ci/fixtures/gfm-admission-GF-M65.json`, "utf8"));
    expect(await readProtocol!("GF-M65", manifest.body.parameters.protocolSha256)).toEqual(file("v2.GF-M65.json"));
  });

  it("is absent for a digest or a name that is not registered", async () => {
    const { readProtocol } = (await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: root }))!;
    expect(await readProtocol!("GF-M65", "0".repeat(64))).toBeUndefined();
    expect(await readProtocol!("GF-M99", "0".repeat(64))).toBeUndefined();
    expect(await readProtocol!("plans/GF-M36", await bytesDigest(file("plans/GF-M36.json")))).toBeUndefined();
  });
});
