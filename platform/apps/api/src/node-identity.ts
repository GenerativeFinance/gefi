import { lstat } from "node:fs/promises";
import { request } from "node:http";
import { isAbsolute } from "node:path";
import { privateBindingVerifier, type ApiSecurity } from "./authorization.js";

export class IdentityVerifierNotConfigured extends Error {}

/** The socket belongs to an operator-controlled relay for the private #61 binding. */
export function createNodeIdentity(env: NodeJS.ProcessEnv): Extract<ApiSecurity, { mode: "authenticated" }> | undefined {
  const socketPath = env.GEFI_IDENTITY_SOCKET;
  const audience = env.GEFI_IDENTITY_AUDIENCE;
  if (socketPath === undefined && audience === undefined) return;
  if (!socketPath || !isAbsolute(socketPath)) throw new Error("GEFI_IDENTITY_SOCKET must be an absolute Unix socket path");
  if (!audience?.trim()) throw new Error("GEFI_IDENTITY_AUDIENCE is required with a private identity socket");

  const binding = {
    fetch(input: Request): Promise<Response> {
      const authorization = input.headers.get("authorization");
      return new Promise((resolve, reject) => {
        const outgoing = request({
          socketPath, method: "POST", path: new URL(input.url).pathname, signal: input.signal,
          headers: authorization ? { Authorization: authorization } : {},
        }, async (response) => {
          try {
            const chunks: Buffer[] = [];
            let size = 0;
            for await (const chunk of response) {
              size += chunk.length;
              if (size > 16_384) throw new Error("identity_response_too_large");
              chunks.push(chunk);
            }
            resolve(new Response(Buffer.concat(chunks), { status: response.statusCode ?? 502 }));
          } catch (error) {
            reject(error);
          }
        });
        outgoing.once("error", reject);
        outgoing.end();
      });
    },
  };

  return {
    mode: "authenticated", audience, verifyIdentity: privateBindingVerifier(binding),
    identityEnvironment: env.GEFI_IDENTITY_ENVIRONMENT || undefined,
    async checkAvailability() {
      if (!(await lstat(socketPath)).isSocket()) throw new Error("identity_socket_unavailable");
      const response = await binding.fetch(new Request("https://gefi-auth/v1/verify", {
        method: "POST", signal: AbortSignal.timeout(2_000),
      }));
      const body = await response.json();
      if (response.status === 503 && body?.ok === false && body.error === "auth_not_configured") {
        throw new IdentityVerifierNotConfigured();
      }
      if (response.status !== 401 || body?.ok !== false || body.error !== "auth_invalid") {
        throw new Error("identity_verifier_unavailable");
      }
    },
  };
}
