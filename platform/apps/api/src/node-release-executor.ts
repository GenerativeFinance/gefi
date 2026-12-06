import { lstat } from "node:fs/promises";
import { request } from "node:http";
import { isAbsolute } from "node:path";
import { deploymentReportSchema, type DeploymentRequest } from "./governance.js";

/** The operator mounts a private socket backed by the deployment authority. */
export function releaseExecutorFromEnvironment(env: NodeJS.ProcessEnv) {
  const socketPath = env.GEFI_RELEASE_EXECUTOR_SOCKET;
  if (socketPath === undefined) return;
  if (!isAbsolute(socketPath) || socketPath === env.GEFI_IDENTITY_SOCKET) {
    throw new Error("GEFI_RELEASE_EXECUTOR_SOCKET must be a distinct absolute Unix socket path");
  }

  return async (release: DeploymentRequest) => {
    if (!(await lstat(socketPath)).isSocket()) throw new Error("release_executor_socket_unavailable");
    const body = Buffer.from(JSON.stringify(release));
    const bytes = await new Promise<Buffer>((resolve, reject) => {
      const outgoing = request({
        socketPath, path: "/v1/releases/execute", method: "POST", signal: AbortSignal.timeout(5_000),
        headers: { "Content-Type": "application/json", "Content-Length": body.length, "Idempotency-Key": release.executionId },
      }, async response => {
        try {
          const mediaType = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
          if (response.statusCode !== 200 || mediaType !== "application/json") {
            throw new Error("release_executor_outcome_unavailable");
          }
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const chunk of response) {
            size += chunk.length;
            if (size > 16_384) throw new Error("release_executor_response_too_large");
            chunks.push(chunk);
          }
          resolve(Buffer.concat(chunks));
        } catch (error) {
          response.destroy();
          reject(error);
        }
      });
      outgoing.once("error", reject);
      outgoing.end(body);
    });
    return deploymentReportSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  };
}
