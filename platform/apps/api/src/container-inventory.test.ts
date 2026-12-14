// #92: the committed offline container inventory (platform/ci/container_inventory.py) is assessed by the current
// component inventory contract. Python tests prove the scanner reads the same rootfs.tar bytes as this inventory; here
// the TypeScript contract reads them too, and both licence and rights stay unresolved owner decisions.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import type { Admission } from "@gefi/schemas/domain/common";
import { assessDistribution, type PackageScan, type RightsResolver } from "@gefi/schemas/domain/components";

const expected = new URL("../../../ci/fixtures/container-inventory/expected/", import.meta.url);
const quant = new URL("../../../ci/fixtures/container-inventory/quant/expected/", import.meta.url);
const web = new URL("../../../ci/fixtures/container-inventory/web/expected/", import.meta.url);
const api = new URL("../../../ci/fixtures/container-inventory/api/expected/", import.meta.url);
const verifier = new URL("../../../ci/fixtures/container-inventory/verifier/expected/", import.meta.url);
const admission: Admission = { subjectId: "controlled-inspection", tenantId: "service-release", projectIds: ["platform-containers"],
  permissions: ["artifacts:publish"] };
const unresolved: RightsResolver = { decision: () => undefined, datasetPolicy: () => undefined };
const now = "2026-12-09T00:00:00Z";
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes).replace(/\0.*$/s, "");

