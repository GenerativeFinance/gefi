// Runs reviewed standard-library Python on one JSON request, from copies of the exact bytes whose digests were reviewed.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { bytesDigest, canonical, digest } from "@gefi/schemas/domain/common";
import { runProducerCommand } from "./cash-producer.js";

const platform = new URL("../../../", import.meta.url);
/** `file` is where the module is copied to, `from` where it is read, under `platform/`. */
export type PinnedModule = { file: string; from: string; sha256: string };
export type PythonOutcome = { output: unknown } | { reason: string };

/**
 * `script` gets the module folder as its first argument and the request on standard input. Exit status 2 with a bare code
 * on standard error is a refusal by the model; anything else that fails is `producer_failed`, without detail.
 */
export async function pinnedPython(python: string, modules: readonly PinnedModule[], script: string, environmentKind: string) {
  if (!isAbsolute(python)) throw new Error("approved_run_python_absolute_path_required");
  const version = await runProducerCommand(python, ["-I", "-S", "--version"], 4096);
  if (version.exitCode !== 0 || !/^Python 3\.(?:1[1-9]|[2-9][0-9])\./.test(version.stdout)) throw new Error("approved_run_python_unavailable");
  const executable = await bytesDigest(await readFile(python));
  const source = await Promise.all(modules.map(async ({ file, from, sha256 }) => {
    const bytes = await readFile(new URL(from, platform));
    if (await bytesDigest(bytes) !== sha256) throw new Error("approved_run_source_unapproved");
    return [file, bytes] as const;
  }));
  return {
    environmentSha256: await digest(environmentKind, { python: version.stdout.trim(), executable, arch: process.arch, platform: process.platform }),
    async call(request: unknown): Promise<PythonOutcome> {
      if (await bytesDigest(await readFile(python)) !== executable) return { reason: "python_changed" };
      const dir = await mkdtemp(join(tmpdir(), "gefi-approved-run-"));
      try {
        await Promise.all(source.map(async ([file, bytes]) => {
          await mkdir(dirname(join(dir, file)), { recursive: true, mode: 0o700 });
          await writeFile(join(dir, file), bytes, { mode: 0o600 });
        }));
        const result = await runProducerCommand(python, ["-I", "-S", "-B", "-c", script, dir], 1024 * 1024, canonical(request));
        if (result.exitCode !== 0) {
          const code = result.stderr.trim();
          return { reason: result.exitCode === 2 && /^[A-Z_]{1,64}$/.test(code) ? code : "producer_failed" };
        }
        try { return { output: JSON.parse(result.stdout) as unknown }; } catch { return { reason: "producer_response_invalid" }; }
      } finally { await rm(dir, { recursive: true, force: true }); }
    },
  };
}
