import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import type { ModelVersion } from "@gefi/schemas/domain/models";
import { runProducerCommand } from "./cash-producer.js";

// Reviewed declaration revision. The declaration and every imported module are verified independently.
const sourceRevision = "fed44fd537d693ddaac007bafb2c602cd1d75c1c";
const transactionSourceRevision = "8962b56b4671f6d2f969f2fa02467ec0a4c424b9";
const quant = new URL("../../../services/quant-engine/", import.meta.url);
const catalogue = {
  "liquidation-1_0_0": {
    definitionId: "model-liquidation-valuation", module: "liquidation", tag: "liquidation-1.0.0",
    declarationDigest: "6b61235d67b4f279b4f0b37cc564170394209a1fbf2ea6d69bf0434202a0f31a",
    dependencies: ["cap_table", "discounting", "waterfall"],
  },
  "real-options-1_0_0": {
    definitionId: "model-real-options-valuation", module: "real_options", tag: "real-options-1.0.0",
    declarationDigest: "cb0f94725e825d121e98f2fc2b4c511d7989d3fd9efad01fb3d8b3d93808f988",
    dependencies: [],
  },
  "merger-1_0_0": {
    definitionId: "model-merger-model", module: "merger", tag: "merger-1.0.0",
    declarationDigest: "c2506e7d9ab734065d84a0f7184b96d6fbf56b760ae29d8c5b0245b50edd2b72",
    dependencies: ["cap_table", "discounting", "purchase_allocation"],
    transactionContext: "root",
  },
  "accretion-dilution-1_0_0": {
    definitionId: "model-accretion-dilution", module: "accretion_dilution", tag: "accretion-dilution-1.0.0",
    declarationDigest: "11478fc2eac6500a0b6c8798441cf1545ddb70e9412603706f2762cb2e6ffba2",
    dependencies: ["cap_table", "discounting", "purchase_allocation", "merger"],
    transactionContext: "transaction",
  },
} as const;
const moduleHashes = {
  __init__: "363980e4e5217ada9858ec7a9153a181a396396af86cd72c057c6f05f066353b",
  cash: "4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f",
  debt: "18276846e0c79251db3592852e7f48a186d57b2ea0c1b8979fa636510a4d353e",
  cap_table: "13e8cc0364e68d18dcf2e99e56135548fc60ae88b05e61c05a21dd647ed8f985",
  discounting: "0eab1f18be249193f5f89490cb1cccc44ab2e630fdc719fa14cab9d7381ba05f",
  waterfall: "011dae66a4615a70a6830d497373fe30ed780183840a68fc7450dd1f2fe48221",
  liquidation: "146513091a4fb0e83bf400e3998976ff7853d4fc228daec6ea3698b9d5dedeb1",
  real_options: "35bc7359082ef884ad284b54a68f628e275bf7c99653c64bfc028f69bfb72209",
  merger: "3dc3abac120f0c3438d919f1721586d2af5765a9466daf1886cdea79eaa1a7c4",
  accretion_dilution: "225488b0ff69298bc472c569849ce058cf42d8f23805405adf7c74f1ec48b408",
  purchase_allocation: "0bcbb992862ad878b629ab28a93ffa6768e7384d94f0177724028fea3f75263b",
} as const;
const run = `
import importlib, json, sys
sys.path.insert(0, sys.argv[1])
from gefi_quant.cash import NumericalError
module = importlib.import_module("gefi_quant." + sys.argv[2])
try:
    result = getattr(module, sys.argv[2])(json.load(sys.stdin))
    json.dump(result, sys.stdout, separators=(",", ":"), allow_nan=False)
except NumericalError as error:
    print(error.code, file=sys.stderr)
    sys.exit(2)
`;

export const valuationArtifactBytes = 4 * 1024 * 1024;
export const supportsValuationVersion = (versionId: string) => Object.hasOwn(catalogue, versionId);

