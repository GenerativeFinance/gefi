// Shows that this API can run the models it offers, with the Python and the files it will use. Two uses, both in the image:
//   node node_modules/tsx/dist/cli.mjs scripts/check-model-runtime.mts           # every model version loads
//   … scripts/check-model-runtime.mts --run < cases.json                         # also runs [{ version, input, outputSha256 }]
// A case passes only when the model returns exactly the recorded output. Nothing is stored and no service is called.
import assert from "node:assert/strict";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { bytesDigest, canonical } from "@gefi/schemas/domain/common";
import { admissionBundleOptionsFromEnvironment } from "../src/admission-bundle-runtime.js";
import { valuationOptionsFromEnvironment } from "../src/valuation-producer.js";

const platform = fileURLToPath(new URL("../../..", import.meta.url));
const producers = await valuationOptionsFromEnvironment({ GEFI_VALUATION_PYTHON: process.env.GEFI_VALUATION_PYTHON ?? "/usr/local/bin/python3.12" });
const bundles = await admissionBundleOptionsFromEnvironment({ GEFI_SOURCE_ROOT: process.env.GEFI_SOURCE_ROOT ?? platform });
assert.ok(producers?.size && bundles);
for (const [id, { definitionId }] of producers) assert.ok(await bundles.readRegisterRow?.(definitionId), `${id}: no row in the model evidence register`);
const cases = process.argv.includes("--run") ? JSON.parse(await text(process.stdin)) as { version: string; input: Record<string, unknown>; outputSha256: string }[] : [];
for (const { version, input, outputSha256 } of cases) {
  const result = await producers.get(version)!.produce(input);
  assert.ok("output" in result, `${version}: ${JSON.stringify(result)}`);
  assert.equal(await bytesDigest(Buffer.from(canonical(result.output))), outputSha256, `${version}: another output than recorded`);
}
console.log(JSON.stringify({ loaded: producers.size, ran: cases.map(({ version }) => version) }));
