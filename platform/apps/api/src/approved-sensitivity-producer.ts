import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import type { ApprovedProducer } from "./approved-runs.js";
import { runProducerCommand } from "./cash-producer.js";

/** `approved_sensitivity` and everything it imports. A changed file is refused until its digest is reviewed here. */
const modules: Record<string, string> = {
  __init__: "363980e4e5217ada9858ec7a9153a181a396396af86cd72c057c6f05f066353b",
  cash: "4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f",
  debt: "18276846e0c79251db3592852e7f48a186d57b2ea0c1b8979fa636510a4d353e",
  discounting: "0eab1f18be249193f5f89490cb1cccc44ab2e630fdc719fa14cab9d7381ba05f",
  vc_valuation: "9da59aef0cb1cd99f89cbb0e894e8a52cf41cacff189fe75d05d7bcc87e06017",
  venture_sensitivity: "ceb6c088c7c5a1ea3a43a505a61b12472f391f240987c269ca02f0f26f0dfbcc",
};
const quant = new URL("../../../services/quant-engine/gefi_quant/", import.meta.url);
const run = `
import json, sys
sys.path.insert(0, sys.argv[1])
from gefi_quant.cash import NumericalError
from gefi_quant.venture_sensitivity import approved_sensitivity
try:
    given = json.load(sys.stdin)
    json.dump(approved_sensitivity(given["request"], given["changes"]), sys.stdout, separators=(",", ":"), allow_nan=False)
except NumericalError as error:
    print(error.code, file=sys.stderr)
    sys.exit(2)
`;

export async function approvedSensitivityProducer(python: string): Promise<ApprovedProducer> {
  if (!isAbsolute(python)) throw new Error("approved_run_python_absolute_path_required");
  const version = await runProducerCommand(python, ["-I", "-S", "--version"], 4096);
  if (version.exitCode !== 0 || !/^Python 3\.(?:1[1-9]|[2-9][0-9])\./.test(version.stdout)) throw new Error("approved_run_python_unavailable");
  const executable = await bytesDigest(await readFile(python));
  const source = await Promise.all(Object.entries(modules).map(async ([name, expected]) => {
    const bytes = await readFile(new URL(`${name}.py`, quant));
    if (await bytesDigest(bytes) !== expected) throw new Error("approved_run_source_unapproved");
    return [name, bytes] as const;
  }));
  return {
    dependencyId: "vc-valuation-input", modelVersion: "vc-valuation-1.0.0",
    producerSha256: await digest("approved-sensitivity-module-set-v1", modules),
    environmentSha256: await digest("approved-sensitivity-environment-v1", { python: version.stdout.trim(), executable, arch: process.arch, platform: process.platform }),
    async produce(request, changes) {
      if (await bytesDigest(await readFile(python)) !== executable) return { reason: "python_changed" };
      const dir = await mkdtemp(join(tmpdir(), "gefi-approved-run-"));
      try {
        await mkdir(join(dir, "gefi_quant"), { mode: 0o700 });
        await Promise.all(source.map(([name, bytes]) => writeFile(join(dir, "gefi_quant", `${name}.py`), bytes, { mode: 0o600 })));
        const result = await runProducerCommand(python, ["-I", "-S", "-B", "-c", run, dir], 1024 * 1024, canonical({ request, changes }));
        if (result.exitCode !== 0) {
          const code = result.stderr.trim();
          return { reason: result.exitCode === 2 && /^[A-Z_]{1,64}$/.test(code) ? code : "producer_failed" };
        }
        try { return { output: JSON.parse(result.stdout) as unknown }; } catch { return { reason: "producer_response_invalid" }; }
      } finally { await rm(dir, { recursive: true, force: true }); }
    },
  };
}