export type ValuationProducer = {
  definitionId: string;
  tag: string;
  sourceRevision: string;
  sourceDigest: string;
  engine: ModelVersion["engine"];
  configuration: ModelVersion["configuration"];
  environmentDigest: string;
  transactionContext?: "root" | "transaction";
  produce(input: Record<string, unknown>): Promise<{ output: unknown; exitCode: 0 } | { reason: string; exitCode: number | null }>;
};
export type ValuationProducers = ReadonlyMap<string, ValuationProducer>;

export async function valuationOptionsFromEnvironment(env: NodeJS.ProcessEnv): Promise<ValuationProducers | undefined> {
  const python = env.GEFI_VALUATION_PYTHON;
  if (python === undefined) return;
  if (!isAbsolute(python)) throw new Error("valuation_python_absolute_path_required");
  const runtime = await runProducerCommand(python, ["-I", "-S", "--version"], 4096);
  if (runtime.exitCode !== 0 || !/^Python 3\.(?:1[1-9]|[2-9][0-9])\./.test(runtime.stdout)) {
    throw new Error("valuation_pinned_runtime_unavailable");
  }
  const executableDigest = await bytesDigest(await readFile(python));
  const environmentDigest = await digest("valuation-python-environment-v1", {
    python: runtime.stdout.trim(), executableDigest, arch: process.arch, platform: process.platform,
  });
  return new Map(await Promise.all(Object.entries(catalogue).map(async ([id, spec]) => {
    const declaration = await readFile(new URL(`declarations/${spec.tag}.json`, quant));
    if (await bytesDigest(declaration) !== spec.declarationDigest) throw new Error("valuation_declaration_unapproved");
    const names = ["__init__", "cash", "debt", spec.module, ...spec.dependencies] as const;
    const entries = await Promise.all(names.map(async name => {
      const bytes = await readFile(new URL(`gefi_quant/${name}.py`, quant));
      if (await bytesDigest(bytes) !== moduleHashes[name]) throw new Error("valuation_producer_source_unapproved");
      return [name, bytes] as const;
    }));
    const primary = entries.find(([name]) => name === spec.module)![1];
    const transactionContext = "transactionContext" in spec ? spec.transactionContext : undefined;
    const producer: ValuationProducer = {
      definitionId: spec.definitionId, tag: spec.tag, environmentDigest, transactionContext,
      sourceRevision: transactionContext ? transactionSourceRevision : sourceRevision,
      sourceDigest: await digest("valuation-module-set-v1", Object.fromEntries(names.map(name => [name, moduleHashes[name]]))),
      engine: { id: `gefi_quant-${spec.module}`, sha256: moduleHashes[spec.module], bytes: primary.length, mediaType: "text/x-python" },
      configuration: { id: `${id}-declaration`, sha256: spec.declarationDigest, bytes: declaration.length, mediaType: "application/json" },
      async produce(input) {
        if (await bytesDigest(await readFile(python)) !== executableDigest) return { reason: "valuation_python_changed", exitCode: null };
        const dir = await mkdtemp(join(tmpdir(), "gefi-valuation-"));
        try {
          const packagePath = join(dir, "gefi_quant");
          await mkdir(packagePath, { mode: 0o700 });
          await Promise.all(entries.map(([name, content]) => writeFile(join(packagePath, `${name}.py`), content, { mode: 0o600 })));
          const result = await runProducerCommand(python, ["-I", "-S", "-B", "-c", run, dir, spec.module], valuationArtifactBytes, canonical(input));
          if (result.exitCode !== 0) {
            const code = result.stderr.trim();
            return { reason: result.exitCode === 2 && /^[A-Z_]{1,64}$/.test(code) ? code : "valuation_producer_execution_failed",
              exitCode: result.exitCode };
          }
          try {
            return { output: JSON.parse(result.stdout) as unknown, exitCode: 0 };
          } catch {
            return { reason: "valuation_producer_response_invalid", exitCode: 0 };
          }
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      },
    };
    return [id, producer] as const;
  })));
}
