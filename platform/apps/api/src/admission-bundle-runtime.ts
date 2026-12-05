import { readFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { AdmissionBundleOptions } from "./admission-bundle-adoption.js";

/** Producer modules a bundle may name: the quant engine's Python sources in the served checkout. */
const PRODUCER_ROOT = "services/quant-engine";

/**
 * Admission bundle adoption for the checkout at `GEFI_SOURCE_ROOT` (the platform directory this API runs from).
 * The financial tier's own verifier (`ci/gfm-admission-bundle.mts`) is loaded from that checkout, and a bundle's
 * producer engine is compared with the module that checkout holds at the recorded path. Unset: adoption answers 503.
 */
export async function admissionBundleOptionsFromEnvironment(env: NodeJS.ProcessEnv): Promise<AdmissionBundleOptions | undefined> {
  if (!env.GEFI_SOURCE_ROOT) return;
  const root = resolve(env.GEFI_SOURCE_ROOT);
  const verifier = await import(pathToFileURL(join(root, "ci/gfm-admission-bundle.mts")).href) as
    { verifyAdmissionBundle: AdmissionBundleOptions["verify"] };
  const producers = resolve(root, PRODUCER_ROOT) + sep;
  return {
    verify: verifier.verifyAdmissionBundle,
    async readProducer(path) {
      const target = resolve(root, path);
      if (!target.startsWith(producers) || !target.endsWith(".py")) return;
      return readFile(target).then(bytes => new Uint8Array(bytes), () => undefined);
    },
  };
}