type Entry = { path: string; data: Uint8Array };
// The scanner accepts only a flat tar of regular files; the producer writes exactly that.
function entries(tar: Uint8Array): Entry[] {
  const found: Entry[] = [];
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const name = text(header.subarray(0, 100)); const prefix = text(header.subarray(345, 500));
    const size = Number.parseInt(text(header.subarray(124, 136)).trim(), 8);
    expect([0, 48]).toContain(header[156]);
    const start = offset + 512;
    found.push({ path: prefix ? `${prefix}/${name}` : name, data: tar.slice(start, start + size) });
    offset = start + Math.ceil(size / 512) * 512;
  }
  return found;
}
function scanOf(tar: Uint8Array): PackageScan {
  const files = entries(tar).map(({ path, data }) => ({ path, sha256: sha256(data), bytes: data.length }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  return { artifactDigest: sha256(tar), artifactBytes: tar.length, files };
}
function committed(directory = expected) {
  const tar = new Uint8Array(readFileSync(new URL("rootfs.tar", directory)));
  const inventory = JSON.parse(readFileSync(new URL("inventory.json", directory), "utf8"));
  return { tar, inventory, scan: scanOf(tar) };
}
const assess = (inventory: unknown, scan: PackageScan) => assessDistribution(inventory, { scan: async () => scan }, unresolved, now, admission);
const reasons = (failures: { componentId: string; reason: string }[]) => failures.map(({ componentId, reason }) => `${componentId}:${reason}`).sort();

it.each([["Debian fixture", expected, 3, 0], ["quant (Python) fixture", quant, 5, 1], ["web (Node) fixture", web, 9, 1], ["api (Debian and Node) fixture", api, 9, 1],
  ["verifier (Debian and release binary) fixture", verifier, 5, 0]] as const)(
  "binds the committed %s inventory to the exact rootfs bytes and blocks every component on owner decisions", async (_, directory, count, firstParty) => {
  const { tar, inventory, scan } = committed(directory);
  expect(inventory.components).toHaveLength(count);
  expect(inventory.candidate).toMatchObject({ sha256: sha256(tar), bytes: tar.length });
  expect(scan.files).toEqual(inventory.files.map(({ path, sha256, bytes }: PackageScan["files"][number]) => ({ path, sha256, bytes })));
  const decision = await assess(inventory, scan);
  expect(decision.status).toBe("blocked");
  // the receipt names the exact candidate the inventory declared, from the scanned bytes
  expect(decision).toMatchObject({ inventoryId: inventory.id, candidateDigest: inventory.candidate.sha256, sourceRevision: inventory.sourceRevision });
  const ids = inventory.components.map(({ id }: { id: string }) => id);
  expect(reasons((decision as { failures: { componentId: string; reason: string }[] }).failures)).toEqual(
    ids.flatMap((id: string) => [`${id}:exact_component_rights_unresolved_or_prohibited`, `${id}:software_license_unresolved`]).sort());
  // first-party code carries the owner's licence identifier yet stays blocked: no licence text ships and no rights decision exists
  for (const component of inventory.components.filter(({ kind }: { kind: string }) => kind === "code")) {
    expect(component.softwareLicenseExpression).toBe("LicenseRef-GeFi-Proprietary");
    expect(ids).toContain(component.embeddedIn);
  }
  expect(inventory.components.filter(({ kind }: { kind: string }) => kind === "code")).toHaveLength(firstParty);
});

it("reports a required copyright notice that is absent from the packaged bytes", async () => {
  const { inventory, scan } = committed();
  const owner = inventory.components.find(({ name }: { name: string }) => name === "libfixture1");
  const [notice] = owner.requiredTexts;
  scan.files = scan.files.filter(({ path }) => path !== notice.path);
  inventory.files = inventory.files.filter(({ path }: { path: string }) => path !== notice.path);
  const decision = await assess(inventory, scan) as { status: string; failures: { componentId: string; reason: string }[] };
  expect(decision.status).toBe("blocked");
  expect(decision.failures).toContainEqual(expect.objectContaining({ componentId: owner.id, reason: "required_license_notice_or_attribution_missing" }));
});

it("refuses a scan of different candidate bytes", async () => {
  const { tar, inventory } = committed();
  const other = tar.slice(); other[other.length - 1] ^= 1;
  const decision = await assess(inventory, scanOf(other)) as { status: string; failures: { reason: string }[] };
  expect(decision.status).toBe("blocked");
  expect(decision.failures.map(({ reason }) => reason)).toContain("candidate_artifact_mismatch");
});

it("reports a Python distribution's licence file that is absent from the packaged bytes", async () => {
  const { inventory, scan } = committed(quant);
  const owner = inventory.components.find(({ name }: { name: string }) => name === "fixture-web");
  const [notice] = owner.requiredTexts;
  expect(notice.path).toMatch(/fixture_web-1\.4\.0\.dist-info\/licenses\/LICENSE$/);
  scan.files = scan.files.filter(({ path }) => path !== notice.path);
  inventory.files = inventory.files.filter(({ path }: { path: string }) => path !== notice.path);
  const decision = await assess(inventory, scan) as { status: string; failures: { componentId: string; reason: string }[] };
  expect(decision.failures).toContainEqual(expect.objectContaining({ componentId: owner.id, reason: "required_license_notice_or_attribution_missing" }));
});

it("reports a nested Node package's licence file that is absent from the packaged bytes", async () => {
  const { inventory, scan } = committed(web);
  const owner = inventory.components.find(({ name }: { name: string }) => name === "fixture-dep");
  const [notice] = owner.requiredTexts;
  expect(notice.path).toBe("opt/tool/node_modules/fixture-cli/node_modules/fixture-dep/LICENSE.md");
  scan.files = scan.files.filter(({ path }) => path !== notice.path);
  inventory.files = inventory.files.filter(({ path }: { path: string }) => path !== notice.path);
  const decision = await assess(inventory, scan) as { status: string; failures: { componentId: string; reason: string }[] };
  expect(decision.failures).toContainEqual(expect.objectContaining({ componentId: owner.id, reason: "required_license_notice_or_attribution_missing" }));
});

it("refuses packaged file bytes that differ from the inventory", async () => {
  const { inventory, scan } = committed();
  scan.files = scan.files.map((file) => file.path === "opt/app/new.txt" ? { ...file, sha256: "0".repeat(64) } : file);
  const decision = await assess(inventory, scan) as { status: string; failures: { reason: string }[] };
  expect(decision.status).toBe("blocked");
  expect(decision.failures.map(({ reason }) => reason)).toContain("uninventoried_or_changed_packaged_file");
});

it("refuses a verifier image that does not ship a notice required for its release binary", async () => {
  // Which notices the binary needs is an owner decision (#656 ships LICENSE and NOTICE beside the native candidate);
  // whatever is required, an image without those bytes is refused, and the binary's own digest is unchanged.
  const { inventory, scan } = committed(verifier);
  const image = inventory.components.find(({ kind }: { kind: string }) => kind === "native_package");
  const binary = scan.files.find(({ path }) => path === "usr/local/bin/gefi-zk-verifier");
  expect(image.payloadPaths).toContain(binary?.path);
  image.requiredTexts = [{ path: "usr/share/doc/gefi-zk-verifier/LICENSE", sha256: "0".repeat(64), role: "license" }];
  const decision = await assess(inventory, scan) as { status: string; failures: { componentId: string; reason: string }[] };
  expect(decision.status).toBe("blocked");
  expect(decision.failures).toContainEqual(expect.objectContaining({ componentId: image.id, reason: "required_license_notice_or_attribution_missing" }));
  expect(scan.files.find(({ path }) => path === "usr/local/bin/gefi-zk-verifier")).toEqual(binary);
});
