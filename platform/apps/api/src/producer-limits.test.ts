import { describe, expect, it } from "vitest";
import { runProducerCommand } from "./cash-producer.js";

// `node` stands in for the calculation: only the way that a process ends matters here.
const start = (script: string, bytes = 1000, signal?: AbortSignal, ms?: number) => runProducerCommand(process.execPath, ["-e", script], bytes, undefined, signal, ms);

describe("why a calculation has no result (#1542)", () => {
  it("names the limit at which this service ended it", async () => {
    expect(await start("setInterval(() => {}, 1000)", 1000, undefined, 300)).toMatchObject({ stopped: "time", exitCode: null });
    expect(await start("process.stdout.write('x'.repeat(5000)); setInterval(() => {}, 1000)")).toMatchObject({ stopped: "size", exitCode: null });
  });

  it("names no limit for a result, an error of its own, a crash or a cancelled request", async () => {
    expect(await start("process.stdout.write('ok')")).toEqual({ stdout: "ok", stderr: "", exitCode: 0, stopped: null });
    expect(await start("process.exit(2)")).toMatchObject({ stopped: null, exitCode: 2 });
    expect(await start("process.kill(process.pid, 'SIGKILL'); setInterval(() => {}, 1000)")).toMatchObject({ stopped: null, exitCode: null });
    const request = new AbortController(), running = start("setInterval(() => {}, 1000)", 1000, request.signal);
    setTimeout(() => request.abort(), 200);
    expect(await running).toMatchObject({ stopped: null, exitCode: null });
  });
});
