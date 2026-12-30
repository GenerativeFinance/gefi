import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bytesDigest, canonical, digest, type Scope } from "@gefi/schemas/domain/common";
import { CashInputV1 } from "@gefi/schemas/financial-cash-v1";
import type { z } from "zod";

const revision = "a687d66323f07ba9e59d6438e4484e125f516ac2";
const modulePath = "../../../services/quant-engine/gefi_quant/";
const moduleHashes = {
  "__init__.py": "363980e4e5217ada9858ec7a9153a181a396396af86cd72c057c6f05f066353b",
  "cash.py": "4940d61760994af7679f851e22c28380a1cf80fb8382ef07ca1102eb9eed9f3f",
  "debt.py": "18276846e0c79251db3592852e7f48a186d57b2ea0c1b8979fa636510a4d353e",
  "cash_artifact.py": "433f525ba0d276d6c114e8d468b6ff119ccffb20bd1bafc6401a92cee488c9d4",
} as const;

type Binding = {
  scope: Scope;
  runId: string;
  attemptId: string;
  manifestId: string;
  sourceRevision: string;
  engineDigest: string;
  environmentDigest: string;
};

export type CashProduction = { artifact: unknown; exitCode: 0 } | { reason: string; exitCode: number | null };

export type CashProducer = {
  sourceRevision: string;
  engineDigest: string;
  engineBytes: number;
  environmentDigest: string;
  /** Manifest v2 identity (#1263, #1266): the interpreter this producer runs and the exact module bytes it loads. */
  runtimeProfile: { interpreter: string; executableSha256: string; arch: string; platform: string; imageDigest: null };
  dependencies: { kind: "stdlib_only"; modules: { name: string; sha256: string }[] };
  produce(input: z.infer<typeof CashInputV1>, bindings: Binding): Promise<CashProduction>;
};

/** `stopped` says that this service ended the process, and at which limit. A cancelled request is not one of them. */
export function runProducerCommand(program: string, args: string[], limitBytes: number, input?: string, signal?: AbortSignal, limitMs = 10_000) {
  return new Promise<{ stdout: string; stderr: string; exitCode: number | null; stopped: "time" | "size" | null }>(resolve => {
    const child = execFile(program, args, {
      cwd: fileURLToPath(new URL(".", import.meta.url)),
      env: { PATH: process.env.PATH, LANG: "C.UTF-8" },
      timeout: limitMs,
      killSignal: "SIGKILL",
      maxBuffer: limitBytes,
    }, (error, stdout, stderr) => {
      signal?.removeEventListener("abort", abort);
      const stopped = !error || signal?.aborted ? null : error.code as unknown === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "size" : error.killed ? "time" : null;
      resolve({ stdout, stderr, stopped, exitCode: error ? typeof error.code === "number" ? error.code : null : 0 });
    });
    // Terminate the direct worker and let execFile wait for close before callers clean up its files.
    const abort = () => { child.kill("SIGKILL"); };
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    child.stdin?.on("error", () => { /* Early exit is reported by the process callback. */ });
    child.stdin?.end(input);
  });
}

const run = `
import json, sys
sys.path.insert(0, sys.argv[1])
from gefi_quant.cash import NumericalError
from gefi_quant.cash_artifact import cash_flow_artifact
try:
    json.dump(cash_flow_artifact(json.load(sys.stdin)), sys.stdout, separators=(",", ":"))
except NumericalError as error:
    print(error.code, file=sys.stderr)
    sys.exit(2)
`;

/** Check packaged module bytes against the accepted owner revision before starting a producer. */
export async function pinnedCashProducer(python: string): Promise<CashProducer> {
  if (!isAbsolute(python)) throw new Error("cash_python_absolute_path_required");
  const runtime = await runProducerCommand(python, ["-I", "-S", "--version"], 4096);
  if (runtime.exitCode !== 0 || !runtime.stdout.startsWith("Python 3.")) throw new Error("cash_pinned_runtime_unavailable");
  const source = Object.fromEntries(await Promise.all(Object.entries(moduleHashes).map(async ([name, expected]) => {
    const bytes = await readFile(new URL(modulePath + name, import.meta.url));
    if (await bytesDigest(bytes) !== expected) throw new Error("cash_producer_source_unapproved");
    return [name, bytes.toString("utf8")] as const;
  })));
  const engine = canonical(source);
  const binaryDigest = await bytesDigest(await readFile(python));
  const environmentDigest = await digest("cash-python-environment-v1", {
    python: runtime.stdout.trim(), executableDigest: binaryDigest, arch: process.arch, platform: process.platform,
  });
  return {
    sourceRevision: revision,
    engineDigest: await bytesDigest(Buffer.from(engine)),
    engineBytes: Buffer.byteLength(engine),
    environmentDigest,
    // `-I -S` with the pinned module copies below: no site-packages, so the modules are the whole dependency set.
    runtimeProfile: { interpreter: runtime.stdout.trim(), executableSha256: binaryDigest, arch: process.arch, platform: process.platform, imageDigest: null },
    dependencies: { kind: "stdlib_only", modules: Object.entries(moduleHashes)
      .map(([file, sha256]) => ({ name: file === "__init__.py" ? "gefi_quant" : `gefi_quant.${file.replace(/\.py$/, "")}`, sha256 }))
      .sort((a, b) => a.name.localeCompare(b.name)) },
    async produce(input, bindings) {
      if (await bytesDigest(await readFile(python)) !== binaryDigest) {
        return { reason: "cash_python_changed", exitCode: null };
      }
      const dir = await mkdtemp(join(tmpdir(), "gefi-cash-"));
      try {
        await mkdir(join(dir, "gefi_quant"), { mode: 0o700 });
        await Promise.all(Object.entries(source).map(([name, text]) => writeFile(join(dir, "gefi_quant", name), text, { mode: 0o600 })));
        const result = await runProducerCommand(python, ["-I", "-S", "-B", "-c", run, dir], 4_194_304, canonical({ input, bindings }));
        if (result.exitCode !== 0) {
          const reason = result.stderr.trim();
          return {
            reason: result.exitCode === 2 && /^[A-Z_]{1,64}$/.test(reason) ? reason : "cash_producer_execution_failed",
            exitCode: result.exitCode,
          };
        }
        try {
          return { artifact: JSON.parse(result.stdout), exitCode: 0 };
        } catch {
          return { reason: "cash_producer_response_invalid", exitCode: 0 };
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
