import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import type { ModelVersion } from "@gefi/schemas/domain/models";
import { runProducerCommand } from "./cash-producer.js";

// The declaration and every imported module are verified independently of the reviewed revision.
const initialValuationRevision = "fed44fd537d693ddaac007bafb2c602cd1d75c1c";
const quant = new URL("../../../services/quant-engine/", import.meta.url);
const catalogue = {
  "liquidation-1_0_0": {
    definitionId: "model-liquidation-valuation", module: "liquidation", tag: "liquidation-1.0.0",
    sourceRevision: initialValuationRevision,
    declarationDigest: "6b61235d67b4f279b4f0b37cc564170394209a1fbf2ea6d69bf0434202a0f31a",
    dependencies: ["cap_table", "discounting", "waterfall"],
  },
  "real-options-1_0_0": {
    definitionId: "model-real-options-valuation", module: "real_options", tag: "real-options-1.0.0",
    sourceRevision: initialValuationRevision,
    declarationDigest: "cb0f94725e825d121e98f2fc2b4c511d7989d3fd9efad01fb3d8b3d93808f988",
    dependencies: [],
  },
  "spin-off-1_0_0": {
    definitionId: "model-spin-off-model", module: "spin_off", tag: "spin-off-1.0.0",
    sourceRevision: "475908a2c524099807b127ce323b7877deb8605e",
    declarationDigest: "1330be6ac4ce0e987813fb0a910bd40ff6a40f70184b8cf75f09e602cf1e6386",
    dependencies: ["cap_table", "waterfall", "discounting"],
  },
  "carve-out-1_0_0": {
    definitionId: "model-carve-out-model", module: "carve_out", tag: "carve-out-1.0.0",
    sourceRevision: "475908a2c524099807b127ce323b7877deb8605e",
    declarationDigest: "5cf8985cbc607e31d54088040c40a7422e8b779cf51f5c81ff72a666c9077b73",
    dependencies: ["spin_off", "cap_table", "waterfall", "discounting"],
  },
  "lease-buy-1_0_0": {
    definitionId: "model-lease-vs-buy-analyzer", module: "lease_buy", entry: "lease_vs_buy", tag: "lease-buy-1.0.0",
    sourceRevision: "a9482fc09bc444782bba7d306d7196a834530dd2",
    declarationDigest: "a3a45407448b5b6938d6bee27200213a5b60827944284944633d8e81f556d57b",
    dependencies: ["discounting"],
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
  spin_off: "6796201ec4836c95fd7d04887754a2b709d28f79e82e9433e6dd947e5d090638",
  carve_out: "304445efd92608da44657aaa2c82d5fcc764b5141f5089ad2af95760a9e9cecc",
  lease_buy: "694a37cf6744b59239b2a46269e8b858a2ac6f6edb7733622974572b59982209",
} as const;
const run = `
import importlib, json, sys
sys.path.insert(0, sys.argv[1])
from gefi_quant.cash import NumericalError
module = importlib.import_module("gefi_quant." + sys.argv[2])
try:
    result = getattr(module, sys.argv[3])(json.load(sys.stdin))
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
    const producer: ValuationProducer = {
      definitionId: spec.definitionId, tag: spec.tag, sourceRevision: spec.sourceRevision, environmentDigest,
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
          const entry = "entry" in spec ? spec.entry : spec.module;
          const result = await runProducerCommand(python, ["-I", "-S", "-B", "-c", run, dir, spec.module, entry],
            valuationArtifactBytes, canonical(input));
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
