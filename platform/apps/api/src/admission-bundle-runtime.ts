import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { verifyAdmissionBundle } from "@gefi/schemas/domain/admission-bundle";
import type { AdmissionBundleOptions } from "./admission-bundle-adoption.js";

/** Producer modules a bundle may name: the quant engine's Python sources in the served checkout. */
const PRODUCER_ROOT = "services/quant-engine";
/** Registered GF-M experiment protocols in the same checkout. */
const PROTOCOL_ROOT = "evaluation/gfm_protocols";
/** The generated model evidence register (#1277). */
const REGISTER = "docs/financial/model-evidence-register.json";

/**
 * Admission bundle adoption for the checkout at `GEFI_SOURCE_ROOT` (the platform directory this API runs from).
 * The financial tier's verifier is the package export `@gefi/schemas/domain/admission-bundle` (#1262: the API loads
 * no code from ci/), and a bundle's producer engine is compared with the module that checkout holds at the recorded
 * path. Unset: adoption answers 503.
 */
export async function admissionBundleOptionsFromEnvironment(env: NodeJS.ProcessEnv): Promise<AdmissionBundleOptions | undefined> {
  if (!env.GEFI_SOURCE_ROOT) return;
  const root = resolve(env.GEFI_SOURCE_ROOT);
  const producers = resolve(root, PRODUCER_ROOT) + sep;
  return {
    verify: verifyAdmissionBundle,
    async readProducer(path) {
      const target = resolve(root, path);
      if (!target.startsWith(producers) || !target.endsWith(".py")) return;
      return readFile(target).then(bytes => new Uint8Array(bytes), () => undefined);
    },
    async readProtocol(experimentId) {
      if (!/^GF-M\d{2}$/.test(experimentId)) return;
      return readFile(resolve(root, PROTOCOL_ROOT, `${experimentId}.json`)).then(bytes => new Uint8Array(bytes), () => undefined);
    },
    async readRegisterRow(modelDefinitionId) {
      const text = await readFile(resolve(root, REGISTER), "utf8").catch(() => undefined);
      if (text === undefined) return;
      const { models } = JSON.parse(text) as { models: { definitionId: string }[] };
      return models.find(row => row.definitionId === modelDefinitionId);
    },
  };
}
